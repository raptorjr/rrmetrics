// Each observed completion invalidates the journal snapshot, irrespective of
// the last attempt's newly-created count. Multiple attempts can happen while a
// browser tab is suspended and a zero-import attempt may supersede an import.
function nextReloadRevision(previous){return previous+1;}
function syncRefreshState(previous,connections){
 const next=new Map();
 let refresh=previous===null;
 const notifications=[];
 for(const c of connections){
  const key=c.connectionId;
  const stamp={attempt:c.autoSyncLastAttemptAt??null,synced:c.lastSyncTime??null};
  next.set(key,stamp);
  const old=previous?.get(key);
  if(!old||old.attempt!==stamp.attempt||old.synced!==stamp.synced)refresh=true;
  if(old&&stamp.attempt&&old.attempt!==stamp.attempt){
   notifications.push(c.autoSyncLastResult??{});
  }
 }
 if(previous&&previous.size!==next.size)refresh=true;
 return {next,refresh,notifications};
}
module.exports={nextReloadRevision,syncRefreshState};
