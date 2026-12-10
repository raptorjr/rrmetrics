// An observation is optional journal metadata. Never trigger a provider
// action or infer an open position from price/time proximity.
function selectManagementAnchor(anchors,accountId,position,now){
 if(!position||!Array.isArray(anchors)||!Number.isFinite(now))return null;
 const matches=anchors.filter(a=>a.accountId===accountId&&a.contractId===position.marketKey&&a.providerPositionId===position.providerId&&a.quantity===(position.direction==='long'?position.quantity:position.direction==='short'?-position.quantity:0)&&a.averagePrice===position.entryPrice&&Number.isFinite(a.historyAt)&&a.historyAt<=now&&now-a.historyAt<=30000&&typeof a.key==='string'&&/^[a-f0-9]{64}$/.test(a.key));
 return matches.length===1?matches[0]:null;
}
async function recordManagementObservation(request,connectionId,accountId,anchor,strategy,conditionId,answer){
 if(!anchor||anchor.accountId!==accountId||!strategy||!strategy.definition.conditions.some(c=>c.id===conditionId&&['management','exit'].includes(c.section))||!['yes','no','unknown'].includes(answer))throw Error('Fresh matching position and strategy required.');
 const res=await request('/api/live/management-observation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,accountId,anchorKey:anchor.key,observation:{strategyId:strategy.id,version:strategy.version,conditionId,answer}}),signal:AbortSignal.timeout(5000)});
 const data=await res.json();
 if(!res.ok||!data.observation)throw Error(data.error||'Observation could not be saved.');
 return data.observation;
}
module.exports={selectManagementAnchor,recordManagementObservation};
