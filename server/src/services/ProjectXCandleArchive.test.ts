import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initializeProjectXArchive,selectArchiveDelivery,recordArchiveBatch,readArchivedCandles,planArchiveWindow,commitArchiveWindow,archiveProgress,readArchiveCoverage,archiveCollectionStatus,readArchiveProgressSummary,type NativeArchiveBatch} from '../db/projectx-candle-archive';
const g='CON.F.US.MGC.G27',z='CON.F.US.MGC.Z26',mnq='CON.F.US.MNQ.Z26',at=Date.parse('2026-12-08T12:00:00Z'),minute=60000;
const candle=(time:number,close=100)=>({time:time/1000,open:100,high:101,low:99,close,volume:12});
const batch=(contractId:string,start=at-2*minute,end=at,bars=[candle(start)]):NativeArchiveBatch=>({contractId,timeframe:'1m',requestedFrom:start,requestedUntil:end,receivedAt:at+minute,sourceLimitReached:false,bars});
const fixture=()=>{const db=new Database(':memory:');initializeProjectXArchive(db);initializeProjectXArchive(db);return db;};
const select=(db:ReturnType<typeof fixture>,id=g)=>selectArchiveDelivery(db,'owner','connection',{id,name:id,tickSize:.1},at);
test('only selected exact futures markets are collected; original candles deduplicate and owner scopes remain isolated',()=>{
 const db=fixture();try{
  assert.throws(()=>recordArchiveBatch(db,'owner','connection',g,batch(g)));
  assert.equal(select(db),true);
  assert.throws(()=>recordArchiveBatch(db,'owner','connection',g,batch(mnq)));
  assert.throws(()=>recordArchiveBatch(db,'other','connection',g,batch(g)));
  assert.equal(recordArchiveBatch(db,'owner','connection',g,batch(g)).changed,1);
  assert.equal(recordArchiveBatch(db,'owner','connection',g,batch(g)).changed,0);
  assert.equal(recordArchiveBatch(db,'owner','connection',g,batch(z)).changed,1);
  const corrected=batch(g,at-2*minute,at,[candle(at-2*minute,100.5)]);
  assert.equal(recordArchiveBatch(db,'owner','connection',g,corrected).changed,1);
  assert.equal(readArchivedCandles(db,'owner','connection',g,'1m',at/1000)[0].close,100.5);
  assert.equal(readArchivedCandles(db,'owner','connection',z,'1m',at/1000)[0].close,100);
  assert.deepEqual(readArchivedCandles(db,'other','connection',g,'1m',at/1000),[]);
  assert.deepEqual(readArchivedCandles(db,'owner','new-connection',g,'1m',at/1000),[]);
  assert.throws(()=>recordArchiveBatch(db,'owner','connection',g,{...batch(g),bars:[{...candle(at-2*minute),adjustmentTicks:289} as any]}));
  assert.throws(()=>recordArchiveBatch(db,'owner','connection',g,batch(g,at-minute,at,[candle(at)])));
  assert.equal(readArchivedCandles(db,'owner','connection',g,'1m',at/1000).length,1);
 }finally{db.close();}
});
test('backfill is bounded, resumable and records empty windows without fabricating data; failures never advance',()=>{
 const db=fixture();try{
  assert.equal(planArchiveWindow(db,'owner','connection',g,at),null);
  select(db);
  const first=planArchiveWindow(db,'owner','connection',g,at)!;
  assert.equal(first.direction,'backfill');assert.equal(first.end-first.start,3*86400000);
  const b=batch(g,first.start,first.end,Array.from({length:4320},(_,i)=>candle(first.start+i*minute)));
  assert.throws(()=>commitArchiveWindow(db,'owner','connection',g,first,{...b,sourceLimitReached:true}));
  assert.deepEqual(planArchiveWindow(db,'owner','connection',g,at),first);
  commitArchiveWindow(db,'owner','connection',g,first,b);
  assert.throws(()=>commitArchiveWindow(db,'owner','connection',g,first,b));
  for(const days of [3,3,1]){
   const window=planArchiveWindow(db,'owner','connection',g,at)!;
   assert.equal(window.end-window.start,days*86400000);
   commitArchiveWindow(db,'owner','connection',g,window,batch(g,window.start,window.end,[]));
  }
  assert.equal(archiveProgress(db,'owner','connection',g)?.backfillDone,true);
  assert.equal(planArchiveWindow(db,'owner','connection',g,at),null);
  assert.equal((db.prepare('SELECT count(*) AS n FROM native_candles').get() as {n:number}).n,4320);
  assert.equal((db.prepare('SELECT count(*) AS n FROM collection_windows WHERE row_count=0').get() as {n:number}).n,3);
  const forward=planArchiveWindow(db,'owner','connection',g,at+10*minute)!;
  assert.equal(forward.direction,'forward');assert.equal(forward.start,at);assert.equal(forward.end,at+10*minute);
  commitArchiveWindow(db,'owner','connection',g,forward,{...batch(g,forward.start,forward.end,[]),receivedAt:forward.end+minute});
  assert.equal(archiveProgress(db,'owner','connection',g)?.forwardUntil,forward.end);
 }finally{db.close();}
});

