// Browser-origin interlock, deliberately global to all Practice accounts.
// The v3 recovery ledger contains only scoped command/evidence metadata.
// Multiple entries are permitted only as a validated same-order pending chain.
// No provider credential, token, or full provider payload is persisted.
// It is a cooperative same-browser safeguard, not a provider idempotency key.
const L=require('./practiceAttemptLedger');
const {validPendingChain}=require('./practicePendingChain');
const KEY='rr:practice-unresolved:v1',LOCK='rr:practice-submission:v1';
const fail=()=>{throw Error('Practice submission interlock unavailable or locked.');};
function createPracticeSubmissionGuard({storage,locks,nonce,clock=()=>performance.now(),observeLock=()=>{}}){
 let owned=null,inLock=false;
 const available=()=>!!storage&&typeof locks?.request==='function'&&typeof nonce==='function';
 const marker=()=>{if(!available())fail();return storage.getItem(KEY);};
 const blocked=()=>{try{return marker()!==null;}catch{return true;}};
 const owns=()=>{try{return owned!==null&&marker()===owned;}catch{return false;}};
 async function run(mode,task,expected=null){
  if(!available())fail();
  const requested=clock();
  return locks.request(LOCK,{mode:'exclusive',ifAvailable:true},async lock=>{
   try{observeLock({durationMs:Math.max(0,clock()-requested),status:lock&&!inLock?'ok':'denied',stage:mode==='new'||mode==='next'?'mutation-lock':'verification-lock'});}catch{}
   if(!lock||inLock)fail();
   const continuing=blocked();
   if(mode==='next'?continuing&&!owns():mode==='new'?continuing:mode==='recover'?typeof expected!=='string'||marker()!==expected:!owns())fail();
   if(mode==='recover'){
    // Adopt only an exact valid record or a validated same-order chain.
    const current=recovery();if(!current||current.marker!==expected)fail();
    owned=expected;
   }
   inLock=true;
   try{return await task(continuing);}finally{inLock=false;}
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
   if(ledger.entries.length!==1&&!validPendingChain(ledger.entries))return null;
   return {marker:raw,record:ledger.entries.at(-1).record,...(ledger.entries.length>1?{records:ledger.entries.map(e=>e.record)}:{})};
  }catch{return null;}
 }
 // Read-only inspection; a malformed marker is distinguishable from empty.
 // Invalid chains remain blocked and cannot be adopted.
 function recoveries(){try{return L.decode(marker()).entries;}catch{return null;}}
 function updateRecord(record){
  if(!inLock||!owns())fail();
  const current=recovery();if(!current)fail();
  const ledger=L.decode(current.marker),entry=ledger.entries.at(-1);
  const next=L.update(ledger,entry.nonce,entry.revision,record);
  if(next.entries.length>1&&!validPendingChain(next.entries))fail();
  const value=L.encode(next);
  if(value.length>200000)fail();
  storage.setItem(KEY,value);if(marker()!==value)fail();owned=value;
 }
 function appendPending(record,proof){
  if(!inLock||!owns()||!recovery())fail();
  const ledger=L.decode(marker()),head=ledger.entries.at(-1),unique=nonce();
  const next=L.append(L.update(ledger,head.nonce,head.revision,{...head.record,streamProof:proof}),unique,record);
  if(!validPendingChain(next.entries))fail();
  const value=L.encode(next);storage.setItem(KEY,value);if(marker()!==value)fail();owned=value;
 }
 function clearVerified(chain=false){
  if(!inLock||!owns())fail();
  if(chain?!validPendingChain(L.decode(marker()).entries):!!recovery()?.records)fail();
  storage.removeItem(KEY);
  if(marker()!==null)fail();
  owned=null;
 }
 return {blocked,owns,recovery,recoveries,runNew:task=>run('new',task),runNext:task=>run('next',task),runOwned:task=>run('owned',task),runRecovery:(expected,task)=>run('recover',task,expected),mark,appendPending,updateRecord,clearVerified:()=>clearVerified(false),clearVerifiedChain:()=>clearVerified(true)};
}
function browserPracticeGuard(){
 try{return createPracticeSubmissionGuard({storage:window.localStorage,locks:navigator.locks,nonce:()=>window.crypto.randomUUID(),observeLock:fields=>require('./tradingDiagnostics').record('browser-lock',fields)});}
 catch{return createPracticeSubmissionGuard({});}
}
module.exports={KEY,createPracticeSubmissionGuard,browserPracticeGuard};
