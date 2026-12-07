import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readChartContracts,readChartBars,readChartHistoryPage,validChartHistoryPage} from './ProjectXChartMirror';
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
