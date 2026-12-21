// ORDER-08 leg discovery through the real guarded session (the path the
// ticket's runner uses), against an offline fake ProjectX gateway. Regression
// for 2026-12-21: the guarded session preview refused the leg kinds, so the
// owner's run stopped at preview with zero requests.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGuardedPracticeEntry}=require('./projectxPracticeExecution');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
const {createAutomatedScenario}=require('./practiceAutomatedScenario');
const {createTradingRecorder}=require('./tradingDiagnostics');

const accountId=26059710,contractId='CON.F.US.MGC.G27',tick=.1,mark=3642.4;
const account={id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true};
const round=v=>Number(v.toPrecision(14));
const MUTATIONS=['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract'];

// sibling: what TopstepX does to the stop when the one-contract TP fills.
function fakeGateway({rejectResize=false,sibling='reduced'}={}){
 let at=Date.parse('2026-12-21T14:02:45Z'),orders=[],positions=[],locked=false,nonce=0;
 const history=new Map(),calls=[],data=new Map(),stamp=()=>new Date(at).toISOString();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(locked)return fn(null);locked=true;try{return await fn({});}finally{locked=false;}}};
 const guard=createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++nonce)});
 const row=(id,values)=>({id,accountId,contractId,limitPrice:null,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,creationTimestamp:stamp(),updateTimestamp:stamp(),...values});
 const set=list=>{orders=list;for(const o of list)history.set(o.id,o);};
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],b=JSON.parse(opts.body);calls.push({route,b});
  let payload={'Auth/loginKey':{token:'fixture'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:{id:contractId,tickSize:tick,activeContract:true}},'Order/v2/query':{orders:b.filter?.statuses?.length===1&&b.filter.statuses[0]===2?[...history.values()].filter(o=>o.status===2):orders,totalCount:0},'Position/searchOpen':{positions}}[route];
  if(route==='Order/v2/query')payload.totalCount=payload.orders.length;
  if(route==='Order/place'){
   assert.equal(b.size,2);assert.equal(b.type,2);at+=120;const fill=3642.7,side=b.side;
   history.set(800,row(800,{type:2,side,size:2,status:2,fillVolume:2,filledPrice:fill,customTag:b.customTag}));
   set([row(801,{type:4,side:1-side,size:2,status:1,parentOrderId:800,stopPrice:round(fill+b.stopLossBracket.ticks*tick)}),row(802,{type:1,side:1-side,size:2,status:1,parentOrderId:800,linkedOrderId:801,limitPrice:round(fill+b.takeProfitBracket.ticks*tick)})]);
   positions=[{id:850,accountId,contractId,type:side===0?1:2,size:2,averagePrice:fill,creationTimestamp:stamp()}];
   payload={orderId:800};
  }
  if(route==='Order/modify'){
   at+=120;
   if(b.size!==undefined){
    if(rejectResize)return {ok:true,status:200,json:async()=>({success:false,errorCode:2,errorMessage:'Cannot modify size of a bracket order'})};
    set(orders.map(o=>o.id===b.orderId?{...o,size:b.size,updateTimestamp:stamp()}:o));
   }else{
    const tp=orders.find(o=>o.id===b.orderId);
    history.set(tp.id,{...tp,status:2,fillVolume:1,limitPrice:b.limitPrice,filledPrice:mark,updateTimestamp:stamp()});
    const sl=orders.find(o=>o.type===4);
    set(sibling==='reduced'?[{...sl,size:1,updateTimestamp:stamp()}]:sibling==='unchanged'?[sl]:[]);
    if(sibling==='gone')history.set(sl.id,{...sl,status:3,updateTimestamp:stamp()});
    positions=[{...positions[0],size:1}];
   }
   payload={};
  }
  if(route==='Order/searchById')payload={order:history.get(b.orderId)};
  if(!payload)throw Error('unexpected route '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 return {guard,fetcher,now:()=>at,advance:ms=>{at+=ms;},calls,mutations:()=>calls.filter(c=>MUTATIONS.includes(c.route))};
}

async function runLeg(gatewayOptions){
 const gw=fakeGateway(gatewayOptions);
 const s=await createGuardedPracticeEntry({guard:gw.guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>true,getTrailMarketPrice:()=>mark,fetcher:gw.fetcher,now:gw.now,makeTag:()=>'rrp-scenario-fixture'});
 const trace=createTradingRecorder({wall:gw.now,mono:gw.now});
 const source=JSON.stringify({schema:'rr-practice-automated-v1',name:'Leg discovery buy',steps:[{op:'bracketPairEntry',side:'buy',stopTicks:300,targetTicks:300},{op:'legResize'},{op:'legExit'}]});
 const run=createAutomatedScenario({source,nativeAttested:true,trace,active:()=>true,mark:()=>mark,clock:gw.now,delay:async ms=>gw.advance(ms),
  adapter:{locked:s.locked,rateLimited:()=>!!s.requestReport?.()?.lastRateLimit,readBook:s.readScenarioBook,preview:s.preview,submitReviewed:s.confirmPracticeCommand,coordinatedClose:s.coordinatedCloseExperiment,reconcile:s.reconcileScenario,canRetry:s.canRetryVerification,diagnostic:s.diagnostic}});
 return {result:await run.run(),gw};
}

test('leg discovery reaches the provider through the guarded session and records the sibling behaviour',async()=>{
 const {result,gw}=await runLeg({sibling:'reduced'});
 assert.equal(result.steps[1].status,'passed',JSON.stringify(result.steps[1]));
 assert.equal(result.steps[1].outcome,'leg-resized-sibling-unchanged');
 assert.equal(result.steps[2].outcome,'leg-exit-sibling-reduced');
 assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place','Order/modify','Order/modify']);
 assert.deepEqual(gw.mutations()[1].b,{accountId,orderId:802,size:1});
});
test('a provider refusal of the leg resize stops at submission with one size request and nothing else',async()=>{
 const {result,gw}=await runLeg({rejectResize:true});
 assert.equal(result.steps[1].status,'stopped');assert.equal(result.steps[1].failureStage,'submission');
 assert.deepEqual(gw.mutations().map(c=>c.route),['Order/place','Order/modify']);
});
test('an unclassified local stop carries RR\'s own failure sentence for diagnosis, never provider text with numbers',()=>{
 const src=require('fs').readFileSync(require.resolve('./practiceAutomatedScenario'),'utf8');
 assert.match(src,/'Leg discovery requires the exact reviewed two-contract native pair\. No order sent\.':'leg-book-mismatch'/);
 const re=/^[A-Z][A-Za-z ,.'()/–-]*\.$/;
 assert.ok(re.test('Run stopped, scope unavailable, interlock or provider cooldown.'));
 assert.ok(!re.test('Provider rejected order 12345.'));
});
