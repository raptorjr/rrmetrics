const {comparePracticeStream}=require('./practiceStreamComparison');
const {nativeMoveBook}=require('./practiceNativeUnitMove');
const {groupShape}=require('./practiceNativeGroupInspector');
const MAX_ANCHOR_MS=15000,MAX_BASELINE_MS=15000,MAX_RELAY_MS=10000,MAX_CONTRACT_MS=60000;
function healthy(view){
 return !!view&&view.mode==='websocket'&&view.userStream==='User WebSocket connected'&&view.stale===false&&view.baselineReady===true&&view.unsafe===false&&view.generation!=null&&Number.isSafeInteger(view.diagnostics?.counts?.account)&&view.diagnostics.counts.account>=0&&Number.isSafeInteger(view.diagnostics.subscribedAccountCount)&&view.diagnostics.subscribedAccountCount>0;
}
function matchingView(view,context,now){
 if(!healthy(view))return false;
 const account=view.snapshot?.accounts?.filter(a=>a.id===context.accountId);
 const direct=context.accounts?.filter(a=>a.id===context.accountId);
 if(account?.length!==1||direct?.length!==1||account[0].monitored===false||account[0].canTrade!==true||account[0].name!==direct[0].name||direct[0].simulated!==true||direct[0].canTrade!==true||direct[0].isVisible!==true)return false;
 const monitored=view.snapshot.accounts.filter(a=>a.monitored!==false).length;
 const accountAge=now-view.snapshot.accountReceivedAt;
 if(!Number.isFinite(accountAge)||accountAge<0||accountAge>MAX_BASELINE_MS||view.diagnostics.subscribedAccountCount!==monitored)return false;
 const report=comparePracticeStream(view,context,now);
 return report.status==='matched'&&report.ageMs<=MAX_BASELINE_MS&&report.relayAgeMs<=MAX_RELAY_MS;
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
 if(!raw||!Number.isFinite(stamp)||now<stamp||now-stamp>MAX_BASELINE_MS||view.baselineAccountEvents!==view.diagnostics?.counts?.account)return null;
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
function createPracticeFastPreflight({getView,now=Date.now}){
 let anchor=null,lastReason='no recent direct anchor';
 const clear=()=>{anchor=null;lastReason='no recent direct anchor';};
 function capture(context,start,before,after){
  clear();
  if(!healthy(before)||!healthy(after)||before.generation!==after.generation||before.diagnostics.counts.account!==after.diagnostics.counts.account||!Number.isFinite(start)||now()<start||now()-start>MAX_ANCHOR_MS)return;
  const orderBarrier=after.orderBarrier,positionEvents=after.diagnostics.counts?.position;
  const nativeStable=Number.isSafeInteger(orderBarrier)&&orderBarrier>=0&&before.orderBarrier===orderBarrier&&Number.isSafeInteger(positionEvents)&&positionEvents>=0&&before.diagnostics.counts?.position===positionEvents;
  anchor={context,start,generation:after.generation,accountEvents:after.diagnostics.counts.account,orderBarrier,positionEvents,nativeStable};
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
   return anchor===a&&at>=a.start&&at-a.start<=MAX_ANCHOR_MS&&healthy(v)&&v.generation===a.generation&&v.diagnostics.counts.account===a.accountEvents&&v.diagnostics.counts?.position===a.positionEvents&&v.orderBarrier===a.orderBarrier&&matchingView(v,a.context,at);
  };
  return valid()?{context:a.context,valid,source:'native-direct'}:null;
 }
 // Only reuse the exact reviewed direct context with an unchanged complete
 // stream book. A historical parent check and authorization are separate.
 function nativeReviewedCandidate(reviewed){
  const a=anchor;
  if(!a?.nativeStable||a.context!==reviewed||reviewed.activeContract!==true||!['flat','candidate'].includes(groupShape(reviewed).status))return null;
  const valid=()=>{
   const v=getView?.(),at=now();
   return anchor===a&&at>=a.start&&at-a.start<=MAX_ANCHOR_MS&&healthy(v)&&v.generation===a.generation&&v.diagnostics.counts.account===a.accountEvents&&v.diagnostics.counts?.position===a.positionEvents&&v.orderBarrier===a.orderBarrier&&matchingView(v,a.context,at);
  };
  return valid()?{context:a.context,valid,source:'native-direct'}:null;
 }
 return {capture,clear,candidate,nativeCandidate,nativeReviewedCandidate,reason:()=>lastReason};
}
module.exports={createPracticeFastPreflight,ordinaryFastAction,matchingView,MAX_ANCHOR_MS};
