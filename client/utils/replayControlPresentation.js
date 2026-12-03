// Temporary execution locks are authoritative, but do not represent a new
// risk restriction or unavailable market. Keep presentation independent of
// the lock during routine playback and explicit navigation.
function replayControlPresentation({loaded,chartReady,conflict,busy,navigating,playing}){
 const transient=playing||busy&&navigating;
 const ready=!!loaded&&chartReady&&!conflict&&(!busy||navigating);
 return {ready,marketReady:fresh=>ready&&(transient||fresh),transient};
}
module.exports={replayControlPresentation};
