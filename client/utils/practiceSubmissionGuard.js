// Browser-origin interlock, deliberately global to all Practice accounts.
// No account, order, price, provider credential or token is persisted.
// It is a cooperative same-browser safeguard, not a provider idempotency key.
const KEY='rr:practice-unresolved:v1',LOCK='rr:practice-submission:v1';
const fail=()=>{throw Error('Practice submission interlock unavailable or locked.');};
function createPracticeSubmissionGuard({storage,locks,nonce}){
 let owned=null,inLock=false;
 const available=()=>!!storage&&typeof locks?.request==='function'&&typeof nonce==='function';
 const marker=()=>{if(!available())fail();return storage.getItem(KEY);};
 const blocked=()=>{try{return marker()!==null;}catch{return true;}};
 const owns=()=>{try{return owned!==null&&marker()===owned;}catch{return false;}};
 async function run(mode,task){
  if(!available())fail();
  return locks.request(LOCK,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock||inLock)fail();
   if(mode==='new'?blocked():!owns())fail();
   inLock=true;
   try{return await task();}finally{inLock=false;}
  });
 }
 function mark(){
  if(!inLock||blocked())fail();
  const value=nonce();
  if(typeof value!=='string'||!value||value.length>128)fail();
  storage.setItem(KEY,value);
  if(marker()!==value)fail();
  owned=value;
 }
 function clearVerified(){
  if(!inLock||!owns())fail();
  storage.removeItem(KEY);
  if(marker()!==null)fail();
  owned=null;
 }
 return {blocked,owns,runNew:task=>run('new',task),runOwned:task=>run('owned',task),mark,clearVerified};
}
function browserPracticeGuard(){
 try{return createPracticeSubmissionGuard({storage:window.localStorage,locks:navigator.locks,nonce:()=>window.crypto.randomUUID()});}
 catch{return createPracticeSubmissionGuard({});}
}
module.exports={KEY,createPracticeSubmissionGuard,browserPracticeGuard};
