// Presentation only: complete mirror rows can establish a candidate native
// book shape, but never authority to send or ownership of an entry. Direct
// execution must independently look up every parent and revalidate scope.
const {groupShape}=require('./practiceNativeGroupInspector');
const {normalizeBracket}=require('./dynamicPositionBrackets');
const {nativeMoveBook,planBatchMove}=require('./practiceNativeUnitMove');
const tickIndex=(p,t)=>Number.isFinite(p)&&p>0&&Number.isFinite(t)&&t>0&&Number.isSafeInteger(Math.round(p/t))&&Math.abs(p/t-Math.round(p/t))<=1e-6?Math.round(p/t):null;
function aggregateNativeUnitOrders({book,snapshot,accountId,tickSize}){
 if(!book?.fresh||!snapshot||snapshot.accountId!==accountId||snapshot.orderCoverage!=='complete'||snapshot.error||!Array.isArray(snapshot.orders)||!Array.isArray(snapshot.positions)||!Number.isFinite(tickSize)||tickSize<=0)return null;
 if(snapshot.orders.some(o=>!['Buy','Sell'].includes(o.side))||snapshot.positions.some(p=>!['Long','Short'].includes(p.side)))return null;
 const scope={accountId,contractId:book.contractId,tickSize,activeContract:true,orders:snapshot.orders.map(o=>({...o,accountId,side:o.side==='Buy'?0:1})),positions:snapshot.positions.map(p=>({...p,accountId,type:p.side==='Long'?1:2}))};
 const shape=groupShape(scope);
 if(shape.status!=='candidate'||!shape.groups.every(g=>g.stop.linkedOrderId===g.target.id||g.target.linkedOrderId===g.stop.id)||!Number.isFinite(shape.position.averagePrice)||shape.position.averagePrice<=0)return null;
 if(book.positions.length!==1||book.positions[0].id!=='provider:'+accountId+':position:'+shape.position.id||book.positions[0].quantity!==shape.position.size||book.positions[0].entryPrice!==shape.position.averagePrice||book.positions[0].side!==(shape.position.type===1?'buy':'sell')||book.orders.length!==scope.orders.length||new Set(book.orders.map(o=>o.id)).size!==book.orders.length)return null;
 const side=shape.position.type===1?'long':'short',levels={target:new Map(),stop:new Map()};
 for(const g of shape.groups){
  for(const [kind,row,price] of [['target',g.target,g.target.limitPrice],['stop',g.stop,g.stop.stopPrice]]){
   const ticks=tickIndex(price,tickSize),id='provider:'+accountId+':order:'+row.id;
   const projected=book.orders.find(o=>o.id===id);
   if(ticks===null||!projected||projected.price!==price||projected.quantity!==1||projected.side!==(side==='long'?'sell':'buy')||projected.type!==(kind==='target'?'limit':'stop'))return null;
   if(!levels[kind].has(ticks))levels[kind].set(ticks,[]);
   levels[kind].get(ticks).push(row);
  }
 }
 // The shared allocation model also rejects crossed/overlapping levels.
 let allocation;
 try{allocation=normalizeBracket({side,positionQuantity:shape.position.size,targets:[...levels.target].map(([priceTicks,rows])=>({priceTicks,quantity:rows.length})),stops:[...levels.stop].map(([priceTicks,rows])=>({priceTicks,quantity:rows.length}))});}catch{return null;}
 const nativeBook=nativeMoveBook(scope);if(!nativeBook)return null;
 const orders=[];
 for(const [kind,entries] of [['target',allocation.targets],['stop',allocation.stops]])for(const level of entries){
  const rows=levels[kind].get(level.priceTicks);
  // Synthetic display identity, never a real broker order ID. Keep member
  // IDs only in local presentation metadata; do not send to provider.
  orders.push({id:'rr-native-display:'+accountId+':'+book.contractId+':'+kind+':'+level.priceTicks+':'+nativeBook.key,side:side==='long'?'sell':'buy',type:kind==='target'?'limit':'stop',price:kind==='target'?rows[0].limitPrice:rows[0].stopPrice,quantity:level.quantity,draggable:false,quantityEditable:false,quantitySplitDraggable:false,meta:{nativeUnitAggregate:true,nativeRole:kind==='target'?'TP':'SL',nativeBookKey:nativeBook.key,providerStatus:1,fillVolume:0,memberIds:rows.map(o=>o.id).sort((a,b)=>a-b)}});
 }
 // This closure is presentation-only. The same planner runs on the fresh
 // direct account snapshot before review; neither the mirror nor a preview
 // authorizes execution.
 const mergeAllowed=(source,destination,quantity,marketPrice)=>{
  const src=orders.find(o=>o.id===source?.id),dst=orders.find(o=>o.id===destination?.id);
  if(!src||!dst||src.id===dst.id||src.meta.nativeRole!==dst.meta.nativeRole||source.price!==src.price||destination.price!==dst.price||source.quantity!==src.quantity||destination.quantity!==dst.quantity)return false;
  return !!planBatchMove(scope,{bookKey:nativeBook.key,positionId:shape.position.id,exitKind:src.meta.nativeRole==='TP'?'target':'stop',previousPrice:src.price,price:dst.price,quantity:src.quantity,moveQuantity:quantity,marketPrice}).steps;
 };
 return {...book,nativeUnitAggregate:true,nativeTickSize:tickSize,nativeMergeAllowed:mergeAllowed,practiceEditable:false,practiceProtectedClose:false,editable:false,orders};
}
// Only the active Practice chart may opt into guarded native moves.
function enableNativeUnitDrag(book,enabled){
 if(!book?.nativeUnitAggregate||!enabled)return book;
 return {...book,practiceEditable:true,nativeUnitMoveEditable:true,nativeCoordinatedClose:/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(book.contractId)&&book.positions.length===1&&[1,2].includes(book.positions[0].quantity),orders:book.orders.map(o=>({...o,draggable:true,quantitySplitDraggable:true}))};
}
// Normal aggregate X is a whole-position gesture, never a cancellation of
// a synthetic TP/SL line. Compact retains its existing mapped position ID.
function nativeAggregateCloseId(book,payload){
 if(!book?.nativeUnitAggregate||!book.fresh||!book.practiceEditable||!book.nativeUnitMoveEditable||book.positions.length!==1||payload?.positionId!==book.positions[0].id)return null;
 if(book.nativeCompact)return book.nativeCompactOriginalPositionId??null;
 return book.nativeCoordinatedClose===true&&[1,2].includes(book.positions[0].quantity)?book.positions[0].id:null;
}
function nativeMoveIntent(book,payload,split){
 if(!book?.nativeUnitMoveEditable||!book.fresh||!payload)return null;
 const o=book.orders.find(o=>o.id===payload.orderId);
 if(!o?.meta?.nativeUnitAggregate||payload.previousPrice!==o.price||!Number.isFinite(payload.newPrice)||payload.newPrice<=0||payload.newPrice===o.price||split&&(payload.quantity!==o.quantity||!Number.isSafeInteger(payload.moveQuantity)||payload.moveQuantity<1||payload.moveQuantity>o.quantity))return null;
 // TradeCanvas already resolved the visible merge destination. Never
 // independently snap a released intent to a different existing price.
 return {bookKey:o.meta.nativeBookKey,exitKind:o.meta.nativeRole==='TP'?'target':'stop',previousPrice:o.price,price:payload.newPrice,quantity:o.quantity,moveQuantity:split?payload.moveQuantity:o.quantity};
}
// Session-local, Practice-only presentation of explicitly verified distant
// native orders. A price alone never establishes a standby identity.
const {STANDBY_TICKS}=require('./practiceNativeUnitEntry');
const REVEAL_TICKS=1000;
function compactNativeUnitOrders(book,records,mark){
 if(!book?.nativeUnitAggregate||!book.fresh||!Array.isArray(records)||!Number.isFinite(mark)||mark<=0)return book;
 const p=book.positions[0],dir=p.side==='buy'?1:-1,tick=book.nativeTickSize;
 const activeRecords=records.filter(r=>p.id==='provider:'+r.accountId+':position:'+r.positionId&&book.contractId===r.contractId);
 const hidden=book.orders.filter(o=>{
  const role=o.meta.nativeRole==='TP'?'target':'stop';
  // Never suppress a mixed-price aggregate or a nearby working order.
  return dir*(o.price-mark)*(role==='target'?1:-1)>REVEAL_TICKS*tick&&o.meta.memberIds.every(id=>activeRecords.some(r=>r[role+'Id']===id&&r[role+'Price']===o.price&&r[role+'Activated']!==true));
 });
 const single=p.quantity===1;
 // Keep the ordinary position-line representation after both legs are
 // explicitly moved; never compact a position whose identities are unknown.
 if(!hidden.length&&!(single&&book.orders.every(o=>{const role=o.meta.nativeRole==='TP'?'target':'stop';return o.meta.memberIds.every(id=>activeRecords.some(r=>r[role+'Id']===id));})))return book;
 // If a verified original leg is approaching market, reveal the entire
 // book instead of pretending the standby protection is still distant.
 if(book.orders.some(o=>{const role=o.meta.nativeRole==='TP'?'target':'stop';return o.meta.memberIds.some(id=>activeRecords.some(r=>r[role+'Id']===id&&r[role+'Price']===o.price&&r[role+'Activated']!==true))&&!hidden.includes(o);}))return book;
 const visible=book.orders.filter(o=>!hidden.includes(o));
 const pos={...p,id:'rr-compact:'+p.id+':'+book.orders[0].meta.nativeBookKey};
 // For a single unit use the chart's native position protection handles.
 // For multiple units retain the ordinary aggregate order lines.
 if(single)for(const o of visible)pos[o.meta.nativeRole==='TP'?'takeProfit':'stopLoss']=o.price;
 return {...book,nativeCompact:true,nativeCompactOriginalPositionId:p.id,nativeCompactAllOrders:book.orders,nativeCompactHidden:hidden,positions:[pos],orders:single?[]:visible};
}
function compactPositionMoveIntent(book,payload,mark){
 if(!book?.nativeCompact||!book.nativeUnitMoveEditable||!book.fresh||payload?.positionId!==book.positions[0]?.id||!Number.isFinite(mark)||mark<=0)return null;
 const fields=['takeProfit','stopLoss'].filter(k=>Object.hasOwn(payload,k));
 if(fields.length!==1||!Number.isFinite(payload[fields[0]])||payload[fields[0]]<=0)return null;
 const kind=fields[0]==='takeProfit'?'target':'stop',role=kind==='target'?'TP':'SL',dir=book.positions[0].side==='buy'?1:-1;
 // With more than one unit each gesture activates one exact standby leg.
 // Rank/freshness and terminal execution remain the direct engine's job.
 const eligible=(book.positions[0].quantity===1?book.nativeCompactAllOrders:book.nativeCompactHidden).filter(o=>o.meta.nativeRole===role);
 const source=eligible.slice().sort((a,b)=>kind==='target'?dir*(a.price-b.price):dir*(b.price-a.price))[0];
 if(!source||payload[fields[0]]===source.price)return null;
 return {bookKey:source.meta.nativeBookKey,exitKind:kind,previousPrice:source.price,price:payload[fields[0]],quantity:source.quantity,moveQuantity:1};
}

