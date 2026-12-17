const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createScopedNativeBaseline}=require('./practiceDirectBaseline');
const {createPracticeFastPreflight}=require('./practiceFastPreflight');
const at=100000,accountId=7,contractId='CON.F.US.MGC.G27',generation={};
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true,practiceEligible:true};
const flat={accountId,contractId,activeContract:true,tickSize:.1,accounts:[account],orders:[],positions:[]};
const position={id:77,accountId,contractId,type:1,size:1,averagePrice:100};
const stop={id:11,accountId,contractId,side:1,type:4,size:1,status:1,limitPrice:null,stopPrice:90,trailPrice:null,fillVolume:0,parentOrderId:10,linkedOrderId:null};
const target={...stop,id:12,type:1,limitPrice:110,stopPrice:null,linkedOrderId:11};
const protectedBook={...flat,orders:[stop,target],positions:[position]};
function fixture(book=flat){
 return {mode:'websocket',userStream:'User WebSocket connected',stale:true,baselineReady:false,managedCurrent:true,unsafe:false,generation,orderBarrier:3,snapshot:{accounts:[account],accountReceivedAt:at-100,snapshots:[{accountId,receivedAt:at-100,orderCoverage:'complete',orders:book.orders.map(o=>({...o,side:'Sell'})),positions:book.positions.map(p=>({...p,side:'Long'}))}]},diagnostics:{lastRelayAt:at-100,counts:{account:0,position:0},subscribedAccountCount:1,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0};
}
test('local native baseline reuses stable independent flat and protected account books, without changing the original view',()=>{
 for(const book of [flat,protectedBook]){
  const original=fixture(book),reports=[];
  const baseline=createScopedNativeBaseline({accountId,contractId,now:()=>at,observe:r=>reports.push(r)});
  const pair=baseline.capture(book,at-200,original,original);
  assert.ok(pair);assert.equal(original.baselineReady,false);assert.equal(original.stale,true);
  assert.equal(pair.after.snapshot,original.snapshot);assert.equal(pair.after.rawSnapshot,null);
  assert.equal(baseline.view(original).baselineReady,true);assert.equal(reports.length,1);
  const fast=createPracticeFastPreflight({getView:()=>baseline.view(original),now:()=>at});
  fast.capture(book,at-200,pair.before,pair.after);
  assert.ok(fast.nativeReviewedCandidate(book)?.valid());
 }
});
test('local proof fails closed on changed fences, scope, eligibility, missing coverage, ambiguity, or mismatch',()=>{
 const original=fixture();
 const variants=[{generation:{}},{managedCurrent:false},{unsafe:true},{userStream:'disconnected'},{orderBarrier:4},{orderRejected:1},{positionConflicts:1},{diagnostics:{...original.diagnostics,counts:{account:1,position:0}}},{diagnostics:{...original.diagnostics,counts:{account:0,position:1}}},{diagnostics:{...original.diagnostics,lastRelayAt:at-11000}},{diagnostics:{...original.diagnostics,subscribedAccountCount:2}},{snapshot:{...original.snapshot,accounts:[{...account,practiceEligible:false}]}},{snapshot:{...original.snapshot,accounts:[account,account]}},{snapshot:{...original.snapshot,snapshots:[]}},{snapshot:{...original.snapshot,snapshots:[original.snapshot.snapshots[0],original.snapshot.snapshots[0]]}},{snapshot:{...original.snapshot,snapshots:[{...original.snapshot.snapshots[0],orderCoverage:'open-only'}]}}, {snapshot:fixture(protectedBook).snapshot}];
 for(const patch of variants){
  const baseline=createScopedNativeBaseline({accountId,contractId,now:()=>at});
  assert.equal(baseline.capture(flat,at-200,original,{...original,...patch}),null,JSON.stringify(patch));
  assert.equal(baseline.view(original),original);
 }
 for(const book of [{...flat,contractId:'CON.F.US.MNQ.G27'},{...flat,accountId:8},{...flat,accounts:[{...account,simulated:false}]},{...flat,positions:[{...position,contractId:'OTHER'}]}]){
  const baseline=createScopedNativeBaseline({accountId,contractId,now:()=>at});
  assert.equal(baseline.capture(book,at-200,original,original),null);
 }
});
test('scope expires and cannot revive after a generation change or revocation; existing proof survives only an unstable read for receipt corroboration',()=>{
 let t=at;const v=fixture(),baseline=createScopedNativeBaseline({accountId,contractId,now:()=>t});
 assert.ok(baseline.capture(flat,at-100,v,v));
 const changed={...v,orderBarrier:4};
 assert.equal(baseline.capture(flat,at-50,v,changed),null);
 assert.equal(baseline.view(changed).baselineReady,true);
 const revoked={...v,managedCurrent:false};assert.equal(baseline.view(revoked),revoked);assert.equal(baseline.view(v),v);
 assert.ok(baseline.capture(flat,at-100,v,v));const replacement={...v,generation:{}};assert.equal(baseline.view(replacement),replacement);assert.equal(baseline.view(v),v);
 assert.ok(baseline.capture(flat,at-100,v,v));t+=15001;assert.equal(baseline.view(v),v);
 t=at;assert.ok(baseline.capture(flat,at-100,v,v));const scheduled={...v,baselineReady:true,stale:false};assert.equal(baseline.view(scheduled),scheduled);assert.equal(baseline.view(v),v);
});
