const tradingTrace=require('../../utils/tradingDiagnostics');
const {retryDelay,scheduleRead}=require('../../utils/recovery');
const {AppModal}=require('../shared/AppModal');
const ChartNotice=require('./ChartNotice');
const ChartStatusInfo=require('../shared/ChartStatusInfo');
const useWorkspaceFullscreen=require('../shared/useWorkspaceFullscreen');
const useLasting=require('../../utils/useLasting');
const {marketFaultText}=require('../../utils/marketFault');
const {chartStatusInfo}=require('../../utils/chartFullScreen');
const {accountMaxAgeMs}=require('../../utils/accountFreshness');
const {markWaiting,waitingBook,waitingGesture,otherMarketsToSettle,pendingWaitingBook,waitingPendingOver,settlingBracket,SETTLE_DISPLAY_MS}=require('../../utils/practiceWaitingEntries');
const {FAR_TICKS}=require('../../utils/practiceBracketTrading');
const {otherMarketsToTidy,bracketBook,bracketGesture,bracketPending,bracketPendingOver,pendingBracketBook}=require('../../utils/practiceBracketDisplay');
const {snapReplayPrice}=require('../../utils/backtestingReplay');
const {TradingRecordingIndicator}=require('./TradingDiagnosticsPage');
const React=require('react');
const {useState,useEffect,useRef,useMemo}=React;
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {mirrorView,selectMirrorMarket,mirrorMarketRows}=require('../../utils/liveMirrorView');
const {emptyAdvisory,liveAdvisoryRisk,liveAdvisoryMetrics,historyMaxAgeMs}=require('../../utils/liveMirrorAdvisory');
const {INSTRUMENT_SPECS}=require('../../utils/backtestingReplay');
const {createRestChartSource}=require('../../utils/liveRestCharts');
const {createChartLoadDiagnostics}=require('../../utils/liveChartLoadDiagnostics');
const {createStreamingChartSource}=require('../../utils/liveStreamingCharts');
const {liveMarketSpec}=require('../../utils/liveMarketCatalogue');
const {isStreamingMode}=require('../../utils/liveProviderConnections');
const {topstepTradingHours}=require('../../utils/liveSessionIndicators');