test('identical later observations advance freshness and reject an older conflicting response',()=>{
 const db=fixture();try{
  select(db);const original=batch(g);
  recordArchiveBatch(db,'owner','connection',g,original);
  assert.equal(recordArchiveBatch(db,'owner','connection',g,{...original,receivedAt:original.receivedAt+2*minute}).changed,1);
  assert.equal(recordArchiveBatch(db,'owner','connection',g,{...original,receivedAt:original.receivedAt+minute,bars:[candle(at-2*minute,100.8)]}).changed,0);
  assert.equal(readArchivedCandles(db,'owner','connection',g,'1m',at/1000)[0].close,100);
  assert.equal((db.prepare('SELECT observed_ms FROM native_candles').get() as {observed_ms:number}).observed_ms,original.receivedAt+2*minute);
 }finally{db.close();}
});
test('coverage is explicitly requested, scoped and distinguishes observed rows from empty collection attempts',()=>{
 const db=fixture();try{
  select(db);
  const first=planArchiveWindow(db,'owner','connection',g,at)!;
  commitArchiveWindow(db,'owner','connection',g,first,batch(g,first.start,first.end,[candle(first.start)]));
  const second=planArchiveWindow(db,'owner','connection',g,at)!;
  commitArchiveWindow(db,'owner','connection',g,second,batch(g,second.start,second.end,[]));
  const report=readArchiveCoverage(db,'owner','connection');
  assert.deepEqual(report.series,[{contractId:g,timeframe:'1m',hotRows:1,firstHotSecond:first.start/1000,lastHotSecond:first.start/1000,lastHotObservationMs:at+minute,coldRows:0,partitions:0,firstColdMonthSecond:null,lastColdMonthEndSecond:null}]);
  assert.deepEqual(report.windows,[{contractId:g,attempts:2,emptyAttempts:1,firstAttemptStartMs:second.start,lastAttemptEndMs:first.end,lastAttemptObservationMs:at+minute}]);
  assert.deepEqual(readArchiveCoverage(db,'other','connection').series,[]);
  assert.deepEqual(readArchiveCoverage(db,'owner','other').windows,[]);
  assert.equal(archiveCollectionStatus(db,'owner','connection').coverage,undefined);
  assert.equal(archiveCollectionStatus(db,'owner','connection',g,true).coverage,undefined);
  assert.deepEqual(archiveCollectionStatus(db,'owner','connection',undefined,true).coverage,report);
 }finally{db.close();}
});

test('lightweight collection progress includes queued roots and current active deliveries, isolates owners and reports independent stages',()=>{
 const db=fixture();try{
  select(db,g);select(db,mnq);select(db,z);
  db.prepare('INSERT INTO archive_root_follow VALUES(?,?,?,?,?)').run('owner','connection','CON.F.US.MGC',g,at);
  const first=planArchiveWindow(db,'owner','connection',g,at)!;
  commitArchiveWindow(db,'owner','connection',g,first,batch(g,first.start,first.end,[]));
  db.prepare(`INSERT INTO archive_initial_history(owner_id,connection_id,market_key,contract_id,tick_size,observed_at,start_ms,end_ms,ordinal,stage,next_ms,results)
  VALUES(?,?,?,?,?,?,?,?,9,'daily',?,'[]')`).run('owner','connection','CON.F.US.MGC',g,.1,at,at-86400000,at,at+60000);
  db.prepare(`INSERT INTO archive_hourly_jobs(owner_id,connection_id,anchor_id,contract_id,start_ms,end_ms,cursor_ms,next_ms) VALUES(?,?,?,?,?,?,?,?)`).run('owner','connection',g,g,at-86400000,at,at-43200000,at);
  const progress=readArchiveProgressSummary(db,'owner','connection',at);
  assert.equal(progress.marketCount,2);assert.equal(progress.markets.length,2);
  const gold=progress.markets.find(m=>m.marketKey==='CON.F.US.MGC')!;
  assert.equal(gold.contractId,g);assert.equal(gold.discovery.checked,9);assert.equal(gold.discovery.stage,'daily');
  assert.equal(gold.minute.searchedMs,3*86400000);assert.equal(gold.hourly.searchedMs,43200000);assert.equal(gold.hourly.stage,'searching');
  assert.equal(progress.markets.find(m=>m.contractId===mnq)?.discovery.stage,'queued');
  assert.deepEqual(readArchiveProgressSummary(db,'other','connection',at).markets,[]);
  assert.deepEqual(readArchiveProgressSummary(db,'owner','other',at).markets,[]);
  db.prepare('INSERT INTO archive_collection_settings VALUES(?,?,0)').run('owner','connection');
  assert.equal(readArchiveProgressSummary(db,'owner','connection',at).markets[0].collection.status,'paused');
 }finally{db.close();}
});
