// M11: area alerts. Pick a place and a radius; when someone asks for footage inside it, you are told in the app,
// by email or by text. The database finds the matches and sends the messages (supabase/m11.sql).
const ALERTS = {data:null, error:null, unseen:0, picking:null, stop:null};
// what a radius can be, and how it reads
const RADII = [[200, '200 m'], [400, '400 m'], [800, 'Half a mile'], [1600, '1 mile'], [3200, '2 miles'], [4800, '3 miles'], [8000, '5 miles'], [16000, '10 miles'], [24000, '15 miles']];
const radiusName = m => (RADII.find(r => r[0] === m) || [0, m < 1000 ? m + ' m' : (m / 1609.34).toFixed(1) + ' miles'])[1];
const awayName = m => m < 1000 ? Math.max(100, Math.round(m / 100) * 100) + ' m' : (m / 1609.34).toFixed(1) + ' miles';

const alertError = e => {
  const m = String((e && e.message) || e);
  return /area_limit/.test(m) ? 'You can have three areas. Remove one first'
    : /area_name/.test(m) ? 'Use a short name: letters and numbers, no links'
    : /phone_number/.test(m) ? 'Enter a UK mobile number, starting 07'
    : /sms_off/.test(m) ? 'Text alerts are not switched on yet'
    : /sms_failed/.test(m) ? 'The text could not be sent. Try again tomorrow'
    : /schema cache|Could not find|does not exist/.test(m) ? 'Alerts are not set up in the database yet'
    : friendly(e);
};

function paintBell(){
  if (typeof paintNudge === 'function') paintNudge();
  const b = $('#alertsBtn');
  b.classList.toggle('news', ALERTS.unseen > 0);
  b.setAttribute('aria-label', ALERTS.unseen ? 'Alerts, ' + ALERTS.unseen + ' new' : 'Alerts');
  $('#acAlerts').textContent = ALERTS.unseen ? ALERTS.unseen + ' new' : 'Be told when someone near you needs footage';
}
async function loadAlerts(){
  if (!BACKEND.user()) return;
  try {
    const before = JSON.stringify(ALERTS.data), had = ALERTS.unseen;
    ALERTS.data = await BACKEND.myAlerts(); ALERTS.error = null;
    ALERTS.unseen = ALERTS.data.recent.filter(a => !a.seen).length;
    if (ALERTS.unseen > had && location.hash !== '#alerts') toast('New request in one of your alert areas');
    paintBell();
    // leave the screen alone while someone is typing in it
    if (['#alerts', '#setup'].includes(location.hash) && JSON.stringify(ALERTS.data) !== before && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) renderSub(location.hash.slice(1));
  } catch (e) {
    ALERTS.error = alertError(e);
    if (['#alerts', '#setup'].includes(location.hash)) renderSub(location.hash.slice(1));
  }
}

