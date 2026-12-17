const {test}=require('node:test');
const assert=require('node:assert/strict');
const {manualTradingPhases}=require('./manualTradingPhases');
test('manual phase timing includes preparation and review only in action totals',()=>{
 assert.deepEqual(manualTradingPhases({actionStarted:100,submitStarted:220,at:520,phase:'ack'}),{submitToAckMs:300,actionToAckMs:420});
 assert.deepEqual(manualTradingPhases({actionStarted:100,submitStarted:220,at:780,phase:'verification'}),{submitToVerificationMs:560,actionToVerificationMs:680});
 assert.deepEqual(manualTradingPhases({actionStarted:100,submitStarted:100,at:100,phase:'ack'}),{submitToAckMs:0,actionToAckMs:0});
});
test('missing or inconsistent action timings do not fabricate a gesture duration',()=>{
 for(const actionStarted of [null,undefined,NaN,300])assert.deepEqual(manualTradingPhases({actionStarted,submitStarted:220,at:520,phase:'ack'}),{submitToAckMs:300});
 assert.deepEqual(manualTradingPhases({actionStarted:100,submitStarted:220,at:200,phase:'ack'}),{});
 assert.deepEqual(manualTradingPhases({actionStarted:100,submitStarted:220,at:520,phase:'invalid'}),{});
});
