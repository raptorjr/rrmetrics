// Temporary execution locks are authoritative, but do not represent a new
// risk restriction or unavailable market. Keep presentation independent of
// the lock during routine playback and explicit navigation.
function replayControlPresentation({loaded,chartReady,conflict,busy,navigating,playing}){
 const transient=playing||busy&&navigating;
 const ready=!!loaded&&chartReady&&!conflict&&(!busy||navigating);
 return {ready,marketReady:fresh=>ready&&(transient||fresh),transient};
}
// The last completed price remains the mark, but an ordinary short gap
// during playback or bounded navigation is not a persistent warning.
// Keep the warning for longer gaps and paused stale marks. Never use this
// presentation decision for execution eligibility or P/L calculations.
const {hasCurrentActionMark,hasShortActionGap}=require('./replayActionAlignment');
function showStalePositionMark(state,book,{playing=false,navigating=false}={}){
 return !hasCurrentActionMark(state,book)&&!((playing||navigating)&&hasShortActionGap(state,book));
}
module.exports={replayControlPresentation,showStalePositionMark};
