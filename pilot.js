// M11: the closed pilot. Invite codes, the feedback button, and the moderator's pilot page with its figures
// and support inbox. The database enforces all of it (supabase/m11.sql).
const PILOT = {info:null, figures:null, feedback:null, newCode:null};
const pilotError = e => {
  const m = String((e && e.message) || e);
  return /not_moderator/.test(m) ? 'Moderators only'
    : /feedback_length/.test(m) ? 'Write between 3 and 1000 characters'
    : /schema cache|Could not find|does not exist/.test(m) ? 'This is not set up in the database yet'
    : friendly(e);
};
const inviteLink = code => location.origin + location.pathname + '?invite=' + code;
const heldInvite = () => { try { return localStorage.getItem('snitchInvite'); } catch (e) { return null; } };
const dropInvite = () => { try { localStorage.removeItem('snitchInvite'); } catch (e) {} };

function paintInvite(){
  const i = PILOT.info;
  $('#acInvite').hidden = !(i && i.invite_required && !i.invited);
}
let checkingPilot = null;
function refreshPilot(){
  checkingPilot ||= checkPilot().finally(() => { checkingPilot = null; });
  return checkingPilot;
}
async function checkPilot(){
  if (!BACKEND.user()) return;
  try {
    PILOT.info = await BACKEND.pilotInfo();
    // used even while the pilot is open to all, because text alerts need it
    if (!PILOT.info.has_invite && heldInvite()){
      const ok = await BACKEND.redeemInvite(heldInvite()); dropInvite();
      if (ok){ PILOT.info.invited = PILOT.info.has_invite = true; toast('Your invite code worked. Welcome'); }
      else toast('That invite code has been used or cancelled');
    }
    paintInvite();
  } catch (e) { console.warn('pilot', e.message || e); }   // before m11.sql is run
}

function loadPilot(){
  return Promise.all([BACKEND.modPilot(), BACKEND.modFeedback()])
    .then(([f, inbox]) => { PILOT.figures = f; PILOT.feedback = inbox; if (location.hash === '#pilot') renderSub('pilot'); })
    .catch(e => toast(pilotError(e)));
}

