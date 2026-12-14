// TradeCanvas processes native mouseup/touchend, not pointerup. A
// pointerup capture listener (or a microtask from it) can run before the
// drawing manager commits the drag. Keep remote replacement suspended
// through the native end event and until the next task.
function guardDrawingGesture(target,active,onSettled){
 let timer=null,disposed=false;
 const begin=()=>{clearTimeout(timer);active.current=true;};
 const end=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(disposed)return;active.current=false;onSettled();},80);};
 const starts=['pointerdown','mousedown','touchstart'],ends=['pointerup','pointercancel','mouseup','touchend','touchcancel','blur'];
 for(const event of starts)target.addEventListener(event,begin,true);
 for(const event of ends)target.addEventListener(event,end,true);
 return()=>{disposed=true;clearTimeout(timer);for(const event of starts)target.removeEventListener(event,begin,true);for(const event of ends)target.removeEventListener(event,end,true);active.current=false;};
}
module.exports={guardDrawingGesture};
