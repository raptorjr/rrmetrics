// Triggered native stop entry (discovery) on the real guarded engine against an
// offline fake ProjectX gateway. The fake places a pending stop parent with two
// suspended children, then triggers it after a set time. Where the provider
// anchors the children after the trigger (fill or trigger price) is not yet
// known, so both are modelled and only recorded, not judged.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGuardedPracticeEntry}=require('./projectxPracticeExecution');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
const {createAutomatedScenario,parseAutomatedScenario}=require('./practiceAutomatedScenario');
const {createTradingRecorder}=require('./tradingDiagnostics');

const accountId=26059710,contractId='CON.F.US.MGC.G27',tick=.1,mark=3666.6;
const account={id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true};
const round=v=>Number(v.toPrecision(14));
const MUTATIONS=['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract'];

function fakeGateway({triggerAfterMs=3000,slipTicks=1,anchorTo='fill',broken=false,trailLevelTicks=null,unsignedTrail=false}={}){
 let at=Date.parse('2026-12-22T00:30:00Z'),orders=[],positions=[],locked=false,nonce=0,placed=null;
 const history=new Map(),calls=[],data=new Map(),stamp=()=>new Date(at).toISOString();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(locked)return fn(null);locked=true;try{return await fn({});}finally{locked=false;}}};
 const guard=createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++nonce)});
 const row=(id,values)=>({id,accountId,contractId,limitPrice:null,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,creationTimestamp:stamp(),updateTimestamp:stamp(),...values});
 const set=list=>{orders=list;for(const o of list)history.set(o.id,o);};
 const children=(b,anchor,status)=>{
  const dirSl=Math.sign(b.stopLossBracket.ticks),trailTicks=trailLevelTicks??Math.abs(b.stopLossBracket.ticks);
  const sl=row(901,{type:b.stopLossBracket.type,side:1-b.side,size:1,status,parentOrderId:900,...(b.stopLossBracket.type===5?{trailPrice:round((unsignedTrail&&status===1?1:(b.side===0?-1:1))*Math.abs(b.stopLossBracket.ticks)*tick),stopPrice:status===1?round(anchor+dirSl*trailTicks*tick):null}:{stopPrice:round(anchor+b.stopLossBracket.ticks*tick)})});
  const tp=row(902,{type:1,side:1-b.side,size:1,status,parentOrderId:900,linkedOrderId:901,limitPrice:round(anchor+b.takeProfitBracket.ticks*tick)});
  return [sl,tp];
 };
 // The stop triggers once the clock passes triggerAt: the parent fills with
 // slippage and its children become working.
 const maybeTrigger=()=>{
  if(!placed||placed.done||at<placed.triggerAt)return;
  placed.done=true;const b=placed.body,dir=b.side===0?1:-1,fill=round(b.stopPrice+dir*slipTicks*tick);
  history.set(900,{...history.get(900),status:2,fillVolume:1,filledPrice:fill,updateTimestamp:stamp()});
  const [sl,tp]=children(b,anchorTo==='fill'?fill:b.stopPrice,1);
  set(broken?[sl]:[sl,tp]);
  positions=[{id:950,accountId,contractId,type:b.side===0?1:2,size:1,averagePrice:fill,creationTimestamp:stamp()}];
 };
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],b=JSON.parse(opts.body);calls.push({route,b});maybeTrigger();
  let payload={'Auth/loginKey':{token:'fixture'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:{id:contractId,tickSize:tick,activeContract:true}},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];
  if(route==='Order/place'){
   assert.equal(b.type,4);assert.ok(b.stopLossBracket&&b.takeProfitBracket);at+=120;
   history.set(900,row(900,{type:4,side:b.side,size:1,status:1,stopPrice:b.stopPrice,customTag:b.customTag}));
   set([history.get(900),...children(b,b.stopPrice,8)]);
   placed={body:b,triggerAt:at+triggerAfterMs,done:false};payload={orderId:900};
  }
  if(route==='Order/searchById')payload={order:history.get(b.orderId)};
  if(!payload)throw Error('unexpected route '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 // The owner cancels the whole pending bracket in TopstepX.
 const ownerCancels=()=>{at+=5000;for(const o of orders)history.set(o.id,{...o,status:3,updateTimestamp:stamp()});orders=[];positions=[];if(placed)placed.done=true;};
 return {guard,fetcher,ownerCancels,now:()=>at,advance:ms=>{at+=ms;},calls,mutations:()=>calls.filter(c=>MUTATIONS.includes(c.route))};
}

