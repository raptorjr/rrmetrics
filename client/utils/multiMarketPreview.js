// Explicitly limited first UI acceptance preview. Uses existing validated
// historical indexes, never generated prices or saved account checkpoints.
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const {timeframeSeconds,getSessionMarkets}=require('./historicalReplay');
const {createReplayPageLoader}=require('./replayPageLoader');
const {replayMarketSymbol}=require('./replayChartMarkets');
const MAX_SOURCE_BARS=20000,MAX_TOTAL_BARS=80000,MAX_MARKETS=6;
function previewMarkets(datasets,session){
 if(session.mode!=='backtest')return [];
 const all=getSessionMarkets(datasets,Date.parse(session.startTime),Date.parse(session.endTime)).filter(m=>Object.hasOwn(INSTRUMENT_SPECS,m.instrument));
 // Don't silently pick among competing source contracts for one root.
 return all.filter(m=>all.filter(other=>other.instrument===m.instrument).length===1);
}
function createPreviewFrames(sources){
 if(!Array.isArray(sources)||sources.length<2||sources.length>MAX_MARKETS)throw Error('Choose a backtest period with at least two unambiguous supported markets.');
 const keys=new Set();
 for(const s of sources){
  if(keys.has(s.key)||!Number.isSafeInteger(s.intervalSeconds)||s.intervalSeconds<=0||!Array.isArray(s.bars)||s.bars.length<2||s.bars.length>MAX_SOURCE_BARS)throw Error('Invalid preview source.');
  keys.add(s.key);
  let prev=-Infinity;
  for(const b of s.bars){
   if(!Number.isSafeInteger(b.time)||b.time<=prev||![b.open,b.high,b.low,b.close].every(p=>Number.isFinite(p)&&p>0)||b.high<Math.max(b.open,b.low,b.close)||b.low>Math.min(b.open,b.high,b.close))throw Error('Invalid or nonchronological preview candle.');
   prev=b.time;
  }
 }
 if(sources.reduce((sum,s)=>sum+s.bars.length,0)>MAX_TOTAL_BARS)throw Error('Preview range is too large; choose a shorter normal backtest.');
 // End at earliest last completed source candle, rather than inventing fills
 // for a market that has run out of historical data. Existing positions at
 // this boundary remain visible; user can close on a current mark or export.
 const cutoff=Math.min(...sources.map(s=>s.bars.at(-1).time+s.intervalSeconds));
 const beginning=Math.max(...sources.map(s=>s.bars[0].time+s.intervalSeconds));
 if(beginning>=cutoff)throw Error('The market data has no usable overlapping completed-candle period.');
 const indexes=sources.map(()=>0),frames=[];
 while(true){
  let next=Infinity;
  sources.forEach((s,i)=>{const b=s.bars[indexes[i]];if(b)next=Math.min(next,b.time+s.intervalSeconds);});
  if(!Number.isFinite(next)||next>cutoff)break;
  const events=[];
  sources.forEach((s,i)=>{const b=s.bars[indexes[i]];if(b&&b.time+s.intervalSeconds===next){events.push({marketKey:s.key,bar:b});indexes[i]++;}});
  frames.push({clock:next,events});
 }
 if(indexes.some(n=>n<2))throw Error('Insufficient overlapping historical candles.');
 // All prior frames are needed to seed market marks and chart warmup, but
 // the user starts only once every market has at least one completed bar.
 return {frames,initialIndex:frames.findIndex(f=>f.clock>=beginning),cutoff};
}
async function loadMultiMarketPreview(datasets,session,request,signal){
 const markets=previewMarkets(datasets,session);
 if(markets.length<2||markets.length>MAX_MARKETS)throw Error('This backtest needs overlapping historical data for at least two unambiguous supported markets.');
 const loaders=await Promise.all(markets.map(m=>createReplayPageLoader(m,session.startTime,session.endTime,request,signal)));
 if(loaders.some(l=>l.totalBars>MAX_SOURCE_BARS)||loaders.reduce((sum,l)=>sum+l.totalBars,0)>MAX_TOTAL_BARS)throw Error('This first preview supports up to 20,000 candles per market and 80,000 total. Choose a shorter backtest period.');
 const sources=await Promise.all(markets.map(async(m,i)=>({
  key:m.key,instrument:m.instrument,intervalSeconds:timeframeSeconds(m.baseTimeframe),fingerprint:loaders[i].fingerprint,
  bars:await loaders[i].readThrough(loaders[i].totalBars-1)
 })));
 if(signal?.aborted)throw Error('Preview cancelled.');
 const {frames,initialIndex,cutoff}=createPreviewFrames(sources);
 const series=Object.fromEntries(markets.map((m,i)=>[replayMarketSymbol(m),{candles:sources[i].bars,baseTimeframe:m.baseTimeframe,fingerprint:sources[i].fingerprint}]));
 return {markets,sources,series,frames,initialIndex,cutoff};
}
module.exports={previewMarkets,createPreviewFrames,loadMultiMarketPreview,MAX_SOURCE_BARS,MAX_TOTAL_BARS,MAX_MARKETS};
