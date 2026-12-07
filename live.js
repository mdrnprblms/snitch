// M7: live streams. Video goes from the streamer's device to each viewer (WebRTC); nothing is recorded or stored.
// The database (supabase/m7.sql) decides who may go live and watch. Everyone checks in every few seconds,
// which is how ending, removing and blocking take effect. Viewers get the picture a few seconds late;
// a moderator gets it as it happens, so there is time to cut it.
const LIVE = (() => {
  const ROUTES = ['live', 'golive', 'watch'];
  const BEAT = 3000, FPS = 10;
  let info = null, problem = '', target = null;
  let host = null, watch = null, ended = '', mods = null;
  const kicked = new Set();

  const rtc = () => new RTCPeerConnection({
    iceServers:[{urls:'stun:stun.cloudflare.com:3478'}, ...(window.SNITCH_TURN || [])],
    // with a relay set up, streams only go through it, so strangers never learn each other's internet address
    iceTransportPolicy:window.SNITCH_TURN ? 'relay' : 'all'
  });
  const gathered = pc => new Promise(done => {
    if (pc.iceGatheringState === 'complete') return done();
    const t = setTimeout(done, 4000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete'){ clearTimeout(t); done(); } });
  });
  const liveError = e => {
    const m = String((e && e.message) || e);
    return /not_approved/.test(m) ? 'Your account is not approved to go live'
      : /stream_identifies/.test(m) ? 'That title looks like it identifies someone. Change it'
      : /stream_over/.test(m) ? 'That stream has ended'
      : /stream_full/.test(m) ? 'That stream is full. Try again shortly'
      : /stream_kicked/.test(m) ? 'You were removed from that stream'
      : /stream_own/.test(m) ? 'That is your own stream'
      : /streams_title_check/.test(m) ? 'Titles need 3 to 60 characters'
      : /streams_lat_check|streams_lng_check/.test(m) ? 'Streams must be in the UK'
      : /NotAllowedError|Permission denied/i.test((e && e.name) + m) ? 'Allow the camera and microphone to go live'
      : /NotFoundError/.test((e && e.name) || '') ? 'No camera was found'
      : /schema cache|Could not find|does not exist/.test(m) ? 'Live streams are not set up in the database yet'
      : friendly(e);
  };

  /* ---------- the list of what is live ---------- */
  function paintBadge(){
    const others = info ? info.live.filter(s => !s.mine) : [];
    $('#liveCount').hidden = !others.length;
    $('#liveCount').textContent = others.length === 1 ? 'Watch 1 live stream' : 'Watch ' + others.length + ' live streams';
    $('#acLive').hidden = !BACKEND.user();
  }
  async function refresh(){
    if (!BACKEND.user()) return;
    const before = JSON.stringify(info) + problem;
    try { info = await BACKEND.streamStatus(); problem = ''; }
    catch (e) { info = null; problem = liveError(e); }
    paintBadge();
    if (JSON.stringify(info) + problem !== before && location.hash === '#live' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) renderSub('live');
  }

  /* ---------- streaming ---------- */
  // draws the camera a few seconds late. A slow device can only make the delay longer, never shorter
  function delayLine(camera, audio, seconds){
    const video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = camera;
    video.play().catch(() => {});
    const out = document.createElement('canvas'); out.width = 480; out.height = 640;
    const g = out.getContext('2d');
    const holding = () => { g.fillStyle = '#000'; g.fillRect(0, 0, out.width, out.height); g.fillStyle = '#fff'; g.font = '600 24px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('Starting in a few seconds', out.width / 2, out.height / 2); };
    holding();
    const ring = Array.from({length:Math.round(seconds * FPS)}, () => document.createElement('canvas'));
    let i = 0, shape = '';
    const timer = setInterval(() => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w) return holding();
      const k = Math.min(1, 640 / Math.max(w, h)), cw = Math.round(w * k), ch = Math.round(h * k);
      if (shape !== cw + 'x' + ch){ shape = cw + 'x' + ch; i = 0; out.width = cw; out.height = ch; ring.forEach(c => { c.width = cw; c.height = ch; }); }
      const slot = ring[i % ring.length];
      if (i >= ring.length) g.drawImage(slot, 0, 0); else holding();
      slot.getContext('2d').drawImage(video, 0, 0, cw, ch);
      i++;
    }, 1000 / FPS);
    const stream = out.captureStream(FPS);
    if (camera.getAudioTracks().length){
      const delay = audio.createDelay(seconds + 1), to = audio.createMediaStreamDestination();
      delay.delayTime.value = seconds;
      audio.createMediaStreamSource(new MediaStream(camera.getAudioTracks())).connect(delay).connect(to);
      to.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    }
    return {stream, parts:[video, out], stop(){ clearInterval(timer); stream.getTracks().forEach(t => t.stop()); video.srcObject = null; }};
  }

  function dropPeer(h, ticket){
    const p = h.peers.get(ticket); if (!p) return;
    if (p.pc) p.pc.close();
    if (p.line) p.line.close();
    h.peers.delete(ticket);
  }
  async function answer(h, p, msg){
    if (msg.type !== 'offer' || msg.sdp === p.asked) return;
    p.asked = msg.sdp;
    if (p.pc) p.pc.close();
    const pc = p.pc = rtc();
    await pc.setRemoteDescription({type:'offer', sdp:msg.sdp});
    // moderators see it as it happens; everyone else sees the delayed picture
    const source = p.moderator ? h.camera : h.delayed.stream;
    source.getTracks().forEach(t => pc.addTrack(t, source));
    await pc.setLocalDescription(await pc.createAnswer());
    pc.getSenders().filter(s => s.track && s.track.kind === 'video').forEach(s => {
      const params = s.getParameters();
      if (params.encodings && params.encodings[0]){ params.encodings[0].maxBitrate = 500000; s.setParameters(params).catch(() => {}); }
    });
    await gathered(pc);
    if (p.pc === pc && p.line) p.line.send({type:'answer', sdp:pc.localDescription.sdp});
  }
  async function syncViewers(h, list){
    const wanted = new Map(list.filter(v => !kicked.has(h.id + v.viewer)).map(v => [v.ticket, v]));
    [...h.peers.keys()].forEach(t => { if (!wanted.has(t)) dropPeer(h, t); });
    for (const [ticket, v] of wanted){
      if (h.peers.has(ticket)) continue;
      const p = {viewer:v.viewer, moderator:v.moderator};
      h.peers.set(ticket, p);
      const line = await BACKEND.signal('live-' + ticket, msg => answer(h, p, msg).catch(e => console.warn('viewer connection', e.message)));
      if (host !== h || h.peers.get(ticket) !== p) line.close(); else p.line = line;
    }
  }
  function stopHosting(why, tell = true){
    const h = host; if (!h) return;
    host = null; ended = why;
    clearTimeout(h.timer);
    [...h.peers.keys()].forEach(t => dropPeer(h, t));
    if (h.delayed) h.delayed.stop();
    h.camera.getTracks().forEach(t => t.stop());
    h.audio.close().catch(() => {});
    if (tell && h.id) BACKEND.endStream(h.id).catch(() => {});
    refresh();
    if (location.hash === '#golive') renderSub('golive'); else if (why) toast(why);
  }
  async function hostBeat(h){
    try {
      const b = await BACKEND.streamBeat(h.id);
      if (host !== h) return;
      h.misses = 0;
      if (b.state !== 'live') return stopHosting(b.by === 'moderator' ? 'A moderator ended your stream.' : b.by === 'time' ? 'Time is up. Your stream has ended.' : 'Your stream has ended.', false);
      await syncViewers(h, b.viewers);
      drawViewers(h);
    } catch (e) {
      if (host === h && ++h.misses >= 4) return stopHosting('The connection was lost, so your stream ended.');
    }
    if (host === h) h.timer = setTimeout(() => hostBeat(h), BEAT);
  }
  // `audio` is made by the button press itself, which phones require before they will play any sound
  async function goLive(title, audio){
    let camera;
    try {
      camera = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment', width:{ideal:640}, height:{ideal:480}}, audio:true});
      const c = mapCentre(), made = await BACKEND.goLive(title, c.lat, c.lng);
      if (location.hash !== '#golive'){ camera.getTracks().forEach(t => t.stop()); audio.close(); return BACKEND.endStream(made.id); }
      await audio.resume().catch(() => {});
      const h = host = {id:made.id, ends:made.ends_at, delay:made.delay_seconds, max:made.viewers, camera, audio, peers:new Map(), misses:0, node:mk('section', 'footage')};
      h.delayed = delayLine(camera, audio, made.delay_seconds);
      camera.getVideoTracks()[0].addEventListener('ended', () => { if (host === h) stopHosting('The camera stopped, so your stream ended.'); });
      buildHost(h); ended = '';
      // iPhones are unreliable about drawing from video and canvas that are not in the page, so keep them there, out of sight
      h.delayed.parts.forEach(el => { el.className = 'vh'; el.setAttribute('aria-hidden', 'true'); h.node.append(el); });
      renderSub('golive'); hostBeat(h); refresh();
    } catch (e) {
      if (camera) camera.getTracks().forEach(t => t.stop());
      audio.close().catch(() => {});
      toast(liveError(e));
      if (location.hash === '#golive') renderSub('golive');
    }
  }
  function buildHost(h){
    const n = h.node;
    const badge = mk('p', 's'); badge.append(mk('span', 'onair', 'Live'), ' until ' + new Date(h.ends).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'}) + '. Keep this screen open.');
    const video = document.createElement('video'); video.muted = true; video.autoplay = true; video.playsInline = true; video.srcObject = h.camera;
    video.setAttribute('aria-label', 'Your camera');
    const box = mk('div', 'viewer'); box.append(video);
    h.list = mk('div', 'footage');
    n.append(badge, box, mk('p', 's', 'Viewers see this ' + h.delay + ' seconds late. A moderator can see it straight away and can end it.'),
      act('End stream', 'cta', () => stopHosting('Your stream has ended.')), h.list);
    h.video = video;
    drawViewers(h);
  }
  function drawViewers(h){
    const watching = [...h.peers.values()];
    const sig = watching.map(p => p.viewer + p.moderator).join();
    if (sig === h.sig) return;
    h.sig = sig; h.list.textContent = '';
    h.list.append(mk('h2', 'part', 'Watching (' + watching.filter(p => !p.moderator).length + ' of ' + h.max + ')'));
    if (!watching.length) h.list.append(mk('p', 's', 'Nobody yet.'));
    watching.forEach(p => {
      if (p.moderator) return h.list.append(mk('p', 's', 'A moderator is watching.'));
      const remove = () => { kicked.add(h.id + p.viewer); [...h.peers].forEach(([t, x]) => { if (x === p) dropPeer(h, t); }); h.sig = null; drawViewers(h); };
      h.list.append(
        act('Remove ' + who(p.viewer), 'row', () => BACKEND.kickViewer(h.id, p.viewer).then(remove).catch(e => toast(liveError(e)))),
        act('Block ' + who(p.viewer), 'row danger', () => blockPerson(p.viewer, remove)));
    });
  }

  /* ---------- watching ---------- */
  function stopWatching(why, leave = true){
    const w = watch; if (!w) return;
    watch = null;
    clearTimeout(w.timer); clearInterval(w.retry); clearTimeout(w.patience);
    if (w.pc) w.pc.close();
    if (w.line) w.line.close();
    if (leave) BACKEND.leaveStream(w.id).catch(() => {});
    w.video.srcObject = null;
    if (why !== undefined){ target.over = why; if (location.hash === '#watch') renderSub('watch'); }
  }
  async function watchBeat(w){
    try {
      const b = await BACKEND.streamBeat(w.id);
      if (watch !== w) return;
      w.misses = 0;
      if (b.state !== 'live'){
        stopWatching(b.state === 'kicked' ? 'You were removed from this stream.' : b.by === 'moderator' ? 'A moderator ended this stream.' : 'This stream has ended.', false);
        return refresh();
      }
    } catch (e) { if (watch === w && ++w.misses >= 4) return stopWatching('The connection was lost.'); }
    if (watch === w) w.timer = setTimeout(() => watchBeat(w), BEAT);
  }
  function startWatching(){
    const w = watch = {id:target.id, misses:0, node:mk('section', 'footage')};
    const video = w.video = document.createElement('video'); video.autoplay = true; video.muted = true; video.playsInline = true; video.disablePictureInPicture = true;
    video.setAttribute('aria-label', 'Live video: ' + target.title);
    const box = mk('div', 'viewer'), over = mk('div', 'mark-over'); over.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i++) over.append(mk('span', '', 'SNITCH · ' + who(myId())));
    box.append(video, over);
    w.status = mk('p', 's', 'Connecting…'); w.status.setAttribute('role', 'status');
    const sound = act('Turn sound on', 'row', () => { video.muted = !video.muted; sound.textContent = video.muted ? 'Turn sound on' : 'Turn sound off'; video.play().catch(() => {}); });
    w.node.append(w.status, box, sound);
    connect(w).catch(e => { if (watch === w) stopWatching(liveError(e)); });
  }
  async function connect(w){
    const joined = await BACKEND.joinStream(w.id);
    if (watch !== w) return BACKEND.leaveStream(w.id);
    watchBeat(w);
    const pc = w.pc = rtc();
    pc.addTransceiver('video', {direction:'recvonly'}); pc.addTransceiver('audio', {direction:'recvonly'});
    pc.ontrack = e => { if (w.video.srcObject !== e.streams[0]){ w.video.srcObject = e.streams[0]; w.video.play().catch(() => {}); } };
    pc.onconnectionstatechange = () => {
      if (watch !== w) return;
      if (pc.connectionState === 'connected'){ clearTimeout(w.patience); w.status.textContent = MOD.status.moderator ? 'You are seeing this as it happens.' : 'You are a few seconds behind live.'; }
      if (pc.connectionState === 'failed') stopWatching('The connection to this stream dropped.');
    };
    let answered = false;
    const line = await BACKEND.signal('live-' + joined.ticket, async msg => {
      if (msg.type !== 'answer' || answered) return;
      answered = true; clearInterval(w.retry);
      try { await pc.setRemoteDescription({type:'answer', sdp:msg.sdp}); } catch (e) { stopWatching('Could not connect to this stream.'); }
    });
    if (watch !== w) return line.close();
    w.line = line;
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (watch !== w) return;
    const ask = () => w.line && w.line.send({type:'offer', sdp:pc.localDescription.sdp});
    ask(); w.retry = setInterval(ask, BEAT);
    w.patience = setTimeout(() => stopWatching('Could not connect to this stream. Try again.'), 30000);
  }

  /* ---------- screens ---------- */
  function render(kind, body){
    if (!ROUTES.includes(kind)) return false;
    $('#subTitle').textContent = {live:'Live streams', golive:'Go live', watch:'Watching'}[kind];
    $('#subClose').dataset.go = kind === 'live' ? 'explore' : 'live';
    const note = t => body.append(mk('p', 's', t));
    if (!BACKEND.user()){ note('Sign in to watch or start a live stream.'); body.append(act('Sign in', 'cta', () => location.hash = 'signin')); return true; }

    if (kind === 'live'){
      if (problem) note(problem);
      if (!info){ if (!problem){ note('Loading…'); refresh(); } return true; }
      body.append(mk('h2', 'part', 'Live now'));
      if (!info.live.length) note('Nobody is live at the moment.');
      info.live.forEach(s => {
        const text = mk('span', '', s.title);
        text.append(mk('small', '', (s.mine ? 'Yours' : who(s.host)) + ' · since ' + new Date(s.started_at).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'})));
        const b = act('', 'row', () => { if (s.mine) return toast('That is your own stream'); target = {id:s.id, host:s.host, title:s.title}; location.hash = 'watch'; });
        b.append(text, mk('span', 'onair', 'Live'));
        body.append(b);
      });
      body.append(mk('h2', 'part', 'Your own'));
      note('Up to ' + info.viewers + ' people can watch, for up to ' + info.minutes + ' minutes. Nothing is recorded.');
      if (info.approved) body.append(act('Go live', 'cta', () => { ended = ''; location.hash = 'golive'; }));
      else if (info.requested) note('Your request to go live is waiting for a moderator.');
      else {
        note('A moderator has to approve your account before you can go live.');
        const [f, i] = field('What would you stream? (optional)', 300, 2);
        body.append(f, act('Ask to go live', 'cta', () => BACKEND.askToStream(i.value.trim() || null).then(() => { toast('Request sent'); i.blur(); return refresh(); }).catch(e => toast(liveError(e)))));
      }
      return true;
    }

    if (kind === 'golive'){
      if (host){ body.append(host.node); host.video.play().catch(() => {}); return true; }
      if (ended){ note(ended); body.append(act('Done', 'cta', () => { ended = ''; location.hash = 'live'; })); return true; }
      if (!info || !info.approved){ note('A moderator has to approve your account before you can go live.'); return true; }
      note('Read this before you start. Breaking these gets your stream ended and your account banned.');
      const ticks = ['I am somewhere I am allowed to film, and I will not film anywhere people expect privacy.',
        'I will not name, follow or point out anyone. If something is a crime or someone is in danger, I will call 999.',
        'I understand moderators can watch and end this at any time.'].map(t => {
          const l = mk('label', 'tick'), i = document.createElement('input'); i.type = 'checkbox'; l.append(i, mk('span', '', t)); body.append(l); return i; });
      const [f, title] = field('What is this stream? (no names)', 60);
      body.append(f);
      note('It appears where the map is centred, rounded to about 100 m. Up to ' + info.viewers + ' viewers, ' + info.minutes + ' minutes.' + (window.SNITCH_TURN ? '' : ' Viewers connect straight to your device, so they may be able to see your internet (IP) address.'));
      const go = act('Start streaming', 'cta', () => {
        if (!ticks.every(t => t.checked)) return toast('Tick all three first');
        if (title.value.trim().length < 3) return toast('Add a short title');
        if (!navigator.mediaDevices || !HTMLCanvasElement.prototype.captureStream) return toast('This browser cannot stream');
        go.disabled = true;
        goLive(title.value.trim(), new (window.AudioContext || window.webkitAudioContext)());
      });
      body.append(go);
      return true;
    }

    // watch
    if (!target){ note('Pick a stream from the list.'); return true; }
    body.append(mk('h2', 'part', target.title));
    note('Streamed by ' + who(target.host) + '. Do not record or repost it.');
    if (target.over){
      note(target.over);
      body.append(act('Try again', 'cta', () => { target.over = ''; renderSub('watch'); }));
    } else {
      if (!watch || watch.id !== target.id){ stopWatching(); startWatching(); }
      body.append(watch.node);
      watch.video.play().catch(() => {});
    }
    const t = target;
    body.append(act('Report this stream', 'row', () => reportFor({stream_id:t.id}, 'Live stream: ' + t.title)),
      act('Block ' + who(t.host), 'row danger', () => blockPerson(t.host, () => { stopWatching(); target = null; location.hash = 'live'; refresh(); })));
    if (MOD.status.moderator) body.append(act('End this stream (moderator)', 'row danger', () =>
      BACKEND.endStream(t.id).then(() => toast('Stream ended')).catch(e => toast(liveError(e)))));
    return true;
  }

  /* ---------- the moderator's part of the Moderation page ---------- */
  function loadMods(){
    return BACKEND.modStreams().then(m => { mods = m; if (location.hash === '#moderate') renderSub('moderate'); }).catch(() => { mods = null; });
  }
  function modSection(body){
    if (!mods) return;
    const done = (p, message) => p.then(() => { toast(message); return loadMods(); }).catch(e => toast(liveError(e)));
    body.append(mk('h2', 'part', 'Live streams (' + mods.live.length + ')'));
    if (!mods.live.length) body.append(mk('p', 's', 'Nobody is live.'));
    mods.live.forEach(s => {
      const card = mk('article', 'case');
      card.append(mk('b', '', s.title), mk('p', 's', who(s.host)),
        act('Watch', 'row', () => { target = {id:s.id, host:s.host, title:s.title}; location.hash = 'watch'; }),
        act('End the stream', 'row danger', () => done(BACKEND.endStream(s.id), 'Stream ended')));
      body.append(card);
    });
    if (mods.requests.length) body.append(mk('h2', 'part', 'Asking to go live'));
    mods.requests.forEach(r => {
      const card = mk('article', 'case');
      card.append(mk('b', '', who(r.user_id)));
      if (r.note) card.append(mk('div', 'msg', r.note));
      card.append(act('Allow', 'row', () => done(BACKEND.modStreamer(r.user_id, true), 'Allowed')),
        act('Refuse', 'row danger', () => done(BACKEND.modStreamer(r.user_id, false), 'Refused')));
      body.append(card);
    });
    mods.approved.forEach(id => body.append(act('Stop ' + who(id) + ' going live', 'row', () => done(BACKEND.modStreamer(id, false), 'Removed'))));
  }

  // leaving the screen stops streaming or watching: nothing carries on out of sight
  window.addEventListener('hashchange', () => {
    if (host && location.hash !== '#golive') stopHosting('Your stream ended because you left the screen.');
    if (watch && location.hash !== '#watch') stopWatching();
    if (location.hash === '#live' || location.hash === '#account') refresh();
    if (location.hash === '#moderate'){ mods = null; loadMods(); }
  });
  window.addEventListener('pagehide', () => { if (host) stopHosting(''); if (watch) stopWatching(); });
  $('#liveCount').addEventListener('click', () => location.hash = 'live');

  BACKEND.ready.then(() => {
    paintBadge();
    if (!BACKEND.user()) return;
    refresh();
    setInterval(() => { if (!document.hidden) refresh(); }, 20000);
  }).catch(() => {});

  return {ROUTES, render, modSection, loadMods};
})();
if (LIVE.ROUTES.includes(location.hash.slice(1))) show();
