import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validMgcHistoricalProbe,readMgcHistoricalProbe,validMnqHistoricalProbe,readMnqHistoricalProbe,validIntradayHistoricalProbe,readIntradayHistoricalProbe} from './ProjectXHistoricalProbe';
import {MirrorError} from './ProjectXAccountMirror';
const contractId='CON.F.US.MGC.Q26',signal=new AbortController().signal;
const json=(data:unknown)=>new Response(JSON.stringify(data));
test('fixed candidate and step allowlist rejects arbitrary history requests',()=>{
 assert.equal(validMgcHistoricalProbe({contractId,step:'1m'}),true);
 assert.equal(validMgcHistoricalProbe({contractId:'CON.F.US.MNQ.Z26',step:'1m'}),false);
 assert.equal(validMgcHistoricalProbe({contractId,step:'30m'}),false);
});
test('metadata can identify an inactive contract without modifying the chart catalogue',async()=>{
 const result=await readMgcHistoricalProbe('fixture',{contractId,step:'contract'},signal,(async(url,opts)=>{
  assert.equal(String(url),'https://api.topstepx.com/api/Contract/searchById');
  assert.deepEqual(JSON.parse(String(opts?.body)),{contractId});
  return json({success:true,errorCode:0,contract:{id:contractId,activeContract:false,name:'MGCQ6'}});
 }) as typeof fetch);
 assert.equal(result.status,'available');assert.equal(result.activeContract,false);
});
test('session probe uses the fixed half-open Chicago window and compares observed OHLC',async()=>{
 const result=await readMgcHistoricalProbe('fixture',{contractId,step:'1h'},signal,(async(url,opts)=>{
  assert.equal(String(url),'https://api.topstepx.com/api/History/retrieveBars');
  const body=JSON.parse(String(opts?.body));assert.equal(body.startTime,'2026-06-14T22:00:00.000Z');assert.equal(body.endTime,'2026-06-15T21:00:00.000Z');assert.equal(body.includePartialBar,false);assert.equal(body.unit,3);
  return json({success:true,errorCode:0,bars:[{t:'2026-06-15T20:00:00Z',o:4400,h:4480,l:4371.4,c:4419.6,v:20},{t:'2026-06-14T22:00:00Z',o:4375.7,h:4400,l:4375.7,c:4400,v:10},{t:'2026-06-15T21:00:00Z',o:5000,h:5000,l:5000,c:5000,v:1}]});
 }) as typeof fetch);
 assert.equal(result.status,'returned');assert.equal(result.count,2);
 assert.deepEqual(result.comparison,{differences:[0,0,0,0],exactOhlc:true,constantOffset:true});
});
test('successful empty history, provider rejection and authorization/rate limits stay distinct',async()=>{
 const run=(data:unknown)=>readMgcHistoricalProbe('fixture',{contractId,step:'5m'},signal,(async()=>json(data)) as typeof fetch);
 assert.equal((await run({success:true,errorCode:0,bars:[]})).status,'empty-history');
 assert.equal((await run({success:false,errorCode:42,errorMessage:'do not expose'})).status,'provider-rejected');
 await assert.rejects(readMgcHistoricalProbe('fixture',{contractId,step:'1m'},signal,(async()=>new Response('',{status:429,headers:{'Retry-After':'120'}})) as typeof fetch),e=>e instanceof MirrorError&&e.status===429&&e.retryAfterMs===120000);
});


test('roll overlap returns only fixed July and November dates with actual closes and volumes',async()=>{
 const result=await readMgcHistoricalProbe('fixture',{contractId,step:'roll-overlap'},signal,(async(url,opts)=>{
  const body=JSON.parse(String(opts?.body));assert.equal(body.unit,4);assert.equal(body.startTime,'2026-06-01T00:00:00.000Z');assert.equal(body.endTime,'2026-12-01T00:00:00.000Z');
  const bar=(t:string,c:number)=>({t,o:c,h:c,l:c,c,v:123});
  return json({success:true,errorCode:0,bars:[bar('2026-06-15T00:00:00Z',10),bar('2026-07-29T00:00:00Z',20),bar('2026-11-25T00:00:00Z',30)]});
 }) as typeof fetch);
 assert.equal(result.status,'returned');
 assert.deepEqual((result.overlap as {time:string;close:number}[]).map(b=>[b.time,b.close]),[['2026-07-29T00:00:00.000Z',20],['2026-11-25T00:00:00.000Z',30]]);
 assert.equal(validMgcHistoricalProbe({contractId:'CON.F.US.MGC.V26',step:'roll-overlap'}),false);
});


