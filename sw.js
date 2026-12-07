// Offline shell: the app's own files are kept on the device so it opens without a connection.
// Network first, so a new version is used as soon as there is one. Only this site's files are ever stored:
// nothing from the database, the map, footage or relays passes through here.
const CACHE = 'snitch-shell-5';
const SHELL = ['./', 'index.html', 'styles.css', 'config.js', 'streets.js', 'policy.js', 'backend.js', 'app.js',
  'footage.js', 'inbox.js', 'moderation.js', 'live.js', 'data.js', 'alerts.js', 'pilot.js', 'tutorial.js', 'street.js', 'push.js', 'logo.webp', 'logo2.webp', 'logo3.webp', 'figure.webp', 'manifest.webmanifest', 'icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = url.origin + url.pathname;   // never keyed by what is after "?"
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok){ const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); }
    return res;
  }).catch(() => caches.match(key).then(hit => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});

// alerts as notifications (supabase/functions/push sends them)
self.addEventListener('push', e => {
  let n = {};
  try { n = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(n.title || 'SNITCH', {body:n.body || 'Someone nearby needs footage', icon:'icon-192.png', badge:'icon-192.png', tag:n.url, data:{url:n.url}}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  let to = new URL(self.registration.scope);
  try { const u = new URL(e.notification.data.url); if (u.origin === location.origin) to = u; } catch (x) {}
  e.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(open =>
    open.length ? open[0].focus().then(w => w.navigate(to.href)).catch(() => self.clients.openWindow(to.href)) : self.clients.openWindow(to.href)));
});
