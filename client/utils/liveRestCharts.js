// Genuine provider candles. Lazy symbol loading, bounded cache and polling.
const {learnMarketSymbol}=require('./marketSymbols');
const {LIVE_INTERVALS}=require('./liveMarketCatalogue');
const {chartRequestDetails,safeChartServerTiming}=require('./liveChartLoadDiagnostics');
const {aheadOfDailyClock}=require('./liveNativeHistory');
const {selectLiveStartupMarket}=require('./liveWorkspaceLayout');
const {createSelectedMarketArchiveScheduler}=require('./liveSelectedMarketArchive');
// Background REST polling still has a cadence; startup/history uses server admission.
const MAX_BARS=5000,REST_POLL_MS=2250;
// Candle loads may run two at a time (the server admits two per connection
// and still enforces the provider History/retrieveBars budget). Catalogue,
// archive steps and other actions run alone, in arrival order.
const SHARED_CHART_ACTIONS=new Set(['market-bars']),CHART_CONCURRENCY=2;
function createChartLimiter(limit=CHART_CONCURRENCY){
 let shared=0,exclusive=false;const waiting=[];
 const fits=w=>!exclusive&&(w.exclusive?shared===0:shared<limit);
 const pump=()=>{while(waiting.length&&fits(waiting[0])){const w=waiting.shift();if(w.exclusive)exclusive=true;else shared++;w.resolve();}};
 return {
  run(isExclusive,fn){
   return new Promise(resolve=>{waiting.push({exclusive:isExclusive,resolve});pump();}).then(fn).finally(()=>{if(isExclusive)exclusive=false;else shared--;pump();});
  },
 };
}
const NATIVE_CONTINUOUS_INTERVALS=['1m','5m','15m','30m'];
function nativeIntradayCapability(value){
 const start=Date.parse(value?.firstHourUtc);
 if(!Number.isSafeInteger(start)||start<=0||start%3600000||new Date(start).toISOString()!==value?.firstHourUtc||!Array.isArray(value.timeframes)||!value.timeframes.length||new Set(value.timeframes).size!==value.timeframes.length||!value.timeframes.every(tf=>NATIVE_CONTINUOUS_INTERVALS.includes(tf)))return null;
 return {firstHourUtc:value.firstHourUtc,timeframes:[...value.timeframes]};
}
function providerChartMarkets(contracts,continuousHistory=null){
 if(!Array.isArray(contracts)||contracts.length>1000)throw Error('Invalid contract catalogue.');
 const names=new Map(),ids=new Set();
 for(const c of contracts){
  if(!c||typeof c.id!=='string'||!c.id||ids.has(c.id)||typeof c.name!=='string'||!c.name||!Number.isFinite(c.tickSize)||c.tickSize<=0||!Number.isFinite(c.tickValue)||c.tickValue<=0)throw Error('Invalid provider contract.');
  ids.add(c.id);names.set(c.name,(names.get(c.name)||0)+1);
 }
 const byContract=new Map();
 for(const m of (Array.isArray(continuousHistory)?continuousHistory:[continuousHistory])){
  if(m&&typeof m.contractId==='string'&&Number.isSafeInteger(m.version)&&m.version>0){if(byContract.has(m.contractId))throw Error('Invalid continuous map catalogue.');byContract.set(m.contractId,m);}
 }
 for(const c of contracts)learnMarketSymbol(c.id,c.name);
 return contracts.map(c=>{const continuousHistory=byContract.get(c.id),native=nativeIntradayCapability(continuousHistory?.nativeIntraday);return ({key:c.id,instrument:c.name.replace(/[FGHJKMNQUVXZ]\d{1,4}$/,''),sourceSymbol:c.name,displaySymbol:names.get(c.name)>1?c.name+' ['+c.id+']':c.name,label:c.description||c.name,baseTimeframe:'1m',availableTimeframes:LIVE_INTERVALS,contract:c,...(continuousHistory?.contractId===c.id&&c.activeContract===true&&Number.isSafeInteger(continuousHistory.version)&&continuousHistory.version>0?{continuousHistory:{version:continuousHistory.version,firstTradingDate:continuousHistory.firstTradingDate,endTradingDateExclusive:continuousHistory.endTradingDateExclusive,...(native?{nativeIntraday:native}:{})}}:{})});});
}
function mergeRestBars(previous,incoming,initial=false){
 if(!Array.isArray(incoming)||incoming.length>MAX_BARS)throw Error('Invalid chart bars.');
 const map=new Map((initial?[]:previous).map(b=>[b.time,b]));
 for(const b of incoming){
  if(!b||!Number.isSafeInteger(b.time)||b.time%60||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high))throw Error('Invalid provider candle.');
  const old=map.get(b.time);
  map.set(b.time,old&&['open','high','low','close','volume'].every(k=>old[k]===b[k])?old:b);
 }
 const result=[...map.values()].sort((a,b)=>a.time-b.time).slice(-MAX_BARS);
 return result.length===previous.length&&result.every((b,i)=>b===previous[i])?previous:result;
}
function createRestChartSource({request,signal,onChange,onStatus,now=Date.now,polling=true,diagnostics=null}){
 let markets=[],series={},archives={},visible=[],cursor=0,timer=null,nextAt=0,stopped=false,limiter=createChartLimiter(),localQueue=Promise.resolve(),primary=null,queued=0,archiveEnabled=false;
 const pending=new Map();
 const alive=()=>!stopped&&!signal.aborted;
 const publish=()=>{if(alive())onChange({markets,series:{...series},archives:{...archives}});};
 const wait=ms=>new Promise((resolve,reject)=>{
  if(!alive()){reject(Error('Chart request cancelled.'));return;}
  const done=()=>{signal.removeEventListener('abort',abort);resolve();};
  const id=setTimeout(done,Math.max(0,ms));
  const abort=()=>{clearTimeout(id);signal.removeEventListener('abort',abort);reject(Error('Chart request cancelled.'));};
  signal.addEventListener('abort',abort,{once:true});
 });
 function serial(action,body,background=false){
  queued++;
  const finish=diagnostics?.start('REST queued request',chartRequestDetails(action,body)),enqueued=diagnostics?.elapsed();
  let queueMs=null,waitMs=0,requestMs=0,attempts=0,rateLimits=0,providerRateLimits=0,localThrottles=0,serverTiming=null,count=null;
  const task=limiter.run(!SHARED_CHART_ACTIONS.has(action),async()=>{
   if(diagnostics)queueMs=diagnostics.elapsed()-enqueued;
   for(let retry=0;retry<3;retry++){
    if(!alive())throw Error('Chart request cancelled.');
    const waiting=diagnostics?.elapsed();
    await wait(Math.max(0,nextAt-now()));
    if(diagnostics)waitMs+=diagnostics.elapsed()-waiting;
    if(!alive())throw Error('Chart request cancelled.');
    const sent=diagnostics?.elapsed();attempts++;
    try{const value=await request(action,body,signal);if(diagnostics){requestMs+=diagnostics.elapsed()-sent;serverTiming=safeChartServerTiming(value?.timing);count=value?.bars?.length??value?.contracts?.length??null;}nextAt=now();return value;}
    catch(e){
     if(diagnostics)requestMs+=diagnostics.elapsed()-sent;
     if(e.status===429){rateLimits++;if(e.code==='provider_rate_limited'||e.code==='unknown')providerRateLimits++;else localThrottles++;}
     if(!background||e.status===429&&['provider_rate_limited','unknown'].includes(e.code))nextAt=now()+(e.status===429?(e.retryAfterMs??60000)+500:5000);
     if(background)throw e;
     if(e.status!==429||e.code==='provider_rate_limited'||e.code==='unknown'||retry===2)throw e;
    }
   }
  });
  const measured=task.then(value=>{finish?.({outcome:'ok',queueMs,waitMs,requestMs,attempts,rateLimits,providerRateLimits,localThrottles,serverTiming,count});return value;},error=>{finish?.({outcome:alive()?'failed':'cancelled',queueMs,waitMs,requestMs,attempts,rateLimits,providerRateLimits,localThrottles,httpStatus:Number.isInteger(error?.status)?error.status:null});throw error;});
  return measured.finally(()=>{queued--;});
 }
 const archive=createSelectedMarketArchiveScheduler({request:key=>serial('market-archive-step',{contractId:key},true),signal,selected:()=>visible.map(symbol=>markets.find(m=>m.displaySymbol===symbol)).filter(Boolean),ready:m=>!!series[m.displaySymbol]&&series[m.displaySymbol].archiveStatus==='saved',canRun:()=>archiveEnabled&&queued===0&&now()>=nextAt,onUpdate:(symbol,data)=>{archives={...archives,[symbol]:data};publish();}});
 function load(symbol,refresh=false,forceInitial=false){
  if(!alive())return Promise.reject(Error('Chart request cancelled.'));
  if(pending.has(symbol))return pending.get(symbol);
  if(series[symbol]&&!refresh)return Promise.resolve(series[symbol]);
  const market=markets.find(m=>m.displaySymbol===symbol);
  if(!market)return Promise.reject(Error('Provider market is unavailable.'));
  const previous=series[symbol],initial=forceInitial||!previous||now()-previous.receivedAt>8*60000;
  const task=serial('market-bars',{contractId:market.key,initial,...(!polling&&initial&&!refresh?{warm:true}:{})}).then(data=>{
   if(!alive())throw Error('Chart request cancelled.');
   if(data?.contractId!==market.key||!Number.isFinite(data.receivedAt))throw Error('Invalid market response.');
   const mergedAt=diagnostics?.elapsed();
   const candles=mergeRestBars(previous?.candles??[],data.bars,initial);
   if(diagnostics)diagnostics.mark('minute merge',{contract:market.key,timeframe:'1m',count:candles.length,durationMs:diagnostics.elapsed()-mergedAt});
   const requestedEndAt=data.requestedEndAt;
   const partialBar=Number.isFinite(requestedEndAt)?data.bars.find(b=>b.time*1000===Math.floor(requestedEndAt/60000)*60000)??null:null;
   const item={market,contract:market.contract,baseTimeframe:'1m',candles,price:candles.at(-1)?.close,receivedAt:data.receivedAt,requestedEndAt,partialBar,observedEpoch:typeof data.observedEpoch==='string'?data.observedEpoch:null,observedFromMs:Number.isSafeInteger(data.observedFromMs)?data.observedFromMs:null,archiveStatus:data.archiveStatus,status:'REST candles'};
   series={...series,[symbol]:item};
   const keys=Object.keys(series).filter(s=>!visible.includes(s)&&s!==symbol&&s!==primary?.displaySymbol).sort((a,b)=>series[a].receivedAt-series[b].receivedAt);
   while(Object.keys(series).length>24&&keys.length)delete series[keys.shift()];
   publish();return item;
  }).catch(e=>{
   if(alive()){
    if(previous){series={...series,[symbol]:{...previous,status:'Last known candles · '+e.message}};publish();}
    onStatus(e.message);
    if([401,403,404].includes(e.status))stop();
   }
   throw e;
  }).finally(()=>pending.delete(symbol));
  pending.set(symbol,task);return task;
 }
 async function readCompletedMinute(symbol,at){
  const market=markets.find(m=>m.displaySymbol===symbol);
  if(!market||!Number.isSafeInteger(at)||at%60000||at+60000>now())throw Error('Invalid completed minute.');
  const data=await serial('market-bars',{contractId:market.key,initial:false,completedMinute:at});
  if(data?.contractId!==market.key||!Number.isFinite(data.receivedAt)||!Array.isArray(data.bars)||data.bars.length>1||data.bars.some(b=>b.time*1000!==at))throw Error('Invalid completed minute response.');
  return mergeRestBars([],data.bars)[0]??null;
 }
 async function readHistoricalPage(symbol,timeframe,before,dailyMode,{exact=false,representative=false,representativeVersion}={}){
  const market=markets.find(m=>m.displaySymbol===symbol);
  if(!market)throw Error('Provider market is unavailable.');
  const capability=market.continuousHistory;
  const version=!exact&&!representative&&(['1d','1h'].includes(timeframe)||capability?.nativeIntraday?.timeframes.includes(timeframe))?capability?.version:undefined;
  let cursor=before,mode=dailyMode,bars=[],searchedFrom=null,receivedAt=null,representativeStatus=null,nextBefore=null;
  // Follow at most two known rollover continuations. Every request is
  // serialized and separately admitted by the server budget. Refresh and
  // unadvertised timeframes retain the existing exact-contract path.
  for(let page=0;page<3;page++){
   const data=await serial('market-bars',{contractId:market.key,initial:false,history:{timeframe,before:cursor*1000,...(mode?{dailyMode:mode}:{}),...(version?{continuousVersion:version}:{}),...(representative?{representative:true,...(representativeVersion?{representativeVersion}:{})}:{})}});
   if(!alive()||data?.contractId!==market.key||data.timeframe!==timeframe||data.before!==cursor*1000||!Number.isFinite(data.receivedAt)||!Array.isArray(data.bars)||data.bars.length>1000||data.bars.some(b=>!mode||mode==='older'?b.time>=cursor:aheadOfDailyClock(b.time,cursor))||version&&data.continuousVersion!==version)throw Error('Invalid history page.');
   if(representative){
    if(typeof data.representativeVersion!=='string'||!/^(exact|[a-f0-9]{64})$/.test(data.representativeVersion)||representativeVersion&&representativeVersion!==data.representativeVersion||!['representative','exact-only'].includes(data.representativeStatus)||((data.representativeVersion==='exact')!==(data.representativeStatus==='exact-only')))throw Error('Invalid representative history response.');
    representativeVersion=data.representativeVersion;representativeStatus=data.representativeStatus;
   }
   if((version||representativeStatus==='representative')&&data.bars.some(b=>b.sourceContractId!==data.sourceContractId||!Number.isSafeInteger(b.adjustmentTicks)))throw Error('Invalid continuous candle provenance.');
   const mergedAt=diagnostics?.elapsed(),validated=mergeRestBars([],data.bars);
   if(diagnostics)diagnostics.mark('history page validation and merge',{contract:market.key,timeframe,...(mode?{dailyMode:mode}:{}),count:validated.length,durationMs:diagnostics.elapsed()-mergedAt});
   bars=mergeRestBars(bars,validated).slice(-1000);searchedFrom=data.searchedFrom/1000;receivedAt??=data.receivedAt;
   nextBefore=representativeStatus==='representative'?data.nextBefore??null:null;
   if((!version&&representativeStatus!=='representative')||mode==='refresh'||bars.length>=1000||data.nextBefore==null)break;
   if(!Number.isSafeInteger(data.nextBefore)||data.nextBefore%60000||(!representative&&capability?.nativeIntraday?.timeframes.includes(timeframe)&&data.nextBefore<Date.parse(capability.nativeIntraday.firstHourUtc))||data.nextBefore>=cursor*1000||data.nextBefore<=0||(!representative&&data.nextBefore!==data.searchedFrom)||validated.some(b=>b.time*1000<data.nextBefore))throw Error('Invalid continuous history continuation.');
   cursor=data.nextBefore/1000;if(timeframe==='1d')mode='older';
  }
  return {bars,searchedFrom,receivedAt,...(representative?{representativeVersion,representativeStatus,nextBefore:nextBefore===null?null:nextBefore/1000}:{})};
 }
 function readRepresentativeArchive(symbol){
  const market=markets.find(m=>m.displaySymbol===symbol);
  if(!market||market.contract.activeContract!==true)throw Error('Representative daily history requires the active delivery.');
  // The preview endpoint reads only the server's archive, so an upstream
  // History/retrieveBars backoff must not block it. Serialize local previews
  // separately (the server permits one preview per owner/connection).
  const task=localQueue.catch(()=>{}).then(async()=>{
   if(!alive())throw Error('Chart request cancelled.');
   const result=await request('market-continuous-preview',{contractId:market.key},signal);
   if(!alive()||result?.anchor!==market.key)throw Error('Invalid representative history response.');
   return result;
  });
  localQueue=task;return task;
 }
 function setVisible(symbols){visible=[...new Set(symbols)].filter(s=>markets.some(m=>m.displaySymbol===s));}
 async function tick(){
  if(!alive())return;
  const symbol=visible.length?visible[cursor++%visible.length]:null;
  if(symbol)try{await load(symbol,true);if(alive())onStatus('REST candles · no tick stream');}catch{}
  if(alive())timer=setTimeout(tick,Math.max(REST_POLL_MS,nextAt-now()));
 }
 async function start(initialLayout=null){
  try{
   onStatus('Loading TopstepX markets…');
   const result=await serial('market-catalogue',{});
   if(!alive())return;
   archiveEnabled=result.archiveSupported===true;
   markets=providerChartMarkets(result.contracts,result.continuousHistories??result.continuousHistory);
   if(!markets.length){onStatus('No contracts returned by TopstepX.');publish();return;}
   const savedLayout=await initialLayout;
   if(!alive())return;
   primary=selectLiveStartupMarket(markets,savedLayout);
   visible=[primary.displaySymbol];publish();
   await load(primary.displaySymbol);
   if(alive()){if(archiveEnabled)archive.start();onStatus(polling?'REST candles · no tick stream':'REST history ready');if(polling)timer=setTimeout(tick,Math.max(REST_POLL_MS,nextAt-now()));}
   }catch(e){
   if(alive()){
    onStatus(e.message);
    if(polling&&markets.length)timer=setTimeout(tick,Math.max(REST_POLL_MS,nextAt-now()));
    else if(polling&&![400,401,403,404].includes(e.status))timer=setTimeout(()=>void start(initialLayout),Math.max(REST_POLL_MS,nextAt-now()));
   }
   return {error:e};
  }
 }
 function stop(){stopped=true;clearTimeout(timer);archive.stop();}
 signal.addEventListener('abort',stop,{once:true});
 return {start,load,setVisible,stop,readCompletedMinute,readHistoricalPage,readRepresentativeArchive};
}
module.exports={providerChartMarkets,mergeRestBars,createRestChartSource,createChartLimiter,REST_POLL_MS};