// Presentation only (owner request 2026-12-21): after a released drag, show
// the intended result at once instead of the old line until the provider
// confirms. A move shows the dragged quantity at its new price; a drag past
// the market (a market exit) hides that quantity, or every exit line when
// the whole position exits. While pending nothing is draggable. As soon as
// the book no longer contains the dragged line (provider changed it) the
// real book is shown; a refusal clears the pending state (snap back).
function applyPendingNativeDisplay(book,pending){
 if(!book?.nativeUnitAggregate||!pending||book.contractId!==pending.contractId)return book;
 const o=book.orders.find(r=>r.id===pending.orderId);
 if(!o||!Number.isSafeInteger(pending.moveQuantity)||pending.moveQuantity<1||pending.moveQuantity>o.quantity)return book;
 const frozen=r=>({...r,draggable:false,quantitySplitDraggable:false,quantityEditable:false,meta:{...r.meta,nativePending:true}});
 let orders;
 if(pending.exit){
  orders=pending.full?[]:book.orders.flatMap(r=>r.id!==o.id?[r]:r.quantity>pending.moveQuantity?[{...r,quantity:r.quantity-pending.moveQuantity}]:[]);
 }else{
  if(!Number.isFinite(pending.price)||pending.price<=0)return book;
  orders=book.orders.flatMap(r=>r.id!==o.id?[r]:r.quantity===pending.moveQuantity?[{...r,price:pending.price}]:[{...r,quantity:r.quantity-pending.moveQuantity},{...r,id:r.id+':pending',price:pending.price,quantity:pending.moveQuantity}]);
 }
 return {...book,nativePending:true,orders:orders.map(frozen)};
}
module.exports={applyPendingNativeDisplay,aggregateNativeUnitOrders,enableNativeUnitDrag,nativeAggregateCloseId,nativeMoveIntent,compactNativeUnitOrders,compactPositionMoveIntent,STANDBY_TICKS};
