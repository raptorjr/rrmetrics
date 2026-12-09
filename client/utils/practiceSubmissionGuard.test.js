const {test}=require('node:test');
const assert=require('node:assert/strict');
const {KEY,createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
function fixture(){
 const data=new Map();let locked=false,n=0;
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_name,_options,fn)=>{if(locked)return fn(null);locked=true;try{return await fn({name:'fixture'});}finally{locked=false;}}};
 const guard=()=>createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++n)});
 return {data,storage,locks,guard};
}
test('unresolved marker blocks other tabs and recreated sessions; only original owner can release after verified result',async()=>{
 const f=fixture(),first=f.guard(),other=f.guard();
 assert.equal(first.blocked(),false);
 await first.runNew(async()=>{first.mark();assert.equal(other.blocked(),true);await assert.rejects(other.runNew(async()=>assert.fail('sent')));});
 assert.equal(f.data.size,1);assert.equal(f.guard().blocked(),true);
 await assert.rejects(other.runOwned(()=>assert.fail('cleared')));
 await assert.rejects(first.runNew(()=>assert.fail('resent')));
 await first.runOwned(()=>first.clearVerified());
 assert.equal(other.blocked(),false);assert.equal(f.data.size,0);
});
test('exclusive lock prevents competing preflight sends; storage failures fail closed',async()=>{
 const f=fixture(),a=f.guard(),b=f.guard();
 await a.runNew(async()=>{await assert.rejects(b.runNew(()=>assert.fail('competing send')));});
 assert.equal(a.blocked(),false);
 const broken=createPracticeSubmissionGuard({storage:{getItem:()=>null,setItem(){throw Error('quota');}},locks:f.locks,nonce:()=> 'x'});
 await assert.rejects(broken.runNew(()=>broken.mark()));
 const unsupported=createPracticeSubmissionGuard({});
 assert.equal(unsupported.blocked(),true);await assert.rejects(unsupported.runNew(()=>assert.fail('sent')));
});
test('marker stays after thrown or interrupted submission; no automatic retry or unlock',async()=>{
 const f=fixture(),a=f.guard();
 await assert.rejects(a.runNew(()=>{a.mark();throw Error('network');}));
 assert.ok(f.data.has(KEY));assert.equal(f.guard().blocked(),true);
});

test('recovery record survives new guard, cannot be adopted while another tab sends or on changed evidence',async()=>{
 const f=fixture(),a=f.guard(),b=f.guard();
 await a.runNew(async()=>{
  a.mark({scope:'fixture'});const r=b.recovery();assert.deepEqual(r.record,{scope:'fixture'});
  await assert.rejects(b.runRecovery(r.marker,()=>assert.fail('interleaved')));
  a.updateRecord({scope:'fixture',ack:true});
  assert.notEqual(b.recovery().marker,r.marker);
  assert.deepEqual(b.recovery().record,{scope:'fixture',ack:true});
 });
 await b.runRecovery(b.recovery().marker,()=>{assert.equal(b.owns(),true);b.clearVerified();});
 assert.equal(a.blocked(),false);
});
