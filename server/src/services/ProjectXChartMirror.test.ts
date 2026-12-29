import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readArchiveIntradayBatch,readClosedCandle,readChartContracts,readChartBars,readChartHistoryPage,validChartHistoryPage} from './ProjectXChartMirror';
import {MirrorError} from './ProjectXAccountMirror';
const signal=new AbortController().signal;
const response=(field:string,rows:unknown[])=>new Response(JSON.stringify({success:true,errorCode:0,[field]:rows}));
const contract={id:'CON.F.US.ENQ.Z26',name:'NQZ6',description:'Nasdaq',tickSize:.25,tickValue:5,activeContract:true,symbolId:'F.US.ENQ'};
test('catalogue uses only Contract/available and preserves exact provider names and IDs',async()=>{
 const rows=await readChartContracts('fixture',signal,(async(url,opts)=>{
  assert.equal(String(url),'https://api.topstepx.com/api/Contract/available');assert.deepEqual(JSON.parse(String(opts?.body)),{live:false});
  assert.equal((opts?.headers as Record<string,string>).Authorization,'Bearer fixture');
  return response('contracts',[contract,{...contract,id:'CON.F.US.MNQ.Z26',name:'MNQZ6',tickValue:.5}]);
 }) as typeof fetch);
 assert.equal(rows.length,2);assert.equal(rows[1].id,contract.id);
});
test('partial minute bars retain provider timestamp, order and volume; no synthetic candles',async()=>{
 const now=Date.parse('2026-12-04T21:15:12Z');
 const bar=(offset:number)=>({t:new Date(Math.floor(now/60000)*60000+offset).toISOString(),o:100,h:102,l:99,c:101,v:10});
 const result=await readChartBars('fixture',contract.id,false,signal,(async(url,opts)=>{
  assert.equal(String(url),'https://api.topstepx.com/api/History/retrieveBars');
  const body=JSON.parse(String(opts?.body));assert.equal(body.contractId,contract.id);assert.equal(body.live,false);assert.equal(body.includePartialBar,true);assert.equal(body.unit,2);assert.equal(body.limit,12);
  return response('bars',[bar(0),bar(-60000)]);
 }) as typeof fetch,()=>now);
 assert.equal(result.requestedEndAt,now);assert.equal(result.bars.length,2);assert.equal(result.bars[1].time,Math.floor(now/60000)*60);assert.equal(result.bars[1].volume,10);
 await assert.rejects(readChartBars('fixture',contract.id,true,signal,(async()=>response('bars',[{...bar(0),h:90}])) as typeof fetch,()=>now),MirrorError);
 await assert.rejects(readChartContracts('fixture',signal,(async()=>new Response('',{status:429,headers:{'Retry-After':'120'}})) as typeof fetch),e=>e instanceof MirrorError&&e.status===429&&e.retryAfterMs===120000);
});

test('completed-candle reconciliation uses exact minute, excludes forming and overlapping candles',async()=>{
 const start=Date.parse('2026-12-07T15:00:00Z'),now=start+65000;
 const bar=(t:number)=>({t:new Date(t).toISOString(),o:100,h:102,l:99,c:101,v:30});
 const result=await readChartBars('fixture',contract.id,false,signal,(async(url,opts)=>{
  const body=JSON.parse(String(opts?.body));
  assert.equal(body.startTime,new Date(start).toISOString());assert.equal(body.endTime,new Date(start+60000).toISOString());
  assert.equal(body.includePartialBar,false);assert.equal(body.limit,2);
  return response('bars',[bar(start),bar(start+60000)]);
 }) as typeof fetch,()=>now,start);
 assert.equal(result.bars.length,1);assert.equal(result.bars[0].volume,30);
 await assert.rejects(readChartBars('fixture',contract.id,false,signal,fetch,()=>now,start+60000),MirrorError);
});

