// M6: reporting, account notices and appeals, and the moderator's page.
// The database enforces all of it (supabase/m6.sql): these screens only ask. Typed text is shown with textContent.
const MOD = {status:{moderator:false, banned:false, warnings:[], appeal:null}, target:null, queue:null};
const MOD_ROUTES = ['report', 'moderate', 'notices'];
const REASONS = {naming:'Names or identifies someone', harassment:'Harassment or targeting', private_place:'Filmed somewhere private',
  crime_without_ref:'A crime with no police reference', spam:'Spam or a scam', other:'Something else'};

// the same checks the database uses to flag text for a moderator
const IDENTIFYING = [
  /\b[a-z]{2}[0-9]{2} ?[a-z]{3}\b/i, /\b[A-Z][0-9]{1,3} ?[A-Z]{3}\b/, /\b[A-Z]{3} ?[0-9]{1,3}[A-Z]\b/,
  /\b[a-z]{1,2}[0-9][a-z0-9]? ?[0-9][a-z]{2}\b/i,
  /\b[0-9]{1,4}[a-z]? [A-Z][a-z]+ (Road|Street|Lane|Avenue|Close|Drive|Way|Court|Gardens|Place|Crescent|Terrace)\b/,
  /\b(Mr|Mrs|Ms|Miss|Dr)\.? [A-Z][a-z]+/, /\b((his|her|their) name is|named|goes by)\b/i,
  /(@[a-z0-9_.]{3,}|\b(instagram|snapchat|tiktok|facebook)\b)/i
];
// true when it is fine to send: either nothing looks identifying, or the person chooses to go on
const checkIdentifying = text => !IDENTIFYING.some(re => re.test(text))
  || confirm('This looks like it could identify someone (a name, number plate, address or account). Naming people gets accounts banned. Send it anyway? A moderator will check it.');

function reportFor(target, label){
  MOD.target = {...target, label, back:location.hash.slice(1) || 'explore'};
  location.hash = 'report';
}

function paintStatus(){
  const s = MOD.status, n = $('#acNotices'), m = $('#acModerate');
  if (n){ n.hidden = !(s.banned || s.warnings.length); n.querySelector('small').textContent = s.banned ? 'Your account is banned' : s.warnings.length + (s.warnings.length === 1 ? ' warning' : ' warnings'); }
  if (m) m.hidden = !s.moderator;
}
async function refreshStatus(){
  if (!BACKEND.user()) return;
  try {
    const before = JSON.stringify(MOD.status);
    MOD.status = await BACKEND.myStatus();
    paintStatus();
    if (JSON.stringify(MOD.status) !== before && location.hash === '#notices' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) renderSub('notices');
  } catch (e) { console.warn('account status', e.message || e); }   // before m6.sql is run
}

const modError = e => {
  const m = String((e && e.message) || e);
  return /report_exists/.test(m) ? 'You have already reported this'
    : /report_own/.test(m) ? 'That is your own'
    : /report_not_found/.test(m) ? 'That is no longer there'
    : /note_needed/.test(m) ? 'Write the warning in the note box first'
    : /cannot_ban_moderator/.test(m) ? 'A moderator cannot be banned'
    : /appeals_one_open|duplicate key/.test(m) ? 'You already have an appeal waiting'
    : /not_moderator/.test(m) ? 'Moderators only'
    : /schema cache|Could not find|does not exist/.test(m) ? 'Reporting is not set up in the database yet'
    : friendly(e);
};

