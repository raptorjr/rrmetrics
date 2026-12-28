import { startRegistration, startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import './styles/device-access.css';
import { DEFAULT_DISPLAY, readLegacyDisplay, mirrorDisplay, validateDisplayPreferences } from '../shared/displayPreferences';
import { setActiveDisplayPreferences, formatDateEST, formatTimeEST, formatDateTimeEST } from './utils/dateUtils';

const el = id => document.getElementById('device-' + id);
try { if (localStorage.getItem('theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch {}
let status = null, busy = false, selected = null, requestsSignature = '', refreshing = false;
// Locked: one main action, chosen by the server's memory of this browser.
// view is the user's own choice from the other options, if any.
let view = null, otherOpen = false;
let displaySettings=DEFAULT_DISPLAY;
function applyDisplayPreferences() {
  let cached=null;
  try{cached=readLegacyDisplay(localStorage);}catch{}
  const saved=status.authenticated?validateDisplayPreferences(status.displayPreferences):null;
  displaySettings=saved||cached||DEFAULT_DISPLAY;
  setActiveDisplayPreferences(displaySettings);
  if(saved){try{mirrorDisplay(saved,localStorage);}catch{}}
}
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
  if (!response.ok || !result) {
    const err=new Error('Device request failed.');
    if(result?.code==='DEVICE_APPROVAL_CODE_REJECTED')err.code=result.code;
    throw err;
  }
  return result;
}
function render() {
  if (!status) return;
  applyDisplayPreferences();
  const supported = window.isSecureContext && browserSupportsWebAuthn();
  el('status').textContent = status.authenticated
    ? 'Unlocked until ' + formatDateTimeEST(status.expiresAt)
    : status.enabled ? 'RR Metrics is locked.' : 'Passkey protection is not enabled yet.';
  const locked = supported && status.enabled && !status.authenticated;
  // Without any registered passkey nothing can unlock or approve: only the key helps.
  const choice = locked && status.hasPasskeys, waiting = requestWaiting();
  const mode = view || (waiting || !status.knownDevice ? 'request' : 'unlock');
  show('login', choice && mode === 'unlock');
  show('other', choice && !waiting);
  show('switch', otherOpen);
  el('other-toggle').textContent = mode === 'unlock' ? 'Trouble unlocking?' : 'Other ways to get in';
  el('other-toggle').setAttribute('aria-expanded', String(otherOpen));
  el('switch').textContent = mode === 'unlock' ? 'Ask another device for access' : 'I already have a passkey';
  el('switch').dataset.view = mode === 'unlock' ? 'request' : 'unlock';
  show('enroll', supported && status.recoveryAvailable && (!choice || (otherOpen && !waiting)));
  show('management', status.authenticated);
  show('request', choice && mode === 'request');
  show('approvals',status.authenticated);
  renderRequests();
  show('continue', !status.enabled || status.authenticated);
  el('enroll-title').textContent = !status.enabled ? 'Enable passkey protection' : status.authenticated ? 'Add another passkey' : 'Use the administrator key';
  if (locked && !choice) el('enroll-details').open = true;
  if (!status.enabled) {
    el('enroll-description').textContent = 'Creating the first verified passkey enables protection for the entire app. Keep the administrator key for recovery and consider registering a backup passkey. Other browsers will need to unlock.';
    el('enroll-details').open = true;
  }
  if (!supported) error('Passkeys require a supported browser and a trusted HTTPS connection.');
  // Do not replace focused controls or pending revoke reviews on a poll.
  const deviceSignature=JSON.stringify([status.devices,status.currentCredential,displaySettings]);
  if(el('list').dataset.signature===deviceSignature)return;
  el('list').dataset.signature=deviceSignature;
  el('list').replaceChildren();
  for (const device of status.devices || []) {
    const item = document.createElement('li'), label = document.createElement('span'), details = document.createElement('small');
    label.textContent = device.name + (device.id === status.currentCredential ? ' (current)' : '');
    details.textContent = 'Added ' + formatDateEST(device.createdAt) +
      (device.lastUsedAt ? ' · Last used ' + formatDateEST(device.lastUsedAt) : '');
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
function requestWaiting() {
  const own = status.ownRequest;
  return !!own && ['pending','approved'].includes(own.state) && own.expiresAt > Date.now();
}
function renderRequests() {
  const own = status.ownRequest, waiting = requestWaiting();
  show('request-form',!waiting);
  show('request-waiting',!!waiting);
  show('request-result',!!own && !waiting && own.state!=='consumed');
  if(own&&!waiting)el('request-result').textContent=own.state==='denied'?'Access was denied. Request again if appropriate.':own.state==='revoked'?'The approving passkey was revoked. Start a new request.':'Request expired or cancelled. Start a new request.';
  show('request-register',!!waiting && own.state==='approved');
  if(waiting){
    el('request-message').textContent=own.state==='approved'?'Access approved. Create your passkey on this device.':'Enter this code on an already registered device.';
    el('request-code').textContent=own.state==='pending'?own.code:'';
    show('request-code',own.state==='pending');
    el('request-expiry').textContent='Expires at '+formatTimeEST(own.expiresAt);
  }
  const rows=status.accessRequests || [];
  const signature=JSON.stringify([rows,displaySettings]);
  if(signature===requestsSignature)return;
  requestsSignature=signature;
  // Preserve partially entered codes and focus if unrelated requests change
  // during polling; never persist typed codes outside the current DOM.
  const values=new Map([...el('pending-list').querySelectorAll('input[data-request-id]')].map(input=>[input.dataset.requestId,input.value]));
  const focused=document.activeElement?.dataset?.requestId;
  el('pending-list').replaceChildren();
  const active=rows.filter(r=>['pending','approved'].includes(r.state));
  if(!active.length){const p=document.createElement('p');p.textContent='No active requests.';el('pending-list').append(p);}
  for(const row of active){
    const card=document.createElement('div');card.className='request-row';
    const name=document.createElement('strong');name.textContent=row.name;
    const description=document.createElement('p');description.textContent=(row.state==='approved'?'Approved · waiting for enrollment':'Pending approval')+' · expires '+formatTimeEST(row.expiresAt);
    card.append(name,description);
    const form=document.createElement('form');form.autocomplete='off';
    const actions=document.createElement('div');actions.className='actions';
    if(row.state==='pending'){
      const label=document.createElement('label');
      const input=document.createElement('input');input.id='device-approval-'+row.id;input.dataset.requestId=row.id;
      label.htmlFor=input.id;label.textContent='Enter the code shown on the new device';
      input.inputMode='numeric';input.maxLength=6;input.pattern='[0-9]{6}';input.required=true;input.autocomplete='off';
      input.value=values.get(row.id)||'';input.disabled=busy;
      form.append(label,input);
      const approve=document.createElement('button');approve.type='submit';approve.textContent='Verify and approve';approve.disabled=busy;
      form.addEventListener('submit',event=>{
        event.preventDefault();void perform(async()=>{
          const id=row.id,code=input.value.trim();
          try{
            const pending=await request('request/approve/options',{id,code});
            const response=await startAuthentication({optionsJSON:pending.options});
            await request('request/approve/verify',{id,code,ticket:pending.ticket,response});
            input.value='';await refresh();
          }catch(e){
            if(e?.code==='DEVICE_APPROVAL_CODE_REJECTED'){input.value='';await refresh().catch(()=>{});}
            throw e;
          }
        });
      });
      actions.append(approve);
    }
    const deny=document.createElement('button');deny.type='button';deny.disabled=busy;deny.className='danger';deny.textContent=row.state==='approved'?'Withdraw approval':'Deny';
    deny.addEventListener('click',()=>void perform(async()=>{
      await request('request/deny',{id:row.id});await refresh();
    }));actions.append(deny);form.append(actions);card.append(form);el('pending-list').append(card);
  }
  if(focused&&!busy){const input=[...el('pending-list').querySelectorAll('input[data-request-id]')].find(node=>node.dataset.requestId===focused);input?.focus();}
  el('request-history').replaceChildren();
  for(const row of rows.filter(r=>!['pending','approved'].includes(r.state))){
    const item=document.createElement('li');item.textContent=row.name+' · '+(row.state==='consumed'?'Enrolled':row.state.charAt(0).toUpperCase()+row.state.slice(1))+
      (row.approverName?' · '+row.approverName:'')+' · '+formatDateTimeEST(row.changedAt);
    el('request-history').append(item);
  }
}
async function refresh() {
  status = await request('status'); render();
  document.documentElement.dataset.rrAccessReady='true';
  show('retry',false);
}
async function perform(operation) {
  if (busy) return;
  setBusy(true); error('');
  try { await operation(); }
  catch (e) {
    // Browser errors may include arbitrary credential details; only surface
    // fixed browser messages or the bounded server-provided error.
    error(e?.code==='DEVICE_APPROVAL_CODE_REJECTED' ? 'The verification code does not match, or the request has expired. Check the new device. After five incorrect attempts, request access again.' : e?.name === 'NotAllowedError' ? 'Verification was cancelled or timed out. Try again.' :
      e?.name === 'InvalidStateError' ? 'This device already has a passkey for RR Metrics. Use it to unlock.' :
      'Device action could not be completed. Try again or use administrator recovery.');
  } finally { setBusy(false); }
}
function chooseView(next) { view = next; otherOpen = false; error(''); render(); }
// The browser refuses a second passkey on a device that already has one.
async function createPasskey(options, cleanup) {
  try { return await startRegistration({ optionsJSON: options }); }
  catch (e) {
    if (e?.name === 'InvalidStateError' && !status.authenticated) {
      await cleanup?.().catch(() => {});
      await refresh().catch(() => {});
      chooseView('unlock');
    }
    throw e;
  }
}
el('other-toggle').addEventListener('click', () => { otherOpen = !otherOpen; render(); });
el('switch').addEventListener('click', () => {
  chooseView(el('switch').dataset.view);
  (view === 'unlock' ? el('unlock') : el('request-name')).focus();
});
el('request-form').addEventListener('submit',event=>{
  event.preventDefault();void perform(async()=>{
    await request('request/create',{name:el('request-name').value.trim()});
    el('request-name').value='';await refresh();
  });
});
el('request-cancel').addEventListener('click',()=>void perform(async()=>{
  await request('request/cancel');await refresh();
}));
el('request-register').addEventListener('click',()=>void perform(async()=>{
  const pending=await request('request/enroll/options');
  const response=await createPasskey(pending.options,()=>request('request/cancel'));
  await request('request/enroll/verify',{ticket:pending.ticket,response});
  location.replace('/trades');
}));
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
      const response = await createPasskey(pending.options);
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
async function poll(){
  if(busy||refreshing||document.visibilityState!=='visible')return;
  refreshing=true;
  try{const next=await request('status');if(!busy){status=next;render();}}catch{}finally{refreshing=false;}
}
setInterval(poll,3000);
window.addEventListener('focus',poll);
refresh().catch(() => {
  el('status').textContent = 'Passkey access is unavailable at this address.';
  show('retry',true);
  error('Use the configured trusted HTTPS address. If passkeys have not been enabled, you can return to the journal; otherwise restore the server’s RR_DEVICE_ORIGIN setting.');
  // The server gate, not this link, determines whether the journal is accessible.
  show('continue', true);
});
