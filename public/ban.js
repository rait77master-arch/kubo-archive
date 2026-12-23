function banFields(source) {
  const reason = String(source.get('reason') || '').replace(/\s+/g, ' ').trim().slice(0, 180);
  const until = source.get('until') || '';
  const when = until ? new Date(until) : null;
  const end = when && !Number.isNaN(+when)
    ? `The ban ends ${when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`
    : 'This ban does not expire.';
  return { reason, end };
}
let banShown = false;
function showBanScreen(source) {
  if (banShown) return;
  banShown = true;
  const { reason, end } = banFields(source);
  const body = document.getElementById('modalBody');
  const dialog = document.getElementById('modal');
  if (!body || !dialog) return;
  body.innerHTML = `<h2>Account banned</h2><p>This Discord account cannot use Kubo Archive.</p>${reason ? `<p><b>Reason:</b> ${esc(reason)}</p>` : ''}<p>${esc(end)}</p>`;
  if (!dialog.open) dialog.showModal();
}
loadSession = async function () {
  try {
    const response = await fetch(SESSION_URL, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (response.ok) {
      const session = await response.json();
      const ban = session.banned || (session.profile && session.profile.banned === true ? session.profile : null);
      if (ban) {
        applyProfile(null);
        showBanScreen(new URLSearchParams({ reason: ban.reason || '', until: ban.expiresAt || '' }));
        return;
      }
      applyProfile(session.profile, session.csrf);
    }
  } catch {
    // The archive remains available when the session service is offline.
  }
};
reportLoginResult = function () {
  const url = new URL(location.href);
  const result = url.searchParams.get('auth');
  if (!result) return;
  const params = new URLSearchParams(url.search);
  url.searchParams.delete('auth');
  url.searchParams.delete('reason');
  url.searchParams.delete('until');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  if (result === 'banned') showBanScreen(params);
  else if (Object.hasOwn(AUTH_MESSAGES, result)) showAuthNotice(AUTH_MESSAGES[result]);
};
