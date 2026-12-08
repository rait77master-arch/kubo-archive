// Shows the result of /api/verify on the verify page.
(() => {
  const messages = {
    ok: ['ok', 'You are verified! You can close this page and go back to Discord.'],
    saved: ['ok', 'You are verified, but we could not add you to the server automatically. Join with the invite and ask staff for the role.'],
    cancelled: ['err', 'Verification was cancelled. Press the button to try again.'],
    scope: ['err', 'Please allow “Join servers for you” on the Discord screen. Without it we cannot restore your access later.'],
    invalid: ['err', 'This link expired. Press the button to try again.'],
    database: ['err', 'Our database is unavailable right now. Please try again in a minute.'],
    setup: ['err', 'Verification is not set up yet. Please tell the staff.'],
    failed: ['err', 'Something went wrong. Please try again.']
  };
  const result = new URLSearchParams(location.search).get('result');
  const entry = messages[result];
  if (!entry) return;
  const status = document.getElementById('status');
  status.className = 'status ' + entry[0];
  status.textContent = entry[1];
  status.hidden = false;
  if (entry[0] === 'ok') document.getElementById('verifyButton').hidden = true;
})();
