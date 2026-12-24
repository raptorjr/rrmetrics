// Dynamic OCO on Position Brackets (Practice): SL and TP lines, split and merge.
// Design: docs/DYNAMIC-OCO-POSITION-BRACKETS.md. TopstepX creates the bracket,
// keeps its size equal to the position and removes it at the close (ORDER-11).
// RR sends the entry, moves the two native orders and closes. Only split lines
// need separate orders, placed inside the native ones and marked with RR's own
// tag. TopstepX's own book is the only truth: every action starts from a fresh
// read, sends once and then reads until the result is visible. An unclear
// answer is never sent again.
// Runs only on the user's own device, never on Babylon.
const {practiceQuantityCeiling}=require('./projectxPracticeExecution');
const {kinds,sideLines,wantedLines,movedLines,ordersFor,innerChanges}=require('./practiceBracketSplit');
// "No SL" / "No TP" is the native order moved far away, never cancelled: once
// cancelled it cannot be recreated through the API. TopstepX accepted 20,000
// ticks for both on MGC (ORDER-11 test 8), the largest distance tried. That was
// 55 % of the price. In a market with few ticks in its price (oil, grains) the
// same distance would be below zero, so there 55 % of the price is the limit.
const FAR_TICKS=20000,FAR_SHARE=.55,MAX_TICKS=3000;
const farTicks=(averagePrice,tickSize)=>Math.max(1,Math.min(FAR_TICKS,Math.floor(averagePrice/tickSize*FAR_SHARE)));
// Half of that distance or more from the average price counts as "none".
const hiddenTicks=(averagePrice,tickSize)=>farTicks(averagePrice,tickSize)/2;
const TAG=/^rrp-[a-zA-Z0-9-]{1,80}$/;
// Split lines carry their own tag, so they are recognised after a reload, on
// another device and never confused with an entry order.
const INNER=/^rrp-in-[a-zA-Z0-9-]{1,70}$/;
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
 const orders=book.orders.filter(o=>o.contractId===contractId),working=o=>o.status===undefined||[1,6].includes(o.status);
 const own=orders.filter(o=>INNER.test(o.customTag??''));
 // Without a position every split line is a leftover. So is one that would
 // add to a position that has since turned around.
 if(!p)return {position:null,stop:null,target:null,inner:[],stray:own,others:orders.filter(o=>!own.includes(o)),orders};
 const exit=p.type===1?1:0,native=o=>o.side===exit&&o.parentOrderId==null&&o.size===p.size&&!TAG.test(o.customTag??'')&&working(o);
 const only=type=>{const rows=orders.filter(o=>o.type===type&&native(o));return rows.length===1?rows[0]:null;};
 const stop=only(4),target=only(1),inner=own.filter(o=>o.side===exit&&[1,4].includes(o.type)&&working(o)),stray=own.filter(o=>o.side!==exit);
 return {position:{id:p.id,side:p.type===1?'long':'short',size:p.size,averagePrice:p.averagePrice},stop,target,inner,stray,others:orders.filter(o=>o!==stop&&o!==target&&!own.includes(o)),orders};
}
// Display rule shared by chart and ticket: a full-size native order this far
// from the average price is RR's "none". Works after a reload, without memory.
function hiddenDistance(price,averagePrice,tickSize){return positive(price)&&positive(averagePrice)&&positive(tickSize)&&Math.abs(price-averagePrice)/tickSize>=hiddenTicks(averagePrice,tickSize);}
// What a Buy or Sell press means for the current position. No flips: more than
// the open quantity closes the position and the rest is never sent.
function bracketDraftKind({position,maxQuantity,entryReady},draft){
 if(!entryReady||draft?.type!=='market'||!['long','short'].includes(draft.direction)||!Number.isSafeInteger(draft.quantity)||draft.quantity<1)return null;
 if(!position)return draft.quantity<=maxQuantity?'open':null;
 if(position.direction===draft.direction)return position.quantity+draft.quantity<=maxQuantity?'add':null;
 return draft.quantity<position.quantity?'reduce':'close';
}
function createBracketTrading({io,contractId,tickSize,mark,makeTag=()=>'rrp-dyn-'+globalThis.crypto.randomUUID(),makeInnerTag=()=>'rrp-in-'+globalThis.crypto.randomUUID(),delay=wait,clock=()=>Date.now()}){
 if(!io||!positive(tickSize)||typeof mark!=='function')throw Error('Trading unavailable.');
 const ceiling=practiceQuantityCeiling(contractId);
 const toTicks=price=>Math.round(price/tickSize),at=price=>Number((toTicks(price)*tickSize).toPrecision(14));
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
  return Math.max(tickSize,p.averagePrice+dir*(ticks??farTicks(p.averagePrice,tickSize))*tickSize);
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
 const field=kind=>kind==='stop'?'stopPrice':'limitPrice',typeOf={stop:4,target:1};
 // One side of the position as lines, from TopstepX's own orders.
 function side(view,kind){
  const p=view.position,row=view[kind];
  return sideLines({side:p.side,kind,size:p.size,
   native:row?{id:row.id,ticks:toTicks(row[field(kind)]),hidden:hiddenDistance(row[field(kind)],p.averagePrice,tickSize)}:null,
   inner:view.inner.filter(o=>o.type===typeOf[kind]).map(o=>({id:o.id,ticks:toTicks(o[field(kind)]),quantity:o.size-(o.fillVolume??0),partial:(o.fillVolume??0)>0})).filter(o=>o.quantity>0)});
 }
 const gone=orderId=>v=>!v.orders.some(o=>o.id===orderId);
 // Sends one group together and reads until every change is visible. A change
 // on an order that has filled meanwhile counts as finished: the next read
 // shows a smaller position and the caller stops there.
 async function group(jobs){
  if(!jobs.length)return {problems:[],view:null};
  const sent=await Promise.all(jobs.map(async job=>({job,...await send(job.route,job.body)})));
  if(sent.every(s=>s.result==='locked'))return {locked:true,problems:[LOCKED.message]};
  const finished=(v,job)=>job.check(v)||job.orderId!==undefined&&gone(job.orderId)(v);
  const open=sent.filter(s=>s.result==='sent'||s.result==='unclear');
  const seen=await until(v=>open.every(s=>finished(v,s.job)),MOVE_MS);
  return {view:seen.view,problems:sent.filter(s=>!seen.view||!finished(seen.view,s.job)).map(s=>s.result==='refused'?'TopstepX refused to '+s.job.what+'.':'RR could not confirm this change: '+s.job.what+'. Check it in TopstepX.')};
 }
 const cancelJob=(orderId,what)=>({route:'Order/cancel',body:{orderId},orderId,check:gone(orderId),what:what??'cancel a split line'});
 const shrinkJobs=(changes)=>changes.shrink.map(c=>c.cancel?cancelJob(c.id):{route:'Order/modify',body:{orderId:c.id,size:c.quantity},orderId:c.id,check:v=>v.orders.some(o=>o.id===c.id&&o.size===c.quantity),what:'make a split line smaller'});
 // Turns the wanted lines into order changes, one safe group at a time.
 // Stops at the first problem; what is left is always covered by the native
 // orders, never by too many separate ones.
 async function arrangeLines(view,wants){
  const size=view.position.size,plans=kinds.filter(kind=>wants[kind]).map(kind=>{
   const now=side(view,kind),to=ordersFor(now,wants[kind],size),row=view[kind];
   const level=to.native===undefined?null:to.native===null?(now.native.hidden?null:at(levelFor(view,kind,null))):at(to.native*tickSize);
   return {kind,row,level:level!==null&&row[field(kind)]!==level?level:null,changes:innerChanges(now,to.inner)};
  });
  const label=kind=>labelOf[kind];
  const steps=[
   plans.flatMap(p=>shrinkJobs(p.changes)),
   plans.filter(p=>p.level!==null).map(p=>({route:'Order/modify',body:{orderId:p.row.id,[field(p.kind)]:p.level},orderId:p.row.id,check:v=>v.orders.some(o=>o.id===p.row.id&&o[field(p.kind)]===p.level),what:'move the '+label(p.kind)})),
   plans.flatMap(p=>p.changes.move.map(c=>({route:'Order/modify',body:{orderId:c.id,[field(p.kind)]:at(c.ticks*tickSize)},orderId:c.id,check:v=>v.orders.some(o=>o.id===c.id&&o[field(p.kind)]===at(c.ticks*tickSize)),what:'move the '+label(p.kind)}))),
   plans.flatMap(p=>p.changes.grow.map(c=>{
    if(c.id!==undefined)return {route:'Order/modify',body:{orderId:c.id,size:c.quantity},orderId:c.id,check:v=>v.orders.some(o=>o.id===c.id&&o.size===c.quantity),what:'make a split line larger'};
    const tag=makeInnerTag(),price=at(c.ticks*tickSize);
    return {route:'Order/place',body:{contractId,type:typeOf[p.kind],side:view.position.side==='long'?1:0,size:c.quantity,limitPrice:p.kind==='target'?price:null,stopPrice:p.kind==='stop'?price:null,trailPrice:null,customTag:tag},check:v=>v.orders.some(o=>o.customTag===tag)||v.position?.size!==size,what:'place the split '+label(p.kind)};
   }))
  ];
  let changed=false;
  for(const jobs of steps){
   if(!jobs.length)continue;
   const r=await group(jobs);if(r.locked)return changed?outcome('partial',LOCKED.message):LOCKED;
   changed=true;
   if(r.problems.length)return outcome('partial',r.problems.join(' '));
   // A line filled or the size changed: the plan no longer fits.
   if(r.view?.position?.side!==view.position.side||r.view.position.size!==size)return outcome('changed',r.view?.position?'The position changed while RR moved the lines. Check them.':'The position closed while RR moved the lines.');
  }
  return outcome('done');
 }
 // RR's own leftovers when flat or on the wrong side. Nothing else is touched.
 async function clearStray(view){
  const r=await group(view.stray.map(o=>cancelJob(o.id,'cancel a leftover split order')));
  return r.problems.length?outcome('partial',r.problems.join(' ')+' It could open a new position. Use Close all if it is still there.'):outcome('done');
 }
 // After a fill, a reload or on another device: make the separate orders fit
 // the position again. Position and orders come from two reads, so nothing is
 // decided until two in a row agree.
 async function tidy(){
  const key=v=>JSON.stringify([v.position,v.orders.map(o=>[o.id,o.size,o.fillVolume??0,o.status??null,o.stopPrice??null,o.limitPrice??null])]);
  let view=null;
  for(let i=0,last=null;i<6&&!view;i++){
   if(i)await delay(500);
   try{const v=await read(),k=key(v);if(k===last)view=v;last=k;}catch{last=null;}
  }
  if(!view)return outcome('unclear','');
  if(view.stray.length){const r=await clearStray(view);if(r.status!=='done')return r;}
  if(!view.position||!view.inner.length)return outcome('done');
  return arrangeLines(view,Object.fromEntries(kinds.map(kind=>[kind,wantedLines(side(view,kind))])));
 }
 async function enter({direction,quantity,seen,stopTicks=null,targetTicks=null,onSent}){
  if(!['long','short'].includes(direction)||!id(quantity)||!validTicks(stopTicks)||!validTicks(targetTicks))return outcome('blocked','Invalid order. Nothing was sent.');
  let before;try{before=await read();}catch{return outcome('blocked','TopstepX could not be read. Nothing was sent.');}
  if(!same(before,seen))return CHANGED;
  if(before.position&&before.position.side!==direction)return CHANGED;
  // Leftover split orders could fill against the new position.
  if(before.stray.length){const r=await clearStray(before);if(r.status!=='done')return r;}
  // Separate exits cannot follow a changed size; other entries can still fill.
  if(before.others.length)return outcome('blocked','Other working orders exist in this market. Cancel them first. Nothing was sent.');
  // So far away it would count as "none": the trader must not think it is set.
  if(!before.position){const m=mark(),most=positive(m)?Math.floor(hiddenTicks(m,tickSize)*.9):MAX_TICKS;for(const [kind,ticks] of [['stop',stopTicks],['target',targetTicks]])if(ticks>most)return outcome('blocked','That '+labelOf[kind]+' is too far for this market: at most '+most+' ticks. Nothing was sent.');}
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
 // Out first: the close is sent before any line is touched. As soon as it is
 // accepted, split lines that no longer fit are taken away. wants: the lines
 // to keep, when the closed contracts come from one particular line.
 async function closeAt(view,quantity,wants={}){
  const all=quantity>=view.position.size,left=all?0:view.position.size-quantity;
  const sent=await send(all?'Position/closeContract':'Position/partialCloseContract',all?{contractId}:{contractId,size:quantity});
  if(sent.result==='locked')return LOCKED;
  if(sent.result==='refused')return outcome('refused','TopstepX refused to close. The position is unchanged.');
  const target=Object.fromEntries(kinds.map(kind=>[kind,wants[kind]??(all?new Map():wantedLines(side(view,kind),left))]));
  const cut=view.inner.length?(all?view.inner.map(o=>cancelJob(o.id)):kinds.flatMap(kind=>{const now=side(view,kind);return shrinkJobs(innerChanges(now,ordersFor(now,target[kind],left).inner));})):[];
  const [done,trimmed]=await Promise.all([until(v=>sizeOf(v)<=left,FILL_MS),group(cut)]);
  if(!done.ok)return outcome('unclear','RR could not confirm the close. Check TopstepX before trying again.');
  if(all){
   // TopstepX removes its own bracket; anything RR does not know stays.
   const clean=await until(v=>!!v.position||!v.others.length&&!v.stray.length,3000);
   if(!clean.ok){const n=clean.view?clean.view.others.length+clean.view.stray.length:null;return outcome('partial','Position closed, but '+(n??'some')+' order(s) are still working. Use Close all if you do not want them.');}
   return outcome('done');
  }
  if(trimmed.problems.length)return outcome('partial',trimmed.problems.join(' '));
  if(!view.inner.length)return outcome('done');
  // The native orders follow the new size a moment later.
  const fresh=await until(v=>!v.position||v.position.size<=left&&kinds.every(kind=>!view[kind]||!!v[kind]),MOVE_MS);
  if(!fresh.view?.position||fresh.view.position.size!==left)return outcome('done');
  return arrangeLines(fresh.view,target);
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
 // One gesture on one line. price: where it was dropped. ticks: a distance.
 // null: the X. orderId: the line; left out it is TopstepX's own order.
 // quantity: contracts dragged, out of `shown` on the line. all: every
 // contract on this side goes to one line (breakeven).
 async function setLine({kind,orderId,price,ticks,quantity,shown,all=false}){
  if(!labelOf[kind]||(price===undefined)===(ticks===undefined)||price!==undefined&&!positive(price)||ticks!==undefined&&!validTicks(ticks)||quantity!==undefined&&!id(quantity))return outcome('blocked','Invalid '+(labelOf[kind]??'order')+' level. Nothing was sent.');
  let view;try{view=await read();}catch{return outcome('blocked','TopstepX could not be read. Nothing was sent.');}
  // Just after a fill TopstepX's own order still has the old size.
  if(view.position&&!view[kind]&&view.orders.length)view=(await until(v=>!v.position||!!v[kind],1500)).view??view;
  if(!view.position)return outcome('changed','The position is closed. Nothing was sent.');
  const own=view.inner.find(o=>o.id===orderId&&o.type===typeOf[kind]);
  if(!own&&!view[kind])return outcome('blocked','TopstepX has no single '+labelOf[kind]+' for this position. Nothing was sent.');
  // An order from TopstepX itself: the X still cancels it, nothing else.
  if(ticks===null&&view.others.some(o=>o.id===orderId)){const r=await group([cancelJob(orderId,'cancel that order')]);return r.locked?LOCKED:r.problems.length?outcome('partial',r.problems.join(' ')):outcome('done');}
  if(orderId!==undefined&&!own&&view[kind].id!==orderId)return view.others.some(o=>o.id===orderId)?outcome('blocked','That order was not placed by RR here. Change it in TopstepX. Nothing was sent.'):CHANGED;
  const lines=side(view,kind),level=ticks===null?null:toTicks(price!==undefined?price:levelFor(view,kind,ticks));
  const from=orderId??view[kind].id;
  // Changing the native order with no lines inside it needs no split rules.
  const move=all?{want:new Map([[level,view.position.size]]),adding:true}:movedLines(lines,{id:from,quantity,to:level});
  if(!move||shown!==undefined&&(lines.lines.find(l=>l.id===from)?.quantity??lines.none)!==shown)return outcome('changed','That line changed just before this action. Nothing was sent.');
  if(level!==null&&hiddenDistance(at(level*tickSize),view.position.averagePrice,tickSize))return outcome('blocked','That is too far from the entry price for an '+labelOf[kind]+'. Nothing was sent.');
  if(level!==null){
   const m=mark();if(!positive(m))return outcome('blocked','No fresh market price. Nothing was sent.');
   // Owner decision: dragging a line past the market means get out now, at
   // market. A line that is only being added has nothing to trigger yet: its
   // button starts at the entry price, often already past the market.
   if(crossed(view,kind,at(level*tickSize),m)){
    if(move.adding&&!all)return outcome('blocked','You are '+view.position.side+', so '+labelOf[kind]+' goes '+((view.position.side==='long')===(kind==='target')?'above':'below')+' the current price. Nothing was sent.',{code:'wrong-side'});
    if(price===undefined||move.adding)return outcome('blocked','The price already passed that '+labelOf[kind]+' level. Nothing was sent.');
    const kept=new Map(move.want),n=kept.get(level)-move.quantity;if(n>0)kept.set(level,n);else kept.delete(level);
    return closeAt(view,move.quantity,{[kind]:kept});
   }
  }
  return arrangeLines(view,{[kind]:move.want});
 }
 return Object.freeze({enter,reduce,setLine,tidy});
}
module.exports={FAR_TICKS,MAX_TICKS,farTicks,validBracketEntryPreference,ticksFromField,bracketView,hiddenDistance,bracketDraftKind,createBracketTrading};
