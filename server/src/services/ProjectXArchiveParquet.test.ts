import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {initializeProjectXArchive,selectArchiveDelivery,recordArchiveBatch,readArchivedCandles,readArchiveCoverage,type ArchiveCandle} from '../db/projectx-candle-archive';
import {compactNextProjectXPartition,readHybridArchivedCandles,readHybridArchiveRange,validArchiveRangeQuery} from './ProjectXArchiveParquet';
const g='CON.F.US.MGC.G27',at=Date.parse('2026-12-08T12:00:00Z'),observed=at-2*86400000;
const t=Date.parse('2026-10-23T14:00:00Z'),recent=Date.parse('2026-11-28T14:00:00Z');
const bar=(ms:number,close=100.1):ArchiveCandle=>({time:ms/1000,open:100.1,high:101.3,low:99.7,close,volume:12});
function save(db:Database.Database,rows:ArchiveCandle[],at=observed){
 for(const b of rows)recordArchiveBatch(db,'owner','connection',g,{contractId:g,timeframe:'1m',requestedFrom:b.time*1000,requestedUntil:b.time*1000+60000,receivedAt:at,sourceLimitReached:false,bars:[b]});
}
async function fixture(fn:(db:Database.Database,dir:string)=>Promise<void>){
 const db=new Database(':memory:'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'rr-projectx-cold-'));
 try{initializeProjectXArchive(db);initializeProjectXArchive(db);selectArchiveDelivery(db,'owner','connection',{id:g,name:g,tickSize:.1},observed);await fn(db,dir);}
 finally{db.close();await fs.rm(dir,{recursive:true,force:true});}
}
test('moves verified older native candles into Parquet and merges with recent SQLite rows across exclusive cursors',()=>fixture(async(db,dir)=>{
 const expected=[bar(t),bar(t+60000),bar(recent)];
 save(db,expected);
 const result=await compactNextProjectXPartition(db,dir,at);
 assert.equal(result?.removed,2);assert.equal(result?.rows,2);
 assert.deepEqual(readArchivedCandles(db,'owner','connection',g,'1m',at/1000),[bar(recent)]);
 assert.deepEqual(await readHybridArchivedCandles(db,dir,'owner','connection',g,'1m',at/1000),expected);
 assert.deepEqual(await readHybridArchivedCandles(db,dir,'owner','connection',g,'1m',recent/1000,1),[bar(t+60000)]);
 assert.deepEqual(await readHybridArchivedCandles(db,dir,'other','connection',g,'1m',at/1000),[]);
 assert.equal(await compactNextProjectXPartition(db,dir,at),null);
}));
test('late corrections overlay the cold tier and are merged into a replacement verified partition without deleting the old file',()=>fixture(async(db,dir)=>{
 save(db,[bar(t)]);await compactNextProjectXPartition(db,dir,at);
 const first=(db.prepare('SELECT filename FROM parquet_partitions').get() as {filename:string}).filename;
 save(db,[bar(t,100.8)],at);
 assert.deepEqual(await readHybridArchivedCandles(db,dir,'owner','connection',g,'1m',at/1000),[bar(t,100.8)]);
 assert.equal(await compactNextProjectXPartition(db,dir,at),null);
 const result=await compactNextProjectXPartition(db,dir,at+2*86400000);
 assert.equal(result?.removed,1);assert.deepEqual(await readHybridArchivedCandles(db,dir,'owner','connection',g,'1m',at/1000),[bar(t,100.8)]);
 assert.ok((await fs.readdir(dir)).includes(first));
}));
test('corrupt partition prevents compaction and reads; newly collected SQLite copies are preserved',()=>fixture(async(db,dir)=>{
 save(db,[bar(t)]);await compactNextProjectXPartition(db,dir,at);
 const first=(db.prepare('SELECT filename FROM parquet_partitions').get() as {filename:string}).filename;
 await fs.writeFile(path.join(dir,first),'corrupt');
 save(db,[bar(t,100.8)],at);
 await assert.rejects(readHybridArchivedCandles(db,dir,'owner','connection',g,'1m',at/1000),/checksum/);
 await assert.rejects(compactNextProjectXPartition(db,dir,at+2*86400000),/checksum/);
 assert.deepEqual(readArchivedCandles(db,'owner','connection',g,'1m',at/1000),[bar(t,100.8)]);
}));
test('supports negative native futures prices without changing the existing import validator',()=>fixture(async(db,dir)=>{
 const b={time:t/1000,open:-5,high:1,low:-8,close:-2,volume:0};
 save(db,[b]);await compactNextProjectXPartition(db,dir,at);
 assert.deepEqual(await readHybridArchivedCandles(db,dir,'owner','connection',g,'1m',at/1000),[b]);
}));