test('continuous prototype admits only its fixed deliveries, bounded hourly windows and daily history',async()=>{
 assert.equal(validMgcHistoricalProbe({contractId:'CON.F.US.MGC.V26',step:'continuous-daily'}),false);
 assert.equal(validMgcHistoricalProbe({contractId:'CON.F.US.MGC.G27',step:'continuous-roll-hourly'}),false);
 assert.equal(validMgcHistoricalProbe({contractId,step:'continuous-nov-hourly'}),false);
 const result=await readMgcHistoricalProbe('fixture',{contractId,step:'continuous-hourly'},signal,(async(url,opts)=>{
  const body=JSON.parse(String(opts?.body));assert.equal(body.unit,3);assert.equal(body.startTime,'2026-06-14T22:00:00.000Z');assert.equal(body.endTime,'2026-06-17T21:00:00.000Z');assert.equal(body.includePartialBar,false);
  return json({success:true,errorCode:0,bars:[{t:'2026-06-14T22:00:00Z',o:4287.4,h:4391.7,l:4283.1,c:4331.3,v:100}]});
 }) as typeof fetch);
 assert.equal(result.status,'returned');assert.equal((result.bars as unknown[]).length,1);
});

test('MNQ admits only fixed quarterly deliveries and daily/metadata steps',async()=>{
 const id='CON.F.US.MNQ.U26';
 assert.equal(validMnqHistoricalProbe({contractId:id,step:'contract'}),true);
 assert.equal(validMnqHistoricalProbe({contractId:id,step:'mnq-daily'}),true);
 assert.equal(validMnqHistoricalProbe({contractId:'CON.F.US.MNQ.H28',step:'mnq-daily'}),false);
 assert.equal(validMnqHistoricalProbe({contractId:id,step:'1m'}),false);
 assert.equal(validMnqHistoricalProbe({contractId,step:'mnq-daily'}),false);
 const report=await readMnqHistoricalProbe('fixture',{contractId:id,step:'mnq-daily'},signal,(async(url,opts)=>{
  assert.equal(String(url),'https://api.topstepx.com/api/History/retrieveBars');
  const body=JSON.parse(String(opts?.body));
  assert.equal(body.contractId,id);assert.equal(body.live,false);assert.equal(body.unit,4);
  assert.equal(body.startTime,'2026-06-01T00:00:00.000Z');assert.equal(body.endTime,'2026-12-08T00:00:00.000Z');assert.equal(body.includePartialBar,false);
  return json({success:true,errorCode:0,bars:[{t:'2026-06-15T00:00:00Z',o:100,h:101,l:99,c:100.25,v:123}]});
 }) as typeof fetch);
 assert.equal(report.status,'returned');assert.equal((report.bars as unknown[]).length,1);
 assert.equal(report.comparison,undefined);
});

test('MNQ hourly diagnostic is restricted to adjacent observed delivery pairs and fixed windows',async()=>{
 const id='CON.F.US.MNQ.U26';
 assert.equal(validMnqHistoricalProbe({contractId:id,step:'mnq-june-hourly'}),true);
 assert.equal(validMnqHistoricalProbe({contractId:id,step:'mnq-september-hourly'}),true);
 assert.equal(validMnqHistoricalProbe({contractId:'CON.F.US.MNQ.Z26',step:'mnq-june-hourly'}),false);
 assert.equal(validMnqHistoricalProbe({contractId:'CON.F.US.MNQ.M26',step:'mnq-september-hourly'}),false);
 const report=await readMnqHistoricalProbe('fixture',{contractId:id,step:'mnq-september-hourly'},signal,(async(url,opts)=>{
  const body=JSON.parse(String(opts?.body));
  assert.equal(body.unit,3);assert.equal(body.startTime,'2026-09-14T00:00:00.000Z');assert.equal(body.endTime,'2026-09-16T22:00:00.000Z');assert.equal(body.includePartialBar,false);
  return json({success:true,errorCode:0,bars:[{t:'2026-09-14T22:00:00Z',o:100,h:101,l:99,c:100.25,v:123}]});
 }) as typeof fetch);
 assert.equal(report.status,'returned');assert.equal((report.bars as unknown[]).length,1);
});

test('March MNQ holdout admits only H26/M26 and the fixed completed daily window',async()=>{
 const id='CON.F.US.MNQ.H26';
 assert.equal(validMnqHistoricalProbe({contractId:id,step:'contract'}),true);
 assert.equal(validMnqHistoricalProbe({contractId:id,step:'mnq-daily'}),false);
 assert.equal(validMnqHistoricalProbe({contractId:'CON.F.US.MNQ.U26',step:'mnq-march-daily'}),false);
 const r=await readMnqHistoricalProbe('fixture',{contractId:id,step:'mnq-march-daily'},signal,(async(_url,opts)=>{
  const body=JSON.parse(String(opts?.body));assert.equal(body.unit,4);assert.equal(body.startTime,'2026-03-01T00:00:00.000Z');assert.equal(body.endTime,'2026-04-01T00:00:00.000Z');assert.equal(body.includePartialBar,false);
  return json({success:true,errorCode:0,bars:[]});
 }) as typeof fetch);
 assert.equal(r.status,'empty-history');
});

