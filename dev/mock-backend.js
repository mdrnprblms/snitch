// DEV ONLY (never deployed): stands in for backend.js so signed-in screens can be tried locally with ?mock=1.
// State is shared between tabs (localStorage). Each tab picks its person: sessionStorage.mockUser = 'bbbb...'. It does NOT test the database rules.
const BACKEND = (() => {
  const A = 'aaaaaaaa-0000-0000-0000-000000000001', B = 'bbbbbbbb-0000-0000-0000-000000000002';
  // a frame named "mock:<id>" is that person, so two can sit side by side in one tab (dev/live-test.html)
  const me = () => (window.name.startsWith('mock:') ? window.name.slice(5) : sessionStorage.mockUser) || A;
  const now = () => new Date().toISOString();
  const fresh = () => ({posts:[{id:'1234567a-0000-0000-0000-000000000010', author:B, kind:'ask', category:'other', title:'Did anyone film the parade?', price_pence:500, lat:51.5131, lng:-0.1333, happened_at:now(), expires_at:new Date(Date.now() + 864e6).toISOString(), status:'open'}], replies:[], messages:[], mutes:[], blocks:[], offers:[], reports:[], warnings:[], appeals:[], banned:[], log:[]});
  const db = () => JSON.parse(localStorage.mockDb || 'null') || fresh();
  const save = d => { localStorage.mockDb = JSON.stringify(d); };
  const run = fn => { const d = db(), out = fn(d); save(d); return Promise.resolve(out); };
  let n = Date.now();
  const C = 'cccccccc-0000-0000-0000-000000000003';
  const logIt = (d, action, target_user, note) => d.log.unshift({action, target_user, note, created_at:now()});
  const id = () => 'f' + (n++).toString(16);
  const blocked = (d, a, b) => d.blocks.some(x => (x.by === a && x.who === b) || (x.by === b && x.who === a));
  const LIMITS = {viewers:5, minutes:10, per_day:5, delay_seconds:8};
  const streams = d => d.streams || (d.streams = []);
  const endIt = (d, i, by) => { const s = streams(d).find(x => x.id === i); if (s && s.status === 'live'){ s.status = 'ended'; s.by = by; } };
  const tidy = d => streams(d).forEach(s => { if (s.status === 'live' && (Date.parse(s.ends_at) < Date.now() || s.seen < Date.now() - 30000)){ s.status = 'ended'; s.by = 'lost'; } });
  return {
    mode:'supabase', ready:Promise.resolve(), user:() => me() === 'guest' ? null : {id:me(), email:'mock@example.test'}, onAuth:() => {},
    signIn:() => Promise.resolve(), signOut:() => Promise.resolve(),
    listPosts:() => run(d => d.posts.filter(p => p.status === 'open' && !blocked(d, me(), p.author)).map(({author, ...p}) => ({...p, mine:author === me()}))),
    acceptTerms:() => Promise.resolve(),
    alertChannels:() => Promise.resolve({email:true, sms:true}),
    pushKey:() => Promise.resolve('BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM'),
    savePush:() => Promise.resolve(), deletePush:() => Promise.resolve(), verifyCode:() => Promise.resolve(),
    // alerts and the pilot: just enough to try the screens. Nothing is sent
    myAlerts:() => run(d => {
      const x = d.alert || (d.alert = {}), a = x[me()] || (x[me()] = {areas:[], email:true, sms:false, phone:null, pending:false, seen:[]});
      const far = (p, r) => Math.min(...(p.path || [[p.lat, p.lng]]).map(([lat, lng]) => 111320 * Math.hypot(lat - r.lat, (lng - r.lng) * .62)));
      const recent = d.posts.filter(p => p.kind === 'ask' && p.status === 'open' && p.author !== me()).map(p => { const r = a.areas.find(v => far(p, v) <= v.radius_m);
        return r && {id:p.id, post_id:p.id, label:r.label, distance_m:Math.round(far(p, r)), seen:a.seen.includes(p.id), category:p.category, title:p.title, lat:p.lat, lng:p.lng, happened_at:p.happened_at}; }).filter(Boolean);
      return {...a, recent, email_ready:true, sms_ready:true, can_text:true};
    }),
    alertsSeen:() => run(d => { d.alert[me()].seen = d.posts.map(p => p.id); }),
    saveArea:(i, label, lat, lng, radius_m) => run(d => { const a = d.alert[me()], row = {id:i || id(), label, lat, lng, radius_m}; a.areas = i ? a.areas.map(r => r.id === i ? row : r) : [...a.areas, row]; return row.id; }),
    deleteArea:i => run(d => { d.alert[me()].areas = d.alert[me()].areas.filter(r => r.id !== i); }),
    setAlertChannels:(email, sms) => run(d => { const a = d.alert[me()]; if (email != null) a.email = email; if (sms != null) a.sms = sms && !!a.phone; }),
    requestPhoneCode:phone => run(d => { Object.assign(d.alert[me()], {pending:true, number:phone}); }),
    confirmPhoneCode:code => run(d => { const a = d.alert[me()]; if (code !== '123456') return false; Object.assign(a, {phone:'•••• ' + a.number.slice(-3), pending:false, sms:true}); return true; }),
    removePhone:() => run(d => { Object.assign(d.alert[me()], {phone:null, sms:false, pending:false}); }),
    stopAlerts:() => Promise.resolve(),
    pilotInfo:() => run(d => { const p = d.pilot || {}; return {invite_required:!!p.invite_required, has_invite:(p.in || []).includes(me()), invited:!p.invite_required || me() === C || (p.in || []).includes(me()), area:p.lat ? {name:p.area_name} : null}; }),
    redeemInvite:code => run(d => { const p = d.pilot || (d.pilot = {}), v = (p.invites || []).find(x => x.code === code.toUpperCase().trim() && x.uses < x.max_uses); if (!v) return false; v.uses++; (p.in = p.in || []).push(me()); return true; }),
    sendFeedback:body => run(d => { (d.feedback = d.feedback || []).push({id:id(), body, created_at:now(), member:me().slice(0, 4), reply_to:'mock@example.test'}); }),
    modPilot:() => run(d => { const p = d.pilot || {}; return {invite_required:!!p.invite_required, area_name:p.area_name || null, lat:p.lat ?? null, lng:p.lng ?? null, radius_m:p.radius_m ?? null, invites:p.invites || [],
      requests:4, matched:3, median_minutes:42, members:6, invited:(p.in || []).length, watching:Object.keys(d.alert || {}).length, alerts:5, email_ready:true, sms_ready:false, emails_today:3, texts_today:0, safety_reports:d.reports.filter(r => r.status === 'open').length}; }),
    modSetPilot:(invite_required, area_name, lat, lng, radius_m) => run(d => { d.pilot = {...d.pilot, invite_required, area_name, lat, lng, radius_m}; }),
    modCreateInvite:(max_uses, note) => run(d => { const p = d.pilot || (d.pilot = {}), code = Math.random().toString(36).slice(2, 10).toUpperCase(); (p.invites = p.invites || []).unshift({code, note, uses:0, max_uses}); return code; }),
    modRevokeInvite:code => run(d => { d.pilot.invites = d.pilot.invites.filter(x => x.code !== code); }),
    modFeedback:() => run(d => d.feedback || []),
    modFeedbackDone:i => run(d => { d.feedback = d.feedback.filter(x => x.id !== i); }),
    blockPoster:post => run(d => { d.blocks.push({by:me(), who:d.posts.find(p => p.id === post).author}); }),
    createPost:p => run(d => { if (d.banned.includes(me())) throw new Error('violates row-level security'); const row = {...p, id:id(), author:me(), status:'open', expires_at:new Date(Date.now() + 2592e6).toISOString()}; d.posts.push(row); return {...row, mine:true}; }),
    updatePost:(i, patch) => run(d => Object.assign(d.posts.find(p => p.id === i), patch)),
    deletePost:i => run(d => { d.posts = d.posts.filter(p => p.id !== i); }),
    report:r => run(d => {
      if (r.stream_id){ const s = d.streams.find(x => x.id === r.stream_id); d.reports.push({...r, id:id(), reported_user:s.host, snapshot:s.title, status:'open', auto:false, created_at:now()}); return; }
      const reply = d.replies.find(x => x.id === r.reply_id), post = d.posts.find(p => p.id === (reply ? reply.post_id : r.post_id));
      d.reports.push({...r, id:id(), post_id:post.id, reported_user:reply ? (reply.sender === me() ? reply.owner : reply.sender) : post.author,
        snapshot:reply ? reply.message : post.title, status:'open', auto:false, created_at:now()});
    }),
    myStatus:() => run(d => ({moderator:me() === C, banned:d.banned.includes(me()), warnings:d.warnings.filter(w => w.user === me()),
      appeal:d.appeals.filter(a => a.user_id === me()).slice(-1)[0] || null})),
    appeal:body => run(d => { d.appeals.push({id:id(), user_id:me(), body, status:'open', at:now()}); }),
    modQueue:() => run(d => ({
      reports:d.reports.filter(r => r.status === 'open').map(r => ({...r, banned:d.banned.includes(r.reported_user), warnings:d.warnings.filter(w => w.user === r.reported_user).length,
        chat:r.reply_id ? d.messages.filter(m => m.reply_id === r.reply_id).map(m => ({reported:m.sender === r.reported_user, body:m.body})) : null})),
      appeals:d.appeals.filter(a => a.status === 'open'), banned:d.banned, log:d.log})),
    modAct:(i, action, note) => { const d = db(), r = d.reports.find(x => x.id === i);
      if (action === 'warn' && !note) return Promise.reject(new Error('note_needed'));
      return run(d => {
        const rep = d.reports.find(x => x.id === i), who = rep.reported_user;
        if (action === 'warn') d.warnings.push({user:who, note, at:now()});
        if (rep.stream_id && (action === 'remove' || action === 'ban')) endIt(d, rep.stream_id, 'moderator');
        if (!rep.stream_id && (action === 'remove' || action === 'ban')){
          if (rep.reply_id) d.replies = d.replies.filter(x => x.id !== rep.reply_id);
          else d.posts.find(p => p.id === rep.post_id).status = 'removed';
        }
        if (action === 'ban'){
          d.banned.push(who);
          d.posts.forEach(p => { if (p.author === who) p.status = 'removed'; });
          d.replies = d.replies.filter(x => x.sender !== who && x.owner !== who);
        }
        rep.status = 'closed'; logIt(d, action, who, note);
      });
    },
    modUnban:t => run(d => { d.banned = d.banned.filter(x => x !== t); d.appeals.forEach(a => { if (a.user_id === t) a.status = 'lifted'; }); logIt(d, 'unban', t); }),
    modUphold:i => run(d => { const a = d.appeals.find(x => x.id === i); a.status = 'upheld'; logIt(d, 'appeal upheld', a.user_id); }),
    exportData:() => run(d => ({account:{id:me()}, posts:d.posts.filter(p => p.author === me())})),
    deleteAccount:() => run(d => { d.posts = d.posts.filter(p => p.author !== me()); d.replies = d.replies.filter(r => r.sender !== me() && r.owner !== me()); d.deleted = [...(d.deleted || []), me()]; }),
    streamStatus:() => run(d => { tidy(d); return {...LIMITS, approved:me() === C || (d.canStream || []).includes(me()), requested:(d.requests || []).some(r => r.user_id === me()),
      live:streams(d).filter(s => s.status === 'live' && !blocked(d, me(), s.host)).map(s => ({...s, mine:s.host === me()}))}; }),
    askToStream:note => run(d => { (d.requests = d.requests || []).push({user_id:me(), note, at:now()}); }),
    goLive:(title, lat, lng) => run(d => {
      if (me() !== C && !(d.canStream || []).includes(me())) throw new Error('not_approved');
      const s = {id:id(), host:me(), title, lat, lng, started_at:now(), ends_at:new Date(Date.now() + LIMITS.minutes * 60000).toISOString(), status:'live', viewers:[], seen:Date.now()};
      streams(d).push(s); return {...LIMITS, id:s.id, ends_at:s.ends_at};
    }),
    joinStream:i => run(d => {
      tidy(d); const s = streams(d).find(x => x.id === i);
      if (!s || s.status !== 'live') throw new Error('stream_over');
      let v = s.viewers.find(x => x.viewer === me());
      if (v && v.kicked) throw new Error('stream_kicked');
      if (!v) s.viewers.push(v = {viewer:me(), moderator:me() === C});
      v.ticket = id(); v.seen = Date.now();
      return {ticket:v.ticket, host:s.host, title:s.title, ends_at:s.ends_at};
    }),
    streamBeat:i => run(d => {
      tidy(d); const s = streams(d).find(x => x.id === i);
      if (!s) return {state:'ended'};
      if (s.host === me()){
        if (s.status !== 'live') return {state:'ended', by:s.by};
        s.seen = Date.now();
        return {state:'live', viewers:s.viewers.filter(v => !v.kicked && v.seen > Date.now() - 15000 && !blocked(d, me(), v.viewer))};
      }
      const v = s.viewers.find(x => x.viewer === me());
      if (v && v.kicked) return {state:'kicked'};
      if (!v || s.status !== 'live' || blocked(d, me(), s.host)) return {state:'ended', by:s.by};
      v.seen = Date.now(); return {state:'live'};
    }),
    leaveStream:i => run(d => { const s = streams(d).find(x => x.id === i), v = s && s.viewers.find(x => x.viewer === me()); if (v) v.seen = 0; }),
    endStream:i => run(d => { const s = streams(d).find(x => x.id === i); if (s.host !== me()) logIt(d, 'ended stream', s.host, s.title); endIt(d, i, s.host === me() ? 'host' : 'moderator'); }),
    kickViewer:(i, who) => run(d => { const v = streams(d).find(x => x.id === i).viewers.find(x => x.viewer === who); if (v) v.kicked = true; }),
    modStreams:() => run(d => { tidy(d); return {live:streams(d).filter(s => s.status === 'live'), requests:d.requests || [], approved:d.canStream || []}; }),
    modStreamer:(t, allowed) => run(d => { d.requests = (d.requests || []).filter(r => r.user_id !== t); d.canStream = (d.canStream || []).filter(x => x !== t); if (allowed) d.canStream.push(t); logIt(d, allowed ? 'allowed streaming' : 'refused streaming', t); }),
    block:who => run(d => { d.blocks.push({by:me(), who}); }),
    unblock:who => run(d => { d.blocks = d.blocks.filter(x => !(x.by === me() && x.who === who)); }),
    mute:who => run(d => { d.mutes.push({by:me(), who}); }),
    unmute:who => run(d => { d.mutes = d.mutes.filter(x => !(x.by === me() && x.who === who)); }),
    loadInbox:() => run(d => {
      const replies = d.replies.filter(r => (r.sender === me() || r.owner === me()) && !blocked(d, r.sender, r.owner))
        .map(r => { const p = d.posts.find(x => x.id === r.post_id) || {}; return {...r, posts:{title:p.title, kind:p.kind, category:p.category}}; });
      return {replies, messages:d.messages.filter(m => replies.some(r => r.id === m.reply_id)), mutes:d.mutes.filter(x => x.by === me()).map(x => x.who), blocks:d.blocks.filter(x => x.by === me()).map(x => x.who), offers:(d.offers || []).filter(o => replies.some(r => r.id === o.reply_id))};
    }),
    sendReply:(post_id, message) => run(d => { d.replies.push({id:id(), post_id, message, sender:me(), owner:d.posts.find(p => p.id === post_id).author, status:'pending', created_at:now(), updated_at:now()}); }),
    setReply:(i, status) => run(d => { Object.assign(d.replies.find(r => r.id === i), {status, updated_at:now()}); }),
    sendMessage:(reply_id, body) => run(d => { d.messages.push({id:id(), reply_id, body, sender:me(), created_at:now()}); }),
    createOffer:o => run(d => { const row = {...o, id:id(), sender:me(), status:'open', created_at:now(), expires_at:new Date(Date.now() + 9e5).toISOString()}; (d.offers = d.offers || []).push(row); return row; }),
    setOffer:(i, status) => run(d => { const o = (d.offers || []).find(x => x.id === i); if (o) o.status = status; }),
    offerOpen:i => run(d => (d.offers || []).some(o => o.id === i && o.status === 'open')),
    signal:(topic, onMessage) => { const ch = new BroadcastChannel(topic); ch.onmessage = e => onMessage(e.data); return Promise.resolve({send:m => ch.postMessage(m), close:() => ch.close()}); }
  };
})();