test('coverage reports hot and cold physical counts separately, including overlapping corrections',()=>fixture(async(db,dir)=>{
 save(db,[bar(t),bar(t+60000),bar(recent)]);
 await compactNextProjectXPartition(db,dir,at);
 save(db,[bar(t,100.8)],at);
 const report=readArchiveCoverage(db,'owner','connection');
 assert.deepEqual(report.series,[{contractId:g,timeframe:'1m',hotRows:2,firstHotSecond:t/1000,lastHotSecond:recent/1000,lastHotObservationMs:at,coldRows:2,partitions:1,firstColdMonthSecond:Date.parse('2026-10-01T00:00Z')/1000,lastColdMonthEndSecond:Date.parse('2026-11-01T00:00Z')/1000}]);
 assert.equal((await readHybridArchivedCandles(db,dir,'owner','connection',g,'1m',at/1000)).length,3);
 assert.match(report.interpretation,/may overlap/);
}));

test('forward archive pages merge hot and cold corrections, preserve exclusive cursors and fingerprint price changes',()=>fixture(async(db,dir)=>{
 const a=Date.parse('2026-10-31T23:58Z'),b=a+60000,c=a+120000,d=a+180000;
 save(db,[bar(a),bar(b),bar(c),bar(d)]);
 await compactNextProjectXPartition(db,dir,at);
 save(db,[bar(b,100.8)],at);
 const q={connectionId:'connection',contractId:g,timeframe:'1m',start:a/1000,end:(d+60000)/1000,limit:2};
 const first=await readHybridArchiveRange(db,dir,'owner',q);
 assert.deepEqual(first.bars,[bar(a),bar(b,100.8)]);assert.equal(first.nextAfter,b/1000);assert.equal(first.completeCoverage,false);
 const second=await readHybridArchiveRange(db,dir,'owner',{...q,after:first.nextAfter});
 assert.deepEqual(second.bars,[bar(c),bar(d)]);assert.equal(second.nextAfter,null);
 assert.equal((await readHybridArchiveRange(db,dir,'owner',q)).fingerprint,first.fingerprint);
 assert.deepEqual((await readHybridArchiveRange(db,dir,'other',q)).bars,[]);
 assert.deepEqual((await readHybridArchiveRange(db,dir,'owner',{...q,connectionId:'other'})).bars,[]);
 save(db,[bar(b,100.9)],at+60000);
 assert.notEqual((await readHybridArchiveRange(db,dir,'owner',q)).fingerprint,first.fingerprint);
 assert.deepEqual((await readHybridArchiveRange(db,dir,'owner',{...q,end:b/1000})).bars,[bar(a)]);
}));
test('bounded archive range validation and corrupt cold files fail explicitly',()=>fixture(async(db,dir)=>{
 save(db,[bar(t)]);await compactNextProjectXPartition(db,dir,at);
 const q={connectionId:'connection',contractId:g,timeframe:'1m',start:t/1000,end:t/1000+60,limit:5000};
 assert.equal(validArchiveRangeQuery(q),true);
 for(const bad of [{...q,limit:5001},{...q,end:q.start+32*86400},{...q,after:q.end},{...q,timeframe:'4h'},{...q,contractId:'../invalid'},{...q,start:-1},null])assert.equal(validArchiveRangeQuery(bad),false);
 const file=(db.prepare('SELECT filename FROM parquet_partitions').get() as {filename:string}).filename;
 await fs.writeFile(path.join(dir,file),'corrupt');
 await assert.rejects(readHybridArchiveRange(db,dir,'owner',q),/checksum/);
}));
