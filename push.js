// Alerts as phone notifications, and signing in with the code from the email (an app on an iPhone home screen
// cannot receive the emailed link, which opens in Safari instead).
const PUSH = {on:false, busy:false};
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// on iPhone and iPad, notifications only work once the site has been added to the home screen
const needsHomeScreen = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.standalone || matchMedia('(display-mode: standalone)').matches);
const keyBytes = key => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4)), c => c.charCodeAt(0));
const repaintPush = () => { if (['#alerts', '#setup'].includes(location.hash)) renderSub(location.hash.slice(1)); };

async function currentPush(){
  const reg = pushSupported() && await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
async function enablePush(){
  if (PUSH.busy) return;
  PUSH.busy = true;
  try {
    // asked first, while the tap still counts
    if (await Notification.requestPermission() !== 'granted') return toast('Notifications are blocked. Allow them for SNITCH in your settings');
    const key = await BACKEND.pushKey();
    await navigator.serviceWorker.register('sw.js');
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:keyBytes(key)});
    await BACKEND.savePush(sub.toJSON());
    PUSH.on = true;
    toast('Notifications are on for this phone');
  } catch (e) {
    toast(/push_off|Failed to fetch|schema cache|Could not find|does not exist/.test(String(e.message || e)) ? 'Notifications are not switched on yet' : 'Notifications could not be turned on. Try again');
    console.warn('push', e.message || e);
  } finally { PUSH.busy = false; repaintPush(); }
}
async function disablePush(){
  try {
    const sub = await currentPush();
    if (sub){ await BACKEND.deletePush(sub.endpoint); await sub.unsubscribe(); }
    PUSH.on = false;
  } catch (e) { toast('That did not work. Try again'); }
  repaintPush();
}
// the control on the Alerts page and at the end of the setup
function pushControl(body, prominent){
  const note = t => body.append(mk('p', 's', t));
  if (needsHomeScreen()) return note('For notifications on iPhone: tap Share, then Add to Home Screen. Open SNITCH from there, sign in with the code from the email, and turn them on.');
  if (!pushSupported()) return note('This browser cannot show notifications. Email alerts still work.');
  if (Notification.permission === 'denied') return note('Notifications are blocked for SNITCH. Allow them in your phone or browser settings.');
  if (prominent && !PUSH.on) return body.append(act('Turn on notifications', 'cta', enablePush));
  const b = act('', 'row', () => PUSH.on ? disablePush() : enablePush()), s = mk('span', '', 'Notifications on this phone'), pill = mk('span', 'pill');
  s.append(mk('small', '', 'Free, and they arrive straight away'));
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', PUSH.on); pill.setAttribute('aria-hidden', 'true');
  b.append(s, pill); body.append(b);
}

// under "check your email": type the code instead of using the link
function codeEntry(body, email){
  body.querySelector('.codebox')?.remove();
  const box = mk('div', 'codebox'), [f, i] = field('Or type the code from the email', 10);
  i.inputMode = 'numeric'; i.autocomplete = 'one-time-code';
  const go = act('Sign in with the code', 'row', () => {
    const code = i.value.replace(/\s/g, '');
    if (!/^[0-9]{6,10}$/.test(code)) return toast('Enter the code from the email');
    go.disabled = true;
    BACKEND.verifyCode(email, code).catch(() => { toast('That code is wrong or too old'); go.disabled = false; });   // signing in reloads the page
  });
  box.append(f, go);
  body.append(box);
}

// keeps the server's record current, and moves this phone to whoever is signed in now
BACKEND.ready.then(async () => {
  if (!BACKEND.user()) return;
  const sub = await currentPush();
  if (!sub || Notification.permission !== 'granted') return;
  await BACKEND.savePush(sub.toJSON());
  PUSH.on = true; repaintPush();
}).catch(e => console.warn('push', e.message || e));
