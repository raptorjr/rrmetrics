// A finite batch of reviewed Practice scenarios run one after another. It adds
// no new operation and no authority: every scenario is parsed, compiled,
// confirmed and verified by the existing single-scenario runner, which requires
// a completely flat account before it sends anything. The suite stops at the
// first scenario that does not pass. No retry, skip, resume or cleanup.
const {parseAutomatedScenario,usesNativeScenario}=require('./practiceAutomatedScenario');
const SUITE_SCHEMA='rr-practice-suite-v1',SUITE_RESULT_SCHEMA='rr-practice-automated-suite-result-v1';
const MAX_SUITE_CHARS=24000,MIN_SCENARIOS=2,MAX_SCENARIOS=6;
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const fail=message=>{throw Error(message);};
// A discovery scenario deliberately leaves its position and protection open for
// the owner to close in TopstepX, so nothing may run after it.
const leavesBookOpen=plan=>plan.steps.length===1&&plan.steps[0].op==='bracketFillEntry';
function parseAutomatedSuite(source){
 if(typeof source!=='string'||source.length>MAX_SUITE_CHARS)fail('Suite must be JSON under 24,000 characters.');
 let p;try{p=JSON.parse(source);}catch{fail('Invalid suite JSON.');}
 if(!plain(p)||Object.keys(p).length!==3||p.schema!==SUITE_SCHEMA||typeof p.name!=='string'||!p.name.trim()||p.name.length>100||/[\x00-\x1f\x7f]/.test(p.name)||!Array.isArray(p.scenarios)||p.scenarios.length<MIN_SCENARIOS||p.scenarios.length>MAX_SCENARIOS)fail('Expected a version 1 suite with 2–6 scenarios.');
 const scenarios=p.scenarios.map((scenario,i)=>{
  if(!plain(scenario))fail('Scenario '+(i+1)+' is not a scenario object.');
  const text=JSON.stringify(scenario);
  try{return Object.freeze({source:text,plan:parseAutomatedScenario(text)});}catch(e){fail('Scenario '+(i+1)+': '+e.message);}
 });
 const native=usesNativeScenario(scenarios[0].plan);
 if(scenarios.some(s=>usesNativeScenario(s.plan)!==native))fail('A suite cannot mix native and ordinary scenarios.');
 if(scenarios.slice(0,-1).some(s=>leavesBookOpen(s.plan)))fail('A filled trailing bracket leaves its position open and can only be the last scenario.');
 if(new Set(scenarios.map(s=>s.plan.name)).size!==scenarios.length)fail('Scenario names in a suite must be distinct.');
 return Object.freeze({name:p.name,native,scenarios:Object.freeze(scenarios)});
}
// One entry point for the panel: a suite or a single scenario.
function parsePracticeTest(source){
 let schema=null;try{schema=JSON.parse(source)?.schema;}catch{}
 if(schema===SUITE_SCHEMA){const suite=parseAutomatedSuite(source);return Object.freeze({kind:'suite',suite,native:suite.native});}
 const plan=parseAutomatedScenario(source);return Object.freeze({kind:'scenario',plan,native:usesNativeScenario(plan)});
}
// createRun(source) returns a fresh single-scenario runner (createAutomatedScenario)
// for that scenario, or throws. Each run checks the flat account itself.
function createAutomatedSuite({suite,createRun,onProgress=()=>{},clock=()=>performance.now()}){
 let used=false,stopped=false,current=null,started=null;const results=[];
 const publish=(status,message)=>{const out={schema:SUITE_RESULT_SCHEMA,name:suite.name,status,message,scenarios:results.map(r=>({...r,steps:r.steps.map(s=>({...s}))})),durationMs:started===null?0:Math.round(clock()-started)};try{onProgress(out);}catch{}return out;};
 async function run(){
  if(used)fail('A reviewed suite can only start once.');used=true;started=clock();
  for(let i=0;i<suite.scenarios.length;i++){
   if(stopped)return publish('stopped','Stopped by owner before scenario '+(i+1)+'. Check TopstepX.');
   let report;
   try{current=createRun(suite.scenarios[i].source,i);report=await current.run();}
   catch{return publish('stopped','Scenario '+(i+1)+' could not run. Check TopstepX; no automatic retry or cleanup.');}
   finally{current=null;}
   results.push(report);
   if(report?.status!=='passed')return publish('stopped','Scenario '+(i+1)+' of '+suite.scenarios.length+' stopped. Later scenarios were not run. Check TopstepX; no automatic retry or cleanup.');
   publish('running','Scenario '+(i+1)+' of '+suite.scenarios.length+' passed.');
  }
  return publish('passed',leavesBookOpen(suite.scenarios.at(-1).plan)?'All '+suite.scenarios.length+' scenarios passed. The last one left its position and protective orders open: close them in TopstepX.':'All '+suite.scenarios.length+' scenarios passed.');
 }
 return Object.freeze({suite,run,stop:()=>{stopped=true;current?.stop();},current:()=>current});
}
const SUITE_SAMPLE=JSON.stringify({schema:SUITE_SCHEMA,name:'Ordinary order lifecycle',scenarios:[
 {schema:'rr-practice-automated-v1',name:'Market entry and close baseline',steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]},
 {schema:'rr-practice-automated-v1',name:'Limit lifecycle',steps:[{op:'limitEntry',side:'buy',offsetTicks:100},{op:'limitMove',offsetTicks:150},{op:'limitIncrease'},{op:'limitDecrease'},{op:'limitCancel'}]}
]},null,2);
module.exports={SUITE_SCHEMA,SUITE_RESULT_SCHEMA,MAX_SUITE_CHARS,MAX_SCENARIOS,parseAutomatedSuite,parsePracticeTest,createAutomatedSuite,SUITE_SAMPLE};
