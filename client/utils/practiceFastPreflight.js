const {comparePracticeStream}=require('./practiceStreamComparison');
const {nativeMoveBook}=require('./practiceNativeUnitMove');
const {groupShape}=require('./practiceNativeGroupInspector');
const {accountMaxAgeMs}=require('./accountFreshness');
const MAX_ANCHOR_MS=15000,MAX_BASELINE_MS=15000,MAX_RELAY_MS=10000,MAX_CONTRACT_MS=60000;
function healthy(view){
 return !!view&&view.mode==='websocket'&&view.userStream==='User WebSocket connected'&&view.stale===false&&view.baselineReady===true&&view.unsafe===false&&view.generation!=null&&Number.isSafeInteger(view.diagnostics?.counts?.account)&&view.diagnostics.counts.account>=0&&Number.isSafeInteger(view.diagnostics.subscribedAccountCount)&&view.diagnostics.subscribedAccountCount>0;
}
function matchingReport(view,context,now){
 if(!healthy(view))return {status:'stream unavailable',reason:'native-stream-unavailable'};
 const account=view.snapshot?.accounts?.filter(a=>a.id===context.accountId);
 const direct=context.accounts?.filter(a=>a.id===context.accountId);
 if(account?.length!==1||direct?.length!==1||account[0].monitored===false||account[0].canTrade!==true||account[0].name!==direct[0].name||direct[0].simulated!==true||direct[0].canTrade!==true||direct[0].isVisible!==true)return {status:'different',reason:'native-account-eligibility'};
 const monitored=view.snapshot.accounts.filter(a=>a.monitored!==false).length;
 const accountAge=now-view.snapshot.accountReceivedAt,maxAge=accountMaxAgeMs(view.snapshot,MAX_BASELINE_MS);
 if(!Number.isFinite(accountAge)||accountAge<0||accountAge>maxAge||view.diagnostics.subscribedAccountCount!==monitored)return {status:'stream stale',reason:'native-account-freshness'};
 const report=comparePracticeStream(view,context,now);
 return report.status==='matched'&&(report.ageMs>maxAge||report.relayAgeMs>MAX_RELAY_MS)?{...report,status:'stream stale',reason:'native-book-freshness'}:report;
}
function matchingView(view,context,now){return matchingReport(view,context,now).status==='matched';}
// This is not generic inference of a missing link. On a stable direct
// anchor, a one-sided native pair may have an omitted reciprocal field in
// the projected event. Only carry an independently observed explicit null
// from the same direct row, with the other child explicitly linking to it
// in BOTH books. Never complete missing parent IDs, non-null links, fills,
// conflicting values, or arbitrary ordinary orders. The full comparison
// still verifies every order and position after this narrow normalization.
function nativeMatchingReport(view,context,now){
 const original=matchingReport(view,context,now);
 if(original.status!=='stream incomplete'||!original.reasons?.includes('missing-linked-field'))return original;
 const shape=groupShape(context);
 if(shape.status!=='candidate')return original;
 const rows=view.snapshot?.snapshots,book=rows?.find(r=>r.accountId===context.accountId);
 if(!Array.isArray(book?.orders))return original;
 const projected=new Map(book.orders.map(o=>[o.id,o]));
 if(projected.size!==book.orders.length)return original;
 const patched=new Set();
 const orders=book.orders.map(o=>{
  if(Object.hasOwn(o,'linkedOrderId'))return o;
  const g=shape.groups.find(g=>g.stop.id===o.id||g.target.id===o.id);
  if(!g)return o;
  const direct=g.stop.id===o.id?g.stop:g.target,sibling=direct===g.stop?g.target:g.stop,other=projected.get(sibling.id);
  if(direct.linkedOrderId!==null||!Object.hasOwn(direct,'linkedOrderId')||o.parentOrderId!==g.parentId||sibling.linkedOrderId!==o.id||other?.parentOrderId!==g.parentId||other.linkedOrderId!==o.id)return o;
  patched.add(o.id);return {...o,linkedOrderId:null};
 });
 if(!patched.size)return original;
 const report=matchingReport({...view,snapshot:{...view.snapshot,snapshots:rows.map(r=>r===book?{...r,orders}:r)}},context,now);
 return report.status==='matched'?{...report,reason:'native-direct-null-link'}:report;
}
function ordinaryFastAction(action,c){
 if(!c||c.activeContract!==true||c.positions.length!==0||action?.brackets!==undefined||action?.positionId!==undefined)return false;
 if(action.kind==='place')return c.orders.length===0&&['market','limit','stop'].includes(action.type);
 if(!['modify','cancel'].includes(action.kind)||c.orders.length!==1)return false;
 const o=c.orders[0],price=o.type===1?o.limitPrice:o.stopPrice;
 return o.id===action.orderId&&o.accountId===c.accountId&&o.contractId===c.contractId&&[1,4].includes(o.type)&&[1,6].includes(o.status)&&o.fillVolume===0&&o.parentOrderId==null&&o.linkedOrderId==null&&Number.isFinite(price)&&action.expectedPrice===price&&action.expectedSize===o.size;
}
// The raw mirror is a complete, background provider REST read, distinct
// from the presentation projection. Only use an explicitly eligible Practice
// account and a flat, ordinary single-entry book. No new provider requests.
function mirrorContext(view,original,now){
 const raw=view?.rawSnapshot,stamp=view?.baselinePollStartedAt;
 if(!raw||!Number.isFinite(stamp)||now<stamp||now-stamp>accountMaxAgeMs(raw,MAX_BASELINE_MS)||view.baselineAccountEvents!==view.diagnostics?.counts?.account)return null;
 const account=raw.accounts?.filter(a=>a.id===original.accountId),row=raw.snapshots?.filter(r=>r.accountId===original.accountId);
 if(account?.length!==1||account[0].practiceEligible!==true||row?.length!==1||row[0].error||row[0].orderCoverage!=='complete'||!Array.isArray(row[0].positions)||row[0].positions.length||!Array.isArray(row[0].orders)||row[0].orders.length>1)return null;
 const orders=[];
 for(const o of row[0].orders){
  if(!Number.isSafeInteger(o.id)||o.id<=0||o.contractId!==original.contractId||!['Buy','Sell'].includes(o.side)||![1,4].includes(o.type)||![1,6].includes(o.status)||!Number.isSafeInteger(o.size)||o.size<1||o.fillVolume!==0||!Object.hasOwn(o,'parentOrderId')||o.parentOrderId!==null||!Object.hasOwn(o,'linkedOrderId')||o.linkedOrderId!==null||!Number.isFinite(o.type===1?o.limitPrice:o.stopPrice)||!Number.isFinite(o.updatedAt))return null;
  orders.push({id:o.id,accountId:original.accountId,contractId:o.contractId,side:o.side==='Buy'?0:1,type:o.type,status:o.status,size:o.size,limitPrice:o.limitPrice??null,stopPrice:o.stopPrice??null,trailPrice:o.trailPrice??null,fillVolume:o.fillVolume,parentOrderId:null,linkedOrderId:null,updateTimestamp:new Date(o.updatedAt).toISOString()});
 }
 const context={...original,orders,positions:[]};
 return matchingView({...view,snapshot:raw},context,now)&&matchingView(view,context,now)?context:null;
}
function createPracticeFastPreflight({getView,now=Date.now,observeNative=()=>{}}){
 let anchor=null,verified=null,lastReason='no recent direct anchor',captureReason='native-no-anchor';
 const clear=()=>{anchor=null;verified=null;lastReason='no recent direct anchor';captureReason='native-no-anchor';};
 function capture(context,start,before,after){
  clear();
  if(!healthy(before)||!healthy(after)){captureReason='native-stream-unavailable';return;}
  if(before.generation!==after.generation){captureReason='native-generation-changed';return;}
  if(before.diagnostics.counts.account!==after.diagnostics.counts.account){captureReason='native-account-event';return;}
  if(!Number.isFinite(start)||now()<start||now()-start>MAX_ANCHOR_MS){captureReason='native-anchor-expired';return;}
  const orderBarrier=after.orderBarrier,positionEvents=after.diagnostics.counts?.position;
  const nativeStable=Number.isSafeInteger(orderBarrier)&&orderBarrier>=0&&before.orderBarrier===orderBarrier&&Number.isSafeInteger(positionEvents)&&positionEvents>=0&&before.diagnostics.counts?.position===positionEvents;
  anchor={context,start,generation:after.generation,accountEvents:after.diagnostics.counts.account,orderBarrier,positionEvents,nativeStable};
  captureReason=nativeStable?'native-anchor-captured':'native-events-during-read';
 }
 function candidate(action){
  const a=anchor,view=getView?.(),at=now();
  if(!a){lastReason='no recent direct anchor';return null;}
  if(at<a.start||at-a.start>MAX_CONTRACT_MS){lastReason='direct anchor expired';return null;}
  if(!healthy(view)){lastReason='stream disabled, incomplete or unavailable';return null;}
  if(view.generation!==a.generation){lastReason='stream generation changed';return null;}
  let context=a.context,source='direct';
  const directValid=v=>now()>=a.start&&now()-a.start<=MAX_ANCHOR_MS&&v.diagnostics.counts.account===a.accountEvents&&matchingView(v,context,now());
  if(!ordinaryFastAction(action,context)||!directValid(view)){
   context=mirrorContext(view,a.context,at);source='background-rest';
   if(!context||!ordinaryFastAction(action,context)){
    lastReason=at-a.start>MAX_ANCHOR_MS?'direct anchor expired':view.diagnostics.counts.account!==a.accountEvents?'account event since direct anchor':!ordinaryFastAction(action,a.context)?'action requires direct REST':'account book, eligibility or freshness differs';
    return null;
   }
  }
  // Fix the chosen context at action time; revalidate that same account
  // book after authorization rather than silently adopting changed state.
  const valid=()=>{
   const v=getView?.(),t=now();
   if(anchor!==a||t<a.start||t-a.start>MAX_CONTRACT_MS||!healthy(v)||v.generation!==a.generation){lastReason='stream or direct anchor changed';return false;}
   if(source==='direct'?directValid(v):!!mirrorContext(v,a.context,t)&&matchingView(v,context,t)&&matchingView({...v,snapshot:v.rawSnapshot},context,t)){
    lastReason='matched';return true;
   }
   lastReason='account book, eligibility or freshness differs';return false;
  };
  return valid()?{context,valid,source}:null;
 }
 // For a reviewed native price-only move, reuse only a recent direct
 // snapshot taken with an unchanged event barrier. Parent verification
 // remains a fresh independent provider read in the execution engine.
 function nativeCandidate(reviewed,action){
  const a=anchor,book=a&&nativeMoveBook(a.context),original=nativeMoveBook(reviewed??{});
  if(!a?.nativeStable||!book||!original||action?.kind!=='nativeUnitMove'||book.key!==original.key||book.key!==action.bookKey)return null;
  const valid=()=>{
   const v=getView?.(),at=now();
   return anchor===a&&at>=a.start&&at-a.start<=MAX_ANCHOR_MS&&healthy(v)&&v.generation===a.generation&&v.diagnostics.counts.account===a.accountEvents&&v.diagnostics.counts?.position===a.positionEvents&&v.orderBarrier===a.orderBarrier&&nativeMatchingReport(v,a.context,at).status==='matched';
  };
  // Same narrow one-sided-link normalization as the reviewed native paths:
  // TopstepX links TP→SL one way, and the stream omits the stop's null link.
  return valid()?{context:a.context,valid,source:'native-direct'}:null;
 }
 // Only reuse the exact reviewed direct context with an unchanged complete
 // stream book. A historical parent check and authorization are separate.
 function nativeReviewedCandidate(reviewed){
  const a=anchor;
  let last=null;
  const report=r=>{const key=JSON.stringify(r);if(key!==last){last=key;try{observeNative(r);}catch{}}return r.status==='matched';};
  const rejected=reason=>report({status:'different',reason});
  if(!a?.nativeStable){rejected(captureReason);return null;}
  if(a.context!==reviewed||reviewed.activeContract!==true||!['flat','candidate'].includes(groupShape(reviewed).status)){rejected('native-reviewed-book');return null;}
  const valid=()=>{
   const v=getView?.(),at=now();
   if(anchor!==a)return rejected('native-anchor-changed');
   if(at<a.start||at-a.start>MAX_ANCHOR_MS)return rejected('native-anchor-expired');
   if(!healthy(v))return rejected('native-stream-unavailable');
   if(v.generation!==a.generation)return rejected('native-generation-changed');
   if(v.diagnostics.counts.account!==a.accountEvents)return rejected('native-account-event');
   if(v.diagnostics.counts?.position!==a.positionEvents)return rejected('native-position-event');
   if(v.orderBarrier!==a.orderBarrier)return rejected('native-order-event');
   return report(nativeMatchingReport(v,a.context,at));
  };
  return valid()?{context:a.context,valid,source:'native-direct'}:null;
 }
 // Only a released, independently corroborated execution can supply
 // a replacement order/position fence. Eligibility remains unverified
 // until a NEW direct account search, not an opaque account event.
 function rememberVerified(context,start,view){
  verified=null;
  if(captureReason!=='native-account-event'||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(context?.contractId??'')||context.activeContract!==true||!['flat','candidate'].includes(groupShape(context).status)||!healthy(view)||!Number.isFinite(start)||now()<start||now()-start>MAX_ANCHOR_MS||!Number.isSafeInteger(view.orderBarrier)||view.orderBarrier<0||!Number.isSafeInteger(view.diagnostics.counts?.position)||view.diagnostics.counts.position<0||nativeMatchingReport(view,context,now()).status!=='matched')return;
  verified={context,start,generation:view.generation,accountEvents:view.diagnostics.counts.account,positionEvents:view.diagnostics.counts.position,orderBarrier:view.orderBarrier,used:false};
 }
 async function refreshVerifiedAccount(reviewed,readAccounts){
  const a=verified;
  if(!a||a.used||a.context!==reviewed||typeof readAccounts!=='function')return null;
  const report=(status,reason)=>{try{observeNative({status,reason});}catch{}};
  const valid=()=>{
   const v=getView?.(),at=now();
   return verified===a&&at>=a.start&&at-a.start<=MAX_ANCHOR_MS&&healthy(v)&&v.generation===a.generation&&v.diagnostics.counts.account===a.accountEvents&&v.diagnostics.counts.position===a.positionEvents&&v.orderBarrier===a.orderBarrier&&nativeMatchingReport(v,reviewed,at).status==='matched';
  };
  a.used=true;
  if(!valid())return null;
  const accounts=await readAccounts();
  const matches=Array.isArray(accounts)&&accounts.length<=50?accounts.filter(x=>x?.id===reviewed.accountId):[];
  const old=reviewed.accounts?.filter(x=>x?.id===reviewed.accountId);
  if(matches.length!==1||old?.length!==1||matches[0].name!==old[0].name||matches[0].simulated!==true||matches[0].canTrade!==true||matches[0].isVisible!==true){report('different','native-account-refresh-ineligible');return null;}
  if(!valid()){report('different','native-account-refresh-changed');return null;}
  report('matched','native-account-refresh');
  return {context:reviewed,valid,source:'native-account-refresh'};
 }
 return {capture,clear,candidate,nativeCandidate,nativeReviewedCandidate,rememberVerified,refreshVerifiedAccount,reason:()=>lastReason};
}
module.exports={createPracticeFastPreflight,ordinaryFastAction,matchingView,nativeMatchingReport,MAX_ANCHOR_MS};
