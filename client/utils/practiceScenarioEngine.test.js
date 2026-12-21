// Real-engine scenario harness: the automated scenario runner drives the real
// guarded Practice entry (preview, durable guard, authorization, reconciliation)
// against an offline fake ProjectX gateway. No network, credentials or broker.
// The fake answers with provider-shaped books observed on the Practice account;
// fields that are not yet confirmed by a live trace are parameterized, never
// assumed, so each candidate encoding has an explicit expected verdict.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGuardedPracticeEntry}=require('./projectxPracticeExecution');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
const {createAutomatedScenario}=require('./practiceAutomatedScenario');
const {createTradingRecorder}=require('./tradingDiagnostics');

const accountId=26059710,contractId='CON.F.US.MGC.G27',tick=.1;
const account={id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true};
const round=v=>Number(v.toPrecision(14));

// ORDER-07 attempt 1 (Practice, buy, stopTicks 200, targetTicks 300): the entry
// filled at 3671.1; the trailing SL was created at fill −200 ticks and re-anchored
// 3 ticks lower within milliseconds; the TP rested at fill +300 ticks; the TP
// links to the SL, the SL does not link back. trailPrice was not exported.
function fakeGateway({side,fill,trail,reanchorTicks=3}){
 let at=Date.parse('2026-12-21T00:30:00Z'),orders=[],positions=[],locked=false,nonce=0,nextId=900;
 const history=new Map(),calls=[],data=new Map(),stamp=()=>new Date(at).toISOString();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(locked)return fn(null);locked=true;try{return await fn({});}finally{locked=false;}}};
 const guard=createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++nonce)});
 const row=(id,values)=>({id,accountId,contractId,limitPrice:null,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,creationTimestamp:stamp(),updateTimestamp:stamp(),...values});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],b=JSON.parse(opts.body);calls.push({route,b});
  let payload={'Auth/loginKey':{token:'fixture'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:{id:contractId,tickSize:tick,activeContract:true}},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];
  if(route==='Order/place'){
   const sd=b.side;
   assert.equal(b.type,2);if(side!=null)assert.equal(sd,side);assert.equal(b.stopLossBracket.type,5);assert.equal(b.takeProfitBracket.type,1);
   at+=120;
   const dir=sd===0?1:-1,stopTicks=Math.abs(b.stopLossBracket.ticks),targetTicks=Math.abs(b.takeProfitBracket.ticks),pid=nextId;nextId+=10;
   const parent=row(pid,{type:2,side:sd,size:1,status:2,fillVolume:1,filledPrice:fill,customTag:b.customTag});
   history.set(pid,parent);
   const stopPrice=round(fill-dir*(stopTicks+reanchorTicks)*tick);
   const sl=row(pid+1,{type:5,side:1-sd,size:1,status:1,parentOrderId:pid,stopPrice,trailPrice:trail({stopTicks,side:1-sd})});
   const tp=row(pid+2,{type:1,side:1-sd,size:1,status:1,parentOrderId:pid,linkedOrderId:pid+1,limitPrice:round(fill+dir*targetTicks*tick)});
   orders=[sl,tp];for(const o of orders)history.set(o.id,o);
   positions=[{id:pid+50,accountId,contractId,type:sd===0?1:2,size:1,averagePrice:fill,creationTimestamp:stamp()}];
   payload={orderId:pid};
  }
  if(route==='Order/searchById')payload={order:history.get(b.orderId)};
  if(!payload)throw Error('unexpected route '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 // The owner closes the position and cancels both protective orders in TopstepX.
 const ownerFlattens=()=>{at+=5000;for(const o of orders)history.set(o.id,{...o,status:3,updateTimestamp:stamp()});orders=[];positions=[];};
 return {guard,fetcher,ownerFlattens,now:()=>at,advance:ms=>{at+=ms;},calls,mutations:()=>calls.filter(c=>['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract'].includes(c.route))};
}

