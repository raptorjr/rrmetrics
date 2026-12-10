// Review of canonical imported fills. Live timestamps are real instants,
 // not Virtual execution bar starts. Never reveal a still-forming candle.
const {replayExecutionHistory}=require('./replayExecutionHistory');
const CONTEXT_SECONDS=24*3600;
function liveReviewDecisions(trade,evidence){
 const steps=[],seen=new Set(),firstFillByOrder=new Map();
 for(const fill of trade.fills)if(fill.kind==='entry'&&!firstFillByOrder.has(fill.raw?.orderId))firstFillByOrder.set(fill.raw?.orderId,fill);
 const scoped=evidence?.positionKey===trade.id&&evidence.contractId===trade.marketKey;
 const valid=scoped&&Array.isArray(evidence.observations)?evidence.observations:[];
 const strategies=scoped&&Array.isArray(evidence.strategyObservations)?evidence.strategyObservations:[];
 const matched=(rows,fill)=>rows.filter(o=>o.orderId===fill.raw?.orderId&&Array.isArray(o.tradeIds)&&o.tradeIds.includes(fill.raw?.id)&&Number.isSafeInteger(o.observedAt)&&o.observedAt/1000<=(firstFillByOrder.get(fill.raw?.orderId)?.time??fill.time));
 let entries=0,exits=0;
 for(const [index,fill] of trade.fills.entries()){
  if(fill.kind==='entry'){
   const orderId=fill.raw?.orderId;
   const firstOrder=!seen.has(orderId);
   const label=entries===0?'Entry':'Scale-in '+entries;
   const drawings=matched(valid,fill).filter(o=>Array.isArray(o.drawings)),assessments=matched(strategies,fill).filter(o=>o.strategy&&o.definition&&Array.isArray(o.strategy.answers));
   const drawing=drawings.length===1?drawings[0]:null,strategy=assessments.length===1?assessments[0]:null;
   if(firstOrder){
    entries++;
    // Independent observations may have different timestamps. Never reveal
    // one before its recorded instant.
    const times=[...new Set([drawing?.observedAt,strategy?.observedAt].filter(t=>Number.isSafeInteger(t)&&t/1000<fill.time))].sort((a,b)=>a-b);
    times.forEach((t,i)=>steps.push({id:'submission-'+index+(i?'-'+i:''),label:label+' submission'+(times.length>1?' · '+(i+1):''),time:t/1000,fillIndex:index,submission:true,
     ...(drawing?.observedAt===t?{drawingSnapshot:{time:t/1000,drawings:drawing.drawings,...(drawing.chartSetup?{chartSetup:drawing.chartSetup}:{})}}:{}),
     ...(strategy?.observedAt===t?{strategyObservation:strategy}:{})}));
   }
   seen.add(orderId);
   steps.push({id:'fill-'+index,label:firstOrder?label+' fill':'Additional entry fill',time:fill.time,fillIndex:index,...(strategy?{strategyObservation:strategy}:{})});
  }else{
   exits++;
   steps.push({id:'fill-'+index,label:index===trade.fills.length-1?'Exit':'Reduction '+exits,time:fill.time,fillIndex:index});
  }
 }
 const management=scoped&&Array.isArray(evidence.managementObservations)?evidence.managementObservations:[];
 const seenObservations=new Set();
 for(const observation of management){
  const ids=observation?.tradeIds,t=observation?.observedAt/1000;
  if(typeof observation?.id!=='string'||seenObservations.has(observation.id)||!Number.isSafeInteger(observation.observedAt)||!['management','exit'].includes(observation.section)||!Array.isArray(ids)||!ids.length||ids.length>=trade.fills.length||!observation.condition||!['yes','no','unknown'].includes(observation.answer)||t>=trade.exitTime)continue;
  if(ids.some((id,i)=>trade.fills[i].raw?.id!==id||trade.fills[i].time>t)||trade.fills.slice(ids.length).some(f=>f.time<=t))continue;
  seenObservations.add(observation.id);
  steps.push({id:'observation-'+observation.id,label:observation.section==='exit'?'Exit observation':'Management observation',time:t,fillIndex:ids.length-1,managementObservation:observation});
 }
 steps.push({id:'full',label:'Full trade',time:trade.exitTime,fillIndex:trade.fills.length-1});
 return steps.sort((a,b)=>a.time-b.time||(Number(!!b.submission)-Number(!!a.submission))||a.fillIndex-b.fillIndex||(a.id==='full'?1:b.id==='full'?-1:0));
}
function liveReviewWindow(trade,step){
 if(!Number.isFinite(step?.time)||!Number.isInteger(step.fillIndex))throw Error('Invalid review decision.');
 const end=Math.floor(step.time/60)*60;
 const start=Math.max(0,end-CONTEXT_SECONDS);
 const fills=trade.fills.filter((f,i)=>step.submission?i<step.fillIndex&&f.time<step.time:i<=step.fillIndex&&f.time<=step.time);
 return {start,end,history:replayExecutionHistory([{...trade,fills}],null,{enabled:true,mode:'all',count:1}),truncated:trade.entryTime<start};
}
async function readLiveReviewBars(request,connectionId,trade,window,signal){
 const {start,end,history,truncated}=window;
 const res=await request('/api/live/market-archive-range',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,contractId:trade.marketKey,timeframe:'1m',start,end,limit:1440}),signal});
 const data=await res.json();
 if(!res.ok||data.source!=='local-native-archive'||data.contractId!==trade.marketKey||data.timeframe!=='1m'||data.start!==start||data.end!==end||data.nextAfter!==null||!Array.isArray(data.bars)||data.bars.length>1440)throw Error('Exact local archive unavailable.');
 let previous=start-1;
 const bars=data.bars.map(b=>{
  if(!Number.isSafeInteger(b.time)||b.time%60!==0||b.time<=previous||b.time<start||b.time+60>end||!['open','high','low','close'].every(k=>Number.isFinite(b[k]))||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close)||!Number.isFinite(b.volume)||b.volume<0)throw Error('Invalid archived review candle.');
  previous=b.time;return {...b,time:b.time*1000};
 });
 return {bars,history,truncated,through:end};
}
module.exports={liveReviewDecisions,liveReviewWindow,readLiveReviewBars};