async function runTrigger(step,gatewayOptions){
 const gw=fakeGateway(gatewayOptions);
 const s=await createGuardedPracticeEntry({guard:gw.guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>true,getTrailMarketPrice:()=>mark,fetcher:gw.fetcher,now:gw.now,makeTag:()=>'rrp-scenario-fixture'});
 const trace=createTradingRecorder({wall:gw.now,mono:gw.now});
 const source=JSON.stringify({schema:'rr-practice-automated-v1',name:'Triggered stop',steps:[{op:'bracketStopTrigger',side:'buy',offsetTicks:5,stopKind:'fixed',stopTicks:200,targetTicks:300,waitSeconds:20,...step}]});
 const run=createAutomatedScenario({source,nativeAttested:true,trace,active:()=>true,mark:()=>mark,clock:gw.now,delay:async ms=>gw.advance(ms),
  adapter:{locked:s.locked,rateLimited:()=>!!s.requestReport?.()?.lastRateLimit,readBook:s.readScenarioBook,preview:s.preview,submitReviewed:s.confirmPracticeCommand,coordinatedClose:s.coordinatedCloseExperiment,reconcile:s.reconcileScenario,canRetry:s.canRetryVerification,diagnostic:s.diagnostic}});
 const result=await run.run();
 return {result,step:result.steps[0],gw};
}

test('triggered stop plan accepts only one near-market native stop entry with a bounded wait',()=>{
 const ok={op:'bracketStopTrigger',side:'buy',offsetTicks:5,stopKind:'fixed',stopTicks:200,targetTicks:300,waitSeconds:20};
 const plan=s=>JSON.stringify({schema:'rr-practice-automated-v1',name:'t',steps:s});
 assert.ok(parseAutomatedScenario(plan([ok])));
 for(const bad of [{offsetTicks:2},{offsetTicks:21},{waitSeconds:4},{waitSeconds:41},{stopKind:'other'},{stopTicks:99},{side:'long'},{extra:1}])assert.throws(()=>parseAutomatedScenario(plan([{...ok,...bad}])));
 assert.throws(()=>parseAutomatedScenario(plan([ok,{op:'bracketCancel'}])));
});

