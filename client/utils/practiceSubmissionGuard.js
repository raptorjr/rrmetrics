// Browser-origin interlock, deliberately global to all Practice accounts.
// The v3 recovery ledger contains only scoped command/evidence metadata.
// Current callers still allow one unresolved action; never treat a multi-entry
// ledger as recoverable through the legacy single-attempt UI.
// No provider credential, token, or full provider payload is persisted.
// It is a cooperative same-browser safeguard, not a provider idempotency key.
const L=require('./practiceAttemptLedger');
const KEY='rr:practice-unresolved:v1',LOCK='rr:practice-submission:v1';
const fail=()=>{throw Error('Practice submission interlock unavailable or locked.');};
function createPracticeSubmissionGuard({storage,locks,nonce}){
 let owned=null,inLock=false;
 const available=()=>!!storage&&typeof locks?.request==='function'&&typeof nonce==='function';
 const marker=()=>{if(!available())fail();return storage.getItem(KEY);};
 const blocked=()=>{try{return marker()!==null;}catch{return true;}};
 const owns=()=>{try{return owned!==null&&marker()===owned;}catch{return false;}};
 async function run(mode,task,expected=null){
  if(!available())fail();
  return locks.request(LOCK,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock||inLock)fail();
   if(mode==='new'?blocked():mode==='recover'?typeof expected!=='string'||marker()!==expected:!owns())fail();
   if(mode==='recover'){
    // Recovery remains single-record and cannot adopt an opaque, corrupted,
    // or multi-entry ledger. A future multi-entry owner needs exact IDs.
    const current=recovery();if(!current||current.marker!==expected)fail();
    owned=expected;
   }
   inLock=true;
   try{return await task();}finally{inLock=false;}
  });
 }
 function mark(record=null){
  if(!inLock||blocked())fail();
  const unique=nonce();
  if(typeof unique!=='string'||!unique||unique.length>128)fail();
  const value=record===null?unique:L.encode(L.append(L.decode(null),unique,record));
  if(value.length>200000)fail();
  storage.setItem(KEY,value);
  if(marker()!==value)fail();
  owned=value;
 }
 function recovery(){
  try{
   const raw=marker();if(raw===null)return null;
   const ledger=L.decode(raw);
   if(ledger.entries.length!==1)return null;
   return {marker:raw,record:ledger.entries[0].record};
  }catch{return null;}
 }
 // Read-only inspection; a malformed marker is distinguishable from empty.
 // The existing single-attempt recovery API deliberately cannot adopt a
 // multi-attempt ledger until the dependency/reconciliation flow is ready.
 function recoveries(){try{return L.decode(marker()).entries;}catch{return null;}}
 function updateRecord(record){
  if(!inLock||!owns())fail();
  const current=recovery();if(!current)fail();
  const ledger=L.decode(current.marker),entry=ledger.entries[0];
  const value=L.encode(L.update(ledger,entry.nonce,entry.revision,record));
  if(value.length>200000)fail();
  storage.setItem(KEY,value);if(marker()!==value)fail();owned=value;
 }
 function clearVerified(){
  if(!inLock||!owns())fail();
  storage.removeItem(KEY);
  if(marker()!==null)fail();
  owned=null;
 }
 return {blocked,owns,recovery,recoveries,runNew:task=>run('new',task),runOwned:task=>run('owned',task),runRecovery:(expected,task)=>run('recover',task,expected),mark,updateRecord,clearVerified};
}
function browserPracticeGuard(){
 try{return createPracticeSubmissionGuard({storage:window.localStorage,locks:navigator.locks,nonce:()=>window.crypto.randomUUID()});}
 catch{return createPracticeSubmissionGuard({});}
}
module.exports={KEY,createPracticeSubmissionGuard,browserPracticeGuard};
