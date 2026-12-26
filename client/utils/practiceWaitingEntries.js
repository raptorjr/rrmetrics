// Dynamic OCO: limit and stop entries that wait at TopstepX, with the SL and
// TP the trader wants once they fill. Rules only, no I/O.
// Design: docs/DYNAMIC-OCO-POSITION-BRACKETS.md, "Waiting entries".
// TopstepX cannot hold our SL and TP before the fill, so RR keeps a plan per
// order. The server stores it; only the user's own device ever acts on it.
const ENTRY_TAG=/^rrp-en-[a-zA-Z0-9-]{1,70}$/;
const id=n=>Number.isSafeInteger(n)&&n>0;
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const kinds=['stop','target'];
// A level: null for none, ticks from the fill, or the exact price it was
// dragged to.
const validLevel=v=>v===null||!!v&&typeof v==='object'&&Object.keys(v).length===1&&(Number.isSafeInteger(v.ticks)&&v.ticks>=1&&v.ticks<=3000||positive(v.price));
// seen: what RR last knew this order would do. null while flat, 'same' when it
// adds to the position, 'against' when it takes from it. applied: a partly
// filled order whose SL and TP are already in place.
const FIELDS=['tag','accountId','contractId','orderId','side','type','size','stop','target','seen','applied','placedAt'];
const validPlan=p=>!!p&&typeof p==='object'&&Object.keys(p).length===FIELDS.length&&FIELDS.every(k=>Object.hasOwn(p,k))&&ENTRY_TAG.test(p.tag)&&id(p.accountId)&&typeof p.contractId==='string'&&p.contractId.length>0&&p.contractId.length<=80&&(p.orderId===null||id(p.orderId))
 &&['long','short'].includes(p.side)&&['limit','stop'].includes(p.type)&&id(p.size)&&validLevel(p.stop)&&validLevel(p.target)&&[null,'same','against'].includes(p.seen)&&typeof p.applied==='boolean'&&positive(p.placedAt);
const restoredWaitingEntries=settings=>(Array.isArray(settings?.waitingEntries)?settings.waitingEntries:[]).filter(validPlan);
const upsertPlan=(plans,plan)=>[...plans.filter(p=>p.tag!==plan.tag),plan];
const withoutPlan=(plans,tag)=>plans.filter(p=>p.tag!==tag);
const seenFor=(plan,position)=>!position?null:position.side===plan.side?'same':'against';
// Which side of the market an entry has to wait on.
const entryPlaced=(direction,type,price,mark)=>positive(price)&&positive(mark)&&((type==='limit')===(direction==='long')?price<mark:price>mark);
const signOf=(side,kind)=>(side==='long'?1:-1)*(kind==='stop'?-1:1);
const tidyPrice=(price,tickSize)=>Number((Math.round(price/tickSize)*tickSize).toPrecision(14));
// Where a planned level lies if the order fills at `entry`.
function plannedPrice(plan,kind,entry,tickSize){
 const level=plan[kind];
 return level===null?null:level.price!==undefined?level.price:tidyPrice(entry+signOf(plan.side,kind)*level.ticks*tickSize,tickSize);
}
const beyondEntry=(side,kind,price,entry)=>signOf(side,kind)*(price-entry)>0;
// The screen's view: is there anything the engine should look at? orders:
// {id,fillVolume}. The engine decides from TopstepX's own answers.
function needsSettle(plans,position,orders){
 return plans.some(p=>{
  const order=p.orderId===null?null:orders.find(o=>o.id===p.orderId);
  return !order||order.fillVolume>0&&!p.applied&&p.seen!=='against'||p.seen!==seenFor(p,position);
 });
}
const settleKey=(plans,position,orders)=>JSON.stringify([position&&[position.side,position.size],orders.map(o=>[o.id,o.fillVolume??0]).sort((a,b)=>a[0]-b[0]),plans.map(p=>[p.tag,p.orderId,p.seen,p.applied]).sort()]);