function modRender(kind, body){
  if (!MOD_ROUTES.includes(kind)) return false;
  $('#subTitle').textContent = {report:'Report', moderate:'Moderation', notices:'Account notices'}[kind];
  $('#subClose').dataset.go = kind === 'report' ? (MOD.target ? MOD.target.back : 'explore') : 'account';
  const note = t => body.append(mk('p', 's', t));
  const head = t => body.append(mk('h2', 'part', t));
  if (!BACKEND.user()){ note('Sign in first.'); body.append(act('SIGN IN', 'cta', () => location.hash = 'signin')); return true; }

  if (kind === 'report'){
    const t = MOD.target;
    if (!t){ note('Use the Report button on a post or conversation.'); return true; }
    note(t.label);
    const pick = mk('fieldset', 'reasons'); pick.append(mk('legend', 's', 'What is wrong?'));
    Object.entries(REASONS).forEach(([key, label]) => {
      const l = mk('label', 'tick'), i = document.createElement('input'); i.type = 'radio'; i.name = 'reason'; i.value = key;
      l.append(i, mk('span', '', label)); pick.append(l);
    });
    const [f, details] = field('Anything else the moderator should know (optional)', 500, 3);
    note('The moderator sees what you report. If you report a conversation, they can read its messages. Footage is never stored, so say what was in it. If anyone is in danger, call 999.');
    const send = act('SEND REPORT', 'cta', () => {
      const chosen = pick.querySelector('input:checked');
      if (!chosen) return toast('Choose what is wrong');
      send.disabled = true;
      BACKEND.report({post_id:t.post_id || null, reply_id:t.reply_id || null, offer_id:t.offer_id || null, ...(t.stream_id && {stream_id:t.stream_id}), reason:chosen.value, details:details.value.trim() || null})
        .then(() => { toast('Report sent'); MOD.target = null; location.hash = t.back; })
        .catch(e => { toast(modError(e)); send.disabled = false; });
    });
    body.insertBefore(pick, body.lastChild); body.insertBefore(f, body.lastChild); body.append(send);
    return true;
  }

  if (kind === 'notices'){
    const s = MOD.status;
    if (s.banned) note('Your account is banned. You cannot post, reply, message or send footage.');
    if (!s.banned && !s.warnings.length) note('You have no notices.');
    if (s.warnings.length) head('Warnings');
    s.warnings.forEach(w => { const d = mk('div', 'msg', w.note); d.append(mk('small', '', fmtStamp(new Date(w.at)))); body.append(d); });
    if (s.appeal) note(s.appeal.status === 'open' ? 'Your appeal is waiting for a moderator.' : s.appeal.status === 'lifted' ? 'Your appeal was accepted.' : 'Your appeal was looked at and the decision stands.');
    if ((s.banned || s.warnings.length) && !(s.appeal && s.appeal.status === 'open')){
      head('Appeal');
      const [f, i] = field('Why should this be looked at again?', 500, 4);
      body.append(f, act('SEND APPEAL', 'cta', () => {
        if (!i.value.trim()) return toast('Write a few words first');
        BACKEND.appeal(i.value.trim()).then(() => { toast('Appeal sent'); i.blur(); return refreshStatus(); }).catch(e => toast(modError(e)));
      }));
    }
    return true;
  }

  // the moderator's page
  if (!MOD.status.moderator){ note('This page is for moderators.'); return true; }
  const q = MOD.queue;
  if (!q){ note('Loading…'); loadQueue(); return true; }
  const done = (p, message) => p.then(() => { toast(message); return loadQueue(); }).catch(e => toast(modError(e)));

  LIVE.modSection(body);
  head('Reports (' + q.reports.length + ')');
  if (!q.reports.length) note('Nothing waiting.');
  q.reports.forEach(r => {
    const card = mk('article', 'case');
    // older databases have no "target", so work it out from the ids
    const kindOf = r.target || (r.stream_id ? 'stream' : r.reply_id ? 'reply' : 'post');
    const what = kindOf === 'stream' ? 'A live stream' : r.offer_id ? 'Footage in a conversation' : kindOf === 'reply' ? (r.auto ? 'A reply' : 'A conversation') : 'A post';
    card.append(mk('b', '', what + ' · ' + REASONS[r.reason]));
    card.append(mk('p', 's', (r.account_deleted ? 'Account since deleted' : who(r.reported_user)) + (r.banned ? ' · banned' : '') + (r.warnings ? ' · ' + r.warnings + ' earlier warning' + (r.warnings > 1 ? 's' : '') : '') + ' · ' + fmtStamp(new Date(r.created_at))));
    if (r.snapshot) card.append(mk('div', 'msg', r.snapshot));
    (r.chat || []).forEach(m => { const d = mk('div', 'msg' + (m.reported ? '' : ' mine'), m.body); d.append(mk('small', '', m.reported ? who(r.reported_user) : 'The reporter')); card.append(d); });
    if (r.details) card.append(mk('p', 's', r.auto ? r.details : 'Reporter: ' + r.details));
    const [f, i] = field('Note (a warning is shown to them)', 300, 2);
    const go = (action, message) => done(BACKEND.modAct(r.id, action, i.value.trim() || null), message).then(() => { if (action === 'remove' || action === 'ban') hideRemoved(r, action); });
    card.append(f,
      act('Dismiss', 'row', () => go('dismiss', 'Dismissed')),
      ...(r.account_deleted ? [] : [act('Warn', 'row', () => go('warn', 'Warning sent'))]),
      act(kindOf === 'stream' ? 'End the stream' : kindOf === 'reply' ? 'Remove the conversation' : 'Remove the post', 'row danger', () => go('remove', 'Removed')),
      act(r.account_deleted ? 'Ban that email address' : 'Remove and ban ' + who(r.reported_user), 'row danger', () => { if (confirm('Ban ' + (r.account_deleted ? 'that email address' : who(r.reported_user)) + '? All their posts and open conversations are removed.')) go('ban', 'Removed and banned'); }));
    body.append(card);
  });

  if (q.appeals.length) head('Appeals');
  q.appeals.forEach(a => {
    const card = mk('article', 'case');
    card.append(mk('b', '', who(a.user_id)), mk('div', 'msg', a.body),
      act('Lift the ban', 'row', () => done(BACKEND.modUnban(a.user_id), 'Ban lifted')),
      act('Keep the decision', 'row', () => done(BACKEND.modUphold(a.id), 'Decision kept')));
    body.append(card);
  });
  if (q.banned.length) head('Banned');
  q.banned.forEach(id => body.append(act('Unban ' + who(id), 'row', () => done(BACKEND.modUnban(id), 'Ban lifted'))));
  if (q.log.length) head('Recent actions');
  q.log.forEach(l => note(fmtStamp(new Date(l.created_at)) + ' · ' + l.action + ' · ' + who(l.target_user) + (l.note ? ' · ' + l.note : '')));
  body.append(act('Check again', 'row', () => { loadQueue(); LIVE.loadMods(); }));
  return true;
}

function loadQueue(){
  return BACKEND.modQueue().then(q => { MOD.queue = q; if (location.hash === '#moderate') renderSub('moderate'); })
    .catch(e => toast(modError(e)));
}
// take what was just removed off the moderator's own map
function hideRemoved(r, action){
  SPOTS.forEach(p => { if (p.real && ((!r.reply_id && p.uid === r.post_id) || (action === 'ban' && p.author === r.reported_user))) p.gone = true; });
  refresh(); redraw();
}

$('#sheetReport').addEventListener('click', () => {
  const p = openSpot;
  if (!p || !p.real || p.own) return;
  closeSheet(); reportFor({post_id:p.uid}, 'Post: ' + p.story[0]);
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#account') refreshStatus();
  if (location.hash === '#moderate'){ MOD.queue = null; renderSub('moderate'); }
});
BACKEND.ready.then(async () => {
  if (!BACKEND.user()) return;
  await refreshStatus();
  if (MOD.status.banned) toast('Your account is banned. See Account notices');
  setInterval(() => { if (!document.hidden) refreshStatus(); }, 60000);
}).catch(() => {});
if (MOD_ROUTES.includes(location.hash.slice(1))) show();
