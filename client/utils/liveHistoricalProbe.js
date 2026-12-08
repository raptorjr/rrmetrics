// Fixed sequential experiment. Do not replay private browser endpoints.
const contracts=['Q26','V26','Z26','G27'].map(x=>'CON.F.US.MGC.'+x);
const steps=['contract','1m','5m','1h','1d'];
const localCodes=['mirror_busy','mirror_cooldown','chart_budget'];
const wait=(ms,signal)=>new Promise((resolve,reject)=>{
 if(signal.aborted){reject(Error('Cancelled'));return;}
 const finish=()=>{signal.removeEventListener('abort',abort);resolve();};
 const timer=setTimeout(finish,ms);
 const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(Error('Cancelled'));};
 signal.addEventListener('abort',abort,{once:true});
});
const coveragePlan=contracts.flatMap(contractId=>steps.map(step=>({contractId,step})));
const rollPlan=contracts.filter(id=>!id.endsWith('.V26')).map(contractId=>({contractId,step:'roll-overlap'}));
async function runProbe(plan,meta,request,signal,onProgress,sleep){
 const report={version:1,...meta,totalSteps:plan.length,results:[],stopped:null};
 for(const {contractId,step} of plan){
  if(signal.aborted){report.stopped='cancelled';return report;}
  onProgress(report.results.length,report.totalSteps,contractId,step);
  let value;
  for(let attempt=0;attempt<3;attempt++){
   try{
    value=await request('market-history-probe',{probe:{contractId,step}},signal);
    if(!value||value.contractId!==contractId||value.step!==step||typeof value.status!=='string'){report.stopped='invalid-diagnostic-response';return report;}
    break;
   }catch(error){
    if(signal.aborted){report.stopped='cancelled';return report;}
    if(error.status===429&&localCodes.includes(error.code)&&attempt<2&&error.retryAfterMs<=35000){
     try{await sleep(error.retryAfterMs+250,signal);}catch{report.stopped='cancelled';return report;}
     continue;
    }
    report.stopped=error.status===429?(localCodes.includes(error.code)?'local-budget-or-busy':'provider-backoff'):[401,403,404].includes(error.status)?'access-unavailable':'request-failed';
    return report;
   }
  }
  report.results.push(value);
 }
 return report;
}
function runHistoricalProbe(request,signal,onProgress=()=>{},sleep=wait){
 return runProbe(coveragePlan,{experiment:'MGC June 15 2026',referenceOhlc:[4375.7,4480,4371.4,4419.6]},request,signal,onProgress,sleep);
}
// Evaluate only synchronized provider timestamps, using integer ticks.
// The crossover dates were observed in the previous volume probe; they
// are not independently confirmed TopstepX rollover dates.
function analyzeMgcRollOverlap(results){
 const targetTicks=883;
 const ticks=value=>Math.round(value*10);
 const byContract=new Map(results.filter(r=>r.step==='roll-overlap'&&r.status==='returned'&&Array.isArray(r.overlap)&&!r.limitReached).map(r=>[r.contractId,new Map(r.overlap.filter(b=>typeof b.time==='string'&&Number.isFinite(b.close)&&Number.isFinite(b.open)&&Number.isFinite(b.volume)).map(b=>[b.time,b]))]));
 const compare=(from,to,start,end,previous,crossover)=>{
  const old=byContract.get('CON.F.US.MGC.'+from),next=byContract.get('CON.F.US.MGC.'+to),rows=[];
  if(old&&next)for(const [time,a] of old){
   if(time<start||time>=end)continue;
   const b=next.get(time);if(!b)continue;
   rows.push({time,oldClose:a.close,newClose:b.close,oldVolume:a.volume,newVolume:b.volume,closeGapTicks:ticks(b.close)-ticks(a.close),openGapTicks:ticks(b.open)-ticks(a.open)});
  }
  rows.sort((a,b)=>a.time.localeCompare(b.time));
  return {from,to,previousSession:previous,crossover,rows};
 };
 const july=compare('Q26','Z26','2026-07-24','2026-08-01','2026-07-28','2026-07-29');
 const november=compare('Z26','G27','2026-11-19','2026-12-01','2026-11-24','2026-11-25');
 const summarize=(a,b,field,rule)=>{
  if(!a||!b)return {rule,status:'missing-overlap'};
  const adjustmentTicks=a[field]+b[field];
  return {rule,julyTime:a.time,novemberTime:b.time,julyGap:a[field]/10,novemberGap:b[field]/10,adjustment:adjustmentTicks/10,residual:(adjustmentTicks-targetTicks)/10,exact:adjustmentTicks===targetTicks};
 };
 const find=(series,day)=>series.rows.find(r=>r.time.slice(0,10)===day);
 const hypotheses=[
  summarize(find(july,july.previousSession),find(november,november.previousSession),'closeGapTicks','previous-session close'),
  summarize(find(july,july.crossover),find(november,november.crossover),'closeGapTicks','crossover-session close'),
  summarize(find(july,july.crossover),find(november,november.crossover),'openGapTicks','crossover-session open')
 ];
 const matches=[];
 for(const a of july.rows)for(const b of november.rows)if(a.closeGapTicks+b.closeGapTicks===targetTicks)matches.push(summarize(a,b,'closeGapTicks','exploratory same-date close pair'));
 return {targetAdjustment:targetTicks/10,tickSize:.1,july,november,hypotheses,exploratoryExactClosePairs:matches,closePairsTested:july.rows.length*november.rows.length};
}
async function runMgcRollProbe(request,signal,onProgress=()=>{},sleep=wait){
 const report=await runProbe(rollPlan,{experiment:'MGC 2026 rollover adjustment',referenceAdjustment:88.3},request,signal,onProgress,sleep);
 return {...report,analysis:analyzeMgcRollOverlap(report.results)};
}
const prototypePlan=rollPlan.flatMap(({contractId})=>[{contractId,step:'continuous-daily'},{contractId,step:'continuous-hourly'}]).concat(
 ['Q26','Z26'].map(s=>({contractId:'CON.F.US.MGC.'+s,step:'continuous-roll-hourly'})),
 ['Z26','G27'].map(s=>({contractId:'CON.F.US.MGC.'+s,step:'continuous-nov-hourly'}))
);
async function runMgcContinuousProbe(request,signal,onProgress=()=>{},sleep=wait){
 const {buildMgcContinuousPrototype}=require('./liveMgcContinuousPrototype');
 const report=await runProbe(prototypePlan,{experiment:'MGC continuous history prototype'},request,signal,onProgress,sleep);
 const analysis=buildMgcContinuousPrototype(report.results);
 // Compact clipboard report: samples retain both raw and adjusted OHLCV.
 // The full reconstructed series stays only in transient browser memory.
 const {dailySeries,hourlySeries,...summary}=analysis;
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis:{...summary,dailyCount:dailySeries.length,hourlyCount:hourlySeries.length}};
}
async function runMgcRegistrySetup(request,signal,onProgress=()=>{},sleep=wait){
 const plan=contracts.map(contractId=>({contractId,step:'contract'}));
 const report=await runProbe(plan,{experiment:'MGC contract registry setup'},request,signal,onProgress,sleep);
 if(signal.aborted)return report;
 // A partial or failed lookup must never be presented as a successful setup.
 // Read local records even if provider throttled; never auto-retry the provider.
 const complete=!report.stopped&&report.results.length===plan.length&&report.results.every(r=>r.status==='available'&&r.registryStatus==='recorded');
 onProgress(report.results.length,plan.length,'MGC',complete?'record map':'inspect stored records');
 try{
  const registry=await request('market-registry',{action:complete?'register-mgc':'inspect'},signal);
  return {...report,registry};
 }catch{ return {...report,stopped:report.stopped??'registry-unavailable'}; }
}

