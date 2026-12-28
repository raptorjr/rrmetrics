// Shadow validation only; the authoritative device REST preflight still runs.
const {accountMaxAgeMs}=require('./accountFreshness');
const finite=Number.isFinite;
const id=v=>Number.isSafeInteger(v)&&v>0;
function comparePracticeStream(view,context,now=Date.now()){
 const result=(status,ageMs=null,relayAgeMs=null)=>({status,ageMs,relayAgeMs});
 if(!view||view.mode!=='websocket'||view.userStream!=='User WebSocket connected'||view.stale)return result('stream unavailable');
 const snap=view.snapshot,d=view.diagnostics,row=snap?.snapshots?.find(r=>r.accountId===context.accountId);
 const age=finite(row?.receivedAt)?now-row.receivedAt:null,relay=finite(d?.lastRelayAt)?now-d.lastRelayAt:null;
 if(age===null||age<0||age>accountMaxAgeMs(snap,30000)||relay===null||relay<0||relay>10000)return result('stream stale',age,relay);
 const reasons=[];
 if(!row||row.error)reasons.push('account-snapshot-unavailable');
 if(row?.orderCoverage!=='complete')reasons.push('order-coverage');
 if(!Array.isArray(row?.orders)||!Array.isArray(row?.positions)||!Array.isArray(context.orders)||!Array.isArray(context.positions))reasons.push('book-missing');
 for(const [value,label] of [[d?.rejectedOrders,'provider-order-rejections'],[d?.rejectedPositions,'provider-position-rejections'],[d?.unrecognizedCount,'unrecognized-events'],[view.orderConflicts,'order-conflicts'],[view.positionConflicts,'position-conflicts'],[view.orderRejected,'projection-order-rejections'],[view.positionRejected,'projection-position-rejections']]){
  if(value!==0)reasons.push(label+(Number.isSafeInteger(value)&&value>0?'':'-unknown'));
 }
 if(reasons.length)return {...result('stream incomplete',age,relay),reasons};
 const order=(o,raw)=>[o.id,o.contractId,raw?o.side:o.side==='Buy'?0:o.side==='Sell'?1:null,o.type,o.status,o.size,o.limitPrice??null,o.stopPrice??null,o.trailPrice??null,o.fillVolume??null,o.parentOrderId??null,o.linkedOrderId??null];
 const position=(p,raw)=>[p.id,p.contractId,raw?p.type:p.side==='Long'?1:p.side==='Short'?2:null,p.size,p.averagePrice];
 const pack=(rows,fn,raw)=>JSON.stringify(rows.map(o=>fn(o,raw)).sort((a,b)=>a[0]-b[0]));
 if(!row.orders.every(o=>id(o.id)&&['Buy','Sell'].includes(o.side)))reasons.push('order-identity');
 if(!row.orders.every(o=>Object.hasOwn(o,'parentOrderId')&&Object.hasOwn(o,'linkedOrderId'))){
  reasons.push('order-link-fields');
  if(row.orders.some(o=>!Object.hasOwn(o,'parentOrderId')))reasons.push('missing-parent-field');
  if(row.orders.some(o=>!Object.hasOwn(o,'linkedOrderId')))reasons.push('missing-linked-field');
 }
 if(!row.orders.every(o=>Number.isSafeInteger(o.fillVolume)))reasons.push('order-fill-volume');
 if(!row.positions.every(p=>id(p.id)&&['Long','Short'].includes(p.side)))reasons.push('position-identity');
 if(reasons.length)return {...result('stream incomplete',age,relay),reasons};
 return result(pack(row.orders,order,false)===pack(context.orders,order,true)&&pack(row.positions,position,false)===pack(context.positions,position,true)?'matched':'different',age,relay);
}
module.exports={comparePracticeStream};
