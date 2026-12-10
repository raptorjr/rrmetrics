const {comparePracticeStream}=require('./practiceStreamComparison');
const MAX_ANCHOR_MS=15000,MAX_BASELINE_MS=15000,MAX_RELAY_MS=10000;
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
// Fresh full direct snapshot only. The stream may catch up after the REST
// response; a candidate is usable only if it matches at action and send time.
function createPracticeFastPreflight({getView,now=Date.now}){
 let anchor=null,lastReason='no recent direct anchor';
 const clear=()=>{anchor=null;lastReason='no recent direct anchor';};
 function capture(context,start,before,after){
  clear();
  if(!healthy(before)||!healthy(after)||before.generation!==after.generation||before.diagnostics.counts.account!==after.diagnostics.counts.account||!Number.isFinite(start)||now()<start||now()-start>MAX_ANCHOR_MS)return;
  anchor={context,start,generation:after.generation,accountEvents:after.diagnostics.counts.account};
 }
 function candidate(action){
  const a=anchor;
  const valid=()=>{
   const view=getView?.(),at=now();
   if(!a||anchor!==a){lastReason='no recent direct anchor';return false;}
   if(at<a.start||at-a.start>MAX_ANCHOR_MS){lastReason='direct anchor expired';return false;}
   if(!ordinaryFastAction(action,a.context)){lastReason='action requires direct REST';return false;}
   if(!healthy(view)){lastReason='stream disabled, incomplete or unavailable';return false;}
   if(view.generation!==a.generation){lastReason='stream generation changed';return false;}
   if(view.diagnostics.counts.account!==a.accountEvents){lastReason='account event since direct anchor';return false;}
   if(!matchingView(view,a.context,at)){lastReason='account book, eligibility or freshness differs';return false;}
   lastReason='matched';return true;
  };
  return valid()?{context:a.context,valid}:null;
 }
 return {capture,clear,candidate,reason:()=>lastReason};
}
module.exports={createPracticeFastPreflight,ordinaryFastAction,MAX_ANCHOR_MS};
