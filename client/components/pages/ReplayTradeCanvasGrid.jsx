const React = require('react');
const {workingOrders}=require('../../utils/replayOrderQueue');
const { useEffect, useLayoutEffect, useMemo, useRef, useState } = React;
const {createPortal}=require('react-dom');
const {readChartTheme,saveChartTheme,resolveChartTheme,chartPalette,chartPaletteMode}=require('../../utils/replayChartTheme');
const {captureReviewChartObservation}=require('../../utils/reviewChartObservation');
const {restoreReplayGridViews,syncReplayJumpViews,resolveLiveView,captureLiveGridViews}=require('../../utils/replayChartViewport');
const {liveChartUpdate,replaceLiveChartSeries}=require('../../utils/liveChartUpdates');
const {liveChartStatus,liveCandleNotice,liveCountdownTimeframe}=require('../../utils/liveChartStatus');
const {liveHistoryWarnings}=require('../../utils/liveHistoryWarnings');
const {marketDailyChange,stableLiveDailyDisplay}=require('../../utils/marketDailyChange');
const MarketDailyStrip=require('../shared/MarketDailyStrip');
const LiveSessionIndicators=require('../shared/LiveSessionIndicators');
const {liveSessionIndicators}=require('../../utils/liveSessionIndicators');
const useReplayMarketDailyChanges=require('../shared/useReplayMarketDailyChanges');
const {captureDrawingDiagnostics}=require('../../utils/liveDrawingDiagnostics');
const {captureDailyCandleDiagnostics}=require('../../utils/liveDailyCandleDiagnostics');
const {dailySessionWindow,compareDailySessions}=require('../../utils/liveDailySessionComparison');
const {THANKSGIVING_2026,analyzeHolidaySessions,verifiedHolidayScenario}=require('../../utils/liveHolidaySessions');
const {createLiveNativeHistory,supportsLiveHistory}=require('../../utils/liveNativeHistory');
const {createRepresentativeHistoryReader}=require('../../utils/liveRepresentativeHistory');
const {applyReadOnlyAccountOverlay,executionButtons}=require('../../utils/liveAccountOverlays');
const {practiceMarketReadiness}=require('../../utils/practiceMarketReadiness');
const { ChartWidgetGrid } = require('@tradecanvas/chart/widget');
const {customChartPlugins:sessionPlugins}=require('../../utils/sessionsIndicator');
const {VOLUME_ID,volumeChartPlugins,migrateVolumeLayout,markManagedVolumeLayout}=require('../../utils/volumeIndicator');
const customChartPlugins=[...sessionPlugins,...volumeChartPlugins];
const {economicNewsIndicator,createEconomicNewsHost}=require('../../utils/economicNewsIndicator');
const {NewsDayDialog}=require('../shared/EconomicCalendarNews');
const {createSharedIndicatorPreferences}=require('../../utils/sharedIndicatorPreferences');
const {createMarketFavoriteHost}=require('../../utils/marketFavorites');
const {liveHealth}=require('../../utils/liveHealth');
const {applyHealthItem}=require('../../utils/liveHealthItem');
const {HIDDEN_DATE_CSS,workspaceChartFeatures,hostTradingOptions,workspaceAllowsExecution,chartLegend}=require('../../utils/workspaceChartFeatures');
const { SharedChartHistory } = require('@tradecanvas/chart');
const {replayPerformance:perf}=require('../../utils/replayPerformance');
const {bookFacts,chartPayloadFacts,nativeChartFacts,briefError}=require('../../utils/replayActionTrace');
const { chartHistorySource } = require('../../utils/replayChartSource');
const {defaultExecutionHistory,validExecutionCount,replayExecutionHistory}=require('../../utils/replayExecutionHistory');
const {liveChartExecutions}=require('../../utils/liveChartExecutions');
const {practiceTimeLabel,practiceBarTransform,replayChartTimeFormatter}=require('../../utils/replayPracticeMask');
const { createReplayPageLoader } = require('../../utils/replayPageLoader');
const { replayChartIntervals, timeframeSeconds } = require('../../utils/historicalReplay');
const {getAppliedTheme}=require('../../../shared/appThemes');
const {applyChartMarketPrecision,marketDecimals,marketTick}=require('../../utils/marketPriceFormat');
const {createSettingsAutoSave}=require('../../utils/settingsAutoSave');
const { toReplayChartPosition, snapReplayPrice, replayPositionColors } = require('../../utils/backtestingReplay');
const {chartBracketOrders,moveBracketOrder}=require('../../utils/replayDynamicBrackets');
const {virtualBook}=require('../../utils/replayLiveBook');
const { loadReplayChartPreferences, saveReplayChartPreferences, defaultMemory, formatTradingAmounts, formatPendingDistance } = require('../../utils/replayTradingDisplay');
const ReplayGoTo = require('./ReplayGoTo');
const ReplayTradingSettings = require('./ReplayTradingSettings');
const {defaultConfirmations}=require('../../utils/practiceConfirmationPreferences');
const { addReplayTradingSettingsButton } = require('../../utils/replayTradingToolbar');
const { authFetch } = require('../../helper');
const { getDateFormat, getTimeFormat } = require('../../utils/dateUtils');
const { replayMarketSymbol, catalogueSymbols, revealedCount, toChartBars, canTradeReplayChart, guardMenuItems, layoutSymbols, cleanReplayLayout, loadContextSeries, loadPagedContextSeries, verifyContextSource } = require('../../utils/replayChartMarkets');

// The widget mutates its own base series when appending. Never give it
// the React replay snapshot or another chart's array.
const loadReplayData = (widget, bars, baseTimeframe, preserveViewport = true) => {
  const chart = widget.getChart();
  chart.setHostReplayViewport(preserveViewport);
  try {
    widget.setData(bars.slice(), baseTimeframe);
  } finally {
    chart.setHostReplayViewport(true);
  }
};

