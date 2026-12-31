const React=require('react');
const {useState,useRef,useEffect,useMemo}=React;
const {authFetch}=require('../../helper');
const {PRESET_MAX,validPresets,choosePresets,loadTicketPreferences,saveTicketPreferences}=require('../../utils/orderTicketPreferences');
const {useConfirm,AppModal}=require('../shared/AppModal');
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const ReplayStatisticsPanel=require('../shared/ReplayStatisticsPanel');
const ReplayAccountPanel=require('../shared/ReplayAccountPanel');
const {TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory}=require('../shared/TradingWorkspaceLayout');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const CloseAllButton=require('../shared/CloseAllButton');
const PracticeExitRow=require('./PracticeExitRow');
const VirtualOrderEditor=require('./VirtualOrderEditor');
const {virtualGesture,lineRows}=require('../../utils/replayLiveBook');
const {practiceChartMenu}=require('../../utils/practiceChartMenu');
const {createOrderTaps,droppedTapText,TAP_EXPIRE_MS}=require('../../utils/orderTaps');
const {ticksFromField}=require('../../utils/practiceBracketTrading');
const ReplayTradeHistory=require('../shared/ReplayTradeHistory');
const ReplayTradeReview=require('../shared/ReplayTradeReview');
const ReplayRiskPanel=require('../shared/ReplayRiskPanel');
const ReplayRiskNotice=require('../shared/ReplayRiskNotice');
const ReplayStrategyPanel=require('../shared/ReplayStrategyPanel');
const ConcentrationControls=require('../shared/ConcentrationControls');
const {replayMarketSymbol}=require('../../utils/replayChartMarkets');
const {replayChartBucket}=require('../../utils/replayChartStep');
const {replayControlPresentation}=require('../../utils/replayControlPresentation');
const {practiceTimeLabel}=require('../../utils/replayPracticeMask');
const {replaySpeedAtPercent,replaySpeedPercent,restoreReplaySpeed,timeframeSeconds,clearReplayChartViewport,resetReplayChartLayout}=require('../../utils/historicalReplay');
const {createReplayRateMeter,replayRateLabel}=require('../../utils/replayRateMeter');
const {replayPerformance:perf}=require('../../utils/replayPerformance');
const {createReplayActionTrace,bookFacts,orderDraftFacts,briefError,traceExecutionChanges}=require('../../utils/replayActionTrace');
const {topstepTradingHours}=require('../../utils/liveSessionIndicators');
const ReplayDiagnosticsButton=require('../shared/ReplayDiagnosticsButton');
const {hasCurrentActionMark,hasShortActionGap,prepareReplayAction}=require('../../utils/replayActionAlignment');
const {advancePlaybackBatch,MAX_PLAYBACK_BATCH_FRAMES}=require('../../utils/replayPlaybackBatch');
const {loadPersistentMarketReplay,workspaceSnapshot,createCheckpointWriter,canNavigateBacktest,emptyNavigationState,canSkipIdleFrames,advanceIdleToClock}=require('../../utils/persistentMultiMarketWorkspace');
const {createTrail}=require('../../utils/trailingStop');
const {marketBook,trailMarketStops,cancelMarketReplayOrder,moveMarketReplayOrder,planMarketOrderExit,setMarketExitLine,placeMarketExitLine,multiMarketTotals}=require('../../utils/multiMarketReplay');
const {advanceLifecycleFrame,submitLifecycleOrder,closeLifecyclePosition,applyLifecycleLine,resizeLifecycleOrder,capitalFailed,capitalExhausted,propStatus}=require('../../utils/multiMarketLifecycle');
const {PropRulesCard}=require('../shared/PropRulesCard');
const {syncMarketRisk}=require('../../utils/multiMarketRisk');
const {workingOrders,validateQueuedOrderCapacity}=require('../../utils/replayOrderQueue');
const {increasesExposure,overrideRisk,riskNotice}=require('../../utils/personalRisk');
const {evaluateChecklist,setAnswer,makeEvidence}=require('../../../server/src/shared/strategy-checklist');
const {INSTRUMENT_SPECS,calculateTradePnl,seedReplayOrderPrice,replayBreakevenPrice}=require('../../utils/backtestingReplay');
const money=n=>(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const control='rounded-lg bg-bg-input border border-border px-3 py-1.5 text-sm disabled:opacity-40';
const fresh=hasCurrentActionMark;
const unsafe=state=>state.books.some(b=>b.position||workingOrders(b).length);
const context=(model,session)=>({profile:model.profile,session,events:model.risk.events,overridePending:model.overridePending});
const empty=[];
// Join has no price, and older saved sessions do not know it.
const savedTicket=t=>t.orderType==='join'?{...t,orderType:'market',orderPrice:''}:t;
const restoredExits=prefs=>{const v=prefs?.virtualExits;return v&&typeof v==='object'?{...v}:{};};
function exitLevels(exits,instrument){
 const v=exits?.[instrument],level=n=>Number.isSafeInteger(n)&&n>0?{ticks:n}:null;
 return v?{stop:level(v.stopTicks),target:level(v.targetTicks)}:null;
}
function PersistentMultiMarketWorkspace({session:givenSession,datasets,onExit,sessions=[],onSwitchSession,visible=true}){
 // An XFA payout taken here updates the rules the engine reads at once.
 const [propPayouts,setPropPayouts]=useState(null);
 useEffect(()=>setPropPayouts(null),[givenSession.id]);
 const session=useMemo(()=>propPayouts&&givenSession.prop?{...givenSession,prop:{...givenSession.prop,payouts:propPayouts}}:givenSession,[givenSession,propPayouts]);
 const askConfirm=useConfirm(),saved=session.checkpoint;
 const actionTraceRef=useRef(null);if(!actionTraceRef.current)actionTraceRef.current=createReplayActionTrace();
 const actionTrace=actionTraceRef.current,actionSequence=useRef(0);
 const workspaceRef=useRef(null),[fullscreen,setFullscreen]=useState(false),[savingExit,setSavingExit]=useState(false);
 useEffect(()=>{
  const update=()=>setFullscreen(document.fullscreenElement===workspaceRef.current);
  document.addEventListener('fullscreenchange',update);
  return()=>document.removeEventListener('fullscreenchange',update);
 },[]);
 const leaveFullscreen=async()=>{if(document.fullscreenElement===workspaceRef.current)try{await document.exitFullscreen();}catch{}};
 const toggleFullscreen=async()=>{try{if(document.fullscreenElement===workspaceRef.current)await document.exitFullscreen();else await workspaceRef.current.requestFullscreen();}catch{setError('Fullscreen is not available in this browser.');}};
 const [model,setModel]=useState(null),modelRef=useRef(null);
 const [propNotice,setPropNotice]=useState(null),[payoutDraft,setPayoutDraft]=useState(null),[payoutBusy,setPayoutBusy]=useState(false),[payoutError,setPayoutError]=useState('');
 const [loadError,setLoadError]=useState(''),[loadRevision,setLoadRevision]=useState(0),[chartReady,setChartReady]=useState(false),chartReadyRef=useRef(false);
 const [jumpRevision,setJumpRevision]=useState(0),[chartGeneration,setChartGeneration]=useState(0),[seekDraft,setSeekDraft]=useState(null),seekDraftRef=useRef(null);
 const [goingTo,setGoingTo]=useState(false),stopGoTo=useRef(false),navigating=useRef(false),alignmentRequest=useRef(0);
 const [playing,setPlaying]=useState(false),playingRef=useRef(false),[busy,setBusy]=useState(false),lock=useRef(null),closing=useRef(false),mounted=useRef(false);
 const [measuredRate,setMeasuredRate]=useState(null);
 const [error,setError]=useState(''),[saveError,setSaveError]=useState(''),[notice,setNotice]=useState(null),noticeRef=useRef(null);
 const [review,setReview]=useState(null),[reviewRefresh,setReviewRefresh]=useState(0),[editingPresets,setEditingPresets]=useState(false),[presetDraft,setPresetDraft]=useState(['1','2','3','5','10']);
 const [savingPresets,setSavingPresets]=useState(false),presetSaveRef=useRef(false);
 const [armed,setArmed]=useState(false),armedRef=useRef(false);
 const drawingSnapshotRef=useRef(null),drawingQueue=useRef(null);
 if(!drawingQueue.current)drawingQueue.current=require('../../utils/reviewDrawingSnapshots').createDrawingSnapshotQueue();
 const captureRef=useRef(null),activeViewRef=useRef(null),chartPendingRef=useRef(null),concentrationRef=useRef(null),observations=useRef(new Map());
 const url='/api/backtesting/replay-sessions/'+encodeURIComponent(session.id);
 const writer=useRef(null);
 if(!writer.current)writer.current=createCheckpointWriter(session.revision,payload=>authFetch(url+'/checkpoint',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}));
 // Explicit diagnostic capture, scoped to this mounted workspace. Nothing runs unless started.
 useEffect(()=>{
  const api={start:()=>{const m=modelRef.current;if(!m)throw Error('Open a loaded replay workspace first.');
   perf.start({requestedSpeed:m.ticket.speed,marketCount:m.state.books.length,sourceIntervalsSeconds:m.state.books.map(b=>b.intervalSeconds),openPositions:m.state.books.filter(b=>b.position).length,workingOrders:m.state.books.reduce((n,b)=>n+workingOrders(b).length,0),completedTrades:m.state.trades.length});
   return 'Replay performance capture started';},report:perf.report,stop:perf.stop};
  window.rrReplayPerformance=api;
  return()=>{if(window.rrReplayPerformance===api){perf.stop();delete window.rrReplayPerformance;}};
 },[]);
 const setPlay=value=>{if(playingRef.current!==value)actionTrace.record(value?'replay.play':'replay.pause',{clock:modelRef.current?.state.clock,speed:modelRef.current?.ticket.speed});if(value)alignmentRequest.current++;playingRef.current=value;setPlaying(value);};
 const visibleRef=useRef(visible);
 React.useLayoutEffect(()=>{
  visibleRef.current=visible;
  if(!visible){alignmentRequest.current++;stopGoTo.current=true;seekDraftRef.current=null;setSeekDraft(null);setPlay(false);void leaveFullscreen();}
 },[visible]);
 const arm=value=>{armedRef.current=value;setArmed(value);};
 const commit=next=>{modelRef.current=next;if(mounted.current)setModel(next);};
 const patch=changes=>{if(modelRef.current)commit({...modelRef.current,...changes});};
 const [exitDraft,setDraft]=useState(null);
 const setExitDraft=draft=>{
  setDraft(draft);
  const stopTicks=ticksFromField(draft.stop),targetTicks=ticksFromField(draft.target),m=modelRef.current;
  if(m&&stopTicks!==undefined&&targetTicks!==undefined)patch({exits:{...m.exits,[draft.instrument]:{stopTicks,targetTicks}}});
 };
 const updateTicket=changes=>{const m=modelRef.current;if(m&&!lock.current)patch({ticket:{...m.ticket,...changes}});};
 const setReady=ready=>{if(chartReadyRef.current!==ready)actionTrace.record('workspace.chartReady',{ready,clock:modelRef.current?.state.clock});chartReadyRef.current=ready;setChartReady(ready);};
 const readyNow=(m=modelRef.current)=>!!m&&chartReadyRef.current&&!writer.current.conflict&&!chartPendingRef.current?.('clock',m.state.clock);
 const done=m=>m.state.clock===m.loaded.merged.endClock||capitalExhausted(m.state,session);
 // Capture readiness at the actual attempt, including transient playback,
 // history synchronization and mutation-lock conditions.
 const actionContext=(key,m=modelRef.current)=>{
  const state=m?.state,b=state?marketBook(state,key):null;
  return {clock:state?.clock,activeKey:m?.activeKey,key,playing:playingRef.current,locked:!!lock.current,closing:closing.current,
   chartReady:chartReadyRef.current,chartPending:state?!!chartPendingRef.current?.('clock',state.clock):null,
   revision:writer.current.revision,conflict:writer.current.conflict,fresh:state?fresh(state,b):false,
   ended:!!m?.endedMarkets.includes(key),selectionDirty:!!m?.selectionDirty,overridePending:!!m?.overridePending,
   riskLocked:!!m?.risk.rows.some(row=>row.locked),noticePause:!!noticeRef.current?.pause,book:bookFacts(b)};
 };
 const traceAction=(event,key,details={})=>{try{actionTrace.record(event,{...actionContext(key),...details});}catch{}};
 const getDebugReport=()=>{
  const m=modelRef.current;
  return actionTrace.report({mode:session.mode,checkpointVersion:session.checkpoint?.version??null,engine:'shared-V3',masked:!!session.mask?.hideDates,clock:m?.state.clock,speed:m?.ticket.speed,
   ...actionContext(m?.activeKey),books:m?.state.books.map(bookFacts),closedTrades:m?.state.trades.length});
 };
 const maySeek=m=>!!m&&!done(m)&&!m.selectionDirty&&!m.overridePending&&!m.unavailable&&!noticeRef.current?.pause&&canNavigateBacktest(session,m.state,m.risk.events,m.management);
 const mayRestart=m=>!!m&&session.mode==='backtest'&&!capitalFailed(m.state,session)&&!done(m)&&!m.unavailable&&!m.selectionDirty&&!m.overridePending;
 useEffect(()=>{
  mounted.current=true;const controller=new AbortController();
  actionTrace.record('workspace.load',{mode:session.mode,checkpointVersion:saved?.version??null,revision:session.revision});
  setLoadError('');setReady(false);setPlay(false);
  const prefsPromise=loadTicketPreferences(authFetch).catch(()=>null);
  loadPersistentMarketReplay(datasets,session,authFetch,controller.signal).then(async result=>{
   const prefs=await prefsPromise;
   if(controller.signal.aborted)return;
   const source=result.restoreLayout,cell=source?.cells?.[source.active??0];
   const market=result.markets.find(m=>replayMarketSymbol(m)===cell?.symbol)||result.markets[0];
   const sameStrategy=saved?.strategyChecklist?.strategyId===session.selectedStrategy?.id&&saved?.strategyChecklist?.version===session.selectedStrategy?.version;
   commit({loaded:result,state:result.state,cursor:result.cursor,risk:result.risk,endedMarkets:result.endedMarkets,activeKey:market.key,profile:session.riskProfile,
    selection:{strategy:session.selectedStrategy??null,policy:session.strategyPolicy??'fixed',answers:sameStrategy?saved?.strategyChecklist?.answers??[]:[]},
    unavailable:!!session.strategySelectionUnavailable,selectionDirty:!!session.strategyVersionChanged,
    overridePending:false,management:saved?.managementObservations??[],
    exits:restoredExits(prefs),ticket:{speed:restoreReplaySpeed(saved||session.priorSetup,timeframeSeconds(session.priorSetup?.timeframe||market.baseTimeframe)),quantity:saved?.quantity??session.priorSetup?.quantity??1,quantityPresets:choosePresets(prefs,saved?.quantityPresets??session.priorSetup?.quantityPresets),orderType:saved?.orderType??'market',orderPrice:saved?.orderPrice??''}});
  }).catch(e=>{if(!controller.signal.aborted){actionTrace.record('workspace.loadError',{error:briefError(e)});setLoadError(e.message||'Unable to load historical replay.');}});
  return()=>{mounted.current=false;controller.abort();playingRef.current=false;};
 },[session.id,loadRevision]);
 useEffect(()=>{
  const warn=e=>{if(modelRef.current){e.preventDefault();e.returnValue='';}};
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[]);
 // A single asynchronous mutation lock covers execution, capture and saving.
 // A busy operation is never allowed to commit into a different session.
 const exclusive=async(fn,visible=true)=>{
  if(lock.current)throw Error('Replay is busy. Retry when the current operation finishes.');
  let release;
  const token={done:new Promise(resolve=>{release=resolve;})};lock.current=token;if(visible)setBusy(true);
  try{return await fn();}finally{if(lock.current===token){lock.current=null;release();if(visible&&mounted.current)setBusy(false);}}
 };
 const command=async(fn,diagnostic=null)=>{try{if(!visibleRef.current||closing.current)throw Error('Replay is paused or saving and exiting.');return await exclusive(fn);}catch(e){traceAction('workspace.commandRejected',diagnostic?.key??modelRef.current?.activeKey,{attemptId:diagnostic?.attemptId,error:briefError(e)});if(mounted.current)setError(e.message);return false;}};
 const collect=(before,after)=>{
  // Replay frames usually only update market prices. Inspect the open
  // books and newly appended completed trades, never the full history.
  try{drawingQueue.current.collectTransition(before,after,drawingSnapshotRef.current);}catch{/* Optional evidence must not interfere with execution. */}
  try{traceExecutionChanges(actionTrace,before,after);}catch{}
  const prior=new Set([...before.trades,...before.books.flatMap(b=>b.position?[b.position]:[])].map(t=>t.id));
  const closed=new Set(before.trades.map(t=>t.id));
  const observe=(id,phase)=>{const sample=concentrationRef.current?.observe(id,phase);if(sample)observations.current.set(id+':'+phase,sample);};
  for(const p of after.books.flatMap(b=>b.position?[b.position]:[]))if(!prior.has(p.id))observe(p.id,'entry');
  for(const t of after.trades)if(!closed.has(t.id)){if(!prior.has(t.id))observe(t.id,'entry');observe(t.id,'exit');}
 };
 const apply=(m,result,extra={})=>{
  if(result.state){
   collect(m.state,result.state);
   const risk=result.risk??m.risk;
   const nextNotice=riskNotice(m.profile,m.risk.events,risk,noticeRef.current);
   noticeRef.current=nextNotice;setNotice(nextNotice);
   const next={...modelRef.current,state:result.state,risk,cursor:result.cursor??m.cursor,endedMarkets:result.endedMarkets??m.endedMarkets,...extra};
   commit(next);
   if(nextNotice?.pause||done(next))setPlay(false);
  }
  if(result.error){traceAction('workspace.executionRejected',m.activeKey,{error:briefError(result.error)});setError(result.error);return false;}
  const problem=result.outcomes?.find(o=>o.error);if(problem)traceAction('workspace.executionRejected',problem.marketKey??m.activeKey,{error:briefError(problem.error)});setError(problem?.error??'');return true;
 };
 const saveInside=async(explicit=false)=>{
  if(!modelRef.current||!chartReadyRef.current)throw Error('Historical charts are not ready to save.');
  if(explicit)await chartPendingRef.current?.('wait');
  if(!visibleRef.current)throw Error('Return to Virtual Trading to finish saving the chart layout.');
  const m=modelRef.current;
  if(!readyNow(m))throw Error('Wait for the historical charts to synchronize before saving.');
  const layout=captureRef.current?.();
  if(!layout)throw Error('Chart layout is not ready.');
  const payload=workspaceSnapshot({state:m.state,cursor:m.cursor,session,layout,ticket:savedTicket(m.ticket),riskEvents:m.risk.events,selection:m.selection,unavailable:m.unavailable,management:m.management});
  const samples=[...observations.current.entries()],drawingSnapshots=drawingQueue.current.batch();
  try{
   const result=await writer.current.save(payload,samples.map(([,v])=>v),drawingSnapshots);
   drawingQueue.current.acknowledge(drawingSnapshots);
   for(const [key,value] of samples)if(observations.current.get(key)===value)observations.current.delete(key);
   patch({overridePending:false,selectionDirty:false});
   setSaveError(result.concentrationIgnored||result.drawingSnapshotsIgnored||drawingQueue.current.omitted?'Session saved, but some optional review evidence could not be recorded.':'');return true;
  }catch(e){actionTrace.record('workspace.saveRejected',{clock:m.state.clock,revision:writer.current.revision,conflict:writer.current.conflict,error:briefError(e)});setSaveError(e.message);if(writer.current.conflict)setPlay(false);throw e;}
 };
 const save=async(explicit=false)=>{if(lock.current)return false;const timing=perf.begin();try{return await exclusive(()=>saveInside(explicit),explicit);}catch(e){if(explicit||writer.current.conflict)setSaveError(e.message);return false;}finally{perf.end(timing,'checkpointSave');}};
 const saveRef=useRef(save);saveRef.current=save;
 useEffect(()=>{const timer=setInterval(()=>{if(visibleRef.current&&!closing.current&&readyNow()&&!lock.current)void saveRef.current(false);},5000);return()=>clearInterval(timer);},[]);
 const exit=async()=>{
  if(closing.current)return;
  closing.current=true;stopGoTo.current=true;setSavingExit(true);setPlay(false);
  try{
   if(lock.current)await lock.current.done;
   if(!modelRef.current||!chartReadyRef.current||writer.current.conflict){
    if(await askConfirm({title:'Close without saving?',message:'Any changes since the last successful save will be lost. Previously saved trades remain intact.',confirmLabel:'Close without saving',danger:true})){await leaveFullscreen();onExit();}
    return;
   }
   if(await save(true)){await leaveFullscreen();onExit();}
  }finally{closing.current=false;if(mounted.current)setSavingExit(false);}
 };
 // Gate only at the published chart clock. Intermediate execution frames
 // remain local under the existing mutation lock until the batch finishes.
 const tickRef=useRef(null);
 tickRef.current=async budget=>{
  perf.count('tickAttempts');
  if(!visibleRef.current||closing.current||lock.current||!playingRef.current){perf.count('lockOrPauseBlocked');return 0;}
  const initial=modelRef.current;
  if(!readyNow(initial)){perf.count(initial&&chartReadyRef.current&&!writer.current.conflict?'chartBlocked':'notReady');return 0;}
  if(done(initial)||initial.selectionDirty||initial.overridePending||noticeRef.current?.pause){perf.count('policyOrEndBlocked');return 0;}
  try{return await exclusive(async()=>{
   const batch=await advancePlaybackBatch(initial,budget,session,{
    notice:noticeRef.current,
    canContinue:()=>mounted.current&&visibleRef.current&&!closing.current&&playingRef.current&&modelRef.current===initial&&readyNow(initial),
    onFrame:(before,after)=>{if(mounted.current)collect(before,after);},
    afterFrame:state=>trailFrameRef.current?.(state),
   });
   if(!mounted.current||modelRef.current?.loaded!==initial.loaded)return 0;
   if(batch.frames){
    const timing=perf.begin();
    const next=batch.model;
    noticeRef.current=batch.notice;setNotice(batch.notice);
    // Retain an intervening focus/ticket change; execution remains locked.
    commit({...modelRef.current,state:next.state,cursor:next.cursor,risk:next.risk,endedMarkets:next.endedMarkets});
    perf.end(timing,'applyAndPublish');
    perf.count('publishedBatches');perf.count('frames',batch.frames);perf.count('marketSeconds',batch.cost);
   }
   if(batch.frames===MAX_PLAYBACK_BATCH_FRAMES)perf.count('batchLimitReached');
   if(batch.timeLimited)perf.count('batchTimeLimitReached');
   if(batch.waiting)perf.count('budgetOrPauseBlocked');
   if(batch.error)traceAction('replay.batchError',initial.activeKey,{error:briefError(batch.error)});
   if(batch.error||batch.frames)setError(batch.error);
   if(batch.fatal||batch.finished||batch.notice?.pause)setPlay(false);
   return batch.cost;
  },false);}catch(e){setError(e.message);setPlay(false);return 0;}
 };
 useEffect(()=>{
  if(!playing)return;
  let alive=true,previous=performance.now(),carry=0,timer,waitTiming=null;
  const meter=createReplayRateMeter(previous,modelRef.current?.ticket.speed??60);
  const resetMeter=()=>meter.reset(performance.now(),modelRef.current?.ticket.speed??60);
  document.addEventListener('visibilitychange',resetMeter);
  const loop=async()=>{
   if(!alive||!playingRef.current)return;
   perf.end(waitTiming,'schedulerWait');
   const loopTiming=perf.begin();
   perf.count('loops');
   const now=performance.now(),speed=modelRef.current?.ticket.speed??60;
   carry=Math.min(1200,carry+Math.min(250,now-previous)*speed/1000);previous=now;
   const advanced=await tickRef.current(carry);
   carry-=advanced;
   if(alive&&playingRef.current){
    const currentSpeed=modelRef.current?.ticket.speed??60;
    if(document.hidden||currentSpeed!==speed)resetMeter();
    else{const sample=meter.observe(performance.now(),speed,advanced);if(sample)setMeasuredRate(sample);}
    perf.end(loopTiming,'loop');waitTiming=perf.begin();
    timer=setTimeout(loop,25);
   }else perf.end(loopTiming,'loop');
  };void loop();return()=>{alive=false;clearTimeout(timer);document.removeEventListener('visibilitychange',resetMeter);};
 },[playing]);
 const togglePlay=()=>{if(playingRef.current){setPlay(false);void alignPausedMarket();return;}const m=modelRef.current;if(!readyNow(m)||lock.current||done(m)||m.overridePending||m.selectionDirty||noticeRef.current?.pause)return;concentrationRef.current?.resume();setPlay(true);};
 const selectedStepClock=(m,direction)=>{
  const view=activeViewRef.current?.(),market=m.loaded.markets.find(x=>x.key===view?.key);
  if(!market){
   // Context charts cannot drive an unrelated source's execution steps.
   const execution=m.loaded.markets.find(x=>x.key===m.activeKey);
   if(!execution)throw Error('Select an execution chart first.');
   return m.loaded.merged.displayedStepClock(m.cursor,execution.key,direction,replayChartBucket({timeframe:execution.baseTimeframe},execution.baseTimeframe));
  }
  return m.loaded.merged.displayedStepClock(m.cursor,market.key,direction,replayChartBucket(view,market.baseTimeframe));
 };
 const changeFocus=key=>{
  const m=modelRef.current;if(!m||navigating.current||!m.loaded.markets.some(x=>x.key===key)||key===m.activeKey)return;
  // A changed focus clears the context-specific draft and assessment.
  // In-flight submissions verify the exact captured model before committing.
  arm(false);
  // Order type and contracts are kept per market, as in Live.
  const {quantity,orderType}=m.ticket,drafts={...m.drafts,[m.activeKey]:{quantity,orderType}},kept=drafts[key]??{quantity,orderType:'market'};
  const book=marketBook(m.state,key),price=['market','join'].includes(kept.orderType)?'':seedReplayOrderPrice(kept.orderType,book.lastBar?.close||0,INSTRUMENT_SPECS[book.instrument]);
  commit({...m,activeKey:key,drafts,ticket:{...m.ticket,...kept,orderPrice:price},selection:{...m.selection,answers:[]}});
  if(!playingRef.current&&chartReadyRef.current)void alignPausedMarket(key);
 };
 // Save the old cut before a revision-checked navigation; do not show
 // the new execution state until its checkpoint has been accepted.
 const navigateInside=async(action,target,scroll=true)=>{
  let m=modelRef.current;
  if(!readyNow(m)||(action==='seek'?!maySeek(m):!mayRestart(m)))throw Error('Replay navigation is not available.');
  await saveInside(true);
  m=modelRef.current;
  if(!readyNow(m)||(action==='seek'?!maySeek(m):!mayRestart(m)))throw Error('Replay navigation context changed.');
  const next=await emptyNavigationState(m.loaded,m.state,target,session,m.profile,action);
  if(action==='seek'&&next.state.clock===m.state.clock)return true;
  const oldLayout=captureRef.current?.();
  if(!oldLayout)throw Error('Chart layout is not ready.');
  const restart=action==='restart',layout=restart?resetReplayChartLayout(oldLayout):scroll?clearReplayChartViewport(oldLayout):oldLayout;
  const selection=restart?{...m.selection,answers:[]}:m.selection;
  const ticket=restart?{...m.ticket,orderType:'market',orderPrice:''}:m.ticket;
  const management=restart?[]:m.management;
  const payload=workspaceSnapshot({state:next.state,cursor:next.cursor,session,layout,ticket:savedTicket(ticket),riskEvents:next.risk.events,selection,unavailable:m.unavailable,management});
  await writer.current.save({...payload,navigation:action});
  if(!mounted.current)return false;
  arm(false);setSaveError('');setError('');
  if(restart){
   observations.current.clear();drawingQueue.current.clear();noticeRef.current=null;setNotice(null);setReview(null);setReviewRefresh(n=>n+1);
   setReady(false);setChartGeneration(n=>n+1);
  }else if(scroll)setJumpRevision(n=>n+1);
  commit({...modelRef.current,...next,selection,ticket,management,loaded:restart?{...m.loaded,restoreLayout:layout,freshLayout:false}:m.loaded});
  return true;
 };
 const navigate=async(action,target,{snap=false}={})=>{
  alignmentRequest.current++;setPlay(false);
  if(lock.current)await lock.current.done;
  return command(async()=>{navigating.current=true;try{
   const m=modelRef.current;
   if(snap&&action==='seek'&&maySeek(m)&&target!==m.loaded.merged.endClock){
    target=await m.loaded.merged.nearbyTradeableClock(m.activeKey,target)??target;
   }
   return await navigateInside(action,target);
  }finally{navigating.current=false;}});
 };
 const jumpStart=async()=>{
  setPlay(false);
  const m=modelRef.current;if(!maySeek(m))return;
  if(await askConfirm({title:'Jump to beginning?',message:'All charts will return to the first common completed frame.',confirmLabel:'Jump to beginning'}))await navigate('seek',m.loaded.merged.firstClock);
 };
 const previous=async()=>{
  alignmentRequest.current++;setPlay(false);
  if(lock.current)await lock.current.done;
  return command(async()=>{
   navigating.current=true;
   try{
    const m=modelRef.current;
    if(!readyNow(m)||!maySeek(m)||m.state.clock<=m.loaded.merged.firstClock)return false;
    const target=await selectedStepClock(m,'previous');
    return await navigateInside('seek',target,false);
   }finally{navigating.current=false;}
  });
 };
 const restart=async()=>{
  setPlay(false);
  const m=modelRef.current;if(!mayRestart(m))return;
  if(await askConfirm({title:'Restart replay session?',message:'This permanently clears simulated trades, open positions, working orders and trade reviews for this session, and restores the starting balance. Chart drawings are cleared; layout and indicators are kept.',danger:true,confirmLabel:'Restart session'}))await navigate('restart',m.loaded.merged.firstClock);
 };
 // Execute every intervening frame locally, then publish ONE new model
 // and chart clock. A yield permits cancellation but cannot render partial
 // jumps or expose future prices to the current chart.
 const advanceToClock=async(m,target,jump)=>{
  let count=0,lastError='';
  // No orders, positions or enabled risk rules means no intermediate
  // execution can occur. Use the same verified indexed cut as the slider.
  if(canSkipIdleFrames(m.state,session,m.profile,m.overridePending)){
   try{
    const r=await advanceIdleToClock(m.loaded,m.state,target,session,m.profile,m.risk.events,m.overridePending);
    if(!stopGoTo.current&&!closing.current)m={...m,state:r.state,cursor:r.cursor,risk:r.risk,endedMarkets:r.endedMarkets};
   }catch(e){lastError=e.message;}
  }else while(m.state.clock<target&&!done(m)&&!stopGoTo.current&&!closing.current&&mounted.current&&!noticeRef.current?.pause){
   let r;
   try{r=await advanceLifecycleFrame(m.loaded.merged,m.state,m.cursor,context(m,session));}
   catch(e){lastError=e.message;break;}
   if(r.error){lastError=r.error;break;}
   collect(m.state,r.state);
   noticeRef.current=riskNotice(m.profile,m.risk.events,r.risk,noticeRef.current);
   m={...m,state:r.state,cursor:r.cursor,risk:r.risk,endedMarkets:r.endedMarkets};
   const problem=r.outcomes?.find(o=>o.error);if(problem){lastError=problem.error;break;}
   if(++count%100===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(!mounted.current)return false;
  commit({...modelRef.current,state:m.state,cursor:m.cursor,risk:m.risk,endedMarkets:m.endedMarkets});
  if(jump)setJumpRevision(n=>n+1);
  setNotice(noticeRef.current);setError(lastError);
  return !lastError;
 };
 // Manual pauses and market changes may advance a few seconds to the
 // selected source's next completed candle. Never rewind implicitly.
 // Wait for any in-flight playback tick and the chart synchronization
 // before taking the existing mutation lock. Risk pauses/errors are not
 // routed here. New explicit navigation/play invalidates this request.
 const alignPausedMarket=async(expectedKey)=>{
  const request=++alignmentRequest.current;
  const valid=()=>mounted.current&&visibleRef.current&&!closing.current&&!playingRef.current&&alignmentRequest.current===request;
  if(lock.current)await lock.current.done;
  if(!valid())return;
  // Let the final playback render / symbol change reach the chart host.
  await new Promise(resolve=>requestAnimationFrame(resolve));
  if(!valid())return;
  if(lock.current)await lock.current.done;
  if(!valid())return;
  const initial=modelRef.current;
  if(!initial||expectedKey&&initial.activeKey!==expectedKey||!chartReadyRef.current||writer.current.conflict||done(initial)||initial.selectionDirty||initial.overridePending||noticeRef.current?.pause||fresh(initial.state,marketBook(initial.state,initial.activeKey))||initial.endedMarkets.includes(initial.activeKey))return;
  return command(async()=>{
   navigating.current=true;
   try{
    await chartPendingRef.current?.('wait');
    const m=modelRef.current;
    if(!valid()||!readyNow(m)||m.activeKey!==initial.activeKey||done(m)||m.selectionDirty||m.overridePending||noticeRef.current?.pause||fresh(m.state,marketBook(m.state,m.activeKey))||m.endedMarkets.includes(m.activeKey))return false;
    const target=await m.loaded.merged.nearbyTradeableClock(m.activeKey,m.state.clock,{forwardOnly:true});
    if(!valid()||target===null||target<=m.state.clock)return false;
    stopGoTo.current=false;
    // Forward adjustment uses the exact normal execution path, including
    // pending orders and risk notices, or the proven idle fast path.
    return await advanceToClock(m,target,false);
   }finally{navigating.current=false;}
  });
 };
 const next=async()=>{
  alignmentRequest.current++;setPlay(false);
  if(lock.current)await lock.current.done;
  return command(async()=>{
   const m=modelRef.current;
   if(!readyNow(m)||done(m)||m.selectionDirty||m.overridePending||noticeRef.current?.pause)return false;
   concentrationRef.current?.resume();
   stopGoTo.current=false;navigating.current=true;
   try{return await advanceToClock(m,await selectedStepClock(m,'next'),false);}
   finally{navigating.current=false;}
  });
 };
 const goTo=async option=>{
  alignmentRequest.current++;setPlay(false);
  if(lock.current)await lock.current.done;
  return command(async()=>{
   const m=modelRef.current;
   if(!readyNow(m)||done(m)||m.selectionDirty||m.overridePending||noticeRef.current?.pause)throw Error('Replay is not ready for Go to.');
   stopGoTo.current=false;navigating.current=true;setGoingTo(true);
   try{
    const target=await m.loaded.merged.nextScheduledClock(m.cursor,m.activeKey,option);
    if(target==null)throw Error('No matching scheduled occurrence in the remaining historical data.');
    if(stopGoTo.current||closing.current)return false;
    if(maySeek(m))return await navigateInside('seek',target);
    return await advanceToClock(m,target,true);
   }finally{navigating.current=false;setGoingTo(false);}
  });
 };
 const finishSeek=async()=>{
  const target=seekDraftRef.current;seekDraftRef.current=null;
  if(target==null)return;
  try{await navigate('seek',target,{snap:true});}finally{setSeekDraft(null);}
 };
 const canAct=(key,m=modelRef.current)=>readyNow(m)&&!done(m)&&!capitalFailed(m.state,session)&&fresh(m.state,marketBook(m.state,key))&&!m.endedMarkets.includes(key);
 // The menu may be built from a briefly lagging displayed mark, but a
 // price-sensitive action must first acquire a verified current mark.
 const canRequest=(key,m=modelRef.current)=>visibleRef.current&&readyNow(m)&&!done(m)&&!capitalFailed(m.state,session)&&!m.endedMarkets.includes(key)&&(fresh(m.state,marketBook(m.state,key))||(playingRef.current&&hasShortActionGap(m.state,marketBook(m.state,key))));
 const prepareAction=async(key,initial,attemptId)=>{
  const request=alignmentRequest.current;
  const valid=()=>mounted.current&&!closing.current&&alignmentRequest.current===request&&!noticeRef.current?.pause&&modelRef.current?.loaded===initial?.loaded&&modelRef.current?.activeKey===initial?.activeKey;
  if(!initial||!readyNow(initial)||done(initial)||initial.endedMarkets.includes(key))throw Error('Wait for a current completed candle and synchronized charts.');
  return prepareReplayAction(initial,key,{
   playing:playingRef.current,valid,readModel:()=>modelRef.current,canAct:m=>canAct(key,m),
   onAlignment:details=>traceAction('workspace.actionAlignment',key,{attemptId,...details}),
   advance:async(m,target)=>{
    stopGoTo.current=false;navigating.current=true;
    try{
     const ok=await advanceToClock(m,target,false);
     if(noticeRef.current?.pause||done(modelRef.current))setPlay(false);
     return ok;
    }finally{navigating.current=false;}
   },
   waitForCharts:async()=>{
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if(valid())await chartPendingRef.current?.('wait');
   },
  });
 };
 const addingBlocked=(m,direction,key)=>increasesExposure(marketBook(m.state,key)?.position,direction)&&(m.overridePending||m.selectionDirty||noticeRef.current?.pause||m.risk.rows.some(r=>r.locked)||m.unavailable||(m.selection.strategy?.definition.enforcement==='lock'&&!evaluateChecklist(m.selection.strategy.definition,m.selection.answers).eligible&&!armedRef.current));
 const submit=async(key,wish,options={})=>{
  let draft=wish;
  const captured=modelRef.current;
  const attemptId=++actionSequence.current;
  traceAction('order.submitAttempt',key,{attemptId,draft:orderDraftFacts(draft),fromChart:!!options.fromChart});
  const accepted=await command(async()=>{
   let m=modelRef.current;
   if(m!==captured||!canRequest(key,m))throw Error('Wait for the current market candle and synchronized charts.');
   if(m.selectionDirty||m.overridePending)throw Error('Save the current strategy or risk decision before placing orders.');
   if(addingBlocked(m,draft.direction,key))throw Error('New exposure is restricted by your current risk or strategy rules.');
   if(!canAct(key,m))m=await prepareAction(key,m,attemptId);
   if(m.selectionDirty||m.overridePending||addingBlocked(m,draft.direction,key))throw Error('New exposure or order submission is restricted by your current risk or strategy rules.');
   const b=marketBook(m.state,key),adds=increasesExposure(b.position,draft.direction),selection=m.selection;
   // Recorded data has no bid and ask: one tick from the last price stands
   // in for them.
   if(draft.type==='join')draft={...draft,type:'limit',price:b.lastBar.close+(draft.direction==='long'?-1:1)*INSTRUMENT_SPECS[b.instrument].tickSize};
   // A limit or stop against the position is one of its TP or SL lines.
   if(b.position&&!adds&&draft.type!=='market')return apply(m,applyLifecycleLine(m.state,s=>placeMarketExitLine(s,key,{type:draft.type,price:Number(draft.price),quantity:draft.quantity}),context(m,session)));
   let acknowledged=false;
   if(adds&&selection.strategy){
    const assessment=evaluateChecklist(selection.strategy.definition,selection.answers),mode=selection.strategy.definition.enforcement;
    if(!assessment.eligible&&mode!=='off'){
     arm(false);setPlay(false);
     acknowledged=await askConfirm({title:mode==='lock'?'Override strategy for this order?':'Strategy entry warning',message:'Your selected checklist requirements are not met. Continuing records the original answers and acknowledgement. Personal risk limits still apply.',confirmLabel:'Continue and submit'});
     if(!acknowledged){traceAction('order.strategyDeclined',key,{attemptId});return false;}
     if(modelRef.current!==m||!canAct(key,m))throw Error('Order context changed. Review the current setup and submit again.');
    }
   }
   concentrationRef.current?.resume();
   const evidence=adds?makeEvidence(selection.strategy,selection.answers,'replay-'+(m.state.sequence+1),b.lastBar.time,acknowledged):null;
   const wanted=!b.position?exitLevels(m.exits,b.instrument):null;
   const result=await submitLifecycleOrder(m.loaded.merged,m.state,m.cursor,key,{...draft,...(wanted?{exits:wanted}:{}),...(evidence?{strategyEvidence:evidence}:{})},context(m,session));
   traceAction('order.engineResult',key,{attemptId,accepted:!result.error,error:result.error?briefError(result.error):undefined,resultBook:result.state?bookFacts(marketBook(result.state,key)):null});
   if(modelRef.current!==m)throw Error('Order context changed. Review the current setup and submit again.');
   if(result.error)return apply(m,result);
   // Capture only accepted pending exposure orders, never rejected drafts.
   if(adds&&draft.type!=='market'&&result.order&&workingOrders(marketBook(result.state,key)).some(o=>o.id===result.order.id))
    drawingQueue.current.collectSubmission(result.order.id,key,b.lastBar.time,drawingSnapshotRef.current);
   arm(false);
   return apply(m,result,{selection:adds?{...selection,answers:[]}:selection});
  },{key,attemptId});
  traceAction('order.submitResult',key,{attemptId,accepted:!!accepted});
  return accepted;
 };
 const mutate=async(key,name,details,action,needsFresh=true)=>{
  const attemptId=++actionSequence.current;
  traceAction(name+'.attempt',key,{attemptId,...details});
  const accepted=await command(async()=>{
   let m=modelRef.current;if(!readyNow(m)||done(m)||capitalFailed(m.state,session)||(needsFresh&&!canRequest(key,m)))throw Error('Wait for a current completed candle for this market.');
   if(needsFresh&&!canAct(key,m))m=await prepareAction(key,m,attemptId);
   const result=action(m);
   traceAction(name+'.engineResult',key,{attemptId,...details,accepted:!result.error,error:result.error?briefError(result.error):undefined,resultBook:result.state?bookFacts(marketBook(result.state,key)):null});
   return apply(m,result);
  },{key,attemptId});
  traceAction(name+'.result',key,{attemptId,...details,accepted:!!accepted});
  return accepted;
 };
 const close=(key,id)=>mutate(key,'position.close',{positionId:id},m=>closeLifecyclePosition(m.state,key,id,context(m,session)));
 const cancelOrder=(key,id)=>mutate(key,'order.cancel',{orderId:id},m=>cancelMarketReplayOrder(m.state,key,id),false);
 const planExit=(key,{orderId,kind},price)=>mutate(key,'order.planExit',{orderId,kind,newPrice:price},m=>planMarketOrderExit(m.state,key,orderId,kind,price),false);
 const setLine=(key,line)=>mutate(key,'position.line',{kind:line.kind,orderId:line.orderId,newPrice:line.price,moveQuantity:line.quantity},m=>applyLifecycleLine(m.state,s=>setMarketExitLine(s,key,line),context(m,session)));
 const moveOrder=(key,id,price)=>mutate(key,'order.move',{orderId:id,newPrice:price},m=>moveMarketReplayOrder(m.state,key,id,price));
 // Every gesture on the chart, and the X on a row, means what it means in Live.
 const chartAction=(name,payload,key)=>{
  const b=modelRef.current&&marketBook(modelRef.current.state,key);if(!b)return;
  if(name==='quantity'){const o=workingOrders(b).find(o=>o.id===payload?.orderId);if(o&&!b.position&&workingOrders(b).length===1)setEditing({key,order:o,quantityOnly:true});return;}
  const g=virtualGesture(b,INSTRUMENT_SPECS[b.instrument],name,payload);
  if(!g){traceAction('chart.gestureIgnored',key,{name,orderId:payload?.orderId});return;}
  if(g.plan)return planExit(key,g.plan,g.plan.price);
  if(g.move)return moveOrder(key,g.move.orderId,g.move.price);
  if(g.cancel)return cancelOrder(key,g.cancel);
  return setLine(key,g.line);
 };
 const cancel=(key,id)=>chartAction('cancel',{orderId:id},key);
 const [editing,setEditing]=useState(null);
 const resizeOrder=(key,order,quantity,price=order.triggerPrice)=>mutate(key,'order.resize',{orderId:order.id,quantity,newPrice:price},m=>{
  if(quantity>order.quantity&&addingBlocked(m,order.direction,key))return {error:'A larger order is restricted by your current risk or strategy rules.'};
  let r=resizeLifecycleOrder(m.state,key,order.id,quantity,context(m,session));if(r.error)return r;
  const id=marketBook(r.state,key).pendingOrders[0].id;
  if(price!==order.triggerPrice){r=moveMarketReplayOrder(r.state,key,id,price);if(r.error)return r;}
  // The new order keeps a picture of the drawings, as any submitted order.
  drawingQueue.current.collectSubmission(id,key,marketBook(m.state,key).lastBar.time,drawingSnapshotRef.current);
  return r;
 });
 const applyEdit=({price,quantity})=>{
  const {key,order}=editing;setEditing(null);
  if(quantity!==order.quantity)return void resizeOrder(key,order,quantity,price);
  void chartAction('modify',{orderId:order.id,newPrice:price},key);
 };
 // Close all: every waiting order goes first, so none can fill meanwhile.
 const closeAll=async()=>{
  alignmentRequest.current++;setPlay(false);
  if(lock.current)await lock.current.done;
  for(const b of modelRef.current.state.books)for(const o of workingOrders(b))if(!await cancelOrder(b.key,o.id))return;
  for(const {key} of modelRef.current.state.books){
   const p=marketBook(modelRef.current.state,key)?.position;
   if(p&&!await close(key,p.id))return;
  }
 };
 // Every SL line gathers at the entry price, as in Live.
 const breakeven=(key,id)=>{const m=modelRef.current,b=marketBook(m.state,key),sp=INSTRUMENT_SPECS[b?.instrument],p=b?.position;if(p?.id!==id)return;const price=replayBreakevenPrice(p,sp);if(p.direction==='long'?price<b.lastBar.close:price>b.lastBar.close)void setLine(key,{positionId:id,kind:'stop',price,all:true});else setError('Breakeven is not possible at the current price.');};
 // Trail, as in Live: every SL level moves the same number of ticks as the
 // market's best completed close since Trail was pressed, keeping gaps, never
 // back; TP untouched. Kept only in this tab, like Live: not saved. Turns
 // itself off when the position closes or has no SL left.
 const trailRef=useRef(null),trailBusy=useRef(false),[trailing,setTrailing]=useState(false);
 const stopTrail=()=>{if(trailRef.current)traceAction('position.trailStopped',trailRef.current.key,{positionId:trailRef.current.positionId});trailRef.current=null;setTrailing(false);};
 const hasStop=p=>!!p&&(p.dynamicBracket?p.dynamicBracket.stops.length>0:Number.isFinite(p.stopPrice));
 const toggleTrail=key=>{
  if(trailRef.current){stopTrail();return;}
  const m=modelRef.current,b=m&&marketBook(m.state,key),p=b?.position;
  if(lock.current||!canRequest(key,m)||!hasStop(p)||!b.lastBar)return;
  const t=createTrail({direction:p.direction,tickSize:INSTRUMENT_SPECS[b.instrument].tickSize});
  if(!t.start(b.lastBar.close))return;
  trailRef.current={t,key,positionId:p.id};setTrailing(true);traceAction('position.trailStarted',key,{positionId:p.id,mark:b.lastBar.close});
 };
 // One Trail step on a state: the moved state, or null. During playback it
 // runs after every replayed bar inside the batch; otherwise after a render.
 const trailStep=state=>{
  const tr=trailRef.current;if(!tr)return null;
  const b=marketBook(state,tr.key);
  if(!b?.position||b.position.id!==tr.positionId||!hasStop(b.position)){stopTrail();return null;}
  const n=b.lastBar?tr.t.due(b.lastBar.close):0;if(!n)return null;
  const r=trailMarketStops(state,tr.key,tr.positionId,n);
  if(r.skip)return null;
  traceAction('position.trail',tr.key,{positionId:tr.positionId,ticks:n,accepted:!r.error,error:r.error?briefError(r.error):undefined});
  if(r.error){stopTrail();if(r.code!=='closed'&&r.code!=='no-stop')setError(r.error);return null;}
  tr.t.done(n);return r.state;
 };
 const trailFrameRef=useRef(null);trailFrameRef.current=trailStep;
 const [trailRetry,setTrailRetry]=useState(0);
 useEffect(()=>{
  const tr=trailRef.current;if(!tr||!model||trailBusy.current||!visibleRef.current||closing.current)return;
  const b=marketBook(model.state,tr.key);
  if(!b?.position||b.position.id!==tr.positionId||!hasStop(b.position)){stopTrail();return;}
  if(!b.lastBar||!tr.t.due(b.lastBar.close))return;
  // Busy (playback, a step or a save): look again once it is free.
  if(lock.current){const held=lock.current;trailBusy.current=true;held.done.then(()=>{trailBusy.current=false;if(mounted.current)setTrailRetry(v=>v+1);});return;}
  trailBusy.current=true;
  let again=false;
  void exclusive(async()=>{
   const m=modelRef.current;if(trailRef.current!==tr||done(m))return;
   // The chart is still showing the new candle: look again shortly.
   if(!readyNow(m)){again=true;return;}
   const moved=trailStep(m.state);if(moved)apply(m,{state:moved});
  },false).catch(()=>{again=true;}).finally(()=>{trailBusy.current=false;if(again&&mounted.current&&trailRef.current===tr)setTimeout(()=>{if(mounted.current)setTrailRetry(v=>v+1);},150);});
 },[model,trailRetry,trailing]);
 const menu=(ctx,key)=>{
  const m=modelRef.current;if(lock.current||!canRequest(key,m)||ctx.price==null){traceAction('workspace.menuRejected',key,{price:ctx.price});return [];}
  traceAction('workspace.menuBuild',key,{price:ctx.price});
  return practiceChartMenu(ctx,()=>menuState(key));
 };
 // Live's own chart menu reads the market in Live's words.
 const menuState=key=>{
  const m=modelRef.current;if(!m||lock.current||!canRequest(key,m))return {ready:false};
  const b=marketBook(m.state,key),p=b.position,sp=INSTRUMENT_SPECS[b.instrument],waiting=workingOrders(b),trailingHere=trailRef.current?.key===key&&trailRef.current.positionId===p?.id;
  const rows=[...lineRows(p,sp),...waiting],find=id=>rows.find(o=>o.id===id);
  return {ready:true,entryReady:!m.overridePending&&!m.selectionDirty,bracketMode:true,accountId:session.id,contractId:key,price:b.lastBar.close,spec:sp,maxQuantity:100,quantity:m.ticket.quantity,presets:m.ticket.quantityPresets,
   position:p?{...p,providerId:p.id}:null,resizeEligible:!p&&waiting.length===1,
   orders:rows.map(o=>({id:o.id,providerId:o.id,providerType:o.type==='limit'?1:4,providerStatus:1,direction:o.direction,quantity:o.quantity,rawPrice:o.triggerPrice,fillVolume:0,parentOrderId:null,exitRole:o.exitRole??null})),
   canClose:!!p,canBreakeven:!!p,canTrail:hasStop(p),trailing:trailingHere,draftBlocked:draft=>addingBlocked(m,draft.direction,key),
   close:id=>void close(key,id),breakeven:()=>breakeven(key,p.id),toggleTrail:()=>toggleTrail(key),cancel:id=>void cancel(key,id),reject:setError,
   modify:(id,price)=>price===undefined?setEditing({key,order:find(id),quantityOnly:false}):void chartAction('modify',{orderId:id,newPrice:price},key),
   resize:(id,quantity)=>void resizeOrder(key,find(id),quantity),
   submit:draft=>void submit(key,draft,{fromChart:true})};
 };
 // A Buy or Sell pressed while the replay is busy waits its turn for a few
 // seconds, and an accidental double press counts once, as in Live.
 const taps=useRef(null);taps.current??=createOrderTaps();
 const press=async(direction,options={})=>{
  const m=modelRef.current,key=m?.activeKey;if(!m||!taps.current.accept(direction))return;
  const t=m.ticket,type=options.type??t.orderType,draft={direction,type,quantity:Number(options.quantity??t.quantity),price:options.price??t.orderPrice},seen=marketBook(m.state,key).position?.direction??null;
  const until=performance.now()+TAP_EXPIRE_MS;
  while(lock.current||!readyNow()){
   if(!mounted.current||closing.current)return;
   if(performance.now()>until){setError(droppedTapText({dropped:[{draft,waitedFor:'order'}],reason:'late'}));return;}
   await new Promise(done=>setTimeout(done,40));
  }
  const p=marketBook(modelRef.current.state,key).position;
  // Meant to close or add to what was on screen; never to open the other side.
  if(seen&&p?.direction!==seen){setError('The position changed just before this action.');return;}
  // An opposite market order closes the position at most.
  if(type==='market'&&p&&p.direction!==direction)draft.quantity=Math.min(draft.quantity,p.quantity);
  return submit(key,draft,options);
 };
 const chooseStrategy=async(strategy,policy)=>{
  setPlay(false);
  await exclusive(async()=>{
   const m=modelRef.current;if(!readyNow(m)||unsafe(m.state)||done(m))throw Error('Choose a strategy while every market is flat and order-free.');
   await saveInside(true);
   arm(false);patch({selection:{strategy,policy,answers:[]},unavailable:false,selectionDirty:true});
   await saveInside(true);
  });
 };
 const assignRisk=async profile=>{
  setPlay(false);
  await exclusive(async()=>{
   const m=modelRef.current;if(!readyNow(m)||unsafe(m.state)||done(m))throw Error('All markets must be flat and order-free.');
   await saveInside(true);
   const response=await authFetch(url+'/risk-profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:writer.current.revision,profile:{id:profile.id,version:profile.version}})});
   const data=await response.json();if(!response.ok){if(response.status===409)writer.current.markConflict();throw Error(data.error||'Profile assignment failed.');}
   writer.current.assigned(data.revision);
   const current=modelRef.current,result=syncMarketRisk(current.state,{profile:data.profile,session,events:current.risk.events});
   patch({profile:data.profile,state:result.state,risk:result.risk,overridePending:true});
   await saveInside(true);
  });
 };
 const override=async reason=>{
  setPlay(false);
  await exclusive(async()=>{
   const m=modelRef.current;if(!readyNow(m)||done(m))throw Error('Replay is not ready.');
   // Commit the trigger before the independently persisted override.
   await saveInside(true);
   const current=modelRef.current,events=overrideRisk(current.profile,current.risk,current.state.clock-1,reason);
   const result=syncMarketRisk(current.state,{profile:current.profile,session,events});
   patch({risk:result.risk,state:result.state,overridePending:true});
   await saveInside(true);
  });
 };
 const reviewTrade=trade=>{setPlay(false);void command(async()=>{if(unsafe(modelRef.current.state))throw Error('Close positions and cancel orders before opening a review.');await saveInside(true);setReview(trade);return true;});};
 const switchTo=async id=>{
  if(id===session.id||!onSwitchSession||closing.current)return;
  closing.current=true;stopGoTo.current=true;setSavingExit(true);setPlay(false);
  try{
   if(lock.current)await lock.current.done;
   if(!await save(true))return;
   await leaveFullscreen();await onSwitchSession(id);
  }catch(e){setError(e.message||'Could not open session.');}
  finally{closing.current=false;if(mounted.current)setSavingExit(false);}
 };
 const m=model,state=m?.state,loaded=m?.loaded,ticket=m?.ticket,active=state&&marketBook(state,m.activeKey),market=loaded?.markets.find(x=>x.key===m.activeKey);
 const spec=INSTRUMENT_SPECS[active?.instrument]||INSTRUMENT_SPECS.MNQ,price=active?.lastBar?.close||0,position=active?.position;
 const ready=!!m&&chartReady&&!busy&&!writer.current.conflict,finished=!!m&&done(m),flat=!!m&&!unsafe(state);
 const presentation=replayControlPresentation({loaded:!!m,chartReady,conflict:writer.current.conflict,busy,navigating:navigating.current,playing});
 const failed=!!state&&capitalFailed(state,session);
 // Tell the trader once when a Combine fails or passes during this visit.
 const propOutcome=!state||!session.prop?null:failed?'failed':propStatus(state,session)?.passed?'passed':propStatus(state,session)?.closed?'inactive':'active';
 const propOutcomeRef=useRef(null);
 useEffect(()=>{
  if(propOutcome==null)return;
  if(propOutcomeRef.current==='active'&&propOutcome!=='active')setPropNotice(propOutcome);
  propOutcomeRef.current=propOutcome;
 },[propOutcome]);
 const displayReady=presentation.ready&&!finished;
 const books=useMemo(()=>!loaded||!state?null:Object.fromEntries(loaded.markets.map(x=>{const b=marketBook(state,x.key);return [replayMarketSymbol(x),{...b,spec:INSTRUMENT_SPECS[b.instrument],currentPrice:b.lastBar?.close||0,closedTrades:state.trades.filter(t=>t.marketKey===x.key)}];})),[loaded,state]);
 const positions=state?state.books.filter(b=>b.position).map(b=>({...b.position,marketKey:b.key,label:loaded.markets.find(x=>x.key===b.key).label,unrealizedPnl:calculateTradePnl(b.position,b.lastBar.close,INSTRUMENT_SPECS[b.instrument].pointValue),stale:!fresh(state,b),closeDisabled:failed||!ready||!(fresh(state,b)||playing&&hasShortActionGap(state,b))})):[];
 const orders=state?state.books.flatMap(b=>[...lineRows(b.position,INSTRUMENT_SPECS[b.instrument]),...workingOrders(b)].map(o=>({...o,marketKey:b.key,label:loaded.markets.find(x=>x.key===b.key).label,decimals:INSTRUMENT_SPECS[b.instrument].decimals,cancelDisabled:!ready}))):[];
 // SL and TP for the next order, kept per market. The model has the last
 // valid values, so an order never waits for the field to lose focus.
 const exitFields=exitDraft?.instrument===active?.instrument&&exitDraft?exitDraft:{instrument:active?.instrument,stop:String(m?.exits[active?.instrument]?.stopTicks??''),target:String(m?.exits[active?.instrument]?.targetTicks??'')};
 const saveExits=()=>{const saved=modelRef.current?.exits[exitFields.instrument];if(exitDraft&&saved)void saveTicketPreferences(authFetch,{instrument:exitFields.instrument,virtualExits:saved}).catch(()=>{if(mounted.current)setError('Could not save SL and TP for next time.');});};
 const totals=state?multiMarketTotals(state,session.startingBalance):null;
 const accountStart=session.accountStartingBalance??session.startingBalance;
 const progress=m?Math.max(0,Math.min(100,100*(state.clock-loaded.merged.firstClock)/(loaded.merged.endClock-loaded.merged.firstClock))):0;
 const ticketProps=m?{...ticket,presetMaxQuantity:PRESET_MAX,savingPresets,spec,position,additionalDraftError:draft=>draft.type==='join'||position&&position.direction!==draft.direction?'':validateQueuedOrderCapacity(active,draft.direction,draft.type,draft.quantity),editingPresets,presetDraft,currentPrice:price,historicalLoading:!ready,displayHistoricalLoading:!presentation.ready,unrealizedPnl:position?calculateTradePnl(position,price,spec.pointValue):0,realizedOpenPnl:position?.realizedPnl||0,error,
  changeOrderType:type=>updateTicket({orderType:type,orderPrice:type==='join'?'':seedReplayOrderPrice(type,price,spec)}),
  setOrderPrice:value=>updateTicket({orderPrice:value}),setError,resetOrderPrice:()=>updateTicket({orderPrice:seedReplayOrderPrice(ticket.orderType,price,spec)}),
  adjustQuantity:n=>updateTicket({quantity:Math.max(1,Math.min(100,ticket.quantity+n))}),setQuantity:quantity=>updateTicket({quantity}),setPresetDraft,setEditingPresets,
  savePresets:async()=>{const values=presetDraft.map(Number);if(!validPresets(values)){setError('Presets must be five whole numbers from 1 to '+PRESET_MAX+'.');return;}if(presetSaveRef.current||lock.current)return;presetSaveRef.current=true;setSavingPresets(true);try{const prefs=await saveTicketPreferences(authFetch,{presets:values});if(mounted.current){updateTicket({quantityPresets:prefs.presets,...(values[0]<=100&&modelRef.current?.ticket.quantity===ticket.quantity?{quantity:values[0]}:{})});setEditingPresets(false);setError('');}}catch{if(mounted.current)setError('Could not save shared presets. Previous presets retained; retry.');}finally{presetSaveRef.current=false;if(mounted.current)setSavingPresets(false);}},
  openPosition:press,joinAvailable:true,reduceOnly:true,breakevenAvailable:!!position,
  cancelPendingOrder:id=>cancel(m.activeKey,id),closeFromChart:id=>close(m.activeKey,id),moveToBreakeven:()=>breakeven(m.activeKey,position?.id),
  onTrail:()=>toggleTrail(m.activeKey),trailing:trailing&&trailRef.current?.key===m.activeKey&&trailRef.current.positionId===position?.id,trailAvailable:hasStop(position)&&!failed&&ready&&!finished&&(fresh(state,active)||playing&&hasShortActionGap(state,active)),
  blocked:direction=>failed||writer.current.conflict||savingExit||finished||!(fresh(state,active)||playing&&hasShortActionGap(state,active))||m.endedMarkets.includes(active.key)||m.selectionDirty||m.overridePending||addingBlocked(m,direction,m.activeKey),
  displayBlocked:direction=>failed||!displayReady||!presentation.marketReady(fresh(state,active))||m.endedMarkets.includes(active.key)||m.selectionDirty||m.overridePending||addingBlocked(m,direction,m.activeKey),
  closeDisabled:failed||!ready||!(fresh(state,active)||playing&&hasShortActionGap(state,active)),displayCloseDisabled:failed||!displayReady||!presentation.marketReady(fresh(state,active))||m.endedMarkets.includes(active.key),compactPositions:true,marketLabel:market?.label}:null;
 const canSeek=ready&&maySeek(m),canRestart=ready&&mayRestart(m);
 const canChange=ready&&!finished&&flat&&!m?.overridePending;
 const canEdit=ready&&!finished&&!m?.selectionDirty&&!m?.overridePending;
 const displayCanChange=displayReady&&flat&&!m?.overridePending,displayCanEdit=displayReady&&!m?.selectionDirty&&!m?.overridePending;
 const managementAnswer=(conditionId,answer)=>{const now=modelRef.current,b=marketBook(now.state,now.activeKey);if(lock.current||!readyNow(now)||done(now)||!b?.position||!now.selection.strategy?.definition.conditions.some(c=>c.id===conditionId&&c.section==='management'))return;const old=now.management.filter(e=>e.tradeId===b.position.id&&e.conditionId===conditionId).at(-1);if((old?.answer??'unknown')===answer||now.management.length>=20000)return;patch({management:[...now.management,{tradeId:b.position.id,conditionId,answer,time:now.state.clock-1}]});};
 return <div ref={workspaceRef} data-replay-workspace="true" className="relative min-w-0 bg-bg-page text-text-primary flex flex-col overflow-hidden" style={{height:'100dvh'}}>
  <TradingWorkspaceHeader liveDesktop left={<button type="button" disabled={savingExit||busy} onClick={exit} className="w-[7.5rem] max-w-full whitespace-nowrap overflow-hidden text-ellipsis rounded-lg border border-border bg-bg-input px-3 py-1.5 text-sm font-semibold disabled:opacity-40" title="Save &amp; exit">← {savingExit?'Saving…':'Save & exit'}</button>} account={<ReplayAccountPanel session={session} sessions={sessions} disabled={!ready||savingExit||!onSwitchSession} onSwitchSession={switchTo} startingBalance={accountStart} balance={totals?.balance} equity={totals?.equity} realized={totals?totals.balance-accountStart:null} unrealized={totals?.unrealized}/>} right={<><ReplayDiagnosticsButton getReport={getDebugReport}/><button type="button" onClick={toggleFullscreen} className="rr-live-header-icon rr-live-desktop-gear shrink-0" aria-label={fullscreen?'Exit fullscreen':'Fullscreen'} title={fullscreen?'Exit fullscreen':'Fullscreen'}>{fullscreen?'↙':'⛶'}</button></>}/>
  {saveError&&<div role="alert" className="shrink-0 px-3 py-2 text-xs text-negative">{saveError}</div>}
  {loadError?<div role="alert" className="p-6 text-negative text-sm">{loadError} <button className="underline" onClick={()=>setLoadRevision(v=>v+1)}>Retry</button></div>:!loaded?<div role="status" className="p-6 text-text-secondary">Loading historical markets…</div>:<>
   <TradingWorkspaceBody chart={<>
     <div className="relative flex flex-1 min-w-0 min-h-0" inert={busy&&navigating.current?true:undefined}>
      <ChartGrid key={chartGeneration} ticker={loaded.markets[0].instrument} executionMarket={loaded.markets[0]} markets={loaded.chartMarkets??loaded.markets} marketSeries={loaded.series} marketBooks={books} onMarketFocus={changeFocus} activeViewRef={activeViewRef} actionTrace={actionTrace}
       fullHeight timeframe={loaded.markets[0].baseTimeframe} baseTimeframe={loaded.markets[0].baseTimeframe} availableTimeframes={loaded.markets[0].availableTimeframes}
       baseCandles={empty} pagedMode pagedSource={loaded.sources[0].loader} historicalStart={session.startTime} historicalEnd={session.endTime} practiceSession={session} providerTradingHours={topstepTradingHours}
       replayTime={state.clock} onGoTo={goTo} jumpRevision={jumpRevision} spec={spec} currentPrice={price} captureRef={captureRef} drawingSnapshotRef={drawingSnapshotRef} pendingRef={chartPendingRef} restoreLayout={loaded.restoreLayout} freshLayout={loaded.freshLayout} onReady={setReady} onRestoreError={setError}
       position={position} closedTrades={state.trades} chartMenuItems={menu}
       virtualPresets={ticket.quantityPresets} onOrderModify={(p,k)=>chartAction('modify',p,k)} onOrderQuantityClick={(p,k)=>chartAction('quantity',p,k)} onOrderQuantityDrag={(p,k)=>chartAction('split',p,k)} onOrderCancel={(p,k)=>chartAction('cancel',p,k)} onOrderStopAdd={(p,k)=>chartAction('stopAdd',p,k)}
       onPositionModify={(p,k)=>chartAction('position',p,k)} onPositionClose={({positionId},key)=>close(key,positionId)}/>
     </div>
     <div className="shrink-0 border-t border-border px-3 py-2 space-y-1">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
       <ConcentrationControls controllerRef={concentrationRef} ready={visible&&chartReady&&!finished&&!writer.current.conflict} playing={playing} unsafe={!flat} onPause={()=>{if(unsafe(modelRef.current.state)||lock.current)return false;setPlay(false);return true;}}/>
       <div className="flex flex-col items-center gap-1"><div className="flex gap-2">
        <button type="button" className="w-10 h-10 rounded-lg border border-border disabled:opacity-30" disabled={!canSeek||state.clock===loaded.merged.firstClock} onClick={jumpStart} title="Jump to beginning" aria-label="Jump to beginning">||◀</button>
        <button type="button" className="w-10 h-10 rounded-lg border border-border disabled:opacity-30" disabled={!canSeek||state.clock===loaded.merged.firstClock} onClick={previous} title="Previous candle on the active chart" aria-label="Previous candle">◀|</button>
        <button type="button" className="w-10 h-10 rounded-lg bg-accent text-accent-text font-semibold disabled:opacity-40" disabled={!playing&&(!ready||finished||m.selectionDirty||m.overridePending||notice?.pause)} onClick={togglePlay} aria-label={playing?'Pause replay':'Play replay'}>{playing?'Ⅱ':'▶'}</button>
        <button type="button" className="w-10 h-10 rounded-lg border border-border disabled:opacity-30" disabled={!ready||finished||m.selectionDirty||m.overridePending||notice?.pause} onClick={next} title="Next candle on the active chart" aria-label="Next candle">▶|</button>
        <button type="button" className="w-10 h-10 rounded-lg border border-border disabled:opacity-30" disabled={!canRestart} onClick={restart} title="Restart session and reset its simulated trades" aria-label="Restart session">↺</button>
       </div><span className={"text-xs tabular-nums "+(seekDraft!=null?"text-accent":"")} aria-live="off">{practiceTimeLabel(seekDraft??state.clock,session)}</span></div>
       <div className="justify-self-end flex flex-col items-center gap-1 text-xs text-text-secondary"><div className="flex items-center gap-2"><label htmlFor="multi-replay-speed">Speed</label><input id="multi-replay-speed" type="range" min="0" max="100" step="any" value={replaySpeedPercent(ticket.speed)} onChange={e=>updateTicket({speed:replaySpeedAtPercent(Number(e.target.value))})} className="w-24 sm:w-36 accent-accent" aria-valuetext={ticket.speed+' times real time'}/><strong className="tabular-nums">{ticket.speed}×</strong></div><span className="text-[11px] tabular-nums whitespace-nowrap" title={replayRateLabel(ticket.speed,measuredRate).title}>{replayRateLabel(ticket.speed,measuredRate).text}</span></div>
      </div>
      {maySeek(m)?<input type="range" disabled={!canSeek} min={loaded.merged.firstClock} max={loaded.merged.endClock} step={1} value={seekDraft??state.clock} aria-label="Replay progress" aria-valuetext={practiceTimeLabel(seekDraft??state.clock,session)} className="w-full accent-accent" onChange={e=>{alignmentRequest.current++;setPlay(false);const value=Number(e.target.value);seekDraftRef.current=value;setSeekDraft(value);}} onPointerUp={finishSeek} onKeyUp={finishSeek} onBlur={finishSeek} onPointerCancel={()=>{seekDraftRef.current=null;setSeekDraft(null);}}/>:<div className="h-1.5 rounded-full bg-bg-input" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-accent rounded-full" style={{width:progress+'%'}}/></div>}
      <div className="flex justify-between text-xs text-text-secondary"><span>{practiceTimeLabel(loaded.merged.firstClock,session)}</span><span>{practiceTimeLabel(loaded.merged.endClock,session)}</span></div>
      <p className="text-xs text-text-secondary">{failed?(finished?(session.prop?(session.prop.stage==='xfa'?'XFA closed':'Combine failed')+': Maximum Loss Limit reached. All positions closed and orders cancelled.':'Account failed: capital exhausted. All positions closed and orders cancelled.'):'Account failed: resume playback to liquidate remaining positions at their next completed candle.'):finished?'Period complete. All markets settled.':session.mode==='practice'?'Virtual practice is forward-only.':canSeek?'Seek to any frame before trading.':'Rewind and seeking are disabled after execution or risk evidence.'}</p>
      {(m.selectionDirty||m.overridePending)&&<p className="text-xs text-warning">Save the pending strategy or risk decision before continuing.</p>}
     </div>
     {goingTo&&<div role="status" className="absolute z-40 top-12 right-3 max-w-[90%] flex items-center gap-3 rounded-lg border border-border bg-bg-surface px-3 py-2 text-xs text-text-secondary shadow-lg">Preparing scheduled jump… <button type="button" className="text-accent underline whitespace-nowrap" onClick={()=>{stopGoTo.current=true;}}>Stop Go to</button></div>}
    </>} sidebar={<>
     <TradingOrderPanel marketLabel={market?.label} compactPositions
      headerAction={<CloseAllButton onCloseAll={closeAll} disabled={savingExit||finished||failed||(!positions.length&&!orders.length)}/>}
      exitRow={<PracticeExitRow virtual key={active.instrument} stop={exitFields.stop} target={exitFields.target} onStop={stop=>setExitDraft({...exitFields,stop})} onTarget={target=>setExitDraft({...exitFields,target})} onSave={saveExits} tickValue={spec.tickSize*spec.pointValue} quantity={ticket.quantity}/>} {...ticketProps}/>
     <OpenTradingPositions positions={positions} orders={orders} onClose={close} onCancel={cancel} compactMarkDetails/>
     <PropRulesCard prop={session.prop} state={state} failed={failed} onRequestPayout={ready&&!playing?status=>{setPayoutError('');setPayoutDraft({max:status.payout.max,minimum:status.payout.minimum,split:status.payout.split,amount:String(status.payout.max)});}:null}/>
     {/* An intermediate merged frame can belong to another market. This is
          normal during playback; only show the actionable hint when paused. */}
     {!playing&&!busy&&!finished&&!failed&&!fresh(state,active)&&!m.endedMarkets.includes(active?.key)&&<p className="text-xs text-warning px-2">No new candle for the selected market at this replay time. Advance to its next candle to trade.</p>}
     {m.endedMarkets.includes(active?.key)&&<p className="text-xs text-warning px-2">Selected market has reached its final eligible candle.</p>}
     <ReplayRiskPanel profile={m.profile} rows={m.risk.rows} pendingSave={m.overridePending} ready={ready&&!finished} displayReady={displayReady} canAssign={canChange} displayCanAssign={displayCanChange} onAssign={assignRisk} onOverride={override} onPause={()=>setPlay(false)}/>
     <ReplayStrategyPanel selection={m.selection} unavailable={m.unavailable} workingEntryCount={workingOrders(active).filter(o=>o.intent==='entry').length} position={position} managementObservations={m.management} onManagementAnswer={managementAnswer} canObserve={ready&&!finished&&!!position} displayCanObserve={displayReady&&!!position} canChange={canChange} displayCanChange={displayCanChange} canEdit={canEdit} displayCanEdit={displayCanEdit} armed={armed}
      onArm={()=>{if(!lock.current)arm(!armedRef.current);}} onSelect={chooseStrategy} onAnswer={(id,answer)=>{if(!lock.current&&canEdit)patch({selection:{...modelRef.current.selection,answers:setAnswer(modelRef.current.selection.answers,id,answer)}});}} onClear={()=>{if(!lock.current&&canEdit)patch({selection:{...modelRef.current.selection,answers:[]}});}} onPause={()=>setPlay(false)}/>
     <ReplayStatisticsPanel session={session} closedTrades={state.trades} openBooks={state.books} replayTime={state.clock-1} unrealizedPnl={totals.unrealized}/>
    </>}/>
   <TradingWorkspaceHistory title={'Trade history · '+state.trades.length+' closed'}><ReplayTradeHistory trades={state.trades} session={session} showMarket onReview={reviewTrade} reviewDisabled={!ready||!flat} reviewRefresh={reviewRefresh}/></TradingWorkspaceHistory>
  </>}
  {visible&&editing&&<VirtualOrderEditor {...editing} label={loaded?.markets.find(x=>x.key===editing.key)?.label} spec={INSTRUMENT_SPECS[marketBook(state,editing.key).instrument]} presets={ticket.quantityPresets} resizable={!editing.order.exitRole&&!marketBook(state,editing.key).position&&workingOrders(marketBook(state,editing.key)).length===1} onApply={applyEdit} onClose={()=>setEditing(null)}/>}
  <ReplayRiskNotice notice={notice} onAcknowledge={()=>{noticeRef.current=null;setNotice(null);}} modalReady={visible&&!busy&&!review}/>
  {visible&&payoutDraft&&<AppModal title="Request payout" busy={payoutBusy} onCancel={()=>{if(!payoutBusy)setPayoutDraft(null);}}><form className="space-y-3 text-sm" onSubmit={async e=>{
   e.preventDefault();if(payoutBusy)return;setPayoutBusy(true);setPayoutError('');
   try{
    if(!await save(true))throw Error('Save the session before requesting a payout.');
    const response=await authFetch('/api/prop/sessions/'+encodeURIComponent(session.id)+'/payout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({amount:Number(payoutDraft.amount),revision:writer.current.revision})});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Payout failed.');
    setPropPayouts(data.prop.payouts);setPayoutDraft(null);
   }catch(err){setPayoutError(err.message);}finally{setPayoutBusy(false);}
  }}>
   <p className="text-text-secondary">From ${payoutDraft.minimum} up to ${payoutDraft.max.toLocaleString()}. You keep {payoutDraft.split}%; it goes into the journey budget. After the payout the Maximum Loss Limit is $0.</p>
   <label className="block text-text-secondary">Amount ($)<input autoFocus type="number" min={payoutDraft.minimum} max={payoutDraft.max} step=".01" required className="mt-1 w-full bg-bg-input border border-border rounded-lg px-3 py-2 text-text-primary" value={payoutDraft.amount} disabled={payoutBusy} onChange={e=>setPayoutDraft(d=>({...d,amount:e.target.value}))}/></label>
   {Number(payoutDraft.amount)>0&&<p className="text-xs text-text-secondary">You receive ${(Math.floor(Number(payoutDraft.amount)*payoutDraft.split)/100).toLocaleString()}.</p>}
   {payoutError&&<p role="alert" className="text-negative">{payoutError}</p>}
   <div className="flex justify-end gap-2"><button type="button" className="rounded-lg bg-bg-input border border-border px-3 py-2" disabled={payoutBusy} onClick={()=>setPayoutDraft(null)}>Cancel</button><button className="rounded-lg bg-accent text-accent-text px-4 py-2 font-semibold disabled:opacity-40" disabled={payoutBusy||!(Number(payoutDraft.amount)>=payoutDraft.minimum&&Number(payoutDraft.amount)<=payoutDraft.max)}>{payoutBusy?'Requesting…':'Request payout'}</button></div>
  </form></AppModal>}
  {visible&&propNotice&&<AppModal title={propNotice==='inactive'?'XFA closed':propNotice==='failed'?(session.prop.stage==='xfa'?'XFA closed':'Combine failed'):'Combine passed'} onCancel={()=>setPropNotice(null)}><div className="space-y-3 text-sm">
   <p>{propNotice==='inactive'?'No trades for more than '+session.prop.rules.xfa.inactivityDays+' days. Working orders were cancelled and this XFA is closed. Its trades and payouts stay in the journey.':propNotice==='failed'?(session.prop.stage==='xfa'?'Your equity touched the Maximum Loss Limit. Open positions were closed and working orders cancelled. This XFA is closed; continue the journey from the Virtual Trading page.':'Your equity touched the Maximum Loss Limit. Open positions were closed and working orders cancelled. This Combine is now read-only; you can reset from the journey on the Virtual Trading page.'):'You reached the Profit Target with the minimum trading days. This Combine is now read-only.'}</p>
   <div className="flex justify-end gap-2"><button type="button" className="rounded-lg bg-bg-input border border-border px-3 py-2 text-sm" onClick={()=>setPropNotice(null)}>Stay here</button><button type="button" autoFocus className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold" disabled={savingExit} onClick={()=>{setPropNotice(null);void exit();}}>Save &amp; exit</button></div>
  </div></AppModal>}
  {visible&&review&&<ReplayTradeReview trade={review} session={session} queue={state.trades} onClose={()=>{setReview(null);setReviewRefresh(n=>n+1);}}/>}
 </div>;
}
module.exports=PersistentMultiMarketWorkspace;
