const test=require('node:test'),assert=require('node:assert/strict');
const {parseAutomatedSuite,parsePracticeTest,createAutomatedSuite,SUITE_SAMPLE,SUITE_RESULT_SCHEMA}=require('./practiceAutomatedSuite');
const {SAMPLE}=require('./practiceAutomatedScenario');
const scenario=(name,steps=[{op:'marketEntry',side:'buy'},{op:'marketClose'}])=>({schema:'rr-practice-automated-v1',name,steps});
const suite=(scenarios,over={})=>JSON.stringify({schema:'rr-practice-suite-v1',name:'Batch',scenarios,...over});
const fill=name=>scenario(name,[{op:'bracketFillEntry',side:'buy',stopTicks:200,targetTicks:300}]);
const nativeEntry=name=>scenario(name,[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeExit'}]);

test('suite holds 2–6 distinct valid scenarios of one mode, a discovery scenario only last',()=>{
 const s=parseAutomatedSuite(SUITE_SAMPLE);assert.equal(s.scenarios.length,2);assert.equal(s.native,false);
 assert.equal(parseAutomatedSuite(suite([nativeEntry('a'),fill('b')])).native,true);
 for(const bad of [
  suite([scenario('a')]),suite(Array.from({length:7},(_,i)=>scenario('s'+i))),
  suite([scenario('a'),scenario('a')]),suite([scenario('a'),fill('b')]),suite([fill('a'),nativeEntry('b')]),
  suite([scenario('a'),scenario('b',[{op:'marketEntry',side:'buy'}])]),suite([scenario('a'),'text']),
  suite([scenario('a'),scenario('b')],{extra:1}),suite([scenario('a'),scenario('b')],{schema:'rr-practice-suite-v2'}),
  suite([scenario('a'),scenario('b')],{name:''}),'x'.repeat(24001),'{'
 ])assert.throws(()=>parseAutomatedSuite(bad));
 assert.throws(()=>parseAutomatedSuite(suite([scenario('a'),scenario('b',[{op:'limitEntry',side:'buy',offsetTicks:10},{op:'limitCancel'}])])),/Scenario 2: /);
});
test('panel entry point recognises a suite or a single scenario',()=>{
 assert.equal(parsePracticeTest(SAMPLE).kind,'scenario');
 const t=parsePracticeTest(SUITE_SAMPLE);assert.equal(t.kind,'suite');assert.equal(t.native,false);
 assert.throws(()=>parsePracticeTest(suite([scenario('a')])));
});
function stubRuns(statuses){
 const created=[],stops=[];
 const createRun=(source,i)=>{const plan=JSON.parse(source);created.push(plan.name);return {run:async()=>({schema:'rr-practice-automated-result-v1',name:plan.name,status:statuses[i],message:statuses[i],steps:plan.steps.map((s,k)=>({step:k+1,operation:s.op,status:statuses[i]==='passed'||k<plan.steps.length-1?'passed':'stopped'})),durationMs:5}),stop:()=>stops.push(i)};};
 return {createRun,created,stops};
}
test('runs scenarios in order and stops at the first that does not pass, never running the rest',async()=>{
 const scenarios=[scenario('a'),scenario('b'),scenario('c')];
 const ok=stubRuns(['passed','passed','passed']),progress=[];
 const r=await createAutomatedSuite({suite:parseAutomatedSuite(suite(scenarios)),createRun:ok.createRun,onProgress:v=>progress.push(v.status),clock:()=>0}).run();
 assert.equal(r.schema,SUITE_RESULT_SCHEMA);assert.equal(r.status,'passed');assert.deepEqual(ok.created,['a','b','c']);assert.equal(r.scenarios.length,3);
 assert.deepEqual(progress,['running','running','running','passed']);
 const bad=stubRuns(['passed','stopped','passed']);
 const s=await createAutomatedSuite({suite:parseAutomatedSuite(suite(scenarios)),createRun:bad.createRun,clock:()=>0}).run();
 assert.equal(s.status,'stopped');assert.deepEqual(bad.created,['a','b']);assert.equal(s.scenarios.length,2);assert.match(s.message,/Scenario 2 of 3 stopped/);
 assert.ok(s.message.length<=300);
});
test('a runner that cannot be created stops the suite; owner stop halts before the next scenario',async()=>{
 const thrown=await createAutomatedSuite({suite:parseAutomatedSuite(SUITE_SAMPLE),createRun:()=>{throw Error('Scenario mode mismatch.');},clock:()=>0}).run();
 assert.equal(thrown.status,'stopped');assert.equal(thrown.scenarios.length,0);assert.ok(!thrown.message.includes('mismatch'));
 let suiteRun;const created=[];
 suiteRun=createAutomatedSuite({suite:parseAutomatedSuite(SUITE_SAMPLE),clock:()=>0,createRun:(source)=>{created.push(source);return {run:async()=>{suiteRun.stop();return {schema:'rr-practice-automated-result-v1',name:JSON.parse(source).name,status:'passed',message:'ok',steps:[],durationMs:1};},stop:()=>{}};}});
 const r=await suiteRun.run();assert.equal(r.status,'stopped');assert.equal(created.length,1);assert.match(r.message,/Stopped by owner before scenario 2/);
 await assert.rejects(suiteRun.run(),/only start once/);
});
test('a passing suite ending with a discovery scenario tells the owner to close it',async()=>{
 const stub=stubRuns(['passed','passed']);
 const r=await createAutomatedSuite({suite:parseAutomatedSuite(suite([nativeEntry('a'),fill('b')])),createRun:stub.createRun,clock:()=>0}).run();
 assert.equal(r.status,'passed');assert.match(r.message,/close them in TopstepX/);
});
