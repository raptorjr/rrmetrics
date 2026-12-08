const PAGE_SIZE=80;
const DAY=86400;

// The archive has a fixed, at most one-year cutover. Keep it pinned for a
// display session so older pages always use the same rollover evidence.
function createRepresentativeDailyReader(readArchive,readExact,isCurrent=()=>true){
 const archives=new Map();
 async function archiveFor(symbol){
  if(archives.has(symbol))return archives.get(symbol);
  const task=Promise.resolve().then(()=>readArchive(symbol)).then(result=>{
   const cutoff=Date.parse(result?.endExclusive)/1000;
   const bars=result?.bars;
   if(!Number.isSafeInteger(cutoff)||cutoff%DAY||!Array.isArray(bars)||!bars.length||bars.length>365||
    bars.some((bar,i)=>!Number.isSafeInteger(bar?.time)||bar.time%DAY||bar.time>=cutoff||
     i>0&&bar.time<=bars[i-1].time||!Number.isSafeInteger(bar.adjustmentTicks)||
     typeof bar.sourceContractId!=='string'||!['open','high','low','close','volume'].every(key=>Number.isFinite(bar[key])))){
    throw Error('Invalid representative daily archive.');
   }
   return {bars,cutoff,missingDays:result.missingWeekdays?.length??0};
  }).catch(error=>{archives.delete(symbol);throw error;});
  archives.set(symbol,task);
  return task;
 }
 return async (symbol,timeframe,before,mode)=>{
  const {bars,cutoff,missingDays}=await archiveFor(symbol);
  if(!isCurrent())throw Error('Representative history selection changed.');
  if(mode==='older')return {bars:bars.filter(bar=>bar.time<before).slice(-PAGE_SIZE),missingDays};
  const initial=mode==='initial'?bars.filter(bar=>bar.time<before).slice(-PAGE_SIZE):[];
  let native;
  try{native=await readExact(symbol,timeframe,before,mode,{exact:true});}
  catch{native=null;}
  if(!isCurrent())throw Error('Representative history selection changed.');
  const tail=native?.bars.filter(bar=>bar.time>=cutoff)??[];
  return {bars:[...initial,...tail].slice(-1000),receivedAt:native?.receivedAt,missingDays,tailUnavailable:!tail.length};
 };
}
module.exports={createRepresentativeDailyReader};