test('native hourly pages use an exclusive aligned cursor and no partial candle',async()=>{
 const before=Date.parse('2026-12-07T16:00:00Z'),page={timeframe:'1h',before};
 const result=await readChartHistoryPage('fixture',contract.id,page,signal,(async(url,opts)=>{
  const body=JSON.parse(String(opts?.body));
  assert.equal(body.unit,3);assert.equal(body.unitNumber,1);assert.equal(body.limit,1000);assert.equal(body.includePartialBar,false);
  assert.equal(Date.parse(body.endTime),before);
  return response('bars',[{t:new Date(before).toISOString(),o:102,h:105,l:101,c:104,v:1},{t:new Date(before-3600000).toISOString(),o:100,h:103,l:99,c:102,v:500}]);
 }) as typeof fetch,()=>before+1000);
 assert.equal(result.bars.length,1);assert.equal(result.bars[0].time,(before-3600000)/1000);assert.equal(result.bars[0].volume,500);
 assert.equal(validChartHistoryPage({timeframe:'1d',before},before),false);
 assert.equal(validChartHistoryPage({timeframe:'1h',before:before+60000},before+100000),false);
 await assert.rejects(readChartHistoryPage('fixture',contract.id,page,signal,(async()=>response('bars',[{t:new Date(before-60000).toISOString(),o:100,h:103,l:99,c:102,v:500}])) as typeof fetch,()=>before+1000),MirrorError);
});

test('four-hour history uses the same verified one-hour request and aggregates OHLCV at live-tail UTC boundaries',async()=>{
 const before=Date.parse('2026-12-07T16:00:00Z'),hour=3600000;
 const row=(offset:number,o:number,h:number,l:number,c:number,v:number)=>({t:new Date(before+offset*hour).toISOString(),o,h,l,c,v});
 const fetcher=(async(_url,opts)=>{
  const body=JSON.parse(String(opts?.body));assert.equal(body.unit,3);assert.equal(body.unitNumber,1);
  assert.equal(before-Date.parse(body.startTime),2000*hour);
  return response('bars',[row(0,104,105,103,104,9),row(-1,103,106,102,104,7),row(-3,102,104,99,103,5),row(-4,100,103,98,102,3),row(-5,99,101,98,100,2)]);
 }) as typeof fetch;
 const result=await readChartHistoryPage('fixture',contract.id,{timeframe:'4h',before},signal,fetcher,()=>before+1);
 assert.deepEqual(result.bars,[{time:(before-8*hour)/1000,open:99,high:101,low:98,close:100,volume:2},{time:(before-4*hour)/1000,open:100,high:106,low:98,close:104,volume:15}]);
});
test('limit-truncated first multi-hour bucket is deferred to the next page',async()=>{
 const before=Date.parse('2026-12-07T16:00:00Z'),hour=3600000;
 const rows=Array.from({length:1000},(_,i)=>({t:new Date(before-i*hour).toISOString(),o:100,h:101,l:99,c:100,v:1}));
 const result=await readChartHistoryPage('fixture',contract.id,{timeframe:'4h',before},signal,(async()=>response('bars',rows)) as typeof fetch,()=>before+1);
 assert.equal(result.bars[0].time,(before-996*hour)/1000);
 assert.equal(result.bars[0].volume,4);
 assert.equal(result.bars.at(-1)?.volume,4);
});

test('daily pages preserve provider timestamps, initially request 400 days and refresh only seven',async()=>{
 const before=Date.parse('2026-12-07T17:00:00Z'),day=86400000;
 const time=Date.parse('2026-12-06T23:00:00Z');
 const row={t:new Date(time).toISOString(),o:100,h:110,l:95,c:108,v:500};
 for(const mode of ['initial','refresh','older'] as const){
  const end=mode==='older'?time:before;
  const result=await readChartHistoryPage('fixture',contract.id,{timeframe:'1d',before:end,dailyMode:mode},signal,(async(_url,opts)=>{
   const body=JSON.parse(String(opts?.body));assert.equal(body.unit,4);assert.equal(body.unitNumber,1);
   assert.equal(body.includePartialBar,mode!=='older');assert.equal(end-Date.parse(body.startTime),(mode==='refresh'?7:400)*day);
   return response('bars',[row]);
  }) as typeof fetch,()=>before);
  assert.deepEqual(result.bars,mode==='older'?[]:[{time:time/1000,open:100,high:110,low:95,close:108,volume:500}]);
 }
 assert.equal(validChartHistoryPage({timeframe:'1d',before},before),false);
 assert.equal(validChartHistoryPage({timeframe:'1h',before,dailyMode:'initial'},before),false);
});

