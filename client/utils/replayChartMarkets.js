const { timeframeSeconds,replayChartIntervals } = require('./historicalReplay');
const { normalizeOhlcvRows } = require('./backtestingReplay');
const { createReplayPageLoader } = require('./replayPageLoader');

// The exact source contract is part of a chart's identity, even if two
// imported datasets have the same root instrument.
function replayMarketSymbol(market) {
  if(market.displaySymbol)return market.displaySymbol;
  return market.sourceSymbol ? market.instrument+' ['+market.sourceSymbol+']' : market.instrument;
}
function catalogueSymbols(markets) {
  return markets.map(market=>({symbol:replayMarketSymbol(market),description:market.label,type:'futures'})).sort((a,b)=>a.symbol.localeCompare(b.symbol,'en'));
}
function revealedCount(candles,baseTimeframe,replayTime) {
  const interval=timeframeSeconds(baseTimeframe);
  if(!interval||!replayTime)return 0;
  let lo=0,hi=candles.length;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(candles[mid].time+interval<=replayTime)lo=mid+1;else hi=mid;
  }
  return lo;
}
function toChartBars(candles,start,end) {
  return candles.slice(start,end).map(bar=>({...bar,time:bar.time*1000,volume:Number(bar.volume||0)}));
}
function canTradeReplayChart(widget,executionSymbol,liveWidgets) {
  return Boolean(widget&&widget.getSymbol()===executionSymbol&&liveWidgets.includes(widget));
}
function guardMenuItems(items,allowed,observe) {
  return items.map(item=>({...item,onSelect:()=>{
    const accepted=allowed();
    try{observe?.(item,accepted);}catch{}
    if(accepted)item.onSelect?.();
  },...(item.submenu?{submenu:guardMenuItems(item.submenu,allowed,observe)}:{})}));
}
function layoutSymbols(layout,executionSymbol) {
  return [...new Set((layout?.cells||[]).map(cell=>layout.rrMultiSymbol?cell.symbol:executionSymbol))];
}

// Canonicalize by symbol, not across unrelated markets. Prefer a live chart
// over parked state (including an empty drawing list after deletion).
function cleanReplayLayout(layout,executionSymbol,markets,bank={},visibleCount=layout.cells.length,sources={}) {
  const allowed=new Set(markets.map(replayMarketSymbol));
  const cells=layout.cells.map(cell=>{
    const symbol=layout.rrMultiSymbol?cell.symbol:executionSymbol;
    if(!allowed.has(symbol))throw Error('Saved chart market is unavailable: '+symbol);
    return {...cell,symbol,chart:cell.chart?{...cell.chart,symbol,orders:[],positions:[]}:null};
  });
  const drawings=Object.assign(Object.create(null),bank);
  for(const symbol of new Set(cells.map(cell=>cell.symbol))){
    const same=cells.filter(cell=>cell.symbol===symbol&&cell.chart);
    const live=cells.slice(0,visibleCount).filter(cell=>cell.symbol===symbol&&cell.chart);
    const active=cells[layout.active];
    if(!layout.sync?.drawings){
      drawings[symbol]=[...new Map(same.flatMap(cell=>cell.chart.drawings||[]).map(d=>[d.id,d])).values()];
    }else if(active?.symbol===symbol&&active.chart&&layout.active<visibleCount){
      drawings[symbol]=active.chart.drawings||[];
    }else if(live.length){
      drawings[symbol]=live[0].chart.drawings||[];
    }else if(!Object.hasOwn(drawings,symbol)){
      drawings[symbol]=same[0]?.chart?.drawings||[];
    }
  }
  return {...layout,rrMultiSymbol:true,rrDrawings:drawings,rrContextSources:sources,
    sync:{...layout.sync,symbol:layout.sync?.symbol===true,interval:false,drawings:true,replay:false},
    cells:cells.map(cell=>({...cell,chart:cell.chart?{...cell.chart,drawings:drawings[cell.symbol]||[]}:null}))};
}
async function loadContextSeries(market,start,end,request,transformBar=null) {
  const params=new URLSearchParams({start:new Date(start).toISOString(),end:new Date(end).toISOString(),
    instrument:market.instrument,timeframe:market.baseTimeframe,sourceSymbol:market.sourceSymbol||'__none__'});
  const res=await request('/api/market-data/query?'+params.toString());
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'Unable to load historical chart data.');
  const candles=normalizeOhlcvRows(data.bars||[]);
  if(candles.length<2||!/^[a-f0-9]{64}$/.test(data.fingerprint||''))throw Error('Historical chart data is incomplete.');
  return {market,candles:transformBar?candles.map(transformBar):candles,baseTimeframe:market.baseTimeframe,fingerprint:data.fingerprint};
}
async function loadPagedContextSeries(market,start,end,replayTime,request,transformBar=null) {
  const loader=await createReplayPageLoader(market,start,end,request,undefined,undefined,transformBar);
  const candles=await loader.readThroughTime(replayTime);
  return {market,candles,baseTimeframe:market.baseTimeframe,fingerprint:loader.fingerprint,sourceMode:'paged-v1',loader};
}
function verifyContextSource(series,saved) {
  if(saved&&(series.market.key!==saved.marketKey||series.baseTimeframe!==saved.baseTimeframe||series.fingerprint!==saved.fingerprint||series.sourceMode!==saved.sourceMode)){
    throw Error('Historical context source has changed: '+series.market.label+'. Saved trades are preserved.');
  }
}
// Rebind a visual-only seed to the new month. Exact contract if available,
 // otherwise the same instrument root, otherwise the execution instrument.
