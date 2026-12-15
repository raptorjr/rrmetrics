// Refresh only on an actual foreground transition or persisted page restore.
// Keep rate-limit deadlines and never start a second in-flight provider read.
// Shared observations may restore display, never an independent execution barrier.
function markMirrorStale(session){
 session.fastStale=true;session.displayStale=true;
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
 if(session.managed){session.earliest=now;return now;}
 return Math.max(now,session.earliest||0);
}
function observeLiveResume(doc,win,onResume){
 let hidden=doc.visibilityState==='hidden',last=-Infinity;
 const notify=()=>{const now=Date.now();if(now-last<500)return;last=now;onResume();};
 const visibility=()=>{if(doc.visibilityState==='hidden'){hidden=true;return;}if(hidden){hidden=false;notify();}};
 const pageShow=e=>{if(e.persisted&&doc.visibilityState!=='hidden'){hidden=false;notify();}};
 const online=()=>{if(doc.visibilityState!=='hidden')notify();};
 doc.addEventListener('visibilitychange',visibility);win.addEventListener('pageshow',pageShow);win.addEventListener('online',online);
 return()=>{doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pageshow',pageShow);win.removeEventListener('online',online);};
}
module.exports={resumeMirrorSession,observeLiveResume,markMirrorStale,accountDisplayRecovered};