function pilotRender(kind, body){
  if (!['invite', 'feedback', 'pilot'].includes(kind)) return false;
  const note = t => body.append(mk('p', 's', t));
  const head = t => body.append(mk('h2', 'part', t));
  $('#subTitle').textContent = {invite:'Invite code', feedback:'Feedback and help', pilot:'Pilot'}[kind];
  $('#subClose').dataset.go = kind === 'pilot' ? 'moderate' : 'account';
  if (!BACKEND.user()){ note('Sign in first.'); body.append(act('Sign in', 'cta', () => location.hash = 'signin')); return true; }

  if (kind === 'invite'){
    note('SNITCH is being tried out with a small group first. Enter the code you were given to post, reply and set alerts.');
    const [f, i] = field('Invite code', 12);
    i.autocapitalize = 'characters'; i.autocomplete = 'off';
    body.append(f, act('Join', 'cta', () => BACKEND.redeemInvite(i.value)
      .then(ok => { if (!ok) return toast('That code does not work. Check it and try again'); toast('You are in'); i.blur(); location.hash = 'explore'; return refreshPilot().then(() => { if (typeof applyPendingArea === 'function') applyPendingArea(); }); })
      .catch(e => toast(pilotError(e)))));
    return true;
  }

  if (kind === 'feedback'){
    note('Tell us what is broken, confusing or missing, or ask for help. A moderator reads it and may reply to your email address. To report a post or person, use its Report button instead. If anyone is in danger, call 999.');
    const [f, i] = field('Your message', 1000, 6);
    const send = act('Send', 'cta', () => {
      if (i.value.trim().length < 3) return toast('Write a few words first');
      send.disabled = true;
      BACKEND.sendFeedback(i.value.trim()).then(() => { toast('Sent. Thank you'); i.blur(); location.hash = 'account'; })
        .catch(e => { toast(pilotError(e)); send.disabled = false; });
    });
    body.append(f, send);
    return true;
  }

  // the moderator's pilot page
  if (!MOD.status.moderator){ note('This page is for moderators.'); return true; }
  const f = PILOT.figures;
  if (!f){ note('Loading…'); loadPilot(); return true; }
  const done = (p, message) => p.then(() => { toast(message); return loadPilot(); }).catch(e => toast(pilotError(e)));
  const figure = (value, label) => { const r = mk('div', 'row'); const s = mk('span', '', label); r.append(s, mk('span', 'amt', String(value))); body.append(r); };

  head('Go or no-go figures');
  figure(f.requests ? Math.round(f.matched / f.requests * 100) + '%' : 'None yet', 'Requests answered within 48 hours' + (f.requests ? ' (' + f.matched + ' of ' + f.requests + ')' : ''));
  figure(f.median_minutes == null ? 'None yet' : f.median_minutes < 120 ? f.median_minutes + ' min' : Math.round(f.median_minutes / 60) + ' h', 'Typical time to the first reply');
  figure(f.safety_reports, 'Safety reports waiting');
  head('Use');
  figure(f.members, 'Members');
  figure(f.invited, 'Members with an invite');
  figure(f.watching, 'Members watching an area');
  figure(f.alerts, 'Alerts in the last 7 days');
  figure(f.email_ready ? f.emails_today : 'Off', 'Emails sent today');
  figure(f.sms_ready ? f.texts_today : 'Off', 'Texts sent today');

  head('Invite codes');
  const uses = mk('label', 'field wide', 'How many people can use it'), pick = mk('select');
  [1, 5, 20, 100].forEach(n => { const o = mk('option', '', String(n)); o.value = n; pick.append(o); });
  uses.append(pick);
  const [nf, name] = field('Who it is for (only moderators see this)', 60);
  body.append(uses, nf, act('Make a code', 'cta', () => BACKEND.modCreateInvite(+pick.value, name.value.trim() || null)
    .then(code => { PILOT.newCode = code; name.blur(); return loadPilot(); }).catch(e => toast(pilotError(e)))));
  f.invites.forEach(v => {
    const card = mk('article', 'case');
    card.append(mk('b', '', v.code + (v.code === PILOT.newCode ? ' · new' : '')), mk('p', 's', v.uses + ' of ' + v.max_uses + ' used' + (v.note ? ' · ' + v.note : '')),
      act('Copy invite link', 'row', () => navigator.clipboard.writeText(inviteLink(v.code)).then(() => toast('Link copied')).catch(() => toast(inviteLink(v.code)))),
      act('Cancel this code', 'row danger', () => done(BACKEND.modRevokeInvite(v.code), 'Code cancelled')));
    body.append(card);
  });

  head('Closed pilot');
  const gate = act('', 'row', () => done(BACKEND.modSetPilot(!f.invite_required, f.area_name, f.lat, f.lng, f.radius_m), f.invite_required ? 'Open to everyone' : 'Invite codes are now needed'));
  gate.setAttribute('role', 'switch'); gate.setAttribute('aria-checked', f.invite_required);
  const label = mk('span', '', 'Invite code needed'); label.append(mk('small', '', 'To post, reply, stream or set alerts. Accounts that existed before this was set up are already in'));
  const pill = mk('span', 'pill'); pill.setAttribute('aria-hidden', 'true'); gate.append(label, pill);
  body.append(gate);
  note(f.lat == null ? 'Area: anywhere in the UK.' : 'Area: ' + (f.area_name || 'unnamed') + ', ' + radiusName(f.radius_m) + ' around ' + f.lat.toFixed(3) + ', ' + f.lng.toFixed(3) + '.');
  const c = mapCentre();
  note('To limit the pilot to one area, first move the map so the place is in the middle, then come back here.');
  const [af, an] = field('Area name', 40); an.value = f.area_name || '';
  const rl = mk('label', 'field wide', 'Distance from the middle of the map'), rs = mk('select');
  RADII.filter(r => r[0] >= 800 && r[0] <= 16000).forEach(([m, t]) => { const o = mk('option', '', t); o.value = m; rs.append(o); });
  rs.value = f.radius_m && [...rs.options].some(o => +o.value === f.radius_m) ? f.radius_m : 3200;
  rl.append(rs);
  body.append(af, rl, act('Limit to this area', 'row', () => {
    if (!an.value.trim()) return toast('Name the area first');
    if (!confirm('Only allow posts, streams and alert areas within ' + radiusName(+rs.value) + ' of ' + c.lat.toFixed(3) + ', ' + c.lng.toFixed(3) + '?')) return;
    an.blur(); done(BACKEND.modSetPilot(f.invite_required, an.value.trim(), +c.lat.toFixed(4), +c.lng.toFixed(4), +rs.value), 'Pilot area set');
  }));
  if (f.lat != null) body.append(act('Remove the area limit', 'row', () => done(BACKEND.modSetPilot(f.invite_required, null, null, null, null), 'Anywhere in the UK')));

  head('Support inbox (' + PILOT.feedback.length + ')');
  if (!PILOT.feedback.length) note('Nothing waiting.');
  PILOT.feedback.forEach(m => {
    const card = mk('article', 'case');
    card.append(mk('p', 's', (m.member ? 'Member ' + m.member.toUpperCase() : 'Deleted account') + ' · ' + fmtStamp(new Date(m.created_at))), mk('div', 'msg', m.body));
    if (m.reply_to){ const a = mk('a', 'row', 'Reply by email'); a.href = 'mailto:' + encodeURIComponent(m.reply_to).replace('%40', '@') + '?subject=' + encodeURIComponent('Your message to SNITCH'); card.append(a); }
    card.append(act('Done', 'row', () => done(BACKEND.modFeedbackDone(m.id), 'Marked as done')));
    body.append(card);
  });
  body.append(act('Check again', 'row', () => { PILOT.figures = null; renderSub('pilot'); }));
  return true;
}

{
  const params = new URLSearchParams(location.search), code = params.get('invite');
  if (code && /^[A-Za-z0-9]{8}$/.test(code)){
    try { localStorage.setItem('snitchInvite', code.toUpperCase()); } catch (e) {}
    params.delete('invite');
    history.replaceState(null, '', location.pathname + (String(params) ? '?' + params : '') + location.hash);
  }
}
window.addEventListener('hashchange', () => {
  if (location.hash === '#account') refreshPilot();
  if (location.hash === '#pilot'){ PILOT.figures = null; renderSub('pilot'); }
});
BACKEND.ready.then(refreshPilot).catch(() => {});
if (['#invite', '#feedback', '#pilot'].includes(location.hash)) show();
