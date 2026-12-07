// M4: replying to posts, the inbox, accept or decline, chat once accepted, block and mute.
// Everything people type is shown with textContent (through mk), never as HTML.
const INBOX = {replies:[], messages:[], mutes:[], blocks:[], offers:[], loaded:false, ready:true, thread:null, composeFor:null};
const INBOX_ROUTES = ['inbox', 'thread', 'compose', 'blocked'];
const CONTACTS = /(@|https?:\/\/|www\.|\d([ ().-]*\d){8,})/i;   // same rule as the database
store.seen = store.seen || {};

const myId = () => BACKEND.user() ? BACKEND.user().id : null;
const otherOf = r => r.sender === myId() ? r.owner : r.sender;
const who = id => id ? 'Member ' + String(id).slice(0, 4).toUpperCase() : 'Deleted account';
const titleOf = r => r.posts ? r.posts.title : 'A post that is no longer available';
const chatOf = r => INBOX.messages.filter(m => m.reply_id === r.id);
const STATUS = {pending:'Waiting for an answer', accepted:'Accepted', declined:'Declined', withdrawn:'Withdrawn'};

// the newest thing the other person did in a thread
const newsAt = r => {
  let t = 0;
  if (r.owner === myId()) t = Date.parse(r.created_at);
  else if (r.status !== 'pending' && r.status !== 'withdrawn') t = Date.parse(r.updated_at);
  chatOf(r).forEach(m => { if (m.sender !== myId()) t = Math.max(t, Date.parse(m.created_at)); });
  (INBOX.offers || []).forEach(o => { if (o.reply_id === r.id && o.sender !== myId()) t = Math.max(t, Date.parse(o.created_at)); });
  return t;
};
const unread = r => !INBOX.mutes.includes(otherOf(r)) && newsAt(r) > (store.seen[r.id] || 0);
const unreadCount = () => INBOX.replies.filter(unread).length;
const markSeen = r => { const t = newsAt(r); if (t > (store.seen[r.id] || 0)){ store.seen[r.id] = t; persist(); paintNews(); } };

function paintNews(){
  const n = unreadCount(), b = $('#explore [data-go="account"]'), s = $('#acInbox');
  if (b){ b.classList.toggle('news', n > 0); b.setAttribute('aria-label', n ? 'Account, ' + n + ' new in your inbox' : 'Account'); }
  if (s) s.textContent = n ? n + ' new' : 'Replies and messages';
}

const inboxError = e => {
  const m = String((e && e.message) || e);
  return /reply_no_contacts/.test(m) ? 'Leave out phone numbers, emails and links until you are accepted'
    : /post_closed/.test(m) ? 'That post is no longer open'
    : /duplicate key/.test(m) ? 'You have already replied to this post'
    : /relation .* does not exist|schema cache|Could not find the table/.test(m) ? 'The inbox is not set up in the database yet'
    : friendly(e);
};

let inboxBusy = false, inboxWarned = false;
async function refreshInbox(announce){
  if (!myId() || inboxBusy) return;
  inboxBusy = true;
  try {
    const before = unreadCount(), data = await BACKEND.loadInbox();
    const changed = JSON.stringify(data) !== JSON.stringify({replies:INBOX.replies, messages:INBOX.messages, mutes:INBOX.mutes, blocks:INBOX.blocks, offers:INBOX.offers});
    Object.assign(INBOX, data, {loaded:true, ready:true});
    paintNews();
    if (announce && unreadCount() > before) toast('Something new in your inbox');
    const h = location.hash.slice(1);
    // redraw an open inbox screen, but never while someone is typing in it
    if (changed && (h === 'inbox' || h === 'thread' || h === 'blocked') && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) renderSub(h);
  } catch (e) {
    INBOX.ready = false;
    if (!inboxWarned){ inboxWarned = true; console.warn('inbox', e.message || e); }
  } finally { inboxBusy = false; }
}

