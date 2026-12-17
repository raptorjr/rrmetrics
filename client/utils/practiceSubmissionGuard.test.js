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

test('durable records use v3 revisions and recover from a v2 marker without loss',async()=>{
 const f=fixture(),a=f.guard(),b=f.guard();
 const old={version:2,nonce:'old',record:{scope:'fixture',ack:false}};
 f.data.set(KEY,JSON.stringify(old));
 assert.deepEqual(a.recovery().record,old.record);
 await a.runRecovery(a.recovery().marker,()=>a.updateRecord({...old.record,ack:true}));
 const parsed=JSON.parse(f.data.get(KEY));assert.equal(parsed.version,3);
 assert.deepEqual(parsed.entries,[{nonce:'old',revision:1,record:{scope:'fixture',ack:true}}]);
 await b.runRecovery(b.recovery().marker,()=>b.clearVerified());
 assert.equal(a.blocked(),false);
 await a.runNew(()=>a.mark({scope:'fresh'}));
 assert.equal(JSON.parse(f.data.get(KEY)).entries[0].revision,0);
});
test('a multi-attempt or malformed ledger blocks old single-record recovery instead of clearing unrelated attempts',async()=>{
 const f=fixture(),a=f.guard(),L=require('./practiceAttemptLedger');
 const multi=L.encode(L.append(L.append(L.decode(null),'first',{ack:true}),'second',{ack:false}));
 f.data.set(KEY,multi);
 assert.equal(a.blocked(),true);assert.equal(a.recovery(),null);assert.equal(a.recoveries().length,2);
 await assert.rejects(a.runNew(()=>assert.fail('sent')));
 await assert.rejects(a.runRecovery(multi,()=>assert.fail('adopted')));
 assert.equal(f.data.get(KEY),multi);
 f.data.set(KEY,'{"version":3,"entries":[]}');assert.equal(a.recoveries(),null);
 await assert.rejects(a.runRecovery(f.data.get(KEY),()=>assert.fail('adopted')));
});

test('same-order chain appends predecessor receipt and new attempt atomically, keeps both on crash and requires explicit chain release',async()=>{
 const f=fixture(),a=f.guard(),b=f.guard(),{expectedPending}=require('./practicePendingChain');
 const context={accountId:7,contractId:'CON.F.US.MNQ.H27',tickSize:.25,orders:[],positions:[]};
 const first={context,command:{route:'Order/place',body:{accountId:7,contractId:context.contractId,type:1,side:0,size:1,limitPrice:99}},orderId:42,sentAt:1000,acknowledged:true};
 const proof={facts:expectedPending(first).facts,status:1,sequence:2,watermark:1,receivedAt:1200,updatedAt:1200};
 const next={context:{...context,orders:[{...proof.facts,limitPrice:99,status:1,fillVolume:0,parentOrderId:null,linkedOrderId:null,updateTimestamp:new Date(1200).toISOString()}]},command:{route:'Order/modify',body:{accountId:7,orderId:42,limitPrice:98}},orderId:42,sentAt:1300,acknowledged:false};
 await a.runNew(()=>a.mark(first));const old=a.recovery().marker;
 await assert.rejects(b.runNext(()=>assert.fail('another tab sent')));
 await a.runNext(continuing=>{assert.equal(continuing,true);a.appendPending(next,proof);});
 assert.equal(a.recoveries().length,2);assert.notEqual(a.recovery().marker,old);
 assert.equal(b.recovery().record.acknowledged,false);
 await assert.rejects(a.runOwned(()=>a.clearVerified()));
 await assert.rejects(b.runRecovery(old,()=>assert.fail('old revision')));
 await b.runRecovery(b.recovery().marker,()=>{b.updateRecord({...next,acknowledged:true});b.clearVerifiedChain();});
 assert.equal(a.blocked(),false);
});

test('browser lock diagnostic measures callback admission, reports denial, and observer failure cannot affect interlock',async()=>{
 const f=fixture(),reports=[];let t=0;
 const locks={request:async(name,options,fn)=>{t+=83;return f.locks.request(name,options,fn);}};
 const a=createPracticeSubmissionGuard({storage:f.storage,locks,nonce:()=> 'one',clock:()=>t,observeLock:r=>{reports.push(r);throw Error('diagnostic-only');}});
 const b=createPracticeSubmissionGuard({storage:f.storage,locks,nonce:()=> 'two',clock:()=>t,observeLock:r=>reports.push(r)});
 await a.runNew(async()=>{await assert.rejects(b.runNew(()=>assert.fail('competing send')));a.mark();});
 await a.runOwned(()=>a.clearVerified());
 assert.deepEqual(reports,[{durationMs:83,status:'ok',stage:'mutation-lock'},{durationMs:83,status:'denied',stage:'mutation-lock'},{durationMs:83,status:'ok',stage:'verification-lock'}]);
 assert.equal(a.blocked(),false);
});
