// Local, short-lived proof for the already authorized native Practice device
// session. No connection-wide readiness, snapshot mutation or provider I/O.
const {nativeMatchingReport}=require('./practiceFastPreflight');
const {groupShape}=require('./practiceNativeGroupInspector');
const {accountMaxAgeMs}=require('./accountFreshness');
const MAX_MS=15000;
const counter=x=>Number.isSafeInteger(x)&&x>=0;
const fresh=(stamp,now,limit)=>Number.isFinite(stamp)&&now>=stamp&&now-stamp<=limit;
function clean(v,accountId,name,now){
 const d=v?.diagnostics,s=v?.snapshot;
 if(v?.mode!=='websocket'||v.userStream!=='User WebSocket connected'||v.managedCurrent!==true||v.unsafe!==false||v.generation==null||!counter(v.orderBarrier)||!counter(d?.counts?.account)||!counter(d?.counts?.position)||!fresh(d?.lastRelayAt,now,10000)||!fresh(s?.accountReceivedAt,now,accountMaxAgeMs(s,MAX_MS)))return false;
 if([v.orderConflicts,v.positionConflicts,v.orderRejected,v.positionRejected,d.rejectedOrders,d.rejectedPositions,d.unrecognizedCount].some(x=>x!==0))return false;
 if(!Array.isArray(s.accounts)||!Array.isArray(s.snapshots))return false;
 const accounts=s.accounts.filter(a=>a.id===accountId),rows=s.snapshots.filter(a=>a.accountId===accountId),a=accounts[0],row=rows[0];
 return accounts.length===1&&a.name===name&&a.canTrade===true&&a.practiceEligible===true&&a.monitored!==false&&rows.length===1&&!row.error&&row.orderCoverage==='complete'&&Array.isArray(row.orders)&&Array.isArray(row.positions)&&fresh(row.receivedAt,now,accountMaxAgeMs(s,MAX_MS))&&d.subscribedAccountCount===s.accounts.filter(a=>a.monitored!==false).length;
}
// Adapt only the local native verification consumer. Never change the source
// projection, its timestamps, the scheduled baseline or ordinary fast path.
const scoped=v=>({...v,stale:false,baselineReady:true,rawSnapshot:null,baselinePollStartedAt:null,baselineAccountEvents:null});
function createScopedNativeBaseline({accountId,contractId,now=Date.now,observe=()=>{}}){
 let proof=null;
 const clear=()=>{proof=null;};
 function view(v){
  if(v?.baselineReady===true&&v.stale===false){clear();return v;}
  if(!proof)return v;
  if(!fresh(proof.start,now(),MAX_MS)||v?.generation!==proof.generation||!clean(v,accountId,proof.name,now())){clear();return v;}
  return scoped(v);
 }
 function capture(context,start,before,after){
  if(after?.baselineReady===true&&after.stale===false){clear();return null;}
  if(!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(contractId)||context?.accountId!==accountId||context.contractId!==contractId||context.activeContract!==true||!Array.isArray(context.orders)||!Array.isArray(context.positions)||!Array.isArray(context.accounts)||!fresh(start,now(),MAX_MS))return null;
  const accounts=context.accounts.filter(a=>a.id===accountId),a=accounts[0];
  if(accounts.length!==1||typeof a.name!=='string'||!a.name||a.simulated!==true||a.canTrade!==true||a.isVisible!==true||!['flat','candidate'].includes(groupShape(context).status)){clear();return null;}
  if(before?.generation!==after?.generation||!clean(before,accountId,a.name,now())||!clean(after,accountId,a.name,now())){clear();return null;}
  // A read crossing any observed account/order/position event cannot
  // establish a new proof. An existing live proof may still corroborate
  // that action's exact post-send receipts via the usual independent reads.
  if(before.orderBarrier!==after.orderBarrier||before.diagnostics.counts.account!==after.diagnostics.counts.account||before.diagnostics.counts.position!==after.diagnostics.counts.position)return null;
  const first=scoped(before),last=scoped(after);
  // Both full projections must match the direct account-wide book exactly;
  // no inference from a shared snapshot alone and no missing order coverage.
  if(nativeMatchingReport(first,context,now()).status!=='matched'||nativeMatchingReport(last,context,now()).status!=='matched'){clear();return null;}
  proof={start,generation:after.generation,name:a.name};
  try{observe({durationMs:now()-start,status:'ok',reason:'baseline-direct-accepted'});}catch{}
  return {before:first,after:last};
 }
 return {capture,view,clear};
}
module.exports={createScopedNativeBaseline};
