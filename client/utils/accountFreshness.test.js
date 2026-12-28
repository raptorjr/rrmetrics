const {test}=require('node:test');
const assert=require('node:assert/strict');
const {accountMaxAgeMs,streamPollMs}=require('./accountFreshness');
const {createPracticeFastPreflight}=require('./practiceFastPreflight');
test('limits stay as they were unless a read is stream-backed',()=>{
 assert.equal(accountMaxAgeMs({},15000),15000);assert.equal(accountMaxAgeMs(null,30000),30000);
 assert.equal(accountMaxAgeMs({streamPollMs:30000},15000),35000);assert.equal(accountMaxAgeMs({streamPollMs:30000},40000),40000);
 for(const bad of [0,-1,'30000',Infinity,NaN,600000])assert.equal(streamPollMs({streamPollMs:bad}),null);
});
test('the order checks accept a 33 s old stream-backed read, but not an ordinary one',()=>{
 const accountId=7,contractId='CON.F.US.MNQ.H27',generation={},at=100000;
 const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
 const order={id:91,accountId,contractId,type:1,status:1,side:0,size:2,limitPrice:99,stopPrice:null,trailPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null};
 const context={accountId,contractId,activeContract:true,tickSize:.25,accounts:[account],orders:[order],positions:[]};
 const read=at-33000,row={accountId,receivedAt:read,orderCoverage:'complete',orders:[{...order,side:'Buy'}],positions:[]};
 const view=more=>({mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,snapshot:{accounts:[account],accountReceivedAt:read,snapshots:[row],...more},diagnostics:{lastRelayAt:at-100,counts:{account:0},subscribedAccountCount:1,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0});
 const action={kind:'modify',orderId:91,expectedSize:2,expectedPrice:99,quantity:3};
 const check=v=>{const f=createPracticeFastPreflight({getView:()=>v,now:()=>at});f.capture(context,at,v,v);return f.candidate(action);};
 assert.equal(check(view({})),null);assert.ok(check(view({streamPollMs:30000})));
});
