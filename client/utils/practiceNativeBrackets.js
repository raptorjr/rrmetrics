// Explicit per-entry Auto OCO, never a Position Bracket mode switch.
// Public gateway accepts tick distances and native stop type 4 or 5.
// Retain the minimum and integer validation. Fixed offsets have no RR
// maximum; the provider decides acceptance. Trailing stops retain their
// existing separate limit.
const MIN_BRACKET_TICKS=6,MAX_BRACKET_TICKS=1000;
const validTicks=v=>Number.isSafeInteger(v)&&v>=MIN_BRACKET_TICKS;
const validStopTicks=(v,type)=>validTicks(v)&&(type!==5||v<=MAX_BRACKET_TICKS);
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
function bracketFields(b){
 if(!b||b.mode!=='auto-oco'||!validStopTicks(b.stopTicks,b.stopKind==='trailing'?5:4)||!validTicks(b.targetTicks)||!['fixed','trailing'].includes(b.stopKind??'fixed'))return null;
 return {stopLossBracket:{ticks:b.stopTicks,type:b.stopKind==='trailing'?5:4},takeProfitBracket:{ticks:b.targetTicks,type:1}};
}
// UI uses positive distances. The provider expects signed offsets from
// the entry: buy SL below / TP above, sell SL above / TP below.
// Do not silently change the historical payload in a recovery record.
function signedBracketFields(b,side){
 const fields=bracketFields(b);
 if(!fields||![0,1].includes(side))return null;
 const direction=side===0?1:-1;
 return {stopLossBracket:{...fields.stopLossBracket,ticks:-direction*fields.stopLossBracket.ticks},takeProfitBracket:{...fields.takeProfitBracket,ticks:direction*fields.takeProfitBracket.ticks}};
}
function validBracketBody(b,{allowLegacyUnsigned=true}={}){
 if(!b||![0,1].includes(b.side)||![4,5].includes(b.stopLossBracket?.type)||b.takeProfitBracket?.type!==1)return false;
 const stop=b.stopLossBracket.ticks,target=b.takeProfitBracket.ticks;
 if(typeof stop!=='number'||typeof target!=='number'||!validStopTicks(Math.abs(stop),b.stopLossBracket.type)||!validTicks(Math.abs(target)))return false;
 const direction=b.side===0?1:-1;
 return Math.sign(stop)===-direction&&Math.sign(target)===direction||allowLegacyUnsigned&&stop>0&&target>0;
}
const bracketRequested=command=>command?.route==='Order/place'&&(command.body?.stopLossBracket!=null||command.body?.takeProfitBracket!=null);
const near=(a,b,tick)=>positive(a)&&positive(b)&&Math.abs(a-b)<tick/100;
// A resting parent's suspended children carry only tick offsets at the provider;
// their price fields are absent until the parent fills. Treat only a missing,
// null or zero price as unreported. A reported price must still match exactly.
const unreported=v=>v==null||v===0;
// The provider reports a suspended trailing child as a signed distance: negative
// for a Sell child (stop below), positive for a Buy child (stop above).
const directionalTrail=c=>typeof c?.trailPrice==='number'&&Number.isFinite(c.trailPrice)?(c.side===1?-c.trailPrice:c.trailPrice):null;
const trailSignedMatch=(c,distance,tick)=>{const d=directionalTrail(c);return d!==null&&positive(distance)&&Math.abs(d-distance)<tick/100;};
const pendingChildPricesReported=children=>Array.isArray(children)&&children.length>0&&children.every(c=>positive(c.type===1?c.limitPrice:c.type===4?c.stopPrice:directionalTrail(c)));
// VARIANT (absent): after the fill the provider reports no trailing distance,
// only the live stop level, which it anchors to the last price, not the fill,
// and which then trails. Require no reported distance and an on-tick level on
// the protective side within TRAIL_ANCHOR_TOLERANCE_TICKS of the requested
// distance from the fill. The tolerance is an owner decision, not evidence.
const TRAIL_ANCHOR_TOLERANCE_TICKS=20;
function trailFilledLevelMatch(stop,anchor,direction,ticks,tick){
 if(!unreported(stop?.trailPrice)||!positive(stop.stopPrice)||!positive(anchor)||!positive(tick)||!Number.isSafeInteger(ticks))return false;
 const raw=(anchor-stop.stopPrice)*direction/tick,offset=Math.round(raw);
 return Math.abs(raw-offset)<0.01&&offset>0&&Math.abs(offset-ticks)<=TRAIL_ANCHOR_TOLERANCE_TICKS;
}
// Parent IDs must be explicitly returned. If sibling links are present,
// they must name the other child; absence does not prove OCO behavior.
function bracketChildrenMatch({body,parent,children,tickSize}){
 if(!validBracketBody(body)||!positive(tickSize)||!parent||![1,2,6].includes(parent.status)||children.length!==2||new Set(children.map(c=>c.id)).size!==2)return false;
 const filled=parent.status===2,stop=children.find(c=>c.type===body.stopLossBracket.type),target=children.find(c=>c.type===1);
 if(!stop||!target||children.some(c=>!Number.isSafeInteger(c.id)||c.id<=0||c.id===parent.id||c.accountId!==parent.accountId||c.contractId!==parent.contractId||c.parentOrderId!==parent.id||c.side!==1-body.side||c.size!==body.size||c.fillVolume!==0||(filled?![1,6].includes(c.status):c.status!==8)))return false;
 if(stop.linkedOrderId!=null&&stop.linkedOrderId!==target.id||target.linkedOrderId!=null&&target.linkedOrderId!==stop.id)return false;
 const anchor=filled?parent.filledPrice:body.type===1?body.limitPrice:body.type===4?body.stopPrice:null;
 if(!positive(anchor))return false;
 const direction=body.side===0?1:-1;
 const stopDistance=Math.abs(body.stopLossBracket.ticks)*tickSize,targetDistance=Math.abs(body.takeProfitBracket.ticks)*tickSize;
 const open=!filled;
 const stopMatches=stop.type===5?open?unreported(stop.trailPrice)||trailSignedMatch(stop,stopDistance,tickSize):trailFilledLevelMatch(stop,anchor,direction,Math.abs(body.stopLossBracket.ticks),tickSize):open&&unreported(stop.stopPrice)||near(stop.stopPrice,anchor-direction*stopDistance,tickSize);
 return stopMatches&&(open&&unreported(target.limitPrice)||near(target.limitPrice,anchor+direction*targetDistance,tickSize));
}
function bracketParentFlat(ack,state,row){
 const b=ack?.command?.body,c=ack?.context;
 return bracketRequested(ack?.command)&&validBracketBody(b)&&c?.orders?.length===0&&c?.positions?.length===0&&state?.accountId===c.accountId&&state.contractId===c.contractId&&state.tickSize===c.tickSize&&state.orders.length===0&&state.positions.length===0&&row?.accountId===c.accountId&&row.contractId===c.contractId&&Number.isSafeInteger(row.id)&&row.id>0&&(ack.orderId===null||row.id===ack.orderId)&&typeof b.customTag==='string'&&row.customTag===b.customTag&&row.type===b.type&&row.side===b.side&&row.size===b.size&&[2,3,4,5].includes(row.status)&&Number.isSafeInteger(row.fillVolume)&&row.fillVolume>=0&&row.fillVolume<=row.size&&(row.status!==2||row.fillVolume===row.size)&&Number.isFinite(Date.parse(row.updateTimestamp))&&Date.parse(row.updateTimestamp)>=ack.sentAt-5000;
}
// `through` is only supplied for the reviewed native unit entry (ORDER-06):
// a limit placed a bounded distance THROUGH the market so it fills at once.
// Every other bracketed limit must still rest on the passive side.
const MAX_THROUGH_TICKS=400;
function bracketEntryPriceValid(body,mark,through){
 if(!positive(mark)||![0,1].includes(body?.side))return false;
 if(body.type===2)return true;
 if(body.type===1){
  if(!positive(body.limitPrice))return false;
  if(body.side===0?body.limitPrice<mark:body.limitPrice>mark)return true;
  const tick=through?.tickSize;
  return positive(tick)&&(body.side===0?body.limitPrice>mark&&body.limitPrice-mark<=MAX_THROUGH_TICKS*tick+1e-9:body.limitPrice<mark&&mark-body.limitPrice<=MAX_THROUGH_TICKS*tick+1e-9);
 }
 if(body.type===4)return positive(body.stopPrice)&&(body.side===0?body.stopPrice>mark:body.stopPrice<mark);
 return false;
}
// A full-size active trailing exit can only be amended in the initial
// scope when its exact parent-linked target and net position are present.
function nativeTrailingExit(context,orderId){
 const {orders,positions,accountId,contractId}=context??{};
 if(!Array.isArray(orders)||orders.length!==2||!Array.isArray(positions)||positions.length!==1)return false;
 const p=positions[0],stop=orders.find(o=>o.id===orderId),target=orders.find(o=>o.id!==orderId);
 if(!p||p.accountId!==accountId||p.contractId!==contractId||![1,2].includes(p.type)||!Number.isSafeInteger(p.size)||p.size<1||!positive(p.averagePrice)||!stop||stop.type!==5||!target||target.type!==1||!Number.isSafeInteger(stop.parentOrderId)||stop.parentOrderId<=0||target.parentOrderId!==stop.parentOrderId||!positive(stop.trailPrice)||!positive(target.limitPrice))return false;
 return orders.every(o=>o.accountId===accountId&&o.contractId===contractId&&o.size===p.size&&o.side===(p.type===1?1:0)&&[1,6].includes(o.status)&&o.fillVolume===0)&&stop.id!==target.id&&(stop.linkedOrderId==null||stop.linkedOrderId===target.id)&&(target.linkedOrderId==null||target.linkedOrderId===stop.id);
}
module.exports={pendingChildPricesReported,nativeTrailingExit,bracketEntryPriceValid,MIN_BRACKET_TICKS,MAX_BRACKET_TICKS,validTicks,bracketFields,signedBracketFields,validBracketBody,bracketRequested,bracketChildrenMatch,bracketParentFlat};