async function runOrder07({side='buy',trail}){
 const fill=3671.1,gw=fakeGateway({side:side==='buy'?0:1,fill,trail});
 const s=await createGuardedPracticeEntry({guard:gw.guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>true,getTrailMarketPrice:()=>fill,fetcher:gw.fetcher,now:gw.now,makeTag:()=>'rrp-scenario-fixture'});
 const trace=createTradingRecorder({wall:gw.now,mono:gw.now});
 const source=JSON.stringify({schema:'rr-practice-automated-v1',name:'Filled trailing bracket '+side,steps:[{op:'bracketFillEntry',side,stopTicks:200,targetTicks:300}]});
 const run=createAutomatedScenario({source,nativeAttested:true,trace,active:()=>true,mark:()=>fill,clock:gw.now,delay:async ms=>gw.advance(ms),
  adapter:{locked:s.locked,rateLimited:()=>!!s.requestReport?.()?.lastRateLimit,readBook:s.readScenarioBook,preview:s.preview,submitReviewed:s.confirmPracticeCommand,coordinatedClose:s.coordinatedCloseExperiment,reconcile:s.reconcileScenario,canRetry:s.canRetryVerification,diagnostic:s.diagnostic}});
 const result=await run.run();
 return {result,step:result.steps[0],gw,trace:trace.report()};
}

// Candidate encodings of the filled trailing child's trailPrice. Only a live
// trace can say which one the provider uses; the verdicts below record the
// current verifier's behaviour so a future change is explicit and reviewed.
const ENCODINGS={
 'positive distance price':({stopTicks})=>round(stopTicks*tick),
 'signed distance price':({stopTicks,side})=>round((side===1?-1:1)*stopTicks*tick),
 'absent':()=>null,
 'distance in ticks':({stopTicks})=>stopTicks
};

// VARIANT (signed): the signed distance verifies on both sides; on a buy (Sell
// child) the unsigned positive value is now refused like every other encoding.
for(const side of ['buy','sell']){
 test(`ORDER-07 ${side}: the real engine verifies a signed trailing distance and leaves the book open`,async()=>{
  const {result,step,gw}=await runOrder07({side,trail:ENCODINGS['signed distance price']});
  assert.equal(result.status,'passed');assert.match(result.message,/still open/);
  assert.equal(gw.mutations().length,1);
  assert.equal(step.trailChildSign,side==='buy'?'negative':'positive');assert.equal(step.trailChildTicks,200);
  assert.equal(step.trailChildStopOffsetTicks,side==='buy'?-203:203);assert.equal(step.targetChildOffsetTicks,side==='buy'?300:-300);
  assert.equal(step.stopLinksTarget,false);assert.equal(step.targetLinksStop,true);
 });
 // A sell entry's SL is a Buy child, whose signed distance is positive and so
 // identical to the unsigned case; only the buy side can tell them apart.
 for(const name of side==='buy'?['positive distance price','absent','distance in ticks']:['absent','distance in ticks']){
  test(`ORDER-07 ${side}: a ${name} trailPrice stays locked with one mutation and records fixed child evidence`,async()=>{
   const {result,step,gw}=await runOrder07({side,trail:ENCODINGS[name]});
   assert.equal(result.status,'stopped');assert.equal(step.failureReason,'verify-locked');
   assert.equal(gw.mutations().length,1,'no retry, close or cleanup is ever sent');
   const sign=name==='absent'?'missing':name==='signed distance price'?'negative':'positive';
   assert.equal(step.trailChildSign,sign);
   assert.equal(step.trailChildTicks,name==='absent'?null:name==='distance in ticks'?2000:200);
   assert.equal(step.trailChildHasStopPrice,true);assert.equal(step.trailChildStopOffsetTicks,side==='buy'?-203:203);
   assert.equal(step.stopLinksTarget,false);assert.equal(step.targetLinksStop,true);
   assert.ok(!JSON.stringify(result).includes('3671'),'no prices in the exported result');
  });
 }
}

