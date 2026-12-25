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
  const stamp={attempt:c.autoSyncLastAttemptAt??null,started:c.autoSyncStartedAt??null,synced:c.lastSyncTime??null,stream:c.streamJournalRevision??0};
  next.set(key,stamp);
  const old=previous?.get(key);
  if(!old||old.attempt!==stamp.attempt||old.started!==stamp.started||old.synced!==stamp.synced||old.stream!==stamp.stream)refresh=true;
  // The attempt timestamp is written before the REST job starts. Do not
  // announce the preceding result, or miss completion on a fast local poll.
  if(old&&stamp.attempt&&!stamp.started&&(old.attempt!==stamp.attempt||old.started)){
   notifications.push(c.autoSyncLastResult??{});
  }
 }
 if(previous&&previous.size!==next.size)refresh=true;
 return {next,refresh,notifications};
}
// Separate manual and automatic notices: a background poll must not hide an
// in-flight manual request or allow a duplicate manual submission.
function automaticImportNotice(result){
 if(result?.error)return createSyncNotice('TopstepX automatic sync failed: '+result.error,{error:true,duration:6000});
 if(result?.partial||result?.openPositionMismatch)return createSyncNotice('TopstepX reconciliation needs attention. Check provider settings.',{error:true,duration:6000});
 return null;
}
function createSyncNotice(message,{busy=false,error=false,duration=4000}={}){
 return {message,busy,error,duration};
}
function selectSyncNotice(automatic,manual){
 return manual?.busy?manual:automatic?.busy?automatic:manual??automatic;
}
module.exports={nextReloadRevision,syncRefreshState,createSyncNotice,selectSyncNotice,automaticImportNotice};
