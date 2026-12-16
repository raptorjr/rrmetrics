const test=require('node:test'),assert=require('node:assert/strict');
const {parseScenario,evaluateScenario,SAMPLE}=require('./practiceScenario');
const scenario=parseScenario(SAMPLE);
function report(rows){return {schema:'rr-trading-trace-v1',dropped:0,events:[{seq:1,event:'recording-start',ms:1},...rows.map((r,i)=>({seq:i+2,ms:10*(i+2),...r}))]};}
function step(i){const s=scenario.steps[i],operation=i+1,route=i===0?'Order/place':'Order/cancel';return [{event:'action',operation,action:s.action},{event:'request-start',operation,request:operation,route},{event:'request-end',operation,request:operation,route,statusCode:200,success:true,durationMs:10},{event:'ack',operation,acknowledged:true},{event:'verify-end',operation,outcome:s.outcome,previousQuantity:s.before,currentQuantity:s.after,acknowledged:true,verificationMs:20},{event:'controls',available:true,blocked:false}];}
test('scenario JSON is a bounded data format, not commands or code',()=>{
 assert.equal(scenario.steps.length,2);
 for(const x of [{...scenario,extra:'x'},{...scenario,steps:[{...scenario.steps[0],action:'constructor'}]},{...scenario,steps:[{...scenario.steps[0],before:1}]},{...scenario,steps:[{...scenario.steps[0],route:'private'}]}])assert.throws(()=>parseScenario(JSON.stringify(x)));
 assert.throws(()=>parseScenario('alert(1)'));assert.throws(()=>parseScenario(' '.repeat(16001)));
});
test('guided scenario matches exact single-mutation acknowledged outcomes, quantities and controls',()=>{
 const one=evaluateScenario(scenario,report(step(0)),0);assert.equal(one.status,'pending');assert.equal(one.next,1);
 const all=evaluateScenario(scenario,report([...step(0),...step(1)]),0);assert.equal(all.status,'matched');assert.equal(all.results.length,2);assert.equal(all.results[0].providerMs,10);
});
test('missing evidence is pending; next step too early, extra mutations and uncertainty stop',()=>{
 assert.equal(evaluateScenario(scenario,report(step(0).slice(0,4)),0).status,'pending');
 assert.equal(evaluateScenario(scenario,report([...step(0).slice(0,4),...step(1)]),0).status,'stopped');
 assert.equal(evaluateScenario(scenario,report([...step(0),{event:'request-start',operation:1,route:'Order/place'}]),0).status,'stopped');
 assert.equal(evaluateScenario(scenario,report([...step(0),{event:'verify-failure'}]),0).status,'stopped');
 assert.equal(evaluateScenario(scenario,{...report(step(0)),dropped:1},0).status,'stopped');
 assert.equal(evaluateScenario(scenario,report(step(0)),1).status,'stopped');
});