// ---------- choosing a place and radius on the map ----------
const metresPerPixel = () => {
  const b = theMap && theMap.getBounds();
  return b ? (b.getNorthEast().lat() - b.getSouthWest().lat()) * 111320 / $('#gmap').clientHeight : 0;
};
function drawRing(){
  const p = ALERTS.picking, ring = $('#areaRing'), scale = p && metresPerPixel();
  ring.hidden = !scale;
  if (!scale) return;
  const size = 2 * p.radius / scale;
  ring.style.width = ring.style.height = size + 'px';
}
// zoom so that the whole circle shows above the panel
function fitRing(){
  const scale = metresPerPixel();
  if (!scale) return;
  const box = $('#gmap'), wanted = 2 * ALERTS.picking.radius / (.6 * Math.min(box.clientWidth, box.clientHeight));
  theMap.setZoom(Math.max(6, Math.min(18, Math.floor(theMap.getZoom() + Math.log2(scale / wanted)))));
  drawRing();
}
function showRadius(){
  const i = +$('#areaRadius').value;
  ALERTS.picking.radius = RADII[i][0];
  $('#areaRadiusName').textContent = RADII[i][1];
  $('#areaRadius').setAttribute('aria-valuetext', RADII[i][1]);
  $('#areaRadius').style.setProperty('--p', (i / (RADII.length - 1) * 100) + '%');
}
// intro: the first step of the setup (tutorial.js), where the distance comes first and nothing else is asked
function startPick(area, intro){
  const count = ALERTS.data ? ALERTS.data.areas.length : 0, waiting = intro ? pendingArea() : null;
  ALERTS.picking = {id:area ? area.id : null, radius:area ? area.radius_m : waiting ? waiting.radius : intro ? 1600 : 800, intro:!!intro};
  location.hash = 'explore';
  setTimeout(() => {
    if (!ALERTS.picking) return;
    if (!theMap){ ALERTS.picking = null; return toast('The map is not ready yet. Try again in a moment'); }
    closeSheet(); closeTimer(); closeCities(); $('#mapOpts').hidden = true;
    if (!intro) touchedMap = true;   // finding your location must not move the map away from what you are choosing
    $('#explore').classList.add('picking');
    $('#areaSheet').hidden = false;
    $('#areaKind').textContent = intro ? 'Step 1 · Alerts' : 'Alert area';
    $('#areaTitle').textContent = intro ? 'Set it and forget it' : area ? 'Change this area' : 'Where should we watch?';
    $('#areaName').value = area ? area.label : ['Home', 'Work', 'Other'][count] || 'Other';
    $('#areaIntro').hidden = !intro; $('#areaMore').hidden = !intro; $('#areaNameField').hidden = !!intro;
    $('#areaHave').hidden = !!BACKEND.user();
    $('#areaHow').textContent = intro ? 'Drag the map to your home.' : 'Drag the map to the middle of your area.';
    $('#areaSave').textContent = intro ? 'Watch this area' : 'Save area';
    $('#areaShut').setAttribute('aria-label', intro ? 'Not now' : 'Cancel');
    $('#areaRemove').hidden = !area;
    $('#areaRadius').value = Math.max(0, RADII.findIndex(r => r[0] >= ALERTS.picking.radius));
    showRadius();
    if (area || waiting) flyTo((area || waiting).lat, (area || waiting).lng, 15);
    setTimeout(fitRing, 150);
    $('#areaSheet').focus({preventScroll:true});
  }, 60);
}
function endPick(){
  ALERTS.picking = null;
  $('#explore').classList.remove('picking');
  $('#areaSheet').hidden = true; $('#areaRing').hidden = true;
}
$('#areaRadius').max = RADII.length - 1;
$('#areaRadius').addEventListener('input', () => { showRadius(); fitRing(); });
$('#areaShut').addEventListener('click', () => { if (ALERTS.picking.intro) return skipSetup(); endPick(); location.hash = 'alerts'; });
$('#areaLater').addEventListener('click', () => skipSetup());
$('#areaHave').addEventListener('click', () => { TUTORIAL.later = true; endPick(); location.hash = 'signin'; });   // asked again once signed in, if there is no area
$('#areaSave').addEventListener('click', () => {
  const p = ALERTS.picking, name = $('#areaName').value.trim(), c = mapCentre(), b = $('#areaSave');
  if (!name && !p.intro) return toast('Give the area a name, such as Home');
  if (!inUK(c.lat, c.lng)) return toast('SNITCH only covers the UK for now');
  if (p.intro) return chooseFirstArea(c.lat, c.lng, p.radius);
  b.disabled = true;
  recordTerms();
  BACKEND.saveArea(p.id, name, c.lat, c.lng, p.radius)
    .then(() => { toast('Saved. You will be told about requests there'); endPick(); ALERTS.data = null; location.hash = 'alerts'; return loadAlerts(); })
    .catch(e => toast(alertError(e))).finally(() => { b.disabled = false; });
});
$('#areaRemove').addEventListener('click', () => {
  const p = ALERTS.picking;
  if (!confirm('Stop watching this area?')) return;
  BACKEND.deleteArea(p.id).then(() => { toast('Area removed'); endPick(); ALERTS.data = null; location.hash = 'alerts'; return loadAlerts(); }).catch(e => toast(alertError(e)));
});
addEventListener('keydown', e => { if (e.key === 'Escape' && ALERTS.picking) endPick(); });

