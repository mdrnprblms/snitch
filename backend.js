// Data layer. The rest of the app talks to BACKEND only, so the storage can change without touching screens.
// mode 'local': no server yet (demo). mode 'supabase': real accounts and posts, used when config.js sets window.SNITCH_SUPABASE.
// The Supabase half is written against Supabase's documented JS API but has NOT been run against a real project yet.
const BACKEND = (() => {
  const cfg = window.SNITCH_SUPABASE;
  const notReady = what => () => Promise.reject(new Error(what + ' needs the SNITCH backend, which is not connected yet.'));
  if (!cfg || !cfg.url || !cfg.anonKey) {
    return {
      mode:'local', ready:Promise.resolve(), user:() => null, onAuth:() => {},
      signIn:notReady('Signing in'), signOut:() => Promise.resolve(),
      listPosts:() => Promise.resolve([]), createPost:notReady('Posting'), updatePost:notReady('Editing'), deletePost:notReady('Deleting'),
      report:notReady('Reporting'), block:notReady('Blocking')
    };
  }
  let client = null, current = null; const listeners = [];
  const ready = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
    s.onload = async () => {
      client = window.supabase.createClient(cfg.url, cfg.anonKey);
      const { data } = await client.auth.getSession();
      current = data.session ? data.session.user : null;
      client.auth.onAuthStateChange((_e, session) => { current = session ? session.user : null; listeners.forEach(f => f(current)); });
      resolve();
    };
    s.onerror = () => reject(new Error('Could not load the backend library'));
    document.head.append(s);
  });
  const need = async () => { await ready; if (!current) throw new Error('Sign in first'); };
  return {
    mode:'supabase', ready, user:() => current, onAuth:f => listeners.push(f),
    // emails a one-time sign-in link: no passwords stored
    signIn: async email => { await ready; const { error } = await client.auth.signInWithOtp({ email, options:{ emailRedirectTo:location.origin + location.pathname } }); if (error) throw error; },
    signOut: async () => { await ready; await client.auth.signOut(); },
    listPosts: async () => {
      await ready;
      const { data, error } = await client.from('posts').select('id,kind,category,title,price_pence,lat,lng,happened_at,expires_at,status,author').eq('status', 'open').gt('expires_at', new Date().toISOString());
      if (error) throw error; return data;
    },
    createPost: async p => { await need(); const { data, error } = await client.from('posts').insert({ ...p, author:current.id }).select().single(); if (error) throw error; return data; },
    updatePost: async (id, patch) => { await need(); const { data, error } = await client.from('posts').update(patch).eq('id', id).select().single(); if (error) throw error; return data; },
    deletePost: async id => { await need(); const { error } = await client.from('posts').delete().eq('id', id); if (error) throw error; },
    report: async r => { await need(); const { error } = await client.from('reports').insert({ ...r, reporter:current.id }); if (error) throw error; },
    block: async id => { await need(); const { error } = await client.from('blocks').insert({ blocker:current.id, blocked:id }); if (error) throw error; }
  };
})();
