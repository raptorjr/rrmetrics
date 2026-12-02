const React=require('react');
const {useState,useEffect,useLayoutEffect,useRef}=React;
const {ChartWidget}=require('@tradecanvas/chart/widget');
const {authFetch}=require('../../helper');
const {chartPalette,readChartTheme,resolveChartTheme}=require('../../utils/replayChartTheme');
const {getAppliedTheme}=require('../../../shared/appThemes');
const {getDisplayTimeZone}=require('../../utils/dateUtils');
const {practiceTimeLabel,replayChartTimeFormatter,practiceMarkets}=require('../../utils/replayPracticeMask');
const {replayMarketSymbol}=require('../../utils/replayChartMarkets');
const {replayChartIntervals}=require('../../utils/historicalReplay');
const {loadReviewSource,readReviewWindow}=require('../../utils/replayReviewChart');
const reviewFeatures={
 replay:false,fullscreen:false,layouts:false,alerts:false,accountPanel:false,orderTicket:false,bracketOrders:false,depthLadder:false,
 symbolSearch:false,symbolTyping:false,compare:false,shareView:false,dragDropImport:false,customTimeframes:false,intervalTyping:false,
 'toolbar.trade':false,'menu.chart.order':false,'menu.chart.orderTicket':false,'hotkeys.save':false,
 'dock.watchlist':false,goToDate:false,'statusBar.range':false,'statusBar.rangeTimeframe':false,'statusBar.clock':false,
 'statusBar.market':false,'statusBar.connection':false,'menu.chart.exportData':false,
};

// No trading adapter, no persisted chart layout, no original drawings. Only
// this independently verified, revealed prefix enters TradeCanvas. The
// previous chart is destroyed before painting another decision; timeframe
// changes resample this local prefix, not any unrevealed historical bars.
function ReviewChartView({result,source,session,timeframe,onTimeframe}){
 const host=useRef(null),callback=useRef(onTimeframe),[error,setError]=useState('');
 callback.current=onTimeframe;
 useLayoutEffect(()=>{
  if(!host.current)return;
  let widget;
  try{
   const intervals=replayChartIntervals(source.baseTimeframe,[],[],[timeframe]);
   const allowed=intervals.menu.filter(tf=>!['1w','1M'].includes(tf));
   const initial=allowed.includes(timeframe)?timeframe:intervals.initial;
   const symbol=replayMarketSymbol(practiceMarkets([source.market],session)[0]);
   const theme=chartPalette(getAppliedTheme(),resolveChartTheme(readChartTheme(),document.documentElement.dataset.theme));
   widget=new ChartWidget(host.current,{
    symbol,timeframe:initial,timeframes:allowed,theme,ui:'modern',trading:false,layouts:false,shareUrl:false,
    overlayContainer:host.current.closest('dialog')||host.current,
    features:{...reviewFeatures,...(session.mask?.hideDates?{dataWindow:false,symbolInfo:false,drawingSettings:false,marks:false}:{})},
    chartOptions:{timeFormatter:replayChartTimeFormatter(session),timeZone:getDisplayTimeZone(),features:{trading:false,tradingContextMenu:false,timeframes:allowed,defaultTimeframeFavorites:intervals.defaults.filter(tf=>allowed.includes(tf))}},
    resampleTimeframes:true,onTimeframeChange:tf=>callback.current?.(tf)
   });
   const chart=widget.getChart();
   chart.setTimeFormatter(replayChartTimeFormatter(session));
   chart.setTimeZone(getDisplayTimeZone());
   widget.setData(result.bars,source.baseTimeframe);
   chart.setExecutionHistory(result.history,{connect:true,quantities:true,formatTime:ms=>practiceTimeLabel(ms/1000,session)});
   chart.scrollToEnd();
  }catch(e){widget?.destroy();widget=null;setError('Unable to initialize review chart.');}
  return()=>widget?.destroy();
 },[result,source,session]);
 return <div className="relative flex-1 min-h-0 min-w-0">
  <div ref={host} className="absolute inset-0"/>
  {error&&<p role="alert" className="absolute inset-0 flex items-center justify-center bg-bg-surface text-sm text-negative p-4">{error}</p>}
 </div>;
}
function ReplayReviewChart({session,trade,reveal,decisionKey}){
 const [source,setSource]=useState(null),[result,setResult]=useState(null),[sourceError,setSourceError]=useState(''),[windowError,setWindowError]=useState(''),[retry,setRetry]=useState(0);
 const [timeframe,setTimeframe]=useState('1m');
 useEffect(()=>{
  const controller=new AbortController();
  setSource(null);setResult(null);setSourceError('');
  loadReviewSource(session,authFetch,controller.signal).then(data=>{if(!controller.signal.aborted)setSource(data);}).catch(e=>{if(!controller.signal.aborted)setSourceError(e.message);});
  return()=>controller.abort();
 },[session,retry]);
 useEffect(()=>{
  if(!source)return;
  const controller=new AbortController();
  setWindowError('');
  readReviewWindow(source,session,trade,reveal,controller.signal).then(data=>{if(!controller.signal.aborted)setResult({key:decisionKey,source,data});}).catch(e=>{if(!controller.signal.aborted)setWindowError(e.message);});
  return()=>controller.abort();
 },[source,session,trade,decisionKey]);
 const ready=result?.key===decisionKey&&result?.source===source;
 const error=sourceError||windowError;
 return <div className="flex flex-col min-h-0 h-full gap-2">
  <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-text-secondary shrink-0"><span>Market context · {practiceTimeLabel(reveal.time,session)}</span><span>Read-only · future bars hidden</span></div>
  {error?<div className="flex-1 flex flex-col justify-center items-center text-center gap-3 p-4"><p role="alert" className="text-sm text-text-secondary">{session.mask?.hideDates?'Original historical data could not be verified or loaded.':error} Review answers and notes remain available.</p><button className="px-3 py-2 rounded border border-border text-sm" onClick={()=>{setResult(null);setRetry(v=>v+1);}}>Retry chart</button></div>:!ready?<div className="flex-1 flex items-center justify-center text-sm text-text-secondary">Loading historical context…</div>:!result.data.bars.length?<p className="text-sm text-text-secondary p-4">No completed source bars available at this decision.</p>:<>
   {result.data.truncated&&<p className="shrink-0 text-xs text-warning">Long trade: displaying the most recent 120,000 source bars. Earlier executions may be outside the chart window.</p>}
   <ReviewChartView key={decisionKey} result={result.data} source={source} session={session} timeframe={timeframe} onTimeframe={setTimeframe}/>
  </>}
  <p className="text-[11px] text-text-secondary shrink-0">Reconstructed at the original replay bar resolution, not a tick-by-tick reconstruction. Chart annotations are temporary and decision-local.</p>
 </div>;
}
module.exports=ReplayReviewChart;
