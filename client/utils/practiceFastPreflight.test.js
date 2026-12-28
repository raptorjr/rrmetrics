const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPracticeFastPreflight}=require('./practiceFastPreflight');
const accountId=7,contractId='CON.F.US.MNQ.H27',generation={};
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const order={id:91,accountId,contractId,type:1,status:1,side:0,size:2,limitPrice:99,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null};
const context={accountId,contractId,activeContract:true,tickSize:.25,accounts:[account],orders:[order],positions:[]};
const at=100000;
const row={accountId,receivedAt:at-100,orderCoverage:'complete',orders:[{...order,side:'Buy'}],positions:[]};
const view={mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,snapshot:{accounts:[account],accountReceivedAt:at-100,snapshots:[row]},diagnostics:{lastRelayAt:at-100,counts:{account:0},subscribedAccountCount:1,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0};
const action={kind:'modify',orderId:91,expectedSize:2,expectedPrice:99,quantity:3};
test('only a recent complete direct anchor matching the live generation and full account book can be reused',()=>{
 let t=at,v=view;
 const fast=createPracticeFastPreflight({getView:()=>v,now:()=>t});
 assert.equal(fast.candidate(action),null);
 fast.capture(context,t,view,view);
 const c=fast.candidate(action);assert.equal(c.context,context);assert.equal(c.valid(),true);
 for(const a of [{...action,expectedSize:1},{...action,expectedPrice:100},{kind:'close',positionId:1},{kind:'place',type:'market'},{kind:'cancel',orderId:91}])assert.equal(fast.candidate(a),null);
 for(const change of [{baselineReady:false},{unsafe:true},{generation:{}},{stale:true},{userStream:'disconnected'},{orderRejected:1},{diagnostics:{...view.diagnostics,counts:{account:1}}},{snapshot:{...view.snapshot,accounts:[{...account,canTrade:false}]}},{snapshot:{...view.snapshot,snapshots:[{...row,orders:[{...row.orders[0],size:3}]}]}}]){
  v={...view,...change};assert.equal(c.valid(),false);assert.equal(fast.candidate(action),null);
 }
 v=view;t+=15001;assert.equal(c.valid(),false);assert.equal(fast.candidate(action),null);assert.equal(fast.reason(),'direct anchor expired');
 t=at;fast.clear();assert.equal(fast.candidate(action),null);
});
test('anchor cannot span stream generation or account eligibility changes; flat entry only',()=>{
 const flat={...context,orders:[]},flatView={...view,snapshot:{...view.snapshot,snapshots:[{...row,orders:[]}]}};
 const f=createPracticeFastPreflight({getView:()=>flatView,now:()=>at});
 const place={kind:'place',type:'market',side:'buy',quantity:1};
 f.capture(flat,at,flatView,{...flatView,generation:{}});assert.equal(f.candidate(place),null);
 f.capture(flat,at,flatView,flatView);assert.ok(f.candidate(place));
 assert.equal(f.candidate({...place,positionId:2}),null);assert.equal(f.candidate({...place,brackets:{}}),null);
});

test('a fresh independently eligible background REST book can renew the stream fast path after the direct book expires',()=>{
 let t=at,v=view;
 const fast=createPracticeFastPreflight({getView:()=>v,now:()=>t});
 fast.capture(context,t,view,view);
 t+=20000;
 const updated={...row.orders[0],size:3,updatedAt:t-500};
 const fresh={accounts:[{...account,practiceEligible:true}],accountReceivedAt:t-100,snapshots:[{...row,receivedAt:t-100,orders:[updated]}]};
 v={...view,rawSnapshot:fresh,snapshot:fresh,baselineAccountEvents:2,baselinePollStartedAt:t-200,diagnostics:{...view.diagnostics,counts:{account:2},lastRelayAt:t-50}};
 const next={...action,expectedSize:3,quantity:4};
 const candidate=fast.candidate(next);
 assert.ok(candidate);assert.equal(candidate.source,'background-rest');assert.equal(candidate.context.orders[0].size,3);assert.equal(candidate.valid(),true);
 for(const patch of [{baselineAccountEvents:1},{baselinePollStartedAt:t-16000},{rawSnapshot:{...fresh,accounts:[{...account,practiceEligible:false}]}},{rawSnapshot:{...fresh,snapshots:[{...fresh.snapshots[0],orderCoverage:'open-only'}]}},{snapshot:{...fresh,snapshots:[{...fresh.snapshots[0],orders:[{...updated,size:4}]}]}},{generation:{}}]){
  const saved=v;v={...saved,...patch};assert.equal(candidate.valid(),false);assert.equal(fast.candidate(next),null);v=saved;
 }
 // While the server's stream is healthy its reads are 30 s apart, and the
 // background baseline may be that old; without the mark it may not.
 const streamed={...fresh,streamPollMs:30000},saved=v;
 v={...saved,rawSnapshot:streamed,snapshot:streamed,baselinePollStartedAt:t-30000};assert.equal(candidate.valid(),true);
 v={...v,baselinePollStartedAt:t-36000};assert.equal(candidate.valid(),false);
 v=saved;
 t=at+60001;assert.equal(candidate.valid(),false);assert.equal(fast.candidate(next),null);
});

test('reviewed native books require the same direct object, stable generation, complete stream and event barriers',()=>{
 let t=at,v;
 const native={...context,orders:[],positions:[]};
 const initial={...view,orderBarrier:3,diagnostics:{...view.diagnostics,counts:{account:0,position:0}},snapshot:{...view.snapshot,snapshots:[{...row,orders:[]}]}};
 v=initial;
 const fast=createPracticeFastPreflight({getView:()=>v,now:()=>t});
 fast.capture(native,t,v,v);const proof=fast.nativeReviewedCandidate(native);
 assert.ok(proof);assert.equal(proof.context,native);assert.equal(fast.nativeReviewedCandidate({...native}),null);
 for(const patch of [{orderBarrier:4},{generation:{}},{unsafe:true},{diagnostics:{...initial.diagnostics,counts:{account:0,position:1}}},{diagnostics:{...initial.diagnostics,counts:{account:1,position:0}}},{snapshot:{...initial.snapshot,snapshots:[{...row,orderCoverage:'open-only',orders:[]}]}},{snapshot:{...initial.snapshot,accounts:[{...account,canTrade:false}]}},{snapshot:{...initial.snapshot,snapshots:[row]}}]){
  v={...initial,...patch};assert.equal(proof.valid(),false);assert.equal(fast.nativeReviewedCandidate(native),null);
 }
 v=initial;t+=15001;assert.equal(proof.valid(),false);
 t=at;fast.capture(native,t,{...initial,orderBarrier:2},initial);assert.equal(fast.nativeReviewedCandidate(native),null);
 const position={id:77,accountId,contractId,type:1,size:1,averagePrice:100};
 const stop={...order,id:11,side:1,type:4,size:1,limitPrice:null,stopPrice:90,parentOrderId:10},target={...order,id:12,side:1,size:1,limitPrice:110,parentOrderId:10,linkedOrderId:11};
 const linked={...native,orders:[stop,target],positions:[position]};
 v={...initial,snapshot:{...initial.snapshot,snapshots:[{...row,orders:linked.orders.map(o=>({...o,side:'Sell'})),positions:[{...position,side:'Long'}]}]}};
 fast.capture(linked,t,v,v);assert.ok(fast.nativeReviewedCandidate(linked));
 v={...v,snapshot:{...v.snapshot,snapshots:[{...v.snapshot.snapshots[0],orders:[{...stop,side:'Sell',stopPrice:91},{...target,side:'Sell'}]}]}};
 assert.equal(fast.nativeReviewedCandidate(linked),null);
});

test('native anchor can corroborate an omitted null reciprocal link only from the exact stable direct pair',()=>{
 const pos={id:77,accountId,contractId,type:1,size:1,averagePrice:100};
 const stop={...order,id:11,side:1,type:4,size:1,limitPrice:null,stopPrice:90,parentOrderId:10,linkedOrderId:null};
 const target={...order,id:12,side:1,size:1,limitPrice:110,parentOrderId:10,linkedOrderId:11};
 const linked={...context,orders:[stop,target],positions:[pos]};
 const projectedStop={...stop,side:'Sell'};delete projectedStop.linkedOrderId;
 const projectedTarget={...target,side:'Sell'};
 const initial={...view,orderBarrier:8,diagnostics:{...view.diagnostics,counts:{account:1,position:1}},snapshot:{...view.snapshot,snapshots:[{...row,orders:[projectedStop,projectedTarget],positions:[{...pos,side:'Long'}]}]}};
 let v=initial;const reports=[];
 const fast=createPracticeFastPreflight({getView:()=>v,now:()=>at,observeNative:r=>reports.push(r)});
 fast.capture(linked,at,v,v);
 const proof=fast.nativeReviewedCandidate(linked);assert.ok(proof);assert.equal(proof.valid(),true);assert.equal(reports.at(-1).reason,'native-direct-null-link');
 assert.equal(require('./practiceFastPreflight').matchingView(v,linked,at),false,'ordinary comparison must still reject missing fields');
 for(const orders of [[{...projectedStop,linkedOrderId:999},projectedTarget],[projectedStop,{...projectedTarget,linkedOrderId:null}],[{...projectedStop,parentOrderId:undefined},projectedTarget],[{...projectedStop,fillVolume:null},projectedTarget],[{...projectedStop,stopPrice:91},projectedTarget],[projectedStop,{...projectedTarget,linkedOrderId:undefined}]]){
  v={...initial,snapshot:{...initial.snapshot,snapshots:[{...initial.snapshot.snapshots[0],orders}]}};
  assert.equal(proof.valid(),false);assert.equal(fast.nativeReviewedCandidate(linked),null);
 }
 v={...initial,orderBarrier:9};assert.equal(proof.valid(),false);assert.equal(reports.at(-1).reason,'native-order-event');
 v=initial;
 for(const change of [{linkedOrderId:12},{linkedOrderId:undefined}]){
  const changed={...linked,orders:[{...stop,...change},target]};fast.capture(changed,at,v,v);assert.equal(fast.nativeReviewedCandidate(changed),null);
 }
 fast.capture(linked,at,{...initial,orderBarrier:7},initial);assert.equal(fast.nativeReviewedCandidate(linked),null);assert.equal(reports.at(-1).reason,'native-events-during-read');
});


test('independently verified native post-fill book can refresh only eligibility with stable barriers, once',async()=>{
 const pos={id:77,accountId,contractId:'CON.F.US.MGC.G27',type:1,size:1,averagePrice:100};
 const stop={...order,id:11,contractId:pos.contractId,side:1,type:4,size:1,limitPrice:null,stopPrice:90,parentOrderId:10,linkedOrderId:null};
 const target={...order,id:12,contractId:pos.contractId,side:1,type:1,size:1,limitPrice:110,parentOrderId:10,linkedOrderId:11};
 const book={...context,contractId:pos.contractId,orders:[stop,target],positions:[pos]};
 const after={...view,orderBarrier:8,diagnostics:{...view.diagnostics,counts:{account:1,position:1}},snapshot:{...view.snapshot,snapshots:[{...row,orders:book.orders.map(o=>({...o,side:'Sell'})),positions:[{...pos,side:'Long'}]}]}};
 const before={...after,orderBarrier:5,diagnostics:{...after.diagnostics,counts:{account:0,position:0}}};
 for(const mode of ['matched','no-proof','wrong-object','generation','account-event','position-event','order-event','changed-book','expired','ineligible','duplicate','renamed','revoked-during-read','changed-during-read','clear-during-read']){
  let t=at,v=after,reads=0;const reports=[];
  const fast=createPracticeFastPreflight({getView:()=>v,now:()=>t,observeNative:r=>reports.push(r)});
  fast.capture(book,t,before,after);
  assert.equal(fast.nativeReviewedCandidate(book),null);
  if(mode!=='no-proof')fast.rememberVerified(book,t,after);
  if(mode==='generation')v={...after,generation:{}};
  if(mode==='account-event')v={...after,diagnostics:{...after.diagnostics,counts:{account:2,position:1}}};
  if(mode==='position-event')v={...after,diagnostics:{...after.diagnostics,counts:{account:1,position:2}}};
  if(mode==='order-event')v={...after,orderBarrier:9};
  if(mode==='changed-book')v={...after,snapshot:{...after.snapshot,snapshots:[{...after.snapshot.snapshots[0],orders:after.snapshot.snapshots[0].orders.slice(1)}]}};
  if(mode==='expired')t+=15001;
  const read=async()=>{reads++;if(mode==='revoked-during-read')v={...after,unsafe:true};if(mode==='changed-during-read')v={...after,orderBarrier:9};if(mode==='clear-during-read')fast.clear();return mode==='ineligible'?[{...account,canTrade:false}]:mode==='duplicate'?[account,account]:mode==='renamed'?[{...account,name:'PRACTICE-OTHER'}]:[account];};
  const candidate=await fast.refreshVerifiedAccount(mode==='wrong-object'?{...book}:book,read);
  assert.equal(!!candidate,mode==='matched',mode);
  assert.equal(reads,['matched','ineligible','duplicate','renamed','revoked-during-read','changed-during-read','clear-during-read'].includes(mode)?1:0,mode);
  if(candidate){
   assert.equal(candidate.context,book);assert.equal(candidate.valid(),true);
   assert.equal(reports.at(-1).reason,'native-account-refresh');
   assert.equal(await fast.refreshVerifiedAccount(book,read),null);
   for(const patch of [{generation:{}},{unsafe:true},{orderBarrier:9},{diagnostics:{...after.diagnostics,counts:{account:2,position:1}}},{diagnostics:{...after.diagnostics,counts:{account:1,position:2}}},{snapshot:{...after.snapshot,accounts:[{...account,canTrade:false}]}}]){
    v={...after,...patch};assert.equal(candidate.valid(),false);
   }
   v=after;t+=15001;assert.equal(candidate.valid(),false);
   t=at;fast.clear();assert.equal(candidate.valid(),false);
  }
 }
});
