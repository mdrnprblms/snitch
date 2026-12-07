// First run: set up an alert area before anything else, so that SNITCH keeps working for someone who never opens it
// again. Step 1 is the distance, on the map (alerts.js). Step 2, for someone not signed in, is their email. Then done.
const TUTORIAL = {later:false, channels:null, sentTo:null, starting:false, applying:false, failed:false};
const AREA_KEY = 'snitchArea';   // an area chosen before signing in waits here for a week
const pendingArea = () => {
  try { const a = JSON.parse(localStorage.getItem(AREA_KEY)); return a && Date.now() - a.at < 7 * 864e5 ? a : null; } catch (e) { return null; }
};
const holdArea = a => { try { localStorage.setItem(AREA_KEY, JSON.stringify(a)); } catch (e) {} };
const dropArea = () => { try { localStorage.removeItem(AREA_KEY); } catch (e) {} };
const markSetup = () => { store.prefs.alertSetup = true; persist(); };
// not for someone who came to see one particular thing
const wantsSetup = () => BACKEND.mode === 'supabase' && !store.prefs.alertSetup && !TUTORIAL.later && !pendingArea() && !pendingRequest() && !new URLSearchParams(location.search).has('spot');

async function startSetup(){
  if (TUTORIAL.starting || ALERTS.picking || (typeof STREET !== 'undefined' && STREET.picking) || location.hash !== '#explore' || !wantsSetup()) return;
  TUTORIAL.starting = true;
  try {
    await BACKEND.ready;
    // a member who already has an area has no need of it
    if (BACKEND.user() && (await BACKEND.myAlerts()).areas.length) return markSetup();
    for (let i = 0; i < 60 && !theMap; i++) await new Promise(r => setTimeout(r, 300));
    if (theMap && location.hash === '#explore' && !ALERTS.picking) startPick(null, true);
  } catch (e) { console.warn('alert setup', e.message || e); }   // alerts not set up in the database: try another day
  finally { TUTORIAL.starting = false; }
}
function skipSetup(){
  markSetup(); endPick(); paintNudge();
  toast('You can set alerts up any time with the bell');
}
function chooseFirstArea(lat, lng, radius){
  holdArea({label:'Home', lat, lng, radius, at:Date.now()});
  markSetup();
  if (!BACKEND.user()){ endPick(); location.hash = 'setup'; return; }
  recordTerms();
  applyPendingArea();
}
// saves the waiting area to the account: straight away if signed in, otherwise after the sign-in link is opened
async function applyPendingArea(){
  const a = pendingArea();
  if (!a || !BACKEND.user() || TUTORIAL.applying) return;
  TUTORIAL.applying = true; TUTORIAL.failed = false;
  dropArea();   // taken first, so that two open tabs do not both save it
  try {
    if (typeof refreshPilot === 'function') await refreshPilot();   // an invite link must count first
    const have = (await BACKEND.myAlerts()).areas;
    const there = have.some(v => Math.abs(v.lat - a.lat) < .0015 && Math.abs(v.lng - a.lng) < .0025);
    if (!there && have.length < 3) await BACKEND.saveArea(null, a.label, a.lat, a.lng, a.radius);
    else if (!there) toast('You already have three areas, so this one was not added');
    markSetup(); endPick();
    ALERTS.data = null; await loadAlerts();
    if (location.hash === '#setup') renderSub('setup'); else location.hash = 'setup';
  } catch (e) {
    holdArea(a); TUTORIAL.failed = true; endPick();
    toast(alertError(e));   // a closed pilot sends them to the invite code page; the area is kept
    if (location.hash === '#setup') renderSub('setup');
  } finally { TUTORIAL.applying = false; }
}

