const {test}=require('node:test'),assert=require('node:assert/strict');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
const {createCoordinatedPracticeGuard,KEY}=require('./coordinatedPracticeGuard');
function fixture(){
 let reservation=null,serial=0,failRelease=false,failReserve=false;const calls=[];
 const scope={connectionId:'one',accountId:1,contractId:'A'};
 const request=async(action,r)=>{
  calls.push(action);
  if(action==='status')return {ok:true,busy:!!reservation,owned:reservation===r.nonce};
  if(action==='reserve'){
   if(reservation&&reservation!==r.nonce)return {ok:false,busy:true,owned:false};
   reservation=r.nonce;if(failReserve){failReserve=false;throw Error('lost acknowledgement');}
   return {ok:true,busy:true,owned:true};
  }
  if(failRelease)throw Error('offline');
  if(reservation&&reservation!==r.nonce)return {ok:false,busy:true,owned:false};
  reservation=null;return {ok:true,busy:false,owned:false};
 };
 function device(s=scope){
  const values=new Map();let held=false;
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const locks={request:async(_key,_opts,fn)=>{if(held)return fn(null);held=true;try{return await fn({});}finally{held=false;}}};
  const open=()=>createCoordinatedPracticeGuard({local:createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++serial)}),storage,scope:s,request,nonce:()=>String(++serial)});
  return {open,values};
 }
 return {device,scope,calls,failRelease:v=>failRelease=v,loseReserve:()=>failReserve=true};
}
test('independent browsers share one reservation; verified phone operation hands off automatically',async()=>{
 const f=fixture(),phone=f.device().open(),desktop=f.device().open();
 await phone.runNew(async()=>{
  phone.mark({fixture:1});
  await assert.rejects(desktop.runNew(()=>assert.fail('competing provider send')));
 });
 assert.equal((await desktop.status()).busy,true);
 await assert.rejects(desktop.runNew(()=>assert.fail('unresolved send')));
 await phone.runOwned(()=>phone.clearVerified());
 await desktop.runNew(()=>{desktop.mark({fixture:2});desktop.clearVerified();});
 assert.equal((await phone.status()).busy,false);
});
test('reload retains reservation and local recovery; lost response is not replayed',async()=>{
 const f=fixture(),device=f.device(),phone=device.open(),desktop=f.device().open();
 await assert.rejects(phone.runNew(()=>{phone.mark({fixture:1});throw Error('network');}));
 const reload=device.open();
 await assert.rejects(desktop.runNew(()=>assert.fail('unresolved')));
 await reload.runRecovery(reload.recovery().marker,()=>reload.clearVerified());
 await desktop.runNew(()=>{});
 f.loseReserve();
 await assert.rejects(phone.runNew(()=>assert.fail('no grant')));
 assert.ok(device.values.has(KEY));
 await assert.rejects(desktop.runNew(()=>assert.fail('lost grant still reserved')));
 await reload.retryRelease();
 await desktop.runNew(()=>{});
});
test('release failure keeps nonce and peer locked; retry is serialized and never clears pending order',async()=>{
 const f=fixture(),d=f.device(),phone=d.open(),desktop=f.device().open();
 f.failRelease(true);await phone.runNew(()=>{});assert.ok(d.values.has(KEY));
 await assert.rejects(desktop.runNew(()=>assert.fail('not released')));
 f.failRelease(false);await phone.retryRelease();
 await phone.runNew(()=>phone.mark({fixture:1}));
 await assert.rejects(phone.retryRelease());
 await phone.runOwned(()=>phone.clearVerified());
 await desktop.runNew(()=>{});
});


test('normal read-only verification reuses the exact acknowledged grant without a second reserve',async()=>{
 const f=fixture(),d=f.device(),phone=d.open(),desktop=f.device().open();
 await phone.runNew(()=>phone.mark({fixture:1}));
 assert.deepEqual(f.calls,['reserve']);
 await phone.runVerification(async()=>{await assert.rejects(desktop.runNew(()=>assert.fail('peer entered')));phone.clearVerified();});
 assert.deepEqual(f.calls,['reserve','reserve','release']); // competing reserve rejected
 assert.equal(d.values.has(KEY),false);await desktop.runNew(()=>{});
 assert.deepEqual(f.calls.slice(-2),['reserve','release']);
});
test('a mutation continuation and recovered verification retain explicit reservation',async()=>{
 const f=fixture(),d=f.device(),phone=d.open();
 await phone.runNew(()=>phone.mark({fixture:1}));
 await phone.runNext(()=>{}); // may send: always reserve
 assert.deepEqual(f.calls,['reserve','reserve']);
 const reload=d.open();
 await reload.runRecovery(reload.recovery().marker,()=>{});
 assert.deepEqual(f.calls,['reserve','reserve','reserve']);
 await reload.runVerification(()=>reload.clearVerified());
 assert.deepEqual(f.calls,['reserve','reserve','reserve','release']);
});
test('unknown reservation or release never supplies a reusable grant',async()=>{
 const f=fixture(),d=f.device(),phone=d.open();
 f.loseReserve();await assert.rejects(phone.runNew(()=>assert.fail('no grant')));
 await phone.runNew(()=>phone.mark({fixture:1})); // explicit reacquisition
 f.failRelease(true);await phone.runVerification(()=>phone.clearVerified());
 assert.ok(d.values.has(KEY));assert.deepEqual(f.calls,['reserve','reserve','release']);
 f.failRelease(false);await phone.runNew(()=>phone.mark({fixture:2}));
 await phone.runVerification(()=>phone.clearVerified());assert.deepEqual(f.calls.slice(-2),['reserve','release']);
});

