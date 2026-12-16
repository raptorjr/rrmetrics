const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifyAcknowledgedInBackground}=require('./practiceQuietVerification');
test('normal verification is quiet and abnormal outcomes are not hidden',async()=>{
 for(const outcome of ['working','modified','cancelled','filled','flat-confirmed','partially-filled-working','protected-reduced']){
  let calls=0;const result=await verifyAcknowledgedInBackground({reconcile:async()=>{calls++;return {outcome,locked:false};},canRetry:()=>true});
  assert.deepEqual(result,{attempts:1,outcome,problem:null});assert.equal(calls,1);
 }
 for(const outcome of ['rejected','expired','partially-filled-terminal']){
  const result=await verifyAcknowledgedInBackground({reconcile:async()=>({outcome,locked:false}),canRetry:()=>true});
  assert.equal(result.attempts,1);assert.ok(result.problem);
 }
});
test('only eligible read-only verification retries once, never after disposal',async()=>{
 let calls=0,delays=0,active=true;
 const reconcile=async()=>{if(++calls===1)return {outcome:null,locked:true};return {outcome:'modified',locked:false};};
 const success=await verifyAcknowledgedInBackground({reconcile,canRetry:()=>true,delay:async ms=>{assert.equal(ms,150);delays++;}});
 assert.deepEqual(success,{attempts:2,outcome:'modified',problem:null});assert.equal(delays,1);
 calls=0;const unsafe=await verifyAcknowledgedInBackground({reconcile,canRetry:()=>false});assert.equal(unsafe.attempts,1);assert.ok(unsafe.problem);
 calls=0;const stopped=await verifyAcknowledgedInBackground({reconcile,canRetry:()=>true,active:()=>active,delay:async()=>{active=false;}});
 assert.deepEqual(stopped,{aborted:true,attempts:1});assert.equal(calls,1);
});
test('read-only network failure is bounded and surfaces unresolved verification',async()=>{
 let calls=0;const result=await verifyAcknowledgedInBackground({reconcile:async()=>{calls++;throw Error('network');},canRetry:()=>true,delay:async()=>{}});
 assert.equal(calls,2);assert.equal(result.attempts,2);assert.match(result.problem,/unavailable/);
});


test('acknowledged native target still working can verify after a delayed fill without a second mutation',async()=>{
 let calls=0,elapsed=0;
 const result=await verifyAcknowledgedInBackground({reconcile:async()=>{calls++;return elapsed>=25000?{outcome:'native-target-filled',locked:false}:{outcome:null,locked:true};},canRetry:()=>true,continuePending:()=>true,delay:async ms=>{elapsed+=ms;}});
 assert.deepEqual(result,{attempts:6,outcome:'native-target-filled',problem:null});assert.equal(calls,6);assert.equal(elapsed,35150);
});
test('extended observation stops on changed protection, read failure, scope disposal, or retry denial',async()=>{
 for(const reason of ['changed','error','disposed','budget']){
  let calls=0,delays=0,alive=true,eligible=true,pending=true;
  const result=await verifyAcknowledgedInBackground({reconcile:async()=>{calls++;if(calls===3&&reason==='error')throw Error('network');return {outcome:null,locked:true};},canRetry:()=>eligible,continuePending:()=>pending,active:()=>alive,delay:async()=>{if(++delays===2){if(reason==='changed')pending=false;if(reason==='disposed')alive=false;if(reason==='budget')eligible=false;}}});
  assert.equal(calls,reason==='error'?3:2);assert.equal(delays,2);
  if(reason==='disposed')assert.equal(result.aborted,true);else assert.ok(result.problem);
 }
});


test('late native target mirror change requests one exact read-only reconciliation trigger',()=>{
 const {nativeTargetMirrorWake}=require('./practiceQuietVerification');
 for(const type of [1,2])for(const count of [1,2]){
  const accountId=7,contractId='CON.F.US.MGC.G27',old={id:77,size:count,type};
  const children=Array.from({length:count},(_,i)=>[{id:i*10+1,type:1,size:1,parentOrderId:i+1,linkedOrderId:i*10+2},{id:i*10+2,type:4,size:1,parentOrderId:i+1}]).flat();
  const record={sentAt:1000,acknowledged:true,orderId:1,command:{route:'Order/modify',nativeTargetExit:true,protectedClose:true,body:{orderId:1}},context:{accountId,contractId,positions:[old],orders:children}};
  const position=count===1?null:{providerId:77,marketKey:contractId,quantity:count-1,direction:type===1?'long':'short'};
  const orders=children.slice(2).map(o=>({providerId:o.id,marketKey:contractId}));
  const a={record,accountId,contractId,position,orders,fresh:true};
  const key=nativeTargetMirrorWake(a);assert.ok(key);assert.equal(nativeTargetMirrorWake(a),key);
  assert.notEqual(nativeTargetMirrorWake({...a,record:{...record,sentAt:1001}}),key);
  for(const patch of [{fresh:false},{accountId:8},{record:{...record,acknowledged:false}},{position:{providerId:77,marketKey:contractId,quantity:count,direction:type===1?'long':'short'}},{orders:[...orders,{providerId:1,marketKey:contractId}]},{orders:[...orders,{providerId:99,marketKey:contractId}]}])assert.equal(nativeTargetMirrorWake({...a,...patch}),null);
 }
});