const mnqContracts=['M26','U26','Z26','H27'].map(x=>'CON.F.US.MNQ.'+x);
async function runMnqRegistrySetup(request,signal,onProgress=()=>{},sleep=wait){
 const plan=mnqContracts.slice(0,3).map(contractId=>({contractId,step:'contract'}));
 const report=await runProbe(plan,{experiment:'MNQ verified June–December registry setup'},request,signal,onProgress,sleep);
 if(signal.aborted)return report;
 const complete=!report.stopped&&report.results.length===plan.length&&report.results.every(r=>r.status==='available'&&r.registryStatus==='recorded'&&r.tickSize===.25&&r.symbolId==='F.US.MNQ');
 onProgress(report.results.length,plan.length,'MNQ',complete?'record map':'inspect stored records');
 try{return {...report,registry:await request('market-registry',{action:complete?'register-mnq':'inspect-mnq'},signal)};}
 catch{return {...report,stopped:report.stopped??'registry-unavailable'};}
}
const mnqPlan=mnqContracts.flatMap(contractId=>[{contractId,step:'contract'},{contractId,step:'mnq-daily'}]);
const {analyzeRollCandidates,candidateOffsets}=require('./liveRollCandidates');
function analyzeMnqRollCandidates(results){
 return analyzeRollCandidates({contractIds:mnqContracts,tickSize:.25,symbolId:'F.US.MNQ',dailyStep:'mnq-daily',results});
}
const holdoutIds=['H26','M26'].map(x=>'CON.F.US.MNQ.'+x);
const holdoutPlan=holdoutIds.flatMap(contractId=>[{contractId,step:'contract'},{contractId,step:'mnq-march-daily'}]);
async function runMnqHoldoutProbe(request,signal,onProgress=()=>{},sleep=wait){
 const report=await runProbe(holdoutPlan,{experiment:'MNQ March 2026 out-of-sample rollover'},request,signal,onProgress,sleep);
 const analysis=analyzeRollCandidates({contractIds:holdoutIds,tickSize:.25,symbolId:'F.US.MNQ',dailyStep:'mnq-march-daily',results:report.results});
 const offsets=report.stopped?null:candidateOffsets(analysis,holdoutIds,holdoutIds[1]);
 const rows=report.results.filter(r=>r.step==='mnq-march-daily'&&r.status==='returned'&&!r.limitReached&&Array.isArray(r.bars));
 const cut=analysis.pairs[0]?.candidates[0]?.crossoverTime,samples=[];
 // Conditional projection to Z26: prior sample-supported M26 offset is +2350 ticks.
 if(offsets&&cut){
  const dates=[...new Set(rows.flatMap(r=>r.bars.map(b=>b.time)))].sort(),i=dates.indexOf(cut);
  if(i>=0)for(const time of dates.slice(Math.max(0,i-3),i+3)){
   const j=time<cut?0:1,contractId=holdoutIds[j];
   const b=rows.find(r=>r.contractId===contractId)?.bars.find(b=>b.time===time);
   const adjustmentTicks=offsets[j].adjustmentTicks+2350,fields=['open','high','low','close'];
   if(!b||!fields.every(k=>Number.isSafeInteger(b[k]*4+adjustmentTicks)))samples.push({time,contractId,bar:null});
   else samples.push({time,contractId,adjustmentTicks,bar:{...Object.fromEntries(fields.map(k=>[k,(b[k]*4+adjustmentTicks)/4])),volume:b.volume}});
  }
 }
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis:{...analysis,offsetsRelativeToM26:offsets,conditionalZ26Samples:samples}};
}

