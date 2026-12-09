import { startRegistration, startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import './styles/device-access.css';

const el = id => document.getElementById('device-' + id);
try { if (localStorage.getItem('theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch {}
let status = null, busy = false, selected = null;
const show = (id, value) => { el(id).hidden = !value; };
const error = message => { el('error').textContent = message || ''; show('error', !!message); };
function setBusy(value) {
  busy = value;
  document.querySelectorAll('button,input').forEach(node => { node.disabled = value; });
}
async function request(action, body = {}) {
  const response = await fetch('/api/device/' + action, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'Could not reach RR Metrics.');
  return result;
}
function render() {
  if (!status) return;
  const supported = window.isSecureContext && browserSupportsWebAuthn();
  el('status').textContent = status.authenticated
    ? 'Unlocked until ' + new Date(status.expiresAt).toLocaleString()
    : status.enabled ? 'RR Metrics is locked.' : 'Passkey protection is not enabled yet.';
  show('login', supported && status.enabled && !status.authenticated);
  show('enroll', supported && status.recoveryAvailable);
  show('management', status.authenticated);
  show('continue', !status.enabled || status.authenticated);
  el('enroll-title').textContent = !status.enabled ? 'Enable passkey protection' : status.authenticated ? 'Add another passkey' : 'Administrator recovery / add passkey';
  if (!status.enabled) {
    el('enroll-description').textContent = 'Creating the first verified passkey enables protection for the entire app. Keep the administrator key for recovery and consider registering a backup passkey. Other browsers will need to unlock.';
    el('enroll-details').open = true;
  }
  if (!supported) error('Passkeys require a supported browser and a trusted HTTPS connection.');
  el('list').replaceChildren();
  for (const device of status.devices || []) {
    const item = document.createElement('li'), label = document.createElement('span'), details = document.createElement('small');
    label.textContent = device.name + (device.id === status.currentCredential ? ' (current)' : '');
    details.textContent = 'Added ' + new Date(device.createdAt).toLocaleDateString() +
      (device.lastUsedAt ? ' · Last used ' + new Date(device.lastUsedAt).toLocaleDateString() : '');
    label.append(details);
    const revoke = document.createElement('button');
    revoke.type = 'button'; revoke.className = 'danger'; revoke.textContent = 'Revoke';
    revoke.addEventListener('click', () => {
      if (busy) return;
      selected = device.id;
      el('revoke-warning').textContent = 'Revoke ' + device.name + '? Its RR sessions will end.' +
        (status.devices.length === 1 ? ' This is your last passkey. You will need the administrator key to enroll a replacement.' : '') +
        (device.id === status.currentCredential ? ' This browser will be locked.' : '');
      show('revoke-review', true);
    });
    item.append(label, revoke); el('list').append(item);
  }
}
async function refresh() {
  status = await request('status'); render();
}
async function perform(operation) {
  if (busy) return;
  setBusy(true); error('');
  try { await operation(); }
  catch (e) {
    // Browser errors may include arbitrary credential details; only surface
    // fixed browser messages or the bounded server-provided error.
    error(e?.name === 'NotAllowedError' ? 'Verification was cancelled or timed out. Try again.' :
      e?.name === 'InvalidStateError' ? 'This passkey may already be registered.' :
      'Device action could not be completed. Try again or use administrator recovery.');
  } finally { setBusy(false); }
}
el('unlock').addEventListener('click', () => void perform(async () => {
  const pending = await request('login/options');
  const response = await startAuthentication({ optionsJSON: pending.options });
  await request('login/verify', { ticket: pending.ticket, response });
  location.replace('/trades');
}));
el('form').addEventListener('submit', event => {
  event.preventDefault();
  void perform(async () => {
    let key = el('key').value.trim();
    const name = el('name').value.trim();
    el('key').value = '';
    try {
      const pending = await request('register/options', { key });
      const response = await startRegistration({ optionsJSON: pending.options });
      await request('register/verify', { key, name, ticket: pending.ticket, response });
      el('name').value = '';
      location.replace('/trades');
    } finally { key = ''; }
  });
});
el('revoke-cancel').addEventListener('click', () => { selected = null; show('revoke-review', false); });
el('revoke-confirm').addEventListener('click', () => void perform(async () => {
  if (!selected) return;
  const result = await request('revoke', { id: selected });
  selected = null; show('revoke-review', false);
  if (result.signedOut) location.replace('/device-access');
  else await refresh();
}));
el('logout').addEventListener('click', () => void perform(async () => {
  await request('logout'); location.replace('/device-access');
}));
refresh().catch(() => {
  el('status').textContent = 'Passkey access is unavailable at this address.';
  error('Use the configured trusted HTTPS address. If passkeys have not been enabled, you can return to the journal; otherwise restore the server’s RR_DEVICE_ORIGIN setting.');
  // The server gate, not this link, determines whether the journal is accessible.
  show('continue', true);
});