function preferredPracticeMarket(markets,key){
  if(!key)return null;
  return markets.find(m=>m.key===key)||markets.find(m=>m.instrument===key.split('::')[0])||null;
}
function carryPracticeLayout(setup,markets,executionMarket){
  const source=setup?.layout;
  if(!source?.cells?.length||!executionMarket)return null;
  const cells=source.cells.map(cell=>{
    const market=cell.marketKey===setup.marketKey?executionMarket:preferredPracticeMarket(markets,cell.marketKey)||executionMarket;
    const symbol=replayMarketSymbol(market);
    const intervals=replayChartIntervals(market.baseTimeframe,market.availableTimeframes,[],[cell.timeframe]);
    const timeframe=intervals.menu.includes(cell.timeframe)?cell.timeframe:intervals.initial;
    // Drawings come along only when a prop journey continues in the same month.
    const drawings=setup.drawingsByMarket?.[market.key]??[];
    const chart=cell.chart?{...cell.chart,symbol,timeframe,viewport:{barWidth:8,barSpacing:2,offset:0},drawings,orders:[],positions:[],alerts:[]}:null;
    return {v:1,symbol,timeframe,scaleMode:cell.scaleMode,invertScale:cell.invertScale,settings:cell.settings,...(typeof cell.indicatorLegendCollapsed==='boolean'?{indicatorLegendCollapsed:cell.indicatorLegendCollapsed}:{}),chart};
  });
  const rrDrawings={};
  for(const market of markets)if(setup.drawingsByMarket?.[market.key])rrDrawings[replayMarketSymbol(market)]=setup.drawingsByMarket[market.key];
  return {v:1,kind:'grid',layout:source.layout,active:source.active,sync:{...source.sync,symbol:source.sync?.symbol===true,interval:false,drawings:true,replay:false},rrMultiSymbol:true,rrDrawings,rrContextSources:{},cells};
}
module.exports={preferredPracticeMarket,carryPracticeLayout,replayMarketSymbol,catalogueSymbols,revealedCount,toChartBars,canTradeReplayChart,guardMenuItems,layoutSymbols,cleanReplayLayout,loadContextSeries,loadPagedContextSeries,verifyContextSource};