// Owner-approved strict rule (2026-12-21): the provider anchors both children
// to the fill (ORDER-09 attempt 2), so a trigger-anchored book is refused.
for(const side of ['buy','sell'])test(`${side} fixed stop triggers into a protected position at the requested distances from the fill`,async()=>{
 const {result,step,gw}=await runTrigger({side},{anchorTo:'fill',slipTicks:1});
 assert.equal(result.status,'passed',result.message);assert.match(result.message,/still open/);
 assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place'],'RR never cancels or closes');
 const dir=side==='buy'?1:-1;
 assert.equal(step.outcome,'filled');assert.equal(step.triggerFillOffsetTicks,dir);assert.equal(step.stopChildType,4);
 assert.equal(step.trailChildStopOffsetTicks,-200*dir);assert.equal(step.stopFromTriggerTicks,-199*dir);
 assert.equal(step.targetChildOffsetTicks,300*dir);assert.equal(step.targetFromTriggerTicks,301*dir);
 assert.ok(step.triggerMs>=3000&&step.triggerReads>=3);assert.equal(step.targetLinksStop,true);assert.equal(step.stopLinksTarget,false);
 assert.ok(!JSON.stringify(result).includes('3666'),'no prices in the exported result');
});
for(const side of ['buy','sell'])test(`${side} fixed children anchored to the trigger price instead of the fill are refused with their evidence`,async()=>{
 const {result,step,gw}=await runTrigger({side},{anchorTo:'trigger',slipTicks:1});
 assert.equal(result.status,'stopped');assert.equal(step.failureStage,'trigger-watch');assert.equal(step.failureReason,'trigger-distance-mismatch');
 assert.equal(step.stopFromTriggerTicks,side==='buy'?-200:200);assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place']);
});
for(const [name,opts,side,ok] of [['already trailed 8 ticks',{trailLevelTicks:192},'buy',true],['3 ticks beyond the requested distance',{trailLevelTicks:203},'sell',true],['4 ticks beyond',{trailLevelTicks:204},'buy',false],['an unsigned distance on a Sell child',{unsignedTrail:true},'buy',false],['an unsigned distance on a Buy child (same as signed)',{unsignedTrail:true},'sell',true]])test(`trailing child ${name} is ${ok?'accepted':'refused'}`,async()=>{
 const {result,step}=await runTrigger({side,stopKind:'trailing'},opts);
 assert.equal(result.status,ok?'passed':'stopped',result.message);if(!ok)assert.equal(step.failureReason,'trigger-distance-mismatch');
});
test('a trailing stop entry that triggers records the signed trailing distance of its child',async()=>{
 const {result,step}=await runTrigger({side:'buy',stopKind:'trailing'},{});
 assert.equal(result.status,'passed',result.message);assert.equal(step.stopChildType,5);assert.equal(step.trailChildSign,'negative');assert.equal(step.trailChildTicks,200);
});
test('a stop that does not trigger within the wait stops with one mutation and stays working for the owner',async()=>{
 const {result,step,gw}=await runTrigger({waitSeconds:5},{triggerAfterMs:60000});
 assert.equal(result.status,'stopped');assert.equal(step.failureStage,'trigger-watch');assert.equal(step.failureReason,'stop-not-triggered');
 assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place']);
});
test('a trigger into an unexpected book stops with its fixed evidence and sends nothing more',async()=>{
 const {result,step,gw}=await runTrigger({},{broken:true});
 assert.equal(result.status,'stopped');assert.equal(step.failureReason,'trigger-book-unexpected');assert.equal(step.stopChildType,4);assert.equal(step.triggerFillOffsetTicks,1);
 assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place']);
});

// Owner run 2026-12-21 (ORDER-09 attempt 1): the stop did not trigger, the owner
// cancelled it in TopstepX, and the Live account was briefly not ready (managed
// revision) when Continue was pressed. The flat check refused without reading.
// It now retries read-only until the account is ready, bounded, sending nothing.
const {readOnlyFlatRecovery}=require('./practiceAutomatedSuite');
test('flat check after an owner cancel waits for the account to become ready, read-only and bounded',async()=>{
 for(const readyAfter of [0,7,25]){
  const gw=fakeGateway({triggerAfterMs:600000});let ready=true;
  const s=await createGuardedPracticeEntry({guard:gw.guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>ready,authorizeMutation:async()=>true,getTrailMarketPrice:()=>mark,fetcher:gw.fetcher,now:gw.now,makeTag:()=>'rrp-scenario-fixture'});
  const trace=createTradingRecorder({wall:gw.now,mono:gw.now});
  const run=createAutomatedScenario({source:JSON.stringify({schema:'rr-practice-automated-v1',name:'t',steps:[{op:'bracketStopTrigger',side:'buy',offsetTicks:5,stopKind:'fixed',stopTicks:200,targetTicks:300,waitSeconds:5}]}),nativeAttested:true,trace,active:()=>true,mark:()=>mark,clock:gw.now,delay:async ms=>gw.advance(ms),
   adapter:{locked:s.locked,rateLimited:()=>false,readBook:s.readScenarioBook,preview:s.preview,submitReviewed:s.confirmPracticeCommand,coordinatedClose:s.coordinatedCloseExperiment,reconcile:s.reconcileScenario,canRetry:s.canRetryVerification,diagnostic:s.diagnostic}});
  assert.equal((await run.run()).steps[0].failureReason,'stop-not-triggered');
  gw.ownerCancels();ready=false;let waited=0;
  const flat=await readOnlyFlatRecovery(()=>s,{delay:async ms=>{waited++;gw.advance(ms);if(waited>=readyAfter)ready=true;}})();
  assert.equal(flat,readyAfter<20,'ready within the bound verifies; never ready stays unverified');
  assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place'],'the check sends nothing');
 }
});
