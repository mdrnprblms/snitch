// Sends SNITCH push notifications (docs/PUSH.md). GET gives the app the public key; POST sends whatever the database
// has queued. Nobody types or sees a secret: the key pair is made on first use and kept in a table only this function
// can read. Turn "Verify JWT" off for it. Calling it can only ever send what the database has already queued.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function keys() {
  const read = async () => {
    const { data, error } = await db.from('push_keys').select('public_key, private_key').maybeSingle();
    if (error) throw error;
    return data;
  };
  let found = await read();
  if (!found) {
    const made = webpush.generateVAPIDKeys();
    await db.from('push_keys').insert({ public_key: made.publicKey, private_key: made.privateKey });   // if two arrive at once, one wins
    found = await read();
  }
  return found!;
}

async function sendQueued() {
  const k = await keys();
  webpush.setVapidDetails('https://imgoingtosnit.ch/', k.public_key, k.private_key);
  // taking the rows as they are read means each notification goes once
  const { data: queued, error } = await db.from('push_queue').delete().gt('id', 0).select('user_id, title, body, url');
  if (error) throw error;
  for (const n of queued ?? []) {
    const { data: phones } = await db.from('push_subs').select('endpoint, p256dh, auth_key').eq('user_id', n.user_id);
    await Promise.all((phones ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } },
          JSON.stringify({ title: n.title, body: n.body, url: n.url }), { TTL: 86400, urgency: 'high', timeout: 10000 });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint);   // that phone has gone
        else console.warn('push failed', status, (e as Error).message);
      }
    }));
  }
}

Deno.serve(async (request) => {
  try {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method === 'GET') return reply({ key: (await keys()).public_key });
    if (request.method !== 'POST') return reply({ error: 'not allowed' }, 405);
    // answer at once and carry on: the database does not wait long
    const work = sendQueued().catch((e) => console.error('push queue', e.message ?? e));
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
    if (runtime) runtime.waitUntil(work); else await work;
    return reply({ ok: true }, 202);
  } catch (e) {
    console.error('push', (e as Error).message ?? e);
    return reply({ error: 'not ready' }, 500);
  }
});