const {projectLiveAccountOverlays}=require('../../utils/liveAccountOverlays');
const {applyPendingNativeDisplay,aggregateNativeUnitOrders,enableNativeUnitDrag,nativeAggregateCloseId,nativeMoveIntent,compactNativeUnitOrders,compactPositionMoveIntent}=require('../../utils/liveNativeUnitOverlays');
const {crossMarketExitRequested}=require('../../utils/practiceNormalNativeEntry');
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const {authFetch}=require('../../helper');
const {compatibleLiveLayout,selectLiveStartupMarket,loadLiveWorkspaceLayout,saveLiveWorkspaceLayout,createLiveLayoutSaver,mobileLiveLayout}=require('../../utils/liveWorkspaceLayout');
const ChartOptionsMenu=require('../shared/ChartOptionsMenu');
const {useDeveloperTools}=require('../../utils/developerTools');
const {TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory,useMobileCameraSide,usePhoneViewHome}=require('../shared/TradingWorkspaceLayout');
const ReplayAccountPanel=require('../shared/ReplayAccountPanel');
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const PracticeEntryTicket=require('./PracticeEntryTicket');
const {practiceProviderName,setTradingAccounts}=require('../../utils/tradingAccounts');
const {typeName}=require('../../utils/accountCheck');
const {dayStart,settleDayStart,sizeLimit}=require('../../utils/topstepSizePlan');
const {protectedCloseAvailable}=require('../../utils/practiceProtectedControls');
const {createPracticeBrowserAuth}=require('../../utils/practiceBrowserAuth');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const useLiveWatching=require('../shared/useLiveWatching');
const ReplayRiskPanel=require('../shared/ReplayRiskPanel');
const ReplayStrategyPanel=require('../shared/ReplayStrategyPanel');
const LiveManagementPanel=require('../shared/LiveManagementPanel');
const ReplayStatisticsPanel=require('../shared/ReplayStatisticsPanel');
const ReplayTradeHistory=require('../shared/ReplayTradeHistory');
const LiveTradeReview=require('../shared/LiveTradeReview');
const {chartProblem}=require('../../utils/liveStartup');
const {liveHistoryRows,friendlyContract}=require('../../utils/liveTradeHistory');
const {projectLiveExecutionHistory,mergeLiveExecutionHistory}=require('../../utils/liveChartExecutions');
const {liveTodayStatistics,liveAccountSummary,livePositionPnl}=require('../../utils/liveAccountStatistics');
const {replayTradingDay}=require('../../utils/replayDailyStats');
const {formatMarketPrice,marketDecimals}=require('../../utils/marketPriceFormat');
const money=(v,currency)=>Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency:'—';
const th='text-left text-text-secondary font-medium whitespace-nowrap py-2 pr-3';
const td='py-2 pr-3 whitespace-nowrap';
const noop=()=>{};
function LiveMirrorWorkspace({onTradingAccounts,restoring=false,onStartup,snapshot,journalStatistics,journalStatisticsStatus,requestJournalHistory,requestChartExecutions,visible,resumeRevision=0,selected,setSelected,group,refresh,busy,stale=false,displayStale=stale,advisories,onAdvisory,left,status,locked,notice,accountNotice,chartEnabled,connectionId,requestMarket,transport='rest',streamComparisonView,getPracticeFastView,readMarketStream,releaseMarketStream,onChartStatus,onStreamRevoked,accountGroups,selectedKey,flushLayoutRef,chartActionsRef,onChartDetails,technicalDetails=null,mobile=false}){
 usePhoneViewHome(mobile&&visible);
 const cameraSide=useMobileCameraSide(mobile),[liveSettingsOpen,setLiveSettingsOpen]=useState(false),developerTools=useDeveloperTools();
 // Phone only: the chart alone. Desktop shows the whole workspace instead.
 const [chartFullWanted,setChartFullWanted]=useState(false),[ticketMessage,setTicketMessage]=useState(null),[ticketState,setTicketState]=useState(null);
 const workspaceRef=useRef(null),desktopFullscreen=useWorkspaceFullscreen(workspaceRef,visible);
 const [marketByAccount,setMarketByAccount]=useState({});
 const [confirmationState,setConfirmationState]=useState(null);
 const [reviewSelection,setReviewSelection]=useState(null),[historyRefresh,setHistoryRefresh]=useState(0);
 const [historySelection,setHistorySelection]=useState(null),[historyResult,setHistoryResult]=useState(null),[historyFailure,setHistoryFailure]=useState(null);
 const historyChoice=historySelection?.key===selectedKey?historySelection:{key:selectedKey,scope:'today',page:0,otherPage:0};
 const {scope:historyScope,page:historyPage,otherPage:historyOtherPage}=historyChoice;
 const chooseHistory=change=>setHistorySelection({...historyChoice,...change});
 const choosePeriod=scope=>{if(scope!==historyScope)chooseHistory({scope,page:0,otherPage:0});};
 const [chartData,setChartData]=useState({markets:[],series:{}}),[chartStatus,setChartStatus]=useState('Charts disconnected'),[chartFocus,setChartFocus]=useState(null),[chartRevision,setChartRevision]=useState(0);
 const chartLoadDiagnostics=useMemo(()=>createChartLoadDiagnostics(),[chartEnabled,connectionId,chartRevision,transport]);
 const layoutRequestRef=useRef(Promise.resolve(null)),sourceRef=useRef(null),captureRef=useRef(null),drawingSnapshotRef=useRef(null),drawingDiagnosticsRef=useRef(null),dailyCandleDiagnosticsRef=useRef(null),holidayDiagnosticsRef=useRef(null),dailySessionDiagnosticsRef=useRef(null),saveRef=useRef(null),saverRef=useRef(null),mountedRef=useRef(true);
 const layoutKind=mobile?'provider-mobile':'provider';
 if(!saverRef.current||saverRef.current.kind!==layoutKind)saverRef.current=Object.assign(createLiveLayoutSaver(value=>saveLiveWorkspaceLayout(authFetch,layoutKind,value)),{kind:layoutKind});
 const [layout,setLayout]=useState(undefined),[layoutSaving,setLayoutSaving]=useState(false),[layoutError,setLayoutError]=useState(''),[layoutLoaded,setLayoutLoaded]=useState(false),[gridReady,setGridReady]=useState(false);
 useEffect(()=>{
  setLayout(undefined);setLayoutLoaded(false);setGridReady(false);setLayoutError('');layoutRequestRef.current=Promise.resolve(null);if(!chartEnabled)return;
  const controller=new AbortController(),finish=chartLoadDiagnostics.start('saved layout read');layoutRequestRef.current=loadLiveWorkspaceLayout(authFetch,layoutKind,controller.signal,()=>setLayoutError("Saved chart layout unavailable · retrying automatically.")).then(value=>{if(!controller.signal.aborted){setLayoutError("");finish({outcome:'ok',saved:!!value,cellCount:value?.cells?.length??0});saverRef.current.seed(value);setLayout(value);setLayoutLoaded(true);return value;}return null;}).catch(e=>{if(!controller.signal.aborted){finish({outcome:'failed'});setLayout(null);setLayoutError(e.message||'Could not load layout.');}return null;});
  return()=>{controller.abort();finish({outcome:'cancelled'});};
 },[chartEnabled,connectionId,chartRevision,chartLoadDiagnostics,mobile]);
 useEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false;};},[]);
 const preferenceSaveTimer=useRef(null),latestLayoutSave=useRef(null);
 useEffect(()=>()=>clearTimeout(preferenceSaveTimer.current),[]);
 const schedulePreferenceSave=()=>{clearTimeout(preferenceSaveTimer.current);preferenceSaveTimer.current=setTimeout(()=>void latestLayoutSave.current?.(),250);};
 const saveLayout=async(manual=false,replaceIncompatible=false)=>{
  if(saveRef.current){if(!manual)return;await saveRef.current;}
  if(!layoutLoaded||!gridReady||!captureRef.current)return;
  // Do not silently replace an older saved layout when its contracts are unavailable.
  if(!replaceIncompatible&&layout&&!compatibleLiveLayout(layout,chartData.markets))return;
  let value;try{value=captureRef.current();}catch(e){if(manual)setLayoutError(e.message||'Chart layout is not ready.');return;}
  if(!value)return;
  if(mobile)value=mobileLiveLayout(value);
  if(!value)return;
  if(manual)setLayoutSaving(true);
  const task=saverRef.current.save(value).then(()=>{if(mountedRef.current)setLayoutError('');}).catch(e=>{if(mountedRef.current)setLayoutError(e.message||'Could not save layout.');});
  saveRef.current=task;
  try{await task;}finally{if(saveRef.current===task)saveRef.current=null;if(manual&&mountedRef.current)setLayoutSaving(false);}
 };
 latestLayoutSave.current=saveLayout;
 useEffect(()=>{
  if(!layoutLoaded||!gridReady||!chartEnabled)return;
  const timer=setInterval(()=>void saveLayout(),mobile?1000:4000);
  const onHide=()=>{if(document.visibilityState==='hidden')void saveLayout(true);};
  const onPageHide=()=>{void saveLayout(true);};
  document.addEventListener('visibilitychange',onHide);window.addEventListener('pagehide',onPageHide);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onHide);window.removeEventListener('pagehide',onPageHide);};
 },[layoutLoaded,gridReady,chartEnabled,layout,chartData.markets,mobile]);
 useEffect(()=>{
  if(!flushLayoutRef)return;
  const flush=()=>saveLayout(true);
  flushLayoutRef.current=flush;
  return()=>{if(flushLayoutRef.current===flush)flushLayoutRef.current=null;};
 });
 useEffect(()=>{
  setChartData({markets:[],series:{}});setChartFocus(null);
  if(!chartEnabled){setChartStatus('Charts disconnected');return;}
  const controller=new AbortController(),create=isStreamingMode(transport)?createStreamingChartSource:createRestChartSource,source=create({request:requestMarket,signal:controller.signal,onChange:setChartData,onStatus:setChartStatus,readEvents:readMarketStream,releaseView:releaseMarketStream,onRevoked:onStreamRevoked,diagnostics:chartLoadDiagnostics});
  chartLoadDiagnostics.mark('chart source start',{transport});
  sourceRef.current=source;void source.start(layoutRequestRef.current);
  return()=>{controller.abort();source.stop();if(sourceRef.current===source)sourceRef.current=null;};
 },[chartEnabled,connectionId,requestMarket,chartRevision,transport,readMarketStream,releaseMarketStream,onStreamRevoked,chartLoadDiagnostics]);
 const lastChartResume=useRef(resumeRevision);
 useEffect(()=>{if(lastChartResume.current===resumeRevision)return;lastChartResume.current=resumeRevision;if(chartEnabled&&visible)sourceRef.current?.resume?.();},[resumeRevision,chartEnabled,visible]);
 useEffect(()=>{onChartStatus?.(chartStatus);},[chartStatus,onChartStatus]);
 const view=selected?mirrorView(snapshot,selected):{rows:[],positions:[],orders:[],trades:[],complete:false};
 const {rows}=view,account=rows[0]?.account,hasAccounts=!!account;
 // No "SL or TP hit" message to a device that already shows it.
 useLiveWatching(connectionId,visible&&chartEnabled&&!displayStale?rows.filter(r=>r.available).map(r=>r.account.id):[]);
 const [chartExecutionResult,setChartExecutionResult]=useState(null),[chartExecutionFailure,setChartExecutionFailure]=useState(null);
 const importedChartExecutions=chartEnabled&&chartExecutionResult?.key===selectedKey?chartExecutionResult.data:null;
 useEffect(()=>{
  // Preserve already imported executions for the same account across resume.
  // The error notice still discloses a failed refresh; never use another account's data.
  setChartExecutionResult(old=>chartEnabled&&old?.key===selectedKey?old:null);setChartExecutionFailure(null);
  if(!visible||!chartEnabled||!selectedKey||!requestChartExecutions)return;
  const controller=new AbortController();let timer,failures=0,delay=60000,failure=null;
  const load=async()=>{
   try{
    const data=await requestChartExecutions({accountId:Number(selected)},controller.signal);
    failures=0;delay=60000;failure=null;
    if(!controller.signal.aborted){setChartExecutionResult({key:selectedKey,data});setChartExecutionFailure(null);}
   }catch(e){failure=e;delay=retryDelay(failures++,e)??60000;if(!controller.signal.aborted)setChartExecutionFailure(selectedKey);}
   finally{if(!controller.signal.aborted)timer=scheduleRead(load,delay,failure);}
  };
  void load();
  return()=>{controller.abort();timer?.();};
 },[visible,chartEnabled,selectedKey,selected,requestChartExecutions,resumeRevision]);
 const providerExecutionHistory=useMemo(()=>projectLiveExecutionHistory(mergeLiveExecutionHistory(importedChartExecutions,chartEnabled?rows[0]?.history:null,account?.id),chartEnabled?account?.id:null,chartData.markets),[importedChartExecutions,chartEnabled,rows[0]?.history,account?.id,chartData.markets]);
 const {trades:liveTrades}=useMemo(()=>liveHistoryRows(rows[0]?.history,chartData.markets),[rows[0]?.history,chartData.markets]);
 const primary=selectLiveStartupMarket(chartData.markets,layout);
 const chartReady=chartEnabled&&layout!==undefined&&!!primary&&!!chartData.series[primary.displaySymbol];
 useEffect(()=>{if(chartReady)chartLoadDiagnostics.mark('base candles and layout available',{symbol:primary.displaySymbol,count:chartData.series[primary.displaySymbol].candles.length});},[chartReady,chartLoadDiagnostics]);
 const chartLoading=restoring||chartEnabled&&!layoutError&&!chartProblem(chartStatus);
 useEffect(()=>{onStartup?.({chartReady,gridReady:chartReady&&gridReady,problem:!!layoutError||chartEnabled&&!chartReady&&chartProblem(chartStatus)});},[onStartup,chartReady,gridReady,layoutError,chartEnabled,chartStatus]);
 useEffect(()=>{if(gridReady&&chartReady)chartLoadDiagnostics.mark('grid ready');},[gridReady,chartReady,chartLoadDiagnostics]);
 const activeMarket=chartData.markets.find(m=>m.key===chartFocus)??primary;
 const focused=chartReady&&activeMarket?{id:activeMarket.key,label:activeMarket.displaySymbol,root:activeMarket.instrument}:selectMirrorMarket(view,marketByAccount[selectedKey]);
 // Retain exact delivery focus even when the last working order disappears.
 useEffect(()=>{if(locked)setMarketByAccount({});},[locked]);
 useEffect(()=>{if(account&&focused&&marketByAccount[selectedKey]!==focused.id)setMarketByAccount(old=>({...old,[selectedKey]:focused.id}));},[selectedKey,account?.id,focused?.id,marketByAccount]);
 const advisory=advisories?.[selected]??emptyAdvisory();
 const historyMaxAge=historyMaxAgeMs(snapshot);
 const risk=liveAdvisoryRisk(advisory.profile,account,stale?null:rows[0]?.history,snapshot?.accountReceivedAt,historyMaxAge);
 const ready=!stale&&!!account&&!!rows[0]?.available;
 // Revalue on chart publications, even when the account snapshot is unchanged.
 // The existing session clock also re-renders the workspace as marks expire.
 const markTime=Date.now();
 const accountAge=markTime-(snapshot?.accountReceivedAt??0);
 // Longer while the server's stream carries the changes between full reads.
 const accountMaxAge=accountMaxAgeMs(snapshot,30000);
 const displayReady=ready||(!displayStale&&!!account&&!!rows[0]?.available&&accountAge>=-2000&&accountAge<=accountMaxAge);
 // 30 s matches prepareEligible: the chart already hides positions while the
 // account is outdated, so P/L must not keep moving on a position that may be
 // closed (seen 2026-12-23 after a verified close).
 const markSeries=displayReady&&chartEnabled&&!locked?chartData.series:null;
 // Shared snapshots refresh read-only P/L, not risk or trading gates.
 const displayRisk=stale&&displayReady?liveAdvisoryMetrics(account,rows[0]?.history,markTime,historyMaxAge):risk;
 const accountSummary=liveAccountSummary(account,view,displayReady,displayRisk,markSeries,markTime);
 const todayStats=liveTodayStatistics(risk,rows[0]?.history,liveTrades);
 const spec=chartReady&&activeMarket?liveMarketSpec(activeMarket.contract):INSTRUMENT_SPECS[focused?.root]??INSTRUMENT_SPECS.MNQ;
 const {positions:positionRows,orders}=mirrorMarketRows(view,focused?.id,chartReady&&activeMarket?spec.decimals:marketDecimals(focused?.id??focused?.root));
 const positions=positionRows.map(row=>{
  const raw=view.positions.find(p=>p.key===row.id);
  const unrealizedPnl=raw&&markSeries?livePositionPnl(account,raw,markSeries,markTime):null;
  return {...row,unrealizedPnl,stale:unrealizedPnl===null};
 });
 const currentSeries=activeMarket?chartData.series[activeMarket.displaySymbol]:null;
 const archiveProgress=activeMarket?chartData.archives?.[activeMarket.displaySymbol]:null;
 const [sessionClock,setSessionClock]=useState(Date.now);
 // The account stream's health for the chart's status dot, kept stable between renders.
 const tradeMode=streamComparisonView?.mode,tradeStream=streamComparisonView?.userStream,tradeStale=!!streamComparisonView?.stale;
 const liveTrading=useMemo(()=>tradeMode?{mode:tradeMode,userStream:tradeStream,stale:tradeStale}:null,[tradeMode,tradeStream,tradeStale]);
 const historyDay=replayTradingDay(sessionClock/1000);
 const historyKey=JSON.stringify([selectedKey,historyScope,historyPage,historyOtherPage,historyDay]);
 // Retain the previous successful page only for the same connected account.
 // The requested period and displayed period remain explicitly distinct.
 const history=chartEnabled&&historyResult?.accountKey===selectedKey?historyResult.data:null;
 const historyCurrent=!!history&&historyResult.key===historyKey;
 const historyError=chartEnabled&&historyFailure===historyKey;
 const historyPending=!!selectedKey&&chartEnabled&&!historyCurrent&&!historyError;
 const historyRetained=!!history&&!historyCurrent;
 const periodLabel=scope=>scope[0].toUpperCase()+scope.slice(1);
 useEffect(()=>{
  if(!visible||!chartEnabled||!selectedKey||!requestJournalHistory)return;
  const controller=new AbortController();let timer,failures=0,delay=30000,failure=null;
  const load=async()=>{
   try{
    const data=await requestJournalHistory({accountId:Number(selected),scope:historyScope,page:historyPage,otherPage:historyOtherPage},controller.signal);
    failures=0;delay=30000;failure=null;
    if(!controller.signal.aborted){setHistoryResult({key:historyKey,accountKey:selectedKey,data});setHistoryFailure(null);}
   }catch(e){failure=e;delay=retryDelay(failures++,e)??30000;if(!controller.signal.aborted)setHistoryFailure(historyKey);}
   finally{if(!controller.signal.aborted)timer=scheduleRead(load,delay,failure);}
  };
  void load();
  return()=>{controller.abort();timer?.();};
 },[visible,chartEnabled,selectedKey,selected,historyScope,historyPage,historyOtherPage,historyKey,requestJournalHistory,historyRefresh,resumeRevision]);
 useEffect(()=>{if(!chartEnabled){setHistoryResult(null);setHistoryFailure(null);}},[chartEnabled]);
 useEffect(()=>{setHistoryResult(old=>old?.accountKey===selectedKey?old:null);setHistoryFailure(null);},[selectedKey]);
 const journalRows=useMemo(()=>liveHistoryRows(history,chartData.markets),[history,chartData.markets]);
 const trades=journalRows.trades,ungrouped=history?.otherExecutions??[];
 // A routine history refresh or trading-day rollover must not discard an
 // open review draft. A change of access/account/connection still closes it.
 const reviewTrade=reviewSelection?.connectionId===connectionId&&reviewSelection?.accountId===account?.id&&visible&&chartEnabled&&!locked?reviewSelection.trade:null;
 useEffect(()=>{if(!visible||!chartEnabled||locked||reviewSelection&&(reviewSelection.connectionId!==connectionId||reviewSelection.accountId!==account?.id))setReviewSelection(null);},[visible,chartEnabled,locked,connectionId,account?.id,reviewSelection]);
 const historyKnown=Number.isSafeInteger(history?.total);
 const historyLabel=historyError?(history?'History refresh failed · showing '+periodLabel(history.scope)+' (previous data)':'Imported history unavailable'):historyPending?(historyRetained?'Loading '+periodLabel(historyScope)+' · showing '+periodLabel(history.scope)+' (previous data)':'Loading imported history…'):!selectedKey?'Select an account':history?.status==='unimported'?'No imported history yet':history?.status==='incomplete'?'Partial imported history':historyKnown?'Imported history':'Loading imported history…';
 const historyTitle='Trade history · '+periodLabel(historyScope)+(historyCurrent&&historyKnown?' · '+history.total+' closed'+(history.otherTotal?' · '+history.otherTotal+' other executions':''):'');

 useEffect(()=>{if(!chartEnabled)return;setSessionClock(Date.now());const timer=setInterval(()=>setSessionClock(Date.now()),1000);return()=>clearInterval(timer);},[chartEnabled]);
 useEffect(()=>{onChartDetails?.(chartEnabled?{connectionId,contractId:activeMarket?.key??null,bars:currentSeries?.receivedAt?formatDateTimeEST(currentSeries.receivedAt):null,last:currentSeries?.candles.length?formatDateTimeEST(currentSeries.candles.at(-1).time*1000):null,market:activeMarket?.displaySymbol??null,continuousHistory:activeMarket?.continuousHistory??null,archiveStatus:currentSeries?.archiveStatus??null,archiveProgress:archiveProgress??null}:null);},[chartEnabled,connectionId,activeMarket?.key,currentSeries?.receivedAt,currentSeries?.candles.at(-1)?.time,activeMarket?.displaySymbol,activeMarket?.continuousHistory,currentSeries?.archiveStatus,archiveProgress,onChartDetails]);
 useEffect(()=>{if(!chartActionsRef)return;const actions={reconnect:()=>sourceRef.current?.reconnect?.(),drawingDetails:()=>drawingDiagnosticsRef.current?.(),dailyCandleDetails:()=>dailyCandleDiagnosticsRef.current?.(),holidayDetails:()=>holidayDiagnosticsRef.current?.(),dailySessionDetails:date=>dailySessionDiagnosticsRef.current?.(date),chartLoadDetails:()=>chartEnabled?{...chartLoadDiagnostics.snapshot(),startup:window.rrStartup?.times?.()??null}:null,refresh};chartActionsRef.current=actions;return()=>{if(chartActionsRef.current===actions)chartActionsRef.current=null;};},[chartActionsRef,refresh,chartEnabled,chartLoadDiagnostics]);
 const overlays=useMemo(()=>projectLiveAccountOverlays({active:!!account&&!stale,state:{selected,accounts:snapshot?.accounts??[],snapshot:rows[0]?.available?rows[0].current:null,sync:'current',stream:'idle',accountFresh:!stale},markets:chartData.markets}),[account,stale,selected,snapshot,chartData.markets]);
 const position=positions.length===1?positions[0]:null;
 const [allWaitingPlans,setWaitingPlans]=useState([]);
 const [bracketNotice,setBracketNotice]=useState(null),closeBracketNotice=React.useCallback(()=>setBracketNotice(null),[]),[bracketMode,setBracketMode]=useState(false),[splitPresets,setSplitPresets]=useState(null),practiceActionRef=useRef(null),[practiceAccess,setPracticeAccess]=useState(null);
 // A lost chart or lock brings the header back; it holds the way to recover.
 const chartFull=mobile&&chartFullWanted&&visible&&!locked&&chartReady;
 const toggleChartFull=React.useCallback(()=>setChartFullWanted(v=>!v),[]),leaveChartFull=React.useCallback(()=>setChartFullWanted(false),[]),closeTicketMessage=React.useCallback(()=>setTicketMessage(null),[]);
 // A lost connection has its own text; this one is for a failure that stays.
 const executionsFailed=useLasting(chartExecutionFailure===selectedKey&&!!selectedKey&&!displayStale,10000);
 const fullStatusInfo=chartFull?<ChartStatusInfo currencyCode={account?.currencyCode??'USD'} info={chartStatusInfo({available:displayReady,locked:ticketState?.locked,paused:ticketState?.paused,position,orderCount:orders.length,elsewhere:Math.max(0,view.positions.length-positions.length)})}/>:null;
 const deviceAuth=useMemo(()=>createPracticeBrowserAuth(connectionId,{trackTraffic:true}),[connectionId,locked,chartEnabled]);
 React.useLayoutEffect(()=>()=>deviceAuth.clear(),[deviceAuth]);
 const practiceKey=JSON.stringify([connectionId,selectedKey,activeMarket?.key]);
 // Not tied to the Live view being shown: a hidden view, like a tab behind
 // another tab, keeps the ticket, its session and its checks, so trading is
 // ready the moment Live is shown again. workspaceVisible still stops tests.
 // Practice accounts, and Combine or XFA accounts with trading turned on.
 useMemo(()=>setTradingAccounts(connectionId,snapshot?.accounts),[connectionId,snapshot?.accounts]);
 const practiceAccount=!!account&&practiceProviderName(account.name),accountsRef=useRef(null);accountsRef.current=snapshot;
 // Today's largest size: from the balance at the last close, which stays the
 // same all day (docs/LIVE-COMBINE-XFA.md).
 const dayStartRef=useRef(new Map()),dayStarts=dayStartRef.current,ruledAccount=!!account&&account.tradingEnabled===true;
 if(ruledAccount){const next=settleDayStart(dayStarts.get(account.id)??null,dayStart(account,rows[0]?.history,snapshot?.accountReceivedAt,historyMaxAge));if(next)dayStarts.set(account.id,next);}
 const startOfDay=ruledAccount?dayStarts.get(account.id):null,startBalance=startOfDay?.day===replayTradingDay(markTime/1000)?startOfDay.balance:null;
 const todaysLimit=useMemo(()=>ruledAccount?sizeLimit({type:account.tradingType,size:account.accountSize,own:account.maxMinis,start:startBalance}):null,[ruledAccount,account?.tradingType,account?.accountSize,account?.maxMinis,startBalance]);
 const getAccounts=React.useCallback(()=>accountsRef.current,[]);
 const practiceEnabled=!!(chartEnabled&&!locked&&account&&(practiceAccount||account.tradingEnabled===true)&&chartReady&&gridReady&&activeMarket);
 const onPracticeAvailability=React.useCallback(available=>setPracticeAccess(old=>available?practiceKey:old===practiceKey?null:old),[practiceKey]);
 const prepareEligible=practiceEnabled&&account.practiceEligible===true&&account.canTrade===true&&accountAge>=0&&accountAge<=accountMaxAge&&rows[0]?.available===true&&rows[0]?.current?.orderCoverage==='complete'&&activeMarket.contract?.activeContract===true;
 const practiceEditable=practiceEnabled&&practiceAccess===practiceKey;
 const [compactExperiment,setCompactExperiment]=useState(null),[compactRecords,setCompactRecords]=useState([]);
 const compactMode=practiceEnabled&&activeMarket?.instrument==='MGC'&&compactExperiment===practiceKey;
 const toggleCompact=enabled=>{setCompactExperiment(enabled?practiceKey:null);setCompactRecords([]);};
 const recordCompact=record=>setCompactRecords(old=>[...old.filter(r=>r.parentId!==record.parentId||r.accountId!==record.accountId||r.contractId!==record.contractId),record].slice(-12));
 const practiceProtectedClose=protectedCloseAvailable(position,orders);
 const accountBook=rows[0]?.available?rows[0].current:null;
 useEffect(()=>{if(!compactMode||stale||!accountBook||accountBook.orderCoverage!=='complete'||accountBook.error)return;setCompactRecords(old=>{let changed=false;const next=old.map(r=>{if(r.accountId!==account?.id||r.contractId!==activeMarket?.key)return r;let copy=r;for(const [kind,field] of [['target','limitPrice'],['stop','stopPrice']]){const row=accountBook.orders.find(o=>o.id===r[kind+'Id']&&o.parentOrderId===r.parentId&&o.contractId===r.contractId);if(row&&Number.isFinite(row[field])&&row[field]!==r[kind+'Price']&&r[kind+'Activated']!==true){copy={...copy,[kind+'Activated']:true};changed=true;}}return copy;});return changed?next:old;});},[compactMode,stale,accountBook,account?.id,activeMarket?.key]);
 const resizeEligible=!!accountBook&&!stale&&accountBook.positions.length===0&&accountBook.orders.length===1&&accountBook.orders[0].parentOrderId==null&&accountBook.orders[0].linkedOrderId==null;
 const waitingPlans=useMemo(()=>allWaitingPlans.filter(p=>p.accountId===account?.id),[allWaitingPlans,account?.id]);
 const marked=useMemo(()=>waitingPlans.length?Object.fromEntries(Object.entries(overlays.bySymbol).map(([symbol,book])=>[symbol,markWaiting(book,waitingPlans)])):overlays.bySymbol,[overlays,waitingPlans]);
 // The planned SL/TP are shown for a moment after a waiting entry fills,
 // while RR moves TopstepX's own (settlingBracket). Each fill once, at most
 // SETTLE_DISPLAY_MS from when it is first seen here.
 const settleSeen=React.useRef(new Map()),[settleTurn,setSettleTurn]=useState(0);
 const settling=(book,tickSize)=>{
  if(!practiceEnabled||!bracketMode||book.contractId!==activeMarket?.key)return book;
  const s=settlingBracket(book,waitingPlans,tickSize,FAR_TICKS);if(!s)return book;
  const first=settleSeen.current.get(s.tag)??Date.now();settleSeen.current.set(s.tag,first);
  if(settleSeen.current.size>40)settleSeen.current.delete(settleSeen.current.keys().next().value);
  return Date.now()-first<SETTLE_DISPLAY_MS?s.book:book;
 };
 const providerBooksBase=useMemo(()=>Object.fromEntries(Object.entries(marked).map(([symbol,book])=>{
  const market=chartData.markets.find(m=>m.key===book.contractId);
  const grouped=practiceEnabled&&market?.contract?.id===book.contractId?aggregateNativeUnitOrders({book,snapshot:accountBook,accountId:account?.id,tickSize:market.contract.tickSize}):null;
  if(grouped){const enabled=enableNativeUnitDrag(grouped,practiceEditable&&book.contractId===activeMarket?.key);return [symbol,compactMode&&book.contractId===activeMarket?.key?compactNativeUnitOrders(enabled,compactRecords,currentSeries?.price):enabled];}
  // Dynamic OCO on Position Brackets: the ticket says when it is on.
  const bracket=practiceEnabled&&bracketMode&&book.contractId===activeMarket?.key?bracketBook(settling(book,market?.contract?.tickSize),market?.contract?.tickSize):book;
  const wait=b=>waitingBook(b,market?.contract?.tickSize,practiceEditable&&book.contractId===activeMarket?.key);
  if(bracket.bracketSides)return [symbol,wait({...bracket,practiceEditable,splitPresets,orders:bracket.orders.map(o=>o.meta?.bracketLine?{...o,draggable:practiceEditable,quantitySplitDraggable:practiceEditable}:o)})];
  return [symbol,wait(practiceEditable&&book.contractId===activeMarket?.key?{...book,practiceEditable:true,practiceProtectedClose,orders:book.orders.map(o=>({...o,draggable:['limit','stop'].includes(o.type)&&[1,6].includes(o.meta?.providerStatus)&&!(o.meta?.fillVolume>0)&&!accountBook?.orders.some(child=>child.parentOrderId!=null&&'provider:'+account.id+':order:'+child.parentOrderId===o.id),quantityEditable:resizeEligible&&book.orders.length===1&&book.positions.length===0&&['limit','stop'].includes(o.type)&&[1,6].includes(o.meta?.providerStatus)&&o.meta?.fillVolume===0&&o.meta?.parentOrderId==null}))}:book)];
 })),[marked,practiceEnabled,practiceEditable,practiceProtectedClose,activeMarket?.key,resizeEligible,accountBook,account?.id,chartData.markets,bracketMode,splitPresets,compactMode,compactRecords,currentSeries?.price,waitingPlans,settleTurn]);
 // Redraw when the moment is over, so the real orders show again.
 useEffect(()=>{const now=Date.now(),left=[...settleSeen.current.values()].map(t=>t+SETTLE_DISPLAY_MS-now).filter(ms=>ms>0);if(!left.length)return;const t=setTimeout(()=>setSettleTurn(n=>n+1),Math.min(...left)+20);return()=>clearTimeout(t);},[providerBooksBase]);
 const otherTidy=useMemo(()=>practiceEnabled&&!compactMode?otherMarketsToSettle(otherMarketsToTidy(marked,chartData.markets,activeMarket?.key),marked,chartData.markets,activeMarket?.key,waitingPlans):[],[practiceEnabled,compactMode,marked,waitingPlans,chartData.markets,activeMarket?.key]);
 // Released drag shown at its intended result until the provider book
 // changes, the ticket reports a refusal (snap back) or a short timeout.
 const [pendingGesture,setPendingGesture]=useState(null);
 const providerBooks=useMemo(()=>pendingGesture?.waiting?Object.fromEntries(Object.entries(providerBooksBase).map(([symbol,book])=>[symbol,book.contractId===pendingGesture.contractId?pendingWaitingBook(book,pendingGesture.waiting,pendingGesture.tickSize):book])):pendingGesture?.bracket?Object.fromEntries(Object.entries(providerBooksBase).map(([symbol,book])=>[symbol,pendingBracketBook(book,pendingGesture)])):pendingGesture?Object.fromEntries(Object.entries(providerBooksBase).map(([symbol,book])=>[symbol,applyPendingNativeDisplay(book,pendingGesture)])):providerBooksBase,[providerBooksBase,pendingGesture]);
 useEffect(()=>{if(!pendingGesture)return;if(pendingGesture.waiting){if(waitingPendingOver(Object.values(providerBooksBase).find(b=>b.contractId===pendingGesture.contractId),pendingGesture.waiting,pendingGesture.tickSize))setPendingGesture(null);return;}if(pendingGesture.bracket){if(bracketPendingOver(Object.values(providerBooksBase).find(b=>b.contractId===pendingGesture.contractId),pendingGesture))setPendingGesture(null);return;}const base=Object.values(providerBooksBase).find(b=>b.contractId===pendingGesture.contractId&&b.nativeUnitAggregate);if(!base||!base.orders.some(o=>o.id===pendingGesture.orderId))setPendingGesture(null);},[providerBooksBase,pendingGesture]);
 useEffect(()=>{if(!pendingGesture)return;const t=setTimeout(()=>setPendingGesture(g=>g===pendingGesture?null:g),pendingGesture.settled?3000:8000);return()=>clearTimeout(t);},[pendingGesture]);
 const onGestureSettled=React.useCallback(({failed})=>setPendingGesture(g=>!g?g:failed?null:{...g,settled:true}),[]);
 const chartAction=(name,payload,key)=>{const a=practiceActionRef.current;if(!practiceEditable||a?.contractId!==key||a.accountId!==account?.id)return;const grouped=Object.values(providerBooksBase).find(b=>b.contractId===key&&b.nativeUnitAggregate);const waits=Object.values(providerBooksBase).find(b=>b.contractId===key&&b.waiting),wait=waits&&waitingGesture(waits,name,payload);if(wait){const tickSize=chartData.markets.find(m=>m.key===key)?.contract?.tickSize;if(a.waiting(wait)&&wait.action!=='cancel')setPendingGesture({waiting:wait,contractId:key,tickSize});return;}if(name==='stopAdd'||String(payload?.orderId??'').startsWith('rr-plan:'))return;if(grouped){if(name==='position'&&grouped.nativeCompact){const intent=compactPositionMoveIntent(grouped,payload,currentSeries?.price);if(intent)a.nativeMove(intent);}else if(name==='close'){const id=nativeAggregateCloseId(grouped,payload);if(id)a.close(id);}else if(name==='modify'||name==='split'){const intent=nativeMoveIntent(grouped,payload,name==='split');if(intent){const p=grouped.positions[0],mark=currentSeries?.price,exit=crossMarketExitRequested(intent,p?.side==='buy'?'long':'short',mark);if(a.nativeMove(intent)===true&&!grouped.nativeCompact)setPendingGesture({contractId:key,orderId:payload.orderId,price:intent.price,moveQuantity:intent.moveQuantity,exit,full:exit&&intent.moveQuantity===p?.quantity});}}return;}const bracket=Object.values(providerBooksBase).find(b=>b.contractId===key&&b.bracketSides);if(bracket&&name!=='close'){const gesture=bracketGesture(bracket,name,payload);if(gesture){if(a.bracketLine(gesture)===true)setPendingGesture(bracketPending(bracket,gesture,currentSeries?.price));return;}if(String(payload?.orderId??'').startsWith('rr-bracket-pending:')||name==='position'||name==='split'){tradingTrace.record('bracket-result',{bracketStatus:'not-started',bracketCode:'ignored'});return;}}if(String(payload?.orderId??'').startsWith('rr-native-display:'))return;if(name==='modify')a.modify(payload?.orderId,payload?.newPrice??payload?.price,payload?.previousPrice);else if(name==='quantity')a.openQuantityEditor(payload);else if(name==='cancel')a.cancel(payload?.orderId);else if(name==='close')a.close(payload?.positionId);};
 const chartMenuItems=(context,key)=>{const a=practiceActionRef.current;if(!practiceEditable||a?.contractId!==key||a.accountId!==account?.id)return [];const grouped=Object.values(providerBooksBase).find(b=>b.contractId===key&&b.nativeUnitAggregate);if(grouped)return !grouped.nativeCompact&&grouped.nativeCoordinatedClose===true?a.chartMenuItems(context,{nativeAggregate:true}):[];return a.chartMenuItems(context);};
 const accounts=(snapshot?.accounts??[]).filter(a=>a.monitored!==false);
 const accountProps={compact:mobile,providerAccounts:accounts,providerGroup:group,providerGroups:accountGroups,selectedAccount:selectedKey??'',onSelectAccount:setSelected,disabled:locked||!accountGroups?.length,...accountSummary,realizedLabel:'Today P/L',currencyCode:account?.currencyCode??'USD'};
 useEffect(()=>{if(!visible)setLiveSettingsOpen(false);},[visible]);
 // With a chart on the phone its own menu holds everything; otherwise only
 // the parts that need no chart.
 const chartMenuReady=mobile&&chartReady&&gridReady&&!locked,gearLabel=mobile?'Chart options':'Live settings';
 return <section ref={workspaceRef} data-live-workspace="true" data-rr-chart-full={chartFull?'true':undefined} data-mobile-trading={mobile?'true':undefined} data-rr-page-lock={mobile&&visible?'true':undefined} data-rr-camera-side={mobile?cameraSide:undefined} className="flex flex-col overflow-hidden min-w-0 bg-bg-page text-text-primary" style={{height:'100dvh'}}>
  <TradingWorkspaceHeader mobile={mobile} liveDesktop={!mobile} left={left} accountSelector={mobile?<ReplayAccountPanel {...accountProps} part="selector"/>:null} account={<ReplayAccountPanel {...accountProps} part={mobile?"summary":"all"}/>} right={<>{!mobile&&desktopFullscreen.available&&<button type="button" className="rr-live-header-icon rr-live-desktop-gear" aria-label={desktopFullscreen.active?'Exit fullscreen':'Fullscreen'} title={desktopFullscreen.active?'Exit fullscreen':'Fullscreen'} onClick={desktopFullscreen.toggle}>{desktopFullscreen.active?'↙':'⛶'}</button>}<button type="button" className={mobile?"rr-live-header-icon relative":"rr-live-header-icon rr-live-desktop-gear relative"} title={gearLabel} aria-label={gearLabel} aria-haspopup="dialog" onClick={()=>setLiveSettingsOpen(true)}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="M10 3h4l.6 2.4 2.1 1.2 2.4-.6 2 3.5-1.8 1.8v2.4l1.8 1.8-2 3.5-2.4-.6-2.1 1.2L14 22h-4l-.6-2.4-2.1-1.2-2.4.6-2-3.5 1.8-1.8v-2.4L2.9 9.5l2-3.5 2.4.6 2.1-1.2z"/></svg><TradingRecordingIndicator/></button></>}/>
  {notice}
  {accountNotice&&(!chartReady||!gridReady)&&<p role="alert" className="shrink-0 px-3 py-2 text-xs text-warning">{accountNotice}</p>}
  {!chartFull&&activeMarket&&Object.values(providerBooks).some(b=>b.contractId===activeMarket.key&&b.nativeUnitAggregate)&&<p role="status" className="shrink-0 px-3 py-1 text-xs text-text-secondary">{compactMode?'Practice compact brackets · distant executable orders remain in account details. Drag TP/SL from the position; for multiple units each handle moves one contract.':'Native OCO groups · hold quantity and drag to split; type the number to move more. Release on the combined Merge preview to join a level. Multiple native amendments are sequential and verified individually. Chart exits cannot be cancelled from combined labels.'}</p>}
  {visible&&chartEnabled&&selectedKey&&(executionsFailed||importedChartExecutions?.status==='incomplete')&&<p role="status" className="shrink-0 px-3 py-1 text-xs text-warning">Chart execution history may be incomplete · {executionsFailed?'journal history refresh failed':'partial imported history'}.</p>}
  <div className={mobile?'rr-mobile-scroll':'contents'}>
  <TradingWorkspaceBody mobile={mobile} chart={<>
   {chartReady?<div className="relative flex flex-1 min-w-0 min-h-0" aria-busy={!gridReady}>
    <div inert={!gridReady} className={"relative flex flex-1 min-w-0 min-h-0"+(mobile?" flex-col":"")+(!gridReady?" opacity-0 pointer-events-none":"")}>
    <ChartGrid mobile={mobile} chartFull={chartFull} onToggleChartFull={mobile?toggleChartFull:undefined} statusInfo={fullStatusInfo} chartOptions={mobile?{open:liveSettingsOpen&&chartMenuReady,onClose:()=>setLiveSettingsOpen(false),onOpen:()=>setLiveSettingsOpen(true),developerTools,technical:technicalDetails}:undefined} compactLiveHeader={mobile} onLayoutPreferenceChange={mobile?schedulePreferenceSave:undefined} chartAlertSourceId={connectionId} chartAlertsVisible={visible&&gridReady&&!locked} key={connectionId+':'+chartRevision} onPracticeConfirmations={value=>setConfirmationState({connectionId,chartRevision,value})} liveMode hostStatus hostStatusAt={sessionClock} liveTrading={liveTrading} accountNotice={accountNotice} providerTradingHours={topstepTradingHours} ticker={primary.displaySymbol} executionMarket={primary} markets={chartData.markets} marketSeries={chartData.series} providerOverlays={providerBooks} practiceProviderMode={practiceEditable} chartMenuItems={chartMenuItems} onOrderModify={(p,k)=>chartAction('modify',p,k)} onOrderQuantityClick={(p,k)=>chartAction('quantity',p,k)} onOrderQuantityDrag={(p,k)=>chartAction('split',p,k)} onOrderCancel={(p,k)=>chartAction('cancel',p,k)} onOrderStopAdd={(p,k)=>chartAction('stopAdd',p,k)} onPositionClose={(p,k)=>chartAction('close',p,k)} onPositionModify={(p,k)=>chartAction('position',p,k)} providerExecutionHistory={providerExecutionHistory} providerExecutionScope={historyScope} providerExecutionDay={historyDay}
     captureRef={captureRef} drawingSnapshotRef={drawingSnapshotRef} drawingDiagnosticsRef={drawingDiagnosticsRef} dailyCandleDiagnosticsRef={dailyCandleDiagnosticsRef} holidayDiagnosticsRef={holidayDiagnosticsRef} dailySessionDiagnosticsRef={dailySessionDiagnosticsRef} chartLoadDiagnostics={chartLoadDiagnostics} restoreLayout={compatibleLiveLayout(layout,chartData.markets)} loadLiveSeries={symbol=>sourceRef.current?.load(symbol)} loadLiveHistory={(...args)=>sourceRef.current?.readHistoricalPage(...args)} loadRepresentativeArchive={symbol=>sourceRef.current?.readRepresentativeArchive(symbol)} onLiveSymbols={symbols=>sourceRef.current?.setVisible(symbols)} onMarketFocus={setChartFocus}
     fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={primary.availableTimeframes} baseCandles={chartData.series[primary.displaySymbol].candles} replayTime={Math.floor(Date.now()/1000)} spec={liveMarketSpec(primary.contract)} currentPrice={currentSeries?.price} onReady={setGridReady} onRestoreError={message=>{setGridReady(false);setLayoutError(message);}}/>
    </div>
    {chartFull&&practiceEnabled&&ticketMessage?<ChartNotice notice={ticketMessage} onClose={closeTicketMessage} onShowTicket={leaveChartFull}/>:<ChartNotice notice={practiceEnabled&&!chartFull?bracketNotice:null} onClose={closeBracketNotice}/>}
    {!gridReady&&<div className="absolute inset-0 z-40 flex items-center justify-center bg-bg-page p-6 text-center"><div role="status" className="space-y-2 text-sm text-text-secondary">{layoutError?<><p>{layoutError}</p><button type="button" className="underline" onClick={()=>setChartRevision(n=>n+1)}>Retry chart layout</button></>:<><div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent"/><p>{layout?"Restoring chart layout…":"Loading charts…"}</p></>}</div></div>}
   </div>:<>
    <div className="relative flex flex-1 min-w-0 min-h-0 items-center justify-center p-6 text-center"><div role="status" className="space-y-2">{chartLoading&&<div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent"/>}<p className="text-sm font-semibold text-text-secondary">{restoring?'Checking access…':locked?'Unlock Live':layoutError||chartStatus}</p>{!locked&&chartEnabled&&<button type="button" className="text-xs underline" onClick={()=>setChartRevision(n=>n+1)}>Retry charts</button>}</div></div>
   </>}
   {chartReady&&gridReady&&(layoutError||(layout&&!compatibleLiveLayout(layout,chartData.markets))||marketFaultText(chartStatus))&&<div role="status" className="shrink-0 border-t border-border px-3 py-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-warning">
    {marketFaultText(chartStatus)&&<><span>{marketFaultText(chartStatus)}</span>{isStreamingMode(transport)&&<button type="button" className="underline" onClick={()=>sourceRef.current?.reconnect?.()}>Reconnect charts</button>}</>}
    {layoutError&&<><span>{layoutError}</span><button type="button" className="underline" disabled={layoutSaving} onClick={()=>layoutLoaded?void saveLayout(true):setChartRevision(n=>n+1)}>Retry layout</button></>}
    {layout&&!compatibleLiveLayout(layout,chartData.markets)&&<><span>Saved layout contains unavailable contracts.</span><button type="button" className="underline" disabled={layoutSaving||!layoutLoaded} onClick={()=>void saveLayout(true,true)}>Replace saved layout</button></>}
   </div>}
  </>} sidebar={<>
   {practiceEnabled?<PracticeEntryTicket workspaceVisible={visible&&!locked} compactMode={compactMode} compactAvailable={practiceAccount&&activeMarket?.instrument==='MGC'} practiceAccount={practiceAccount} accountTypeLabel={typeName(account.tradingType??account.configuredType)} sizeLimit={todaysLimit} getAccounts={getAccounts} onCompactMode={toggleCompact} onCompactVerified={recordCompact} mobile={mobile} key={practiceKey} getPracticeFastView={getPracticeFastView} streamComparisonView={streamComparisonView} confirmationPreferences={confirmationState?.connectionId===connectionId&&confirmationState?.chartRevision===chartRevision?confirmationState.value:null} deviceAuth={deviceAuth} connectionId={connectionId} drawingSnapshotRef={drawingSnapshotRef} strategySelection={advisory.selection} onStrategyRecorded={selection=>onAdvisory(selected,{kind:'entry-recorded',selection})} actionRef={practiceActionRef} onAvailability={onPracticeAvailability} onBracketMode={setBracketMode} waitingPlans={waitingPlans} onWaitingPlans={setWaitingPlans} onBracketNotice={setBracketNotice} onTicketMessage={setTicketMessage} onTicketState={setTicketState} otherTidy={otherTidy} onQuantityPresets={setSplitPresets} onGestureSettled={onGestureSettled} refresh={refresh} accountAvailable={!!rows[0]?.available} staleSnapshot={stale} accountId={account.id} contractId={activeMarket.key} marketLabel={focused?.label} accountLabel={account.displayName??account.name} instrument={activeMarket.instrument} spec={spec} position={position} orders={orders} resizeEligible={resizeEligible} ready={ready} prepareEligible={prepareEligible} series={currentSeries}/>:<TradingOrderPanel readOnly phone={mobile} headerNote={account?.tradingType&&!account.tradingEnabled&&onTradingAccounts?<button type="button" className="text-sm underline text-accent" onClick={onTradingAccounts}>Turn on trading for this {typeName(account.tradingType)}</button>:null} marketLabel={account?focused?.label:undefined} orderType="market" orderPrice="" spec={spec} quantity={1} quantityPresets={[1,2,3,5,10]} presetDraft={[]} editingPresets={false} currentPrice={currentSeries?.price??0} historicalLoading compactPositions position={position} blocked={()=>true} closeDisabled changeOrderType={noop} setOrderPrice={noop} setError={noop} resetOrderPrice={noop} adjustQuantity={noop} setQuantity={noop} setPresetDraft={noop} setEditingPresets={noop} savePresets={noop} openPosition={noop} closeFromChart={noop} moveToBreakeven={noop}/>}
   {!practiceEnabled&&<OpenTradingPositions positions={positions} orders={orders} readOnly phone={mobile} available={!!account&&!!rows[0]?.available&&!!focused} staleSnapshot={stale} compactMarkDetails liveMarks/>}
   <ReplayRiskPanel phone={mobile} key={'risk:'+selectedKey} monitorOnly monitorReason={risk.reason} profile={advisory.profile} rows={risk.rows} ready={ready} canAssign={ready} onPause={noop} onAssign={profile=>onAdvisory(selected,{kind:'profile',profile})}/>
   <ReplayStrategyPanel phone={mobile} key={'strategy:'+selectedKey} monitorOnly recordPracticeEntries={practiceEnabled} selection={advisory.selection} canChange={ready} canEdit={ready} onPause={noop} onSelect={strategy=>onAdvisory(selected,{kind:'strategy',strategy})} onAnswer={(id,answer)=>onAdvisory(selected,{kind:'answer',id,answer})} onClear={()=>onAdvisory(selected,{kind:'clear'})}/>
   {practiceEnabled&&position&&advisory.selection.strategy&&<LiveManagementPanel key={JSON.stringify([connectionId,account.id,position.marketKey,position.providerId,advisory.selection.strategy.id,advisory.selection.strategy.version])} connectionId={connectionId} accountId={account.id} position={position} strategy={advisory.selection.strategy} anchors={snapshot?.managementAnchors} now={sessionClock} ready={ready}/>}
   <div className={mobile?'rr-mobile-stats':'contents'} data-rr-mobile-section="stats"><ReplayStatisticsPanel phone={mobile} key={'stats:'+selectedKey} monitorOnly period={historyScope} onPeriodChange={choosePeriod} liveRealized={risk.day===replayTradingDay(sessionClock/1000)?risk.net:null} liveTodayStats={risk.day===replayTradingDay(sessionClock/1000)?todayStats:null} liveJournalStats={journalStatistics} liveJournalStatus={journalStatisticsStatus} replayTime={sessionClock/1000}/></div>
  </>}/>
  <TradingWorkspaceHistory mobile={mobile} title={historyTitle}><div className="p-3 space-y-2">
   {/* The phone names the source only when old figures stay after a failed refresh. */}
   {(!mobile||historyError&&historyKnown)&&<div className="flex flex-wrap gap-2 justify-between items-center">
    <span className="text-xs text-text-secondary" title="This table shows stored executions; new trades appear here after import. Chart markers combine available imported history and recent provider executions, using the chart execution settings. Trading day rolls at 18:00 New York time.">{historyLabel}{history?.lastImportedAt?' · '+formatDateTimeEST(history.lastImportedAt):''}</span>
   </div>}
   <div aria-busy={historyPending} inert={historyRetained||historyError} className={'space-y-2'+(historyRetained||historyError?' opacity-60':'')}>
   {history?.status==='incomplete'&&<p role="status" className="text-xs text-warning">Some imported executions cannot be reconstructed safely.</p>}
   {historyKnown?<ReplayTradeHistory compact={mobile} key={selectedKey+':'+history.scope+':'+history.page} trades={trades} session={{id:selectedKey}} showMarket reviewEnabled={false} onProviderReview={trade=>setReviewSelection({key:historyKey,connectionId,accountId:account?.id,trade})} reviewDisabled={!historyCurrent||historyError||locked||!account} providerMode groupByTradingDate={history.scope!=='today'} currencyCode={account?.currencyCode??'USD'} providerPage={{page:history.page,total:history.total,onPage:page=>chooseHistory({page})}}/>:<p className="py-3 text-sm text-text-secondary">{historyLabel}</p>}
   {!!ungrouped.length&&<details className="border border-border rounded-md p-2"><summary className="cursor-pointer text-xs">Other executions · {history.otherTotal} (open, voided or unmatched)</summary>
    <div className="overflow-auto"><table className="w-full text-xs"><thead><tr>{['Time','Contract','Side','Qty','Price','Gross P/L','Fees','Commission','Order / trade ID','Status'].map(label=><th key={label} className={th}>{label}</th>)}</tr></thead><tbody>{ungrouped.map(t=><tr key={t.id} className={'border-t border-border '+(t.voided?'opacity-60':'')}><td className={td}>{formatDateTimeEST(t.creationTimestamp)}</td><td className={td} title={t.contractId}>{friendlyContract(t.contractId,chartData.markets)}</td><td className={td}>{t.side===0?'Buy':'Sell'}</td><td className={td}>{t.size}</td><td className={td}>{formatMarketPrice(t.price,marketDecimals(t.contractId,chartData.markets.find(m=>m.key===t.contractId)?.contract))}</td><td className={td}>{money(t.profitAndLoss,account?.currencyCode??'USD')}</td><td className={td}>{money(t.fees,account?.currencyCode??'USD')}</td><td className={td}>{money(t.commissions,account?.currencyCode??'USD')}</td><td className={td}>{t.orderId} / {t.id}</td><td className={td}>{t.voided?'Voided':'Ungrouped'}</td></tr>)}</tbody></table></div>
    {history.otherTotal>25&&<div className="flex items-center justify-end gap-2 text-xs text-text-secondary"><span>{history.otherPage*25+1}–{Math.min((history.otherPage+1)*25,history.otherTotal)} of {history.otherTotal}</span><button type="button" disabled={history.otherPage===0} className="rounded border border-border px-2 py-1 disabled:opacity-40" onClick={()=>chooseHistory({otherPage:history.otherPage-1})}>Previous</button><button type="button" disabled={(history.otherPage+1)*25>=history.otherTotal} className="rounded border border-border px-2 py-1 disabled:opacity-40" onClick={()=>chooseHistory({otherPage:history.otherPage+1})}>Next</button></div>}
   </details>}
   </div>
  </div>{reviewTrade&&<LiveTradeReview key={connectionId+':'+account.id+':'+reviewTrade.id} trade={reviewTrade} connectionId={connectionId} accountId={account.id} onSaved={()=>setHistoryRefresh(n=>n+1)} onClose={()=>setReviewSelection(null)}/>}</TradingWorkspaceHistory>
  </div>
  {liveSettingsOpen&&!chartMenuReady&&<ChartOptionsMenu key="live-options" desktop={!mobile} alerts={mobile&&!locked} chart={null} onClose={()=>setLiveSettingsOpen(false)} developerTools={developerTools} technical={technicalDetails}/>}
 </section>;
}
module.exports=LiveMirrorWorkspace;
