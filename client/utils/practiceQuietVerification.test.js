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
