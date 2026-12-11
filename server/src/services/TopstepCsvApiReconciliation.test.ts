import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planTopstepCsvApiReconciliation} from './TopstepCsvApiReconciliation';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';

const {account,contract,trades,orders,opening,partial,closing} = require('../../../scripts/fixtures/topstep-csv.cjs');
const {recognize} = require('../../../client/utils/csvImportSandbox');
const {adapters,reconcileTestPositions} = require('../../../client/utils/topstepCsvAdapter');
const contractId = 'CON.F.US.MGC.H25';
const binding = {sourceAccount:account,connectionId:'fixture-connection',accountId:44,contractIds:new Map<string,string>([[contract,contractId]])};
const config = {tradesAccount:account,feeMode:'separate',costs:{[JSON.stringify([account,'MGC'])]:{fee:0.5,commission:0.25}}};
const leg = (id:number, time:string, side:number, price:number, size:number, profitAndLoss:number|null): ProjectXTradeLeg =>
 ({id,accountId:44,contractId,creationTimestamp:'2025-02-03T09:00:'+time+'Z',side,price,size,profitAndLoss,
  fees:null,commissions:null,voided:false,orderId:id,fillId:id});
const legs = [
 leg(1,'00.110',0,200,1,null),leg(2,'00.820',0,200,2,null),
 leg(3,'10.590',1,202,1,20),leg(4,'20.100',1,205,2,100),
];
const api = {connectionId:binding.connectionId,accountId:binding.accountId,legs};
const csvPositions = (csv:string) => reconcileTestPositions(recognize(csv,adapters,config).records,config).positions;
const reported = csvPositions(trades);
const estimated = csvPositions(orders(opening,partial,closing));
const plan = (positions = reported, snapshot = api) => planTopstepCsvApiReconciliation(positions,binding,snapshot);

test('CSV/API dry run matches second-level evidence, retains API identity and offers only reported costs',()=>{
 const first = plan();
 assert.equal(first.matches.length,1);
 assert.deepEqual(first.unresolved,[]);
 assert.deepEqual(first.matches[0].historicalCosts,{fees:3,commissions:1.5});
 assert.equal(first.matches[0].positionKey,'px:44:'+contractId+':1');
 assert.deepEqual(plan(),first);
 assert.equal(plan(estimated).matches[0].positionKey,first.matches[0].positionKey);
 assert.deepEqual(plan(estimated).matches[0].historicalCosts,{});
 const incremental = plan(reported,{...api,legs:legs.map((item,index)=>({...item,fees:index===0?1:null,commissions:0}))});
 assert.deepEqual(incremental.matches[0].historicalCosts,{});
 assert.deepEqual(incremental.matches[0].costReview,[
  {component:'fees',reason:'partial-api-cost'},
  {component:'commissions',reason:'different-reported-cost'},
 ]);
 assert.deepEqual(legs.map(item=>item.fees),[null,null,null,null]);
});

test('CSV/API dry run withholds conflicting, incomplete, ambiguous and unmapped history',()=>{
 assert.equal(plan(reported,{...api,legs:legs.map(item=>item.id===4?{...item,price:206}:item)}).unresolved[0].reason,'overlap-disagrees');
 assert.equal(plan(reported,{...api,legs:legs.map(item=>item.id===4?{...item,creationTimestamp:'2025-02-03T09:00:21.010Z'}:item)}).unresolved[0].reason,'overlap-disagrees');
 assert.equal(plan(reported,{...api,legs:legs.slice(0,3)}).unresolved[0].reason,'api-history-incomplete');
 assert.equal(plan(reported,{...api,legs:[legs[3]]}).unresolved[0].reason,'api-history-incomplete');
 assert.equal(plan(reported,{...api,legs:[]}).unresolved[0].reason,'no-api-evidence');
 assert.deepEqual(plan([...reported,...reported]).matches,[]);
 assert.deepEqual(plan([...reported,...reported]).unresolved.map(i=>i.reason),['ambiguous-overlap','ambiguous-overlap']);
 const ambiguous = plan(reported,{...api,legs:[...legs,leg(5,'20.400',0,208,1,null),leg(6,'21.400',1,209,1,10)]});
 assert.equal(ambiguous.unresolved[0].reason,'ambiguous-overlap');
 const unmapped = planTopstepCsvApiReconciliation(reported,{...binding,contractIds:new Map()},api);
 assert.equal(unmapped.unresolved[0].reason,'contract-unmapped');
 assert.throws(()=>plan(reported,{...api,connectionId:'other-fixture'}),/explicitly bound account/);
 assert.throws(()=>plan(reported,{...api,legs:[...legs,{...legs[0],accountId:99}]}),/explicitly bound account/);
 assert.throws(()=>plan(reported.map((position:any)=>({...position,account:'Different fixture'}))),/explicitly bound account/);
});
