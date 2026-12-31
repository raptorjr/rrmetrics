// Shared working-order rules for net-position replay books. An order's
// original intent and position binding never change after submission.
const {applyReplayFill}=require('./backtestingReplay');
const {exitsAtFill}=require('./replayOrderExits');
const MAX_WORKING_ORDERS=100;
const orderIntent=(position,direction)=>position&&position.direction!==direction?'reduce':'entry';
const workingOrders=book=>Array.isArray(book?.pendingOrders)?book.pendingOrders:book?.pendingOrder?[book.pendingOrder]:[];
// Preserve submission order. Reserve quantities independently for each
// flat entry side, or for additions and reductions of an open position.
// Never silently resize an order: cancel the whole incompatible order.
// opposite: an entry placed while flat may keep waiting against a position,
// as in Live; when it fills it closes contracts and opens the rest.
function reconcileWorkingOrders(position,orders,{opposite=false}={}){
 const kept=[],cancelled=[];
 let long=0,short=0,add=position?.quantity??0,reduce=0;
 for(const order of orders){
  let valid=false;
  if(order.intent==='entry'){
   if(!position&&order.positionId==null){
    const used=order.direction==='long'?long:short;
    valid=used+order.quantity<=100;
    if(valid){if(order.direction==='long')long+=order.quantity;else short+=order.quantity;}
   }else if(position&&order.direction===position.direction&&(order.positionId==null||order.positionId===position.id)){
    valid=add+order.quantity<=100;
    if(valid)add+=order.quantity;
   }else if(opposite&&position&&order.positionId==null){
    const used=order.direction==='long'?long:short;
    valid=used+order.quantity<=100;
    if(valid){if(order.direction==='long')long+=order.quantity;else short+=order.quantity;}
   }
  }else if(order.intent==='reduce'&&position&&order.positionId===position.id&&order.direction!==position.direction){
   valid=reduce+order.quantity<=position.quantity;
   if(valid)reduce+=order.quantity;
  }
  (valid?kept:cancelled).push(order);
 }
 return {kept,cancelled};
}
// Shared by the ticket, chart menu and authoritative submission engine.
// Immediate market adjustments are allowed to invalidate reservations;
// reconciliation after the fill then cancels any incompatible orders.
function validateQueuedOrderCapacity(book,direction,type,quantity){
 if(!Array.isArray(book?.pendingOrders)||type==='market')return '';
 if(book.pendingOrders.length>=MAX_WORKING_ORDERS)return 'Maximum working orders reached.';
 const candidate={direction,quantity,intent:orderIntent(book.position,direction),positionId:book.position?.id??null};
 return reconcileWorkingOrders(book.position,[...book.pendingOrders,candidate],{opposite:true}).cancelled.length?'Working order quantities exceed available position capacity.':'';
}
// Preserve exact order identity even for unassessed entries and reductions.
// Legacy V1/V2 fills remain unchanged until the new checkpoint is enabled.
function applyQueuedFill(position,order,price,time,spec,reason){
 // SL and TP belong to the fill that opens the position; adding to one never
 // moves its lines.
 const {intent,exits,...plain}=order;
 const fillOrder=exits&&!position?{...plain,...exitsAtFill(order,price,spec)}:plain;
 const result=applyReplayFill(position,fillOrder,price,time,spec,reason);
 if(result.error)return result;
 if(!order.id)return result;
 const annotate=execution=>({...execution,fills:execution.fills.map((f,i)=>i===execution.fills.length-1?{...f,orderId:order.id}:f)});
 return {...result,position:result.position?annotate(result.position):null,...(result.trade?{trade:annotate(result.trade)}:{})};
}
// What is left waiting after a position closed: orders that were to add to it
// go with it; entries in the other direction stay and can open a trade
// (owner decision 2026-12-25, as in Live).
function ordersAfterClose(closedDirection,orders){
 const kept=orders.filter(o=>o.intent==='entry'&&o.direction!==closedDirection&&o.positionId==null);
 return {kept,cancelled:orders.filter(o=>!kept.includes(o))};
}
module.exports={ordersAfterClose,MAX_WORKING_ORDERS,orderIntent,workingOrders,reconcileWorkingOrders,validateQueuedOrderCapacity,applyQueuedFill};
