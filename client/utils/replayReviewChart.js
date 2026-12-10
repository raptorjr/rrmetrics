const {timeframeSeconds,aggregateCandles}=require('./historicalReplay');
const {normalizeOhlcvRows}=require('./backtestingReplay');
const {createReplayPageLoader}=require('./replayPageLoader');
const {practiceBarTransform}=require('./replayPracticeMask');
const {replayExecutionHistory}=require('./replayExecutionHistory');
const MAX_REVIEW_BARS=120000;
const CONTEXT_SECONDS=24*3600;

// Source timestamps identify the opening of the simulator's fully processed
// execution bar, not a tick-precise decision instant. Use exactly the reveal
// boundary used by the workspace (bar time + execution interval).
function reviewDecisions(trade,snapshots=[]){
 let entries=0,exits=0;
 const steps=[];
 trade.fills.forEach((f,i)=>{
  if(f.kind==='entry'){
   const ordinal=entries++;
   const label=ordinal?'Scale-in '+ordinal:'Entry';
   const submission=snapshots.find(s=>s.kind==='submission'&&s.tradeId===trade.id&&s.fillIndex===i&&(!trade.marketKey||s.marketKey===trade.marketKey)&&Number.isSafeInteger(s.time)&&s.time<f.time);
   const submittedAt=f.strategyEvidence?.submittedAt??submission?.time;
   const delayed=Number.isSafeInteger(submittedAt)&&submittedAt<f.time;
   steps.push({id:'entry-'+i,stage:'entry',label,time:submittedAt??f.time,fillIndex:i,hasSubmission:Number.isSafeInteger(submittedAt)});
   // A delayed execution has two distinct observations. The submission
   // stage must never borrow the drawing snapshot from its later fill.
   if(delayed)steps.push({id:'entry-fill-'+i,stage:'entry',label:label+' fill',time:f.time,fillIndex:i,hasSubmission:true,isExecution:true});
  }else exits++;
 });
 steps.push({id:'management',stage:'management',label:'Management',time:trade.entryTime});
 let exit=0;
 trade.fills.forEach((f,i)=>{
  if(f.kind==='exit'){
   exit++;
   steps.push({id:'exit-'+i,stage:'exit',label:exit===exits?'Exit':'Reduction '+exit,time:f.time,fillIndex:i});
  }
 });
 steps.push({id:'full',stage:'full',label:'Full trade',time:trade.exitTime});
 return steps;
}
// V2 review always resolves the trade's own immutable source, never the
// active chart, account's first market, or a root-only fallback.
function reviewCheckpoint(checkpoint,trade){
 if(![2,3].includes(checkpoint?.version))return checkpoint;
 const source=checkpoint.cursor?.sources?.find(s=>s.key===trade?.marketKey&&s.instrument===trade?.instrument);
 if(!source||source.nextIndex<1||!Number.isSafeInteger(source.intervalSeconds)||source.intervalSeconds<=0)throw Error('Original trade market source is unavailable.');
 return {marketKey:source.key,timeframe:source.intervalSeconds+'s',fingerprint:source.fingerprint,barCount:source.barCount,index:source.nextIndex-1,time:source.lastTimeRevealed,sourceMode:'paged-v1',multiMarket:true,source};
}
function reviewReveal(trade,decision,checkpoint,{managementTime,after=false}={}){
 checkpoint=reviewCheckpoint(checkpoint,trade);
 const interval=timeframeSeconds(checkpoint?.timeframe);
 if(!interval||!Number.isFinite(checkpoint?.time))throw Error('Original execution timeframe is unavailable.');
 const selectedTime=decision.stage==='management'?Math.max(trade.entryTime,Math.min(trade.exitTime,Number.isFinite(managementTime)?managementTime:trade.entryTime)):decision.time;
 const time=decision.stage==='full'&&after?Math.min(checkpoint.time,selectedTime+1800):selectedTime;
 const through=Math.min(time,checkpoint.time)+interval;
 const lastIndex=decision.fillIndex??trade.fills.length-1;
 const fills=trade.fills.filter((f,i)=>i<=lastIndex&&f.time<=Math.min(selectedTime,checkpoint.time));
 // Never include another trade's markers or executions after the selected
 // fill, even when several fills share an identical source timestamp.
 return {time,through,fills,selectedTime,interval};
}
async function loadReviewSource(session,request,signal,trade){
 const checkpoint=reviewCheckpoint(session.checkpoint,trade);
 if(!checkpoint?.marketKey||!checkpoint.fingerprint||!timeframeSeconds(checkpoint.timeframe))throw Error('This trade has no saved historical source.');
 const split=checkpoint.marketKey.indexOf('::');
 if(split<1)throw Error('Saved execution instrument is unavailable.');
 const instrument=checkpoint.marketKey.slice(0,split),sourceSymbol=checkpoint.marketKey.slice(split+2);
 const response=await request('/api/market-data/datasets',{signal});
 const data=await response.json();if(!response.ok)throw Error('Historical market-data catalogue unavailable.');
 const matching=(data.datasets??[]).filter(d=>d.instrument===instrument&&(d.source_symbol||'')===sourceSymbol&&(!d.data_kind||d.data_kind==='ohlcv')&&timeframeSeconds(d.timeframe));
 const exact=[...new Set(matching.filter(d=>timeframeSeconds(d.timeframe)===timeframeSeconds(checkpoint.timeframe)).map(d=>d.timeframe))];
 // Reject ambiguous resolution aliases rather than opening a different source.
 const baseTimeframe=checkpoint.multiMarket?(exact.length===1?exact[0]:null):checkpoint.sourceMode==='paged-v1'?checkpoint.timeframe:matching.sort((a,b)=>timeframeSeconds(a.timeframe)-timeframeSeconds(b.timeframe))[0]?.timeframe;
 if(!baseTimeframe||!matching.some(d=>d.timeframe===baseTimeframe)||timeframeSeconds(baseTimeframe)>timeframeSeconds(checkpoint.timeframe))throw Error('Original market data is unavailable.');
 const market={instrument,sourceSymbol,baseTimeframe,key:checkpoint.marketKey};
 const transform=practiceBarTransform(session,instrument),baseInterval=timeframeSeconds(baseTimeframe);
 if(checkpoint.sourceMode==='paged-v1'){
  const loader=await createReplayPageLoader(market,session.startTime,session.endTime,request,signal,2,transform);
  if(loader.fingerprint!==checkpoint.fingerprint||loader.totalBars!==checkpoint.barCount)throw Error('Original historical source has changed.');
  const page=await loader.readPageAt(checkpoint.index);
  if(page.bars[checkpoint.index-page.firstIndex]?.time!==checkpoint.time)throw Error('Original replay checkpoint no longer matches.');
  if(checkpoint.multiMarket&&(loader.firstTime!==checkpoint.source.firstTime||loader.lastTime!==checkpoint.source.lastTime))throw Error('Original replay source bounds changed.');
  return {market,baseTimeframe,baseInterval,loader};
 }
 const params=new URLSearchParams({start:session.startTime,end:session.endTime,instrument,timeframe:baseTimeframe,sourceSymbol:sourceSymbol||'__none__'});
 const res=await request('/api/market-data/query?'+params,{signal}),raw=await res.json();
 if(!res.ok||raw.fingerprint!==checkpoint.fingerprint)throw Error('Original historical source has changed or is unavailable.');
 const base=normalizeOhlcvRows(raw.bars||[]);
 const execution=checkpoint.timeframe===baseTimeframe?base:aggregateCandles(base,checkpoint.timeframe);
 if(execution.length!==checkpoint.barCount||execution[checkpoint.index]?.time!==checkpoint.time)throw Error('Original replay checkpoint no longer matches.');
 return {market,baseTimeframe,baseInterval,base:transform?base.map(transform):base};
}
async function readReviewWindow(source,session,trade,reveal,signal){
 const from=Math.max(Date.parse(session.startTime)/1000,Math.min(trade.entryTime,reveal.selectedTime)-CONTEXT_SECONDS);
 const through=reveal.through,interval=source.baseInterval;
 let chunks=[],count=0,truncated=false;
 const consume=bars=>{
  if(signal?.aborted)throw Error('Review cancelled.');
  const accepted=bars.filter(b=>b.time>=from&&b.time+interval<=through);
  if(!accepted.length)return;
  chunks.push(accepted);count+=accepted.length;
  while(count>MAX_REVIEW_BARS&&chunks.length){
   truncated=true;const excess=count-MAX_REVIEW_BARS;
   if(chunks[0].length<=excess){count-=chunks.shift().length;}
   else{chunks[0]=chunks[0].slice(excess);count-=excess;}
  }
 };
 if(source.loader){
  // The range lookup skips all pages before the context window. Only
  // completed base bars enter the chart, including the final partial aggregate.
  await source.loader.visitRevealed(source.loader.firstIndexAtOrAfterTime(from),through,interval,consume);
 }else consume(source.base);
 const bars=chunks.flat().map(b=>({...b,time:b.time*1000}));
 const history=replayExecutionHistory([{...trade,fills:reveal.fills}],null,{enabled:true,mode:'all',count:1,connect:true,quantities:true});
 return {bars,history,truncated,from,through};
}
// A previously verified, untruncated management window is an immutable
// prefix of the same market. Clip synchronously on backward scrubs; never
// display a later bar or marker while a requested prefix is loading.
function clipReviewWindow(result,trade,reveal,baseInterval){
 if(!result||result.truncated||result.through<reveal.through||!Number.isFinite(baseInterval)||baseInterval<=0)return null;
 const limit=(reveal.through-baseInterval)*1000;
 let lo=0,hi=result.bars.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(result.bars[mid].time<=limit)lo=mid+1;else hi=mid;}
 const bars=lo===result.bars.length?result.bars:result.bars.slice(0,lo);
 return {...result,bars,history:replayExecutionHistory([{...trade,fills:reveal.fills}],null,{enabled:true,mode:'all',count:1}),through:reveal.through};
}
function reviewQueue(selected,trades){
 const seen=new Set(),queue=[];
 for(const t of trades){if(t?.id&&!seen.has(t.id)){seen.add(t.id);queue.push(t);}}
 if(!seen.has(selected.id))queue.unshift(selected);
 return queue;
}
module.exports={reviewCheckpoint,reviewDecisions,reviewReveal,loadReviewSource,readReviewWindow,clipReviewWindow,reviewQueue,MAX_REVIEW_BARS};
