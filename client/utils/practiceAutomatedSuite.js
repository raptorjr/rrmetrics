// A finite batch of reviewed Practice scenarios run one after another. It adds
// no new operation and no authority: every scenario is parsed, compiled,
// confirmed and verified by the existing single-scenario runner, which requires
// a completely flat account before it sends anything. A normal suite stops at
// the first scenario that does not pass. No retry, skip, resume or cleanup.
//
// Learning mode (owner decision 2026-12-18): after a scenario stops, RR sends
// nothing and pauses. The owner closes everything in TopstepX and presses
// Continue; RR then verifies the account is flat and order-free (read-only
// reconciliation or the existing flat recovery) before the next scenario.
// RR never cleans up itself. A stopped scenario is never reported as passed.
const {parseAutomatedScenario,usesNativeScenario,scenarioBookKey}=require('./practiceAutomatedScenario');
const SUITE_SCHEMA='rr-practice-suite-v1',SUITE_RESULT_SCHEMA='rr-practice-automated-suite-result-v1';
const MAX_SUITE_CHARS=24000,MIN_SCENARIOS=2,MAX_SCENARIOS=6,MAX_PAUSES=3,PAUSE_MS=10*60*1000;
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const fail=message=>{throw Error(message);};
// A discovery scenario deliberately leaves its position and protection open for
// the owner to close in TopstepX, so nothing may run after it.
const leavesBookOpen=plan=>plan.steps.length===1&&['bracketFillEntry','bracketStopTrigger'].includes(plan.steps[0].op);
function parseAutomatedSuite(source){
 if(typeof source!=='string'||source.length>MAX_SUITE_CHARS)fail('Suite must be JSON under 24,000 characters.');
 let p;try{p=JSON.parse(source);}catch{fail('Invalid suite JSON.');}
 const learning=plain(p)&&Object.hasOwn(p,'learning');
 if(!plain(p)||Object.keys(p).length!==(learning?4:3)||learning&&p.learning!==true||p.schema!==SUITE_SCHEMA||typeof p.name!=='string'||!p.name.trim()||p.name.length>100||/[\x00-\x1f\x7f]/.test(p.name)||!Array.isArray(p.scenarios)||p.scenarios.length<MIN_SCENARIOS||p.scenarios.length>MAX_SCENARIOS)fail('Expected a version 1 suite with 2–6 scenarios (optional "learning": true).');
 const scenarios=p.scenarios.map((scenario,i)=>{
  if(!plain(scenario))fail('Scenario '+(i+1)+' is not a scenario object.');
  const text=JSON.stringify(scenario);
  try{return Object.freeze({source:text,plan:parseAutomatedScenario(text)});}catch(e){fail('Scenario '+(i+1)+': '+e.message);}
 });
 const native=usesNativeScenario(scenarios[0].plan);
 if(scenarios.some(s=>usesNativeScenario(s.plan)!==native))fail('A suite cannot mix native and ordinary scenarios.');
 // In learning mode RR pauses after such a scenario so the owner can close it.
 if(!learning&&scenarios.slice(0,-1).some(s=>leavesBookOpen(s.plan)))fail('A filled trailing bracket leaves its position open and can only be the last scenario (or use learning mode).');
 if(new Set(scenarios.map(s=>s.plan.name)).size!==scenarios.length)fail('Scenario names in a suite must be distinct.');
 return Object.freeze({name:p.name,native,learning,scenarios:Object.freeze(scenarios)});
}
// One entry point for the panel: a suite or a single scenario.
function parsePracticeTest(source){
 let schema=null;try{schema=JSON.parse(source)?.schema;}catch{}
 if(schema===SUITE_SCHEMA){const suite=parseAutomatedSuite(source);return Object.freeze({kind:'suite',suite,native:suite.native});}
 const plan=parseAutomatedScenario(source);return Object.freeze({kind:'scenario',plan,native:usesNativeScenario(plan)});
}
// The suite owns one diagnostics recording for all of its scenarios, so every
// stopped scenario's events stay in the exported trace. Each runner gets a view
// that starts and stops only its own share; it never ends the suite recording.
function runTrace(trace){
 let mine=false;
 return Object.freeze({record:(...a)=>trace.record(...a),report:()=>trace.report(),nextOperation:()=>trace.nextOperation(),isRecording:()=>mine&&trace.isRecording(),start:()=>{mine=true;},stop:()=>{mine=false;}});
}
// createRun(source,i,trace) returns a fresh single-scenario runner
// (createAutomatedScenario) for that scenario, or throws; each run checks the
// flat account itself. recoverFlat() is read-only: it resolves the engine's
// lock without sending anything and resolves true only for a verified flat,
// order-free account.
function createAutomatedSuite({suite,createRun,trace,recoverFlat=async()=>false,onProgress=()=>{},clock=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout}){
 let used=false,stopped=false,current=null,started=null,waiting=null,pauses=0;const results=[];
 const publish=(status,message,extra={})=>{const out={schema:SUITE_RESULT_SCHEMA,name:suite.name,status,message,scenarios:results.map(r=>({...r,steps:r.steps.map(s=>({...s}))})),durationMs:started===null?0:Math.round(clock()-started),...(suite.learning?{learning:{pauses,findings:results.filter(r=>r.status!=='passed').length}}:{}),...extra};try{onProgress(out);}catch{}return out;};
 const waitForOwner=()=>new Promise(resolve=>{const timer=setTimer(()=>finish('timeout'),PAUSE_MS);const finish=v=>{if(waiting?.finish!==finish)return;clearTimer(timer);waiting=null;resolve(v);};waiting={finish};});
 async function run(){
  if(used)fail('A reviewed suite can only start once.');used=true;started=clock();
  if(trace.isRecording())fail('Stop other recording first.');
  trace.start();
  try{
   for(let i=0;i<suite.scenarios.length;i++){
    if(stopped)return publish('stopped','Stopped by owner before scenario '+(i+1)+'. Check TopstepX.');
    let report;
    try{current=createRun(suite.scenarios[i].source,i,runTrace(trace));report=await current.run();}
    catch{return publish('stopped','Scenario '+(i+1)+' could not run. Check TopstepX; no automatic retry or cleanup.');}
    finally{current=null;}
    results.push(report);
    const last=i===suite.scenarios.length-1;
    const passed=report?.status==='passed',open=passed&&leavesBookOpen(suite.scenarios[i].plan);
    if(passed&&!open){if(!last)publish('running','Scenario '+(i+1)+' of '+suite.scenarios.length+' passed.');continue;}
    if(!passed&&!suite.learning)return publish('stopped','Scenario '+(i+1)+' of '+suite.scenarios.length+' stopped. Later scenarios were not run. Check TopstepX; no automatic retry or cleanup.');
    if(last)break;
    if(stopped)return publish('stopped','Stopped by owner after scenario '+(i+1)+'. Check TopstepX.');
    if(pauses>=MAX_PAUSES)return publish('stopped','Scenario '+(i+1)+(passed?' left its position open':' stopped')+' and the limit of '+MAX_PAUSES+' pauses is reached. Later scenarios were not run. Check TopstepX.');
    pauses++;
    trace.record('controls',{reason:'learning-pause'});
    const pending=waitForOwner();
    const step=report?.steps?.at(-1),what=passed?' passed and left its position and protective orders open.':step?.failureReason==='stop-not-triggered'?' stopped: the stop order did not trigger and is still working with its two children.':' stopped.';
    publish('paused','Scenario '+(i+1)+what+' Close every position and cancel every order in TopstepX, then press Continue. RR checks that the account is flat before scenario '+(i+2)+'.');
    const decision=await pending;
    if(decision!=='continue')return publish('stopped',decision==='timeout'?'Pause expired after 10 minutes. Later scenarios were not run. Check TopstepX.':'Stopped by owner after scenario '+(i+1)+'. Check TopstepX.');
    trace.record('controls',{reason:'learning-continue'});publish('running','Checking that the account is flat and order-free (up to 20 s while the account refreshes).');
    let flat=false;try{flat=await recoverFlat()===true;}catch{flat=false;}
    trace.record('controls',{reason:flat?'learning-flat-verified':'learning-flat-unverified'});
    if(!flat)return publish('stopped','The account was not verified flat and order-free after scenario '+(i+1)+'. Later scenarios were not run. Close everything in TopstepX and use the ticket\'s recovery controls.');
   }
   const findings=results.filter(r=>r.status!=='passed').length,open=leavesBookOpen(suite.scenarios.at(-1).plan)&&results.at(-1)?.status==='passed';
   const tail=open?' The last one left its position and protective orders open: close them in TopstepX.':'';
   if(!findings)return publish('passed','All '+suite.scenarios.length+' scenarios passed.'+tail);
   return publish('finished','All '+suite.scenarios.length+' scenarios ran; '+findings+' stopped with findings. Check TopstepX.'+tail);
  }finally{trace.stop();}
 }
 // The ticket asks the running test whether it may still send right before
 // authorizing each order (same contract as a single-scenario runner). A suite
 // answers for the scenario that is running and refuses between scenarios,
 // while paused and after a stop.
 const canSend=()=>!stopped&&!waiting&&!!current&&typeof current.canSend==='function'&&current.canSend()===true;
 return Object.freeze({suite,run,canSend,stop:()=>{stopped=true;current?.stop();waiting?.finish('stop');},resume:()=>{waiting?.finish('continue');},paused:()=>!!waiting,current:()=>current});
}
// Learning-mode flat check for a guarded Practice session. Read-only: the
// ordinary verification read of the last action, else the existing flat
// recovery (review then confirm, both whole-account reads). It sends nothing
// and is true only when the engine is unlocked and the book is flat and free
// of working or suspended orders.
function readOnlyFlatRecovery(session,{live=()=>true,delay=ms=>new Promise(r=>setTimeout(r,ms)),attempts=20,settleMs=3000}={}){
 // One read-only pass: unlock through the ordinary verification read or the
 // existing flat recovery, then require a flat, order-free book.
 const pass=async()=>{
  const s=session();if(!s||!live())return false;
  if(s.locked()){try{await s.reconcile();}catch{/* fall through to flat recovery */}}
  if(s.locked()){await s.reviewFlatRecovery();await s.confirmFlatRecovery();}
  if(s.locked()||!live())return false;
  const book=await s.readScenarioBook();
  return !!scenarioBookKey(book)&&book.positions.length===0&&book.orders.length===0;
 };
 // After the owner closes orders in TopstepX the Live account is briefly
 // not ready until its next full read (owner run 2026-12-21: Continue 7 s
 // after a managed revision refused without reading). Retry the read-only
 // pass about once a second for a bounded time; never send anything.
 // The owner's closes can still arrive (and trigger another Live account
 // refresh) after the first flat read: owner run 2026-12-21, a refresh 0.6 s
 // after a verified flat check refused the next order before sending. So
 // require two flat passes about settleMs apart before the next scenario.
 return async()=>{
  let flatSince=null;
  for(let i=0;i<attempts;i++){
   if(i>0){await delay(1000);}
   let ok=false;try{ok=await pass()===true;}catch{ok=false;}
   if(!live())return false;
   if(!ok){flatSince=null;continue;}
   if(flatSince===null){flatSince=i;continue;}
   if((i-flatSince)*1000>=settleMs)return true;
  }
  return false;
 };
}
const SUITE_SAMPLE=JSON.stringify({schema:SUITE_SCHEMA,name:'Ordinary order lifecycle',scenarios:[
 {schema:'rr-practice-automated-v1',name:'Market entry and close baseline',steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]},
 {schema:'rr-practice-automated-v1',name:'Limit lifecycle',steps:[{op:'limitEntry',side:'buy',offsetTicks:100},{op:'limitMove',offsetTicks:150},{op:'limitIncrease'},{op:'limitDecrease'},{op:'limitCancel'}]}
]},null,2);
module.exports={SUITE_SCHEMA,SUITE_RESULT_SCHEMA,MAX_SUITE_CHARS,MAX_SCENARIOS,MAX_PAUSES,parseAutomatedSuite,parsePracticeTest,createAutomatedSuite,runTrace,readOnlyFlatRecovery,SUITE_SAMPLE};