// Learning mode end to end on the real engine: ORDER-07 buy stops locked, the
// owner closes everything in TopstepX, Continue resolves the lock read-only and
// the sell scenario runs. No mutation other than the two entries is ever sent.
const {parseAutomatedSuite,createAutomatedSuite,readOnlyFlatRecovery}=require('./practiceAutomatedSuite');
async function learningOrder07({trail,flatten=true}){
 const fill=3671.1,gw=fakeGateway({side:null,fill,trail});
 // Authorization is wired exactly like PracticeEntryTicket: it asks the running
 // test (here the suite) whether it may still send, before and after the
 // device check. Regression: a suite without canSend refused every order.
 let run=null,authorizations=0;
 const authorizeMutation=async()=>{const r=run;if(r&&!r.canSend())return false;authorizations++;return !r||run===r&&r.canSend();};
 const s=await createGuardedPracticeEntry({guard:gw.guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation,getTrailMarketPrice:()=>fill,fetcher:gw.fetcher,now:gw.now,makeTag:()=>'rrp-scenario-fixture'});
 const trace=createTradingRecorder({wall:gw.now,mono:gw.now});
 const one=side=>({schema:'rr-practice-automated-v1',name:'Filled trailing bracket '+side,steps:[{op:'bracketFillEntry',side,stopTicks:200,targetTicks:300}]});
 const suite=parseAutomatedSuite(JSON.stringify({schema:'rr-practice-suite-v1',name:'ORDER-07 both sides',learning:true,scenarios:[one('buy'),one('sell')]}));
 const adapter={locked:s.locked,rateLimited:()=>!!s.requestReport?.()?.lastRateLimit,readBook:s.readScenarioBook,preview:s.preview,submitReviewed:s.confirmPracticeCommand,coordinatedClose:s.coordinatedCloseExperiment,reconcile:s.reconcileScenario,canRetry:s.canRetryVerification,diagnostic:s.diagnostic};
 let progress=[];
 run=createAutomatedSuite({suite,trace,clock:gw.now,recoverFlat:readOnlyFlatRecovery(()=>s),onProgress:v=>progress.push(v),
  createRun:(source,i,runTrace)=>createAutomatedScenario({source,nativeAttested:true,trace:runTrace,active:()=>true,mark:()=>fill,clock:gw.now,delay:async ms=>gw.advance(ms),adapter})});
 assert.equal(run.canSend(),false,'nothing may be sent before a scenario runs');
 const done=run.run();
 for(let k=0;k<200&&!run.paused();k++)await new Promise(r=>setImmediate(r));
 assert.equal(run.paused(),true);assert.equal(run.canSend(),false,'nothing may be sent while paused');
 const mutationsAtPause=gw.mutations().length;
 if(flatten)gw.ownerFlattens();
 run.resume();
 const result=await done;assert.equal(run.canSend(),false);
 return {result,gw,progress,mutationsAtPause,authorizations,trace:trace.report()};
}
test('learning ORDER-07: a locked buy is unlocked read-only after the owner closes in TopstepX, then the sell runs',async()=>{
 // An unsigned distance on the buy's Sell child is refused since the owner run of
 // 2026-12-21 showed the provider signs it; on the sell's Buy child it is positive anyway.
 const {result,gw,mutationsAtPause,authorizations,trace}=await learningOrder07({trail:ENCODINGS['positive distance price']});
 assert.equal(mutationsAtPause,1);assert.equal(authorizations,2,'each scenario passes the ticket-style authorization once');
 assert.deepEqual(result.scenarios.map(r=>r.status),['stopped','passed'],'buy stays a finding; the sell verifies');
 assert.equal(result.scenarios[0].steps[0].failureReason,'verify-locked');assert.equal(result.scenarios[0].steps[0].trailChildSign,'positive');
 assert.equal(result.status,'finished');assert.deepEqual(result.learning,{pauses:1,findings:1});
 assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place','Order/place'],'RR never cancels or closes');
 assert.ok(trace.events.some(e=>e.reason==='learning-flat-verified'));
 assert.equal(trace.events.filter(e=>e.event==='verify-failure').length,1,'the buy finding is in the same trace');
});
test('learning ORDER-07: if the owner has not closed the position, Continue stops the suite without sending anything',async()=>{
 const {result,gw}=await learningOrder07({trail:ENCODINGS['positive distance price'],flatten:false});
 assert.equal(result.status,'stopped');assert.match(result.message,/not verified flat/);assert.equal(result.scenarios.length,1);
 assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place']);
});
