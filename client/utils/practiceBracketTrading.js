// Dynamic OCO on Position Brackets, step 1: one SL and one TP (Practice).
// Design: docs/DYNAMIC-OCO-POSITION-BRACKETS.md. TopstepX creates the bracket,
// keeps its size equal to the position and removes it at the close (ORDER-11).
// RR only sends the entry, moves the two native orders and closes. Nothing has
// to be coordinated afterwards, so TopstepX's own book is the only truth: every
// action starts from a fresh read, sends once and then reads until the result
// is visible. An unclear answer is never sent again.
// Runs only on the user's own device, never on Babylon.
const {practiceQuantityCeiling}=require('./projectxPracticeExecution');
// "No SL" / "No TP" is the native order moved far away, never cancelled: once
// cancelled it cannot be recreated through the API. TopstepX accepted 20,000
// ticks for both on MGC (ORDER-11 test 8), the largest distance tried.
const FAR_TICKS=20000,HIDDEN_TICKS=10000,MAX_TICKS=3000;
const TAG=/^rrp-[a-zA-Z0-9-]{1,80}$/;
const READ_WAITS=Object.freeze([150,250,350,500,700,1000,1500]);
const FILL_MS=15000,BRACKET_MS=6000,MOVE_MS=5000;
const id=n=>Number.isSafeInteger(n)&&n>0;
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const validTicks=v=>v===null||Number.isSafeInteger(v)&&v>=1&&v<=MAX_TICKS;
const validBracketEntryPreference=v=>!!v&&typeof v==='object'&&Object.keys(v).length===3&&typeof v.enabled==='boolean'&&validTicks(v.stopTicks)&&validTicks(v.targetTicks);
// Empty field = none. Anything else must be a whole number of ticks.
const ticksFromField=text=>{const t=String(text??'').trim();if(!t)return null;const n=Number(t);return validTicks(n)&&n!==null?n:undefined;};
const labelOf={stop:'SL',target:'TP'};
// The native pair is recognised by its shape: opposite side, full position
// size, no parent, not placed by RR. Two candidates of one kind are ambiguous
// and are left alone.
function bracketView(book,contractId){
 const positions=book.positions.filter(p=>p.contractId===contractId),p=positions.length===1?positions[0]:null;
 const orders=book.orders.filter(o=>o.contractId===contractId);
 if(!p)return {position:null,stop:null,target:null,others:orders};
 const exit=p.type===1?1:0,native=o=>o.side===exit&&o.parentOrderId==null&&o.size===p.size&&!TAG.test(o.customTag??'')&&(o.status===undefined||[1,6].includes(o.status));
 const only=type=>{const rows=orders.filter(o=>o.type===type&&native(o));return rows.length===1?rows[0]:null;};
 const stop=only(4),target=only(1);
 return {position:{id:p.id,side:p.type===1?'long':'short',size:p.size,averagePrice:p.averagePrice},stop,target,others:orders.filter(o=>o!==stop&&o!==target)};
}
// Display rule shared by chart and ticket: a full-size native order this far
// from the average price is RR's "none". Works after a reload, without memory.
function hiddenDistance(price,averagePrice,tickSize){return positive(price)&&positive(averagePrice)&&positive(tickSize)&&Math.abs(price-averagePrice)/tickSize>=HIDDEN_TICKS;}
// Chart only: the order stays in the account list, marked as hidden.
function hideFarBracketLines(book,tickSize){
 const p=book?.positions?.length===1?book.positions[0]:null;
 if(!p||!positive(tickSize))return book;
 const hidden=o=>o.meta?.parentOrderId==null&&o.side!==p.side&&o.quantity===p.quantity&&['limit','stop'].includes(o.type)&&hiddenDistance(o.price,p.entryPrice,tickSize);
 const far=book.orders.filter(hidden);
 return far.length?{...book,orders:book.orders.filter(o=>!hidden(o)),noStop:far.some(o=>o.type==='stop'),hiddenLines:far}:book;
}
// After a drop, show the line where it was dropped until TopstepX's book does.
function pendingBracketLine(book,{contractId,orderId,price}){
 if(book.contractId!==contractId)return book;
 const added=book.hiddenLines?.find(o=>o.id===orderId);
 if(!added)return {...book,orders:book.orders.map(o=>o.id===orderId?{...o,price}:o)};
 return {...book,orders:[...book.orders,{...added,price,draggable:false}],hiddenLines:book.hiddenLines.filter(o=>o!==added),noStop:book.noStop&&added.type!=='stop'};
}
// The position line's SL or TP button was dragged to a price: which hidden
// native order that brings back. Null when that side has no single hidden one.
function bracketButtonMove(book,payload){
 const p=book?.positions?.length===1?book.positions[0]:null;
 if(!p||payload?.positionId!==p.id||!book.hiddenLines)return null;
 const fields=['stopLoss','takeProfit'].filter(k=>Object.hasOwn(payload,k));
 if(fields.length!==1||!positive(payload[fields[0]]))return null;
 const kind=fields[0]==='stopLoss'?'stop':'target',rows=book.hiddenLines.filter(o=>o.type===(kind==='stop'?'stop':'limit'));
 return rows.length===1?{kind,order:rows[0],price:payload[fields[0]]}:null;
}
// What a Buy or Sell press means for the current position. No flips: more than
// the open quantity closes the position and the rest is never sent.
function bracketDraftKind({position,maxQuantity,entryReady},draft){
 if(!entryReady||draft?.type!=='market'||!['long','short'].includes(draft.direction)||!Number.isSafeInteger(draft.quantity)||draft.quantity<1)return null;
 if(!position)return draft.quantity<=maxQuantity?'open':null;
 if(position.direction===draft.direction)return position.quantity+draft.quantity<=maxQuantity?'add':null;
 return draft.quantity<position.quantity?'reduce':'close';
}
function createBracketTrading({io,contractId,tickSize,mark,makeTag=()=>'rrp-dyn-'+globalThis.crypto.randomUUID(),delay=wait,clock=()=>Date.now()}){
 if(!io||!positive(tickSize)||typeof mark!=='function')throw Error('Trading unavailable.');
 const ceiling=practiceQuantityCeiling(contractId);
 const at=price=>Number((Math.round(price/tickSize)*tickSize).toPrecision(14));
 const outcome=(status,message='',extra={})=>({status,message,...extra});
 const read=async()=>bracketView(await io.readBook(),contractId);
 // Reads may fail or lag; only the deadline decides. Never sends anything.
 async function until(check,ms){
  const end=clock()+ms;let view=null;
  for(let i=0;;i++){
   try{view=await read();if(check(view))return {ok:true,view};}catch{/* next read */}
   if(clock()>=end)return {ok:false,view};
   await delay(READ_WAITS[Math.min(i,READ_WAITS.length-1)]);
  }
 }
 async function send(route,body){
  if(await io.authorize()!==true)return {result:'locked'};
  try{
   const r=await io.send(route,{...body,accountId:io.accountId});
   if(r?.success===true&&r.errorCode===0)return {result:'sent',orderId:id(r.orderId)?r.orderId:null};
   // An explicit answer that nothing was done. Everything else is unclear.
   if(r?.success===false&&Number.isInteger(r.errorCode)&&r.errorCode!==0)return {result:'refused'};
  }catch{/* unclear */}
  return {result:'unclear',orderId:null};
 }
 const LOCKED=outcome('blocked','RR trading is locked on this device. Nothing was sent.');
 const CHANGED=outcome('changed','The position changed just before this action. Nothing was sent.');
 const sizeOf=view=>view?.position?.size??0;
 // The press was based on what the user saw. If TopstepX shows something else,
 // the same press could mean something different, so nothing is sent.
 const same=(view,seen)=>seen?view.position?.side===seen.side&&view.position.size===seen.size:!view.position;
 async function moveNative(view,kind,level){
  const row=view[kind],field=kind==='stop'?'stopPrice':'limitPrice',price=at(level);
  if(row[field]===price)return outcome('done');
  const sent=await send('Order/modify',{orderId:row.id,[field]:price});
  if(sent.result==='locked')return LOCKED;
  if(sent.result==='refused')return outcome('refused','TopstepX refused to move the '+labelOf[kind]+'. It is still where it was.');
  const seen=await until(v=>!v.position||v[kind]?.id===row.id&&v[kind][field]===price,MOVE_MS);
  return seen.ok?outcome('done'):outcome('unclear','RR could not confirm that the '+labelOf[kind]+' moved. Check it in TopstepX.');
 }
 // Wanted distance from the average price; null means far away.
 function levelFor(view,kind,ticks){
  const p=view.position,dir=(p.side==='long'?1:-1)*(kind==='stop'?-1:1);
  return Math.max(tickSize,p.averagePrice+dir*(ticks??FAR_TICKS)*tickSize);
 }
 // A level on the wrong side of the market would fill or be refused.
 function crossed(view,kind,level,m){const up=(view.position.side==='long')===(kind==='target');return up?level<=m:level>=m;}
 async function arrange(view,wanted){
  const jobs=['stop','target'].map(async kind=>{
   if(!view[kind])return kind==='target'?null:'TopstepX did not add an SL.';
   const level=levelFor(view,kind,wanted[kind]),m=mark();
   if(wanted[kind]!==null&&(!positive(m)||crossed(view,kind,at(level),m)))return 'The price already passed your '+labelOf[kind]+'. It stays where TopstepX put it.';
   const r=await moveNative(view,kind,level);return r.status==='done'?null:r.message;
  });
  return (await Promise.all(jobs)).filter(Boolean);
 }
 async function enter({direction,quantity,seen,stopTicks=null,targetTicks=null,onSent}){
  if(!['long','short'].includes(direction)||!id(quantity)||!validTicks(stopTicks)||!validTicks(targetTicks))return outcome('blocked','Invalid order. Nothing was sent.');
  let before;try{before=await read();}catch{return outcome('blocked','TopstepX could not be read. Nothing was sent.');}
  if(!same(before,seen))return CHANGED;
  if(before.position&&before.position.side!==direction)return CHANGED;
  // Separate exits cannot follow a changed size; other entries can still fill.
  if(before.others.length)return outcome('blocked','Other working orders exist in this market. Cancel them first. Nothing was sent.');
  const expected=sizeOf(before)+quantity;
  if(expected>ceiling)return outcome('blocked','More than RR\'s limit of '+ceiling+' contracts. Nothing was sent.');
  const tag=makeTag();if(!TAG.test(tag))return outcome('blocked','Order identity unavailable. Nothing was sent.');
  const sent=await send('Order/place',{contractId,type:2,side:direction==='long'?0:1,size:quantity,limitPrice:null,stopPrice:null,trailPrice:null,customTag:tag});
  if(sent.result==='locked')return LOCKED;
  if(sent.result==='refused')return outcome('refused','TopstepX refused the order. Nothing was opened.');
  if(sent.orderId)onSent?.({acknowledged:true,orderId:sent.orderId});
  const filled=await until(v=>v.position?.side===direction&&v.position.size>=expected,FILL_MS);
  if(!filled.ok){
   const now=sizeOf(filled.view);
   return outcome('unclear',now>sizeOf(before)?'Only part of the order is visible: '+now+' of '+expected+' contracts. Check TopstepX.':'RR could not confirm the order. Check TopstepX before trying again.');
  }
  if(before.position)return outcome('done');
  // Opening: wait for TopstepX's own bracket, then put it where the ticket says.
  const native=await until(v=>!v.position||!!v.stop&&!!v.target,BRACKET_MS),view=native.view;
  if(!view?.position)return outcome('closed','The position was closed right after the entry, probably by TopstepX\'s own SL or TP.');
  if(!view.stop)return outcome('no-bracket','No SL from TopstepX. This position has no stop. Set TopstepX to Position Brackets with the automatic bracket on.');
  const problems=await arrange(view,{stop:stopTicks,target:targetTicks});
  if(!view.target&&targetTicks!==null)problems.push('TopstepX did not add a TP. Set Profit in TopstepX.');
  return problems.length?outcome('partial',problems.join(' ')):outcome('done');
 }
 async function closeAt(view,quantity){
  const all=quantity>=view.position.size,left=all?0:view.position.size-quantity;
  const sent=await send(all?'Position/closeContract':'Position/partialCloseContract',all?{contractId}:{contractId,size:quantity});
  if(sent.result==='locked')return LOCKED;
  if(sent.result==='refused')return outcome('refused','TopstepX refused to close. The position is unchanged.');
  const done=await until(v=>sizeOf(v)<=left,FILL_MS);
  if(!done.ok)return outcome('unclear','RR could not confirm the close. Check TopstepX before trying again.');
  if(all){
   // TopstepX removes its own bracket; anything RR does not know stays.
   const clean=await until(v=>!!v.position||!v.others.length,3000);
   if(!clean.ok)return outcome('partial','Position closed, but '+(clean.view?.others.length??'some')+' order(s) are still working. Use Close all if you do not want them.');
  }
  return outcome('done');
 }
 async function reduce({quantity,seen}){
  if(!id(quantity)||!seen)return outcome('blocked','Invalid quantity. Nothing was sent.');
  let view;try{view=await read();}catch{return outcome('blocked','TopstepX could not be read. Nothing was sent.');}
  if(!view.position)return outcome('done','The position was already closed.');
  if(view.position.side!==seen.side)return CHANGED;
  // Closing can never open the other side, so a changed size is no reason to
  // refuse an exit: "everything" stays everything.
  return closeAt(view,quantity>=seen.size?view.position.size:quantity);
 }
 // price: where the line was dropped. ticks: a distance. null: none (far away).
 async function setLine({kind,orderId,price,ticks}){
  if(!labelOf[kind]||(price===undefined)===(ticks===undefined)||price!==undefined&&!positive(price)||ticks!==undefined&&!validTicks(ticks))return outcome('blocked','Invalid '+(labelOf[kind]??'order')+' level. Nothing was sent.');
  let view;try{view=await read();}catch{return outcome('blocked','TopstepX could not be read. Nothing was sent.');}
  if(!view.position)return outcome('changed','The position is closed. Nothing was sent.');
  if(!view[kind])return outcome('blocked','TopstepX has no single '+labelOf[kind]+' for this position. Nothing was sent.');
  if(orderId!==undefined&&view[kind].id!==orderId)return CHANGED;
  const level=price!==undefined?at(price):at(levelFor(view,kind,ticks));
  if(ticks===null)return moveNative(view,kind,level);
  const m=mark();if(!positive(m))return outcome('blocked','No fresh market price. Nothing was sent.');
  // Owner decision: dragging a line past the market means get out now, at
  // market. A line that is only being added has nothing to trigger yet: its
  // button starts at the entry price, often already past the market.
  const adding=price!==undefined&&hiddenDistance(view[kind][kind==='stop'?'stopPrice':'limitPrice'],view.position.averagePrice,tickSize);
  if(crossed(view,kind,level,m))return price!==undefined&&!adding?closeAt(view,view.position.size):outcome('blocked','The price already passed that '+labelOf[kind]+' level. Nothing was sent.');
  return moveNative(view,kind,level);
 }
 return Object.freeze({enter,reduce,setLine});
}
module.exports={FAR_TICKS,HIDDEN_TICKS,MAX_TICKS,validBracketEntryPreference,ticksFromField,bracketView,hiddenDistance,hideFarBracketLines,pendingBracketLine,bracketButtonMove,bracketDraftKind,createBracketTrading};
