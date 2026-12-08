import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initializeProjectXArchive,selectArchiveDelivery,readArchivedCandles,archiveProgress,setArchiveCollectionEnabled,readArchiveCoverage,readArchiveProgressSummary} from '../db/projectx-candle-archive';
import {prepareArchiveHourlyJobs,dueArchiveHourlyJobs,collectArchiveHourlyHistory,prepareArchiveCandidateMinuteJobs,dueArchiveCandidateMinuteJobs,collectArchiveCandidateMinutes} from './ProjectXArchiveHourly';
import type {ArchivePermit} from './ProjectXArchiveCollector';
import {MirrorError} from './ProjectXAccountMirror';
const anchor='CON.F.US.MGC.G27',old='CON.F.US.MGC.Z26',thin='CON.F.US.MGC.F27',other='CON.F.US.MNQ.Z26';
const day=86400000,at=Date.parse('2026-12-08T12:00Z'),start=Date.parse('2026-10-01T00:00Z'),end=Date.parse('2026-12-08T00:00Z');
function setup(report:any=null){
 const db=new Database(':memory:');initializeProjectXArchive(db);
 selectArchiveDelivery(db,'owner','connection',{id:anchor,name:anchor,tickSize:.1},at);
 const value=report??{anchor,segments:[{contractId:old,firstTradingDate:'2026-10-01',adjustmentTicks:289},{contractId:anchor,firstTradingDate:'2026-11-25',adjustmentTicks:0}],checked:[{id:old,status:'daily',count:40},{id:anchor,status:'daily',count:40},{id:thin,status:'daily',count:40}]};
 db.prepare(`INSERT INTO archive_initial_history(owner_id,connection_id,market_key,contract_id,tick_size,observed_at,start_ms,end_ms,ordinal,stage,next_ms,results,report)
 VALUES(?,?,?,?,?,?,?,?,13,'complete',0,'[]',?)`).run('owner','connection','CON.F.US.MGC',anchor,.1,at,start,end,JSON.stringify(value));
 return db;
}
test('hourly jobs are bounded to compatible candidate segment envelopes, with overlap and no speculative enrollment',()=>{
 const db=setup();try{
  prepareArchiveHourlyJobs(db);prepareArchiveHourlyJobs(db);
  const jobs=dueArchiveHourlyJobs(db,at);
  assert.equal(jobs.length,2);const a=jobs.find(j=>j.contractId===old)!,b=jobs.find(j=>j.contractId===anchor)!;
  assert.equal(a.start,start);assert.equal(a.end,Date.parse('2026-11-26T00:00Z'));assert.equal(b.start,Date.parse('2026-11-24T00:00Z'));assert.equal(b.end,end);
  assert.equal(archiveProgress(db,'owner','connection',old),null);
  assert.equal(jobs.some(j=>j.contractId===thin),false);
  assert.equal(readArchiveCoverage(db,'owner','connection').hourlyHistory.length,2);
  assert.deepEqual(readArchiveCoverage(db,'other','connection').hourlyHistory,[]);
 }finally{db.close();}
});
test('foreign, unordered or unsupported segments cannot schedule requests',()=>{
 const db=setup({anchor,segments:[{contractId:other,firstTradingDate:'2026-10-01'},{contractId:anchor,firstTradingDate:'2026-11-25'}],checked:[{id:other,status:'daily',count:1},{id:anchor,status:'daily',count:1}]});
 try{prepareArchiveHourlyJobs(db);assert.deepEqual(dueArchiveHourlyJobs(db,at),[]);}finally{db.close();}
});
test('one bounded hourly request per poll persists native candles, empty attempts, backoff and pause without advancing on failure',async()=>{
 const db=setup();try{
  let now=at,authorized=true,calls:string[]=[],backoffs:number[]=[],releases=0;
  const acquire=async():Promise<ArchivePermit>=>({token:'fixture',authorized:async()=>authorized,release:()=>{releases++;},backoff:ms=>backoffs.push(ms),rejectToken:()=>{}});
  const read=async(_token:string,id:string,from:number,to:number)=>{
   calls.push(id);assert.equal(to-from,id===old?56*day:14*day);
   return {contractId:id,timeframe:'1h',requestedFrom:from,requestedUntil:to,receivedAt:now,sourceLimitReached:false,bars:[{time:from/1000,open:100,high:101,low:99,close:100,volume:12}]};
  };
  setArchiveCollectionEnabled(db,'owner','connection',false);
  assert.equal(await collectArchiveHourlyHistory(db,acquire,read,()=>now),false);assert.equal(calls.length,0);
  setArchiveCollectionEnabled(db,'owner','connection',true);
  assert.equal(await collectArchiveHourlyHistory(db,acquire,read,()=>now),true);assert.equal(calls.length,1);assert.equal(releases,1);
  const first=calls[0];assert.equal(readArchivedCandles(db,'owner','connection',first,'1h',now/1000).length,1);
  const job=dueArchiveHourlyJobs(db,now)[0];assert.ok(job);
  await collectArchiveHourlyHistory(db,acquire,async()=>{throw new MirrorError(429,'fixture','History/retrieveBars',120000);},()=>now);
  assert.deepEqual(backoffs,[120000]);
  now+=120000;initializeProjectXArchive(db);
  assert.ok(dueArchiveHourlyJobs(db,now).some(j=>j.contractId===job.contractId&&j.cursor===job.cursor));
  const before=dueArchiveHourlyJobs(db,now)[0];
  await collectArchiveHourlyHistory(db,acquire,async(_token,id,from,to)=>{authorized=false;return {contractId:id,timeframe:'1h',requestedFrom:from,requestedUntil:to,receivedAt:now,sourceLimitReached:false,bars:[]};},()=>now);
  assert.ok(dueArchiveHourlyJobs(db,now+60000).some(j=>j.contractId===before.contractId&&j.cursor===before.cursor));
 }finally{db.close();}
});

