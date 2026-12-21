const test=require('node:test'),assert=require('node:assert/strict');
const {parseAutomatedSuite,parsePracticeTest,createAutomatedSuite,SUITE_SAMPLE,SUITE_RESULT_SCHEMA}=require('./practiceAutomatedSuite');
const {SAMPLE}=require('./practiceAutomatedScenario');
const rec=()=>require('./tradingDiagnostics').createTradingRecorder({wall:()=>0,mono:()=>0});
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
 const r=await createAutomatedSuite({suite:parseAutomatedSuite(suite(scenarios)),createRun:ok.createRun,onProgress:v=>progress.push(v.status),clock:()=>0,trace:rec()}).run();
 assert.equal(r.schema,SUITE_RESULT_SCHEMA);assert.equal(r.status,'passed');assert.deepEqual(ok.created,['a','b','c']);assert.equal(r.scenarios.length,3);
 assert.deepEqual(progress,['running','running','passed']);
 const bad=stubRuns(['passed','stopped','passed']);
 const s=await createAutomatedSuite({suite:parseAutomatedSuite(suite(scenarios)),createRun:bad.createRun,clock:()=>0,trace:rec()}).run();
 assert.equal(s.status,'stopped');assert.deepEqual(bad.created,['a','b']);assert.equal(s.scenarios.length,2);assert.match(s.message,/Scenario 2 of 3 stopped/);
 assert.ok(s.message.length<=300);
});
test('a runner that cannot be created stops the suite; owner stop halts before the next scenario',async()=>{
 const thrown=await createAutomatedSuite({suite:parseAutomatedSuite(SUITE_SAMPLE),createRun:()=>{throw Error('Scenario mode mismatch.');},clock:()=>0,trace:rec()}).run();
 assert.equal(thrown.status,'stopped');assert.equal(thrown.scenarios.length,0);assert.ok(!thrown.message.includes('mismatch'));
 let suiteRun;const created=[];
 suiteRun=createAutomatedSuite({suite:parseAutomatedSuite(SUITE_SAMPLE),clock:()=>0,trace:rec(),createRun:(source)=>{created.push(source);return {run:async()=>{suiteRun.stop();return {schema:'rr-practice-automated-result-v1',name:JSON.parse(source).name,status:'passed',message:'ok',steps:[],durationMs:1};},stop:()=>{}};}});
 const r=await suiteRun.run();assert.equal(r.status,'stopped');assert.equal(created.length,1);assert.match(r.message,/Stopped by owner before scenario 2/);
 await assert.rejects(suiteRun.run(),/only start once/);
});
test('a passing suite ending with a discovery scenario tells the owner to close it',async()=>{
 const stub=stubRuns(['passed','passed']);
 const r=await createAutomatedSuite({suite:parseAutomatedSuite(suite([nativeEntry('a'),fill('b')])),createRun:stub.createRun,clock:()=>0,trace:rec()}).run();
 assert.equal(r.status,'passed');assert.match(r.message,/close them in TopstepX/);
});

