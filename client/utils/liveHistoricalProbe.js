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
const mnqPlan=mnqContracts.flatMap(contractId=>[{contractId,step:'contract'},{contractId,step:'mnq-daily'}]);
// Candidate evidence only: no assumed roll date, automatic activation or chart changes.
function analyzeMnqRollCandidates(results){
 const series=new Map(),metadata=new Map();
 for(const r of results){
  if(!mnqContracts.includes(r.contractId))continue;
  if(r.step==='contract'&&r.status==='available')metadata.set(r.contractId,r);
  if(r.step==='mnq-daily'&&r.status==='returned'&&!r.limitReached&&Array.isArray(r.bars)){
   const rows=r.bars.filter(b=>typeof b.time==='string'&&Number.isFinite(b.close)&&Number.isFinite(b.volume)&&b.volume>=0);
   if(rows.length===r.bars.length&&new Set(rows.map(b=>b.time)).size===rows.length)series.set(r.contractId,new Map(rows.map(b=>[b.time,b])));
  }
 }
 const pairs=mnqContracts.slice(0,-1).map((from,i)=>{
  const to=mnqContracts[i+1],a=series.get(from),b=series.get(to);
  const compatible=[from,to].every(id=>metadata.get(id)?.tickSize===.25&&metadata.get(id)?.symbolId==='F.US.MNQ');
  if(!a||!b||!compatible)return {from,to,status:'missing-or-incompatible-evidence',candidates:[]};
  const times=[...new Set([...a.keys(),...b.keys()])].sort();
  const rows=times.map(time=>({time,old:a.get(time),next:b.get(time)}));
  const candidates=[];let pairedSessions=0;
  const onTick=v=>Number.isSafeInteger(v*4);
  for(let j=0;j<rows.length;j++){
   const current=rows[j],previous=rows[j-1];
   if(current.old&&current.next)pairedSessions++;
   if(!previous?.old||!previous?.next||!current.old||!current.next)continue;
   if([previous.old,previous.next,current.old,current.next].some(r=>r.volume<=0))continue;
   // Adjacent observed timestamps must be at most three calendar days apart
   // (weekend); missing rows or longer closures leave the hypothesis unresolved.
   const gap=Date.parse(current.time)-Date.parse(previous.time);
   if(!Number.isFinite(gap)||gap<=0||gap>3*86400000)continue;
   if(previous.old.volume>=previous.next.volume&&current.next.volume>current.old.volume){
    const tickAligned=onTick(previous.old.close)&&onTick(previous.next.close);
    candidates.push({previousTime:previous.time,crossoverTime:current.time,previousOldVolume:previous.old.volume,previousNewVolume:previous.next.volume,crossoverOldVolume:current.old.volume,crossoverNewVolume:current.next.volume,previousOldClose:previous.old.close,previousNewClose:previous.next.close,previousCloseGapTicks:tickAligned?(previous.next.close-previous.old.close)*4:null});
   }
  }
  return {from,to,status:pairedSessions?'observed-overlap':'no-overlap',pairedSessions,candidateCount:candidates.length,candidates:candidates.slice(0,12)};
 });
 return {tickSize:.25,method:'observed adjacent-session volume crossovers; previous close adjustment hypothesis',pairs};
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

module.exports={runHistoricalProbe,runMgcRollProbe,analyzeMgcRollOverlap,runMgcContinuousProbe,runMgcRegistrySetup,runMnqRollProbe,analyzeMnqRollCandidates,runMnqContinuousProbe};
