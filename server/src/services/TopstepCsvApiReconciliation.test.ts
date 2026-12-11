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


import {importTopstep,topstepPreferences} from './TopstepJournal';
import {reconcileProjectXHistory,clearProjectXImport} from './ProjectXSync';

for(const first of ['csv','api']){
 test('durable Topstep '+first+' first: replay, binding, costs, cleanup and rollback',()=>{
  const db=new Database(':memory:');
  try{
   db.pragma('foreign_keys=ON');
   const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
   db.exec(schema);
   db.exec(schema);
   for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@example.invalid','fixture');
   const conn=binding.connectionId;
   const sync=(items:ProjectXTradeLeg[])=>reconcileProjectXHistory(db,'owner',conn,items,new Map([[44,'Friendly']]),{[contractId]:'MGC'},1,false,[44]);
   const records=recognize(trades,adapters,config).records;
   const body={sourceAccount:account,records,feeMode:'separate'};
   const save=(batch=body)=>{
    const preview=importTopstep(db,'owner',batch);
    return importTopstep(db,'owner',{...batch,token:preview.token},true);
   };
   const row=()=>db.prepare("SELECT * FROM trades WHERE user_id='owner'").get() as any;
   if(first==='csv')assert.equal(save().added,1);
   db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES(?,'owner','projectx')").run(conn);
   db.prepare("INSERT INTO projectx_connections(id,broker_connection_id,account_settings) VALUES('child',?,?)")
    .run(conn,JSON.stringify({44:{accountName:account,displayName:'Friendly'}}));
   if(first==='api')sync(legs);
   const original=row().id;
   db.prepare("UPDATE trades SET comments='Keep',screenshot='fixture' WHERE id=?").run(original);
   const key='px:44:'+contractId+':1';
   db.prepare(`INSERT INTO projectx_trade_reviews(broker_connection_id,account_id,position_key,execution_fingerprint,revision,review_json,updated_at)
     VALUES(?,44,?,?,1,'{"notes":"Keep"}','2025-02-04')`).run(conn,key,'a'.repeat(64));
   if(first==='csv'){sync(legs.slice(0,2));assert.equal(row().id,original);sync(legs.slice(2));}
   assert.equal(save().matched,1);
   assert.equal(save().added,0);
   sync([]);
   sync(legs);
   assert.equal((db.prepare('SELECT count(*) n FROM trades').get() as any).n,1);
   assert.equal(row().id,original);
   assert.equal(row().projectx_trade_id,'px:'+conn+':'+key);
   assert.equal(row().manual_pl,115.5);
   assert.equal(row().comments,'Keep');
   assert.equal(row().screenshot,'fixture');
   assert.equal((db.prepare('SELECT review_json FROM projectx_trade_reviews').get() as any).review_json,'{"notes":"Keep"}');
   assert.equal(topstepPreferences(db,'other').accounts.length,0);
   assert.equal(importTopstep(db,'other',body).accountId,null);
   const before=db.serialize();
   assert.throws(()=>clearProjectXImport(db,'owner',conn),/linked/);
   assert.throws(()=>save({...body,records:[{...records[0],gross:999}]}),/Changed source/);
   assert.throws(()=>importTopstep(db,'owner',{...body,token:'expired'},true),/Preview changed/);
   assert.throws(()=>sync([{...legs[0],price:199}]),/conflicting/);
   assert.deepEqual(db.serialize(),before);
   const later=records.map((r:any)=>({...r,id:r.id+'-later',entryTime:r.entryTime+86400000,exitTime:r.exitTime+86400000}));
   assert.equal(save({...body,records:later}).added,1);
   sync(legs);
   assert.equal((db.prepare('SELECT count(*) n FROM trades').get() as any).n,2);
  }finally{db.close();}
 });
}

test('a later unmatched close cannot duplicate a completed CSV-first round trip',()=>{
 const gap=leg(9,'45.000',1,300,1,5);
 const result=plan(reported,{...api,legs:[...legs,gap]});
 assert.equal(result.matches.length,1);
 assert.equal(result.unresolved.length,0);
});

test('API cost evidence, missing components, copy scaling and profile settings',()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@example.invalid','fixture');
  db.exec("INSERT INTO csv_provider_help VALUES('owner','topstepx')");
  assert.equal(topstepPreferences(db,'owner').acknowledged,true);
  assert.equal(topstepPreferences(db,'other').acknowledged,false);
  const add=(id:string)=> {
   db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES(?,'owner','projectx')").run(id);
   db.prepare('INSERT INTO projectx_connections(id,broker_connection_id,account_settings,copytrade_config) VALUES(?,?,?,?)')
    .run(id,id,JSON.stringify({44:{accountName:account}}),JSON.stringify({leadAccountId:44,multiplier:2}));
  };
  add('fixture');
  const sync=(input:ProjectXTradeLeg[])=>reconcileProjectXHistory(db,'owner','fixture',input,new Map([[44,account]]),{},2,false,[44]);
  const batch=(csv:string)=>({sourceAccount:account,records:recognize(csv,adapters,config).records,feeMode:'unknown'});
  const preview=(csv:string)=>importTopstep(db,'owner',batch(csv));
  const fills=orders(opening,partial,closing);
  sync(legs);
  assert.equal(preview(fills).positions,0);
  const estimatedPreview=importTopstep(db,'owner',{...batch(fills),costs:config.costs});
  assert.equal(estimatedPreview.estimated,1);
  assert.equal(estimatedPreview.net,231);
  sync(legs.map(l=>({...l,fees:0,commissions:0})));
  assert.equal(importTopstep(db,'owner',{...batch(fills),costs:config.costs}).net,240);
  sync(legs);
  assert.equal(preview(trades).settings.feeMode,'unknown');
  sync(legs.map(l=>({...l,fees:0.75,commissions:0.375})));
  assert.equal(preview(trades).settings.feeMode,'separate');
  assert.equal(preview(fills).net,231);
  assert.deepEqual(preview(fills).issues,[]);
  sync(legs.map(l=>({...l,fees:0.375,commissions:0.375})));
  const checked=preview(trades);
  assert.equal(checked.settings.feeMode,'inclusive');
  assert.equal(checked.net,234);
  importTopstep(db,'owner',{...batch(trades),token:checked.token},true);
  assert.equal(topstepPreferences(db,'owner').accounts[0].feeMode,'inclusive');
  sync([]);
  assert.equal((db.prepare('SELECT manual_pl FROM trades').get() as any).manual_pl,234);
  add('competing');
  assert.throws(()=>preview(trades),/ambiguous/);
 }finally{db.close();}
});

test('zero commissions make both fee interpretations equivalent',()=>{
 const rows=recognize(trades,adapters,config).records.map((r:any)=>({...r,commissions:0}));
 const result=reconcileTestPositions(rows,{feeMode:'unknown'});
 assert.deepEqual(result.issues,[]);
 assert.equal(result.positions[0].net,117);
});
