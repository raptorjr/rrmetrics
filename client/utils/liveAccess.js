// Same-origin. Unlock exchanges the key for an HttpOnly trusted-device proof.
const {secureOrigin}=require('./liveDiagnostics');
const {boundedRead,serverReachable}=require('./recovery');
function liveRequest(action,key,body={},signal,fetcher=fetch){
 // Never wrap a mutation or retry an ambiguous provider operation.
 if(['journal-statistics','journal-history','journal-chart-executions','market-bars','market-catalogue','market-archive-range','market-continuous-preview','mirror'].includes(action)){
  // A baseline waits for the next full read: up to 35 s while the stream is healthy.
  const ms=action.startsWith('journal-')?15000:action==='mirror'&&body.baseline?40000:action==='mirror'&&body.managed&&!body.enroll?10000:65000;
  return boundedRead(action==='mirror'&&body.baseline?'baseline':action,signal,ms,child=>request(action,key,body,child,fetcher));
 }
 return request(action,key,body,signal,fetcher);
}
async function request(action,key,body={},signal,fetcher=fetch){
 if(!['connections','session','stream-shadow','account-check','trading-accounts','mirror','mirror-disconnect','mirror-settings','market-catalogue','market-bars','market-history-probe','market-archive-step','market-archive-range','market-continuous-preview','market-intraday-coverage','market-registry','market-day-changes','selection','journal-statistics','journal-history','journal-chart-executions','lock'].includes(action))throw Error('Invalid Live access operation');
 if(key!=null&&!/^[a-f0-9]{64}$/.test(key||''))throw Error('Enter your RR Live access key');
 let response;
 try{response=await fetcher('/api/live/'+action,{method:'POST',headers:{'Content-Type':'application/json',...(key?{'X-RR-Live-Key':key}:{})},body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});}
 catch{throw Object.assign(Error('Could not reach the server for Live access'),{code:'RR_NETWORK'});}
 serverReachable();
 if(!response.ok){
  if((action==='mirror'||action.startsWith('market-'))&&response.status===429){
   let data;try{data=await response.json();}catch{}
   const code=['mirror_busy','mirror_cooldown','chart_budget','provider_rate_limited'].includes(data?.code)?data.code:'unknown';
   const endpoint=['Account/search','Position/searchOpen','Order/searchOpen','Order/v2/query','Trade/search'].includes(data?.endpoint)?data.endpoint:null;
   const retryAfterMs=Number.isFinite(data?.retryAfterMs)&&data.retryAfterMs>0&&data.retryAfterMs<=86400000?Math.max(1000,data.retryAfterMs):60000;
   const message=code==='mirror_busy'?'Another RR refresh is in progress.':code==='mirror_cooldown'?'Waiting for the next permitted RR refresh.':code==='chart_budget'?'Waiting for the shared chart request budget.':code==='provider_rate_limited'?'TopstepX API rate limit reached'+(endpoint?' ('+endpoint+')':'')+'.':'Mirror rate limited by an unidentified source.';
   const error=Error(message);error.status=429;error.code=code;error.retryAfterMs=code==='provider_rate_limited'||code==='unknown'?Math.max(60000,retryAfterMs):retryAfterMs;throw error;
  }
  const messages={403:'Live access denied — check the RR key and server setup',404:'Stored connection no longer exists',429:'Too many session requests — retry shortly',502:'Stored TopstepX authentication failed'};
  let message=action.startsWith('market-')?({401:'Stored journal session expired or rejected.',400:'Provider contract is unavailable.',502:'Could not retrieve TopstepX market data.'}[response.status]||messages[response.status]):action==='mirror'?({401:'Stored journal session expired or rejected. Mirror stopped without logging in.',429:'Mirror rate limited — retry later',502:'Could not read TopstepX accounts'}[response.status]||messages[response.status]):messages[response.status];
  if(action==='trading-accounts'&&response.status===400)message='Choose the account size, or enter your own limit from 0.1 to 150 minis.';
  if(action==='trading-accounts'&&response.status===409)message='The account list is not up to date. Try again in a moment.';
  if(action==='account-check'&&response.status===429)message='Wait a moment before checking again.';
  if(action==='account-check'&&response.status===401)message='The saved TopstepX session has expired. Open Live, then check again.';
  const deviceAuthRequired=response.status===401&&response.headers?.get('X-RR-Device-Auth')==='required';
  const error=Error(deviceAuthRequired?'Browser verification required.':message||'Live access request failed (HTTP '+response.status+')');error.status=response.status;error.deviceAuthRequired=deviceAuthRequired;throw error;
 }
 let data;try{data=await response.json();}catch{throw Error('Invalid Live access response');}
 if(action==='connections'&&!Array.isArray(data?.connections))throw Error('Invalid connection list');
 if(action==='session'&&(typeof data?.token!=='string'||!data.token||!Number.isFinite(data.expiresAt)))throw Error('Invalid session response');
 if(action==='mirror'&&data?.unchanged===true){if(data.managedSnapshot!==true||data.sharedSnapshot!==true||typeof data.managedCurrent!=='boolean'||typeof body.knownVersion!=='string'||data.managedVersion!==body.knownVersion||!Number.isFinite(data.accountReceivedAt)||data.nextPollMs!==1000)throw Error('Invalid managed mirror response');return data;}
 if(action==='mirror'&&(!Array.isArray(data?.accounts)||!Array.isArray(data?.snapshots)||!Number.isFinite(data.accountReceivedAt)||!Number.isFinite(data.nextPollMs)||data.nextPollMs<(data.sharedSnapshot===true?1000:4000)))throw Error('Invalid mirror response');
 if(action==='account-check'&&(!Array.isArray(data?.accounts)||!Number.isFinite(data.checkedAt)))throw Error('Invalid account check response');
 if(action==='journal-statistics'&&(data?.connectionId!==body.connectionId||data?.accountId!==body.accountId||!['available','incomplete','unimported'].includes(data?.status)))throw Error('Invalid journal statistics response');
 if(action==='journal-history'&&(data?.connectionId!==body.connectionId||data?.accountId!==body.accountId||data?.scope!==body.scope||!['available','incomplete','unimported'].includes(data?.status)||!Array.isArray(data?.trades)||!Array.isArray(data?.grouped?.positions)||!Array.isArray(data?.otherExecutions)||!Number.isSafeInteger(data.page)||data.page<0||!Number.isSafeInteger(data.otherPage)||data.otherPage<0||data.total!==null&&(!Number.isSafeInteger(data.total)||data.total<0)||data.otherTotal!==null&&(!Number.isSafeInteger(data.otherTotal)||data.otherTotal<0)))throw Error('Invalid journal history response');
 if(action==='journal-chart-executions'&&(data?.connectionId!==body.connectionId||data?.accountId!==body.accountId||!['available','incomplete','unimported'].includes(data?.status)||!Array.isArray(data?.trades)||data.trades.length>100000||!Array.isArray(data?.grouped?.positions)))throw Error('Invalid chart execution history response');
 return data;
}
// Bound local connection verification independently of a suspended transport.
// A timeout is an ordinary network failure, never an authentication denial.
async function readLiveConnections(signal,fetcher=fetch,timeoutMs=15000){
 return boundedRead('connections',signal,timeoutMs,child=>liveRequest('connections',null,{},child,fetcher));
}
module.exports={liveRequest,readLiveConnections};