// Learning mode (owner decision 2026-12-18): pause after a stopped scenario, the
// owner closes everything in TopstepX, RR verifies flat read-only and continues.
const {createTradingRecorder}=require('./tradingDiagnostics');
function learningHarness(statuses,{flat=()=>true,scenarios}={}){
 let at=0,timers=[],suiteRun;const created=[],progress=[],recoveries=[];
 const trace=createTradingRecorder({wall:()=>at,mono:()=>at});
 const list=scenarios??statuses.map((_,i)=>scenario('s'+i));
 const createRun=(source,i,runTrace)=>{const plan=JSON.parse(source);created.push(plan.name);return {run:async()=>{
  assert.equal(runTrace.isRecording(),false);runTrace.start();assert.equal(runTrace.isRecording(),true);runTrace.record('action',{operation:runTrace.nextOperation()});runTrace.stop();
  return {schema:'rr-practice-automated-result-v1',name:plan.name,status:statuses[i],message:statuses[i],steps:[{step:1,operation:plan.steps[0].op,status:statuses[i]}],durationMs:1};},stop:()=>{}};};
 suiteRun=createAutomatedSuite({suite:parseAutomatedSuite(suite(list,{learning:true})),createRun,trace,clock:()=>at,
  recoverFlat:async()=>{recoveries.push(created.length);return flat();},
  onProgress:v=>progress.push(v),setTimer:(fn,ms)=>{const t={fn,ms};timers.push(t);return t;},clearTimer:t=>{timers=timers.filter(x=>x!==t);}});
 const untilPaused=async()=>{for(let k=0;k<50&&!suiteRun.paused();k++)await new Promise(r=>setImmediate(r));assert.equal(suiteRun.paused(),true);};
 return {suiteRun,created,progress,recoveries,trace,untilPaused,timers:()=>timers};
}
test('learning suite pauses after a stopped scenario, continues only after a verified flat account, and finishes with findings',async()=>{
 const h=learningHarness(['passed','stopped','stopped','passed']);
 const done=h.suiteRun.run();
 await h.untilPaused();assert.deepEqual(h.created,['s0','s1']);assert.equal(h.progress.at(-1).status,'paused');assert.match(h.progress.at(-1).message,/Close every position and cancel every order in TopstepX/);
 assert.equal(h.trace.isRecording(),true,'one recording spans the whole suite');
 h.suiteRun.resume();await h.untilPaused();assert.deepEqual(h.created,['s0','s1','s2']);
 h.suiteRun.resume();
 const r=await done;
 assert.equal(r.status,'finished');assert.deepEqual(r.learning,{pauses:2,findings:2});assert.deepEqual(h.created,['s0','s1','s2','s3']);
 assert.deepEqual(h.recoveries,[2,3]);assert.deepEqual(r.scenarios.map(x=>x.status),['passed','stopped','stopped','passed']);
 assert.equal(h.trace.isRecording(),false);
 const events=h.trace.report().events;assert.equal(events.filter(e=>e.event==='action').length,4,'every scenario stays in the one trace');
 assert.equal(events.filter(e=>e.reason==='learning-pause').length,2);assert.equal(events.filter(e=>e.reason==='learning-flat-verified').length,2);
});
test('learning suite stops for good when the account is not verified flat, on owner stop, on timeout and after three pauses',async()=>{
 const notFlat=learningHarness(['stopped','passed'],{flat:()=>false});let run=notFlat.suiteRun.run();
 await notFlat.untilPaused();notFlat.suiteRun.resume();let r=await run;
 assert.equal(r.status,'stopped');assert.match(r.message,/not verified flat/);assert.deepEqual(notFlat.created,['s0']);
 const throws=learningHarness(['stopped','passed'],{flat:()=>{throw Error('Flat recovery unavailable.');}});run=throws.suiteRun.run();
 await throws.untilPaused();throws.suiteRun.resume();r=await run;assert.equal(r.status,'stopped');assert.deepEqual(throws.created,['s0']);
 const owner=learningHarness(['stopped','passed']);run=owner.suiteRun.run();
 await owner.untilPaused();owner.suiteRun.stop();r=await run;assert.equal(r.status,'stopped');assert.match(r.message,/Stopped by owner after scenario 1/);assert.deepEqual(owner.recoveries,[]);
 const late=learningHarness(['stopped','passed']);run=late.suiteRun.run();
 await late.untilPaused();const t=late.timers()[0];assert.equal(t.ms,600000);t.fn();r=await run;assert.match(r.message,/Pause expired/);assert.deepEqual(late.recoveries,[]);
 const many=learningHarness(['stopped','stopped','stopped','stopped','passed']);run=many.suiteRun.run();
 for(let k=0;k<3;k++){await many.untilPaused();many.suiteRun.resume();}
 r=await run;assert.equal(r.status,'stopped');assert.match(r.message,/limit of 3 pauses/);assert.deepEqual(many.created,['s0','s1','s2','s3']);assert.deepEqual(r.learning,{pauses:3,findings:4});
});
test('a stopped last scenario ends a learning suite without a pause; an ordinary suite never pauses',async()=>{
 const h=learningHarness(['passed','stopped']);const r=await h.suiteRun.run();
 assert.equal(r.status,'finished');assert.deepEqual(h.recoveries,[]);assert.deepEqual(r.learning,{pauses:0,findings:1});
 assert.equal(parseAutomatedSuite(suite([scenario('a'),scenario('b')])).learning,false);
 for(const learning of [false,'yes',1])assert.throws(()=>parseAutomatedSuite(suite([scenario('a'),scenario('b')],{learning})));
 // Learning mode accepts an open-book discovery scenario anywhere: RR pauses for the owner to close it.
 assert.equal(parseAutomatedSuite(suite([fill('buy'),fill('sell')],{learning:true})).learning,true);
 assert.throws(()=>parseAutomatedSuite(suite([fill('buy'),fill('sell')])));
});
test('learning suite pauses after a passed discovery scenario that left its book open, without counting a finding',async()=>{
 const h=learningHarness(['passed','passed'],{scenarios:[fill('buy'),fill('sell')]});
 const done=h.suiteRun.run();await h.untilPaused();assert.match(h.progress.at(-1).message,/passed and left its position and protective orders open/);
 h.suiteRun.resume();const r=await done;
 assert.equal(r.status,'passed');assert.deepEqual(r.learning,{pauses:1,findings:0});assert.match(r.message,/close them in TopstepX/);assert.deepEqual(h.recoveries,[1]);
});

