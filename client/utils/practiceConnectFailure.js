// Plain reason for a failed Practice trading connection. The raw message
// is kept short; tokens and credentials never appear in these errors.
function connectFailureReason(error){
 const message=typeof error?.message==='string'?error.message:'';
 const state=error?.accountState;
 if(state){
  if(state.found===false)return 'TopstepX did not return this account as active.';
  if(!state.canTrade)return 'TopstepX says this account cannot trade right now.';
  if(!state.simulated)return 'This is not a Practice account.';
  if(!state.visible)return 'TopstepX reports this account as hidden.';
 }
 if(error?.name==='AbortError'||/abort|cancel/i.test(message))return 'The unlock was cancelled.';
 if(message==='Provider authentication unavailable.')return 'TopstepX sign-in failed.';
 if(message==='Practice execution not ready.')return 'Account data was not ready.';
 const text=message.trim().slice(0,140);
 return text||'Unknown reason.';
}
module.exports={connectFailureReason};
