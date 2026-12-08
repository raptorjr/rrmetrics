import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {projectXMarketKey,observeProjectXContracts,readProjectXContracts,appendProjectXRollMap,readProjectXRollMap,inspectMgcRegistry,registerSampleVerifiedMgcMap,readMgcLiveMap,registerSampleVerifiedMnqMap,inspectMnqRegistry,readVerifiedProjectXLiveMap} from '../db/projectx-market-registry';
const market='CON.F.US.MGC',a=market+'.Q26',b=market+'.Z26';
const fixture=()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
 db.exec(schema);db.exec(schema); // existing installation, repeated startup
 db.exec("INSERT INTO profiles(id,email,password_hash) VALUES('a','a@test.invalid','fixture'),('b','b@test.invalid','fixture'); INSERT INTO broker_connections(id,owner,broker) VALUES('one','a','projectx'),('two','b','projectx');");
 return db;
};
const obs=(id:string,activeContract:boolean,tickSize=.1)=>({id,name:id,activeContract,tickSize,tickValue:1});
test('catalogue refresh retains disappeared contracts and never invents inactive status',()=>{
 const db=fixture();
 try{
  assert.equal(projectXMarketKey(a),market);assert.equal(projectXMarketKey(market),null);
  observeProjectXContracts(db,'a','one',[obs(a,true)],'catalogue',100);
  observeProjectXContracts(db,'a','one',[obs(b,true)],'catalogue',200);
  observeProjectXContracts(db,'a','one',[obs(a,false)],'exact-lookup',300);
  observeProjectXContracts(db,'a','one',[obs(a,true)],'catalogue',150);
  const rows=readProjectXContracts(db,'a','one',market) as {contract_id:string;last_active:number;first_seen_ms:number;last_seen_ms:number}[];
  assert.deepEqual(rows.map(r=>[r.contract_id,r.last_active,r.first_seen_ms,r.last_seen_ms]),[[a,0,100,300],[b,1,200,200]]);
  assert.throws(()=>readProjectXContracts(db,'b','one',market));assert.deepEqual(readProjectXContracts(db,'b','two',market),[]);
  assert.throws(()=>observeProjectXContracts(db,'b','one',[obs(b,true)],'catalogue',400));
 }finally{db.close();}
});
test('versioned roll map preserves immutable evidence, rejects missing or incompatible delivery, and cascades on connection deletion',()=>{
 const db=fixture();
 try{
  observeProjectXContracts(db,'a','one',[obs(a,false),obs(b,true)],'catalogue',100);
  const map={marketKey:market,evidence:'sample-verified' as const,tickSize:.1,segments:[{contractId:a,firstTradingDate:'2026-06-01',firstHourUtc:'2026-05-31T22:00:00.000Z',adjustmentTicks:594},{contractId:b,firstTradingDate:'2026-07-29',firstHourUtc:'2026-07-28T22:00:00.000Z',adjustmentTicks:0}]};
  assert.equal(appendProjectXRollMap(db,'a','one',map,200),1);
  assert.equal(appendProjectXRollMap(db,'a','one',{...map,evidence:'candidate',segments:[{...map.segments[0],adjustmentTicks:600},map.segments[1]]},300),2);
  assert.equal((readProjectXRollMap(db,'a','one',market,1)?.segments[0] as {adjustment_ticks:number}).adjustment_ticks,594);
  assert.throws(()=>appendProjectXRollMap(db,'a','one',{...map,tickSize:.25}));
  assert.throws(()=>appendProjectXRollMap(db,'a','one',{...map,segments:[map.segments[1],map.segments[0]]}));
  assert.throws(()=>appendProjectXRollMap(db,'a','one',{...map,segments:[{...map.segments[0],contractId:market+'.G27'},map.segments[1]]}));
  assert.throws(()=>readProjectXRollMap(db,'b','one',market,1));
  db.prepare('DELETE FROM broker_connections WHERE id=?').run('one');
  assert.equal((db.prepare('SELECT count(*) AS n FROM projectx_roll_map_versions').get() as {n:number}).n,0);
  assert.equal((db.prepare('SELECT count(*) AS n FROM projectx_roll_map_segments').get() as {n:number}).n,0);
 }finally{db.close();}
});