// ---------- opening a request from an alert, an email or a text ----------
async function openRequest(uid){
  let p = SPOTS.find(s => s.uid === uid && !s.gone);
  if (!p){ addReal(await BACKEND.listPosts()); p = SPOTS.find(s => s.uid === uid && !s.gone); }
  if (!p) return toast('That request has been closed or removed');
  openSpotOnMap(p, 23, 0);
}

// ---------- the Alerts page ----------
function alertsRender(kind, body){
  if (kind !== 'alerts' && kind !== 'stop') return false;
  const note = t => body.append(mk('p', 's', t));
  const head = t => body.append(mk('h2', 'part', t));
  const row = (label, sub, fn, cls) => { const b = act(label, 'row' + (cls ? ' ' + cls : ''), fn); b.textContent = ''; const s = mk('span', '', label); if (sub) s.append(mk('small', '', sub)); b.append(s); return b; };

  if (kind === 'stop'){
    $('#subTitle').textContent = 'Stop alerts'; $('#subClose').dataset.go = 'landing';
    if (!ALERTS.stop){ note('Use the link in an alert email, or turn alerts off under Account, Alerts.'); return true; }
    note('Stop alert emails and texts from SNITCH? Your areas are kept, and you can turn them back on under Account, Alerts.');
    const b = act('Stop alerts', 'cta', () => {
      b.disabled = true;
      BACKEND.stopAlerts(ALERTS.stop).then(() => { ALERTS.stop = null; body.replaceChildren(mk('p', 's', 'Done. No more alert emails or texts will be sent.')); })
        .catch(e => { toast(alertError(e)); b.disabled = false; });
    });
    body.append(b);
    return true;
  }

  $('#subTitle').textContent = 'Alerts'; $('#subClose').dataset.go = 'account';
  note('Pick a place. When someone asks for footage there, SNITCH tells you, so you do not need to keep checking the map.');
  if (!BACKEND.user()){
    note('Choose your distance first, then add your email.');
    body.append(act(pendingArea() ? 'Finish setting up' : 'Choose my distance', 'cta', () => pendingArea() ? location.hash = 'setup' : startPick(null, true)),
      act('I already have an account', 'row', () => location.hash = 'signin'));
    return true;
  }
  const d = ALERTS.data;
  if (!d){ note(ALERTS.error || 'Loading…'); if (!ALERTS.error) loadAlerts(); else body.append(act('Try again', 'row', () => { ALERTS.error = null; renderSub('alerts'); })); return true; }

  head('Your areas');
  d.areas.forEach(a => body.append(row(a.label, radiusName(a.radius_m) + ' around the spot you chose · tap to change', () => startPick(a))));
  if (d.areas.length < 3) body.append(act(d.areas.length ? 'Add another area' : 'Choose an area', 'cta', () => startPick(null)));

  if (d.areas.length){
    head('How we tell you');
    note('In the app: always. At most 10 emails and 5 texts a day.');
    pushControl(body);
    const toggle = (label, sub, on, set) => {
      const b = row(label, sub, () => set(!on).then(loadAlerts).catch(e => toast(alertError(e))));
      b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on);
      const pill = mk('span', 'pill'); pill.setAttribute('aria-hidden', 'true'); b.append(pill);
      body.append(b);
    };
    toggle('Email', d.email_ready ? 'To ' + BACKEND.user().email : 'Not switched on yet: no emails are sent', d.email, v => BACKEND.setAlertChannels(v, null));
    if (d.phone){
      toggle('Text message', 'To ' + d.phone + (d.sms_ready ? '' : ' · not switched on yet'), d.sms, v => BACKEND.setAlertChannels(null, v));
      body.append(act('Remove my number', 'row', () => BACKEND.removePhone().then(loadAlerts).catch(e => toast(alertError(e)))));
    } else if (!d.sms_ready){
      note('Text messages are not switched on yet.');
    } else if (!d.can_text){
      note('Text alerts are for invited members for now.');
      body.append(act('Enter an invite code', 'row', () => location.hash = 'invite'));
    } else {
      const [f, i] = field('Your UK mobile number, for texts', 20);
      i.type = 'tel'; i.autocomplete = 'tel'; i.inputMode = 'tel';
      const send = act('Text me a code', 'row', () => {
        if (!i.value.trim()) return toast('Enter your mobile number');
        send.disabled = true;
        BACKEND.requestPhoneCode(i.value.trim()).then(() => { toast('Code sent'); i.blur(); return loadAlerts(); }).catch(e => toast(alertError(e))).finally(() => { send.disabled = false; });
      });
      body.append(f, send);
      if (d.pending){
        const [cf, c] = field('The 6 digit code we texted', 6);
        c.inputMode = 'numeric'; c.autocomplete = 'one-time-code';
        body.append(cf, act('Confirm number', 'cta', () => BACKEND.confirmPhoneCode(c.value.trim())
          .then(ok => { if (!ok) return toast('That code is wrong or too old'); toast('Number confirmed. Texts are on'); c.blur(); return loadAlerts(); })
          .catch(e => toast(alertError(e)))));
      }
    }
  }

  head('Recent');
  if (!d.recent.length) note(d.areas.length ? 'No requests in your areas yet.' : 'Nothing yet. Choose an area first.');
  d.recent.forEach(a => body.append(row((a.seen ? '' : 'New · ') + a.title,
    CATS[a.category] + ' · ' + awayName(a.distance_m) + ' from ' + a.label + ' · for ' + fmtStamp(new Date(a.happened_at)),
    () => openRequest(a.post_id).catch(e => toast(alertError(e))))));
  if (ALERTS.unseen){ ALERTS.unseen = 0; d.recent.forEach(a => { a.seen = true; }); paintBell(); BACKEND.alertsSeen().catch(() => {}); }
  return true;
}