test('a stop that did not trigger is named in the pause message',async()=>{
 const trace=require('./tradingDiagnostics').createTradingRecorder({wall:()=>0,mono:()=>0});
 const one=n=>({schema:'rr-practice-automated-v1',name:n,steps:[{op:'bracketStopTrigger',side:'buy',offsetTicks:3,stopKind:'fixed',stopTicks:200,targetTicks:300,waitSeconds:40}]});
 const progress=[];let suiteRun;
 suiteRun=createAutomatedSuite({suite:parseAutomatedSuite(JSON.stringify({schema:'rr-practice-suite-v1',name:'T',learning:true,scenarios:[one('a'),one('b')]})),trace,clock:()=>0,recoverFlat:async()=>true,onProgress:v=>progress.push(v),
  createRun:(source,i,t)=>({run:async()=>{t.start();t.stop();return {schema:'rr-practice-automated-result-v1',name:JSON.parse(source).name,status:'stopped',message:'m',steps:[{step:1,operation:'bracketStopTrigger',status:'stopped',failureStage:'trigger-watch',failureReason:'stop-not-triggered'}],durationMs:1};},stop(){}})});
 const done=suiteRun.run();
 for(let k=0;k<50&&!suiteRun.paused();k++)await new Promise(r=>setImmediate(r));
 assert.match(progress.at(-1).message,/did not trigger and is still working/);
 suiteRun.resume();assert.equal((await done).status,'finished');
});

// Owner run 2026-12-21 (ORDER-09 attempt 2): a Live account refresh came 0.6 s
// after a flat check passed and the next order was refused before sending.
// The check now needs the account ready and flat on passes about 3 s apart.
test('flat check continues only once the account stays ready and flat for about 3 s',async()=>{
 const {readOnlyFlatRecovery}=require('./practiceAutomatedSuite');
 const run=async states=>{
  let i=-1,reads=0;const book={activeContract:true,accountId:1,contractId:'CON.F.US.MGC.G27',tickSize:.1,positions:[],orders:[]};
  const s={locked:()=>states[Math.min(i,states.length-1)]!=='ready',reconcile:async()=>{},reviewFlatRecovery:async()=>{throw Error('no');},confirmFlatRecovery:async()=>{},readScenarioBook:async()=>{reads++;return book;}};
  const ok=await readOnlyFlatRecovery(()=>{i++;return s;},{delay:async()=>{}})();
  return {ok,passes:i+1,reads};
 };
 assert.deepEqual(await run(['ready','ready','ready','ready']),{ok:true,passes:4,reads:4});
 const late=await run(['ready','refreshing','ready','ready','ready','ready']);
 assert.equal(late.ok,true);assert.equal(late.passes,6,'a refresh after the first flat pass restarts the settle time');
 assert.equal((await run(['refreshing'])).ok,false);
 assert.equal((await run(['ready','refreshing','ready','refreshing','ready','refreshing','ready','refreshing','ready','refreshing','ready','refreshing','ready','refreshing','ready','refreshing','ready','refreshing','ready','refreshing'])).ok,false,'never settles within the bound');
});