test('fixed MGC evidence requires observed compatible contracts, is bounded and idempotent, and stays owner scoped',()=>{
 const db=fixture();
 try{
  const g=market+'.G27',v=market+'.V26';
  observeProjectXContracts(db,'a','one',[obs(a,false),obs(b,false),obs(v,false)],'exact-lookup',100);
  assert.equal(registerSampleVerifiedMgcMap(db,'a','one',200).status,'missing-compatible-contracts');
  observeProjectXContracts(db,'a','one',[obs(g,true,.25)],'catalogue',200);
  assert.equal(registerSampleVerifiedMgcMap(db,'a','one',300).status,'missing-compatible-contracts');
  observeProjectXContracts(db,'a','one',[obs(g,true)],'exact-lookup',400);
  const result=registerSampleVerifiedMgcMap(db,'a','one',500);
  assert.equal(result.status,'recorded');assert.equal(result.evidence?.version,1);
  assert.equal(result.evidence?.end_trading_date_exclusive,'2026-12-01');
  assert.equal(result.evidence?.end_hour_utc_exclusive,'2026-11-30T23:00:00.000Z');
  assert.deepEqual(result.map?.segments.map(s=>(s as {adjustment_ticks:number}).adjustment_ticks),[883,289,0]);
  assert.equal(result.counts.total,4);assert.equal(result.chartActivation,false);assert.equal(result.candleArchiveEnabled,false);
  assert.equal(registerSampleVerifiedMgcMap(db,'a','one',600).status,'already-recorded');
  assert.equal(inspectMgcRegistry(db,'a','one').evidence?.version,1);
  assert.equal(inspectMgcRegistry(db,'b','two').map,null);
  assert.throws(()=>registerSampleVerifiedMgcMap(db,'b','one'));
  db.prepare('DELETE FROM broker_connections WHERE id=?').run('one');
  assert.equal((db.prepare('SELECT count(*) AS n FROM projectx_roll_map_evidence').get() as {n:number}).n,0);
 }finally{db.close();}
});


test('continuous map is exposed only for the independently verified version and matching active zero-offset delivery',()=>{
 const db=fixture();
 try{
  const g=market+'.G27';
  observeProjectXContracts(db,'a','one',[obs(a,false),obs(b,false),obs(g,true)],'exact-lookup',100);
  assert.equal(readMgcLiveMap(db,'a','one',obs(g,true)),null);
  registerSampleVerifiedMgcMap(db,'a','one',200);
  assert.equal(readMgcLiveMap(db,'a','one',obs(g,true))?.version,1);
  assert.equal(readMgcLiveMap(db,'a','one',obs(g,false)),null);
  assert.equal(readMgcLiveMap(db,'a','one',obs(market+'.J27',true)),null);
  assert.equal(readMgcLiveMap(db,'a','one',obs(g,true,.25)),null);
  assert.equal(readMgcLiveMap(db,'b','two',obs(g,true)),null);
  assert.throws(()=>readMgcLiveMap(db,'b','one',obs(g,true)));
 }finally{db.close();}
});

test('explicit MNQ registration uses only the independently supported June map; March and future anchors stay excluded',()=>{
 const db=fixture(),root='CON.F.US.MNQ',h=root+'.H26',m=root+'.M26',u=root+'.U26',z=root+'.Z26',next=root+'.H27';
 try{
  observeProjectXContracts(db,'a','one',[obs(h,false,.25),obs(m,false,.25),obs(u,false,.25)],'exact-lookup',100);
  assert.equal(registerSampleVerifiedMnqMap(db,'a','one',200).status,'missing-compatible-contracts');
  observeProjectXContracts(db,'a','one',[obs(z,true,.25),obs(next,false,.25)],'exact-lookup',300);
  assert.equal(readVerifiedProjectXLiveMap(db,'a','one',obs(z,true,.25)),null);
  const r=registerSampleVerifiedMnqMap(db,'a','one',400);
  assert.equal(r.status,'recorded');assert.equal(r.evidence?.end_trading_date_exclusive,'2026-12-08');
  const map=readVerifiedProjectXLiveMap(db,'a','one',obs(z,true,.25));
  assert.equal(map?.firstTradingDate,'2026-06-01');assert.deepEqual(map?.segments.map(s=>s.contractId),[m,u,z]);
  assert.deepEqual(map?.segments.map(s=>s.adjustmentTicks),[2350,1177,0]);
  assert.equal(registerSampleVerifiedMnqMap(db,'a','one',500).status,'already-recorded');
  assert.equal(readVerifiedProjectXLiveMap(db,'a','one',obs(z,false,.25)),null);
  assert.equal(readVerifiedProjectXLiveMap(db,'a','one',obs(next,true,.25)),null);
  assert.equal(readVerifiedProjectXLiveMap(db,'b','two',obs(z,true,.25)),null);
  assert.throws(()=>registerSampleVerifiedMnqMap(db,'b','one'));
  assert.equal(inspectMnqRegistry(db,'a','one').evidence?.version,1);
  // An unrelated candidate version must not override the immutable approved version.
  assert.equal(appendProjectXRollMap(db,'a','one',{marketKey:root,evidence:'candidate',tickSize:.25,segments:[{contractId:h,firstTradingDate:'2026-03-01',firstHourUtc:'2026-03-01T23:00:00.000Z',adjustmentTicks:3207},...map!.segments]},600),2);
  assert.equal(readVerifiedProjectXLiveMap(db,'a','one',obs(z,true,.25))?.version,1);
  assert.equal(readVerifiedProjectXLiveMap(db,'a','one',obs(h,true,.25)),null);
 }finally{db.close();}
});