function setupRender(kind, body){
  if (kind !== 'setup') return false;
  const note = t => body.append(mk('p', 's', t));
  const step = t => body.append(mk('p', 'eyebrow', t));
  const row = (label, sub, fn) => { const b = act('', 'row', fn), s = mk('span', '', label); if (sub) s.append(mk('small', '', sub)); b.append(s); return b; };
  $('#subClose').dataset.go = 'explore';
  const u = BACKEND.user(), waiting = pendingArea();
  if (!TUTORIAL.channels){
    BACKEND.alertChannels().catch(() => ({email:false, sms:false})).then(c => { TUTORIAL.channels = c; if (location.hash === '#setup' && !BACKEND.user()) renderSub('setup'); });
  }

  if (waiting && !u){
    $('#subTitle').textContent = 'Where should we tell you?';
    step('Step 2 · Your email');
    note('Your area: ' + radiusName(waiting.radius) + ' around the spot you chose. Add your email so that alerts can reach you when SNITCH is closed.');
    if (TUTORIAL.channels && !TUTORIAL.channels.email) note('Alert emails are not switched on yet. Until they are, requests in your area show under the bell when you open SNITCH.');
    if (TUTORIAL.sentTo){
      const p = mk('p', 'banner', 'Check your email');
      p.append(mk('small', '', 'We sent a link to ' + TUTORIAL.sentTo + '. Open it in this browser to switch your alerts on.'));
      body.append(p);
      codeEntry(body, TUTORIAL.sentTo);
    }
    const [f, i] = field('Email', 120);
    i.type = 'email'; i.autocomplete = 'email'; i.placeholder = 'you@example.com';
    const go = act(TUTORIAL.sentTo ? 'Send it again' : 'Email me a link', 'cta', () => {
      const email = i.value.trim();
      if (!email || !i.checkValidity()) return toast('Enter a valid email address');
      go.disabled = true;
      BACKEND.signIn(email).then(() => { TUTORIAL.sentTo = email; i.blur(); renderSub('setup'); }).catch(e => { toast(e.message); go.disabled = false; });
    });
    body.append(f, go);
    note('No password. The link creates your account if you are new. You must be 18 or over.');
    body.append(row('Change the area', null, () => startPick(null, true)), row('Not now', 'Your area is kept for a week', () => location.hash = 'explore'));
    return true;
  }

  if (waiting){
    $('#subTitle').textContent = 'Saving your area';
    note(TUTORIAL.failed ? 'Your area has not been saved yet.' : 'One moment…');
    if (TUTORIAL.failed) body.append(act('Try again', 'cta', applyPendingArea));
    else applyPendingArea();
    return true;
  }

  const d = u && ALERTS.data;
  if (!u || (d && !d.areas.length)){
    $('#subTitle').textContent = 'Set up alerts';
    note('Choose how far around you to watch. Then SNITCH tells you when someone there needs footage.');
    body.append(act('Choose my distance', 'cta', () => startPick(null, true)));
    return true;
  }
  $('#subTitle').textContent = 'You’re set';
  if (!d){ note(ALERTS.error || 'Loading…'); if (!ALERTS.error) loadAlerts(); return true; }
  const a = d.areas[0], byEmail = d.email && d.email_ready, byText = d.sms && d.sms_ready, byPush = PUSH.on;
  note('SNITCH is watching ' + radiusName(a.radius_m) + ' around ' + a.label + '. You can close it now.');
  note(byEmail || byText || byPush ? 'When someone asks for footage there, we ' + [byPush && 'notify this phone', byEmail && 'email ' + u.email, byText && 'text ' + d.phone].filter(Boolean).join(' and ') + '. Nothing to check.'
    : d.email_ready ? 'Alert emails are off, so requests only show when you open SNITCH.'
    : 'Alert emails are not switched on yet. Until they are, requests in your area show under the bell when you open SNITCH.');
  pushControl(body, true);
  const email = row('Email me', u.email, () => BACKEND.setAlertChannels(!d.email, null).then(loadAlerts).catch(e => toast(alertError(e))));
  email.setAttribute('role', 'switch'); email.setAttribute('aria-checked', d.email);
  const pill = mk('span', 'pill'); pill.setAttribute('aria-hidden', 'true'); email.append(pill);
  body.append(email);
  if (d.sms_ready && d.can_text && !d.phone) body.append(row('Add texts too', 'Confirm your mobile number', () => location.hash = 'alerts'));
  body.append(row('Add Work, or change the distance', 'Up to three areas', () => location.hash = 'alerts'));
  body.append(mk('h2', 'part', 'Keep SNITCH handy'));
  note('Add it to your home screen: on iPhone, tap Share, then Add to Home Screen. On Android, open the browser menu, then Add to Home screen.');
  body.append(act('Done', 'cta', () => location.hash = 'explore'));
  return true;
}

// a standing reminder on the map until there is an area
function paintNudge(){
  const b = $('#alertNudge'), u = BACKEND.user(), waiting = pendingArea();
  b.hidden = BACKEND.mode !== 'supabase' || (!!u && !(ALERTS.data && !ALERTS.data.areas.length));
  b.querySelector('span').textContent = waiting ? 'Finish your alerts' : 'Set up alerts';
}
$('#alertNudge').addEventListener('click', () => { if (pendingArea()) location.hash = 'setup'; else startPick(null, true); });

window.addEventListener('hashchange', () => { paintNudge(); startSetup(); });
BACKEND.ready.then(() => { paintNudge(); if (BACKEND.user() && pendingArea()) applyPendingArea(); else startSetup(); }).catch(() => {});
if (location.hash === '#setup') show();
