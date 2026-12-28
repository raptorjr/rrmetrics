const {usExchangeHoliday}=require('./exchangeHolidays');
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
   // Exchange holidays are expected gaps; only other missing weekdays count.
   const missing=Array.isArray(result.missingWeekdays)?result.missingWeekdays.filter(d=>!usExchangeHoliday(d)):[];
   return {bars,cutoff,missingDays:missing.length};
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
// Daily retains its pinned archive; intraday pins the candidate fingerprint
// per resolution. Exact fallback never silently becomes a stitched series.
function createRepresentativeHistoryReader(readArchive,readExact,isCurrent=()=>true){
 const daily=createRepresentativeDailyReader(readArchive,readExact,isCurrent),pins=new Map();
 return async(symbol,timeframe,before,mode)=>{
  const key=JSON.stringify([symbol,timeframe]),prior=pins.get(key);
  if(timeframe==='1d'){
   if(prior!=='exact'){
    try{const result=await daily(symbol,timeframe,before,mode);pins.set(key,'representative');return {...result,representativeStatus:'representative'};}
    catch(error){if(!isCurrent()||prior==='representative')throw error;pins.set(key,'exact');}
   }
   const result=await readExact(symbol,timeframe,before,mode,{exact:true});
   if(!isCurrent())throw Error('Representative history selection changed.');
   return {...result,representativeStatus:'exact-only'};
  }
  const result=await readExact(symbol,timeframe,before,mode,{representative:true,...(prior?{representativeVersion:prior}:{})});
  if(!isCurrent())throw Error('Representative history selection changed.');
  if(typeof result?.representativeVersion!=='string'||prior&&prior!==result.representativeVersion)throw Error('Representative history changed; reload.');
  pins.set(key,result.representativeVersion);return result;
 };
}
module.exports={createRepresentativeDailyReader,createRepresentativeHistoryReader};
