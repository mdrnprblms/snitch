// Writes the deployed site's config.js from the workflow's environment.
const e = process.env;
let out = 'window.SNITCH_MAPS_KEY = ' + JSON.stringify(e.GOOGLE_MAPS_KEY.trim()) + ';\n'
  + 'window.SNITCH_SUPABASE = ' + JSON.stringify({url:e.SUPABASE_URL, anonKey:e.SUPABASE_ANON_KEY}) + ';\n';

// TURN_SERVERS can be strict JSON or the "iceServers: [...]" snippet a provider's dashboard shows.
const raw = (e.TURN_SERVERS || '').trim();
if (raw) {
  const list = raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1)
    .replace(/'/g, '"')
    .replace(/([{,]\s*)(urls|username|credential)\s*:/g, '$1"$2":')
    .replace(/,(\s*[}\]])/g, '$1');
  try {
    const servers = JSON.parse(list);
    if (!Array.isArray(servers) || !servers.every(s => s.urls)) throw new Error('not a server list');
    out += 'window.SNITCH_TURN = ' + JSON.stringify(servers) + ';\n';
    console.error('Backup relay: ' + servers.length + ' server entries');
  } catch (err) {
    // never print the value: it holds the relay login. A bad value must not stop the site deploying
    console.error('::warning::TURN_SERVERS could not be read, so the site was deployed without a backup relay.');
  }
}
process.stdout.write(out);
