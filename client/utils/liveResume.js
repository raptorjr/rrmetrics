// Refresh only on an actual foreground transition or persisted page restore.
// Keep rate-limit deadlines and never start a second in-flight provider read.
function resumeMirrorSession(session,now){
 session.fastStale=true;
 if(session.fast)session.fast.baselineReady=false;
 session.dirty=true;
 session.resumeGeneration=(session.resumeGeneration||0)+1;
 session.stream?.abort();session.stream=null;session.streamKey=null;
 session.fast=null;
 session.mirrorRead?.abort();
 session.orderProjection.reset();session.positionProjection.reset();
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
module.exports={resumeMirrorSession,observeLiveResume};
