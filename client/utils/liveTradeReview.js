// Review of canonical imported fills. Live timestamps are real instants,
 // not Virtual execution bar starts. Never reveal a still-forming candle.
const {replayExecutionHistory}=require('./replayExecutionHistory');
const CONTEXT_SECONDS=24*3600;
function liveReviewDecisions(trade,evidence){
 const steps=[],seen=new Set();
 const valid=evidence?.positionKey===trade.id&&evidence.contractId===trade.marketKey&&Array.isArray(evidence.observations)?evidence.observations:[];
 let entries=0,exits=0;
 for(const [index,fill] of trade.fills.entries()){
  if(fill.kind==='entry'){
   const orderId=fill.raw?.orderId;
   const firstOrder=!seen.has(orderId);
   const label=entries===0?'Entry':'Scale-in '+entries;
   if(firstOrder){
    entries++;
    const matches=valid.filter(o=>o.orderId===orderId&&Array.isArray(o.tradeIds)&&o.tradeIds.includes(fill.raw?.id)&&Number.isSafeInteger(o.observedAt)&&o.observedAt/1000<fill.time&&Array.isArray(o.drawings));
    if(matches.length===1){
     const o=matches[0];
     steps.push({id:'submission-'+index,label:label+' submission',time:o.observedAt/1000,fillIndex:index,submission:true,drawingSnapshot:{time:o.observedAt/1000,drawings:o.drawings}});
    }
   }
   seen.add(orderId);
   steps.push({id:'fill-'+index,label:firstOrder?label+' fill':'Additional entry fill',time:fill.time,fillIndex:index});
  }else{
   exits++;
   steps.push({id:'fill-'+index,label:index===trade.fills.length-1?'Exit':'Reduction '+exits,time:fill.time,fillIndex:index});
  }
 }
 steps.push({id:'full',label:'Full trade',time:trade.exitTime,fillIndex:trade.fills.length-1});
 return steps.sort((a,b)=>a.time-b.time||(a.submission?-1:b.submission?1:0)||a.fillIndex-b.fillIndex||(a.id==='full'?1:b.id==='full'?-1:0));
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
