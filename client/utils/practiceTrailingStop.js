// Request level and provider-reported distance are different quantities.
const MAX_TRAIL_TICKS=1000;
function distanceTicks(distance,tick){
 if(typeof distance!=='number'||!Number.isFinite(distance)||distance<=0||!Number.isFinite(tick)||tick<=0)return null;
 const ratio=distance/tick,rounded=Math.round(ratio);
 return Number.isSafeInteger(rounded)&&rounded>=1&&Math.abs(ratio-rounded)<1e-6?rounded:null;
}
function trailLevelTicks(level,mark,side,tick){
 if(![0,1].includes(side)||!Number.isFinite(mark)||mark<=0||!distanceTicks(level,tick))return null;
 const ratio=(level-mark)*(side===0?1:-1)/tick,rounded=Math.floor(ratio+1e-7);
 return Number.isSafeInteger(rounded)&&rounded>=1&&ratio<=MAX_TRAIL_TICKS+1e-7?rounded:null;
}
function trailingFacts(command,context){
 const b=command?.body;
 if(!b)return null;
 if(command.route==='Order/place'&&b.type===5)return {side:b.side,level:b.trailPrice};
 if(command.route==='Order/modify'&&Object.hasOwn(b,'trailPrice')){
  const o=context?.orders?.find(o=>o.id===b.orderId&&o.type===5);
  return o?{side:o.side,level:b.trailPrice}:null;
 }
 return null;
}
function isTrailingMutation(command){return command?.route==='Order/place'&&command.body?.type===5||command?.route==='Order/modify'&&Object.hasOwn(command.body??{},'trailPrice');}
function isTrailingRow(o){return !!o&&o.type===5&&[1,6].includes(o.status)&&o.fillVolume===0&&o.parentOrderId==null&&o.linkedOrderId==null;}
// For one unlinked, unfilled entry in an otherwise empty account, the
// provider changes stopPrice and updateTimestamp as the market trails.
// Neither is a user amendment. All stable order/exposure facts remain exact;
// this projection must not be used for linked exits, other orders or positions.
function standaloneTrailReviewKey(context){
 const {accountId,contractId,tickSize,activeContract,orders,positions}=context??{};
 if(activeContract!==true||!Number.isSafeInteger(accountId)||accountId<=0||typeof contractId!=='string'||!Array.isArray(orders)||orders.length!==1||!Array.isArray(positions)||positions.length!==0)return null;
 const o=orders[0];
 if(!isTrailingRow(o)||o.accountId!==accountId||o.contractId!==contractId||!Number.isSafeInteger(o.id)||o.id<=0||!Number.isSafeInteger(o.size)||o.size<=0||![0,1].includes(o.side)||distanceTicks(o.trailPrice,tickSize)===null)return null;
 return JSON.stringify([accountId,contractId,tickSize,activeContract,o.id,o.type,o.side,o.status,o.size,o.fillVolume,o.trailPrice,o.limitPrice??null,o.averagePrice??null,o.creationTimestamp??null,o.customTag??null,o.parentOrderId??null,o.linkedOrderId??null]);
}
function trailDistanceReport(ack,evidence){
 if(!isTrailingMutation(ack?.command))return null;
 const actual=distanceTicks(evidence?.trailPrice,ack.context.tickSize),expected=ack.trailExpectedTicks??null;
 return {expectedTicks:expected,actualTicks:actual,differs:actual!==null&&expected!==null&&actual!==expected,exceedsLimit:actual!==null&&actual>MAX_TRAIL_TICKS};
}
module.exports={MAX_TRAIL_TICKS,distanceTicks,trailLevelTicks,trailingFacts,isTrailingMutation,isTrailingRow,standaloneTrailReviewKey,trailDistanceReport};