test('upgrade preserves completed hourly windows and only adds a missing Friday incoming-contract overlap',()=>{
 const db=setup({anchor,segments:[{contractId:old,firstTradingDate:'2026-10-01',adjustmentTicks:289},{contractId:anchor,firstTradingDate:'2026-11-23',adjustmentTicks:0}],checked:[{id:old,status:'daily',count:40},{id:anchor,status:'daily',count:40}],transitions:[{from:old,to:anchor,previousDate:'2026-11-20',crossoverDate:'2026-11-23',gapTicks:289}]});
 try{
  const cross=Date.parse('2026-11-23T00:00Z');
  const insert=db.prepare('INSERT INTO archive_hourly_jobs(owner_id,connection_id,anchor_id,contract_id,start_ms,end_ms,cursor_ms,next_ms,attempts,observed_rows) VALUES(?,?,?,?,?,?,?,?,?,?)');
  insert.run('owner','connection',anchor,old,start,cross+day,cross+day,0,5,800);
  insert.run('owner','connection',anchor,anchor,cross-day,end,end,0,2,200);
  db.prepare('INSERT INTO archive_hourly_prepared VALUES(?,?,?)').run('owner','connection',anchor);
  initializeProjectXArchive(db);prepareArchiveHourlyJobs(db);prepareArchiveHourlyJobs(db);
  const jobs=dueArchiveHourlyJobs(db,at);
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].contractId,anchor);
  assert.equal(jobs[0].start,Date.parse('2026-11-20T18:00Z'));
  assert.equal(jobs[0].end,Date.parse('2026-11-21T00:00Z'));
  const coverage=readArchiveCoverage(db,'owner','connection').hourlyHistory as {cursor:number;end:number;observedRows:number}[];
  assert.equal(coverage.length,3);
  assert.equal(coverage.filter(j=>j.cursor===j.end).length,2);
  assert.equal(coverage.reduce((n,j)=>n+j.observedRows,0),1000);
 }finally{db.close();}
});

test('recent earlier candidate minute jobs are scoped, backwards, resumable and stop after seven successful-empty days',async()=>{
 const db=setup();try{
  db.prepare('INSERT INTO archive_root_follow VALUES(?,?,?,?,?)').run('owner','connection','CON.F.US.MGC',anchor,at);
  prepareArchiveCandidateMinuteJobs(db,at);prepareArchiveCandidateMinuteJobs(db,at);
  const jobs=dueArchiveCandidateMinuteJobs(db,at);assert.equal(jobs.length,1);
  const job=jobs[0];assert.equal(job.contractId,old);assert.equal(job.cursor,job.end);assert.equal(job.start,start);
  assert.equal(archiveProgress(db,'owner','connection',old),null);
  assert.equal(readArchiveProgressSummary(db,'owner','connection',at).markets[0].previousMinutes.jobs,1);
  assert.equal(readArchiveCoverage(db,'other','connection').previousMinuteHistory.length,0);
  let now=at,requests=0,backoffs:number[]=[];
  const permit=async():Promise<ArchivePermit>=>({token:'fixture',authorized:async()=>true,release:()=>{},backoff:ms=>backoffs.push(ms),rejectToken:()=>{}});
  const read=async(_token:string,id:string,from:number,to:number)=>{
   requests++;assert.equal(id,old);assert.equal(to-from,(requests===4?1:3)*day);
   return {contractId:id,timeframe:'1m',requestedFrom:from,requestedUntil:to,receivedAt:now,sourceLimitReached:false,bars:requests===1?[{time:from/1000,open:100,high:101,low:99,close:100,volume:1}]:[]};
  };
  setArchiveCollectionEnabled(db,'owner','connection',false);
  assert.equal(await collectArchiveCandidateMinutes(db,permit,read,()=>now),false);
  setArchiveCollectionEnabled(db,'owner','connection',true);
  await collectArchiveCandidateMinutes(db,permit,async()=>{throw new MirrorError(429,'fixture','History/retrieveBars',120000);},()=>now);
  assert.deepEqual(backoffs,[120000]);now+=120000;
  assert.equal(dueArchiveCandidateMinuteJobs(db,now)[0].cursor,job.cursor);
  assert.equal(await collectArchiveCandidateMinutes(db,permit,read,()=>now),true);
  assert.equal(readArchivedCandles(db,'owner','connection',old,'1m',now/1000).length,1);
  now+=2000;initializeProjectXArchive(db);
  for(let i=0;i<3;i++){assert.equal(await collectArchiveCandidateMinutes(db,permit,read,()=>now),true);now+=2000;}
  assert.equal(requests,4);assert.equal(dueArchiveCandidateMinuteJobs(db,now).length,0);
  const progress=readArchiveProgressSummary(db,'owner','connection',now).markets[0].previousMinutes;
  assert.equal(progress.stage,'complete');assert.equal(progress.searchedMs,10*day);
  assert.ok(progress.searchedMs<progress.searchBudgetMs);
 }finally{db.close();}
});
test('candidate minute recovery never duplicates an already selected delivery or queries unrelated roots',()=>{
 const db=setup();try{
  db.prepare('INSERT INTO archive_root_follow VALUES(?,?,?,?,?)').run('owner','connection','CON.F.US.MGC',anchor,at);
  selectArchiveDelivery(db,'owner','connection',{id:old,name:old,tickSize:.1},at);
  prepareArchiveCandidateMinuteJobs(db,at);
  assert.deepEqual(dueArchiveCandidateMinuteJobs(db,at),[]);
 }finally{db.close();}
});
