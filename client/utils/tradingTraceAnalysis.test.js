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

test('close price evidence compares only adjacent planned amendments and matching pre-terminal working observations',()=>{
 const rows=[
  {ms:0,event:'action',operation:1,action:'close',quantity:2},
  {ms:100,event:'market',operation:1,action:'close',order:11,source:'bid-ask',bid:101.8,ask:102,limitPrice:103,marketAgeMs:300},
  {ms:101,event:'request-start',operation:1,request:1,route:'Order/modify'},
  {ms:200,event:'order-event',order:99,type:1,size:1,detailPresent:true,statusCode:1,terminal:false,fillVolume:0,side:'Buy',limitPrice:999},
  {ms:210,event:'order-event',order:11,type:1,size:1,detailPresent:true,statusCode:1,terminal:false,fillVolume:0,side:'Buy',limitPrice:101.9},
  {ms:211,event:'request-end',operation:1,request:1,route:'Order/modify',statusCode:200,success:true},
  {ms:5210,event:'order-event',order:11,type:1,size:1,detailPresent:true,statusCode:2,terminal:true,fillVolume:1,side:'Buy',limitPrice:101.9},
  {ms:5600,event:'market',operation:1,action:'close',order:12,source:'bid-ask',bid:102,ask:102.1,limitPrice:103.1,marketAgeMs:90},
  {ms:5600,event:'request-start',operation:1,request:2,route:'Order/modify'},
  {ms:5700,event:'request-end',operation:1,request:2,route:'Order/modify',statusCode:200,success:true},
  {ms:5710,event:'order-event',order:12,type:1,size:1,detailPresent:true,statusCode:2,terminal:true,fillVolume:1,side:'Buy',limitPrice:102},
  {ms:6000,event:'verify-end',operation:1,locked:false,outcome:'native-position-closed',completedSteps:2,totalSteps:2},
 ];
 const s=analyze(fixture(rows)).diagnostics.phases[0].closePriceEvidence;
 assert.deepEqual(s[0],{step:1,preSendMs:101,requestToAckMs:110,priceSource:'bid-ask',marketAgeMs:300,workingObservedMs:109,fillObservedMs:5109,workingToFillObservedMs:5000,requestedMargin:1,reportedMargin:-.1,reportedMinusRequested:-1.1,comparison:'different'});
 assert.equal(s[1].comparison,'missing-or-ambiguous-working');
 assert.equal(s[1].reportedMinusRequested,null);
 assert.equal(s[1].fillObservedMs,null);
 assert.ok(!JSON.stringify(s).includes('101.9'));
 const changed=rows.slice();changed.splice(5,0,{...rows[4],ms:210,limitPrice:102});
 assert.equal(analyze(fixture(changed)).diagnostics.phases[0].closePriceEvidence[0].comparison,'missing-or-ambiguous-working');
 const missing=rows.slice();missing.splice(2,0,{ms:100,event:'controls',available:false});
 assert.equal(analyze(fixture(missing)).diagnostics.phases[0].closePriceEvidence[0].comparison,'missing-price');
 const fallback=rows.slice();fallback[1]={...rows[1],source:'last-price'};
 assert.equal(analyze(fixture(fallback)).diagnostics.phases[0].closePriceEvidence[0].reportedMargin,null);
 const sell=rows.slice();sell[1]={...rows[1],limitPrice:100.8};sell[4]={...rows[4],side:'Sell',limitPrice:101.9};sell[6]={...rows[6],side:'Sell'};
 const long=analyze(fixture(sell)).diagnostics.phases[0].closePriceEvidence[0];
 assert.equal(long.requestedMargin,1);assert.equal(long.reportedMargin,-.1);assert.equal(long.reportedMinusRequested,1.1);
});

test('fixed chart amendment evidence requires the same gesture, target and observed side',()=>{
 const rows=[
  {ms:0,event:'action',operation:1,action:'nativeTargetExit',chartRelease:true,order:11},
  {ms:100,event:'market',operation:1,action:'nativeTargetExit',order:11,source:'bid-ask',bid:102,ask:102.2,limitPrice:101},
  {ms:101,event:'request-start',operation:1,request:1,route:'Order/modify'},
  {ms:201,event:'order-event',order:11,type:1,size:1,detailPresent:true,statusCode:1,terminal:false,fillVolume:0,side:'Sell',limitPrice:102.1},
  {ms:210,event:'request-end',operation:1,request:1,route:'Order/modify',statusCode:200,success:true},
  {ms:5210,event:'order-event',order:11,type:1,size:1,detailPresent:true,statusCode:2,terminal:true,fillVolume:1,side:'Sell'}
 ];
 const evidence=()=>analyze(fixture(rows)).diagnostics.phases[0].dragPriceEvidence[0];
 assert.equal(evidence().requestedMargin,1);assert.equal(evidence().reportedMargin,-.1);
 assert.equal(evidence().workingToFillObservedMs,5009);
 rows[0].order=99;assert.equal(evidence().comparison,'missing-price');
});

test('drag timeline distinguishes failed reads, terminal wake, late verification and subsequent controls',()=>{
 const rows=[
  {ms:10,event:'action',operation:2,action:'nativeTargetExit',chartRelease:true},
  {ms:495,event:'preview-end',operation:2},
  {ms:1014,event:'request-start',operation:2,request:1,route:'Order/modify'},
  {ms:1265,event:'ack',operation:2,acknowledged:true,stateMs:241,authorizationMs:8},
  {ms:1520,event:'verify-failure',operation:2,stage:'order-evidence',route:'Order/v2/query',reason:'invalid-page'},
  {ms:1965,event:'verify-failure',operation:2,stage:'private-token',route:'private-token',reason:'private-token'},
  {ms:7000,event:'receipt-wake',operation:2},
  {ms:7760,event:'late-verify-end',operation:2,locked:false,outcome:'native-target-filled'},
  {ms:7780,event:'controls',available:true}
 ];
 const t=analyze(fixture(rows)).diagnostics.phases[0].timeline;
 assert.deepEqual(t.map(x=>x.ms),[0,485,1004,1255,1510,1955,6990,7750,7770]);
 assert.equal(t[4].route,'Order/v2/query');assert.equal(t[4].reason,'invalid-page');
 assert.equal(t[7].verified,true);assert.equal(t[8].event,'controls-available');
 assert.ok(!JSON.stringify(t).includes('private-token'));
});
