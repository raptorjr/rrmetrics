// Stream-first native entry verification (owner decision 2026-12-21).
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs');
const {preparePracticeCommand}=require('./projectxPracticeExecution');
const {captureOrderWatermark}=require('./practiceStreamReceipt');
const {nativeEntryStreamOnly}=require('./practiceStreamOnlyEntry');
const accountId=7,contractId='CON.F.US.MGC.G27',sentAt=100000,stamp=new Date(sentAt).toISOString();
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const scope={accountId,contractId,tickSize:.1,activeContract:true,accounts:[account]};
function pair(i,side){
 const parentId=10*i,sign=side===0?1:-1,filledPrice=3700+i*sign;
 const parent={accountId,contractId,id:parentId,type:2,side,size:1,status:2,fillVolume:1,filledPrice,customTag:'rrp-fixture-'+i,updateTimestamp:stamp};
 const base={accountId,contractId,parentOrderId:parentId,side:1-side,size:1,status:1,fillVolume:0,updateTimestamp:stamp};
 return {parent,stop:{...base,id:parentId+1,type:4,stopPrice:filledPrice-sign*20,linkedOrderId:null},target:{...base,id:parentId+2,type:1,limitPrice:filledPrice+sign*20,linkedOrderId:parentId+1}};
}
const book=(groups,side)=>({...scope,orders:groups.flatMap(g=>[g.stop,g.target]),positions:groups.length?[{accountId,contractId,id:99,type:side===0?1:2,size:groups.length,averagePrice:groups.reduce((n,g)=>n+g.parent.filledPrice,0)/groups.length}]:[]});
function fixture(side,count,{omitStopLink=true,omitTag=true,tweak}={}){
 const prior=count?[pair(1,side)]:[],added=pair(count+1,side),context=book(prior,side),state=book([...prior,added],side);
 const action={kind:'nativeUnitEntry',type:'market',quantity:1,side:side===0?'buy':'sell',...(count?{positionId:99}:{}),customTag:added.parent.customTag,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:200,targetTicks:200},nativeBracketConfirmed:true};
 const ack={command:preparePracticeCommand(action,context),context,sentAt,orderId:added.parent.id,acknowledged:true};
 const streamRow=o=>{const d={...o,side:o.side===0?'Buy':'Sell'};if(omitStopLink&&o.linkedOrderId===null&&o.parentOrderId!=null)delete d.linkedOrderId;if(omitTag)delete d.customTag;return d;};
 const receipts=[added.parent,added.stop,added.target].map((o,i)=>({id:o.id,accountId,contractId,status:o.status,seq:11+i,updatedAt:Date.parse(o.updateTimestamp),receivedAt:sentAt+200,details:streamRow(o)}));
 const before={mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation:{},orderBarrier:10,orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0,diagnostics:{rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0,counts:{position:4,account:8},subscribedAccountCount:1,lastRelayAt:sentAt}};
 let view={...before,orderBarrier:13,diagnostics:{...before.diagnostics,counts:{position:5,account:9}},snapshot:{accounts:[account],accountReceivedAt:sentAt,snapshots:[{accountId,receivedAt:sentAt,orderCoverage:'complete',orders:state.orders.map(streamRow),positions:state.positions.map(p=>({...p,side:p.type===1?'Long':'Short'}))}]},getOrderReceiptsAfter:()=>receipts};
 if(tweak)view=tweak(view);
 return {ack,view,watermark:captureOrderWatermark(before,ack),added};
}
const run=(f,extra={})=>nativeEntryStreamOnly({getView:()=>f.view,watermark:f.watermark,ack:f.ack,now:()=>sentAt+300,waitMs:0,...extra});
test('stream-first entry: exact receipts plus matching stream book verify the new pair without REST, both sides, first and added unit',async()=>{
 for(const side of [0,1])for(const count of [0,1]){
  const f=fixture(side,count),r=await run(f);
  assert.equal(r.status,'matched',side+'/'+count+' '+r.status);
  assert.equal(r.evidence.entry.id,f.added.parent.id);assert.equal(r.state.orders.length,2*(count+1));
  assert.equal(r.state.orders.find(o=>o.id===f.added.stop.id).linkedOrderId,null);
 }
});
test('stream-first entry refuses anything it cannot prove; the caller then reads REST',async()=>{
 const f0=fixture(0,0);
 // Authority off mid-check, missing events, a hidden extra order, a wrong position, a different tag.
 assert.equal(await run(f0,{active:()=>false}),null);
 assert.notEqual((await run(fixture(0,0,{tweak:v=>({...v,getOrderReceiptsAfter:()=>v.getOrderReceiptsAfter().slice(0,2)})}))).status,'matched');
 assert.notEqual((await run(fixture(0,0,{tweak:v=>({...v,snapshot:{...v.snapshot,snapshots:v.snapshot.snapshots.map(r=>({...r,orders:[...r.orders,{id:555,accountId,contractId,side:'Buy',type:1,status:1,size:1,limitPrice:3600,fillVolume:0,parentOrderId:null,linkedOrderId:null}]}))}})}))).status,'matched');
 assert.notEqual((await run(fixture(0,0,{tweak:v=>({...v,snapshot:{...v.snapshot,snapshots:v.snapshot.snapshots.map(r=>({...r,positions:r.positions.map(p=>({...p,size:2}))}))}})}))).status,'matched');
 const tagged=fixture(0,0,{omitTag:false,tweak:v=>({...v,getOrderReceiptsAfter:()=>v.getOrderReceiptsAfter().map(r=>r.id===10?{...r,details:{...r.details,customTag:'other'}}:r)})});
 assert.notEqual((await run(tagged))?.status,'matched');
 // Both child links missing: never inferred.
 const noLinks=fixture(0,0,{tweak:v=>({...v,getOrderReceiptsAfter:()=>v.getOrderReceiptsAfter().map(r=>{const d={...r.details};delete d.linkedOrderId;return {...r,details:d};})})});
 assert.notEqual((await run(noLinks))?.status,'matched');
 assert.ok(fs.readFileSync(require.resolve('./projectxPracticeExecution'),'utf8').includes("else if(isChain())streamCheck='chain'"));
});
test('the guarded scenario wrapper forwards how a step was verified',()=>{
 const src=fs.readFileSync(require.resolve('./projectxPracticeExecution'),'utf8');
 assert.ok(src.includes("{verificationSource:result.verificationSource}")&&src.includes("{streamCheck:result.streamCheck}"));
});
