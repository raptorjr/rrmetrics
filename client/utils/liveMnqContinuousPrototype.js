// Bounded research prototype, not a published rollover policy or execution series.
const ids=['M26','U26','Z26'].map(x=>'CON.F.US.MNQ.'+x);
const dailyBounds=['2026-06-15','2026-09-15'];
const hourlyBounds=['2026-06-14T22:00:00.000Z','2026-09-14T22:00:00.000Z'];
const anchors=['2026-06-12T00:00:00.000Z','2026-09-14T00:00:00.000Z'];
const expectedGaps=[1173,1177];
const fields=['open','high','low','close'];
const dailyDates=['2026-06-08','2026-06-11','2026-06-12','2026-06-15','2026-06-16','2026-08-10','2026-09-14','2026-09-15','2026-09-16','2026-11-30','2026-12-07'];
const hourTimes=['2026-06-11T14:00:00.000Z','2026-06-12T20:00:00.000Z','2026-06-14T22:00:00.000Z','2026-06-15T14:00:00.000Z','2026-09-14T14:00:00.000Z','2026-09-14T20:00:00.000Z','2026-09-14T22:00:00.000Z','2026-09-15T14:00:00.000Z'];
const validTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t;
const validBar=b=>b&&validTime(b.time)&&fields.every(k=>Number.isSafeInteger(b[k]*4))&&Number.isFinite(b.volume)&&b.volume>=0&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close,b.high);
function buildMnqContinuousPrototype(results,rollAnalysis){
 const issues=[],daily=new Map(),hourly=new Map();
 for(const id of ids){
  const meta=results.find(r=>r.contractId===id&&r.step==='contract');
  if(meta?.status!=='available'||meta.tickSize!==.25||meta.symbolId!=='F.US.MNQ')issues.push({contractId:id,status:'missing-or-incompatible-metadata'});
 }
 for(const r of results){
  if(!ids.includes(r.contractId)||!['mnq-daily','mnq-june-hourly','mnq-september-hourly'].includes(r.step))continue;
  if(r.status!=='returned'||r.limitReached||!Array.isArray(r.bars)||r.bars.some(b=>!validBar(b))){
   issues.push({contractId:r.contractId,step:r.step,status:'unusable-history',providerStatus:r.status});continue;
  }
  const target=r.step==='mnq-daily'?daily:hourly;
  const map=target.get(r.contractId)??new Map();
  for(const b of r.bars){
   if(map.has(b.time)&&fields.concat('volume').some(k=>map.get(b.time)[k]!==b[k])){issues.push({contractId:r.contractId,step:r.step,status:'conflicting-bar',time:b.time});map.delete(b.time);continue;}
   map.set(b.time,b);
  }
  target.set(r.contractId,map);
 }
 const rolls=anchors.map((anchor,i)=>{
  const a=daily.get(ids[i])?.get(anchor),b=daily.get(ids[i+1])?.get(anchor);
  const candidate=rollAnalysis?.pairs?.find(p=>p.from===ids[i]&&p.to===ids[i+1])?.candidates?.find(c=>c.previousTime===anchor&&c.crossoverTime===dailyBounds[i]+'T00:00:00.000Z');
  const gapTicks=a&&b?(b.close-a.close)*4:null;
  // Re-observe the crossover and gap before producing any adjusted samples.
  const confirmed=candidate?.previousCloseGapTicks===gapTicks&&gapTicks===expectedGaps[i];
  return {from:ids[i],to:ids[i+1],anchor,crossover:dailyBounds[i],oldClose:a?.close??null,newClose:b?.close??null,gapTicks,status:confirmed?'reproduced':'missing-or-changed-evidence'};
 });
 const metadataOk=!issues.some(x=>x.status==='missing-or-incompatible-metadata');
 const offsets=[rolls.every(r=>r.status==='reproduced')?rolls[0].gapTicks+rolls[1].gapTicks:null,rolls[1].status==='reproduced'?rolls[1].gapTicks:null,0];
 const sample=(time,source,bounds)=>{
  const i=time<bounds[0]?0:time<bounds[1]?1:2,id=ids[i],bar=source.get(id)?.get(time);
  if(!metadataOk||offsets[i]===null||!bar)return {time,contractId:id,bar:null};
  return {time,contractId:id,bar:{time,contractId:id,adjustment:offsets[i]/4,raw:Object.fromEntries(fields.map(k=>[k,bar[k]])),...Object.fromEntries(fields.map(k=>[k,(bar[k]*4+offsets[i])/4])),volume:bar.volume}};
 };
 const samples=dailyDates.map(date=>({date,...sample(date+'T00:00:00.000Z',daily,dailyBounds)}));
 const hourSamples=hourTimes.map(time=>sample(time,hourly,hourlyBounds));
 return {status:issues.length||rolls.some(r=>r.status!=='reproduced')||[...samples,...hourSamples].some(s=>!s.bar)?'partial':'prototype',rolls,segments:ids.map((contractId,i)=>({contractId,from:i?dailyBounds[i-1]:'2026-06-01',until:dailyBounds[i]??'2026-12-08',adjustmentTicks:offsets[i],adjustment:offsets[i]===null?null:offsets[i]/4})),samples,hourSamples,issues,limitations:['Fixed candidate cutovers, not independently verified TopstepX rolls.','Native daily holiday grouping not repaired.','Hourly history limited to explicit sample windows.','No interpolation or minute reconstruction.']};
}
module.exports={buildMnqContinuousPrototype};
