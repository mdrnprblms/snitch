// Data layer. The rest of the app talks to BACKEND only, so the storage can change without touching screens.
// mode 'local': no server yet (demo). mode 'supabase': real accounts and posts, used when config.js sets window.SNITCH_SUPABASE.
const BACKEND = (() => {
  const cfg = window.SNITCH_SUPABASE;
  const notReady = what => () => Promise.reject(new Error(what + ' needs the SNITCH backend, which is not connected yet.'));
  if (!cfg || !cfg.url || !cfg.anonKey) {
    return {
      mode:'local', ready:Promise.resolve(), user:() => null, onAuth:() => {},
      signIn:notReady('Signing in'), signOut:() => Promise.resolve(),
      listPosts:() => Promise.resolve([]), createPost:notReady('Posting'), updatePost:notReady('Editing'), deletePost:notReady('Deleting'),
      report:notReady('Reporting'), block:notReady('Blocking'), blockPoster:notReady('Blocking'), acceptTerms:() => Promise.resolve(), unblock:notReady('Blocking'), mute:notReady('Muting'), unmute:notReady('Muting'),
      loadInbox:() => Promise.resolve({replies:[], messages:[], mutes:[], blocks:[]}), sendReply:notReady('Replying'), setReply:notReady('Replying'), sendMessage:notReady('Messaging'),
      createOffer:notReady('Sending footage'), setOffer:notReady('Sending footage'), offerOpen:notReady('Sending footage'), signal:notReady('Sending footage'),
      myStatus:notReady('Accounts'), appeal:notReady('Appealing'), modQueue:notReady('Moderating'), modAct:notReady('Moderating'), modUnban:notReady('Moderating'), modUphold:notReady('Moderating'),
      streamStatus:notReady('Live streams'), askToStream:notReady('Live streams'), goLive:notReady('Live streams'), joinStream:notReady('Live streams'), streamBeat:notReady('Live streams'),
      leaveStream:notReady('Live streams'), endStream:notReady('Live streams'), kickViewer:notReady('Live streams'), modStreams:notReady('Moderating'), modStreamer:notReady('Moderating'),
      exportData:notReady('Downloading your data'), deleteAccount:notReady('Deleting your account'),
      myAlerts:notReady('Alerts'), alertsSeen:notReady('Alerts'), saveArea:notReady('Alerts'), deleteArea:notReady('Alerts'), setAlertChannels:notReady('Alerts'),
      pushKey:notReady('Notifications'), savePush:notReady('Notifications'), deletePush:notReady('Notifications'), verifyCode:notReady('Signing in'), alertChannels:notReady('Alerts'), requestPhoneCode:notReady('Alerts'), confirmPhoneCode:notReady('Alerts'), removePhone:notReady('Alerts'), stopAlerts:notReady('Alerts'),
      pilotInfo:notReady('The pilot'), redeemInvite:notReady('Invite codes'), sendFeedback:notReady('Feedback'), modPilot:notReady('Moderating'), modSetPilot:notReady('Moderating'),
      modCreateInvite:notReady('Moderating'), modRevokeInvite:notReady('Moderating'), modFeedback:notReady('Moderating'), modFeedbackDone:notReady('Moderating')
    };
  }
  let client = null, current = null; const listeners = [];
  // crime reference numbers are deliberately not readable, so columns are always named
  const POST = 'id,kind,category,title,price_pence,lat,lng,happened_at,expires_at,status';
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  const ready = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
    s.integrity = 'sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV';
    s.crossOrigin = 'anonymous';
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
  const forgetPush = async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
      if (!sub) return;
      await client.rpc('delete_push', { endpoint:sub.endpoint });
      await sub.unsubscribe();
    } catch (e) {}   // no notifications on this browser
  };
  return {
    mode:'supabase', ready, user:() => current, onAuth:f => listeners.push(f),
    // emails a one-time sign-in link: no passwords stored
    signIn: async email => { await ready; const { error } = await client.auth.signInWithOtp({ email, options:{ emailRedirectTo:location.origin + location.pathname } }); if (error) throw error; },
    verifyCode: async (email, token) => { await ready; const { error } = await client.auth.verifyOtp({ email, token, type:'email' }); if (error) throw error; },
    // signing out also stops this phone being notified, so the next person to use it gets nothing of yours
    signOut: async () => { await ready; await forgetPush(); await client.auth.signOut(); },
    pushKey: async () => { const r = await fetch(cfg.url + '/functions/v1/push'); if (!r.ok) throw new Error('push_off'); return (await r.json()).key; },
    savePush: async s => { await need(); ok(await client.rpc('save_push', { endpoint:s.endpoint, p256dh:s.keys.p256dh, auth_key:s.keys.auth })); },
    deletePush: async endpoint => { await need(); ok(await client.rpc('delete_push', { endpoint })); },
    listPosts: async () => {
      await ready;
      const { data, error } = await client.rpc('map_posts');
      if (!error) return data;
      if (error.code !== 'PGRST202') throw error;
      // only until supabase/m10-risks.sql has been run: the old direct read
      const old = ok(await client.from('posts').select(POST + ',author').eq('status', 'open').gt('expires_at', new Date().toISOString()));
      return old.map(({ author, ...r }) => ({ ...r, mine:!!current && author === current.id }));
    },
    createPost: async p => { await need(); const { data, error } = await client.from('posts').insert({ ...p, author:current.id }).select(p.path ? POST + ',path,street' : POST).single(); if (error) throw error; return { ...data, mine:true }; },
    updatePost: async (id, patch) => { await need(); const { data, error } = await client.from('posts').update(patch).eq('id', id).select(POST).single(); if (error) throw error; return data; },
    deletePost: async id => { await need(); const { error } = await client.from('posts').delete().eq('id', id); if (error) throw error; },
    report: async r => { await need(); const { error } = await client.from('reports').insert({ ...r, reporter:current.id }); if (error) throw error; },
    blockPoster: async post => { await need(); ok(await client.rpc('block_poster', { post })); },
    block: async id => { await need(); ok(await client.from('blocks').upsert({ blocker:current.id, blocked:id }, { ignoreDuplicates:true })); },
    unblock: async id => { await need(); ok(await client.from('blocks').delete().eq('blocker', current.id).eq('blocked', id)); },
    mute: async id => { await need(); ok(await client.from('mutes').upsert({ muter:current.id, muted:id }, { ignoreDuplicates:true })); },
    unmute: async id => { await need(); ok(await client.from('mutes').delete().eq('muter', current.id).eq('muted', id)); },
    // everything the inbox shows; the database only returns rows that involve you
    loadInbox: async () => {
      await need();
      const [r, m, mu, bl, of] = await Promise.all([
        client.from('replies').select('id,post_id,sender,owner,message,status,created_at,updated_at,posts(title,kind,category)').order('created_at', { ascending:false }).limit(100),
        client.from('messages').select('id,reply_id,sender,body,created_at').order('created_at', { ascending:false }).limit(500),
        client.from('mutes').select('muted'),
        client.from('blocks').select('blocked'),
        client.from('footage_offers').select('id,reply_id,sender,media,bytes,shows_crime,status,created_at,expires_at').order('created_at', { ascending:false }).limit(50)
      ]);
      return { replies:ok(r), messages:ok(m).reverse(), mutes:ok(mu).map(x => x.muted), blocks:ok(bl).map(x => x.blocked), offers:of.error ? [] : of.data };
    },
    sendReply: async (post_id, message) => { await need(); ok(await client.from('replies').insert({ post_id, message, sender:current.id })); },
    setReply: async (id, status) => { await need(); ok(await client.from('replies').update({ status }).eq('id', id).select('id').single()); },
    sendMessage: async (reply_id, body) => { await need(); ok(await client.from('messages').insert({ reply_id, body, sender:current.id })); },
    myStatus: async () => { await need(); return ok(await client.rpc('my_status')); },
    appeal: async body => { await need(); ok(await client.from('appeals').insert({ user_id:current.id, body })); },
    modQueue: async () => { await need(); return ok(await client.rpc('mod_queue')); },
    modAct: async (report, action, note) => { await need(); ok(await client.rpc('mod_act', { report, action, note })); },
    modUnban: async target => { await need(); ok(await client.rpc('mod_unban', { target })); },
    modUphold: async appeal => { await need(); ok(await client.rpc('mod_uphold', { appeal })); },
    exportData: async () => {
      await need();
      const data = ok(await client.rpc('export_my_data')), terms = await client.rpc('my_terms');
      const alerts = await client.rpc('my_alert_data');
      return { ...data, ...(!terms.error && { terms_accepted:terms.data }), ...(!alerts.error && { alerts_and_pilot:alerts.data }) };
    },
    myAlerts: async () => { await need(); return ok(await client.rpc('my_alerts')); },
    alertChannels: async () => { await ready; return ok(await client.rpc('alert_channels')); },
    alertsSeen: async () => { await need(); ok(await client.rpc('alerts_seen')); },
    saveArea: async (area, label, lat, lng, radius_m) => { await need(); return ok(await client.rpc('save_area', { area, label, lat, lng, radius_m })); },
    deleteArea: async area => { await need(); ok(await client.rpc('delete_area', { area })); },
    setAlertChannels: async (by_email, by_sms) => { await need(); ok(await client.rpc('set_alert_channels', { by_email, by_sms })); },
    requestPhoneCode: async phone => { await need(); ok(await client.rpc('request_phone_code', { phone })); },
    confirmPhoneCode: async code => { await need(); return ok(await client.rpc('confirm_phone_code', { code })); },
    removePhone: async () => { await need(); ok(await client.rpc('remove_phone')); },
    stopAlerts: async token => { await ready; ok(await client.rpc('stop_alerts', { token })); },   // works signed out
    pilotInfo: async () => { await need(); return ok(await client.rpc('pilot_info')); },
    redeemInvite: async code => { await need(); return ok(await client.rpc('redeem_invite', { code })); },
    sendFeedback: async body => { await need(); ok(await client.rpc('send_feedback', { body })); },
    modPilot: async () => { await need(); return ok(await client.rpc('mod_pilot')); },
    modSetPilot: async (invite_required, area_name, lat, lng, radius_m) => { await need(); ok(await client.rpc('mod_set_pilot', { invite_required, area_name, lat, lng, radius_m })); },
    modCreateInvite: async (uses, note) => { await need(); return ok(await client.rpc('mod_create_invite', { uses, note })); },
    modRevokeInvite: async code => { await need(); ok(await client.rpc('mod_revoke_invite', { code })); },
    modFeedback: async () => { await need(); return ok(await client.rpc('mod_feedback')); },
    modFeedbackDone: async item => { await need(); ok(await client.rpc('mod_feedback_done', { item })); },
    acceptTerms: async version => { await need(); ok(await client.rpc('accept_terms', { version })); },
    // the sign-in no longer exists afterwards, so only this browser's copy of it needs removing
    deleteAccount: async () => { await need(); ok(await client.rpc('delete_my_account', { confirm:'DELETE' })); await forgetPush(); await client.auth.signOut({ scope:'local' }).catch(() => {}); },
    streamStatus: async () => { await need(); return ok(await client.rpc('stream_status')); },
    askToStream: async note => { await need(); ok(await client.rpc('ask_to_stream', { note })); },
    goLive: async (title, lat, lng) => { await need(); return ok(await client.rpc('go_live', { title, lat, lng })); },
    joinStream: async stream => { await need(); return ok(await client.rpc('join_stream', { stream })); },
    streamBeat: async stream => { await need(); return ok(await client.rpc('stream_beat', { stream })); },
    leaveStream: async stream => { await need(); ok(await client.rpc('leave_stream', { stream })); },
    endStream: async stream => { await need(); ok(await client.rpc('end_stream', { stream })); },
    kickViewer: async (stream, who) => { await need(); ok(await client.rpc('kick_viewer', { stream, who })); },
    modStreams: async () => { await need(); return ok(await client.rpc('mod_streams')); },
    modStreamer: async (target, allowed) => { await need(); ok(await client.rpc('mod_streamer', { target, allowed })); },
    createOffer: async o => { await need(); return ok(await client.from('footage_offers').insert({ ...o, sender:current.id }).select('id,expires_at').single()); },
    setOffer: async (id, status) => { await need(); ok(await client.from('footage_offers').update({ status }).eq('id', id)); },
    offerOpen: async id => { await need(); return ok(await client.from('footage_offers').select('id').eq('id', id).eq('status', 'open').gt('expires_at', new Date().toISOString())).length > 0; },
    // the connection handshake for footage: a live channel that stores nothing. Its name is the offer's random id,
    // which the database only shows to the two people in the conversation
    signal: async (topic, onMessage) => {
      await need();
      const channel = client.channel(topic);
      channel.on('broadcast', { event:'rtc' }, ({ payload }) => onMessage(payload));
      await new Promise((resolve, reject) => channel.subscribe(s => {
        if (s === 'SUBSCRIBED') resolve();
        else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') reject(new Error('Could not reach the connection service'));
      }));
      return { send:payload => channel.send({ type:'broadcast', event:'rtc', payload }), close:() => client.removeChannel(channel) };
    }
  };
})();
