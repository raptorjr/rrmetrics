import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initializeProjectXArchive,selectArchiveDelivery,setArchiveCollectionEnabled,archiveProgress,readArchivedCandles,listDueArchiveDeliveries,type ArchiveTarget} from '../db/projectx-candle-archive';
import {createPersistentArchiveCollector,type ArchivePermit} from './ProjectXArchiveCollector';
import {MirrorError} from './ProjectXAccountMirror';
const g='CON.F.US.MGC.G27',n='CON.F.US.MNQ.Z26',at=Date.parse('2026-12-08T12:00Z');
function fixture(){
 const db=new Database(':memory:');initializeProjectXArchive(db);
 let time=at,allowed=true,authorized=true,releases=0,backoffs:number[]=[],rejections=0;
 const calls:ArchiveTarget[]=[];
 const select=(id:string,owner='owner',connection='connection')=>selectArchiveDelivery(db,owner,connection,{id,name:id,tickSize:.1},at);
 const permit=():ArchivePermit=>({token:'fixture-only',authorized:async()=>authorized,release:()=>{releases++;},backoff:ms=>backoffs.push(ms),rejectToken:()=>{rejections++;}});
 let read:Parameters<typeof createPersistentArchiveCollector>[0]['read']=async(_token,target,w)=>({contractId:target.contractId,timeframe:'1m',requestedFrom:w.start,requestedUntil:w.end,receivedAt:time,sourceLimitReached:false,bars:[{time:w.start/1000,open:100,high:101,low:99,close:100,volume:2}]});
 const collector=createPersistentArchiveCollector({now:()=>time,acquire:async t=>{calls.push(t);return allowed?permit():null;},read:(...args)=>read(...args)});
 return {db,select,collector,calls,advance:(ms:number)=>{time+=ms;},allow:(v:boolean)=>{allowed=v;},authorize:(v:boolean)=>{authorized=v;},reader:(v:typeof read)=>{read=v;},releases:()=>releases,backoffs,rejections:()=>rejections};
}
test('persistent collection requires enrollment, rotates due selected exact deliveries, and survives new collector instance',async()=>{
 const f=fixture();try{
  await f.collector.step(f.db);assert.equal(f.calls.length,0);
  f.select(g);f.select(n);
  await f.collector.step(f.db);assert.equal(f.calls.length,1);
  f.advance(20000);await f.collector.step(f.db);assert.equal(f.calls.length,2);
  assert.deepEqual(new Set(f.calls.map(x=>x.contractId)),new Set([g,n]));
  assert.equal(readArchivedCandles(f.db,'owner','connection',g,'1m',at/1000).length,1);
  assert.equal(readArchivedCandles(f.db,'owner','connection',n,'1m',at/1000).length,1);
  assert.equal(f.releases(),2);
  initializeProjectXArchive(f.db);assert.equal(listDueArchiveDeliveries(f.db,at+40000,100).length,2);
 }finally{f.db.close();}
});
test('paused connection, missing authorization and revocation during fetch cannot advance cursor',async()=>{
 const f=fixture();try{
  f.select(g);const initial=archiveProgress(f.db,'owner','connection',g);
  setArchiveCollectionEnabled(f.db,'owner','connection',false);
  await f.collector.step(f.db);assert.equal(f.calls.length,0);
  setArchiveCollectionEnabled(f.db,'owner','connection',true);
  f.allow(false);await f.collector.step(f.db);assert.deepEqual(archiveProgress(f.db,'owner','connection',g)?.backfillBefore,initial?.backfillBefore);
  f.advance(60000);f.allow(true);f.reader(async(_token,target,w)=>{
   f.authorize(false);return {contractId:target.contractId,timeframe:'1m',requestedFrom:w.start,requestedUntil:w.end,receivedAt:at+60000,sourceLimitReached:false,bars:[]};
  });
  await f.collector.step(f.db);assert.equal(archiveProgress(f.db,'owner','connection',g)?.backfillBefore,initial?.backfillBefore);assert.equal(f.releases(),1);
 }finally{f.db.close();}
});
test('provider rate limits and rejected stored sessions leave cursors unchanged and release shared admission',async()=>{
 const f=fixture();try{
  f.select(g);const before=archiveProgress(f.db,'owner','connection',g)?.backfillBefore;
  f.reader(async()=>{throw new MirrorError(429,'fixture','History/retrieveBars',120000);});
  await f.collector.step(f.db);assert.deepEqual(f.backoffs,[120000]);assert.equal(f.releases(),1);
  f.advance(20000);await f.collector.step(f.db);assert.equal(f.calls.length,1);
  f.advance(100000);f.reader(async()=>{throw new MirrorError(401,'fixture');});
  await f.collector.step(f.db);assert.equal(f.rejections(),1);assert.equal(f.releases(),2);
  assert.equal(archiveProgress(f.db,'owner','connection',g)?.backfillBefore,before);
 }finally{f.db.close();}
});
test('concurrent polls do not overlap provider reads',async()=>{
 const f=fixture();try{
  f.select(g);let finish!:()=>void;
  f.reader(async(_token,target,w)=>{await new Promise<void>(resolve=>{finish=resolve;});return {contractId:target.contractId,timeframe:'1m',requestedFrom:w.start,requestedUntil:w.end,receivedAt:at,sourceLimitReached:false,bars:[]};});
  const first=f.collector.step(f.db);await new Promise<void>(resolve=>setImmediate(resolve));await f.collector.step(f.db);
  assert.equal(f.calls.length,1);finish();await first;assert.equal(f.releases(),1);
 }finally{f.db.close();}
});
