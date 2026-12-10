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
 t=at+60001;assert.equal(candidate.valid(),false);assert.equal(fast.candidate(next),null);
});
