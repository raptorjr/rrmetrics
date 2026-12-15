const {test}=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../../scripts/analyze-trading-trace.cjs');
const fixture=rows=>({schema:'rr-trading-trace-v1',startedAt:100000,endedAt:120000,dropped:0,events:rows.map((r,i)=>({seq:i+1,...r}))});
test('trace summary separates provider acknowledgment, verification and readiness without copying sensitive fields',()=>{
 const report=fixture([
  {ms:0,event:'action',operation:1,action:'nativeUnitEntry',quantity:1,marketPrice:3726.5,accountId:998877},
  {ms:1,event:'request-start',operation:1,route:'Order/place'},
  {ms:1027,event:'ack',operation:1,acknowledged:true},
  {ms:1799,event:'verify-end',operation:1,locked:false,outcome:'native-unit-filled'},
  {ms:1800,event:'controls',available:true},
  {ms:1801,event:'user-batch',rejectedOrders:0,rejectedPositions:0,rejectedTrades:0,unrecognizedCount:0,unsafe:false},
  {ms:2000,event:'action',operation:2,action:'close',quantity:2},
  {ms:2001,event:'request-start',operation:2,route:'Order/modify'},
  {ms:4474,event:'verify-end',operation:2,locked:true,completedSteps:0,totalSteps:2},
  {ms:9900,event:'late-verify-end',operation:2,locked:false,outcome:'native-target-filled'},
  {ms:9901,event:'controls',available:true},
 ]);
 const s=analyze(report);assert.equal(s.provider.mutations,2);assert.deepEqual(s.operations[0],{number:1,action:'nativeUnitEntry',quantity:1,acknowledgmentMs:1027,verifiedMs:1799,availableMs:1800,postVerificationMs:1,writes:1,reads:0,outcome:'native-unit-filled',unresolved:false,closeIncomplete:false,lateVerification:false,completedSteps:null,totalSteps:null});
 assert.equal(s.operations[1].acknowledgmentMs,null);assert.equal(s.operations[1].verifiedMs,7900);assert.equal(s.operations[1].lateVerification,true);assert.equal(s.operations[1].outcome,'native-target-filled');assert.equal(s.operations[1].closeIncomplete,true);assert.equal(s.stream.rejectedTrades,0);
 assert.ok(!JSON.stringify(s).includes('998877'));assert.ok(!JSON.stringify(s).includes('3726.5'));
});
test('trace summary never borrows availability from a later operation and preserves unknown legacy fields',()=>{
 const s=analyze(fixture([{ms:1,event:'action',operation:1,action:'private-token'},{ms:2,event:'verify-end',operation:1,locked:false,outcome:'filled'},{ms:3,event:'action',operation:2,action:'close'},{ms:4,event:'request-end',statusCode:429,success:false},{ms:5,event:'controls',available:true}]));
 assert.equal(s.operations[0].availableMs,null);assert.equal(s.operations[0].action,'unknown');assert.equal(s.operations[1].unresolved,true);assert.equal(s.stream.rejectedTrades,null);assert.equal(s.provider.rateLimited,1);assert.equal(s.provider.failed,1);
 assert.throws(()=>analyze(fixture([{ms:2,event:'controls'},{ms:1,event:'controls'}])),/chronology/);
 assert.throws(()=>analyze(fixture([{ms:1,event:'action',operation:1},{ms:2,event:'action',operation:1}])),/Duplicate/);
 assert.throws(()=>analyze({schema:'other',events:[]}),/Unsupported/);
});