test('March coverage follow-up is bounded to the same two deliveries, daily and hourly windows',async()=>{
 const id='CON.F.US.MNQ.H26';
 for(const step of ['mnq-spring-daily','mnq-march-edge-hourly'] as const){
  assert.equal(validMnqHistoricalProbe({contractId:id,step}),true);
  assert.equal(validMnqHistoricalProbe({contractId:'CON.F.US.MNQ.Z26',step}),false);
  const result=await readMnqHistoricalProbe('fixture',{contractId:id,step},signal,(async(_url,opts)=>{
   const b=JSON.parse(String(opts?.body)),daily=step==='mnq-spring-daily';
   assert.equal(b.unit,daily?4:3);
   assert.equal(b.startTime,daily?'2026-02-01T00:00:00.000Z':'2026-03-12T00:00:00.000Z');
   assert.equal(b.endTime,daily?'2026-04-01T00:00:00.000Z':'2026-03-18T00:00:00.000Z');
   return json({success:true,errorCode:0,bars:[]});
  }) as typeof fetch);
  assert.equal(result.status,'empty-history');
 }
});

test('intraday coverage windows are allowlisted by exact delivery, date and resolution',async()=>{
 const id='CON.F.US.MGC.Z26';
 assert.equal(validIntradayHistoricalProbe({contractId:id,step:'intraday-2026-11-24-5m'}),true);
 assert.equal(validIntradayHistoricalProbe({contractId:'CON.F.US.MGC.G27',step:'intraday-2026-11-24-5m'}),false);
 assert.equal(validIntradayHistoricalProbe({contractId:id,step:'intraday-2026-11-23-5m'}),false);
 for(const [tf,unit,unitNumber] of [['1m',2,1],['5m',2,5],['1h',3,1]] as const){
  const r=await readIntradayHistoricalProbe('fixture',{contractId:id,step:'intraday-2026-11-24-'+tf},signal,(async(_url,opts)=>{
   const b=JSON.parse(String(opts?.body));
   assert.equal(b.unit,unit);assert.equal(b.unitNumber,unitNumber);assert.equal(b.startTime,'2026-11-24T14:00:00.000Z');assert.equal(b.endTime,'2026-11-24T16:00:00.000Z');assert.equal(b.includePartialBar,false);
   return json({success:true,errorCode:0,bars:[{t:'2026-11-24T14:00:00Z',o:100,h:101,l:99,c:100,v:2},{t:'2026-11-24T16:00:00Z',o:100,h:101,l:99,c:100,v:2}]});
  }) as typeof fetch);
  assert.equal(r.status,'returned');assert.equal(r.count,1);
 }
});

test('retention experiment requests only the allowed same-contract dates and genuine 15/30-minute resolution',async()=>{
 const id='CON.F.US.MNQ.Z26';
 assert.equal(validIntradayHistoricalProbe({contractId:id,step:'intraday-2026-10-08-15m'}),true);
 assert.equal(validIntradayHistoricalProbe({contractId:'CON.F.US.MNQ.U26',step:'intraday-2026-10-08-15m'}),false);
 assert.equal(validIntradayHistoricalProbe({contractId:id,step:'intraday-2026-10-09-15m'}),false);
 for(const minutes of [15,30]){
  const r=await readIntradayHistoricalProbe('fixture',{contractId:id,step:'intraday-2026-10-08-'+minutes+'m'},signal,(async(_url,opts)=>{
   const b=JSON.parse(String(opts?.body));
   assert.equal(b.unit,2);assert.equal(b.unitNumber,minutes);assert.equal(b.startTime,'2026-10-08T14:00:00.000Z');assert.equal(b.endTime,'2026-10-08T16:00:00.000Z');
   return json({success:true,errorCode:0,bars:[{t:'2026-10-08T14:00:00Z',o:100,h:101,l:99,c:100,v:2}]});
  }) as typeof fetch);
  assert.equal(r.status,'returned');assert.equal(r.count,1);
 }
});

test('intraday rollover diagnostic requests only the exact old/new hours around the MGC maintenance break',async()=>{
 for(const [side,id,start,end] of [['old','CON.F.US.MGC.Z26','2026-11-24T21:00:00.000Z','2026-11-24T22:00:00.000Z'],['new','CON.F.US.MGC.G27','2026-11-24T23:00:00.000Z','2026-11-25T00:00:00.000Z']]){
  for(const [tf,unit,unitNumber] of [['1m',2,1],['5m',2,5],['15m',2,15],['30m',2,30],['1h',3,1]] as const){
   const step='intraday-mgc-roll-'+side+'-'+tf;
   assert.equal(validIntradayHistoricalProbe({contractId:id,step}),true);
   assert.equal(validIntradayHistoricalProbe({contractId:'CON.F.US.MGC.Q26',step}),false);
   const r=await readIntradayHistoricalProbe('fixture',{contractId:id,step},signal,(async(_url,opts)=>{
    const b=JSON.parse(String(opts?.body));assert.equal(b.startTime,start);assert.equal(b.endTime,end);assert.equal(b.unit,unit);assert.equal(b.unitNumber,unitNumber);assert.equal(b.includePartialBar,false);
    return json({success:true,errorCode:0,bars:[{t:start,o:100,h:101,l:99,c:100,v:2},{t:end,o:100,h:101,l:99,c:100,v:2}]});
   }) as typeof fetch);
   assert.equal(r.count,1);
  }
 }
});
