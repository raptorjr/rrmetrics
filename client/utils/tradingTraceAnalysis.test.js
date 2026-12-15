const {test}=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../../scripts/analyze-trading-trace.cjs');
const fixture=rows=>({schema:'rr-trading-trace-v1',startedAt:100000,endedAt:120000,recording:false,dropped:0,events:rows.map((r,i)=>({seq:i+1,...r}))});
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

test('trace diagnosis separates observed phases and correlated request time; never treats overlapping request time as wall time',()=>{
 const s=analyze(fixture([
  {ms:0,event:'action',operation:1,action:'nativeUnitEntry',marketAgeMs:90},
  {ms:10,event:'preview-start',operation:1},
  {ms:20,event:'request-start',operation:1,request:1,route:'Account/search'},
  {ms:30,event:'request-start',operation:1,request:2,route:'Order/searchOpen'},
  {ms:70,event:'request-end',operation:1,request:1,route:'Account/search'},
  {ms:100,event:'request-end',operation:1,request:2,route:'Order/searchOpen'},
  {ms:110,event:'preview-end',operation:1},
  {ms:130,event:'submit-start',operation:1},
  {ms:140,event:'request-start',operation:1,request:3,route:'Order/place'},
  {ms:220,event:'request-end',operation:1,request:3,route:'Order/place'},
  {ms:230,event:'ack',operation:1,acknowledged:true},
  {ms:240,event:'verify-failure',operation:1},
  {ms:260,event:'receipt-wake',operation:1},
  {ms:330,event:'verify-end',operation:1,locked:false,outcome:'native-unit-filled'},
  {ms:400,event:'controls',available:true},
 ]));
 assert.deepEqual(s.diagnostics.phases[0],{number:1,previewMs:100,previewToSubmitMs:20,submitToAckMs:100,ackToVerifiedMs:100,verifiedToAvailableMs:70,requests:{reads:{matched:2,totalMs:120,maxMs:70},writes:{matched:1,totalMs:80,maxMs:80}},verificationReadFailures:1,receiptWakes:1,mirrorWakes:0,marketAgeAtActionMs:90});
 assert.deepEqual(s.diagnostics.requestPairs,{matched:3,totalMs:200,maxMs:80,unmatchedStarts:0,unmatchedEnds:0,unidentifiedStarts:0,unidentifiedEnds:0});
 assert.equal(s.diagnostics.captureComplete,true);
 assert.equal(s.stream.rejectedOrders,null);
});
test('trace diagnosis preserves incomplete requests, ambiguous IDs and subsequent unresolved verification',()=>{
 const report=fixture([
  {ms:0,event:'action',operation:1,action:'close',quantity:2},
  {ms:1,event:'request-start',operation:1,request:1,route:'Order/modify'},
  {ms:2,event:'request-start',operation:1,request:1,route:'Order/modify'},
  {ms:3,event:'request-end',operation:1,request:1,route:'Order/modify'},
  {ms:4,event:'request-end',operation:1,request:2,route:'Order/modify'},
  {ms:5,event:'verify-end',operation:1,locked:false,outcome:'native-target-filled'},
  {ms:6,event:'verify-end',operation:1,locked:true},
  {ms:7,event:'controls',available:true}
 ]);
 report.dropped=4;
 const s=analyze(report);
 assert.equal(s.operations[0].verifiedMs,null);assert.equal(s.operations[0].unresolved,true);assert.equal(s.operations[0].closeIncomplete,true);
 assert.equal(s.diagnostics.captureComplete,false);
 assert.deepEqual(s.diagnostics.requestPairs,{matched:0,totalMs:null,maxMs:null,unmatchedStarts:1,unmatchedEnds:2,unidentifiedStarts:0,unidentifiedEnds:0});
 assert.equal(s.diagnostics.phases[0].verifiedToAvailableMs,null);
 assert.equal(s.diagnostics.phases[0].requests.writes.totalMs,null);
});

test('legacy request events without identifiers and missing stream safety observations remain unknown',()=>{
 const s=analyze(fixture([
  {ms:1,event:'request-start',route:'Order/place'},
  {ms:2,event:'request-end',route:'Order/place'},
  {ms:3,event:'request-start',request:1},
  {ms:4,event:'request-end',request:1}
 ]));
 assert.deepEqual(s.diagnostics.requestPairs,{matched:0,totalMs:null,maxMs:null,unmatchedStarts:1,unmatchedEnds:1,unidentifiedStarts:1,unidentifiedEnds:1});
 assert.equal(s.stream.unsafeObserved,null);
 const missing=fixture([]);delete missing.recording;
 assert.equal(analyze(missing).diagnostics.captureComplete,false);
});

test('authoritative entry verification survives its adjacent same-time metrics-only summary',()=>{
 const s=analyze(fixture([
  {ms:0,event:'action',operation:1,action:'nativeUnitEntry',quantity:1},
  {ms:120,event:'verify-end',operation:1,attempt:1,locked:false,outcome:'native-unit-filled'},
  {ms:120,event:'verify-end',operation:1,verificationMs:100,outcome:'native-unit-filled'},
  {ms:123,event:'controls',available:true}
 ]));
 assert.equal(s.operations[0].verifiedMs,120);
 assert.equal(s.operations[0].availableMs,123);
 assert.equal(s.operations[0].unresolved,false);
 const unknown=analyze(fixture([
  {ms:0,event:'action',operation:1,action:'nativeUnitEntry'},
  {ms:120,event:'verify-end',operation:1,locked:false,outcome:'native-unit-filled'},
  {ms:121,event:'verify-end',operation:1,outcome:'native-unit-filled'}
 ]));
 assert.equal(unknown.operations[0].unresolved,true);
});
test('late exact final-pair recovery proves flat without rewriting timed-out batch progress',()=>{
 const rows=[
  {ms:0,event:'action',operation:1,action:'close',quantity:2},
  {ms:100,event:'request-start',operation:1,route:'Order/modify',request:1},
  {ms:200,event:'request-end',operation:1,route:'Order/modify',request:1},
  {ms:4000,event:'request-start',operation:1,route:'Order/modify',request:2},
  {ms:4100,event:'request-end',operation:1,route:'Order/modify',request:2},
  {ms:17000,event:'verify-end',operation:1,locked:true,completedSteps:1,totalSteps:2,reason:'unverified-step'},
  {ms:140000,event:'late-verify-end',operation:1,locked:false,outcome:'native-target-filled',currentQuantity:0,verifiedGroups:0,singlePairExitObserved:true},
  {ms:140003,event:'controls',available:true}
 ];
 const s=analyze(fixture(rows));
 assert.equal(s.operations[0].closeIncomplete,true);
 assert.equal(s.operations[0].completedSteps,1);
 assert.equal(s.operations[0].totalSteps,2);
 assert.equal(s.operations[0].unresolved,false);
 assert.equal(s.operations[0].writes,2);
 assert.equal(s.diagnostics.phases[0].closeFlatVerified,true);
 assert.equal(s.diagnostics.phases[0].closeBatchIncomplete,true);
 rows[6]={...rows[6],currentQuantity:1,verifiedGroups:1};
 assert.equal(analyze(fixture(rows)).diagnostics.phases[0].closeFlatVerified,false);
});
