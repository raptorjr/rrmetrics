// Bounded in-memory trace, relative monotonic milliseconds. No raw requests,
// credentials, account identities, candle values or exception messages.
const clock=()=>globalThis.performance?.now?.()??Date.now();
function createChartLoadDiagnostics(now=clock){
 const origin=now(),events=[],pending=new Map();let seq=0,dropped=0;
 const elapsed=()=>Math.max(0,Math.round(now()-origin));
 const add=event=>{if(events.length>=200){events.shift();dropped++;}events.push(event);};
 function start(kind,details={}){
  const id=++seq,atMs=elapsed(),entry={id,kind,atMs,...details};
  if(pending.size<64)pending.set(id,entry);
  let ended=false;
  return (result={})=>{if(ended)return;ended=true;pending.delete(id);add({...entry,...result,durationMs:Math.max(0,elapsed()-atMs)});};
 }
 function mark(kind,details={}){add({id:++seq,kind,atMs:elapsed(),...details});}
 function snapshot(){return {version:1,elapsedMs:elapsed(),dropped,events:[...events].sort((a,b)=>a.atMs-b.atMs||a.id-b.id),pending:[...pending.values()].map(e=>({...e,elapsedMs:Math.max(0,elapsed()-e.atMs)}))};}
 return {start,mark,snapshot,elapsed};
}
function chartRequestDetails(action,body){
 if(action==='market-catalogue')return {operation:'catalogue'};
 return {operation:body.history?'history-page':body.completedMinute!==undefined?'completed-minute':body.initial?'minute-seed':'minute-refresh',contract:body.contractId,timeframe:body.history?.timeframe??'1m',...(body.history?.dailyMode?{dailyMode:body.history.dailyMode}:{})};
}
function safeChartServerTiming(value){
 if(!value||!['provider','cache'].includes(value.source))return null;
 const result={source:value.source};
 for(const key of ['serverMs','providerMs','normalizeMs'])if(Number.isFinite(value[key])&&value[key]>=0&&value[key]<=120000)result[key]=Math.round(value[key]);
 return result;
}
module.exports={createChartLoadDiagnostics,chartRequestDetails,safeChartServerTiming};