const holdoutCoveragePlan=holdoutIds.flatMap(contractId=>[{contractId,step:'contract'},{contractId,step:'mnq-spring-daily'},{contractId,step:'mnq-march-edge-hourly'}]);
async function runMnqHoldoutCoverage(request,signal,onProgress=()=>{},sleep=wait){
 const report=await runProbe(holdoutCoveragePlan,{experiment:'MNQ March coverage and rollover follow-up'},request,signal,onProgress,sleep);
 const analysis=analyzeRollCandidates({contractIds:holdoutIds,tickSize:.25,symbolId:'F.US.MNQ',dailyStep:'mnq-spring-daily',results:report.results});
 const pair=analysis.pairs[0],offsets=report.stopped?null:candidateOffsets(analysis,holdoutIds,holdoutIds[1]);
 const usable=r=>r?.status==='returned'&&!r.limitReached&&Array.isArray(r.bars);
 const daily=holdoutIds.map(id=>report.results.find(r=>r.contractId===id&&r.step==='mnq-spring-daily'));
 const maps=daily.map(r=>new Map(usable(r)?r.bars.map(b=>[b.time,b]):[]));
 const dates=[...new Set(maps.flatMap(m=>[...m.keys()]))].sort();
 const aligned=(a,b)=>Number.isSafeInteger(a?.close*4)&&Number.isSafeInteger(b?.close*4);
 const evidence=dates.map(time=>{
  const a=maps[0].get(time),b=maps[1].get(time);
  return {date:time.slice(0,10),oldVolume:a?.volume??null,newVolume:b?.volume??null,closeGapTicks:aligned(a,b)?(b.close-a.close)*4:null};
 });
 const paired=dates.filter(t=>maps.every(m=>m.has(t))),last=paired.at(-1);
 const lastOld=[...maps[0].keys()].sort().at(-1),nextOnly=last&&dates.find(t=>t>last&&maps[1].has(t)&&!maps[0].has(t));
 const anchor=last?evidence.find(e=>e.date===last.slice(0,10)):null;
 const boundary=last&&last===lastOld&&nextOnly?{status:'coverage-boundary-only',lastShared:last,firstNewOnly:nextOnly,lastSharedCloseGapTicks:anchor?.closeGapTicks??null,lastSharedOldVolume:anchor?.oldVolume??null,lastSharedNewVolume:anchor?.newVolume??null}:null;
 // Comparison samples from an observed candidate, or explicitly conditional
 // coverage-edge hypothesis. Missing rows are never interpreted as zero volume.
 const cut=offsets?pair.candidates[0].crossoverTime:boundary?.firstNewOnly;
 const gap=offsets?offsets[0].adjustmentTicks:boundary?.lastSharedCloseGapTicks;
 const valid= !report.stopped&&pair.status==='observed-overlap'&&Number.isSafeInteger(gap)&&cut&&(offsets||pair.decision==='no-observed-crossover'&&boundary.lastSharedOldVolume>0&&boundary.lastSharedNewVolume>0);
 const fields=['open','high','low','close'];
 const sample=(time,source)=>{
  const i=time<cut?0:1,b=source[i].get(time),adjustmentTicks=(i===0?gap:0)+2350;
  return {time,contractId:holdoutIds[i],adjustmentTicks,bar:b&&fields.every(k=>Number.isSafeInteger(b[k]*4+adjustmentTicks))?{...Object.fromEntries(fields.map(k=>[k,(b[k]*4+adjustmentTicks)/4])),volume:b.volume}:null};
 };
 const dailySamples=[],hourSamples=[];
 const hourRows=holdoutIds.map(id=>report.results.find(r=>r.contractId===id&&r.step==='mnq-march-edge-hourly'));
 const hourMaps=hourRows.map(r=>new Map(usable(r)?r.bars.map(b=>[b.time,b]):[]));
 // March 2026 is after the US DST transition. Only compare fixed known
 // window cutovers; no general session-calendar inference is made here.
 const hourCut=cut&&cut>='2026-03-12'&&cut<'2026-03-18'?new Date(Date.parse(cut)-2*3600000).toISOString():null;
 if(valid){
  const index=dates.indexOf(cut);
  for(const t of dates.slice(Math.max(0,index-3),index+3))dailySamples.push(sample(t,maps));
  const hourlyTimes=[...new Set(hourMaps.flatMap(m=>[...m.keys()]))].sort();
  const before=hourCut?hourlyTimes.filter(t=>t<hourCut).slice(-2):[],after=hourCut?hourlyTimes.filter(t=>t>=hourCut).slice(0,2):[];
  for(const t of [...before,...after]){
   const i=t<hourCut?0:1,b=hourMaps[i].get(t),adjustmentTicks=(i===0?gap:0)+2350;
   hourSamples.push({time:t,contractId:holdoutIds[i],adjustmentTicks,bar:b&&fields.every(k=>Number.isSafeInteger(b[k]*4+adjustmentTicks))?{...Object.fromEntries(fields.map(k=>[k,(b[k]*4+adjustmentTicks)/4])),volume:b.volume}:null});
  }
 }
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis:{...analysis,offsetsRelativeToM26:offsets,coverageBoundary:boundary,dailyEvidence:evidence.slice(0,65),hourlyCoverage:hourRows.map((r,i)=>({contractId:holdoutIds[i],status:r?.status??'missing',count:hourMaps[i].size,first:[...hourMaps[i].keys()].sort()[0]??null,last:[...hourMaps[i].keys()].sort().at(-1)??null})),comparison:valid?{hypothesis:offsets?'observed-volume-crossover':'unverified-coverage-boundary',cutoverDate:cut,hourCutover:hourCut,priorGapTicks:gap,conditionalZ26DailySamples:dailySamples,conditionalZ26HourSamples:hourSamples}:null}};
}