// A slow phone line: the server decides at `answer`, the page hears at `arrive`.
function slowStatus(){
 let lock=null,serial=0,offline=false;const calls=[],values=new Map(),waiting=[];let held=false;
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const locks={request:async(_k,_o,fn)=>{if(held)return fn(null);held=true;try{return await fn({});}finally{held=false;}}};
 const scope={connectionId:'one',accountId:1,contractId:'A'};
 const request=async(action,r)=>{
  calls.push(action);
  if(action==='status')return new Promise(resolve=>waiting.push(()=>resolve({ok:true,busy:!!lock,owned:!!lock&&lock===r.nonce})));
  if(offline&&action==='release')throw Error('offline');
  if(lock&&lock!==r.nonce)return {ok:false,busy:true,owned:false};
  lock=action==='reserve'?r.nonce:null;return {ok:true,busy:!!lock,owned:!!lock};
 };
 const open=()=>createCoordinatedPracticeGuard({local:createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++serial)}),storage,scope,request,nonce:()=>String(++serial)});
 return {open,calls,answer:()=>{for(const f of waiting.splice(0))f();},setLock:v=>{lock=v;},lock:()=>lock,offline:v=>{offline=v;},values};
}
const turn=()=>new Promise(r=>setImmediate(r));
test('a status answer that crosses our own order is never read as another device or a leftover',async()=>{
 const f=slowStatus(),phone=f.open();
 // Asked before the order, answered during it.
 const early=phone.status();let finish;const order=phone.runNew(()=>new Promise(r=>finish=r));await turn();
 f.answer();const a=await early;assert.deepEqual([a.owned,a.canRetryRelease],[true,false]);
 // Asked and answered during it.
 const during=phone.status();f.answer();const b=await during;assert.deepEqual([b.owned,b.canRetryRelease],[true,false]);
 // Asked during it, answered while held, heard after the release.
 const late=phone.status();f.answer();finish();await order;const c=await late;assert.equal(c.canRetryRelease,false);
 const idle=phone.status();f.answer();assert.deepEqual([(await idle).busy],[false]);
});
test('a real order on another device is still reported',async()=>{
 const f=slowStatus(),phone=f.open();f.setLock('desktop');
 const s=phone.status();f.answer();const r=await s;assert.deepEqual([r.busy,r.owned],[true,false]);
});
test('a leftover reservation of our own is finished without asking; only a lasting failure remains visible',async()=>{
 const f=slowStatus(),phone=f.open();
 f.offline(true);await phone.runNew(()=>{});assert.ok(f.values.has(KEY));
 const failed=phone.checkStatus();f.answer();assert.equal((await failed).canRetryRelease,true);
 f.offline(false);const ok=phone.checkStatus();f.answer();while(f.calls.at(-1)!=='status'||f.lock())await turn();await turn();f.answer();
 const r=await ok;assert.deepEqual([r.busy,r.canRetryRelease],[false,false]);assert.equal(f.values.has(KEY),false);
 // An unresolved order is never released this way.
 await phone.runNew(()=>phone.mark({fixture:1}));const n=f.calls.length;
 const held=phone.checkStatus();f.answer();assert.equal((await held).canRetryRelease,false);assert.deepEqual(f.calls.slice(n),['status']);assert.ok(f.lock());
});
test('a new order waits for the leftover release instead of being refused',async()=>{
 const f=slowStatus(),phone=f.open();
 f.offline(true);await phone.runNew(()=>{});f.offline(false);
 const release=phone.retryRelease();let ran=false;await phone.runNew(()=>{ran=true;});await release;
 assert.equal(ran,true);assert.equal(f.lock(),null);
});
