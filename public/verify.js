// Standalone verify page (/verify), RestoreCord-style. It shares only the Discord sign-in
// (/api/auth) and the saved page text (/api/community?action=page&key=verify) with the archive.
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' }[c]));
  // Home, not a server invite: an invite drops people into the Kubo Archive channel.
  const OPEN_DISCORD = 'https://discord.com/channels/@me';
  const RETURN_KEY = 'kubo-verify-return';  // set when verification starts here, so we go back to Discord after
  const DEFAULT = { title: 'Kubo Archive', text: 'Verify your Discord account to get access to the server.', image: '', icon: '' };
  const DEFAULT_ICON = '/icon-192.png?v=2';
  const cssUrl = url => `url("${url.replace(/["\\\n]/g, '')}")`;
  const https = url => /^https:\/\//i.test(url || '') ? url : '';
  const AUTH_MESSAGES = {
    setup: 'Verification is not configured yet.',
    cancelled: 'Verification was cancelled. You can try again when you’re ready.',
    invalid: 'This attempt expired. Please try again.',
    failed: 'Discord could not complete verification. Please try again.',
    database: 'Your Discord account was checked, but verification could not be saved. Please try again later.'
  };
  const ICONS = {
    discord: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18.2 18.2 0 0 0-5.6 0L8.6 3a19.6 19.6 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.8 19.8 0 0 0 6 3l1.3-2a12.8 12.8 0 0 1-2-1l.5-.4a14.1 14.1 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.7 19.7 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'
  };
  let profile = null, csrf = null, head = { ...DEFAULT };

  const timeout = ms => AbortSignal.timeout(ms);
  async function getJson(url) {
    const response = await fetch(url, { cache: 'no-store', signal: timeout(10000) });
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) throw new Error(data?.error || 'Online services are unavailable.');
    return data;
  }

  function paint() {
    $('vTitle').textContent = head.title || DEFAULT.title;
    $('vText').textContent = head.text;
    $('vText').hidden = !head.text;
    const image = https(head.image);
    $('vbg').style.backgroundImage = image ? cssUrl(image) : '';
    $('vbg').classList.toggle('has-image', !!image);
    $('vIcon').src = https(head.icon) || DEFAULT_ICON;
    $('vEdit').hidden = profile?.role !== 'owner';
  }

  function startVerify() {
    try { sessionStorage.setItem(RETURN_KEY, '1'); } catch {}
    location.assign('/api/auth?' + new URLSearchParams({ action: 'login', returnTo: '/verify' }));
  }

  function state(error) {
    const box = $('vState');
    if (profile?.verified) {
      let goBack = false;
      try { goBack = sessionStorage.getItem(RETURN_KEY) === '1'; sessionStorage.removeItem(RETURN_KEY); } catch {}
      const avatar = /^https:\/\/cdn\.discordapp\.com\//.test(profile.avatarUrl || '') ? `<img src="${esc(profile.avatarUrl)}" alt="" referrerpolicy="no-referrer">` : '';
      box.innerHTML = `<div class="vok"><span class="vok-icon">${ICONS.check}</span><div><b>Successfully verified</b>
        <small>${avatar}${esc(profile.name || 'Discord account')}${goBack ? ' · returning to Discord…' : ''}</small></div></div>
        <a class="vbtn vbtn-discord" href="${OPEN_DISCORD}" target="_blank" rel="noopener noreferrer">${ICONS.discord}<span>Open Discord</span></a>`;
      if (goBack) setTimeout(() => { location.href = OPEN_DISCORD; }, 1800);
      return;
    }
    const note = error ? `<p class="verr">${esc(error)}</p>` : profile ? '<p class="vnote">Your account isn’t verified yet. Verify again and allow “Join servers for you”.</p>' : '';
    box.innerHTML = `${note}<button type="button" class="vbtn vbtn-discord" id="vGo">${ICONS.discord}<span>Verify with Discord</span></button>`;
    $('vGo').addEventListener('click', startVerify);
  }

  async function load() {
    const params = new URLSearchParams(location.search);
    const authError = AUTH_MESSAGES[params.get('auth')] || null;
    if (params.has('auth')) history.replaceState(null, '', '/verify');
    const [session, page] = await Promise.allSettled([
      getJson('/api/auth?action=session'),
      getJson('/api/community?action=page&key=verify')
    ]);
    if (session.status === 'fulfilled') { profile = session.value.profile; csrf = session.value.csrf; }
    if (page.status === 'fulfilled' && Array.isArray(page.value) && page.value[0]) head = { ...DEFAULT, ...page.value[0] };
    paint();
    state(authError);
  }

  // ---- owner editing: title, text, icon and background ----
  const dialog = $('vDialog'), form = $('vForm');
  const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  function setPhoto(name, url) {
    form.elements[name].value = url || '';
    const thumb = form.querySelector(`[data-photo="${name}"] .vthumb`);
    const shown = url || (name === 'icon' ? DEFAULT_ICON : '');
    thumb.style.backgroundImage = shown ? cssUrl(shown) : '';
  }
  function fail(message) { $('vError').textContent = message; $('vError').hidden = !message; }
  $('vEdit').addEventListener('click', () => {
    form.elements.title.value = head.title || '';
    form.elements.text.value = head.text || '';
    setPhoto('icon', https(head.icon));
    setPhoto('image', https(head.image));
    fail('');
    dialog.showModal();
  });
  $('vCancel').addEventListener('click', () => dialog.close());
  for (const box of form.querySelectorAll('[data-photo]')) {
    const name = box.dataset.photo, thumb = box.querySelector('.vthumb');
    box.querySelector('[data-clear]').addEventListener('click', () => setPhoto(name, ''));
    box.querySelector('input[type=file]').addEventListener('change', async event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      if (!PHOTO_TYPES.includes(file.type)) return fail('Use a PNG, JPEG, WebP or GIF photo.');
      if (file.size > 4 * 1024 * 1024) return fail('The photo must be 4 MB or smaller.');
      fail('');
      thumb.classList.add('loading');
      try {
        const response = await fetch('/api/community?action=image_upload', { method: 'POST', cache: 'no-store', signal: timeout(60000),
          headers: { 'Content-Type': file.type, 'X-Kubo-CSRF': csrf }, body: file });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.url) throw new Error(data?.error || 'Upload failed.');
        setPhoto(name, data.url);
      } catch (error) { fail(error.message); }
      finally { thumb.classList.remove('loading'); }
    });
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const item = { title: form.elements.title.value.trim(), text: form.elements.text.value.trim(),
      image: form.elements.image.value, icon: form.elements.icon.value };
    if (!item.title) return fail('Add a title.');
    $('vSave').disabled = true;
    try {
      const response = await fetch('/api/community?action=page_update', { method: 'POST', cache: 'no-store', signal: timeout(27000),
        headers: { 'Content-Type': 'application/json', 'X-Kubo-CSRF': csrf }, body: JSON.stringify({ key: 'verify', items: [item] }) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || 'Could not save.');
      head = { ...DEFAULT, ...item };
      paint();
      dialog.close();
    } catch (error) { fail(error.message); }
    finally { $('vSave').disabled = false; }
  });

  load();
})();
