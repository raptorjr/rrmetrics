import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planTopstepCsvApiReconciliation} from './TopstepCsvApiReconciliation';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {saveCsvTestAccount} from './CsvTestJournal';
import {previewTopstepCsvApiReconciliation} from './ProjectXJournalStatistics';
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


test('owner-scoped SQLite preview uses incremental mirror evidence and leaves reviews and source rows intact',()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  const addProfile=db.prepare('INSERT INTO profiles (id,email,password_hash) VALUES (?,?,?)');
  addProfile.run('owner','owner@example.invalid','fixture');
  addProfile.run('other','other@example.invalid','fixture');
  const addConnection=db.prepare("INSERT INTO broker_connections (id,owner,broker) VALUES (?,?,'projectx')");
  addConnection.run(binding.connectionId,'owner');
  addConnection.run('other-connection','other');
  const records=recognize(trades,adapters,config).records;
  const saved=saveCsvTestAccount(db,'owner',{...config,sourceAccount:account,records});
  const preview=(changes:Partial<typeof binding>={})=>previewTopstepCsvApiReconciliation(db,'owner',saved.id,{...binding,...changes});
  const addLeg=db.prepare(`INSERT INTO projectx_trade_legs
   (broker_connection_id,account_id,trade_id,contract_id,creation_timestamp,raw_json,updated_at) VALUES (?,?,?,?,?,?,?)`);
  const put=(connection:string,item:ProjectXTradeLeg)=>addLeg.run(connection,item.accountId,item.id,item.contractId,item.creationTimestamp,JSON.stringify(item),item.creationTimestamp);
  for(const item of legs.slice(0,3))put(binding.connectionId,item);
  for(const item of legs)put('other-connection',item);
  assert.equal(preview({connectionId:'other-connection'}).plan,null);
  assert.equal(preview({accountId:45}).plan,null);
  assert.throws(()=>previewTopstepCsvApiReconciliation(db,'other',saved.id,binding),/CSV test account not found/);
  assert.equal(preview().plan?.unresolved[0].reason,'api-history-incomplete');

  put(binding.connectionId,legs[3]);
  const positionKey='px:44:'+contractId+':1';
  db.prepare(`INSERT INTO projectx_trade_reviews
   (broker_connection_id,account_id,position_key,execution_fingerprint,revision,review_json,updated_at)
   VALUES (?,?,?,?,?,?,?)`).run(binding.connectionId,44,positionKey,'a'.repeat(64),2,JSON.stringify({notes:'Keep this review'}),'2025-02-04');
  const before = db.serialize();
  const result=preview();
  assert.equal(result.status,'available');
  assert.deepEqual(result.csvIssues,[]);
  assert.deepEqual(result.plan?.matches.map(match=>[match.positionKey,match.historicalCosts]),[[positionKey,{fees:3,commissions:1.5}]]);
  assert.deepEqual(preview(),result);
  assert.deepEqual(db.serialize(),before);
 }finally{db.close();}
});
