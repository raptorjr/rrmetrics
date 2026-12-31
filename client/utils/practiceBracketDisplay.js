// Chart side of Dynamic OCO on Position Brackets. Presentation only: it shows
// TopstepX's orders as SL and TP lines and reads gestures. The order engine
// reads TopstepX itself before sending anything.
const {kinds,sideLines,movedLines,wantedLines,outward}=require('./practiceBracketSplit');
const {hiddenDistance}=require('./practiceBracketTrading');
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const TYPE={stop:'stop',target:'limit'};
const toTicks=(price,tickSize)=>Math.round(price/tickSize);
const toPrice=(ticks,tickSize)=>Number((ticks*tickSize).toPrecision(14));
// rows: exit orders without a parent, {id,kind,price,quantity}. The mirror has
// no order tags, so TopstepX's own order is the farthest one that covers the
// whole position. RR's separate ones never do together with a visible native.
function bracketSides({side,size,averagePrice,tickSize,rows}){
 return Object.fromEntries(kinds.map(kind=>{
  const own=rows.filter(r=>r.kind===kind&&positive(r.price)),dir=outward(side,kind);
  const native=own.filter(r=>r.quantity>=size).sort((a,b)=>dir*(b.price-a.price))[0]??null;
  return [kind,sideLines({side,kind,size,
   native:native&&{id:native.id,ticks:toTicks(native.price,tickSize),hidden:hiddenDistance(native.price,averagePrice,tickSize)},
   inner:own.filter(r=>r!==native).map(r=>({id:r.id,ticks:toTicks(r.price,tickSize),quantity:r.quantity}))})];
 }));
}
const splitOpen=sides=>!!sides&&kinds.some(kind=>sides[kind].inner.length>0);
// Separate orders fill the whole position or more: the engine must tidy up.
const needsTidy=sides=>!!sides&&kinds.some(kind=>sides[kind].inner.length>0&&sides[kind].held>=sides[kind].size);
// Markets not on screen whose split lines may no longer fit. The mirror has no
// order tags, so this only says where to look; the engine touches nothing but
// RR's own split orders.
function otherMarketsToTidy(books,markets,activeKey){
 return Object.values(books??{}).flatMap(book=>{
  const tickSize=markets.find(m=>m.key===book.contractId)?.contract?.tickSize;
  if(book.contractId===activeKey||!positive(tickSize)||book.positions.length>1)return [];
  const look=book.positions.length?needsTidy(bracketBook(book,tickSize).bracketSides):book.orders.some(o=>['limit','stop'].includes(o.type)&&o.meta?.parentOrderId==null&&!o.meta?.waiting);
  return look?[{contractId:book.contractId,tickSize,key:JSON.stringify([book.contractId,book.positions.map(p=>[p.side,p.quantity]),book.orders.map(o=>[o.id,o.quantity,o.price])])}]:[];
 });
}
const exitOf=(p,o)=>!o.meta?.waiting&&o.meta?.parentOrderId==null&&o.side!==p.side&&['limit','stop'].includes(o.type);
// "No SL" when nothing has a stop, "SL 2 of 6" when only some contracts have.
function stopNote(stop){return !stop.none?null:stop.none===stop.size?'No SL':'SL '+(stop.size-stop.none)+' of '+stop.size;}
function linesToOrders(book,tickSize,lines){
 const p=book.positions[0];
 return lines.map(l=>({id:l.id,side:p.side==='buy'?'sell':'buy',type:TYPE[l.kind],price:toPrice(l.ticks,tickSize),quantity:l.quantity,meta:{providerStatus:1,parentOrderId:null,fillVolume:0,bracketLine:l.kind}}));
}
// The lines and what is missing, once each side is known. rest: the orders
// that are not part of them.
function bookWithSides(book,sides,tickSize,rest){
 const lines=kinds.flatMap(kind=>sides[kind].lines.map(l=>({...l,kind})));
 const missing=kinds.filter(kind=>sides[kind].native&&sides[kind].none>0);
 return {...book,orders:[...rest,...linesToOrders(book,tickSize,lines)],
  bracketSides:sides,bracketTick:tickSize,bracketMissing:missing,bracketNote:[stopNote(sides.stop),splitOpen(sides)?'Split':null].filter(Boolean).join(' · ')};
}
// The book as the trader thinks of it: one line per price with its contracts.
function bracketBook(book,tickSize){
 const p=book?.positions?.length===1?book.positions[0]:null;
 if(!p||!positive(tickSize)||!positive(p.entryPrice))return book;
 const exits=book.orders.filter(o=>exitOf(p,o)&&[undefined,1,6].includes(o.meta?.providerStatus));
 const sides=bracketSides({side:p.side==='buy'?'long':'short',size:p.quantity,averagePrice:p.entryPrice,tickSize,rows:exits.map(o=>({id:o.id,kind:o.type==='stop'?'stop':'target',price:o.price,quantity:o.quantity-(o.meta?.fillVolume>0?o.meta.fillVolume:0)}))});
 return bookWithSides(book,sides,tickSize,book.orders.filter(o=>!exits.includes(o)));
}
// What a released gesture means. shown: contracts on that line on screen.
function bracketGesture(book,name,payload){
 const sides=book?.bracketSides,p=book?.positions?.[0];if(!sides||!payload)return null;
 if(name==='position'){
  const fields=['stopLoss','takeProfit'].filter(k=>Object.hasOwn(payload,k));
  if(payload.positionId!==p.id||fields.length!==1||!positive(payload[fields[0]]))return null;
  const kind=fields[0]==='stopLoss'?'stop':'target',view=sides[kind];
  return book.bracketMissing.includes(kind)?{kind,orderId:view.native.id,shown:view.none,price:payload[fields[0]]}:null;
 }
 const kind=kinds.find(k=>sides[k].lines.some(l=>l.id===payload.orderId)),line=kind&&sides[kind].lines.find(l=>l.id===payload.orderId);
 if(!line)return null;
 const base={kind,orderId:line.id,shown:line.quantity};
 if(name==='cancel')return {...base,ticks:null};
 if(name==='modify')return positive(payload.newPrice)&&toTicks(payload.newPrice,book.bracketTick)!==line.ticks?{...base,price:payload.newPrice}:null;
 if(name==='split')return positive(payload.newPrice)&&toTicks(payload.newPrice,book.bracketTick)!==line.ticks&&payload.quantity===line.quantity&&Number.isSafeInteger(payload.moveQuantity)&&payload.moveQuantity>=1&&payload.moveQuantity<=line.quantity?{...base,quantity:payload.moveQuantity,price:payload.newPrice}:null;
 return null;
}
const lineKey=lines=>JSON.stringify(lines.map(l=>[l.kind,l.ticks,l.quantity]).sort((a,b)=>String(a).localeCompare(String(b))));
const linesOf=sides=>kinds.flatMap(kind=>sides[kind].lines.map(l=>({kind,ticks:l.ticks,quantity:l.quantity})));
// The result of a gesture, shown at once until TopstepX's book has it.
function bracketPending(book,gesture,mark){
 const view=book?.bracketSides?.[gesture?.kind];if(!view)return null;
 const to=gesture.ticks===null?null:toTicks(gesture.price,book.bracketTick),moved=movedLines(view,{id:gesture.orderId,quantity:gesture.quantity,to});
 if(!moved)return null;
 const want=new Map(moved.want),dir=outward(view.side,view.kind);
 // Past the market: those contracts leave at market. The position gets smaller,
 // so the other side loses its farthest lines too, as the engine will do.
 const exit=to!==null&&!moved.adding&&positive(mark)&&dir*(to*book.bracketTick-mark)<=0;
 if(exit){const n=want.get(to)-moved.quantity;if(n>0)want.set(to,n);else want.delete(to);}
 const target=exit?view.size-moved.quantity:view.size;
 const lines=target<1?[]:kinds.flatMap(kind=>[...(kind===gesture.kind?want:wantedLines(book.bracketSides[kind],target))].map(([ticks,quantity])=>({kind,ticks,quantity})));
 return {bracket:true,contractId:book.contractId,size:view.size,target,lines,key:lineKey(lines)};
}
// Until the book shows the whole result. A half-finished change, a position
// already smaller but a line not yet moved, is not shown: it looked like lines
// jumping around. Any other size means something else happened.
function bracketPendingOver(book,pending){
 const size=book?.bracketSides?.stop.size;
 return size===undefined||size!==pending.size&&size!==pending.target||size===pending.target&&lineKey(linesOf(book.bracketSides))===pending.key;
}
function pendingBracketBook(book,pending){
 if(book?.contractId!==pending?.contractId||bracketPendingOver(book,pending))return book;
 const ids=new Set(kinds.flatMap(kind=>book.bracketSides[kind].lines.map(l=>l.id))),stops=pending.lines.filter(l=>l.kind==='stop').reduce((n,l)=>n+l.quantity,0);
 const orders=linesToOrders(book,book.bracketTick,pending.lines.map((l,i)=>({...l,id:'rr-bracket-pending:'+i}))).map(o=>({...o,draggable:false,quantitySplitDraggable:false}));
 return {...book,orders:[...book.orders.filter(o=>!ids.has(o.id)),...orders],bracketMissing:[],bracketNote:stops||!book.bracketNote.startsWith('No SL')?book.bracketNote.replace(/^No SL( · )?/,''):book.bracketNote};
}
module.exports={bookWithSides,otherMarketsToTidy,bracketSides,splitOpen,needsTidy,bracketBook,bracketGesture,bracketPending,bracketPendingOver,pendingBracketBook};
