// A V3 Virtual market in the shape Live's chart uses, so the same code draws
// the lines, buttons and labels and reads the gestures (liveAccountOverlays,
// practiceBracketDisplay, practiceWaitingEntries). Presentation only: the
// replay engine decides everything again.
const {positionSides}=require('./replayDynamicBrackets');
const {workingOrders}=require('./replayOrderQueue');
const {bookWithSides,bracketGesture}=require('./practiceBracketDisplay');
const {waitingBook,waitingGesture}=require('./practiceWaitingEntries');
const chartSide=d=>d==='long'?'buy':'sell',chartType=t=>t==='limit'?'limit':'stop';
function virtualBook(book,spec,{presets,editable=true}={}){
 const p=book.position;
 const waits=workingOrders(book).filter(o=>o.type!=='market'),orders=waits.map(o=>({id:o.id,side:chartSide(o.direction),type:chartType(o.type),price:o.triggerPrice,quantity:o.quantity,draggable:editable,...(!p&&waits.length===1?{quantityEditable:editable}:{}),
  meta:{providerStatus:1,parentOrderId:null,fillVolume:0,...(o.intent==='entry'?{waiting:{tag:o.id,orderId:o.id,contractId:book.key,side:o.direction,type:chartType(o.type),size:o.quantity,stop:o.exits?.stop??null,target:o.exits?.target??null,applied:false}}:{intent:'reduce'})}}));
 let result={contractId:book.key,simulated:true,fresh:true,practiceEditable:editable,splitPresets:presets,orders,
  positions:p?[{id:p.id,side:chartSide(p.direction),entryPrice:p.entryPrice,quantity:p.quantity}]:[]};
 if(p){
  result=bookWithSides(result,positionSides(p,spec),spec.tickSize,orders);
  result={...result,orders:result.orders.map(o=>o.meta?.bracketLine?{...o,draggable:editable,quantitySplitDraggable:editable}:o)};
 }
 return waitingBook(result,spec.tickSize,editable);
}
// What a released gesture asks for: {plan}, {move}, {cancel}, {line} or null.
// name: position, modify, split, cancel or stopAdd, as in Live.
function virtualGesture(book,spec,name,payload){
 const shown=virtualBook(book,spec),wait=waitingGesture(shown,name,payload);
 if(wait)return wait.action==='plan'?{plan:{orderId:wait.tag,kind:wait.kind,price:wait.price}}:wait.action==='move'?{move:{orderId:wait.orderId,price:wait.price}}:{cancel:wait.orderId};
 if(name==='stopAdd')return null;
 const g=shown.bracketSides?bracketGesture(shown,name,payload):null;
 if(g)return {line:{positionId:book.position.id,kind:g.kind,orderId:g.orderId,shown:g.shown,price:g.ticks===null?null:g.price,...(g.quantity===undefined?{}:{quantity:g.quantity})}};
 const own=workingOrders(book).find(o=>o.id===payload?.orderId);
 return !own?null:name==='cancel'?{cancel:own.id}:name==='modify'&&payload.newPrice>0?{move:{orderId:own.id,price:payload.newPrice}}:null;
}
// The SL and TP lines as rows under Working orders. The row's X is the X on
// the line.
function lineRows(position,spec){
 if(!position)return [];
 const sides=positionSides(position,spec),up=(a,b)=>b.ticks-a.ticks;
 return ['target','stop'].flatMap(kind=>sides[kind].lines.slice().sort(up).map(l=>({id:l.id,exitRole:kind==='stop'?'SL':'TP',direction:position.direction==='long'?'short':'long',
  type:kind==='stop'?'stop_market':'limit',triggerPrice:Number((l.ticks*spec.tickSize).toFixed(spec.decimals)),quantity:l.quantity})));
}
module.exports={virtualBook,virtualGesture,lineRows};
