// Opt-in browser-local performance counters. No prices, IDs, requests,
// trade details, storage, network transmission, or extra render/timer work.
function createReplayPerformance(clock=()=>performance.now()){
 let current=null;
 const round=n=>Math.round(n*100)/100;
 function start(config={}){
  current={start:clock(),config:{...config},counters:Object.create(null),timings:Object.create(null)};
 }
 function count(name,value=1){
  if(current&&Number.isFinite(value))current.counters[name]=(current.counters[name]??0)+value;
 }
 function begin(){
  return current?{capture:current,at:clock()}:null;
 }
 function end(token,name){
  if(!token||!current||token.capture!==current)return;
  const elapsed=Math.max(0,clock()-token.at);
  const t=current.timings[name]??(current.timings[name]={count:0,totalMs:0,maxMs:0});
  t.count++;t.totalMs+=elapsed;t.maxMs=Math.max(t.maxMs,elapsed);
 }
 function report(){
  if(!current)return null;
  const {start,config,counters,timings}=current;
  const activeMs=(timings.loop?.totalMs??0)+(timings.schedulerWait?.totalMs??0);
  const rate=activeMs>0?(counters.marketSeconds??0)*1000/activeMs:0;
  return {version:1,config,wallSeconds:round((clock()-start)/1000),
   observedPlaybackSeconds:round(activeMs/1000),effectiveSpeed:round(rate),
   secondsPerMarketHour:rate>0?round(3600/rate):null,
   counters:{...counters},
   timings:Object.fromEntries(Object.entries(timings).map(([name,t])=>[name,
    {count:t.count,totalMs:round(t.totalMs),meanMs:round(t.totalMs/t.count),maxMs:round(t.maxMs)}])),
   note:'Elapsed stages may overlap or nest; do not sum them as exclusive CPU time.'};
 }
 function stop(){const result=report();current=null;return result;}
 return {start,stop,report,count,begin,end};
}
const replayPerformance=createReplayPerformance();
module.exports={createReplayPerformance,replayPerformance};
