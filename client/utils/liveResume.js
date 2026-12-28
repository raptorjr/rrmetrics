// Refresh only on an actual foreground transition or persisted page restore.
// Keep rate-limit deadlines and never start a second in-flight provider read.
// Shared observations may restore display, never an independent execution barrier.
function markMirrorStale(session){
 session.fastStale=true;session.displayStale=true;session.managedCurrent=false;
 session.staleAccountAt=session.snapshot?.accountReceivedAt??null;
}
function accountDisplayRecovered(data,staleAccountAt,now){
 if(!Number.isFinite(data?.accountReceivedAt))return false;
 if(data.sharedSnapshot!==true)return true;
 const age=now-data.accountReceivedAt;
 return age>=-2000&&age<=120000&&(staleAccountAt==null||data.accountReceivedAt>staleAccountAt);
}
function resumeMirrorSession(session,now){
 markMirrorStale(session);
 if(session.fast)session.fast.baselineReady=false;
 session.dirty=true;
 session.resumeGeneration=(session.resumeGeneration||0)+1;
 session.stream?.abort();session.stream=null;session.streamKey=null;
 session.fast=null;
 session.mirrorRead?.abort();
 session.orderProjection.reset();session.positionProjection.reset();
 // A managed request is only a local cache read. The server owns provider
 // cooldowns; never make a returning browser wait for the old client timer.
 if(session.managed){session.earliest=Math.max(now,session.limitedUntil||0);return session.earliest;}
 return Math.max(now,session.earliest||0);
}
// The account stream is connected, sound and verified, so its book is current.
// Anything else is rebuilt after a wake as before.
function liveAccountCurrent(session){
 const h=session?.fast;
 return session?.mode==='websocket'&&!!h&&session.stream?.signal?.aborted===false&&h.connected===true&&h.unsafe===false&&h.baselineReady===true&&session.fastStale===false&&session.displayStale===false;
}
const {observeLiveResume}=require('./recovery');
module.exports={resumeMirrorSession,observeLiveResume,markMirrorStale,accountDisplayRecovered,liveAccountCurrent};