test('mirror update interrupts waiting and queues one additional exact read, without concurrent work',async()=>{
 const {createVerificationWake}=require('./practiceQuietVerification');
 let callbacks=[],reads=0;const wake=createVerificationWake({setTimer:fn=>{callbacks.push(fn);return fn;},clearTimer:fn=>{callbacks=callbacks.filter(x=>x!==fn);}});
 const run=verifyAcknowledgedInBackground({reconcile:async()=>++reads===3?{outcome:'native-target-filled',locked:false}:{outcome:null,locked:true},canRetry:()=>true,continuePending:()=>true,wake});
 // Let the initial read settle and advance the 150ms retry.
 for(let i=0;i<5;i++)await Promise.resolve();assert.equal(callbacks.length,1);callbacks[0]();
 for(let i=0;i<5;i++)await Promise.resolve();assert.equal(reads,2);assert.equal(callbacks.length,1);
 assert.equal(wake.notify(),true);assert.equal(wake.notify(),false);
 assert.deepEqual(await run,{attempts:3,outcome:'native-target-filled',problem:null});assert.equal(callbacks.length,0);wake.dispose();
});
test('queued matching mirror update after two read failures gets one bounded authoritative check and redacted failure reasons',async()=>{
 const {createVerificationWake}=require('./practiceQuietVerification');
 let reads=0;const wake=createVerificationWake({setTimer:fn=>{queueMicrotask(fn);return 1;},clearTimer:()=>{}});
 const result=await verifyAcknowledgedInBackground({reconcile:async()=>{
  reads++;if(reads===2)wake.notify();if(reads<=2)throw Object.assign(Error(reads===1?'HTTP 503':'secret-token-example'),{providerReadRoute:'Order/v2/query',verificationStage:'order-evidence'});
  return {outcome:'native-target-filled',locked:false};
 },canRetry:()=>true,continuePending:()=>false,wake});
 assert.equal(result.outcome,'native-target-filled');assert.equal(reads,3);assert.deepEqual(result.failures,[{attempt:1,stage:'order-evidence',reason:'http',route:'Order/v2/query',httpStatus:503},{attempt:2,stage:'order-evidence',reason:'unknown',route:'Order/v2/query'}]);
 assert.ok(!JSON.stringify(result).includes('secret-token-example'));wake.dispose();
});

test('terminal TP and sibling receipts wake only an acknowledged scoped read even with an incomplete stale mirror',()=>{
 const {nativeTargetReceiptWake}=require('./practiceQuietVerification');
 const accountId=7,contractId='CON.F.US.MGC.G27',sentAt=100000,now=103000;
 const tp={id:12,type:1,side:0,size:1,parentOrderId:10,linkedOrderId:11};
 const sl={id:11,type:4,side:0,size:1,parentOrderId:10,linkedOrderId:null};
 const record={sentAt,acknowledged:true,orderId:12,command:{route:'Order/modify',nativeTargetExit:true,protectedClose:true,body:{orderId:12}},context:{accountId,contractId,positions:[{id:1,size:1,type:2}],orders:[tp,sl]}};
 const receipt=(old,status,fill)=>({id:old.id,accountId,contractId,status,updatedAt:sentAt+200,receivedAt:sentAt+2700,details:{...old,side:'Buy',fillVolume:fill}});
 const rows=[receipt(tp,2,1),receipt(sl,3,0)],view={mode:'websocket',userStream:'User WebSocket connected',stale:true,unsafe:true,baselineReady:false,getOrderReceipt:(_,id)=>rows.find(x=>x.id===id)};
 const args={record,accountId,contractId,view,now};assert.ok(nativeTargetReceiptWake(args));
 for(const patch of [{accountId:8},{now:sentAt-1},{now:sentAt+60001},{record:{...record,acknowledged:false}},{view:{...view,userStream:'disconnected'}},{view:{...view,getOrderReceipt:(_,id)=>id===12?rows[0]:null}}])assert.equal(nativeTargetReceiptWake({...args,...patch}),null);
 for(const edit of [{status:1},{receivedAt:sentAt-1},{contractId:'OTHER'},{details:{...rows[1].details,fillVolume:1}},{details:{...rows[1].details,parentOrderId:20}}]){
  assert.equal(nativeTargetReceiptWake({...args,view:{...view,getOrderReceipt:(_,id)=>id===12?rows[0]:{...rows[1],...edit}}}),null);
 }
});

test('failed validation identifies the read route without revealing account or provider text',()=>{
 const {verificationFailure}=require('./practiceQuietVerification');
 for(const [message,route,reason] of [['Native order query invalid.','Order/v2/query','invalid-page'],['Native order query scope invalid.','Order/v2/query','scope-or-duplicate'],['Practice position state unavailable.','Position/searchOpen','invalid-position']]){
  const error=Object.assign(Error(message),{verificationStage:'order-evidence',providerReadRoute:'private'});
  assert.deepEqual(verificationFailure(error,2),{attempt:2,stage:'order-evidence',route,reason});
 }
});
