// M5: private footage transfer. The file goes straight from one device to the other (WebRTC, encrypted in transit
// by the browser). It is never uploaded and never saved by the app: leave or reload and it is gone.
// The backend only carries the offer record and the short connection handshake.
const FOOTAGE = (() => {
  const MAX = 100 * 1024 * 1024;        // same limit as the database
  const RELAY_MAX = 50 * 1024 * 1024;   // a relay is on a free quota, so it gets a lower limit
  const CHUNK = 64 * 1024;
  const TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'image/jpeg', 'image/png', 'image/webp'];
  const CRIME = ['bike_theft', 'hit_and_run', 'car_damage'];
  const panels = {};                    // one per conversation, so a transfer survives moving around the app

  const mb = n => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const clock = at => new Date(at).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'});
  const rtc = () => new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}, ...(window.SNITCH_TURN || [])]});
  const holderOf = r => r.posts && r.posts.kind === 'ask' ? r.sender : r.owner;
  // the newest one: an older offer may still be listed if its sender closed the app
  const openOffer = r => (INBOX.offers || []).filter(o => o.reply_id === r.id && o.sender === holderOf(r) && o.status === 'open' && Date.parse(o.expires_at) > Date.now())
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];

  /* ---------- removing where a file was made ---------- */
  // MP4 and MOV keep location in "udta" and "meta" boxes. Blank them in place so nothing else moves.
  function stripVideoMeta(bytes){
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const name = at => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
    const walk = (start, end) => {
      for (let at = start; at + 8 <= end;){
        let size = view.getUint32(at), head = 8;
        if (size === 1 && at + 16 <= end){ size = view.getUint32(at + 8) * 4294967296 + view.getUint32(at + 12); head = 16; }
        else if (size === 0) size = end - at;
        if (size < head || at + size > end) return;
        const kind = name(at + 4);
        if (kind === 'udta' || kind === 'meta' || kind === 'uuid'){
          bytes.set([0x66, 0x72, 0x65, 0x65], at + 4);   // "free": players skip it
          bytes.fill(0, at + head, at + size);
        } else if (kind === 'moov' || kind === 'trak' || kind === 'mdia') walk(at + head, at + size);
        at += size;
      }
    };
    walk(0, bytes.length);
    return bytes;
  }
  const toBlob = (canvas, type) => new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('unreadable')), type, .92));
  async function drawn(file){
    const img = await createImageBitmap(file);
    const k = Math.min(1, 4096 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  // what actually gets sent: photos are redrawn (drops all metadata), videos have their tags blanked
  async function prepare(file){
    if (!TYPES.includes(file.type)) throw new Error('Choose a photo (JPEG, PNG, WebP) or a video (MP4, MOV, WebM)');
    if (file.size > MAX) throw new Error('That file is over ' + mb(MAX) + '. Trim it and try again');
    if (file.type.startsWith('image/')) return toBlob(await drawn(file), 'image/jpeg');
    if (file.type === 'video/webm') return file;
    return new Blob([stripVideoMeta(new Uint8Array(await file.arrayBuffer()))], {type:file.type});
  }
  // a received photo has the mark drawn into it
  async function watermarked(blob, mark){
    const c = await drawn(blob), g = c.getContext('2d'), s = Math.max(14, Math.round(c.width / 34));
    g.font = '600 ' + s + 'px system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,.28)';
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = Math.max(1, s / 14);
    const step = g.measureText(mark).width + s * 3;
    g.save(); g.rotate(-Math.PI / 9);
    for (let y = 0; y < c.height + c.width; y += s * 7)
      for (let x = -c.height; x < c.width; x += step){ g.strokeText(mark, x, y); g.fillText(mark, x, y); }
    g.restore();
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, c.height - s * 2, c.width, s * 2);
    g.fillStyle = '#fff'; g.fillText(mark, s / 2, c.height - s * .65, c.width - s);
    return toBlob(c, 'image/jpeg');
  }

  /* ---------- connection ---------- */
  // wait for the browser to finish listing routes, so each side only has to send one message
  const gathered = pc => new Promise(done => {
    if (pc.iceGatheringState === 'complete') return done();
    const t = setTimeout(done, 4000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete'){ clearTimeout(t); done(); } });
  });
  const relayed = async pc => {
    const stats = await pc.getStats(); let pair = null;
    stats.forEach(s => { if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId); });
    if (!pair) stats.forEach(s => { if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.nominated) pair = s; });
    return !!pair && [pair.localCandidateId, pair.remoteCandidateId].some(i => (stats.get(i) || {}).candidateType === 'relay');
  };
  const NOROUTE = 'Could not connect the two devices. Try again with both of you on Wi-Fi' + (window.SNITCH_TURN ? '.' : ': some mobile networks block direct connections.');
  const routes = d => [['host', 'local'], ['srflx', 'internet'], ['relay', 'relay']].filter(([t]) => d && d.sdp.includes(' typ ' + t)).map(x => x[1]).join(' + ') || 'none';
  const noRoute = p => NOROUTE + ' (Routes found: this device ' + routes(p.pc && p.pc.localDescription) + ', other device ' + routes(p.pc && p.pc.remoteDescription) + '.)';

  function stop(p){
    clearTimeout(p.timer); clearInterval(p.retry);
    if (p.pc) p.pc.close();
    if (p.line) p.line.close();
    p.pc = p.line = p.timer = p.retry = null;
  }
  function fail(p, why){
    if (p.mode === 'failed' || p.mode === 'sent' || p.mode === 'got') return;
    stop(p);
    if (p.offer && p.iHold) BACKEND.setOffer(p.offer, 'cancelled').catch(() => {});
    p.offer = null; p.why = why; set(p, 'failed');
  }
  const progress = (p, done, total) => {
    const bar = p.node.querySelector('progress');
    if (bar){ bar.max = total; bar.value = done; }
    clearTimeout(p.timer); p.timer = setTimeout(() => fail(p, 'The connection stalled. Try again.'), 30000);
  };

  // the person with the footage: make the offer, then wait for the other side to ask for it
  async function offer(p, shows_crime, crime_ref){
    set(p, 'waiting');
    const run = p.run = (p.run || 0) + 1;
    // cancelled while we were still setting up
    const gone = () => run !== p.run || p.mode !== 'waiting';
    try {
      const made = await BACKEND.createOffer({reply_id:p.reply.id, media:p.file.type.startsWith('image/') ? 'photo' : 'video', bytes:p.file.size, shows_crime, crime_ref});
      if (gone()) return BACKEND.setOffer(made.id, 'cancelled').catch(() => {});
      p.offer = made.id; p.until = made.expires_at;
      const line = await BACKEND.signal('footage-' + made.id, msg => { if (msg.type === 'offer') answer(p, msg).catch(() => fail(p, noRoute(p))); });
      if (gone()) return line.close();
      p.line = line;
      p.timer = setTimeout(() => fail(p, 'The offer ran out before it was collected. Send it again when you are both here.'), Date.parse(p.until) - Date.now());
      refreshInbox(); draw(p, true);
    } catch (e) { fail(p, footageError(e)); }
  }
  async function answer(p, msg){
    // the receiver repeats its request until answered; a different request means they started again
    if (p.pc){ if (msg.sdp === p.asked || p.mode !== 'waiting') return; p.pc.close(); }
    p.asked = msg.sdp;
    const pc = p.pc = rtc();
    // blocked, withdrawn or cancelled since the offer was made: the database no longer shows it
    if (!await BACKEND.offerOpen(p.offer)) return fail(p, 'This offer is no longer open.');
    pc.ondatachannel = e => send(p, e.channel);
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && p.pc === pc) fail(p, noRoute(p)); };
    await pc.setRemoteDescription({type:'offer', sdp:msg.sdp});
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (p.pc !== pc) return;
    p.line.send({type:'answer', sdp:pc.localDescription.sdp});
    clearTimeout(p.timer); p.timer = setTimeout(() => fail(p, noRoute(p)), 25000);
  }
  function send(p, ch){
    ch.bufferedAmountLowThreshold = CHUNK * 4;
    ch.onmessage = e => {
      if (e.data !== 'done') return;
      p.mode = 'sent';
      BACKEND.setOffer(p.offer, 'sent').catch(() => {}).then(() => refreshInbox());
      stop(p); p.offer = null; p.file = null; draw(p, true);
    };
    ch.onclose = () => { if (p.mode === 'sending') fail(p, 'The connection dropped before it finished.'); };
    const go = async () => {
      set(p, 'sending');
      const file = p.file;
      if (file.size > RELAY_MAX && await relayed(p.pc)){ ch.send(JSON.stringify({error:'relay_limit'})); return setTimeout(() => fail(p, 'You could not connect directly, and the backup relay only takes files up to ' + mb(RELAY_MAX) + '.'), 500); }
      ch.send(JSON.stringify({type:file.type, size:file.size}));
      for (let at = 0; at < file.size; at += CHUNK){
        if (ch.bufferedAmount > CHUNK * 16) await new Promise(ok => { ch.onbufferedamountlow = ok; });
        const part = await file.slice(at, at + CHUNK).arrayBuffer();
        if (ch.readyState !== 'open') return;
        ch.send(part); progress(p, at + part.byteLength, file.size);
      }
    };
    const begin = () => go().catch(() => fail(p, 'The connection dropped before it finished.'));
    if (ch.readyState === 'open') begin(); else ch.onopen = begin;
  }

  // the person receiving: nothing arrives until they press Receive
  async function receive(p, o){
    p.from = o.id;
    set(p, 'receiving');
    try {
      const pc = p.pc = rtc(), ch = pc.createDataChannel('footage');
      ch.binaryType = 'arraybuffer';
      let head = null, got = 0; const parts = [];
      ch.onmessage = async e => {
        if (typeof e.data === 'string'){
          const m = JSON.parse(e.data);
          if (m.error) return fail(p, 'You could not connect directly, and the file is too big for the backup relay.');
          // only the kinds of file we allow, and only the size that was offered
          if (head || !TYPES.includes(m.type) || m.size !== Number(o.bytes) || m.size > MAX) return fail(p, 'What arrived did not match the offer, so it was thrown away.');
          head = m; return;
        }
        if (!head) return;
        parts.push(e.data); got += e.data.byteLength;
        if (got > head.size) return fail(p, 'What arrived did not match the offer, so it was thrown away.');
        progress(p, got, head.size);
        if (got < head.size) return;
        clearTimeout(p.timer);
        ch.send('done');
        let blob = new Blob(parts, {type:head.type});
        const mark = 'PRIVATE · ' + who(myId()) + ' · ' + new Date().toLocaleString('en-GB', {day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'});
        try { if (head.type.startsWith('image/')) blob = await watermarked(blob, mark); }
        catch (err) { return fail(p, 'The photo could not be opened.'); }
        p.mode = 'got'; p.url = URL.createObjectURL(blob); p.type = blob.type; p.mark = mark;
        setTimeout(() => stop(p), 1500);   // let the "done" reach the sender
        draw(p, true);
      };
      ch.onclose = () => { if (p.mode === 'receiving' && (!head || got < head.size)) fail(p, 'The connection dropped before it finished.'); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && p.pc === pc) fail(p, noRoute(p)); };
      let answered = false;
      const line = await BACKEND.signal('footage-' + o.id, async msg => {
        if (msg.type !== 'answer' || answered) return;
        answered = true; clearInterval(p.retry);
        try { await pc.setRemoteDescription({type:'answer', sdp:msg.sdp}); } catch (e) { fail(p, noRoute(p)); }
      });
      if (p.pc !== pc) return line.close();   // stopped while connecting
      p.line = line;
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (p.pc !== pc) return;
      const ask = () => p.line && p.line.send({type:'offer', sdp:pc.localDescription.sdp});
      ask(); p.retry = setInterval(ask, 3000);
      p.timer = setTimeout(() => fail(p, answered ? noRoute(p) : 'No answer. They need to have SNITCH open. Ask them in the chat, then try again.'), 25000);
    } catch (e) { fail(p, footageError(e)); }
  }

  const footageError = e => {
    const m = String((e && e.message) || e);
    return /footage_ref_needed/.test(m) ? 'Add the police crime reference number'
      : /footage_not_accepted|footage_wrong_person/.test(m) ? 'Footage cannot be sent in this conversation'
      : /relation .* does not exist|schema cache|Could not find the table/.test(m) ? 'Footage sharing is not set up in the database yet'
      : friendly(e);
  };

  /* ---------- screen ---------- */
  function forget(p){
    if (p.url) URL.revokeObjectURL(p.url);
    p.url = p.file = null;
  }
  function set(p, mode){ p.mode = mode; draw(p, true); }
  const viewer = (url, type, mark) => {
    const box = mk('div', 'viewer');
    const m = document.createElement(type.startsWith('image/') ? 'img' : 'video');
    m.src = url;
    if (m.tagName === 'VIDEO'){ m.controls = true; m.playsInline = true; m.disablePictureInPicture = true; m.setAttribute('controlslist', 'nodownload nofullscreen noremoteplayback'); }
    else m.alt = 'The photo';
    box.append(m);
    if (mark){ const w = mk('div', 'mark-over'); w.setAttribute('aria-hidden', 'true'); for (let i = 0; i < 4; i++) w.append(mk('span', '', mark)); box.append(w); }
    return box;
  };
  const tick = text => {
    const l = mk('label', 'tick'), i = document.createElement('input'); i.type = 'checkbox';
    l.append(i, mk('span', '', text));
    return [l, i];
  };
  const IP = 'This connects your two devices directly, so each of you may be able to see the other’s internet (IP) address.';

  function draw(p, force){
    const r = p.reply, them = who(otherOf(r)), o = openOffer(r);
    const sig = p.mode + (p.mode === 'idle' && !p.iHold ? (o ? o.id : '') : '');
    if (!force && sig === p.sig) return;
    p.sig = sig;
    const n = p.node; n.textContent = '';
    const note = t => n.append(mk('p', 's', t));
    const button = (label, cls, fn) => { const b = act(label, cls, fn); n.append(b); return b; };
    const back = () => { stop(p); forget(p); set(p, 'idle'); };
    n.append(mk('h2', 'part', 'Footage'));
    if (!window.RTCPeerConnection) return note('This browser cannot send footage directly.');

    if (p.mode === 'idle' && p.iHold){
      note('Send a photo or short video straight to ' + them + '. It is not uploaded or stored by SNITCH. You both need the app open.');
      const input = document.createElement('input'); input.type = 'file'; input.accept = TYPES.join(','); input.hidden = true;
      input.addEventListener('change', () => {
        const f = input.files[0]; if (!f) return;
        prepare(f).then(blob => { p.file = blob; p.url = URL.createObjectURL(blob); set(p, 'check'); })
          .catch(e => toast(/Choose|over/.test(e.message) ? e.message : 'That file could not be read'));
      });
      n.append(input); button('CHOOSE FOOTAGE', 'cta', () => input.click());
    } else if (p.mode === 'check'){
      const post = r.posts || {}, crimePost = CRIME.includes(post.category);
      note('This is exactly what ' + them + ' will get (' + mb(p.file.size) + '). Check all of it. Location tags are removed from photos and from MP4 and MOV videos.');
      n.append(viewer(p.url, p.file.type));
      const [okL, ok] = tick('I may share this, and it does not name anyone or follow one person.');
      n.append(okL);
      let crime = null, ref = null;
      const [swearL, swear] = tick(crimePost
        ? 'I am fully responsible for sharing this footage of a crime, including whether the police have it. As far as the law allows, SNITCH accepts no responsibility.'
        : CRIME_SWEAR);
      if (crimePost){ note('This post is about a crime and has a police reference, which SNITCH cannot check.'); n.append(swearL); }
      else {
        const [cL, c] = tick('This shows a crime.'); crime = c; n.append(cL);
        const [f, i] = field('Police crime reference number', 20); ref = i; f.hidden = true; swearL.hidden = true; n.append(f, swearL);
        c.addEventListener('change', () => { f.hidden = swearL.hidden = !c.checked; swear.checked = false; });
        i.addEventListener('input', () => { swear.checked = false; });
      }
      note(IP);
      button('OFFER TO SEND', 'cta', () => {
        if (!ok.checked) return toast('Tick the box to confirm you may share it');
        const shows = crimePost || crime.checked, number = !crimePost && shows ? ref.value.trim() : null;
        if (!crimePost && shows && !/^[A-Za-z0-9/-]{6,20}$/.test(number)) return toast('Report it to the police first, then add the reference number');
        if (shows && !swear.checked) return toast('Tick the box about footage of a crime');
        offer(p, shows, number);
      });
      button('Cancel', 'row', back);
    } else if (p.mode === 'waiting'){
      note('Waiting for ' + them + ' to press Receive. Keep SNITCH open' + (p.until ? ' · the offer ends at ' + clock(p.until) : '') + '.');
      button('Cancel the offer', 'row', () => { if (p.offer) BACKEND.setOffer(p.offer, 'cancelled').catch(() => {}); p.offer = null; back(); });
    } else if (p.mode === 'sending' || p.mode === 'receiving'){
      note((p.mode === 'sending' ? 'Sending to ' : 'Receiving from ') + them + '. Keep SNITCH open.');
      const bar = document.createElement('progress'); bar.setAttribute('aria-label', 'Transfer progress'); n.append(bar);
      button('Stop', 'row', () => fail(p, 'Stopped.'));
    } else if (p.mode === 'sent'){
      note('Sent. ' + them + ' has it, and nothing was stored by SNITCH.');
      button('Send something else', 'row', back);
    } else if (p.mode === 'failed'){
      note(p.why);
      if (p.iHold && p.file) button('TRY AGAIN', 'cta', () => set(p, 'check'));
      button(p.iHold ? 'Cancel' : 'OK', 'row', back);
    } else if (p.mode === 'got'){
      note('Sent to you privately. Do not repost or forward it, or use it to identify anyone. If it shows a crime, give it to the police.');
      // a photo already has the mark drawn in
      n.append(viewer(p.url, p.type, p.type.startsWith('video/') && p.mark));
      note('It disappears when you leave SNITCH unless you save it.' + (p.type.startsWith('image/') ? ' The saved photo keeps the mark.' : ' The mark is on screen only: a saved video is the original file.'));
      const a = mk('a', 'cta', 'SAVE TO THIS DEVICE');
      a.href = p.url; a.download = 'snitch-private.' + ({'image/jpeg':'jpg', 'video/mp4':'mp4', 'video/quicktime':'mov', 'video/webm':'webm'}[p.type] || 'bin');
      n.append(a);
      button('Report this footage', 'row', () => reportFor({offer_id:p.from, reply_id:r.id}, 'Footage from ' + them));
      button('Remove from this screen', 'row', back);
    } else if (o){
      note(them + ' is offering you a ' + o.media + ' (' + mb(Number(o.bytes)) + ')' + (o.shows_crime ? ', marked as showing a crime' : '') + '. The offer ends at ' + clock(o.expires_at) + '.');
      const [l, c] = tick('It is for me only. I will not repost it, forward it or use it to identify anyone.');
      n.append(l); note(IP);
      button('RECEIVE', 'cta', () => c.checked ? receive(p, o) : toast('Tick the box first'));
      button('Report this offer', 'row', () => reportFor({offer_id:o.id, reply_id:r.id}, 'Footage offered by ' + them));
    } else note('Footage from ' + them + ' appears here when they send it. You both need the app open.');
  }

  return {
    stripVideoMeta,
    // the footage part of an accepted conversation
    panel(r){
      let p = panels[r.id];
      if (!p) p = panels[r.id] = {mode:'idle', node:mk('section', 'footage')};
      p.reply = r; p.iHold = holderOf(r) === myId();
      draw(p, false);
      return p.node;
    },
    // blocked or withdrawn: stop anything in progress
    drop(id){ const p = panels[id]; if (p){ stop(p); forget(p); delete panels[id]; } }
  };
})();
