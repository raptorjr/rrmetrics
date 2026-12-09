import { startRegistration, startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import './styles/device-access.css';

const el = id => document.getElementById('device-' + id);
try { if (localStorage.getItem('theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch {}
let status = null, busy = false, selected = null, approving = null, requestsSignature = '', refreshing = false;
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
  show('request',supported && status.enabled && !status.authenticated);
  show('approvals',status.authenticated);
  renderRequests();
  show('continue', !status.enabled || status.authenticated);
  el('enroll-title').textContent = !status.enabled ? 'Enable passkey protection' : status.authenticated ? 'Add another passkey' : 'Administrator recovery / add passkey';
  if (!status.enabled) {
    el('enroll-description').textContent = 'Creating the first verified passkey enables protection for the entire app. Keep the administrator key for recovery and consider registering a backup passkey. Other browsers will need to unlock.';
    el('enroll-details').open = true;
  }
  if (!supported) error('Passkeys require a supported browser and a trusted HTTPS connection.');
  // Do not replace focused controls or pending revoke reviews on a poll.
  const deviceSignature=JSON.stringify([status.devices,status.currentCredential]);
  if(el('list').dataset.signature===deviceSignature)return;
  el('list').dataset.signature=deviceSignature;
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
function renderRequests() {
  const own = status.ownRequest;
  const waiting = own && ['pending','approved'].includes(own.state) && own.expiresAt > Date.now();
  show('request-form',!waiting);
  show('request-waiting',!!waiting);
  show('request-result',!!own && !waiting && own.state!=='consumed');
  if(own&&!waiting)el('request-result').textContent=own.state==='denied'?'Access was denied. Request again if appropriate.':own.state==='revoked'?'The approving passkey was revoked. Start a new request.':'Request expired or cancelled. Start a new request.';
  show('request-register',!!waiting && own.state==='approved');
  if(waiting){
    el('request-message').textContent=own.state==='approved'?'Access approved. Create your passkey on this device.':'Waiting for approval on an already registered device.';
    el('request-code').textContent=own.code;
    el('request-expiry').textContent='Expires at '+new Date(own.expiresAt).toLocaleTimeString();
  }
  const rows=status.accessRequests || [];
  const signature=JSON.stringify(rows);
  if(signature===requestsSignature)return;
  requestsSignature=signature;
  if(approving&&!rows.some(r=>r.id===approving&&r.state==='pending')){
    approving=null;show('approve-form',false);el('approve-code').value='';
  }
  el('pending-list').replaceChildren();
  const active=rows.filter(r=>['pending','approved'].includes(r.state));
  if(!active.length){const p=document.createElement('p');p.textContent='No active requests.';el('pending-list').append(p);}
  for(const row of active){
    const card=document.createElement('div');card.className='request-row';
    const name=document.createElement('strong');name.textContent=row.name;
    const description=document.createElement('p');description.textContent=(row.state==='approved'?'Approved · waiting for enrollment':'Pending approval')+' · expires '+new Date(row.expiresAt).toLocaleTimeString();
    card.append(name,description);
    if(row.state==='pending'){
      const code=document.createElement('p');code.className='verification-code';code.textContent=row.code;card.append(code);
    }
    const actions=document.createElement('div');actions.className='actions';
    if(row.state==='pending'){
      const approve=document.createElement('button');approve.type='button';approve.textContent='Approve';
      approve.addEventListener('click',()=>{
        if(busy)return;
        approving=row.id;el('approve-name').textContent='Approve '+row.name+'?';el('approve-code').value='';
        show('approve-form',true);el('approve-code').focus();
      });actions.append(approve);
    }
    const deny=document.createElement('button');deny.type='button';deny.className='danger';deny.textContent=row.state==='approved'?'Withdraw approval':'Deny';
    deny.addEventListener('click',()=>void perform(async()=>{
      await request('request/deny',{id:row.id});await refresh();
    }));actions.append(deny);card.append(actions);el('pending-list').append(card);
  }
  el('request-history').replaceChildren();
  for(const row of rows.filter(r=>!['pending','approved'].includes(r.state))){
    const item=document.createElement('li');item.textContent=row.name+' · '+(row.state==='consumed'?'Enrolled':row.state.charAt(0).toUpperCase()+row.state.slice(1))+
      (row.approverName?' · '+row.approverName:'')+' · '+new Date(row.changedAt).toLocaleString();
    el('request-history').append(item);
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
  const response=await startRegistration({optionsJSON:pending.options});
  await request('request/enroll/verify',{ticket:pending.ticket,response});
  location.replace('/trades');
}));
el('approve-cancel').addEventListener('click',()=>{
  approving=null;show('approve-form',false);el('approve-code').value='';
});
el('approve-form').addEventListener('submit',event=>{
  event.preventDefault();void perform(async()=>{
    const id=approving,code=el('approve-code').value.trim();
    const row=status.accessRequests?.find(r=>r.id===id&&r.state==='pending');
    if(!row||row.code!==code){error('The verification code does not match. Check the new device.');return;}
    const pending=await request('request/approve/options',{id,code});
    const response=await startAuthentication({optionsJSON:pending.options});
    await request('request/approve/verify',{id,code,ticket:pending.ticket,response});
    approving=null;show('approve-form',false);el('approve-code').value='';await refresh();
  });
});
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
async function poll(){
  if(busy||refreshing||document.visibilityState!=='visible')return;
  refreshing=true;
  try{const next=await request('status');if(!busy){status=next;render();}}catch{}finally{refreshing=false;}
}
setInterval(poll,3000);
window.addEventListener('focus',poll);
refresh().catch(() => {
  el('status').textContent = 'Passkey access is unavailable at this address.';
  error('Use the configured trusted HTTPS address. If passkeys have not been enabled, you can return to the journal; otherwise restore the server’s RR_DEVICE_ORIGIN setting.');
  // The server gate, not this link, determines whether the journal is accessible.
  show('continue', true);
});