const MobileChartControls=require('../shared/MobileChartControls');
const ChartOptionsMenu=require('../shared/ChartOptionsMenu');
const {AppModal}=require('../shared/AppModal');
const useChartLevelAlerts=require('../shared/useChartLevelAlerts');
const useSharedLiveDrawings=require('../shared/useSharedLiveDrawings');
const ReplayTradeCanvasGrid = ({
  ticker, executionMarket, markets = [], historicalStart, historicalEnd, practiceSession, liveMode=false, paperMode=false, mobile=false,
  marketSeries=null, marketBooks=null, virtualPresets=null, providerOverlays=null, hostStatus=false, hostStatusAt=0, liveTrading=null, accountNotice=null, providerTradingHours=null, demoProviderMode=false, practiceProviderMode=false, demoExecutionHistory=null, providerExecutionHistory=null, providerExecutionScope=null, providerExecutionDay=null, onMarketFocus, loadLiveSeries, loadLiveHistory, loadRepresentativeArchive, onLiveSymbols, activeViewRef, actionTrace=null,
  fullHeight, captureRef, drawingSnapshotRef, drawingDiagnosticsRef, dailyCandleDiagnosticsRef, holidayDiagnosticsRef, dailySessionDiagnosticsRef, chartLoadDiagnostics, pendingRef, restoreLayout, freshLayout=false, onReady, onRestoreError,
  timeframe,
  availableTimeframes,
  baseCandles, pagedSource, pagedMode=false,
  replayTime,
  baseTimeframe,
  position, closedTrades=[],
  pendingOrder,
  onActiveChartChange, onGoTo, onLayoutPreferenceChange, jumpRevision=0, compactLiveHeader=false, chartOptions, chartAlertSourceId=null, chartAlertsVisible=false, showChartAlertControls=false,
  chartFull=false, onToggleChartFull, statusInfo=null,
  onPracticeConfirmations, spec, currentPrice, chartMenuItems, onOrderModify, onOrderQuantityClick, onOrderQuantityDrag, onOrderStopAdd, onOrderCancel, onPositionModify, onPositionClose,
}) => {
  const interactionRef = useRef(null);
  interactionRef.current = { chartMenuItems, onOrderModify, onOrderQuantityClick, onOrderQuantityDrag, onOrderStopAdd, onOrderCancel, onPositionModify, onPositionClose, onMarketFocus, loadLiveSeries, loadLiveHistory, loadRepresentativeArchive, onLiveSymbols, actionTrace };
  const hostRef = useRef(null);
  const goToRef = useRef(null);
  // The desktop's Settings, and the group that was open last.
  const [settingsOpen,setSettingsOpen]=useState(false),[settingsGroup,setSettingsGroup]=useState('chart');
  const [labelUnits, setLabelUnits] = useState(['currency']);
  const [historyDetailsOpen,setHistoryDetailsOpen]=useState(false);
  const [accountNoticeDetails,setAccountNoticeDetails]=useState(null);
  const [tagSide,setTagSide]=useState('right'),savedTagSideRef=useRef('right');
  const [crosshairSync,setCrosshairSync]=useState('time'),savedCrosshairSync=useRef('time');
  const [appliedCrosshairSync,setAppliedCrosshairSync]=useState('time');
  const [showNavigation,setShowNavigation]=useState(true),savedNavigationRef=useRef(true);
  const [phoneCandleChange,setPhoneCandleChange]=useState(false),savedCandleChangeRef=useRef(false);
  const legendRef=useRef(null);legendRef.current=chartLegend(mobile,phoneCandleChange);
  const savedUnitsRef = useRef(['currency']);
  const [executionHistory,setExecutionHistory]=useState(defaultExecutionHistory),savedExecutionHistoryRef=useRef(defaultExecutionHistory());
  const [practiceConfirmations,setPracticeConfirmations]=useState(defaultConfirmations),savedConfirmationsRef=useRef(defaultConfirmations());
  const confirmationCallback=useRef(onPracticeConfirmations);confirmationCallback.current=onPracticeConfirmations;
  const savedMemoryRef=useRef(defaultMemory());
  const [memoryDraft,setMemoryDraft]=useState(defaultMemory),[appliedMemory,setAppliedMemory]=useState(defaultMemory);
  const [settingsStatus, setSettingsStatus] = useState('loading');
  const [settingsError, setSettingsError] = useState('');
  const loadGeneration = useRef(0);
  // Settings save each change by themselves, on the phone and the desktop.
  // A number that is not valid yet is left out: the last valid one stays.
  const settingsValuesRef=useRef(null);
  settingsValuesRef.current={units:labelUnits,tagSide,practiceConfirmations,phoneCandleChange,memory:memoryDraft,showNavigation,crosshairSync,
    executionHistory:validExecutionCount(executionHistory.count)?executionHistory:{...executionHistory,count:savedExecutionHistoryRef.current.count}};
  const savedSettings=()=>({units:savedUnitsRef.current,tagSide:savedTagSideRef.current,practiceConfirmations:savedConfirmationsRef.current,phoneCandleChange:savedCandleChangeRef.current,memory:savedMemoryRef.current,showNavigation:savedNavigationRef.current,crosshairSync:savedCrosshairSync.current,executionHistory:savedExecutionHistoryRef.current});
  const keepSettings=v=>{
    savedUnitsRef.current=v.units;savedTagSideRef.current=v.tagSide;savedConfirmationsRef.current=v.practiceConfirmations;savedCandleChangeRef.current=v.phoneCandleChange;savedMemoryRef.current=v.memory;savedNavigationRef.current=v.showNavigation;savedCrosshairSync.current=v.crosshairSync;savedExecutionHistoryRef.current=v.executionHistory;
    confirmationCallback.current?.(v.practiceConfirmations);
    if(mountedRef.current){setAppliedMemory(v.memory);setAppliedCrosshairSync(v.crosshairSync);}
  };
  // Put on screen what is kept.
  const showSavedSettings=()=>{
    setLabelUnits(savedUnitsRef.current);setTagSide(savedTagSideRef.current);setPracticeConfirmations(savedConfirmationsRef.current);setPhoneCandleChange(savedCandleChangeRef.current);setMemoryDraft(savedMemoryRef.current);setShowNavigation(savedNavigationRef.current);setCrosshairSync(savedCrosshairSync.current);setExecutionHistory(savedExecutionHistoryRef.current);
  };
  const autoSaveRef=useRef(null);
  autoSaveRef.current??=createSettingsAutoSave({
    read:()=>settingsValuesRef.current,
    save:async v=>{await saveReplayChartPreferences(v.units,v.memory,authFetch,v.tagSide,v.showNavigation,v.executionHistory,confirmationCallback.current?v.practiceConfirmations:undefined,v.crosshairSync,v.phoneCandleChange===savedCandleChangeRef.current?undefined:v.phoneCandleChange);return v;},
    onSaved:v=>{keepSettings(v);if(mountedRef.current)setSettingsError('');},
    onFailed:()=>{autoSaveRef.current.settled(savedSettings());if(mountedRef.current){showSavedSettings();setSettingsError('Could not save. The last change was put back.');}},
  });
  const autoSave=autoSaveRef.current;
  const keepValidCount=()=>{if(!validExecutionCount(executionHistory.count))setExecutionHistory(h=>({...h,count:savedExecutionHistoryRef.current.count}));};
  const mountedRef = useRef(false);
  const refreshSettings = async () => {
    const generation = ++loadGeneration.current;
    await autoSave.idle();
    if (!mountedRef.current || generation !== loadGeneration.current) return;
    setSettingsStatus('loading'); setSettingsError('');confirmationCallback.current?.(null);
    try {
      const values=await loadReplayChartPreferences(authFetch);
      if (!mountedRef.current || generation !== loadGeneration.current) return;
      keepSettings(values);showSavedSettings();autoSave.settled(savedSettings());setSettingsStatus('ready');
    } catch {
      if (!mountedRef.current || generation !== loadGeneration.current) return;
      setSettingsStatus('load-error'); setSettingsError('Could not load saved settings. Retry to edit.');
    }
  };
  useEffect(() => {
    mountedRef.current = true;
    void refreshSettings();
    return () => { mountedRef.current = false; ++loadGeneration.current; };
  }, []);
  const openSettingsRef = useRef(null);
  openSettingsRef.current = () => {
    if(settingsOpen)return;
    setSettingsOpen(true);
    void refreshSettings();
  };
  useEffect(()=>{if(settingsStatus==='ready')void autoSave.changed();},[settingsStatus,labelUnits,tagSide,executionHistory,practiceConfirmations,phoneCandleChange,memoryDraft,showNavigation,crosshairSync]);
  const gridRef = useRef(null);
  const sharedIndicatorsRef=useRef(null);
  const layoutPreferenceRef=useRef(onLayoutPreferenceChange);layoutPreferenceRef.current=onLayoutPreferenceChange;
  const notifyLayoutPreference=()=>{if(restoredRef.current)layoutPreferenceRef.current?.();};
  const [sharedIndicatorError,setSharedIndicatorError]=useState('');
  const [economicNewsNotice,setEconomicNewsNotice]=useState(''),[economicNewsDetails,setEconomicNewsDetails]=useState(null);
  const [marketFavoriteError,setMarketFavoriteError]=useState('');
  const appliedExecutionsRef=useRef(new WeakMap());
  const traceOverlayRef=useRef(new WeakMap()),traceWidgetIds=useRef(new WeakMap()),nextTraceWidgetId=useRef(0);
  const openId=position?.id,openFills=position?.fills;
  const chartExecutions=useMemo(()=>replayExecutionHistory(closedTrades,openId?{id:openId,fills:openFills}:null,executionHistory),[closedTrades,openId,openFills,executionHistory]);
  const providerChartExecutions=useMemo(()=>liveChartExecutions(providerExecutionHistory,executionHistory,providerExecutionScope,providerExecutionDay),[providerExecutionHistory,executionHistory,providerExecutionScope,providerExecutionDay]);
  const hideDates=!liveMode&&!!practiceSession?.mask?.hideDates;
  const executionOptions=useMemo(()=>({connect:executionHistory.connect,quantities:executionHistory.quantities,formatTime:ms=>practiceTimeLabel(ms/1000,practiceSession)}),[executionHistory.connect,executionHistory.quantities,practiceSession]);
  const restoredRef = useRef(false);
  const pendingLiveViewsRef=useRef(new Map());
  const restoreStartedRef=useRef(false),restoringViewsRef=useRef(!!restoreLayout);
  const [gridRevision,setGridRevision]=useState(0);
  // The phone never shows TradeCanvas's own toolbar. Its menu opens from the
  // Live gear, or from the chart row where a workspace has no gear.
  const [localOptionsOpen,setLocalOptionsOpen]=useState(false),[,refreshOptions]=useState(0);
  const optionsOpen=mobile&&(chartOptions?chartOptions.open:localOptionsOpen);
  const closeOptions=()=>{setLocalOptionsOpen(false);chartOptions?.onClose();};
  const reopenOptions=()=>{if(chartOptions)chartOptions.onOpen();else setLocalOptionsOpen(true);};
  useEffect(()=>{if(optionsOpen)void refreshSettings();},[optionsOpen]);
  const mobileHostNotifications=mobile&&liveMode&&!!chartAlertSourceId&&!!chartOptions;
  useEffect(()=>{gridRef.current?.setCrosshairSyncMode?.(appliedCrosshairSync);},[appliedCrosshairSync]);
  useEffect(()=>{for(const widget of gridRef.current?.getWidgets()??[])widget.getChart().setLegend(legendRef.current);},[mobile,phoneCandleChange]);
  const [chartTheme,setChartTheme]=useState(()=>readChartTheme());
  const themeRef=useRef(chartTheme), expectedThemeRef=useRef(null);
  const contextWorkRef=useRef(new Map());
  const historyRef=useRef(null);
  const contextAbortRef=useRef(null);
  const [contextError,setContextError]=useState('');
  const desiredTheme=()=>resolveChartTheme(themeRef.current,document.documentElement.dataset.theme);
  const desiredChartTheme=()=>chartPalette(getAppliedTheme(),desiredTheme());
  const applyTheme=()=>{const theme=desiredChartTheme();expectedThemeRef.current=chartPaletteMode(theme);gridRef.current?.setTheme(theme);setGridRevision(v=>v+1);};
  const chooseTheme=value=>{themeRef.current=value;setChartTheme(value);saveChartTheme(value);applyTheme();};
  const [activeChart,setActiveChart]=useState(0),activeChartRef=useRef(0);
  const cacheRef=useRef(new Map()),requestsRef=useRef(new Map()),widgetStateRef=useRef(new WeakMap()),healthRef=useRef({state:new WeakMap(),items:new WeakMap()});
  useEffect(()=>{
    historyRef.current?.configure(appliedMemory.retainedResolution);
    if(pagedMode){pagedSource?.resizeCache(appliedMemory.rawPages);for(const series of [...cacheRef.current.values(),...Object.values(marketSeries??{})])series.loader?.resizeCache(appliedMemory.rawPages);}
  },[appliedMemory,pagedSource,pagedMode]);
  const drawingBankRef=useRef(Object.create(null));
  const liveRef=useRef(null);
  const executionSymbol=executionMarket?replayMarketSymbol(executionMarket):ticker;
  liveRef.current={executionSymbol,markets,baseCandles,baseTimeframe,replayTime,historicalStart,historicalEnd,pagedSource,pagedMode,paperMode,marketSeries,marketBooks,providerOverlays,demoProviderMode,practiceProviderMode};
  const readIntervals=key=>{try{const value=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(value)?value.filter(v=>typeof v==='string'):[];}catch{return [];}};
  const intervalOptions=market=>replayChartIntervals(market?.baseTimeframe||baseTimeframe||timeframe,
    market?.availableTimeframes||availableTimeframes,readIntervals('tcw:tf-favorites'),
    [...readIntervals('tcw:tf-custom'),...(restoreLayout?.cells?.map(cell=>cell.timeframe)||[])]);
  const marketFor=symbol=>liveRef.current.markets.find(m=>replayMarketSymbol(m)===symbol);
  const seriesFor=symbol=>{
    const live=liveRef.current;
    if(live.marketSeries)return Object.hasOwn(live.marketSeries,symbol)?live.marketSeries[symbol]:cacheRef.current.get(symbol);
    return symbol===live.executionSymbol
      ? {candles:live.baseCandles,baseTimeframe:live.baseTimeframe,loader:live.pagedSource}
      : cacheRef.current.get(symbol);
  };
  const readDrawingChart=w=>!!w&&gridRef.current?.getWidgets().includes(w)&&restoredRef.current&&widgetStateRef.current.get(w)?.symbol===w.getSymbol()&&!widgetStateRef.current.get(w)?.loading;
  const rememberSharedDrawing=(w,s)=>{drawingBankRef.current[s]=JSON.parse(JSON.stringify(w.getChart().getDrawings()));};
  const sharedDrawings=useSharedLiveDrawings({sourceId:chartAlertSourceId,visible:chartAlertsVisible,gridRef,ready:restoredRef,marketFor,remember:rememberSharedDrawing,canRead:readDrawingChart,revision:gridRevision});
  const sharedDrawingsRef=useRef(sharedDrawings);sharedDrawingsRef.current=sharedDrawings;
  const drawingAlerts=useChartLevelAlerts({sourceId:chartAlertSourceId,visible:chartAlertsVisible,gridRef,ready:restoredRef,marketFor,remember:(w,s)=>{drawingBankRef.current[s]=JSON.parse(JSON.stringify(w.getChart().getDrawings()));},canRead:w=>!!w&&gridRef.current?.getWidgets().includes(w)&&restoredRef.current&&widgetStateRef.current.get(w)?.symbol===w.getSymbol()&&!widgetStateRef.current.get(w)?.loading,revision:gridRevision,active:activeChart,showControls:showChartAlertControls,onConverted:(w,value)=>sharedDrawingsRef.current.converted(w,value),sharedReady:w=>sharedDrawingsRef.current.ready(w),sharedDefinition:(w,id)=>sharedDrawingsRef.current.linkDefinition(w,id)});
  const drawingAlertsRef=useRef(drawingAlerts);drawingAlertsRef.current=drawingAlerts;
  const nativeHistoryRef=useRef(null);
  if(!nativeHistoryRef.current)nativeHistoryRef.current=createLiveNativeHistory((...args)=>interactionRef.current.loadLiveHistory(...args),()=>{if(mountedRef.current)setGridRevision(v=>v+1);},Date.now,symbol=>verifiedHolidayScenario(marketFor(symbol)?.key),chartLoadDiagnostics);
  const nativeHistoryEnabled=liveMode&&hostStatus&&!!loadLiveHistory;
  const representativeRef=useRef(null);
  const historyFor=tf=>representativeRef.current&&supportsLiveHistory(tf)?representativeRef.current:nativeHistoryRef.current;
  // Use representative history automatically, pinning evidence for this
  // workspace. The reader selects exact-contract fallback when needed.
  if(nativeHistoryEnabled&&loadRepresentativeArchive&&!representativeRef.current){
    const read=createRepresentativeHistoryReader(
      symbol=>interactionRef.current.loadRepresentativeArchive(symbol),
      (...args)=>interactionRef.current.loadLiveHistory(...args),
      ()=>mountedRef.current&&representativeRef.current===history
    );
    const history=createLiveNativeHistory(read,()=>{
      if(mountedRef.current&&representativeRef.current===history)setGridRevision(v=>v+1);
    });
    representativeRef.current=history;
  }
  const nativePage=(widget,older=false)=>{
    if(!nativeHistoryEnabled||widgetStateRef.current.get(widget)?.loading)return;
    const symbol=widget.getSymbol(),tf=widget.getTimeframe(),series=seriesFor(symbol);
    if(!supportsLiveHistory(tf)||!series?.candles?.length)return;
    // A daily chart cannot use minute aggregation as a fallback. Let its
    // first native page take precedence over intraday initial/older pages.
    const visibleInitial=(dailyOnly=false)=>(gridRef.current?.getWidgets()??[]).some(w=>{
      const s=w.getSymbol(),t=w.getTimeframe();
      return (!dailyOnly||t==='1d')&&supportsLiveHistory(t)&&!widgetStateRef.current.get(w)?.loading&&!!seriesFor(s)?.candles?.length&&historyFor(t).status(s,t).initialPending;
    });
    if(older&&visibleInitial()||tf!=='1d'&&visibleInitial(true))return;
    void historyFor(tf).page(symbol,tf,series.candles,older);
  };
  const historyStatus=(widget,through=liveRef.current.replayTime)=>liveRef.current.pagedMode?historyRef.current?.status(widget.getChart(),through*1000)||'loading':'ready';
  const bookFor=widget=>liveRef.current.marketBooks?.[widget.getSymbol()];
  const isExecution=widget=>workspaceAllowsExecution(liveMode,liveRef.current.paperMode)&&(liveRef.current.marketBooks?!!bookFor(widget)&&!!gridRef.current?.getWidgets().includes(widget):canTradeReplayChart(widget,liveRef.current.executionSymbol,gridRef.current?.getWidgets()||[])) && !widgetStateRef.current.get(widget)?.loading;
  const canInteract=widget=>(isExecution(widget)||(liveMode&&(liveRef.current.demoProviderMode&&liveRef.current.providerOverlays?.[widget.getSymbol()]?.editable&&seriesFor(widget.getSymbol())?.status==='Connected'||liveRef.current.practiceProviderMode&&liveRef.current.providerOverlays?.[widget.getSymbol()]?.practiceEditable&&practiceMarketReadiness(liveRef.current.providerOverlays?.[widget.getSymbol()]?.fresh,seriesFor(widget.getSymbol()),marketFor(widget.getSymbol())?.instrument,marketFor(widget.getSymbol())?.key).ready)&&!liveRef.current.providerOverlays[widget.getSymbol()].positions.some(p=>p.pausedReason)&&gridRef.current?.getWidgets().includes(widget)&&!widgetStateRef.current.get(widget)?.loading))&&historyStatus(widget)==='ready';
  const traceWidget=(widget,event,details={})=>{
    const trace=interactionRef.current.actionTrace;if(!trace)return;
    try{
      if(widget&&!traceWidgetIds.current.has(widget))traceWidgetIds.current.set(widget,++nextTraceWidgetId.current);
      trace.record(event,{chartId:widget?traceWidgetIds.current.get(widget):null,
        chartIndex:widget?(gridRef.current?.getWidgets().indexOf(widget)??-1):null,
        activeIndex:activeChartRef.current,symbol:widget?.getSymbol(),marketKey:widget?marketFor(widget.getSymbol())?.key:undefined,
        timeframe:widget?.getTimeframe(),clock:liveRef.current.replayTime,...details});
    }catch{}
  };
  const interactionFacts=widget=>{try{return {allowed:canInteract(widget),execution:isExecution(widget),history:historyStatus(widget),loading:!!widgetStateRef.current.get(widget)?.loading,restoring:restoringViewsRef.current,native:nativeChartFacts(widget.getChart())};}catch{return {unavailable:true};}};
  const routeChartIntent=(widget,name,event)=>{
    const allowed=canInteract(widget),payload=event.payload,key=marketFor(widget.getSymbol())?.key;
    if(interactionRef.current.actionTrace)traceWidget(widget,'chart.'+name,{...interactionFacts(widget),payload:chartPayloadFacts(payload)});
    if(allowed)interactionRef.current['on'+name[0].toUpperCase()+name.slice(1)]?.(payload,key);
  };
  const reportHistoryError=error=>{if(mountedRef.current){traceWidget(null,'chart.historyError',{error:briefError(error)});setContextError(error.message||'Unable to load chart history.');}};
  // Capture real pointer gestures before TradeCanvas can consume them. Only
  // endpoints/cancellation, not high-frequency hover or pointer-move events.
  // A gesture with no corresponding emitted intent is useful evidence too.
  useEffect(()=>{
    if(!actionTrace||!hostRef.current)return;
    const host=hostRef.current,gestures=new Map();
    const identify=target=>{
      const cell=target?.closest?.('.tcw-grid-cell');
      const index=cell?Array.from(host.querySelectorAll('.tcw-grid-cell')).indexOf(cell):-1;
      return {widget:index>=0?gridRef.current?.getWidgets()[index]:null,element:cell||host};
    };
    const point=(e,element)=>{
      const rect=element.getBoundingClientRect();
      return {x:Math.round(e.clientX-rect.left),y:Math.round(e.clientY-rect.top),width:Math.round(rect.width),height:Math.round(rect.height)};
    };
    const targetFacts=target=>({tag:target?.tagName?.toLowerCase(),part:target?.closest?.('[data-tcw-part]')?.getAttribute('data-tcw-part')?.slice(0,100),role:target?.closest?.('[data-role]')?.getAttribute('data-role')?.slice(0,80)});
    const start=e=>{
      try{
        const {widget,element}=identify(e.target);
        const info={widget,element,at:performance.now(),start:point(e,element),button:e.button};
        if(gestures.size>=16)gestures.clear();
        gestures.set(e.pointerId,info);
        traceWidget(widget,'pointer.down',{pointerId:e.pointerId,pointerType:e.pointerType,button:e.button,...info.start,...targetFacts(e.target),...(widget?interactionFacts(widget):{})});
      }catch{}
    };
    const end=e=>{
      const info=gestures.get(e.pointerId);if(!info)return;
      gestures.delete(e.pointerId);
      try{
        const p=point(e,info.element);
        traceWidget(info.widget,e.type==='pointercancel'?'pointer.cancel':'pointer.up',{pointerId:e.pointerId,button:info.button,...p,dx:p.x-info.start.x,dy:p.y-info.start.y,durationMs:Math.round(performance.now()-info.at),...(info.widget?interactionFacts(info.widget):{})});
      }catch{}
    };
    const context=e=>{try{const {widget,element}=identify(e.target);traceWidget(widget,'pointer.contextMenu',{...point(e,element),...targetFacts(e.target)});}catch{}};
    const blur=()=>{if(gestures.size){traceWidget(null,'pointer.windowBlur',{activeGestures:gestures.size});gestures.clear();}};
    let lastWheel=-Infinity;
    const wheel=e=>{try{const now=performance.now();if(now-lastWheel<200)return;lastWheel=now;const {widget,element}=identify(e.target);traceWidget(widget,'pointer.wheel',{...point(e,element),deltaX:Math.round(e.deltaX),deltaY:Math.round(e.deltaY),deltaMode:e.deltaMode});}catch{}};
    host.addEventListener('pointerdown',start,true);
    host.addEventListener('contextmenu',context,true);
    host.addEventListener('wheel',wheel,{capture:true,passive:true});
    document.addEventListener('pointerup',end,true);document.addEventListener('pointercancel',end,true);window.addEventListener('blur',blur);
    return()=>{host.removeEventListener('pointerdown',start,true);host.removeEventListener('contextmenu',context,true);host.removeEventListener('wheel',wheel,true);document.removeEventListener('pointerup',end,true);document.removeEventListener('pointercancel',end,true);window.removeEventListener('blur',blur);gestures.clear();};
  },[actionTrace]);
  const syncShared=(jumped=false)=>{
    const grid=gridRef.current,live=liveRef.current,history=historyRef.current;
    if(!grid||!history||!live.pagedMode||!live.replayTime||restoringViewsRef.current)return Promise.resolve();
    const activeSymbols=new Set(grid.getWidgets().map(widget=>widget.getSymbol()));
    for(const [symbol,series] of cacheRef.current)if(!activeSymbols.has(symbol)&&series.loader&&series.sourceMode==='paged-v1')series.loader.clearCache?.();
    const views=grid.getWidgets().flatMap(widget=>{
      if(widgetStateRef.current.get(widget)?.loading)return [];
      const source=chartHistorySource(seriesFor(widget.getSymbol()));
      if(!source)return [];
      widgetStateRef.current.set(widget,{...(widgetStateRef.current.get(widget)||{}),symbol:widget.getSymbol(),loading:false});
      return [{chart:widget.getChart(),source,timeframe:widget.getTimeframe(),zone:widget.getChart().getExchangeTimeZone()||null}];
    });
    const timing=perf.begin();if(timing)perf.count('chartViews',views.length);
    try{const work=history.sync(views,live.replayTime*1000,jumped);
      if(!timing)return work;
      return Promise.resolve(work).finally(()=>perf.end(timing,'chartHistorySync'));
    }catch(error){perf.end(timing,'chartHistorySync');return Promise.reject(error);}
  };
  const applyPendingLiveView=widget=>{
    const cell=pendingLiveViewsRef.current.get(widget);
    if(!cell)return;
    if(widget.getSymbol()!==cell.symbol||widget.getTimeframe()!==cell.timeframe){pendingLiveViewsRef.current.delete(widget);return;}
    const view=resolveLiveView(widget.getChart(),cell);
    if(view){pendingLiveViewsRef.current.delete(widget);widget.getChart().restoreHostReplayView(view);}
  };
  const syncData=(widget,force=false,jumped=false)=>{
    const symbol=widget.getSymbol(),series=seriesFor(symbol);
    if(!series?.baseTimeframe)return;
    if(liveRef.current.pagedMode)return syncShared(jumped);
    const state=widgetStateRef.current.get(widget)||{};
    if(liveMode){
      const tf=widget.getTimeframe(),history=nativeHistoryEnabled?historyFor(tf):null,native=history?.compose(symbol,tf,series.candles,series)??null;
      const next=native??series.candles,base=native?tf:series.baseTimeframe;
      if(native&&restoredRef.current)nativePage(widget);
      if(!force&&state.candles===next&&state.symbol===symbol&&state.base===base&&state.history===history)return;
      const previous=state.candles||[];
      const sameSeries=state.symbol===symbol&&state.base===base&&state.history===history;
      const update=liveChartUpdate(previous,next,sameSeries,force);
      if(update.kind==='tail'){
        // appendDataBar also REPLACES the last bar at the same timestamp
        // and resamples its forming higher-timeframe candle in the widget.
        for(const bar of toChartBars(next,update.start,next.length))widget.appendDataBar(bar);
      }else{
        const preserve=previous.length>0&&state.symbol===symbol;
        // A timeframe brings its own view and price scale (setRememberTimeframeViews);
        // only another source for the same timeframe keeps the price range and follows the latest bar here.
        const sameTimeframe=state.timeframe===tf;
        replaceLiveChartSeries(widget.getChart(),()=>loadReplayData(widget,toChartBars(next,0,next.length),base,preserve),preserve&&sameTimeframe,(state.base!==base||state.history!==history)&&sameTimeframe);
      }
      widgetStateRef.current.set(widget,{...state,symbol,candles:next,base,history,timeframe:tf,count:next.length});
      applyPendingLiveView(widget);return;
    }
    const count=revealedCount(series.candles,series.baseTimeframe,liveRef.current.replayTime);
    // Paged replay appends immutable candle objects to the existing prefix.
    const samePrefix=state.candles===series.candles||(state.candles?.length>0&&state.candles.length<=series.candles.length&&state.candles[0]===series.candles[0]&&state.candles[state.candles.length-1]===series.candles[state.candles.length-1]);
    const same=samePrefix&&state.symbol===symbol&&state.base===series.baseTimeframe;
    const previous=same?state.count||0:0;
    if(force||jumped||!same||count<previous||(!previous&&count>0)){
      loadReplayData(widget,toChartBars(series.candles,0,count),series.baseTimeframe,same&&!force&&previous>0);
      if(jumped&&count)widget.getChart().scrollToEnd();
    }else if(count>previous){
      toChartBars(series.candles,previous,count).forEach(bar=>widget.appendDataBar(bar));
    }
    widgetStateRef.current.set(widget,{...state,symbol,candles:series.candles,base:series.baseTimeframe,count});
  };
  const loadMarket=async symbol=>{
    const supplied=liveRef.current.marketSeries?.[symbol];
    if(liveMode){if(supplied?.market&&Array.isArray(supplied.candles))return supplied;if(interactionRef.current.loadLiveSeries){const loaded=await interactionRef.current.loadLiveSeries(symbol);if(loaded?.market&&Array.isArray(loaded.candles)){cacheRef.current.set(symbol,loaded);return loaded;}}throw Error('Live chart market is unavailable: '+symbol);}
    if(supplied?.market&&supplied.loader)return supplied;
    const cached=cacheRef.current.get(symbol);if(cached)return cached;
    if(requestsRef.current.has(symbol))return requestsRef.current.get(symbol);
    const market=marketFor(symbol);
    if(!market)throw Error('Historical chart market is unavailable: '+symbol);
    const live=liveRef.current;
    const savedSource=restoreLayout?.rrContextSources?.[symbol];
    const work=(savedSource&&savedSource.sourceMode!=='paged-v1'
      ? loadContextSeries(market,live.historicalStart,live.historicalEnd,authFetch,practiceBarTransform(practiceSession,market.instrument))
      : live.pagedMode
        ? createReplayPageLoader(market,live.historicalStart,live.historicalEnd,authFetch,contextAbortRef.current?.signal,savedMemoryRef.current.rawPages,practiceBarTransform(practiceSession,market.instrument)).then(loader=>{loader.resizeCache(savedMemoryRef.current.rawPages);return {market,loader,baseTimeframe:market.baseTimeframe,fingerprint:loader.fingerprint,sourceMode:'paged-v1'};})
        : loadPagedContextSeries(market,live.historicalStart,live.historicalEnd,live.replayTime,authFetch,practiceBarTransform(practiceSession,market.instrument))).then(series=>{
      cacheRef.current.set(symbol,series);return series;
    }).finally(()=>requestsRef.current.delete(symbol));
    requestsRef.current.set(symbol,work);return work;
  };
  const rememberDrawings=(widget,symbol)=>{
    if(symbol)drawingBankRef.current[symbol]=JSON.parse(JSON.stringify(widget.getChart().getDrawings()));
  };
  const applySymbol=(widget,symbol)=>{
    const chart=widget.getChart(),market=marketFor(symbol),old=widgetStateRef.current.get(widget)||{};
    if(old.symbol===symbol&&!old.loading)return;
    if(old.symbol&&old.symbol!==symbol&&restoredRef.current&&!old.loading)rememberDrawings(widget,old.symbol);
    const other=gridRef.current?.getWidgets().find(w=>w!==widget&&w.getSymbol()===symbol&&!widgetStateRef.current.get(w)?.loading);
    chart.setDrawings(JSON.parse(JSON.stringify(other?other.getChart().getDrawings():drawingBankRef.current[symbol]||[])));
    chart.setOrders([]);chart.setPositions([]);chart.setExecutionHistory([]);appliedExecutionsRef.current.delete(chart);
    chart.setFeatures({trading:liveMode|| (liveRef.current.marketBooks?!!liveRef.current.marketBooks[symbol]:symbol===liveRef.current.executionSymbol)});
    const source=seriesFor(symbol);
    // Clear the outgoing data before updating the allowed timeframe menu.
    // No chart may show another instrument's price under its new symbol.
    if(liveRef.current.pagedMode){chart.setData([]);}
    else loadReplayData(widget,[],market?.baseTimeframe||liveRef.current.baseTimeframe||timeframe,false);
    const intervals=intervalOptions(market);
    void widget.setHostTimeframes(intervals.menu,intervals.initial);
    const token={symbol,loading:!source,previous:old.loading?old.previous:old.symbol};
    widgetStateRef.current.set(widget,token);
    if(source){
      Promise.resolve(syncData(widget,true)).catch(reportHistoryError);setGridRevision(v=>v+1);
      return;
    }
    setContextError('');setGridRevision(v=>v+1);
    if(liveRef.current.pagedMode)void syncShared().catch(reportHistoryError);
    const work=loadMarket(symbol).then(()=>{
      if(!gridRef.current?.getWidgets().includes(widget)||widgetStateRef.current.get(widget)!==token)return;
      widgetStateRef.current.set(widget,{...token,loading:false});
      return Promise.resolve(syncData(widget,true)).then(()=>setGridRevision(v=>v+1));
    }).catch(async error=>{
      if(!gridRef.current?.getWidgets().includes(widget)||widgetStateRef.current.get(widget)!==token)return;
      setContextError(error.message||'Could not load historical chart data.');
      const fallback=token.previous&&seriesFor(token.previous)?token.previous:liveRef.current.executionSymbol;
      if(fallback!==symbol)await widget.setSymbol(fallback);
      else widgetStateRef.current.set(widget,{...token,loading:false});
    }).finally(()=>{
      if(contextWorkRef.current.get(widget)===work)contextWorkRef.current.delete(widget);
      if(gridRef.current)setGridRevision(v=>v+1);
    });
    contextWorkRef.current.set(widget,work);
    void work.catch(error=>{if(gridRef.current?.getWidgets().includes(widget)&&widgetStateRef.current.get(widget)===token){widgetStateRef.current.set(widget,{...token,loading:false});setGridRevision(v=>v+1);setContextError(error.message||'Could not restore previous chart.');}});
  };
  const captureLayout=grid=>{
    if(!restoredRef.current)return null;
    if(grid.getWidgets().some(widget=>widgetStateRef.current.get(widget)?.loading||historyStatus(widget)==='loading'))throw Error('Historical chart is still loading. Retry after loading finishes.');
    if(grid.getWidgets().some(widget=>historyStatus(widget)==='error'))throw Error('Historical chart data is unavailable. Retry before saving the layout.');
    const captured=markManagedVolumeLayout({...grid.captureLayout(),rrMultiSymbol:true});
    const withViews=liveMode?captureLiveGridViews(captured,grid.getWidgets(),pendingLiveViewsRef.current):captured;
    const raw=sharedIndicatorsRef.current?.rewrite(withViews)??withViews;
    const sources={};
    for(const symbol of liveMode?[]:layoutSymbols(raw,liveRef.current.executionSymbol)){
      const supplied=liveRef.current.marketSeries?.[symbol];
      if(symbol===liveRef.current.executionSymbol&&!supplied?.loader)continue;
      const series=supplied?.loader?supplied:cacheRef.current.get(symbol);
      if(!series)throw Error('Missing historical context source: '+symbol);
      sources[symbol]={marketKey:series.market.key,baseTimeframe:series.baseTimeframe,fingerprint:series.fingerprint,...(series.sourceMode?{sourceMode:series.sourceMode}:{})};
    }
    const layout=cleanReplayLayout(raw,liveRef.current.executionSymbol,liveRef.current.markets,drawingBankRef.current,grid.getWidgets().length,sources);
    drawingBankRef.current=Object.assign(Object.create(null),layout.rrDrawings);
    return layout;
  };
  const layoutChoices = mobile?['1x1']:[
    '1x1',
    '1x2', '2x1',
    '1x3', '3x1', '1+2', '2+1', '1/2', '2/1',
    '2x2',
    '1x4', '4x1', '1+3', '1/3',
  ];

  useEffect(() => {
    if (!hostRef.current) return undefined;
    contextAbortRef.current=new AbortController();
    const sharedIndicators=createSharedIndicatorPreferences({request:authFetch,getCharts:()=>gridRef.current?.getWidgets().map(w=>w.getChart())??[],onError:setSharedIndicatorError});
    sharedIndicatorsRef.current=sharedIndicators;
    const newsHost=liveMode?createEconomicNewsHost({request:authFetch,getWidgets:()=>gridRef.current?.getWidgets()??[],onNotice:setEconomicNewsNotice,onOpen:setEconomicNewsDetails}):null;
    const newsTick=newsHost?setInterval(()=>{if(document.visibilityState==='visible'&&hostRef.current?.getClientRects().length)newsHost.schedule();},1000):null;
    const resumeNews=()=>{if(document.visibilityState==='visible')newsHost?.invalidate();};
    if(newsHost)document.addEventListener('visibilitychange',resumeNews);
    const marketFavorites=createMarketFavoriteHost({request:authFetch,getMarkets:()=>liveRef.current.markets,onError:()=>{if(mountedRef.current)setMarketFavoriteError('Could not synchronize market favourites. Reopen the selector to retry.');}});
    const history=new SharedChartHistory(()=>{
      if(!mountedRef.current||historyRef.current!==history)return;
      const error=gridRef.current?.getWidgets().map(w=>history.error(w.getChart())).find(Boolean);
      if(error)setContextError(error.message||'Unable to load chart history.');
      setGridRevision(v=>v+1);
    });
    history.configure(savedMemoryRef.current.retainedResolution);historyRef.current=history;
    // The widget's native ticket/account are disabled. Only its chart-level trading visuals emit intents to RR Metrics.
    const savedIntervals=restoreLayout?.cells?.map(cell=>cell.timeframe)||[];
    const intervals=replayChartIntervals(baseTimeframe||timeframe,availableTimeframes,readIntervals('tcw:tf-favorites'),[...readIntervals('tcw:tf-custom'),...savedIntervals]);
    // TradingManager and pointer handlers must be enabled at construction,
    // even if Live is initially read-only. Only RR's active session may
    // populate overlays or handle intents; the native widget broker is off.
    const tradingOptions = hostTradingOptions(hostRef.current.closest('[data-replay-workspace], [data-live-workspace]') || undefined,replayChartTimeFormatter(practiceSession),intervals,mobile);
    const intervalOptions={timeframes:intervals.menu, timeframe:intervals.initial};
    // Replay owns the clock and navigation. Native range shortcuts can also
    // change chart intervals, and the live-feed indicators use wall time.
    // Keep the useful price scale switches and chart settings (time zone).
    const hostNotifications=liveMode&&!!chartAlertSourceId&&(!mobile||!!chartOptions);
    const replayWidgetFeatures={...workspaceChartFeatures(liveMode,hideDates,hostStatus),...(hostNotifications?{alerts:false}:{})};
    const cells = [{
      symbol: executionSymbol, symbols: catalogueSymbols(markets),
      ...intervalOptions,
      theme: desiredChartTheme(),
      ui: 'modern',
      ...tradingOptions,
      // RR Metrics owns replay. Do not expose TradeCanvas's native replay
      // transport; retain the shared grid picker in the chart toolbar.
      features: replayWidgetFeatures,
      resampleTimeframes: !liveRef.current.pagedMode&&!nativeHistoryEnabled,
    }];
    const grid = new ChartWidgetGrid(hostRef.current, {
      layout: '1x1',
      layoutChoices,
      cells,
      // Apply replay restrictions to every future chart, not just cells[0].
      widget: {
        plugins:liveMode?[...customChartPlugins,{kind:'indicator',plugin:economicNewsIndicator}]:customChartPlugins,
        ...(hostNotifications?{onAlertsToolbarClick:widget=>drawingAlertsRef.current.openNotifications(widget,mobile)}:{}),
        symbol: executionSymbol, symbols: catalogueSymbols(markets), ...intervalOptions, theme: desiredChartTheme(), ui: 'modern', ...tradingOptions, resampleTimeframes: !liveRef.current.pagedMode&&!nativeHistoryEnabled,
        features: replayWidgetFeatures,
      },
      // Replace the native Replay button with the layout picker in the active
      // chart toolbar. TradeCanvas moves it with the active chart; no extra bar.
      bar: false,
      layouts: false,
      sharedToolbar: true,
      layoutPickerInToolbar: !mobile,
      symbolSyncInToolbar: true,
      sharedDrawingTools: true,
      sharedDrawingToolsStorageKey: 'rr:shared-drawing-controls:v1',
      sharedSettingsStorageKey: 'rr:shared-chart-settings:v1',
      sync: { symbol: false, interval: false, crosshair: true, time: false, drawings: true, replay: false },
      onChartSymbolChange: (widget,symbol)=>{
        traceWidget(widget,'chart.symbolChange',{symbol});
        applySymbol(widget,symbol);notifyLayoutPreference();
        if(gridRef.current?.getWidgets()[activeChartRef.current]===widget)interactionRef.current.onMarketFocus?.(marketFor(symbol)?.key);
      },
      onChartUnpark: widget=>{
        widget.setTheme(desiredChartTheme());
        sharedIndicators.apply(widget.getChart());
        const symbol=widget.getSymbol();
        const peers=gridRef.current?.getWidgets().filter(w=>w!==widget&&w.getSymbol()===symbol)||[];
        if(!peers.length&&Object.hasOwn(drawingBankRef.current,symbol))widget.getChart().setDrawings(JSON.parse(JSON.stringify(drawingBankRef.current[symbol])));
        setGridRevision(v=>v+1);
      },
      onChartMenuItems: (widget,context)=>{
        const allowed=canInteract(widget),symbol=widget.getSymbol(),key=marketFor(symbol)?.key;
        if(!allowed){
          if(interactionRef.current.actionTrace)traceWidget(widget,'chart.menuBlocked',{...interactionFacts(widget),price:context.price});
          return [];
        }
        const items=interactionRef.current.chartMenuItems?.(context,key)??[];
        if(interactionRef.current.actionTrace)traceWidget(widget,'chart.menuOpened',{...interactionFacts(widget),price:context.price,items:items.map(item=>({label:item.label,submenu:item.submenu?.map(child=>child.label)}))});
        return guardMenuItems(items,()=>canInteract(widget)&&widget.getSymbol()===symbol,(item,accepted)=>{
          if(interactionRef.current.actionTrace)traceWidget(widget,'chart.menuSelected',{...interactionFacts(widget),accepted,label:item.label,openedSymbol:symbol,price:context.price});
        });
      },
      onActiveChange: index => {
        activeChartRef.current=index;setActiveChart(index);
        const widget=gridRef.current?.getWidgets()[index];if(widget){traceWidget(widget,'chart.focus');interactionRef.current.onMarketFocus?.(marketFor(widget.getSymbol())?.key);}
        if (onActiveChartChange) onActiveChartChange(index);
      },
      onChartAdd: widget => {
        widget.setSymbolFavoriteHost(marketFavorites);
        widget.setWallTimeInputPreferences(()=>({dateFormat:getDateFormat(),timeFormat:getTimeFormat()}));
        widget.setTheme(desiredChartTheme());
        const chart = widget.getChart();
        chart.setHostReplayViewport(true);
        // Each timeframe keeps its zoom and opens at the moment the last one showed.
        chart.setRememberTimeframeViews(true);
        chart.setTimeFormatter(replayChartTimeFormatter(practiceSession,()=>widget.getTimeframe()));
        chart.setLegend(legendRef.current);
        if(newsHost){
          for(const event of ['indicatorAdd','indicatorRemove','indicatorChange','visibleRangeChange','timeframeChange','historyChange'])chart.on(event,()=>newsHost.schedule());
          chart.on('markClick',event=>newsHost.click(event.payload.marks??[]));
          newsHost.schedule();
        }
        chart.on('indicatorAdd',()=>{sharedIndicators.schedule(chart);notifyLayoutPreference();});
        chart.on('indicatorRemove',notifyLayoutPreference);
        widget.onIndicatorLegendCollapseChange?.(notifyLayoutPreference);
        widget.onSettingsChange?.(notifyLayoutPreference);
        chart.on('historyChange',()=>sharedIndicators.schedule(chart));
        chart.on('indicatorChange',event=>{
          const {instanceId,change}=event.payload;
          if(change==='settingsCommitted'){sharedIndicators.commit(chart,instanceId);notifyLayoutPreference();}
          else if(change==='settingsCancelled')sharedIndicators.schedule(chart);
        });
        chart.on('timeframeChange',()=>{notifyLayoutPreference();if(mobile)setGridRevision(v=>v+1);traceWidget(widget,'chart.timeframeChange');if(liveRef.current.pagedMode){void syncShared().catch(reportHistoryError);setGridRevision(v=>v+1);}else if(nativeHistoryEnabled){void syncData(widget,true);setGridRevision(v=>v+1);}});
        chart.on('visibleRangeChange',event=>{
          if(!nativeHistoryEnabled||!restoredRef.current||widgetStateRef.current.get(widget)?.loading)return;
          const {from,to}=event.payload;
          if(Number.isFinite(from)&&Number.isFinite(to)&&from<=Math.max(100,to-from))nativePage(widget,true);
        });
        // New charts start with RR's managed Volume indicator. Restoring a saved indicator
        // list replaces this default, including an intentional removal.
        chart.addIndicator(VOLUME_ID);
        addReplayTradingSettingsButton(widget, () => openSettingsRef.current());
        const goToButton=!liveMode&&(!marketSeries||onGoTo)&&widget.addToolbarButton({id:'rr-replay-go-to',label:'Go to',text:'Go to',side:'left',onClick:button=>{
          const anchor=button.getClientRects().length?button:button.closest('.tcw-toolbar')?.querySelector('.tcw-toolbar-more');
          goToRef.current?.(anchor||button);
        }});
        // The native host slots come after Indicators. Move only our button to
        // the interval/chart-type boundary; the shared toolbar carries it along.
        if(goToButton){
          const button=goToButton.element,toolbar=button.closest('.tcw-toolbar');
          const chartType=toolbar?.querySelector('[data-role="charttype"]')?.parentElement;
          if(chartType?.parentElement===toolbar){
            button.classList.remove('tcw-toolbar-overflow');button.removeAttribute('data-tcw-folded');
            toolbar.insertBefore(button,chartType);
          }
        }
        chart.setTradingConfig({ lineButtons: { reverse: false, trailStop: false, addStops: true, cancel: true, close: true, removeStops: true } });
        for(const name of ['orderModify','orderQuantityClick','orderQuantityDrag','orderStopAdd','orderCancel','positionModify','positionClose'])chart.on(name,event=>routeChartIntent(widget,name,event));
        // Observe native intents that the host deliberately does not execute.
        // This helps identify a gesture handled by a non-host trading tool.
        for(const name of ['orderPlace','bracketPlace','positionReverse'])chart.on(name,event=>{
          if(interactionRef.current.actionTrace)traceWidget(widget,'chart.unhandledIntent',{name,payload:chartPayloadFacts(event.payload),...interactionFacts(widget)});
        });
        if(Object.hasOwn(drawingBankRef.current,widget.getSymbol()))chart.setDrawings(JSON.parse(JSON.stringify(drawingBankRef.current[widget.getSymbol()])));
        chart.on('drawingSelect',()=>drawingAlertsRef.current.selection());
        for(const event of ['drawingCreate','drawingUpdate','drawingRemove'])chart.on(event,e=>{
          traceWidget(widget,'chart.'+event);
          if(restoredRef.current&&!widgetStateRef.current.get(widget)?.loading)rememberDrawings(widget,widget.getSymbol());
          drawingAlertsRef.current.event(widget,event,e.payload?.id);
          sharedDrawingsRef.current.event(widget,event,e.payload?.id);
        });
        if(!liveRef.current.pagedMode)syncData(widget,true);
        setGridRevision(value => value + 1);
      },
    });
    gridRef.current = grid;
    grid.setCrosshairSyncMode?.(savedCrosshairSync.current);
    expectedThemeRef.current=chartPaletteMode(desiredChartTheme());
    const themeObserver=new MutationObserver(()=>{
      if(!restoredRef.current)return;
      const actual=hostRef.current?.querySelector('.tcw-grid')?.dataset.tcwTheme;
      if((actual==='dark'||actual==='light')&&actual!==expectedThemeRef.current){
        themeRef.current=actual;setChartTheme(actual);saveChartTheme(actual);applyTheme();
      }
    });
    themeObserver.observe(hostRef.current,{attributes:true,subtree:true,attributeFilter:['data-tcw-theme']});
    const appObserver=new MutationObserver(()=>{if(restoredRef.current)applyTheme();});
    appObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','data-appearance-colors']});
    const cancelPendingView=event=>{
      // A deliberate pane interaction takes precedence over an old view
      // whose historical anchor is still waiting for data.
      const cell=event.target?.closest?.('.tcw-grid-cell');
      const index=cell?Array.from(hostRef.current?.querySelectorAll('.tcw-grid-cell')??[]).indexOf(cell):-1;
      if(index>=0)pendingLiveViewsRef.current.delete(grid.getWidgets()[index]);
    };
    const viewHost=hostRef.current;
    if(liveMode){viewHost.addEventListener('pointerdown',cancelPendingView,true);viewHost.addEventListener('wheel',cancelPendingView,{capture:true,passive:true});}
    if(captureRef)captureRef.current=()=>captureLayout(grid);
    if(drawingSnapshotRef)drawingSnapshotRef.current=key=>{
      if(!restoredRef.current||gridRef.current!==grid)return null;
      const visible=grid.getWidgets().filter(w=>marketFor(w.getSymbol())?.key===key&&!widgetStateRef.current.get(w)?.loading&&historyStatus(w)!=='loading'&&historyStatus(w)!=='error');
      const active=grid.getActiveWidget();
      const widget=visible.includes(active)?active:visible[0];
      return widget?captureReviewChartObservation(widget):null;
    };
    if(drawingDiagnosticsRef)drawingDiagnosticsRef.current=()=>captureDrawingDiagnostics(grid);
    if(dailyCandleDiagnosticsRef&&nativeHistoryEnabled)dailyCandleDiagnosticsRef.current=()=>{
      const history=historyFor('1d');
      const report=captureDailyCandleDiagnostics(grid,symbol=>({contractId:marketFor(symbol)?.key??null,
        bars:history.dailyNative(symbol),expectedBars:history.compose(symbol,'1d',seriesFor(symbol)?.candles,seriesFor(symbol)),status:history.status(symbol,'1d')}));
      if(history===nativeHistoryRef.current)return report;
      return {...report,source:'Representative daily display. Older archive rows may be adjusted. The native tail may include a forming candle.'};
    };
    if(holidayDiagnosticsRef&&nativeHistoryEnabled)holidayDiagnosticsRef.current=async()=>{
      const scenario=THANKSGIVING_2026;
      const widget=grid.getWidgets().find(w=>w.getTimeframe()==='1d'&&marketFor(w.getSymbol())?.key===scenario.contractId);
      if(!widget)throw Error('Open the MGCG27 daily chart first.');
      const symbol=widget.getSymbol();
      const exact=await interactionRef.current.loadLiveHistory(symbol,'1d',Math.max(scenario.nativeTime+86400,Math.ceil(scenario.before/86400)*86400),'older',{exact:true});
      const native=exact?.bars?.find(b=>b.time===scenario.nativeTime);
      if(!native)throw Error('Exact November 27 daily candle unavailable.');
      const result=await interactionRef.current.loadLiveHistory(symbol,'1h',scenario.before,undefined,{exact:true});
      return analyzeHolidaySessions(scenario,native,result?.bars,result?.receivedAt);
    };
    if(dailySessionDiagnosticsRef&&nativeHistoryEnabled)dailySessionDiagnosticsRef.current=async date=>{
      const window=dailySessionWindow(date);
      const widget=grid.getWidgets()[grid.getActiveIndex()];
      if(!widget||widget.getTimeframe()!=='1d')throw Error('Select a daily chart first.');
      const symbol=widget.getSymbol(),contractId=marketFor(symbol)?.key;
      if(!contractId)throw Error('Select a daily chart first.');
      const chart=widget.getChart(),shown=chart.getData();
      const native=await interactionRef.current.loadLiveHistory(symbol,'1d',window.before,'older',{exact:true});
      const result=await interactionRef.current.loadLiveHistory(symbol,'1h',window.before,undefined,{exact:true});
      const report=compareDailySessions({date,contractId,symbol,native:native?.bars??[],chart:shown,chartTimeZone:chart.getEffectiveTimeZone?.()??null,hourly:result?.bars,receivedAt:result?.receivedAt});
      return {...report,chartHistory:historyFor('1d').status(symbol,'1d').representativeStatus??'unconfirmed',note:report.note+' Displayed chart may include adjusted deliveries; the diagnostic requests exact native evidence.'};
    };
    if(activeViewRef)activeViewRef.current=()=>{
      const widgets=grid.getWidgets(),widget=widgets[Math.min(activeChartRef.current,widgets.length-1)];
      return widget?{key:marketFor(widget.getSymbol())?.key,timeframe:widget.getTimeframe(),zone:widget.getChart().getExchangeTimeZone()||null}:null;
    };
    if(pendingRef)pendingRef.current=(mode,through)=>{
      const pending=()=>grid.getWidgets().some(w=>widgetStateRef.current.get(w)?.loading||historyStatus(w,through)==='loading');
      if(mode==='clock')return liveRef.current.pagedMode&&grid.getWidgets().some(w=>widgetStateRef.current.get(w)?.loading||historyStatus(w,through)!=='ready');
      if(mode!=='wait')return pending();
      return (async()=>{
        if(!await sharedIndicators.flush())throw Error('Shared indicator settings could not be saved. Retry before leaving.');
        const work=grid.getWidgets().map(w=>contextWorkRef.current.get(w)).filter(Boolean);
        await Promise.allSettled(work);
        if(liveRef.current.pagedMode)await syncShared();
        if(pending()||grid.getWidgets().some(w=>historyStatus(w)==='error'))throw Error('Historical chart could not finish loading. Choose an available symbol and retry.');
      })();
    };
    return () => {
      themeObserver.disconnect();appObserver.disconnect();
      if(liveMode){viewHost.removeEventListener('pointerdown',cancelPendingView,true);viewHost.removeEventListener('wheel',cancelPendingView,true);pendingLiveViewsRef.current.clear();}
      sharedIndicators.dispose();sharedIndicatorsRef.current=null;
      if(newsHost){clearInterval(newsTick);document.removeEventListener('visibilitychange',resumeNews);newsHost.dispose();}
      if(captureRef)captureRef.current=null;
      if(drawingSnapshotRef)drawingSnapshotRef.current=null;
      if(drawingDiagnosticsRef)drawingDiagnosticsRef.current=null;
      if(dailyCandleDiagnosticsRef)dailyCandleDiagnosticsRef.current=null;
      if(holidayDiagnosticsRef)holidayDiagnosticsRef.current=null;
      if(dailySessionDiagnosticsRef)dailySessionDiagnosticsRef.current=null;
      if(activeViewRef)activeViewRef.current=null;
      if(pendingRef)pendingRef.current=null;
      history.dispose();historyRef.current=null;contextAbortRef.current?.abort();contextAbortRef.current=null;
      grid.destroy();
      gridRef.current = null;
    };
  }, []);

  // Initial history is demand-driven by displayed intervals, independently
  // of the scroll/zoom prefetch event or arrival of the next live tick.
  useEffect(()=>{
    if(!nativeHistoryEnabled||!restoredRef.current)return;
    const widgets=gridRef.current?.getWidgets()??[];
    for(const widget of [...widgets].sort((a,b)=>Number(b.getTimeframe()==='1d')-Number(a.getTimeframe()==='1d'))){
      const saved=pendingLiveViewsRef.current.get(widget),anchor=saved?.chart?.rrLiveViewAnchor,history=historyFor(widget.getTimeframe()).status(widget.getSymbol(),widget.getTimeframe());
      if(saved&&(saved.symbol!==widget.getSymbol()||saved.timeframe!==widget.getTimeframe()))pendingLiveViewsRef.current.delete(widget);
      const first=widget.getChart().getData()[0]?.time;
      const needsOlder=saved?.symbol===widget.getSymbol()&&saved?.timeframe===widget.getTimeframe()&&anchor?.mode==='time'&&Number.isFinite(first)&&anchor.time<first&&!history.initialPending;
      nativePage(widget,!!needsOlder);
    }
  },[nativeHistoryEnabled,gridRevision,marketSeries,hostStatusAt]);
  useEffect(()=>{if(liveMode&&gridRef.current)interactionRef.current.onLiveSymbols?.(gridRef.current.getWidgets().map(w=>w.getSymbol()));},[gridRevision,liveMode]);
  useEffect(()=>{if(liveMode&&loadLiveSeries)for(const symbol of cacheRef.current.keys())if(Object.hasOwn(marketSeries??{},symbol))cacheRef.current.delete(symbol);},[marketSeries,liveMode,loadLiveSeries]);
  useEffect(()=>{
    if(!liveMode||!hostStatus)return;
    for(const widget of gridRef.current?.getWidgets()??[]){const symbol=widget.getSymbol(),tf=widget.getTimeframe(),daily=tf==='1d'&&nativeHistoryEnabled?historyFor(tf).status(symbol,tf):null,series=daily?{status:daily.receivedAt?'Daily candles':'Connecting',receivedAt:daily.tailUnavailable?null:daily.receivedAt}:seriesFor(symbol),status=liveChartStatus(series,marketFor(symbol),hostStatusAt||Date.now());widget.setHostStatus(status);const health=liveHealth(healthRef.current.state.get(widget),{connection:status.connection,marketState:status.market?.state,trading:liveTrading},hostStatusAt||Date.now());healthRef.current.state.set(widget,health);applyHealthItem(widget,health,{mobile,store:healthRef.current.items});const pane=widgetStateRef.current.get(widget);widget.getChart().setHostBarCountdown(liveCountdownTimeframe(status,tf,{market:marketFor(symbol),daily,lastTime:pane?.symbol===symbol&&pane?.base===tf&&pane?.history===historyFor(tf)?pane?.candles?.at(-1)?.time:null,at:hostStatusAt||Date.now()}));}
  },[liveMode,hostStatus,hostStatusAt,marketSeries,gridRevision,liveTrading,mobile]);
  const appliedJumpRef=useRef(jumpRevision);
  useLayoutEffect(()=>{
    const grid=gridRef.current;if(!grid)return;
    const jumped=appliedJumpRef.current!==jumpRevision;appliedJumpRef.current=jumpRevision;
    if(liveRef.current.pagedMode){
      if(jumped&&liveRef.current.marketSeries){
        const clock=liveRef.current.replayTime,widgets=grid.getWidgets();
        void syncReplayJumpViews(widgets,()=>syncShared(false),
          ()=>gridRef.current===grid&&liveRef.current.replayTime===clock&&widgets.every((w,i)=>grid.getWidgets()[i]===w)&&grid.getWidgets().length===widgets.length,
          widget=>historyStatus(widget,clock)==='ready').catch(reportHistoryError);
      }else void syncShared(jumped).catch(reportHistoryError);
      return;
    }
    grid.getWidgets().forEach(widget=>{
      if(!widgetStateRef.current.get(widget)?.loading)void syncData(widget,false,jumped);
      const symbol=widget.getSymbol(),series=cacheRef.current.get(symbol);
      if(!series?.loader||series.failed||requestsRef.current.has(symbol)||series.loader.nextPageStart>replayTime+4*3600)return;
      // Context charts share the execution clock but cannot execute orders.
      // Prefetch near the next boundary; a lagging chart is visibly marked.
      const work=series.loader.readThroughTime(replayTime+4*3600).then(candles=>{
        series.candles=candles;
      }).catch(error=>{
        series.failed=true;if(gridRef.current===grid)setContextError(error.message||'Historical context page could not be loaded.');
      }).finally(()=>{
        requestsRef.current.delete(symbol);if(gridRef.current===grid)setGridRevision(v=>v+1);
      });
      requestsRef.current.set(symbol,work);
    });
  },[baseCandles,baseTimeframe,pagedSource,replayTime,jumpRevision,gridRevision,liveMode?marketSeries:null]);

  useEffect(()=>{
    const grid=gridRef.current;
    if(!grid||!executionMarket||(!baseCandles.length&&!pagedSource)||!baseTimeframe||!replayTime||restoreStartedRef.current)return;
    restoreStartedRef.current=true;
    const restore=async()=>{
      const finish=chartLoadDiagnostics?.start('grid restore',{saved:!!restoreLayout,cellCount:restoreLayout?.cells?.length??1});let outcome='cancelled';
      try{
        let restoredLayout=null;
        if(restoreLayout){
          const symbols=layoutSymbols(restoreLayout,executionSymbol);
          const preloaded=chartLoadDiagnostics?.start('saved symbol preload',{symbolCount:symbols.length});
          try{await Promise.all(symbols.filter(s=>s!==executionSymbol||liveRef.current.marketSeries?.[s]?.loader).map(async symbol=>{
            const series=await loadMarket(symbol);
            const savedSource=restoreLayout.rrContextSources?.[symbol];
            if(!liveMode&&!freshLayout){
              if(!savedSource)throw Error('Saved context source provenance is missing: '+symbol);
              verifyContextSource(series,savedSource);
            }
          }));}finally{preloaded?.();}
          if(gridRef.current!==grid)return;
          const layout=migrateVolumeLayout(cleanReplayLayout(restoreLayout,executionSymbol,markets,restoreLayout.rrDrawings||{},restoreLayout.cells.length,restoreLayout.rrContextSources||{}));
          drawingBankRef.current=Object.assign(Object.create(null),layout.rrDrawings);
          const restored=chartLoadDiagnostics?.start('TradeCanvas restore layout');
          try{await grid.restoreLayout(layout);grid.setCrosshairSyncMode?.(savedCrosshairSync.current);}finally{restored?.();}
          restoredLayout=layout;
        }
        if(gridRef.current!==grid)return;
        if(liveRef.current.pagedMode){
          restoringViewsRef.current=false;
          await syncShared();
          if(gridRef.current!==grid)return;
          if(grid.getWidgets().some(widget=>historyStatus(widget)!=='ready'))throw Error('Unable to load the saved chart history.');
        }
        const indicators=chartLoadDiagnostics?.start('shared indicators initialize');
        try{await sharedIndicatorsRef.current?.initialize(restoreLayout);}finally{indicators?.();}
        if(gridRef.current!==grid)return;
        applyTheme();
        if(restoredLayout){
          // Finish resizing and theming before exposing the restored workspace.
          // The first cell was created at full width and can be resized later
          // than the other cells. Restore the original independent views last.
          const viewport=chartLoadDiagnostics?.start('restore chart viewports');
          const applyView=liveMode?(widget,cell)=>{
            pendingLiveViewsRef.current.set(widget,cell);
            applyPendingLiveView(widget);
          }:undefined;
          const applied=await restoreReplayGridViews(grid,restoredLayout,()=>gridRef.current===grid,undefined,applyView).finally(()=>viewport?.());
          if(gridRef.current!==grid)return;
          if(!applied)throw Error('Chart arrangement changed while restoring the saved viewport.');
        }
        outcome='ok';restoredRef.current=true;setGridRevision(v=>v+1);onReady?.(true);
      }catch(e){outcome='failed';if(gridRef.current===grid)onRestoreError?.('Could not restore saved chart layout: '+e.message);}finally{finish?.({outcome});}
    };
    void restore();
  },[executionMarket,baseCandles,baseTimeframe,pagedSource,replayTime,restoreLayout]);
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const timing=perf.begin();
    grid.getWidgets().forEach(widget => {
      const chart = widget.getChart();
      const market=marketFor(widget.getSymbol()),series=seriesFor(widget.getSymbol());
      const chartPrecision=marketDecimals(market?.instrument??widget.getSymbol(),series?.contract??market?.contract??(widget.getSymbol()===executionSymbol?spec:null));
      applyChartMarketPrecision(chart,chartPrecision);
      chart.setCrosshairPriceStep(marketTick(market?.instrument??widget.getSymbol(),series?.contract??market?.contract??(widget.getSymbol()===executionSymbol?spec:null)));
      // Keep initialized chart trading handlers intact across Live/Paper
      // transitions. Clearing host state is independent of feature setup.
      if(liveMode&&!paperMode){
        const symbol=widget.getSymbol(),book=providerOverlays?.[symbol];
        applyReadOnlyAccountOverlay(chart,widgetStateRef.current.get(widget)?.loading?null:book,seriesFor(symbol),tagSide,labelUnits,formatTradingAmounts,getAppliedTheme().palettes[desiredTheme()]);
        return;
      }
      if(!isExecution(widget)){
        chart.setOrders([]);chart.setPositions([]);
        if(actionTrace&&traceOverlayRef.current.get(widget)?.enabled!==false){traceOverlayRef.current.set(widget,{enabled:false});traceWidget(widget,'chart.overlaysCleared',{...interactionFacts(widget)});}
        return;
      }
      const marketBook=bookFor(widget);
      const chartPosition=marketBook?marketBook.position:position;
      const chartOrders=marketBook?workingOrders(marketBook):pendingOrder?[pendingOrder]:[];
      const chartSpec=marketBook?marketBook.spec:spec;
      const chartPrice=marketBook?marketBook.currentPrice:currentPrice;
      // Only the persistent V3 Virtual host opts into synthetic bracket display.
      // Never project these as broker or Paper orders.
      const dynamicOrders=!liveMode&&onOrderQuantityDrag&&Array.isArray(marketBook?.pendingOrders)?chartBracketOrders(chartPosition,chartSpec):[];
      // The V3 Virtual host shows exactly what Live shows.
      const asLive=!liveMode&&virtualPresets&&Array.isArray(marketBook?.pendingOrders);
      if(asLive)applyReadOnlyAccountOverlay(chart,virtualBook(marketBook,chartSpec,{presets:virtualPresets}),{status:'Connected',price:chartPrice,contract:{id:marketBook.key,tickSize:chartSpec.tickSize,tickValue:chartSpec.tickSize*chartSpec.pointValue}},tagSide,labelUnits,formatTradingAmounts,getAppliedTheme().palettes[desiredTheme()]);
      else{
      const colors=replayPositionColors(chartPosition,chartPrice,chartSpec,getAppliedTheme().palettes[desiredTheme()]);
      if(liveMode){chart.setFeatures({trading:true});chart.setTradingLocked(false);}
      chart.setTradingConfig({ lineButtons:dynamicOrders.length?{...executionButtons,addStops:false,cancel:false,removeStops:false}:executionButtons,pricePrecision: chartSpec.decimals, tagSide,
        orderMergeTickSize:dynamicOrders.length?chartSpec.tickSize:undefined,
        orderMergeAllowed:dynamicOrders.length?((source,destination,quantity)=>source.meta?.rrDynamicBracket===true&&destination.meta?.rrDynamicBracket===true&&source.meta.kind===destination.meta.kind&&!moveBracketOrder(chartPosition,chartSpec,chartPrice,{orderId:source.id,quantity:source.quantity,previousPrice:source.price,newPrice:destination.price,moveQuantity:quantity}).error):undefined,
        orderColor:dynamicOrders.length?(order=>order.meta?.rrDynamicBracket?(order.label==='TP'?colors.profit:colors.loss):undefined):undefined,
        positionColors: colors,
        positionLabel: ctx => {
          const label = formatTradingAmounts({ ...ctx, currentPrice:chartPrice }, chartSpec, labelUnits);
          return (ctx.side === 'buy' ? 'Long' : 'Short') + (label ? ' ' + label : '');
        },
        protectiveAmountLabel: ctx => formatTradingAmounts({ ...ctx, currentPrice: snapReplayPrice(ctx.currentPrice, chartSpec) }, chartSpec, labelUnits),
        orderDetailLabel: (order, price) => order.meta?.rrDynamicBracket&&chartPosition?formatTradingAmounts({side:chartPosition.direction==='long'?'buy':'sell',entryPrice:chartPosition.entryPrice,currentPrice:snapReplayPrice(price,chartSpec),openQuantity:order.quantity},chartSpec,labelUnits):formatPendingDistance(order, snapReplayPrice(price, chartSpec), chartPrice, chartSpec, labelUnits),
      });
      chart.setOrders([...chartOrders.filter(order=>order.type!=='market').map(order=>({
        id: order.id, side: order.direction === 'long' ? 'buy' : 'sell',
        type: order.type === 'stop_market' ? 'stop' : 'limit', price: order.triggerPrice,
        quantity: order.quantity, draggable: true,
      })),...dynamicOrders]);
      const nativePosition=chartPosition?toReplayChartPosition(chartPosition,chartSpec):null;
      if(nativePosition&&dynamicOrders.length){delete nativePosition.stopLoss;delete nativePosition.takeProfit;}
      chart.setPositions(nativePosition?[nativePosition]:[]);
      }
      if(actionTrace){
        const previous=traceOverlayRef.current.get(widget),symbol=widget.getSymbol();
        if(!previous?.enabled||previous.symbol!==symbol||previous.position!==chartPosition||previous.orders!==chartOrders){
          const facts=bookFacts(marketBook??{position:chartPosition,pendingOrder,key:marketFor(symbol)?.key,instrument:executionMarket?.instrument,lastBar:{close:chartPrice}});
          const signature=JSON.stringify([symbol,facts?.position,facts?.orders,facts?.orderCount]);
          if(!previous?.enabled||previous.signature!==signature)traceWidget(widget,'chart.overlaysApplied',{book:facts,native:nativeChartFacts(chart)});
          traceOverlayRef.current.set(widget,{enabled:true,symbol,position:chartPosition,orders:chartOrders,signature});
        }
      }
    });
    perf.end(timing,'chartTradingOverlays');
  }, [position, pendingOrder, gridRevision, currentPrice, spec, labelUnits, tagSide, executionSymbol,paperMode,marketBooks,virtualPresets,providerOverlays,demoProviderMode,markets,liveMode?marketSeries:null]);
  // Reindex only when trade evidence, display settings or the chart identity changes.
  useEffect(()=>{
    const grid=gridRef.current;if(!grid)return;
    grid.getWidgets().forEach(widget=>{
      const chart=widget.getChart(),symbol=widget.getSymbol(),book=bookFor(widget),demoHistory=liveMode&&demoProviderMode?demoExecutionHistory?.[symbol]:null;
      // Execution markers are historical evidence, independent of the order
      // interaction gate. Provider charts remain locked for order actions.
      const trades=liveMode&&!paperMode&&!demoProviderMode?(widgetStateRef.current.get(widget)?.loading?null:providerChartExecutions[symbol]??null):demoHistory?replayExecutionHistory(demoHistory.trades,demoHistory.position,executionHistory):isExecution(widget)?(book?replayExecutionHistory(book.closedTrades,book.position,executionHistory):chartExecutions):null;
      const previous=appliedExecutionsRef.current.get(chart);
      if(previous?.trades===trades&&previous?.options===executionOptions)return;
      chart.setExecutionHistory(trades??[],executionOptions);
      appliedExecutionsRef.current.set(chart,{trades,options:executionOptions});
    });
  },[chartExecutions,executionOptions,executionSymbol,gridRevision,paperMode,marketBooks,executionHistory,demoProviderMode,demoExecutionHistory,providerChartExecutions,liveMode]);
  useEffect(()=>{
    if(!marketBooks&&!liveMode)return;
    const widgets=gridRef.current?.getWidgets()||[],widget=widgets[Math.min(activeChartRef.current,widgets.length-1)];
    if(widget)interactionRef.current.onMarketFocus?.(marketFor(widget.getSymbol())?.key);
  },[gridRevision,activeChart]);
  const marketWidgets=gridRef.current?.getWidgets()??[];
  const marketStripSlot=hostRef.current?.closest('[data-replay-workspace], [data-live-workspace]')?.querySelector('[data-rr-market-strip-slot]');
  const marketDailyInputs=[...new Set(marketWidgets.map(w=>w.getSymbol()))].map(symbol=>({
    symbol,index:marketWidgets.findIndex(w=>w.getSymbol()===symbol),market:marketFor(symbol),series:seriesFor(symbol),active:marketWidgets[activeChart]?.getSymbol()===symbol
  }));
  const masked=!!practiceSession?.mask?.shiftPrices;
  const pagedDaily=useReplayMarketDailyChanges(marketDailyInputs,replayTime,!liveMode,masked);
  const liveDailyDisplayRef=useRef(new Map());
  const marketDailyRows=marketDailyInputs.map(({symbol,index,market,series,active})=>{
    const nowMs=liveMode?Date.now():replayTime*1000;
    const at=liveMode?Math.floor(nowMs/1000):replayTime;
    let change=!liveMode&&series?.loader?.readBarAtOrBefore
      ?pagedDaily.get(symbol)??null
      :marketDailyChange({market,series,live:liveMode,at,nowMs});
    if(liveMode){const key=JSON.stringify([chartAlertSourceId,market?.key,symbol]),result=stableLiveDailyDisplay(liveDailyDisplayRef.current.get(key),{market,series,change,at,nowMs});if(result.record)liveDailyDisplayRef.current.set(key,result.record);else liveDailyDisplayRef.current.delete(key);change=result.change;}
    return {symbol,index,change:!liveMode&&masked&&change?{...change,source:'Prior regular session close · shifted practice prices'}:change,active};
  });
  if(liveDailyDisplayRef.current.size>32){const keys=new Set(marketDailyInputs.map(({market,symbol})=>JSON.stringify([chartAlertSourceId,market?.key,symbol])));for(const key of liveDailyDisplayRef.current.keys())if(!keys.has(key))liveDailyDisplayRef.current.delete(key);}
  const historyWidgets=liveMode&&hostStatus?marketWidgets:[];
  const historySummary=liveHistoryWarnings(historyWidgets.map((widget,index)=>{
    const symbol=widget.getSymbol(),timeframe=widget.getTimeframe();
    return {index,symbol,timeframe,loading:widgetStateRef.current.get(widget)?.loading,history:nativeHistoryEnabled&&supportsLiveHistory(timeframe)?historyFor(timeframe).status(symbol,timeframe):null,candleNotice:timeframe==='1d'?null:liveCandleNotice(seriesFor(symbol)?.status)};
  }));
  const statusWidget=historyWidgets[Math.min(activeChart,historyWidgets.length-1)];
  const historySlot=(statusWidget??(liveMode?null:marketWidgets[Math.min(activeChart,marketWidgets.length-1)]))?.getSlot('statusBar.right');
  // Outermost left of the shared status bar; empty in the phone layout.
  const infoSlot=statusInfo?(marketWidgets[Math.min(activeChart,marketWidgets.length-1)]?.getSlot('statusBar.left')??null):null;
  // Virtual shows the session of its replay clock in the same place.
  const activeWidget=marketWidgets[Math.min(activeChart,marketWidgets.length-1)],sessionWidget=liveMode?statusWidget:providerTradingHours?activeWidget:null;
  const sessionRows=sessionWidget?liveSessionIndicators(marketFor(sessionWidget.getSymbol()),liveMode?hostStatusAt||Date.now():replayTime*1000,providerTradingHours):[];
  const historyDetails=historySummary.issues.map(p=>'Chart '+p.pane+' · '+p.symbol+' '+p.timeframe+': '+p.details.join('; ')).join('\n');
  const mobileWidget=mobile?marketWidgets[Math.min(activeChart,marketWidgets.length-1)]:null;
  const mobileIntervals=mobileWidget?.getChart().getFeatures().timeframes||[];
  const openMobileMarket=()=>{
    const trigger=hostRef.current?.querySelector('.tcw-grid-active-toolbar button[data-role="symbol"]');
    if(!mobileWidget||!trigger||trigger.disabled||!mobileWidget.isFeatureOn('symbolSearch'))return false;
    trigger.click();return true;
  };
  // Everything here goes through the same controls as the desktop toolbar, so
  // the choice is saved and undone the same way.
  const nativeToolbar=selector=>hostRef.current?.querySelector('.tcw-grid-active-toolbar '+selector);
  // The order label preview needs a price; Live's markets carry none of their own.
  const previewWidget=gridRef.current?.getWidgets()[activeChart],previewPrice=previewWidget?.getChart().getData().at(-1)?.close;
  const previewSpec=Number.isFinite(spec?.basePrice)?spec:{...spec,basePrice:previewPrice};
  // TradeCanvas's own settings, for the chart in use, with a way back here.
  const openMoreSettings=()=>{
    setSettingsOpen(false);
    previewWidget?.openSettings({live:true,onBack:()=>openSettingsRef.current()});
  };
  const chartMenu=optionsOpen&&mobileWidget?(()=>{
    const chart=mobileWidget.getChart(),undo=chart.getUndoRedoState(),again=()=>refreshOptions(v=>v+1);
    // Each chart keeps its closed type menu in the workspace's overlay layer.
    const typeMenus=[...document.querySelectorAll('.tcw-dropdown')].filter(menu=>menu.querySelector('[data-ct]')),typeMenu=typeMenus[Math.min(activeChart,typeMenus.length-1)];
    const chartTypes=()=>[...(typeMenu?.querySelectorAll('[data-ct]')??[])].map(item=>({value:item.dataset.ct,label:item.textContent.trim(),icon:item.querySelector('svg')?.outerHTML??'',active:item.dataset.ct===chart.getChartType(),choose:()=>item.click()}));
    return {chartTypes,chartType:()=>chartTypes().find(t=>t.active)??null,
      canUndo:undo.canUndo,canRedo:undo.canRedo,undo:()=>{nativeToolbar('[data-role="undo"]')?.click();again();},redo:()=>{nativeToolbar('[data-role="redo"]')?.click();again();},
      theme:chartTheme,chooseTheme,
      openNativeSettings:()=>{if(!mobileWidget.isFeatureOn('settings'))return false;mobileWidget.openSettings({live:true,onBack:reopenOptions});return true;},
      settings:{status:settingsStatus,error:settingsError,retry:refreshSettings,
        keepValid:keepValidCount,
        units:labelUnits,setUnits:setLabelUnits,tagSide,setTagSide,spec:previewSpec,executionHistory,setExecutionHistory,candleChange:phoneCandleChange,setCandleChange:setPhoneCandleChange,
        confirmations:onPracticeConfirmations?practiceConfirmations:null,setConfirmations:setPracticeConfirmations,
        followStatistics:liveMode&&!paperMode&&!demoProviderMode&&providerExecutionScope!==null}};
  })():null;
  const openMobileIndicators=()=>{
    const trigger=hostRef.current?.querySelector('.tcw-grid-active-toolbar button[data-role="indicators"]');
    if(!mobileWidget||!trigger||trigger.disabled||!mobileWidget.isFeatureOn('toolbar.indicators'))return false;
    trigger.click();return true;
  };
  return (
    <>
      {/* Shared toolbar/status bar leave the widget's feature-scoped root. Keep replay-only visibility rules on the workspace. */}
      <style>{`
        /* RR's Settings button is the one way in: TradeCanvas's own settings
           open from it, under More chart settings. */
        :is([data-replay-workspace], [data-live-workspace]) .tcw-toolbar [data-tcw-part~="toolbar.settings"] { display: none !important; }
        /* Full screen belongs to the workspace, never to one chart cell. */
        [data-live-workspace] .tcw-toolbar [data-role="fullscreen"] { display: none !important; }
        ${!liveMode?`
        [data-replay-workspace] .tcw-toolbar [data-role="fullscreen"],
        [data-replay-workspace] .tcw-statusbar .tcw-range-bar [data-role="goto"],
        [data-replay-workspace] .tcw-statusbar [data-tcw-part~="statusBar.clock"] { display: none !important; }
        `:''}
        ${hideDates?'[data-replay-workspace] '+HIDDEN_DATE_CSS:''}
        /* RR shows its own status dot, and only when something is wrong (liveHealth.js). */
        :is([data-replay-workspace], [data-live-workspace]) .tcw-statusbar [data-tcw-part~="statusBar.connection"] { display: none !important; }
        ${!(liveMode&&hostStatus)?`
        :is([data-replay-workspace], [data-live-workspace]) .tcw-statusbar [data-tcw-part~="statusBar.market"] { display: none !important; }
        `:''}
        [data-live-workspace] .tcw-statusbar:has([data-rr-session-indicators]) [data-tcw-part~="statusBar.market"] { display: none !important; }
        :is([data-replay-workspace], [data-live-workspace]) .tcw-statusbar:has([data-rr-session-indicators]) .tcw-status-right { gap: 8px; }
        [data-live-workspace] [data-rr-compact-chart] .tcw-statusbar:has([data-rr-session-indicators]) { padding-inline: 5px; }
        [data-live-workspace] [data-rr-compact-chart] .tcw-statusbar:has([data-rr-session-indicators]) :is(.tcw-status-right,.tcw-status-host,[data-rr-session-indicators]) { gap: 5px; }
        :is([data-replay-workspace], [data-live-workspace]) [data-hide-navigation="true"] .tcw-nav { display: none !important; }
        /* Match RR's selected controls, not the library's transient hover state.
           TradeCanvas supplies the grid's authoritative aria-pressed value. */
        :is([data-replay-workspace], [data-live-workspace]) .tcw-toolbar [data-role="symbolSync"][aria-pressed="true"] {
          background: var(--tcw-accent-fill);
          color: var(--tcw-accent-ink);
        }
        :is([data-replay-workspace], [data-live-workspace]) .tcw-toolbar [data-role="symbolSync"][aria-pressed="true"]:hover {
          background: var(--tcw-accent-fill);
          color: var(--tcw-accent-ink);
        }
        @keyframes rr-replay-sync-reveal {
          from { visibility: hidden; }
          to { visibility: visible; }
        }
        :is([data-replay-workspace], [data-live-workspace]) .rr-replay-sync-pending {
          animation: rr-replay-sync-reveal 750ms step-end both;
        }
      `}</style>
      {sharedDrawings.ui}
      {drawingAlerts.ui}
      {mobile&&<MobileChartControls showDailyChange={compactLiveHeader} dailyChange={marketDailyRows.find(row=>row.active)?.change??null} widget={mobileWidget} onOpenIndicators={openMobileIndicators} onOpenMarket={openMobileMarket} onOpenNotifications={mobileHostNotifications?()=>drawingAlerts.openNotifications(mobileWidget,true):undefined} notificationsEnabled={chartAlertsVisible} allowed={mobileIntervals} onOpenOptions={chartOptions?undefined:()=>setLocalOptionsOpen(true)} fullScreen={chartFull} onToggleFullScreen={onToggleChartFull} revision={gridRevision}/>}
      <div data-rr-compact-chart={mobile?'true':undefined} data-rr-status-info={infoSlot?'true':undefined} data-rr-mobile-live={mobile&&liveMode?'true':undefined} className={fullHeight?"w-full flex-1 min-h-0 min-w-0":"w-full h-[430px] min-w-0"} ref={hostRef} data-active-chart={activeChart} data-hide-navigation={!showNavigation?'true':undefined} />
      {!compactLiveHeader&&marketStripSlot&&marketDailyRows.length>0&&createPortal(<MarketDailyStrip rows={marketDailyRows} onSelect={index=>gridRef.current?.setActive(index)}/>,marketStripSlot,'market-daily-strip')}
      {infoSlot&&createPortal(statusInfo,infoSlot,'chart-status-info')}
      {historySlot&&(historySummary.issues.length>0||accountNotice||sessionRows.length>0||economicNewsNotice)&&createPortal(
        <span data-rr-live-status-group className="inline-flex items-center shrink-0" style={{gap:'inherit'}}>
        {historySummary.issues.length>0&&<span className="relative inline-flex items-center group" data-rr-history-status>
          <button type="button" className="text-warning text-xs whitespace-nowrap focus-visible:outline focus-visible:outline-1" aria-haspopup="dialog" aria-label={historySummary.label+' — '+historyDetails} title={mobile?undefined:historyDetails} onClick={()=>setHistoryDetailsOpen(true)}>
            {historySummary.label}
          </button>
          {!mobile&&<span role="tooltip" className="hidden group-hover:block group-focus-within:block absolute right-0 bottom-full mb-2 z-50 w-72 max-w-[80vw] whitespace-pre-line rounded-md border border-border bg-bg-surface p-2 text-xs text-text-primary shadow-lg pointer-events-none">{historyDetails}</span>}
        </span>}
        {accountNotice&&<span role="status" className="inline-flex items-center shrink-0 whitespace-nowrap" data-rr-account-status>
          <button type="button" className="text-warning text-xs whitespace-nowrap focus-visible:outline focus-visible:outline-1" aria-haspopup="dialog" aria-label={accountNotice} title={mobile?undefined:accountNotice} onClick={()=>setAccountNoticeDetails(accountNotice)}>
            {mobile?'Account sync':'Account sync · trading paused'}
          </button>
        </span>}
        {economicNewsNotice&&<span role="status" title={economicNewsNotice} className="text-xs text-warning whitespace-nowrap">{mobile?'News · '+(economicNewsNotice.includes('loading')?'Loading':economicNewsNotice.includes('zoom')?'Zoom in':'Stale'):economicNewsNotice}</span>}
        {sessionRows.length>0&&<LiveSessionIndicators rows={sessionRows} mobile={mobile} hideDates={hideDates}/>}
        </span>,historySlot,'live-status-group')}
      {economicNewsDetails&&<NewsDayDialog events={economicNewsDetails} chart onClose={()=>setEconomicNewsDetails(null)}/>}
      {accountNoticeDetails&&<AppModal title="Account synchronization" onCancel={()=>setAccountNoticeDetails(null)} dismissOnBackdrop>
        <p className="text-sm text-text-secondary break-words">{accountNotice??'Account synchronization restored.'}</p>
        <div className="flex justify-end mt-4"><button type="button" autoFocus className="rounded-lg border border-border bg-bg-input px-4 py-2 text-sm text-text-primary" onClick={()=>setAccountNoticeDetails(null)}>Close</button></div>
      </AppModal>}
      {historyDetailsOpen&&<AppModal title={historySummary.issues.length?historySummary.label:'Chart history'} onCancel={()=>setHistoryDetailsOpen(false)} dismissOnBackdrop>
        <p className="text-sm text-text-secondary whitespace-pre-line break-words">{historyDetails||'No current history issues.'}</p>
        <div className="flex justify-end mt-4"><button type="button" autoFocus className="rounded-lg border border-border bg-bg-input px-4 py-2 text-sm text-text-primary" onClick={()=>setHistoryDetailsOpen(false)}>Close</button></div>
      </AppModal>}
      {gridRef.current?.getWidgets().map((widget,index)=>{
        const state=widgetStateRef.current.get(widget),cell=hostRef.current?.querySelectorAll('.tcw-grid-cell')[index];
        const series=cacheRef.current.get(widget.getSymbol());
        const history=historyStatus(widget);
        const rawLiveStatus=liveMode&&!(nativeHistoryEnabled&&widget.getTimeframe()==='1d')?seriesFor(widget.getSymbol())?.status:null;
        const historyNotice=nativeHistoryEnabled&&supportsLiveHistory(widget.getTimeframe())?historyFor(widget.getTimeframe()).status(widget.getSymbol(),widget.getTimeframe()):null;
        const liveStatus=(hostStatus?null:rawLiveStatus)||(historyNotice?.error?'History request failed':historyNotice?.initialPending?'Loading historical candles…':historyNotice?.pending?'Loading older candles…':null);
        // Host Live history warnings are aggregated in the shared status bar.
        // Preserve the blocking initial-load and Virtual replay notices.
        if(liveMode&&hostStatus&&!state?.loading)return null;
        if(liveMode&&liveStatus&&liveStatus!=='Connected'&&cell&&!state?.loading)return createPortal(<div role="status" className="absolute top-2 right-2 z-20 pointer-events-none rounded-md border border-border bg-bg-surface px-2 py-1 text-xs text-warning shadow-sm">{liveStatus}</div>,cell,'live-status-'+index);
        const behind=!pagedMode&&series?.loader&&series.loader.nextPageStart+timeframeSeconds(series.baseTimeframe)<=replayTime;
        const waiting=pagedMode&&history!=='ready';
        // Routine clock updates briefly put an otherwise populated chart behind.
        // Reveal the compact notice only after a sustained delay; never delay
        // the blocking initial/symbol load or an actual error.
        const catchingUp=waiting&&!state?.loading&&!series?.failed&&history!=='error'&&historyRef.current?.hasSnapshot(widget.getChart());
        return (state?.loading||behind||waiting)&&cell?createPortal(<div className={catchingUp?'rr-replay-sync-pending absolute top-2 right-2 z-20 pointer-events-none':'absolute inset-0 z-20 pointer-events-none flex items-center justify-center bg-bg-page/75'}><div role="status" className="rounded-lg bg-bg-surface border border-border px-4 py-3 text-center text-sm text-text-primary shadow-lg">{!catchingUp&&<div className="mx-auto mb-2 h-6 w-6 rounded-full border-2 border-accent border-t-transparent animate-spin"/>}{series?.failed||history==='error'?'Historical chart data unavailable. Retry below.':catchingUp?'Synchronizing…':<>Loading {marketFor(widget.getSymbol())?.label||widget.getSymbol()} historical data…</>}</div></div>,cell,'loading-'+index):null;
      })}
      {contextError&&<div className="absolute bottom-3 left-3 z-40 max-w-[80%] rounded-lg border border-border bg-bg-surface px-3 py-2 text-xs shadow-lg" role="alert">{contextError}<button className="ml-2 underline" onClick={()=>{for(const series of cacheRef.current.values())series.failed=false;historyRef.current?.retry();setContextError('');setGridRevision(v=>v+1);void syncShared().catch(reportHistoryError);}}>Retry / dismiss</button></div>}
      {marketFavoriteError&&<div className="absolute top-3 right-3 z-40 max-w-[80%] rounded-lg border border-border bg-bg-surface px-3 py-2 text-xs shadow-lg" role="alert">{marketFavoriteError}<button type="button" className="ml-2 underline" onClick={()=>setMarketFavoriteError('')}>Dismiss</button></div>}
      {sharedIndicatorError&&<div className="absolute top-3 right-3 z-40 max-w-[80%] rounded-lg border border-border bg-bg-surface px-3 py-2 text-xs shadow-lg" role="alert">{sharedIndicatorError}<button className="ml-2 underline" onClick={()=>void sharedIndicatorsRef.current?.retry()}>Retry</button></div>}
      {!liveMode&&(!marketSeries||onGoTo)&&<ReplayGoTo openRef={goToRef} onGoTo={onGoTo} replayTime={replayTime}/>}
      {chartMenu&&<ChartOptionsMenu chart={chartMenu} onClose={closeOptions} developerTools={!!chartOptions?.developerTools} technical={chartOptions?.technical} showReport={!!chartOptions}/>}
      {!mobile&&settingsOpen&&<ReplayTradingSettings group={settingsGroup} onGroup={group=>{setSettingsGroup(group);if(settingsStatus==='ready')setSettingsError('');}} onClose={()=>setSettingsOpen(false)} onMoreSettings={openMoreSettings}
        status={settingsStatus} error={settingsError} onRetry={refreshSettings} keepValid={keepValidCount}
        chartTheme={chartTheme} onChartThemeChange={chooseTheme} showNavigation={showNavigation} onNavigationChange={setShowNavigation}
        crosshairSync={crosshairSync} onCrosshairSyncChange={setCrosshairSync} crosshairPriceAvailable={typeof gridRef.current?.setCrosshairSyncMode==='function'}
        units={labelUnits} onChange={setLabelUnits} tagSide={tagSide} onTagSideChange={setTagSide} spec={previewSpec}
        executionHistory={executionHistory} onExecutionHistoryChange={setExecutionHistory} followStatistics={liveMode&&!paperMode&&!demoProviderMode&&providerExecutionScope!==null}
        practiceConfirmations={onPracticeConfirmations?practiceConfirmations:null} onPracticeConfirmationsChange={setPracticeConfirmations}
        memory={memoryDraft} onMemoryChange={setMemoryDraft} pagedMode={pagedMode}/>}
    </>
  );
};

module.exports = ReplayTradeCanvasGrid;
module.exports.default = ReplayTradeCanvasGrid;
