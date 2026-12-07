// DEV ONLY (never deployed): stands in for backend.js so signed-in screens can be tried locally with ?mock=1.
// State is shared between tabs (localStorage). Each tab picks its person: sessionStorage.mockUser = 'bbbb...'. It does NOT test the database rules.
const BACKEND = (() => {
  const A = 'aaaaaaaa-0000-0000-0000-000000000001', B = 'bbbbbbbb-0000-0000-0000-000000000002';
  const me = () => sessionStorage.mockUser || A;
  const now = () => new Date().toISOString();
  const fresh = () => ({posts:[{id:'1234567a-0000-0000-0000-000000000010', author:B, kind:'ask', category:'other', title:'Did anyone film the parade?', price_pence:500, lat:51.5131, lng:-0.1333, happened_at:now(), expires_at:new Date(Date.now() + 864e6).toISOString(), status:'open'}], replies:[], messages:[], mutes:[], blocks:[], offers:[]});
  const db = () => JSON.parse(localStorage.mockDb || 'null') || fresh();
  const save = d => { localStorage.mockDb = JSON.stringify(d); };
  const run = fn => { const d = db(), out = fn(d); save(d); return Promise.resolve(out); };
  let n = Date.now();
  const id = () => 'f' + (n++).toString(16);
  const blocked = (d, a, b) => d.blocks.some(x => (x.by === a && x.who === b) || (x.by === b && x.who === a));
  return {
    mode:'supabase', ready:Promise.resolve(), user:() => ({id:me(), email:'mock@example.test'}), onAuth:() => {},
    signIn:() => Promise.resolve(), signOut:() => Promise.resolve(),
    listPosts:() => run(d => d.posts.filter(p => p.status === 'open' && !blocked(d, me(), p.author))),
    createPost:p => run(d => { const row = {...p, id:id(), author:me(), status:'open', expires_at:new Date(Date.now() + 2592e6).toISOString()}; d.posts.push(row); return row; }),
    updatePost:(i, patch) => run(d => Object.assign(d.posts.find(p => p.id === i), patch)),
    deletePost:i => run(d => { d.posts = d.posts.filter(p => p.id !== i); }),
    report:() => Promise.resolve(),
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