const act = (label, cls, fn) => { const b = mk('button', cls, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
const field = (label, max, rows) => {
  const f = mk('label', 'field wide', label), i = document.createElement(rows ? 'textarea' : 'input');
  i.maxLength = max; if (rows) i.rows = rows; f.append(i);
  return [f, i];
};

function threadRow(r){
  const last = chatOf(r).slice(-1)[0];
  const t = mk('span', '', titleOf(r));
  t.append(mk('small', '', (unread(r) ? 'New · ' : '') + STATUS[r.status] + ' · ' + (last ? last.body : r.message)));
  const b = act('', 'row', () => { INBOX.thread = r.id; location.hash = 'thread'; });
  b.append(t, mk('span', '', '›'));
  return b;
}

// target is a member's id (from a conversation or stream) or {post} for whoever wrote a post, whose id we are not given
function blockPerson(target, after){
  const post = target.post;
  if (!confirm('Block ' + (post ? 'the person who posted this' : who(target)) + '? You will not see each other’s posts or messages.')) return;
  (post ? BACKEND.blockPoster(post) : BACKEND.block(target)).then(() => {
    INBOX.replies.forEach(r => { if (post ? r.post_id === post : otherOf(r) === target) FOOTAGE.drop(r.id); });
    toast('Blocked'); return Promise.all([reloadPosts(), refreshInbox()]);
  }).then(after).catch(e => toast(inboxError(e)));
}

// renders the M4 screens into the sub page; returns false for every other screen
function inboxRender(kind, body){
  if (!INBOX_ROUTES.includes(kind)) return false;
  $('#subTitle').textContent = {inbox:'Inbox', thread:'Conversation', compose:'Reply', blocked:'Blocked and muted'}[kind];
  $('#subClose').dataset.go = kind === 'thread' ? 'inbox' : kind === 'compose' ? 'explore' : 'account';
  const note = t => body.append(mk('p', 's', t));
  if (!myId()){ note('Sign in to reply to posts and see your inbox.'); body.append(act('Sign in', 'cta', () => location.hash = 'signin')); return true; }

  if (kind === 'compose'){
    const p = INBOX.composeFor;
    if (!p){ note('Open a post on the map to reply to it.'); return true; }
    body.append(mk('h2', 'part', p.story[0]));
    note((p.sale ? 'Ask about this footage.' : 'Say what you have.') + ' No names, phone numbers, emails or links: you can chat once the reply is accepted. Footage of a crime needs a police reference first.');
    const [f, i] = field('Your reply', 280, 4);
    const send = act('Send reply', 'cta', () => {
      const text = i.value.trim();
      if (!text) return toast('Write a short reply first');
      if (CONTACTS.test(text)) return toast('Leave out phone numbers, emails and links until you are accepted');
      if (!checkIdentifying(text)) return;
      send.disabled = true;
      BACKEND.sendReply(p.uid, text).then(() => refreshInbox()).then(() => { toast('Reply sent'); location.hash = 'inbox'; })
        .catch(e => toast(inboxError(e))).finally(() => { send.disabled = false; });
    });
    body.append(f, send);
    return true;
  }

  if (!INBOX.ready){ note('The inbox could not be loaded. Check your connection and try again.'); return true; }

  if (kind === 'inbox'){
    const mine = INBOX.replies.filter(r => r.owner === myId()), sent = INBOX.replies.filter(r => r.sender === myId());
    if (!mine.length && !sent.length) note(INBOX.loaded ? 'Nothing here yet. Reply to a post on the map, or wait for someone to answer yours.' : 'Loading…');
    if (mine.length){ body.append(mk('h2', 'part', 'Replies to your posts')); mine.forEach(r => body.append(threadRow(r))); }
    if (sent.length){ body.append(mk('h2', 'part', 'Your replies')); sent.forEach(r => body.append(threadRow(r))); }
    body.append(act('Blocked and muted', 'row', () => location.hash = 'blocked'));
    return true;
  }

  if (kind === 'blocked'){
    if (!INBOX.blocks.length && !INBOX.mutes.length) note('You have not blocked or muted anyone.');
    const undo = (list, label, fn) => list.forEach(id => body.append(act(label + ' ' + who(id), 'row', () => fn(id).then(() => refreshInbox()).then(() => renderSub('blocked')).catch(e => toast(inboxError(e))))));
    undo(INBOX.blocks, 'Unblock', id => BACKEND.unblock(id));
    undo(INBOX.mutes, 'Unmute', id => BACKEND.unmute(id));
    return true;
  }

  const r = INBOX.replies.find(x => x.id === INBOX.thread);
  if (!r){ note('This conversation is not available.'); return true; }
  markSeen(r);
  const them = otherOf(r), iOwn = r.owner === myId();
  body.append(mk('h2', 'part', titleOf(r)));
  note((iOwn ? who(them) + ' replied to your post. ' : 'You replied to ' + who(them) + '. ') + STATUS[r.status] + '.');
  const bubble = (mine, text, at) => { const d = mk('div', 'msg' + (mine ? ' mine' : ''), text); d.append(mk('small', '', (mine ? 'You' : who(them)) + ' · ' + fmtStamp(new Date(at)))); body.append(d); };
  bubble(r.sender === myId(), r.message, r.created_at);
  chatOf(r).forEach(m => bubble(m.sender === myId(), m.body, m.created_at));
  const change = (status, done) => BACKEND.setReply(r.id, status).then(() => refreshInbox()).then(() => { toast(done); renderSub('thread'); }).catch(e => toast(inboxError(e)));
  if (r.status === 'pending' && iOwn) body.append(act('Accept', 'cta', () => change('accepted', 'Accepted')), act('Decline', 'row', () => change('declined', 'Declined')));
  if (r.status === 'pending' && !iOwn) body.append(act('Withdraw my reply', 'row', () => change('withdrawn', 'Withdrawn')));
  if (r.status !== 'accepted') FOOTAGE.drop(r.id);
  if (r.status === 'accepted'){
    body.append(FOOTAGE.panel(r));
    const [f, i] = field('Message', 500, 2);
    body.append(f, act('Send', 'cta', () => {
      const text = i.value.trim(); if (!text) return;
      BACKEND.sendMessage(r.id, text).then(() => { i.value = ''; i.blur(); return refreshInbox(); }).then(() => renderSub('thread')).catch(e => toast(inboxError(e)));
    }));
  }
  const muted = INBOX.mutes.includes(them);
  body.append(act(muted ? 'Unmute ' + who(them) : 'Mute ' + who(them) + ' (no new-message alerts)', 'row', () => (muted ? BACKEND.unmute(them) : BACKEND.mute(them)).then(() => refreshInbox()).then(() => renderSub('thread')).catch(e => toast(inboxError(e)))));
  body.append(act('Report this conversation', 'row', () => reportFor({reply_id:r.id}, 'Conversation with ' + who(them) + ' about: ' + titleOf(r))));
  body.append(act('Block ' + who(them), 'row danger', () => blockPerson(them, () => location.hash = 'inbox')));
  return true;
}

// the map sheet for a real post
function inboxSheet(p){
  const go = $('#sheetGo'), mine = INBOX.replies.find(r => r.post_id === p.uid && r.sender === myId());
  go.disabled = false;
  go.textContent = p.own ? 'Your post: see replies' : mine ? 'Replied: open conversation' : p.sale ? 'Ask for this footage' : 'Reply with footage';
}
function inboxGo(p){
  closeSheet();
  if (p.own){ location.hash = 'inbox'; return; }
  const mine = INBOX.replies.find(r => r.post_id === p.uid && r.sender === myId());
  if (mine){ INBOX.thread = mine.id; location.hash = 'thread'; return; }
  INBOX.composeFor = p; location.hash = 'compose';
}
$('#sheetBlock').addEventListener('click', () => { const p = openSpot; if (p && p.real && !p.own) blockPerson({post:p.uid}, closeSheet); });

BACKEND.ready.then(() => {
  if (!myId()) return;
  refreshInbox();
  setInterval(() => { if (!document.hidden) refreshInbox(true); }, 20000);
  setInterval(() => { if (!document.hidden && location.hash === '#thread') refreshInbox(true); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshInbox(true); });
}).catch(() => {});
if (INBOX_ROUTES.includes(location.hash.slice(1))) show();