test('archive captures only completed native minutes and original hourly source, never derived four-hour bars or partial daily snapshots',async()=>{
 const at=Date.parse('2026-12-08T12:00:10Z'),boundary=Math.floor(at/60000)*60000,seen:any[]=[];
 const row=(t:number)=>({t:new Date(t).toISOString(),o:100,h:101,l:99,c:100,v:12});
 await readChartBars('fixture',contract.id,false,signal,(async()=>response('bars',[row(boundary),row(boundary-60000)])) as typeof fetch,()=>at,undefined,undefined,b=>seen.push(b));
 assert.equal(seen[0].timeframe,'1m');assert.deepEqual(seen[0].bars.map((b:any)=>b.time),[(boundary-60000)/1000]);
 await readChartHistoryPage('fixture',contract.id,{timeframe:'4h',before:boundary},signal,(async()=>response('bars',[row(boundary-3600000),row(boundary-7200000)])) as typeof fetch,()=>at,undefined,undefined,b=>seen.push(b));
 assert.equal(seen[1].timeframe,'1h');assert.equal(seen[1].bars.length,2);
 await readChartHistoryPage('fixture',contract.id,{timeframe:'1d',before:boundary,dailyMode:'initial'},signal,(async()=>response('bars',[])) as typeof fetch,()=>at,undefined,undefined,b=>seen.push(b));
 assert.equal(seen.length,2);
});

test('archive-backed history captures only real provider rows and merges same-resolution saved bars after a successful empty response',async()=>{
 const before=Date.parse('2026-12-08T12:00Z'),saved={time:(before-20*86400000)/1000,open:100,high:101,low:99,close:100,volume:12},seen:any[]=[];
 const result=await readChartHistoryPage('fixture',contract.id,{timeframe:'1m',before},signal,(async()=>response('bars',[])) as typeof fetch,()=>before+1000,undefined,undefined,b=>seen.push(b),async(id,tf,cursor)=>{
  assert.equal(id,contract.id);assert.equal(tf,'1m');assert.equal(cursor,before/1000);return [saved];
 });
 assert.deepEqual(result.bars,[saved]);assert.deepEqual(seen[0].bars,[]);assert.equal(result.archiveRows,1);
 const daily=await readChartHistoryPage('fixture',contract.id,{timeframe:'1d',before,dailyMode:'refresh'},signal,(async()=>response('bars',[])) as typeof fetch,()=>before+1000,undefined,undefined,undefined,async()=>{throw Error('must not read');});
 assert.equal(daily.archiveReadStatus,undefined);
 await assert.rejects(readChartHistoryPage('fixture',contract.id,{timeframe:'1m',before},signal,(async()=>new Response('',{status:401})) as typeof fetch,()=>before+1000,undefined,undefined,undefined,async()=>[saved]),MirrorError);
});