// ---------- links from emails and texts ----------
{
  const params = new URLSearchParams(location.search), uuid = /^[0-9a-f-]{36}$/i;
  const post = params.get('post'), stop = params.get('stop');
  // kept for an hour, so that it survives signing in
  if (uuid.test(post || '')) try { localStorage.setItem('snitchPost', JSON.stringify({id:post, at:Date.now()})); } catch (e) {}
  if (uuid.test(stop || '')) ALERTS.stop = stop;
  if (post || stop){
    params.delete('post'); params.delete('stop');
    history.replaceState(null, '', location.pathname + (String(params) ? '?' + params : '') + location.hash);
    if (stop) location.hash = 'stop';
  }
}
function pendingRequest(){
  try { const p = JSON.parse(localStorage.getItem('snitchPost')); return p && Date.now() - p.at < 36e5 ? p.id : null; } catch (e) { return null; }
}
let askedToSignIn = false;
function openPending(){
  const id = pendingRequest();
  if (!id || location.hash !== '#explore') return;
  // ask once; after that a guest can still look at the map, and the link opens when they do sign in
  if (!BACKEND.user()){ if (!askedToSignIn){ askedToSignIn = true; toast('Sign in to see that request'); location.hash = 'signin'; } return; }
  try { localStorage.removeItem('snitchPost'); } catch (e) {}
  openRequest(id).catch(e => toast(alertError(e)));
}

window.addEventListener('hashchange', () => {
  if (ALERTS.picking && location.hash !== '#explore') endPick();
  if (location.hash === '#alerts'){ ALERTS.error = null; loadAlerts(); }
  if (location.hash === '#account') loadAlerts();
  openPending();
});
BACKEND.ready.then(() => {
  openPending();
  if (!BACKEND.user()) return;
  loadAlerts();
  setInterval(() => { if (!document.hidden) loadAlerts(); }, 60000);
}).catch(() => {});
if (['#alerts', '#stop'].includes(location.hash)) show();