// ---- Chart ----
const orderNumber=o=>Number(/:order:(\d+)$/.exec(String(o.id))?.[1]);
const capital=s=>s[0].toUpperCase()+s.slice(1);
// Marks the orders RR knows as waiting entries, in one market's book, so they
// are never taken for an SL or TP of the position.
function markWaiting(book,plans){
 if(!plans?.length||!book?.orders?.length)return book;
 let found=false;
 const orders=book.orders.map(o=>{
  const plan=plans.find(p=>p.contractId===book.contractId&&p.orderId===orderNumber(o));
  if(!plan)return o;
  found=true;return {...o,meta:{...o.meta,waiting:plan}};
 });
 return found?{...book,orders}:book;
}
// What the order would do if it filled now, and how many contracts it opens.
function waitingEffect(plan,quantity,position){
 if(!position)return {opens:quantity,text:'Opens '+plan.side};
 if(position.side===plan.side)return {opens:0,text:'Adds'};
 const closes=Math.min(quantity,position.size),opens=quantity-closes;
 return {opens,text:capital('closes '+closes)+(opens?', '+plan.side+' '+opens:'')};
}
// Adds the planned SL and TP lines, and says on which side one can be added.
function waitingBook(book,tickSize,editable){
 if(!book?.orders?.some(o=>o.meta?.waiting)||!positive(tickSize)||book.positions.length>1)return book;
 const p=book.positions[0],position=p?{side:p.side==='buy'?'long':'short',size:p.quantity}:null;
 return {...book,waiting:true,orders:book.orders.flatMap(o=>{
  const plan=o.meta?.waiting;if(!plan)return [o];
  const left=o.quantity-(o.meta.fillVolume>0?o.meta.fillVolume:0),effect=waitingEffect(plan,left,position),plannable=effect.opens>0&&!plan.applied&&!(o.meta.fillVolume>0);
  const free=editable&&[1,6].includes(o.meta.providerStatus);
  const lines=!plannable?[]:kinds.filter(kind=>plan[kind]!==null).map(kind=>({id:'rr-plan:'+plan.tag+':'+kind,side:plan.side==='long'?'sell':'buy',type:kind==='stop'?'stop':'limit',label:kind==='stop'?'SL':'TP',price:plannedPrice(plan,kind,o.price,tickSize),quantity:effect.opens,draggable:free,
   meta:{providerStatus:1,parentOrderId:null,fillVolume:0,planLine:kind,planTag:plan.tag,planEntry:o.price,planSide:plan.side}})).filter(l=>positive(l.price));
  const missing=plannable&&free?kinds.filter(kind=>plan[kind]===null).map(kind=>kind==='stop'?'stopLoss':'takeProfit'):[];
  return [{...o,draggable:free&&!(o.meta.fillVolume>0),quantitySplitDraggable:false,...(missing.length?{addStops:missing}:{}),meta:{...o.meta,waitingText:effect.text}},...lines];
 })};
}
// One released gesture on a waiting order or one of its planned lines.
function waitingGesture(book,name,payload){
 if(!book?.waiting||!payload)return null;
 if(name==='stopAdd'){
  const o=book.orders.find(o=>o.id===payload.orderId&&o.meta?.waiting),field=['stopLoss','takeProfit'].find(k=>positive(payload[k]));
  return o&&field&&o.addStops?.includes(field)?{action:'plan',tag:o.meta.waiting.tag,kind:field==='stopLoss'?'stop':'target',price:payload[field],entry:o.price}:null;
 }
 const o=book.orders.find(o=>o.id===payload.orderId&&(o.meta?.waiting||o.meta?.planLine));if(!o)return null;
 const line=o.meta.planLine;
 if(name==='cancel')return line?{action:'plan',tag:o.meta.planTag,kind:line,price:null}:{action:'cancel',orderId:o.meta.waiting.orderId};
 if(name!=='modify'||!positive(payload.newPrice))return null;
 return line?{action:'plan',tag:o.meta.planTag,kind:line,price:payload.newPrice,entry:o.meta.planEntry}:{action:'move',orderId:o.meta.waiting.orderId,price:payload.newPrice};
}
// Markets not on screen where a waiting entry may have filled. extra: markets
// already on the list for another reason.
function otherMarketsToSettle(extra,books,markets,activeKey,plans){
 const out=new Map(extra.map(m=>[m.contractId,m]));
 for(const contractId of new Set((plans??[]).map(p=>p.contractId))){
  const book=Object.values(books??{}).find(b=>b.contractId===contractId),tickSize=markets.find(m=>m.key===contractId)?.contract?.tickSize;
  if(contractId===activeKey||!book?.fresh||!positive(tickSize)||book.positions.length>1)continue;
  const p=book.positions[0],position=p?{side:p.side==='buy'?'long':'short',size:p.quantity}:null,orders=book.orders.map(o=>({id:orderNumber(o),fillVolume:o.meta?.fillVolume})),own=plans.filter(p=>p.contractId===contractId);
  if(needsSettle(own,position,orders))out.set(contractId,{contractId,tickSize,settle:true,key:'settle:'+settleKey(own,position,orders)});
 }
 return [...out.values()];
}
module.exports={otherMarketsToSettle,ENTRY_TAG,validPlan,validLevel,restoredWaitingEntries,upsertPlan,withoutPlan,seenFor,entryPlaced,plannedPrice,beyondEntry,needsSettle,settleKey,markWaiting,waitingEffect,waitingBook,waitingGesture};
