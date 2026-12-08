import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initializeProjectXArchive,selectArchiveDelivery,setArchiveCollectionEnabled,archiveProgress,planArchiveWindow,listDueArchiveDeliveries} from '../db/projectx-candle-archive';
import {followSelectedArchiveRoots,discoverSelectedArchiveRoots,listDueArchiveDiscovery,DISCOVERY_INTERVAL} from './ProjectXArchiveDiscovery';
import type {ChartContract} from './ProjectXChartMirror';
import type {ArchivePermit} from './ProjectXArchiveCollector';
const at=Date.parse('2026-12-08T12:00Z'),day=86400000;
const old='CON.F.US.MGC.Z26',next='CON.F.US.MGC.G27',other='CON.F.US.MNQ.Z26',foreign='CON.F.OTHER.MGC.G27';
const contract=(id:string,activeContract=true,tickSize=.1):ChartContract=>({id,name:id,description:id,tickSize,tickValue:1,activeContract,symbolId:null});
function fixture(){const db=new Database(':memory:');initializeProjectXArchive(db);return db;}
test('fresh catalogue follows only previously selected roots, retains old candles and never infers a chart cutover',()=>{
 const db=fixture();try{
  assert.equal(followSelectedArchiveRoots(db,'owner','connection',[contract(next),contract(other)],at).enrolled,0);
  selectArchiveDelivery(db,'owner','connection',contract(old),at);
  assert.equal(followSelectedArchiveRoots(db,'owner','connection',[contract(old,false),contract(next),contract(other),contract(foreign)],at+60000).enrolled,1);
  assert.ok(archiveProgress(db,'owner','connection',next));
  assert.ok(archiveProgress(db,'owner','connection',old));
  assert.equal(archiveProgress(db,'owner','connection',other),null);
  assert.equal(archiveProgress(db,'owner','connection',foreign),null);
  assert.equal(archiveProgress(db,'other','connection',next),null);
  const ceiling=at+60000+7*day;
  assert.equal((db.prepare('SELECT forward_ceiling_ms FROM archive_delivery_ceiling').get() as {forward_ceiling_ms:number}).forward_ceiling_ms,ceiling);
  followSelectedArchiveRoots(db,'owner','connection',[contract(next)],at+day);
  assert.equal((db.prepare('SELECT forward_ceiling_ms FROM archive_delivery_ceiling').get() as {forward_ceiling_ms:number}).forward_ceiling_ms,ceiling);
  // Complete prior backfill and forward catch-up at the overlap ceiling.
  db.prepare('UPDATE selected_deliveries SET backfill_done=1,forward_until_ms=? WHERE contract_id=?').run(ceiling,old);
  assert.equal(planArchiveWindow(db,'owner','connection',old,ceiling+day),null);
  assert.equal(listDueArchiveDeliveries(db,ceiling+day).some(t=>t.contractId===old),false);
  assert.ok(planArchiveWindow(db,'owner','connection',next,ceiling+day));
  assert.equal((db.prepare('SELECT count(*) AS n FROM archive_root_observations').get() as {n:number}).n,1);
 }finally{db.close();}
});
test('ambiguous, incompatible, stale or paused metadata cannot change enrollment',()=>{
 const db=fixture();try{
  selectArchiveDelivery(db,'owner','connection',contract(old),at);
  assert.equal(followSelectedArchiveRoots(db,'owner','connection',[contract(old),contract(next)],at+60000).ambiguous,1);
  assert.equal(followSelectedArchiveRoots(db,'owner','connection',[contract(next,true,.25)],at+60000).ambiguous,1);
  setArchiveCollectionEnabled(db,'owner','connection',false);
  assert.equal(followSelectedArchiveRoots(db,'owner','connection',[contract(next)],at+60000).enrolled,0);
  setArchiveCollectionEnabled(db,'owner','connection',true);
  followSelectedArchiveRoots(db,'owner','connection',[contract(next)],at+120000);
  followSelectedArchiveRoots(db,'owner','connection',[contract(old)],at+60000);
  assert.equal((db.prepare('SELECT contract_id FROM archive_root_follow').get() as {contract_id:string}).contract_id,next);
  assert.equal((db.prepare('SELECT count(*) AS n FROM archive_root_observations').get() as {n:number}).n,1);
 }finally{db.close();}
});
test('discovery performs at most one metadata request per poll and uses persistent due times and authorization',async()=>{
 const db=fixture();try{
  let time=at,calls=0,releases=0,authorized=true;
  const acquire=async():Promise<ArchivePermit>=>({token:'fixture',authorized:async()=>authorized,release:()=>{releases++;},backoff:()=>{},rejectToken:()=>{}});
  const read=async()=>{calls++;return [contract(next),contract(other)];};
  assert.equal(await discoverSelectedArchiveRoots(db,acquire,read,()=>time),false);
  selectArchiveDelivery(db,'owner','connection',contract(old),time);
  assert.equal(await discoverSelectedArchiveRoots(db,acquire,read,()=>time),true);
  assert.equal(calls,1);assert.equal(releases,1);assert.equal(listDueArchiveDiscovery(db,time+60000).length,0);
  initializeProjectXArchive(db);
  time+=DISCOVERY_INTERVAL;assert.equal(listDueArchiveDiscovery(db,time).length,1);
  await discoverSelectedArchiveRoots(db,acquire,async()=>{authorized=false;return [contract('CON.F.US.MGC.J27')];},()=>time);
  assert.equal(archiveProgress(db,'owner','connection','CON.F.US.MGC.J27'),null);
  assert.equal(releases,2);
 }finally{db.close();}
});

test('newly selected market root wakes discovery without repeatedly resetting its schedule',async()=>{
 const db=fixture();try{
  let time=at,calls=0;
  const acquire=async():Promise<ArchivePermit>=>({token:'fixture',authorized:async()=>true,release:()=>{},backoff:()=>{},rejectToken:()=>{}});
  const read=async()=>{calls++;return [contract(next),contract(other),contract('CON.F.US.MES.Z26')];};
  selectArchiveDelivery(db,'owner','connection',contract(next),time);
  assert.equal(await discoverSelectedArchiveRoots(db,acquire,read,()=>time),true);
  assert.equal(calls,1);
  time+=60000;
  selectArchiveDelivery(db,'owner','connection',contract(next),time);
  assert.equal(listDueArchiveDiscovery(db,time).length,0);
  selectArchiveDelivery(db,'owner','connection',contract(other),time);
  selectArchiveDelivery(db,'owner','connection',contract('CON.F.US.MES.Z26'),time);
  assert.equal(listDueArchiveDiscovery(db,time).length,1);
  assert.equal(await discoverSelectedArchiveRoots(db,acquire,read,()=>time),true);
  assert.equal(calls,2);
  assert.equal((db.prepare('SELECT count(*) AS n FROM archive_root_follow').get() as {n:number}).n,3);
  assert.equal(listDueArchiveDiscovery(db,time+60000).length,0);
 }finally{db.close();}
});
