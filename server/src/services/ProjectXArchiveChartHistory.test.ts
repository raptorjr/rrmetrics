import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeArchivedNativePage,aggregateCompleteArchiveBuckets,readArchiveWithAggregation} from './ProjectXArchiveChartHistory';
const id='CON.F.US.MGC.G27',before=Date.parse('2026-12-08T12:00Z'),minute=60000;
const bar=(offset:number,close=100)=>({time:(before+offset*minute)/1000,open:100,high:101,low:99,close,volume:12});
test('merge uses genuine same-delivery bars, provider precedence and searched range on nonempty pages',async()=>{
 const r=await mergeArchivedNativePage([bar(-2,100.5)],id,'1m',before,before-10*minute,0,false,async(...args)=>{
  assert.deepEqual(args,[id,'1m',before/1000,1000]);
  return [bar(-20),bar(-4),bar(-2,99.5),bar(-1)];
 });
 assert.deepEqual(r.bars,[bar(-4),bar(-2,100.5),bar(-1)]);assert.equal(r.archiveRows,2);assert.equal(r.archiveReadStatus,'used');
});
test('empty provider page can recover older archived bars, but never crosses a verified delivery boundary',async()=>{
 const rows=[bar(-40),bar(-30),bar(-20)];
 const r=await mergeArchivedNativePage([],id,'1m',before,before-10*minute,before-30*minute,false,async()=>rows);
 assert.deepEqual(r.bars,rows.slice(1));assert.equal(r.archiveRows,2);
});
test('provider truncation, unsupported resolution, malformed archive, and read failure leave provider data intact',async()=>{
 const provider=[bar(-2)],read=async()=>{throw Error('should not read');};
 for(const [tf,limited] of [['1m',true],['1w',false]] as const)assert.deepEqual(await mergeArchivedNativePage(provider,id,tf,before,0,0,limited,read),{bars:provider,archiveReadStatus:'not-attempted',archiveRows:0});
 for(const local of [async()=>[bar(0)],async()=>[bar(-2),bar(-2)],async()=>[{...bar(-3),adjustmentTicks:10}],read]){
  const r=await mergeArchivedNativePage(provider,id,'1m',before,0,0,false,local);assert.deepEqual(r.bars,provider);assert.equal(r.archiveReadStatus,'unavailable');
 }
});
test('exclusive page limit remains bounded after merging',async()=>{
 const rows=Array.from({length:1000},(_,i)=>bar(i-1001));
 const r=await mergeArchivedNativePage([bar(-1)],id,'1m',before,0,0,false,async()=>rows);
 assert.equal(r.bars.length,1000);assert.equal(r.bars[0].time,bar(-1000).time);assert.equal(r.archiveRows,999);
});

test('complete minute buckets reconstruct all supported intraday resolutions with exact OHLCV and reject missing minutes',()=>{
 for(const minutes of [2,3,5,10,15,30,60,120,240]){
  const count=minutes,rows=Array.from({length:count},(_,i)=>({...bar(i-count),open:100+i,high:101+i,low:99+i,close:100.5+i,volume:i+1}));
  const result=aggregateCompleteArchiveBuckets(rows,60,minutes*60,before/1000);
  assert.deepEqual(result,[{time:rows[0].time,open:100,high:100+count,low:99,close:99.5+count,volume:count*(count+1)/2}]);
  assert.deepEqual(aggregateCompleteArchiveBuckets(rows.slice(1),60,minutes*60,before/1000),[]);
  assert.deepEqual(aggregateCompleteArchiveBuckets(rows.filter((_,i)=>i!==Math.floor(count/2)),60,minutes*60,before/1000),[]);
 }
 assert.throws(()=>aggregateCompleteArchiveBuckets([bar(-2),bar(-2)],60,120,before/1000),/Invalid local archive/);
});
test('native archive target bars override complete derived buckets; no daily aggregation or cross-contract reads',async()=>{
 const rows=Array.from({length:10},(_,i)=>bar(i-10)),native={...bar(-5),close:100.75,volume:77},calls:string[]=[];
 const read=async(contract:string,tf:string,cursor:number,limit:number)=>{
  assert.equal(contract,id);assert.equal(cursor,before/1000);calls.push(tf);
  if(tf==='5m'){assert.equal(limit,1000);return [native];}
  if(tf==='1m'){assert.equal(limit,5000);return rows;}
  if(tf==='1d')return [];
  throw Error('Unexpected source');
 };
 const result=await readArchiveWithAggregation(read,id,'5m',before/1000,1000);
 assert.deepEqual(result,[{...bar(-10),volume:60},native]);assert.deepEqual(calls,['5m','1m']);
 calls.length=0;assert.deepEqual(await readArchiveWithAggregation(read,id,'1d',before/1000,1000),[]);assert.deepEqual(calls,['1d']);
});
test('multi-hour archive buckets prefer complete native hourly input and can fall back to complete minute input',async()=>{
 const hours=[{...bar(-240),volume:123},{...bar(-180),volume:321}],minutes=Array.from({length:120},(_,i)=>bar(i-120));
 const read=async(_id:string,tf:string)=>tf==='1h'?hours:tf==='1m'?minutes:Promise.reject(Error('Unsupported native timeframe'));
 const r=await readArchiveWithAggregation(read,id,'2h',before/1000,1000);
 assert.deepEqual(r,[{...bar(-240),volume:444},{...bar(-120),volume:1440}]);
});
test('source pagination remains bounded and does not skip backwards across a truncated minute window',async()=>{
 const minutes=Array.from({length:5000},(_,i)=>bar(i-5000)),old=bar(-6000);
 const r=await readArchiveWithAggregation(async(_id,tf)=>tf==='1m'?minutes:[old],id,'30m',before/1000,1000);
 assert.equal(r.length,166);assert.equal(r[0].time,bar(-4980).time);assert.equal(r.at(-1)?.time,bar(-30).time);assert.ok(r.every(b=>b.time!==old.time));
});
test('derived archive bars still yield to provider bars and stay within the verified floor',async()=>{
 const rows=Array.from({length:10},(_,i)=>bar(i-10)),provider={...bar(-5),close:100.75,volume:77};
 const r=await mergeArchivedNativePage([provider],id,'5m',before,before-10*minute,before-5*minute,false,(...args)=>readArchiveWithAggregation(async(_id,tf)=>tf==='1m'?rows:[],...args));
 assert.deepEqual(r.bars,[provider]);assert.equal(r.archiveRows,0);
});
