import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ReplayTimestampCache} from './replay-timestamp-cache';
import {writeOhlcvBarsToParquet} from './market-data-parquet';
test('timestamp cache shares reads, deduplicates timestamps, scopes owners and evicts by bytes',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-index-'));
 try{
  const time=Date.parse('2026-01-01T00:00:00Z');
  const write=(name:string,offsets:number[])=>writeOhlcvBarsToParquet(path.join(dir,name),offsets.map(offset=>({timestamp:time+offset,open:100,high:100,low:100,close:100,volume:1})));
  await write('a.parquet',[0,60000]);await write('b.parquet',[60000,120000]);
  const sources=[{normalized_storage_key:'normalized/a.parquet'},{normalized_storage_key:'normalized/b.parquet'}];
  const cache=new ReplayTimestampCache(24,2);
  const load=(owner='owner',fingerprint='source')=>cache.get(owner,fingerprint,time,time+180000,sources,dir);
  const [first,second]=await Promise.all([load(),load()]);
  assert.equal(first,second);assert.deepEqual([...first.values()],[time,time+60000,time+120000]);assert.equal(first.uniqueSeconds,true);
  assert.equal(await load(),first);assert.equal(cache.retainedBytes,24);
  const other=await load('other');assert.notEqual(first,other);assert.equal(cache.retainedEntries,1);
  assert.notEqual(await load(),first);assert.equal(cache.retainedBytes,24);
  const tooSmall=new ReplayTimestampCache(8);
  const a=await tooSmall.get('owner','source',time,time+180000,sources,dir);
  const b=await tooSmall.get('owner','source',time,time+180000,sources,dir);
  assert.notEqual(a,b);assert.equal(tooSmall.retainedBytes,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('cached indexes are not reused after file replacement, deletion or a failed read',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-index-invalidation-'));
 try{
  const time=Date.parse('2026-01-01T00:00:00Z'),file=path.join(dir,'source.parquet');
  const write=(name:string,offsets:number[])=>writeOhlcvBarsToParquet(path.join(dir,name),offsets.map(offset=>({timestamp:time+offset,open:100,high:100,low:100,close:100,volume:1})));
  const cache=new ReplayTimestampCache();
  const load=()=>cache.get('owner','same-fingerprint',time,time+180000,[{normalized_storage_key:'normalized/source.parquet'}],dir);
  await assert.rejects(load);
  await write('source.parquet',[0,60000]);
  const first=await load();
  await write('replacement.parquet',[0,500,120000]);fs.renameSync(path.join(dir,'replacement.parquet'),file);
  const second=await load();assert.notEqual(first,second);
  assert.deepEqual([...second.values()],[time,time+500,time+120000]);assert.equal(second.uniqueSeconds,false);
  fs.rmSync(file);await assert.rejects(load);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
