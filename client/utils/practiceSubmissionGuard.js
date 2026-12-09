// Browser-origin interlock, deliberately global to all Practice accounts.
// The v2 recovery marker contains only scoped command/evidence metadata.
// No provider credential, token, or full provider payload is persisted.
// It is a cooperative same-browser safeguard, not a provider idempotency key.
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
   if(mode==='recover')owned=expected;
   inLock=true;
   try{return await task();}finally{inLock=false;}
  });
 }
 function mark(record=null){
  if(!inLock||blocked())fail();
  const unique=nonce();
  if(typeof unique!=='string'||!unique||unique.length>128)fail();
  const value=record===null?unique:JSON.stringify({version:2,nonce:unique,record});
  if(value.length>200000)fail();
  storage.setItem(KEY,value);
  if(marker()!==value)fail();
  owned=value;
 }
 function recovery(){
  try{
   const raw=marker();if(typeof raw!=='string'||raw.length>200000)return null;
   const parsed=JSON.parse(raw);
   if(parsed?.version!==2||typeof parsed.nonce!=='string'||!parsed.record)return null;
   return {marker:raw,record:parsed.record};
  }catch{return null;}
 }
 function updateRecord(record){
  if(!inLock||!owns())fail();
  const current=recovery();if(!current)fail();
  const value=JSON.stringify({...JSON.parse(current.marker),record});
  if(value.length>200000)fail();
  storage.setItem(KEY,value);if(marker()!==value)fail();owned=value;
 }
 function clearVerified(){
  if(!inLock||!owns())fail();
  storage.removeItem(KEY);
  if(marker()!==null)fail();
  owned=null;
 }
 return {blocked,owns,recovery,runNew:task=>run('new',task),runOwned:task=>run('owned',task),runRecovery:(expected,task)=>run('recover',task,expected),mark,updateRecord,clearVerified};
}
function browserPracticeGuard(){
 try{return createPracticeSubmissionGuard({storage:window.localStorage,locks:navigator.locks,nonce:()=>window.crypto.randomUUID()});}
 catch{return createPracticeSubmissionGuard({});}
}
module.exports={KEY,createPracticeSubmissionGuard,browserPracticeGuard};
