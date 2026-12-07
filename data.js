// M10: your data. Download it, clear this browser, or delete the account (the database does the work: supabase/m10.sql).
function dataRender(kind, body){
  if (kind !== 'data') return false;
  $('#subTitle').textContent = 'Your data';
  $('#subClose').dataset.go = 'account';
  const note = t => body.append(mk('p', 's', t));
  const head = t => body.append(mk('h2', 'part', t));
  const failed = e => {
    const m = String((e && e.message) || e);
    return /schema cache|Could not find|does not exist/.test(m) ? 'This is not set up in the database yet' : friendly(e);
  };
  // everything SNITCH keeps in this browser: settings, sign-in and the offline copy of the app
  const clearDevice = async () => {
    try { Object.keys(localStorage).filter(k => ['snitchState', 'snitchPost', 'snitchInvite', 'snitchArea'].includes(k) || k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); sessionStorage.removeItem('snitchTerms'); } catch (e) {}
    if (window.caches) await caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('snitch-')).map(k => caches.delete(k)))).catch(() => {});
  };
  const restart = () => { location.hash = 'landing'; location.reload(); };

  if (BACKEND.user()){
    head('Download');
    note('A file with your account, posts, conversations, alert areas, feedback, reports and warnings. Footage is not in it, because SNITCH never has it.');
    const get = act('Download my data', 'cta', () => {
      get.disabled = true;
      BACKEND.exportData().then(data => {
        let device = null; try { device = JSON.parse(localStorage.getItem('snitchState')); } catch (e) {}
        const url = URL.createObjectURL(new Blob([JSON.stringify({...data, kept_in_this_browser:device}, null, 2)], {type:'application/json'}));
        const a = document.createElement('a'); a.href = url; a.download = 'snitch-my-data.json'; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        toast('Saved as snitch-my-data.json');
      }).catch(e => toast(failed(e))).finally(() => { get.disabled = false; });
    });
    body.append(get);
  }

  head('This browser');
  note('Signs you out here and removes your settings and the offline copy of the app. Your account stays.');
  body.append(act('Clear this browser', 'row', () => {
    if (!confirm('Remove everything SNITCH keeps in this browser?')) return;
    Promise.resolve(BACKEND.user() ? BACKEND.signOut() : null).catch(() => {}).then(clearDevice).then(restart);
  }));

  if (BACKEND.user()){
    head('Delete your account');
    note('This removes your sign-in, posts, conversations, messages, alert areas and phone number for good, including for the people you were talking to. It cannot be undone.');
    note('Kept: reports (up to 12 months), the moderators’ log and, if the account is banned, warned or reported, a scrambled copy of your email address so that still applies (up to 24 months). A scrambled copy is also kept with your recent activity counts for about two days.');
    const [f, i] = field('Type delete to confirm', 6);
    i.autocapitalize = 'characters'; i.autocomplete = 'off';
    const go = act('Delete my account', 'row danger', () => {
      if (i.value.trim().toLowerCase() !== 'delete') return toast('Type delete to confirm');
      go.disabled = true;
      BACKEND.deleteAccount().then(clearDevice).then(() => { toast('Your account has been deleted'); setTimeout(restart, 1500); })
        .catch(e => { toast(failed(e)); go.disabled = false; });
    });
    body.append(f, go);
  }
  return true;
}
if (location.hash === '#data') show();
