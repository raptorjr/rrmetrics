const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createGuardedPracticeEntry}=require('./projectxPracticeExecution');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
const {defaultConfirmations}=require('./practiceConfirmationPreferences');
const accountId=17,contractId='CON.F.US.MGC.G27',id=42;
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const exactContract={id:contractId,tickSize:.1,activeContract:true};
const prefs={...defaultConfirmations(),pending:false,modify:false,cancel:false};
const place={kind:'place',side:'buy',type:'limit',quantity:2,price:3780.1};
function fixture(){
 let at=Date.parse('2026-12-09T13:00:00Z'),generation={},order=null,terminal=null,receipt=null,seq=0,auths=0,nonce=0,lock=false,hold=null,authHook=null,loseCancel=false,badEvidence=false;
 const calls=[],data=new Map();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(lock)return fn(null);lock=true;try{return await fn({});}finally{lock=false;}}};
 const guard=()=>createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++nonce)});
 const g=guard();
 const display=o=>({...o,side:o.side===0?'Buy':'Sell',updatedAt:Date.parse(o.updateTimestamp)});
 function event(o){receipt={accountId,contractId,id,status:o.status,seq:++seq,receivedAt:at,updatedAt:at,details:display(o)};}
 function view(){return {mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,orderBarrier:seq,getOrderReceipt:(a,o)=>a===accountId&&o===id?receipt:null,snapshot:{accounts:[{...account,practiceEligible:true}],accountReceivedAt:at-100,snapshots:[{accountId,receivedAt:at-100,orderCoverage:'complete',orders:order?[display(order)]:[],positions:[]}]},diagnostics:{lastRelayAt:at,counts:{account:0,position:0,order:seq,trade:0},subscribedAccountCount:1,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0};}
 const mutation=()=>calls.filter(x=>['Order/place','Order/modify','Order/cancel'].includes(x));
 const respond=payload=>({ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})});
 function cancelExternally(){
  at+=25;terminal={...order,status:3,updateTimestamp:new Date(at).toISOString()};order=null;event(terminal);
 }
 const fetcher=async(url,options)=>{
  const route=url.split('/api/')[1],b=JSON.parse(options.body);calls.push(route);
  let payload={'Auth/loginKey':{token:'fixture-secret'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:order?[{...order}]:[],totalCount:order?1:0},'Position/searchOpen':{positions:[]}}[route];
  if(route==='Order/place'){
   assert.equal(lock,true);at+=100;order={id,accountId,contractId,type:b.type,side:b.side,status:1,size:b.size,limitPrice:b.limitPrice,stopPrice:b.stopPrice,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,customTag:b.customTag,updateTimestamp:new Date(at).toISOString()};event(order);payload={orderId:id};
  }
  if(route==='Order/modify'){
   assert.equal(lock,true);at+=100;order={...order,...(b.size!==undefined?{size:b.size}:{}),...(b.limitPrice!==undefined?{limitPrice:b.limitPrice}:{}),updateTimestamp:new Date(at).toISOString()};event(order);payload={};
  }
  if(route==='Order/cancel'){
   assert.equal(lock,true);if(loseCancel)throw Error('lost response');cancelExternally();payload={};
  }
  if(route==='Order/searchById'){
   payload={order:{...(order??terminal),...(badEvidence?{limitPrice:3770.1}:{})}};
   if(hold){const paused=hold;hold=null;paused.started();await paused.wait;}
  }
  if(!payload)throw Error('unexpected fixture route '+route);
  return respond(payload);
 };
 const open=(guard=g,signal=new AbortController().signal)=>createGuardedPracticeEntry({guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal,isReady:()=>true,authorizeMutation:async()=>{auths++;await authHook?.();return true;},getFastView:view,fetcher,now:()=>at,makeTag:()=> 'rrp-chain-fixture'});
 function pauseEvidence(){
  let start,release;
  const started=new Promise(r=>{start=r;});const wait=new Promise(r=>{release=r;});hold={started:start,wait};
  return {started,release};
 }
 const modify=(price,quantity)=>({kind:'modify',orderId:id,expectedPrice:order.limitPrice,expectedSize:order.size,...(price===undefined?{}:{price}),...(quantity===undefined?{}:{quantity})});
 const cancel=()=>({kind:'cancel',orderId:id,expectedPrice:order.limitPrice,expectedSize:order.size});
 return {g,guard,open,calls,mutation,pauseEvidence,modify,cancel,cancelExternally,auths:()=>auths,changeGeneration:()=>{generation={};},missingLink:()=>{delete receipt.details.linkedOrderId;},onAuth:f=>{authHook=f;},loseCancel:()=>{loseCancel=true;},badEvidence:()=>{badEvidence=true;}};
}
test('place, price change, quantity change and cancel continue across a deliberately slow earlier REST verification; stale read cannot clear the chain',async()=>{
 const f=fixture(),s=await f.open();
 await s.submitDirect(place,()=>prefs);
 const hold=f.pauseEvidence(),verification=s.reconcile();await hold.started;
 assert.equal(s.canContinue(),true);
 const modify=f.modify(3780.2);
 assert.equal(s.canContinue({...modify,expectedPrice:3780.3}),false);
 assert.equal(s.canContinue({kind:'close',positionId:99}),false);
 assert.equal(s.canContinue({kind:'place',type:'limit'}),false);
 const start=f.calls.length;
 const price=await s.submitDirect(modify,()=>prefs);
 assert.equal(price.preflightSource,'websocket-chain');
 // CPU-side validation time is real measured wall time, not a zero-cost
 // guarantee. Exact route assertions below prove there are no preflight reads.
 assert.ok(Number.isFinite(price.timings.stateMs)&&price.timings.stateMs>=0);
 assert.equal(f.g.recoveries().length,2);assert.equal(s.reconcile(),verification);
 const size=await s.submitDirect(f.modify(undefined,3),()=>prefs);
 assert.equal(size.preflightSource,'websocket-chain');
 assert.equal(f.g.recoveries().length,3);
 const cancel=await s.submitDirect(f.cancel(),()=>prefs);
 assert.equal(cancel.preflightSource,'websocket-chain');
 assert.equal(f.g.recoveries().length,4);assert.equal(s.canContinue(),false);
 assert.deepEqual(f.calls.slice(start),['Order/modify','Order/modify','Order/cancel']);
 assert.equal(f.g.blocked(),true);
 hold.release();
 assert.deepEqual(await verification,{outcome:'cancelled',locked:false});
 assert.equal(f.g.blocked(),false);assert.equal(f.auths(),4);
 assert.deepEqual(f.mutation(),['Order/place','Order/modify','Order/modify','Order/cancel']);
 assert.equal(f.calls.filter(x=>x==='Order/searchById').length,2);
});
test('missing explicit linkage or a generation change during authorization cannot append or send a continuation',async()=>{
 for(const mode of ['missing','generation']){
  const f=fixture(),s=await f.open();
  await s.submitDirect(place,()=>prefs);
  const hold=f.pauseEvidence(),verification=s.reconcile();await hold.started;
  if(mode==='missing'){f.missingLink();assert.equal(s.canContinue(),false);}
  else {assert.equal(s.canContinue(),true);f.onAuth(()=>f.changeGeneration());}
  await assert.rejects(async()=>s.submitDirect(f.modify(3780.2),()=>prefs));
  assert.equal(f.g.recoveries().length,1);assert.deepEqual(f.mutation(),['Order/place']);
  hold.release();assert.deepEqual(await verification,{outcome:'working',locked:false});
 }
});
test('interrupted multi-action chain can be adopted and verified from exact final REST evidence without replay',async()=>{
 const f=fixture(),controller=new AbortController(),s=await f.open(f.g,controller.signal);
 await s.submitDirect(place,()=>prefs);
 const hold=f.pauseEvidence(),verification=s.reconcile();await hold.started;
 await s.submitDirect(f.modify(3780.2),()=>prefs);
 assert.equal(f.g.recoveries().length,2);
 const stopped=assert.rejects(verification);
 controller.abort();hold.release();await stopped;
 const other=f.guard(),restored=await f.open(other);
 assert.equal(restored.recoveryOnly,true);
 assert.equal(restored.canContinue(),false);
 await assert.rejects(async()=>restored.submitDirect(f.cancel(),()=>prefs));
 assert.deepEqual(await restored.reconcile(),{outcome:'modified',locked:false});
 assert.equal(other.blocked(),false);
 assert.deepEqual(f.mutation(),['Order/place','Order/modify']);
});
test('ambiguous chained cancellation remains durable and requires explicit verified flat recovery; no mutation replay',async()=>{
 const f=fixture(),s=await f.open();
 await s.submitDirect(place,()=>prefs);
 const hold=f.pauseEvidence(),verification=s.reconcile();await hold.started;
 f.loseCancel();
 await assert.rejects(s.submitDirect(f.cancel(),()=>prefs),/outcome unknown/);
 assert.equal(f.g.recoveries().length,2);assert.equal(f.g.recovery().record.acknowledged,false);
 assert.equal(s.canContinue(),false);
 hold.release();assert.deepEqual(await verification,{outcome:null,locked:true});
 const other=f.guard(),restored=await f.open(other);
 assert.equal(restored.recoveryOnly,true);
 await assert.rejects(restored.reviewFlatRecovery(),/not verified flat/);
 f.cancelExternally();
 assert.equal(await restored.reviewFlatRecovery(),true);
 assert.equal(await restored.confirmFlatRecovery(),true);
 assert.equal(other.blocked(),false);
 assert.deepEqual(f.mutation(),['Order/place','Order/cancel']);
});

test('a current REST discrepancy observed during successor authorization stops that successor before durable append and send',async()=>{
 const f=fixture(),s=await f.open();
 await s.submitDirect(place,()=>prefs);
 f.badEvidence();
 const hold=f.pauseEvidence(),verification=s.reconcile();await hold.started;
 let started,finish;
 const waiting=new Promise(r=>{started=r;}),authorization=new Promise(r=>{finish=r;});
 f.onAuth(()=>{started();return authorization;});
 const next=s.submitDirect(f.modify(3780.2),()=>prefs),denied=assert.rejects(next,/No order sent/);
 await waiting;
 hold.release();
 // Observe completion of the verification read wave and fallback without
 // letting the pending authorization resolve until the mismatch is known.
 const end=Date.now()+2000;
 while(f.calls.filter(r=>r==='Order/v2/query').length<3&&Date.now()<end)await new Promise(r=>setImmediate(r));
 assert.ok(f.calls.filter(r=>r==='Order/v2/query').length>=3);
 finish();await denied;
 assert.equal(f.g.recoveries().length,1);
 assert.deepEqual(f.mutation(),['Order/place']);
 assert.deepEqual(await verification,{outcome:null,locked:true});
});