test('archive reads three days of native minutes in one request and ignores the inclusive end',async()=>{
 const start=Date.parse('2026-11-24T00:00:00Z'),minute=60_000,slots=4320,end=start+slots*minute;
 const result=await readArchiveIntradayBatch('fixture',contract.id,'1m',start,end,new AbortController().signal,async(_url,opts)=>{
  const body=JSON.parse(String(opts?.body));
  assert.deepEqual(body,{contractId:contract.id,live:false,startTime:new Date(start).toISOString(),endTime:new Date(end).toISOString(),unit:2,unitNumber:1,limit:4322,includePartialBar:false});
  const bars=Array.from({length:slots+1},(_,i)=>({t:new Date(end-i*minute).toISOString(),o:100,h:102,l:99,c:101,v:12}));
  return Response.json({success:true,errorCode:0,bars});
 },()=>end);
 assert.equal(result.sourceLimitReached,false);
 assert.equal(result.bars.length,slots);
 assert.deepEqual(result.bars[0],{time:start/1000,open:100,high:102,low:99,close:101,volume:12});
 assert.equal(result.bars.at(-1)?.time,(end-minute)/1000);
});
test('archive rejects ambiguous duplicate or out-of-window native rows',async()=>{
 const start=Date.parse('2026-11-24T00:00:00Z'),hour=3_600_000,end=start+12*hour;
 const bar=(time:number)=>({t:new Date(time).toISOString(),o:100,h:102,l:99,c:101,v:12});
 for(const bars of [[bar(start),bar(start)],[bar(start-hour)],[bar(end+hour)]]){
  await assert.rejects(readArchiveIntradayBatch('fixture',contract.id,'1h',start,end,new AbortController().signal,async()=>Response.json({success:true,errorCode:0,bars}),()=>end));
 }
});

test('the first hour of a trading day keeps its daily candle, which is dated at the coming midnight UTC',async()=>{
 // Sunday 23:13 UTC: the market opened at 23:00 and trades Monday's date.
 const before=Date.parse('2026-12-27T23:13:00Z'),row=(t:string)=>({t,o:100,h:101,l:99,c:100,v:5});
 const read=(mode:'initial'|'refresh'|'older',...rows:string[])=>readChartHistoryPage('fixture',contract.id,{timeframe:'1d',before,dailyMode:mode},signal,(async()=>response('bars',rows.map(row))) as typeof fetch,()=>before);
 for(const mode of ['initial','refresh'] as const)assert.deepEqual((await read(mode,'2026-12-28T00:00:00Z','2026-12-24T00:00:00Z')).bars.map(b=>b.time*1000),[Date.parse('2026-12-24T00:00Z'),Date.parse('2026-12-28T00:00Z')]);
 for(const [mode,at] of [['older','2026-12-28T00:00:00Z'],['refresh','2026-12-29T00:00:00Z'],['refresh','2026-12-27T23:30:00Z']] as const)await assert.rejects(read(mode,at));
});
test('a close alert candle is built from native bars inside its window only',async()=>{
 const start=Date.parse('2026-12-28T15:00:00Z'),end=start+5*60000,now=()=>end+5000;
 const bar=(min:number,o:number,c:number)=>({t:new Date(start+min*60000).toISOString(),o,h:Math.max(o,c),l:Math.min(o,c),c,v:1});
 const candle=await readClosedCandle('fixture',contract.id,start,end,signal,(async(url,opts)=>{
  assert.equal(String(url),'https://api.topstepx.com/api/History/retrieveBars');
  const body=JSON.parse(String(opts?.body));
  assert.deepEqual([body.unit,body.unitNumber,body.includePartialBar,body.startTime,body.endTime,body.limit],[2,1,false,new Date(start).toISOString(),new Date(end).toISOString(),7]);
  // The inclusive boundary bar belongs to the next candle and is ignored.
  return response('bars',[bar(5,105,106),bar(4,100.5,101),bar(0,99,99.5)]);
 }) as typeof fetch,now);
 assert.deepEqual(candle,{open:99,close:101});
 // A daily candle (23 hours) reads hourly bars.
 const daily=Date.parse('2026-12-27T23:00:00Z');
 await readClosedCandle('fixture',contract.id,daily,daily+23*3600000,signal,(async(_url,opts)=>{
  const body=JSON.parse(String(opts?.body));assert.deepEqual([body.unit,body.unitNumber,body.limit],[3,1,25]);return response('bars',[]);
 }) as typeof fetch,()=>daily+24*3600000).then(v=>assert.equal(v,null));
 await assert.rejects(readClosedCandle('fixture',contract.id,start+1000,end,signal,(async()=>response('bars',[])) as typeof fetch,now),MirrorError);
 await assert.rejects(readClosedCandle('fixture',contract.id,start,end,signal,(async()=>response('bars',[])) as typeof fetch,()=>end-1),MirrorError,'not finished yet');
});
