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
const {applyChartMarketPrecision,marketDecimals}=require('../../utils/marketPriceFormat');
const reviewFeatures={
 replay:false,navigation:false,fullscreen:false,layouts:false,alerts:false,accountPanel:false,orderTicket:false,bracketOrders:false,depthLadder:false,
 symbolSearch:false,symbolTyping:false,compare:false,shareView:false,dragDropImport:false,customTimeframes:false,intervalTyping:false,
 'toolbar.trade':false,'menu.chart.order':false,'menu.chart.orderTicket':false,'hotkeys.save':false,
 'dock.watchlist':false,goToDate:false,'statusBar.range':false,'statusBar.rangeTimeframe':false,'statusBar.clock':false,
 'statusBar.market':false,'statusBar.connection':false,'menu.chart.exportData':false,
};

// No trading adapter or persisted chart layout. Original drawings are
// separate, stage-scoped observations, never the final workspace layout. Only
// this independently verified, revealed prefix enters TradeCanvas. The
// chart stays mounted while scrubbing Management. Stage changes reset the
// decision-local tools; timeframe changes only resample revealed bars.
function ReviewChartView({result,source,session,timeframe,onTimeframe,drawingSnapshot}){
 const host=useRef(null),widgetRef=useRef(null),callback=useRef(onTimeframe),[error,setError]=useState(''),[drawingError,setDrawingError]=useState('');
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
    overlayContainer:host.current,
    features:{...reviewFeatures,...(session.mask?.hideDates?{dataWindow:false,symbolInfo:false,drawingSettings:false,marks:false}:{})},
    chartOptions:{timeFormatter:replayChartTimeFormatter(session),timeZone:getDisplayTimeZone(),features:{trading:false,tradingContextMenu:false,timeframes:allowed,defaultTimeframeFavorites:intervals.defaults.filter(tf=>allowed.includes(tf))}},
    resampleTimeframes:true,onTimeframeChange:tf=>callback.current?.(tf)
   });
   const chart=widget.getChart();
   applyChartMarketPrecision(chart,marketDecimals(source.market.instrument,source.market));
   chart.setTimeFormatter(replayChartTimeFormatter(session));
   chart.setTimeZone(getDisplayTimeZone());
   chart.setHostReplayViewport(true);
   widgetRef.current=widget;
  }catch(e){widget?.destroy();widget=null;setError('Unable to initialize review chart.');}
  return()=>{widgetRef.current=null;widget?.destroy();};
 },[source,session]);
 useLayoutEffect(()=>{
  const widget=widgetRef.current;if(!widget||!result)return;
  try{
   widget.setData(result.bars,source.baseTimeframe);
   const chart=widget.getChart();
   chart.setExecutionHistory(result.history,{connect:true,quantities:true,formatTime:ms=>practiceTimeLabel(ms/1000,session)});
   if(result.bars.length){chart.scrollToEnd();}
  }catch(e){setError('Unable to update review chart.');}
 },[result,source,session]);
 useLayoutEffect(()=>{
  const chart=widgetRef.current?.getChart();if(!chart)return;
  setDrawingError('');
  try{chart.setDrawings(drawingSnapshot?JSON.parse(JSON.stringify(drawingSnapshot.drawings)):[]);}
  catch{chart.setDrawings([]);setDrawingError('Recorded drawings could not be restored.');}
 },[source,session,drawingSnapshot]);
 return <div className="relative flex-1 min-h-0 min-w-0">
  {drawingError&&<p role="status" className="absolute top-1 left-2 z-10 text-xs text-warning">{drawingError}</p>}
  <div ref={host} className={'absolute inset-0 '+(!result?'invisible':'')}/>
  {error&&<p role="alert" className="absolute inset-0 flex items-center justify-center bg-bg-surface text-sm text-negative p-4">{error}</p>}
 </div>;
}
function ReplayReviewChart({session,trade,reveal,decisionKey,stageKey,drawingSnapshot=null,drawingStatus='ready'}){
 const [source,setSource]=useState(null),[result,setResult]=useState(null),[sourceError,setSourceError]=useState(''),[windowError,setWindowError]=useState(''),[retry,setRetry]=useState(0);
 const [timeframe,setTimeframe]=useState('1m');
 const latest=useRef(null),timer=useRef(null),active=useRef(null),generation=useRef(0);
 const [requestRevision,setRequestRevision]=useState(0);
 latest.current={source,session,trade,reveal,decisionKey,stageKey};
 useEffect(()=>{
  const controller=new AbortController();
  setSource(null);setResult(null);setSourceError('');setWindowError('');
  loadReviewSource(session,authFetch,controller.signal,trade).then(data=>{if(!controller.signal.aborted)setSource(data);}).catch(e=>{if(!controller.signal.aborted)setSourceError(e.message);});
  return()=>controller.abort();
 },[session,trade.marketKey,trade.instrument,retry]);
 // Schedule at most one update per 75 ms while the range input is moving.
 // Coalesce intermediate positions but do not wait for pointer release.
 useEffect(()=>{
  if(!source)return;
  if(timer.current===null)timer.current=setTimeout(()=>{timer.current=null;setRequestRevision(v=>v+1);},stageKey==='management'?75:0);
 },[source,session,trade,decisionKey,stageKey]);
 useEffect(()=>{
  if(!source)return;
  const job=latest.current,controller=new AbortController(),id=++generation.current;
  active.current?.abort();active.current=controller;setWindowError('');
  readReviewWindow(job.source,job.session,job.trade,job.reveal,controller.signal).then(data=>{
   if(!controller.signal.aborted&&id===generation.current)setResult({key:job.decisionKey,stage:job.stageKey,source:job.source,data});
  }).catch(e=>{if(!controller.signal.aborted&&id===generation.current)setWindowError(e.message);});
  return()=>controller.abort();
 },[source,requestRevision]);
 useEffect(()=>()=>{clearTimeout(timer.current);timer.current=null;active.current?.abort();generation.current++;},[]);
 const ready=result?.key===decisionKey&&result?.source===source;
 const safePrevious=result?.source===source&&result?.stage===stageKey&&stageKey==='management'&&result?.data.through<=reveal.through;
 const displayed=ready||safePrevious?result.data:null;
 const error=sourceError||windowError;
 return <div className="flex flex-col min-h-0 h-full gap-2">
  <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-text-secondary shrink-0"><span>Market context · {practiceTimeLabel(reveal.time,session)}</span><span>Read-only · future bars hidden</span></div>
  <div className="relative flex-1 min-h-0 flex flex-col">
   {source&&<ReviewChartView key={stageKey} result={displayed} source={source} session={session} timeframe={timeframe} onTimeframe={setTimeframe} drawingSnapshot={ready?drawingSnapshot:null}/>}
   {(!displayed||error||!displayed.bars.length)&&<div className="absolute inset-0 z-10 bg-bg-surface flex flex-col items-center justify-center gap-3 text-center p-4">
    {error?<><p role="alert" className="text-sm text-text-secondary">{session.mask?.hideDates?'Original historical data could not be verified or loaded.':error} Review answers and notes remain available.</p><button className="px-3 py-2 rounded border border-border text-sm" onClick={()=>{setResult(null);setRetry(v=>v+1);}}>Retry chart</button></>:<p className="text-sm text-text-secondary">{ready?'No completed source bars available at this decision.':'Loading historical context…'}</p>}
   </div>}
   {!ready&&displayed&&!error&&<div className="absolute top-12 right-3 z-20 pointer-events-none rounded-md border border-border bg-bg-surface shadow-sm px-2.5 py-1.5 text-[11px] text-text-secondary flex items-center gap-2" role="status"><span aria-hidden="true" className="w-3 h-3 rounded-full border border-border border-t-accent animate-spin"/>Updating chart…</div>}
  </div>
  {displayed&&displayed.truncated&&<p className="shrink-0 text-xs text-warning">Long trade: displaying the most recent 120,000 source bars. Earlier executions may be outside the chart window.</p>}
  <p className="text-[11px] text-text-secondary shrink-0">Reconstructed at the original replay bar resolution, not a tick-by-tick reconstruction. {drawingStatus==='loading'?'Loading original drawing evidence…':drawingStatus==='error'?'Original drawing evidence unavailable.':drawingSnapshot?'Original drawings observed at '+practiceTimeLabel(drawingSnapshot.time,session)+'.':'No original drawing snapshot recorded for this decision.'} Review annotations are temporary; changing snapshot replaces them.</p>
 </div>;
}
module.exports=ReplayReviewChart;
module.exports.ReviewChartView=ReviewChartView;
