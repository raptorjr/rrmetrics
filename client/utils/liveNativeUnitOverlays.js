// Presentation only: complete mirror rows can establish a candidate native
// book shape, but never authority to send or ownership of an entry. Direct
// execution must independently look up every parent and revalidate scope.
const {groupShape}=require('./practiceNativeGroupInspector');
const {normalizeBracket}=require('./dynamicPositionBrackets');
const {nativeMoveBook}=require('./practiceNativeUnitMove');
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
 return {...book,nativeUnitAggregate:true,nativeTickSize:tickSize,practiceEditable:false,practiceProtectedClose:false,editable:false,orders};
}
// Only the active Practice chart may opt into the guarded single-unit path.
function enableNativeUnitDrag(book,enabled){
 if(!book?.nativeUnitAggregate||!enabled)return book;
 return {...book,practiceEditable:true,nativeUnitMoveEditable:true,orders:book.orders.map(o=>({...o,draggable:true,quantitySplitDraggable:true}))};
}
function nativeMoveIntent(book,payload,split){
 if(!book?.nativeUnitMoveEditable||!book.fresh||!payload)return null;
 const o=book.orders.find(o=>o.id===payload.orderId);
 if(!o?.meta?.nativeUnitAggregate||payload.previousPrice!==o.price||!Number.isFinite(payload.newPrice)||payload.newPrice<=0||payload.newPrice===o.price||split&&(payload.quantity!==o.quantity||!Number.isSafeInteger(payload.moveQuantity)||payload.moveQuantity<1||payload.moveQuantity>o.quantity))return null;
 const moveQuantity=split?payload.moveQuantity:o.quantity;
 let price=payload.newPrice;
 // Small merge magnet only when moving an entire one-contract level.
 // A split from a larger level keeps its precise requested destination.
 // Never auto-choose between equally near levels or snap to the source.
 // Final snapped price is shown in the mandatory review; no send here.
 if(o.quantity===1&&moveQuantity===1&&Number.isFinite(book.nativeTickSize)&&book.nativeTickSize>0){
  const tick=book.nativeTickSize,drop=Math.round(price/tick);
  const nearby=book.orders.filter(x=>x.id!==o.id&&x.meta?.nativeRole===o.meta.nativeRole).map(x=>({price:x.price,distance:Math.abs(Math.round(x.price/tick)-drop)})).filter(x=>x.distance<=2).sort((a,b)=>a.distance-b.distance);
  if(nearby.length&&(nearby.length===1||nearby[0].distance<nearby[1].distance))price=nearby[0].price;
 }
 return {bookKey:o.meta.nativeBookKey,exitKind:o.meta.nativeRole==='TP'?'target':'stop',previousPrice:o.price,price,quantity:o.quantity,moveQuantity};
}
module.exports={aggregateNativeUnitOrders,enableNativeUnitDrag,nativeMoveIntent};
