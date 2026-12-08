// Investigation only. Native bars retain original timestamps, contract ID
// and price provenance. This module is not an execution-price source.
const ids=['Q26','Z26','G27'].map(x=>'CON.F.US.MGC.'+x);
const dayBoundaries=['2026-07-29','2026-11-25'];
// 17:00 America/Chicago on the preceding calendar date; these particular
// dates are known DST/standard-time fixtures, not a general calendar.
const hourBoundaries=['2026-07-28T22:00:00.000Z','2026-11-24T23:00:00.000Z'];
const fields=['open','high','low','close'];
const ticks=n=>Math.round(n*10);
const validPrice=n=>Number.isFinite(n)&&Math.abs(n*10-ticks(n))<1e-6;
function buildMgcContinuousPrototype(results){
 const daily=new Map(),hourly=new Map(),issues=[];
 for(const r of results){
  if(!ids.includes(r.contractId)||!r.step.startsWith('continuous-'))continue;
  if(r.status!=='returned'||r.limitReached||!Array.isArray(r.bars)){issues.push({contractId:r.contractId,step:r.step,status:r.status,limitReached:!!r.limitReached});continue;}
  const target=r.step==='continuous-daily'?daily:hourly;
  if(!target.has(r.contractId))target.set(r.contractId,new Map());
  const map=target.get(r.contractId);
  for(const b of r.bars){
   if(typeof b.time!=='string'||!Number.isFinite(Date.parse(b.time))||new Date(b.time).toISOString()!==b.time||!fields.every(k=>validPrice(b[k]))||!Number.isFinite(b.volume)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)){issues.push({contractId:r.contractId,step:r.step,status:'invalid-bar'});continue;}
   const previous=map.get(b.time);
   if(previous&&JSON.stringify(previous)!==JSON.stringify(b)){issues.push({contractId:r.contractId,step:r.step,status:'conflicting-bar',time:b.time});continue;}
   map.set(b.time,b);
  }
 }
 const roll=(i,date)=>{
  const time=date+'T00:00:00.000Z',a=daily.get(ids[i])?.get(time),b=daily.get(ids[i+1])?.get(time);
  if(!a||!b)return {from:ids[i],to:ids[i+1],anchor:time,status:'missing-anchor',gapTicks:null};
  return {from:ids[i],to:ids[i+1],anchor:time,oldClose:a.close,newClose:b.close,gapTicks:ticks(b.close)-ticks(a.close),status:'available'};
 };
 const rolls=[roll(0,'2026-07-28'),roll(1,'2026-11-24')];
 const offsets=[rolls.every(r=>r.gapTicks!==null)?rolls[0].gapTicks+rolls[1].gapTicks:null,rolls[1].gapTicks,0];
 const select=(time,bounds)=>time<bounds[0]?0:time<bounds[1]?1:2;
 const stitch=(source,bounds,isDaily)=>{
  const out=[];
  for(let i=0;i<ids.length;i++){
   if(offsets[i]===null)continue;
   for(const b of source.get(ids[i])?.values()??[]){
    if(isDaily&&(b.time<'2026-06-01'||b.time>='2026-12-01'))continue;
    if(select(b.time,bounds)!==i)continue;
    const adjusted=Object.fromEntries(fields.map(k=>[k,(ticks(b[k])+offsets[i])/10]));
    out.push({time:b.time,contractId:ids[i],adjustment:offsets[i]/10,raw:Object.fromEntries(fields.map(k=>[k,b[k]])),...adjusted,volume:b.volume});
   }
  }
  return out.sort((a,b)=>a.time.localeCompare(b.time));
 };
 const dailySeries=stitch(daily,dayBoundaries,true),hourlySeries=stitch(hourly,hourBoundaries,false);
 const dates=['2026-06-15','2026-06-16','2026-07-28','2026-07-29','2026-08-10','2026-08-11','2026-11-24','2026-11-25','2026-11-27','2026-11-30'];
 const samples=dates.map(date=>({date,bar:dailySeries.find(b=>b.time===date+'T00:00:00.000Z')??null}));
 // June is the calibration fixture; the others must be independently compared.
 const june=samples[0].bar,reference=[4375.7,4480,4371.4,4419.6];
 const calibration=june?{date:dates[0],residuals:fields.map((k,i)=>(ticks(june[k])-ticks(reference[i]))/10),exact:fields.every((k,i)=>ticks(june[k])===ticks(reference[i]))}:null;
 const hourSamples=['2026-06-15T14:00:00.000Z','2026-07-28T20:00:00.000Z','2026-07-28T22:00:00.000Z','2026-07-29T14:00:00.000Z','2026-08-10T14:00:00.000Z','2026-11-24T21:00:00.000Z','2026-11-24T23:00:00.000Z','2026-11-25T15:00:00.000Z','2026-11-27T15:00:00.000Z','2026-11-30T15:00:00.000Z'].map(time=>({time,bar:hourlySeries.find(b=>b.time===time)??null}));
 // Do not claim missing sessions are closed-market periods. Count only
 // returned rows; native Thanksgiving daily grouping is still unresolved here.
 return {status:issues.length||offsets.some(n=>n===null)?'partial':'prototype',rolls,segments:ids.map((contractId,i)=>({contractId,from:i?dayBoundaries[i-1]:'2026-06-01',until:dayBoundaries[i]??'2026-12-01',adjustment:offsets[i]===null?null:offsets[i]/10,dailyCount:dailySeries.filter(b=>b.contractId===contractId).length,hourlyCount:hourlySeries.filter(b=>b.contractId===contractId).length})),calibration,samples,hourSamples,dailySeries,hourlySeries,issues,limitations:['Candidate roll dates, not proven general policy.','Native daily Thanksgiving grouping not repaired in this prototype.','Hourly coverage consists only of fixed sample windows.','No minute data or inferred missing candles.']};
}
module.exports={buildMgcContinuousPrototype};