async function runMnqRollProbe(request,signal,onProgress=()=>{},sleep=wait){
 const report=await runProbe(mnqPlan,{experiment:'MNQ quarterly delivery overlap June–December 2026'},request,signal,onProgress,sleep);
 const analysis=analyzeMnqRollCandidates(report.results);
 // Full daily rows are transient; export only coverage and candidate evidence.
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis};
}


const mnqPrototypePlan=mnqPlan.filter(p=>!p.contractId.endsWith('.H27')).concat(
 ['M26','U26'].map(s=>({contractId:'CON.F.US.MNQ.'+s,step:'mnq-june-hourly'})),
 ['U26','Z26'].map(s=>({contractId:'CON.F.US.MNQ.'+s,step:'mnq-september-hourly'}))
);
async function runMnqContinuousProbe(request,signal,onProgress=()=>{},sleep=wait){
 const {buildMnqContinuousPrototype}=require('./liveMnqContinuousPrototype');
 const report=await runProbe(mnqPrototypePlan,{experiment:'MNQ continuous history prototype'},request,signal,onProgress,sleep);
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis:buildMnqContinuousPrototype(report.results,analyzeMnqRollCandidates(report.results))};
}

const intradayPlan=[{"contractId":"CON.F.US.MGC.Z26","step":"intraday-2026-11-24-1m"},{"contractId":"CON.F.US.MGC.Z26","step":"intraday-2026-11-24-5m"},{"contractId":"CON.F.US.MGC.Z26","step":"intraday-2026-11-24-1h"},{"contractId":"CON.F.US.MGC.G27","step":"intraday-2026-11-25-1m"},{"contractId":"CON.F.US.MGC.G27","step":"intraday-2026-11-25-5m"},{"contractId":"CON.F.US.MGC.G27","step":"intraday-2026-11-25-1h"},{"contractId":"CON.F.US.MNQ.U26","step":"intraday-2026-09-14-1m"},{"contractId":"CON.F.US.MNQ.U26","step":"intraday-2026-09-14-5m"},{"contractId":"CON.F.US.MNQ.U26","step":"intraday-2026-09-14-1h"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-09-15-1m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-09-15-5m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-09-15-1h"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-12-07-1m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-12-07-5m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-12-07-1h"}];
async function runIntradayCoverageProbe(request,signal,onProgress=()=>{},sleep=wait){
 const {summarizeIntraday}=require('./liveIntradayCoverage');
 const report=await runProbe(intradayPlan,{experiment:'MGC and MNQ native intraday coverage'},request,signal,onProgress,sleep);
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis:summarizeIntraday(intradayPlan,report.results)};
}
const retentionPlan=[{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-08-1m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-08-5m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-08-15m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-08-30m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-08-1h"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-23-1m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-23-5m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-23-15m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-23-30m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-10-23-1h"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-06-1m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-06-5m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-06-15m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-06-30m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-06-1h"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-09-1m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-09-5m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-09-15m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-09-30m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-11-09-1h"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-09-15-15m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-09-15-30m"},{"contractId":"CON.F.US.MNQ.Z26","step":"intraday-2026-09-15-1h"}];
async function runIntradayRetentionProbe(request,signal,onProgress=()=>{},sleep=wait){
 const {summarizeIntraday}=require('./liveIntradayCoverage');
 const report=await runProbe(retentionPlan,{experiment:'MNQ same-contract intraday retention and native intermediate intervals'},request,signal,onProgress,sleep);
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis:summarizeIntraday(retentionPlan,report.results)};
}
async function runMgcIntradayRollProbe(request,signal,onProgress=()=>{},sleep=wait){
 const {plan,analyzeMgcIntradayRoll}=require('./liveMgcIntradayRoll');
 const report=await runProbe(plan,{experiment:'MGC November rollover native intraday comparison'},request,signal,onProgress,sleep);
 return {...report,results:report.results.map(({bars,...meta})=>meta),analysis:analyzeMgcIntradayRoll(report.results)};
}
module.exports={runMgcIntradayRollProbe,runIntradayRetentionProbe,runIntradayCoverageProbe,runHistoricalProbe,runMgcRollProbe,analyzeMgcRollOverlap,runMgcContinuousProbe,runMgcRegistrySetup,runMnqRollProbe,analyzeMnqRollCandidates,runMnqContinuousProbe,runMnqHoldoutProbe,runMnqHoldoutCoverage,runMnqRegistrySetup};
