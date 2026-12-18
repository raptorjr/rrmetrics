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
 let at=Date.parse('2026-12-21T00:30:00Z'),orders=[],positions=[],locked=false,nonce=0;
 const history=new Map(),calls=[],data=new Map(),stamp=()=>new Date(at).toISOString();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(locked)return fn(null);locked=true;try{return await fn({});}finally{locked=false;}}};
 const guard=createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++nonce)});
 const row=(id,values)=>({id,accountId,contractId,limitPrice:null,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,creationTimestamp:stamp(),updateTimestamp:stamp(),...values});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],b=JSON.parse(opts.body);calls.push({route,b});
  let payload={'Auth/loginKey':{token:'fixture'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:{id:contractId,tickSize:tick,activeContract:true}},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];
  if(route==='Order/place'){
   assert.equal(b.type,2);assert.equal(b.side,side);assert.equal(b.stopLossBracket.type,5);assert.equal(b.takeProfitBracket.type,1);
   at+=120;
   const dir=side===0?1:-1,stopTicks=Math.abs(b.stopLossBracket.ticks),targetTicks=Math.abs(b.takeProfitBracket.ticks);
   const parent=row(900,{type:2,side,size:1,status:2,fillVolume:1,filledPrice:fill,customTag:b.customTag});
   history.set(900,parent);
   const stopPrice=round(fill-dir*(stopTicks+reanchorTicks)*tick);
   const sl=row(901,{type:5,side:1-side,size:1,status:1,parentOrderId:900,stopPrice,trailPrice:trail({stopTicks,side:1-side})});
   const tp=row(902,{type:1,side:1-side,size:1,status:1,parentOrderId:900,linkedOrderId:901,limitPrice:round(fill+dir*targetTicks*tick)});
   orders=[sl,tp];for(const o of orders)history.set(o.id,o);
   positions=[{id:950,accountId,contractId,type:side===0?1:2,size:1,averagePrice:fill,creationTimestamp:stamp()}];
   payload={orderId:900};
  }
  if(route==='Order/searchById')payload={order:history.get(b.orderId)};
  if(!payload)throw Error('unexpected route '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 return {guard,fetcher,now:()=>at,advance:ms=>{at+=ms;},calls,mutations:()=>calls.filter(c=>['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract'].includes(c.route))};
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
