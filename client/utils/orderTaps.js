// Buy and Sell taps while RR still handles the order before them (owner,
// 2026-12-30). RR works on one order at a time; a tap waits its turn instead
// of being lost. It goes out only soon after the tap, and never after a
// problem with the order before it: a Sell meant to close a Buy that was
// refused would otherwise open a short.
const SAME_TAP_MS=500,TAP_EXPIRE_MS=3000,MAX_WAITING=5;
function createOrderTaps({now=Date.now}={}){
 let waiting=[],last=null;
 return {
  // false: part of the same tap (an accidental double tap on one button).
  accept(direction){
   const at=now();
   if(last&&last.direction===direction&&at>=last.at&&at-last.at<SAME_TAP_MS)return false;
   last={direction,at};return true;
  },
  add(tap){if(waiting.length>=MAX_WAITING)return false;waiting.push({...tap,at:now()});return true;},
  get size(){return waiting.length;},
  clear(){waiting=[];},
  // ready: the next one can start. failed: the order before it had a problem.
  step({ready,failed}){
   if(!waiting.length)return null;
   if(failed){const dropped=waiting;waiting=[];return {dropped,reason:'failed'};}
   const at=now(),old=waiting.filter(t=>at-t.at>TAP_EXPIRE_MS||at<t.at);
   if(old.length){waiting=waiting.filter(t=>!old.includes(t));return {dropped:old,reason:'late'};}
   return ready?{send:waiting.shift()}:null;
  }
 };
}
const tapName=t=>(t.draft.direction==='long'?'Buy ':'Sell ')+t.draft.quantity;
function droppedTapText({dropped,reason}){
 const names=dropped.map(tapName).join(' and ');
 return reason==='late'?names+(dropped.length>1?' were':' was')+' not sent: RR was still busy with the order before.':names+(dropped.length>1?' were':' was')+' not sent because of this.';
}
module.exports={createOrderTaps,droppedTapText,SAME_TAP_MS,TAP_EXPIRE_MS,MAX_WAITING};
