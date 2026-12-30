const {hiddenTicketMessage}=require('../../utils/chartFullScreen');
const {connectFailureReason}=require('../../utils/practiceConnectFailure');
const {friendlyContract}=require('../../utils/liveTradeHistory');
const tradingTrace=require('../../utils/tradingDiagnostics');
const {streamFinishedOrder}=require('../../utils/practiceStreamOrder');
const {createAutomatedScenario,pendingScenarioExitKey,lateScenarioResult,SAMPLE}=require('../../utils/practiceAutomatedScenario');
const {parsePracticeTest,createAutomatedSuite,readOnlyFlatRecovery}=require('../../utils/practiceAutomatedSuite');
const PracticeAutomatedScenarioPanel=require('./PracticeAutomatedScenarioPanel');
const PracticeIndependentOrdersPanel=require('./PracticeIndependentOrdersPanel');
const PracticeExitRow=require('./PracticeExitRow');
const useLasting=require('../../utils/useLasting');
const {createOrderTaps,droppedTapText}=require('../../utils/orderTaps');
const {createBracketTrading,bracketDraftKind,ticksFromField,hiddenDistance:bracketDistanceIsNone}=require('../../utils/practiceBracketTrading');
const {restoredWaitingEntries,upsertPlan,withoutPlan,needsSettle,settleKey,plannedPrice,beyondEntry}=require('../../utils/practiceWaitingEntries');
const {bracketSides:sidesOf,splitOpen,needsTidy}=require('../../utils/practiceBracketDisplay');
const TIDY_WAIT_MS=1200;
const CLOSE_ALL_DONE_MS=6000;
// First Practice scope for Dynamic OCO on Position Brackets.
const BRACKET_MAX=20;
const {createPracticeDirectIo,createPracticeCloseAll}=require('../../utils/practiceCloseAll');
const {createIndependentOrderTests,RESULT_SCHEMA:INDEPENDENT_SCHEMA}=require('../../utils/practiceIndependentOrders');
const {createPracticeRequestTrace}=require('../../utils/practiceNativeOrderReads');
const {useDeveloperTools}=require('../../utils/developerTools');
const {streamAuthorityActive,refreshStreamAuthority,useStreamAuthority}=require('../../utils/streamAuthority');
const {liveRequest}=require('../../utils/liveAccess');
const React=require('react');
const {useMemo,useState,useRef,useEffect,useLayoutEffect}=React;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const {AppModal}=require('../shared/AppModal');
const PracticeProtectionEvidence=require('../shared/PracticeProtectionEvidence');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {createGuardedPracticeEntry,explicitModifyRejection,validRecoveryRecord,safeMutationDiagnostic,secureOrigin,practiceQuantityCeiling}=require('../../utils/projectxPracticeExecution');
const {KEY}=require('../../utils/practiceSubmissionGuard');
const {browserCoordinatedPracticeGuard}=require('../../utils/coordinatedPracticeGuard');
const {practiceMarketReadiness,closedTicketText,freshExecutableQuote}=require('../../utils/practiceMarketReadiness');
const {waitForPracticeBinding}=require('../../utils/practiceBinding');
const {manualTradingPhases}=require('../../utils/manualTradingPhases');
const {protectedControlCandidate,protectedMarketAction,protectedCloseAvailable,protectedReviewKey}=require('../../utils/practiceProtectedControls');
const {snapReplayPrice}=require('../../utils/backtestingReplay');
const {createTrail}=require('../../utils/trailingStop');
// Trail on TopstepX: move the SL lines after 2 ticks, at most every 4 seconds.
// Each move is a read, one change per line and reads until it shows, so this
// keeps a trailing position well inside TopstepX's request limit.
const TRAIL_STEP_TICKS=2,TRAIL_GAP_MS=4000;
const {formatMarketPrice}=require('../../utils/marketPriceFormat');
const {comparePracticeStream}=require('../../utils/practiceStreamComparison');
const {verifyAcknowledgedInBackground,nativeTargetMirrorWake,nativeTargetReceiptWake,createVerificationWake,verificationFailure}=require('../../utils/practiceQuietVerification');
const {skipPracticeConfirmation}=require('../../utils/practiceConfirmationPreferences');
const {trailLevelTicks,distanceTicks}=require('../../utils/practiceTrailingStop');
const {bracketFields,bracketRequested,MIN_BRACKET_TICKS,MAX_BRACKET_TICKS}=require('../../utils/practiceNativeBrackets');
const {nativeEntryAction,validNativeEntryPreference,nativeCloseRequest,nativeCloseUnitAction,coordinatedNativeRequest,coordinatedNativeDraft,nativeTicketDraftError,coordinatedCrossMarketRequest}=require('../../utils/practiceNormalNativeEntry');
const {STANDBY_TICKS}=require('../../utils/practiceNativeUnitEntry');
const {practiceChartMenu,practiceChartDraftAllowed,resizeableOrder,editableOrder,quantityClickOrder,quantityAmendment}=require('../../utils/practiceChartMenu');
const {MOVE_REJECTIONS,CHART_TARGET_REJECTIONS,executeChartTargetRelease}=require('../../utils/practiceNativeUnitMove');
const CROSS_MARKET_REJECTIONS={quantity:'Invalid exit quantity. No order sent.',unsupported:'Market exit by drag supports 1–2 contracts of a complete native OCO book. No order sent.',book:'Native OCO book changed. No order sent.'};
const {authFetch}=require('../../helper');
const {captureLiveEntryDrawings,saveLiveEntryDrawings}=require('../../utils/liveDrawingEvidence');
const {captureLiveEntryStrategy,saveLiveEntryStrategy}=require('../../utils/liveStrategyEvidence');
const {createEntryCheck,contractsWithin}=require('../../utils/tradingAccounts');
const {ticketSettings,PRESET_MAX,validPresets,restoredLiveTicket,restoredBracketEntry,restoredNativeEntry,restoredPracticeScenario,loadTicketPreferences,saveTicketPreferences}=require('../../utils/orderTicketPreferences');
// Last independent-order result on this device (no account or order numbers),
// so a phone that reloads the page does not lose it before it is copied.
const INDEPENDENT_KEY='rr:practice-independent-result:v1';
const savedIndependentResult=()=>{try{const r=JSON.parse(window.localStorage.getItem(INDEPENDENT_KEY));return r?.schema===INDEPENDENT_SCHEMA&&Array.isArray(r.tests)&&r.tests.every(t=>Array.isArray(t?.steps)&&t.steps.every(x=>Array.isArray(x?.orders)))?r:null;}catch{return null;}};
const noop=()=>{};
const field='w-full rounded border border-border bg-bg-input px-3 py-2 text-sm';
const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
// A recovery button must never appear to do nothing: say why it cannot run.
// Fixed wording; never provider text.
function lockedActionUnavailable(session,controller,running,settling){
 if(running||settling)return '';
 if(!session||!controller)return 'Practice connection unavailable. Reconnect on this device to verify; no order is sent.';
 return 'This device has no unresolved order record to verify. If another device shows this lock, use it there.';
}

const NO_PLANS=[];
// practiceAccount: false for a Combine or XFA the trader turned on. Those have
// their own ticket values, a largest size and no test tools or splits.
function PracticeEntryTicket({practiceAccount=true,accountTypeLabel='Practice',sizeLimit=null,getAccounts,onGestureSettled,workspaceVisible=true,compactMode=false,compactAvailable=false,onCompactMode,onCompactVerified,mobile=false,getPracticeFastView,streamComparisonView,confirmationPreferences,deviceAuth,connectionId,drawingSnapshotRef,strategySelection,onStrategyRecorded,accountId,contractId,accountLabel,marketLabel,instrument,spec,position,orders:bookOrders,waitingPlans=NO_PLANS,onWaitingPlans,resizeEligible,ready,prepareEligible=false,series,actionRef,onAvailability,onBracketMode,otherTidy,onBracketNotice,onTicketMessage,onTicketState,onQuantityPresets,refresh,accountAvailable,staleSnapshot}){
 // Developer and test controls (Settings → Preferences). A running test or an
 // enabled experiment stays visible so it can always be stopped or turned off.
 const developerTools=useDeveloperTools()&&practiceAccount;
 // RR's own limit and stop entries are never an SL or TP of the position.
 const orders=useMemo(()=>waitingPlans.length?bookOrders.map(o=>{const waiting=waitingPlans.find(p=>p.accountId===accountId&&p.orderId===o.providerId);return waiting?{...o,exitRole:null,waiting}:o;}):bookOrders,[bookOrders,waitingPlans,accountId]);
 const streamAuthority=useStreamAuthority();
 // Keep the stream verification step-back check fresh while this ticket is open.
 useEffect(()=>{if(!streamAuthority.enabled)return;let stop=false;const tick=()=>{if(!stop)void refreshStreamAuthority(()=>liveRequest('stream-shadow',null,{}));};tick();const t=setInterval(tick,60000);return()=>{stop=true;clearInterval(t);};},[streamAuthority.enabled,streamAuthority.since]);
 const session=useRef(null),controller=useRef(null),scope=useRef(null),running=useRef(false),traceOperation=useRef(null);
 const scenarioRun=useRef(null),scenarioLate=useRef(null),[scenarioActive,setScenarioActive]=useState(false),[scenarioResult,setScenarioResult]=useState(null),[scenarioSource,setScenarioSource]=useState(SAMPLE);
 const [independentActive,setIndependentActive]=useState(false),[independentResult,setIndependentResult]=useState(savedIndependentResult);
 const directRef=useRef(null),[closingAll,setClosingAll]=useState(false),[closeAllArmed,setCloseAllArmed]=useState(false),[closeAllResult,setCloseAllResult]=useState(null);
 useEffect(()=>{if(!closeAllArmed)return;const t=setTimeout(()=>setCloseAllArmed(false),4000);return()=>clearTimeout(t);},[closeAllArmed]);
 const bindingListeners=useRef(new Set()),manualActionTiming=useRef(null);
 const autoBindAttempt=useRef(false),previewDuration=useRef(null),chartMenuState=useRef(null),streamViewRef=useRef(streamComparisonView),streamReport=useRef(null),streamAtAction=useRef(null);
 useLayoutEffect(()=>{streamViewRef.current=streamComparisonView;},[streamComparisonView]);
 const [fastEnabled,setFastEnabled]=useState(true),fastEnabledRef=useRef(true);
 const [settling,setSettling]=useState(false),[settlingSlow,setSettlingSlow]=useState(false),settlingRef=useRef(null);
 const [latency,setLatency]=useState(null),[drawingWarning,setDrawingWarning]=useState(''),[strategyWarning,setStrategyWarning]=useState('');
 const [guard]=useState(()=>browserCoordinatedPracticeGuard({connectionId,accountId,contractId}));
 const [reservation,setReservation]=useState(null);
 useEffect(()=>{let alive=true;const poll=()=>guard.checkStatus().then(value=>{if(alive)setReservation(value);}).catch(()=>{if(alive)setReservation(null);});void poll();const timer=setInterval(poll,2000);return()=>{alive=false;clearInterval(timer);};},[guard]);
 const [,updateGuard]=useState(0);
 const [connected,setConnected]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[connectError,setConnectError]=useState(''),[ticket,setTicket]=useState(null),[result,setResult]=useState(''),[edit,setEdit]=useState(null),[showEvidence,setShowEvidence]=useState(false),[evidence,setEvidence]=useState(null),[reconcileDetails,setReconcileDetails]=useState(null),[flatReview,setFlatReview]=useState(false),[protectedReview,setProtectedReview]=useState(false);
 const [nativeEvidenceMode,setNativeEvidenceMode]=useState(false);
 const maxQuantity=practiceAccount?practiceQuantityCeiling(contractId):Math.max(1,Math.min(practiceQuantityCeiling(contractId),contractsWithin(sizeLimit?.minis,contractId)));
 const [trailDraft,setTrailDraft]=useState(null),[trailWarning,setTrailWarning]=useState(''),[bracketDraft,setBracketDraft]=useState(null);
 const [savedType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1);
 const [quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[presetDraft,setPresetDraft]=useState([]),[editingPresets,setEditingPresets]=useState(false);
 const [nativeEntryConfirmed,setNativeEntryConfirmed]=useState(false),[nativeStop,setNativeStop]=useState(''),[nativeTarget,setNativeTarget]=useState(''),[nativeEnabled,setNativeEnabled]=useState(false);
 const [ticketPrefsReady,setTicketPrefsReady]=useState(false),[ticketPrefsError,setTicketPrefsError]=useState(''),[savingPresets,setSavingPresets]=useState(false);
 const [bracketSaved,setBracketMode]=useState(false),[bracketStop,setBracketStop]=useState(''),[bracketTarget,setBracketTarget]=useState(''),[bracketBusy,setBracketBusy]=useState(false);
 // Dynamic OCO on Position Brackets is how RR trades (owner decision
 // 2026-12-28). Only developer tools can turn it off, for the Auto OCO tests.
 const bracketMode=(bracketSaved||!developerTools)&&!compactMode;
 // Join exists only with Position Brackets, where RR keeps the order's SL and TP.
 // Practice only until ORDER-11 test 16 has shown what TopstepX does with it.
 const joinAvailable=bracketMode&&practiceAccount,orderType=savedType==='join'&&!joinAvailable?'market':savedType;
 const ruled=useRef(null);useLayoutEffect(()=>{ruled.current={sizeLimit,getAccounts,waitingPlans};},[sizeLimit,getAccounts,waitingPlans]);
 const entryCheck=useMemo(()=>practiceAccount?null:createEntryCheck({accountId,contractId,getLimit:()=>ruled.current?.sizeLimit,getSnapshot:()=>ruled.current?.getAccounts?.(),getEntryIds:()=>new Set(ruled.current?.waitingPlans.map(p=>p.orderId)),readBook:id=>directIo(id).readBook()}),[practiceAccount,accountId,contractId]);
 const quantityRef=useRef(1),prefsAlive=useRef(false),presetSaveRef=useRef(false);
 useEffect(()=>{
  prefsAlive.current=true;
  const controller=new AbortController(),{signal}=controller;
  let failures=0,timer;
  setTicketPrefsReady(false);setTicketPrefsError('');setNativeEntryConfirmed(false);setNativeEnabled(false);setNativeStop('');setNativeTarget('');
  async function restore(){
   try{
    const settings=ticketSettings(await loadTicketPreferences(authFetch,signal),practiceAccount?null:accountId);
    if(signal.aborted)return;
    const savedScenario=restoredPracticeScenario(settings);setScenarioSource(savedScenario?.source??SAMPLE);setScenarioResult(savedScenario?.result??null);
    const restored=restoredLiveTicket(settings,instrument,maxQuantity);
    quantityRef.current=restored.quantity;setQuantity(restored.quantity);setOrderType(restored.orderType);setOrderPrice('');setQuantityPresets(restored.presets);
    const native=restoredNativeEntry(settings,instrument);setNativeEnabled(native?.enabled===true);setNativeStop(native?String(native.stopTicks):'');setNativeTarget(native?String(native.targetTicks):'');
    const dynamic=restoredBracketEntry(settings,instrument);setBracketMode(dynamic?.enabled===true);setBracketStop(String(dynamic?.stopTicks??''));setBracketTarget(String(dynamic?.targetTicks??''));
    onWaitingPlans?.(restoredWaitingEntries(settings));
    setTicketPrefsError('');setTicketPrefsReady(true);
   }catch(e){
    if(signal.aborted)return;
    const delay=require('../../utils/recovery').retryDelay(failures++,e);
    setTicketPrefsError(delay===null?'Order preferences unavailable · check access.':'Order preferences unavailable · retrying automatically.');
    if(delay!==null)timer=require('../../utils/recovery').scheduleRead(restore,delay,e);
   }
  }
  void restore();
  return()=>{controller.abort();timer?.();prefsAlive.current=false;};
 },[instrument,maxQuantity]);
 const saveScenario=(source,result)=>{void saveTicketPreferences(authFetch,{practiceScenario:{source,result}}).catch(()=>{if(prefsAlive.current)setTicketPrefsError('Could not save Practice test. Current result remains available.');});};
 const saveDraft=changes=>{void saveTicketPreferences(authFetch,{instrument,draft:changes,...(practiceAccount?{}:{accountId})}).catch(()=>{if(prefsAlive.current)setTicketPrefsError('Could not save order preferences. Your current selection is still usable.');});};
 // The SL and TP of waiting entries, saved on the server and shown at once. A
 // save that gets no answer in time counts as failed.
 const setPlans=useRef(onWaitingPlans);useLayoutEffect(()=>{setPlans.current=onWaitingPlans;},[onWaitingPlans]);
 const planStore=useMemo(()=>{
  const soon=work=>{let t;return Promise.race([work,new Promise((_,no)=>{t=setTimeout(()=>no(Error('Saving took too long.')),8000);})]).finally(()=>clearTimeout(t));};
  const send=async(patch,next)=>{
   let before=null;setPlans.current?.(rows=>{before=rows;return next(rows);});
   try{const all=restoredWaitingEntries(await soon(saveTicketPreferences(authFetch,patch)));setPlans.current?.(all);}
   catch(e){if(before)setPlans.current?.(before);throw e;}
  };
  return {
   load:async()=>{const all=restoredWaitingEntries(await soon(loadTicketPreferences(authFetch,new AbortController().signal)));setPlans.current?.(all);return all.filter(p=>p.accountId===accountId);},
   save:plan=>send({waitingEntry:plan},rows=>upsertPlan(rows,plan)),
   remove:tag=>send({removeWaitingEntry:tag},rows=>withoutPlan(rows,tag))
  };
 },[accountId]);
 const secure=secureOrigin(window.location,window.isSecureContext)&&window.location.protocol==='https:';
 useLayoutEffect(()=>{scope.current={accountId,contractId,ready,prepareEligible,series,instrument,confirmationPreferences,strategySelection,onStrategyRecorded,workspaceVisible};for(const listener of [...bindingListeners.current])listener();},[accountId,contractId,ready,prepareEligible,series,instrument,confirmationPreferences,strategySelection,onStrategyRecorded,workspaceVisible]);
 useEffect(()=>{const stopHidden=()=>{if(document.visibilityState!=='visible')scenarioRun.current?.stop();};document.addEventListener('visibilitychange',stopHidden);return()=>{document.removeEventListener('visibilitychange',stopHidden);scenarioRun.current?.stop();};},[]);
 useEffect(()=>{if(!workspaceVisible)scenarioRun.current?.stop();},[workspaceVisible]);
 useLayoutEffect(()=>()=>{scope.current=null;controller.current?.abort();settlingRef.current?.wake?.dispose();controller.current=null;session.current=null;},[]);
 useEffect(()=>{
  const changed=e=>{if(e.key===KEY||e.key===null)updateGuard(n=>n+1);};
  window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
 },[]);
 const isReady=identity=>{const s=scope.current;return !!s&&deviceAuth?.has()&&s.accountId===identity.accountId&&s.contractId===identity.contractId&&practiceMarketReadiness(s.ready,s.series,s.instrument,s.contractId).ready;};
 const readiness=practiceMarketReadiness(ready,series,instrument,contractId),marketReady=readiness.ready,blocked=guard.blocked();
 // "Everything is closed" goes by itself; a problem stays until the next Close all.
 useEffect(()=>{if(closeAllResult?.status!=='flat'||blocked)return;const t=setTimeout(()=>setCloseAllResult(r=>r===closeAllResult?null:r),CLOSE_ALL_DONE_MS);return()=>clearTimeout(t);},[closeAllResult,blocked]);
 const recovery=guard.recovery(),canRecover=blocked&&validRecoveryRecord(recovery?.record,accountId,contractId);
 const recoverable=canRecover&&ready;
 const unresolved=blocked&&recovery?.record?{action:recovery.record.command?.route??null,acknowledged:recovery.record.acknowledged===true,protectedClose:recovery.record.command?.protectedClose===true,providerResult:safeMutationDiagnostic(recovery.record.providerResult)}:null;
 const ownedTarget=blocked&&connected&&guard.owns()&&recovery?.record?.acknowledged===true&&recovery.record.command?.nativeTargetExit===true;
 const verification=unresolved?{...unresolved,details:reconcileDetails?.action===unresolved.action?reconcileDetails:null}:null;
 const flatRecoverable=bracketRequested(recovery?.record?.command)||recovery?.record?.command?.body?.type===5||recovery?.record?.context?.orders?.some(o=>o.id===recovery.record.orderId&&o.type===5)||unresolved?.protectedClose===true||unresolved?.action==='Order/modify'||!!recovery?.records&&unresolved?.action==='Order/cancel'||unresolved?.action==='Position/partialCloseContract'&&unresolved.acknowledged;
 // An owned, acknowledged native entry or target may need direct read-only
 // reconciliation precisely when the presentation mirror is stale. The
 // engine still checks fresh provider Practice eligibility and exact book;
 // this exception cannot pass isReady or authorize a mutation.
 const readReady=identity=>{const s=scope.current;if(!s||!deviceAuth?.has()||s.accountId!==identity.accountId||s.contractId!==identity.contractId)return false;if(s.ready)return true;const record=guard.recovery()?.record;return guard.owns()&&(record?.coordinatedClose||record?.acknowledged===true&&(record.command?.nativeTargetExit===true||record.command?.nativeUnitEntry===true))&&validRecoveryRecord(record,identity.accountId,identity.contractId);};
 // Everything below is invisible while the phone shows only the chart, so the
 // workspace also gets the one message that matters.
 // Routine work stays silent. A text appears only when it lasts so long that
 // something may be wrong (owner, 2026-12-30). The buttons wait either way.
 const otherOrder=reservation?.busy===true&&!reservation.owned,pausedNow=connected&&!marketReady&&!ownedTarget&&!['market-closed','market-checking'].includes(readiness.code);
 const otherOrderLong=useLasting(otherOrder,6000),workLong=useLasting(settling||bracketBusy,5000),connectingLong=useLasting(!connected&&busy,3000),prefsLong=useLasting(!ticketPrefsReady,3000);
 const releaseLong=useLasting(!!reservation?.canRetryRelease&&reservation.owned&&!busy&&!settling&&!blocked,10000),accountLong=useLasting(!connected&&!busy&&!blocked&&!ready,3000),pausedLong=useLasting(pausedNow,3000);
 const hiddenMessage=hiddenTicketMessage({blocked,busy,settling:settling||bracketBusy,settlingSlow:workLong,owned:guard.owns(),otherMarket:blocked&&!guard.owns()&&!canRecover,error,result,closeAll:closeAllResult,otherDevice:otherOrderLong,trailWarning});
 const messageText=hiddenMessage?.text??'',messageSticky=hiddenMessage?.sticky===true,ticketPaused=pausedLong||connected&&!ownedTarget&&readiness.code==='market-closed';
 useEffect(()=>{onTicketMessage?.(messageText?{text:messageText,sticky:messageSticky}:null);return()=>onTicketMessage?.(null);},[messageText,messageSticky,onTicketMessage]);
 useEffect(()=>{onTicketState?.({locked:blocked&&!settling&&!busy,paused:ticketPaused});return()=>onTicketState?.(null);},[blocked,busy,settling,ticketPaused,onTicketState]);
 function disconnect(){
  if(running.current||settlingRef.current||guard.owns())return;
  controller.current?.abort();controller.current=null;session.current=null;autoBindAttempt.current=false;fastEnabledRef.current=true;setFastEnabled(true);setConnected(false);setBusy(false);setConnectError("");setTicket(null);setShowEvidence(false);setEvidence(null);setFlatReview(false);setProtectedReview(false);setTrailDraft(null);setBracketDraft(null);setTrailWarning('');setReconcileDetails(null);setError('');setResult('');setLatency(null);previewDuration.current=null;
 }
 const canPrepare=!ready&&!blocked&&prepareEligible&&streamComparisonView?.userStream==='User WebSocket connected';
 async function connect(event){
  event?.preventDefault();const early=!ready&&!guard.blocked()&&canPrepare;
  if(controller.current||running.current||!secure||!(guard.blocked()?recoverable:ready||early))return;
  const c=new AbortController();controller.current=c;running.current=true;setBusy(true);setError('');setConnectError('');
  try{
   const next=await createGuardedPracticeEntry({guard,management:true,streamAuthority:()=>streamAuthorityActive(),getDeviceToken:async()=>{
    const token=await deviceAuth.get({signal:c.signal,secure});
    // Only overlap authentication with a stale but previously eligible
    // exact Practice selection. The initial book read and all execution
    // methods still require the original account-current gate.
    if(early)await waitForPracticeBinding({signal:c.signal,valid:()=>{const s=scope.current;return controller.current===c&&s?.workspaceVisible&&s.accountId===accountId&&s.contractId===contractId&&deviceAuth.has()&&!guard.blocked()&&(s.ready||s.prepareEligible);},ready:()=>scope.current?.ready===true,subscribe:listener=>{bindingListeners.current.add(listener);return()=>bindingListeners.current.delete(listener);}});
    return token;
   },onProviderTraffic:deviceAuth.recordTraffic,getTraceOperation:()=>traceOperation.current,readSharedBudget:deviceAuth.readBudget,authorizeMutation:async change=>{const run=scenarioRun.current;if(run&&!run.canSend())return false;await checkOlderPath(change);const allowed=await deviceAuth.authorize({signal:c.signal});return allowed===true&&(!run||scenarioRun.current===run&&run.canSend());},getFastView:()=>fastEnabledRef.current?getPracticeFastView?.():null,getTrailMarketPrice:()=>isReady({accountId,contractId})?scope.current?.series?.price:null,getCloseMarketObservation:()=>isReady({accountId,contractId})?scope.current?.series?.livePriceObservation:null,getCloseQuoteObservation:()=>isReady({accountId,contractId})?scope.current?.series?.liveQuoteObservation:null,allowChainedPending:true,observePreflight:context=>{const sampled=streamAtAction.current;streamReport.current={atAction:comparePracticeStream(sampled?.view,context,sampled?.at??Date.now()),afterPreflight:comparePracticeStream(streamViewRef.current,context)};},accountId,contractId,secure,signal:c.signal,isReady,isReadReady:readReady});
   if(controller.current!==c||c.signal.aborted)return;
   session.current=next;setConnected(true);
  }catch(e){
   // Keep the reason: without it a failed connection cannot be diagnosed.
   if(controller.current===c){c.abort();controller.current=null;deviceAuth?.clear();const reason=connectFailureReason(e);tradingTrace.record('connect-failed',{reason});setConnectError(reason);}
  }finally{running.current=false;if(scope.current)setBusy(false);}
 }
 // An already enabled provider session can bind a newly selected exact scope
 // once, without another login. No order is sent by binding.
 useEffect(()=>{if(!autoBindAttempt.current&&deviceAuth&&secure&&!connected&&!busy&&(blocked?recoverable:ready||canPrepare)){autoBindAttempt.current=true;void connect();}},[deviceAuth,secure,connected,busy,blocked,recoverable,ready,canPrepare]);
 const price=series?.price??0;
 const resetOrderPrice=()=>{setOrderPrice(price>0?String(snapReplayPrice(price,spec)):'');setError('');};
 const changeOrderType=type=>{if(!ticketPrefsReady)return;setOrderType(type);saveDraft({orderType:type});setError('');if(!['market','join'].includes(type)&&!orderPrice)resetOrderPrice();};
 const continuationReady=settling&&!settlingSlow&&!busy&&blocked&&!!session.current?.canContinue?.()&&(skipPracticeConfirmation({kind:'modify'},confirmationPreferences,false)||skipPracticeConfirmation({kind:'cancel'},confirmationPreferences,false));
 const continuationAllows=kind=>!blocked&&!settling||continuationReady&&skipPracticeConfirmation({kind},confirmationPreferences,false);
 const unavailable=!!(reservation?.busy&&!reservation.owned)||!ticketPrefsReady||!connected||!deviceAuth?.has()||session.current?.recoveryOnly||!marketReady||busy||settling||blocked||!!ticket||showEvidence||protectedReview||trailDraft||bracketDraft;
 async function previewAction(action,chartRelease=false,normalNative=false){
  const s=session.current,c=controller.current;
  const operation=tradingTrace.nextOperation(),actionStarted=performance.now();tradingTrace.record('action',{operation,action:action.kind,chartRelease,quantity:action.quantity??action.moveQuantity,order:action.orderId,position:action.positionId,marketPrice:price,marketAgeMs:series?.livePriceObservation?Math.max(Date.now()-series.livePriceObservation.receivedAt,Date.now()-series.livePriceObservation.observedAt):undefined});
  if(!s||!c||running.current||!isReady({accountId,contractId})||ticket||edit&&action.kind!=='modify'||protectedReview&&action.kind!==protectedReview.kind)return;
  if((settlingRef.current||s.locked())&&(!s.canContinue?.(action)||!skipPracticeConfirmation(action,scope.current?.confirmationPreferences,false)))return;
  traceOperation.current=operation;manualActionTiming.current={operation,startedAt:actionStarted};running.current=true;setBusy(true);setError('');setTicket(null);setResult('');setReconcileDetails(null);previewDuration.current=null;
  try{
   // Do not bypass the explicit native-bracket attestation path. Ordinary
   // saved opt-outs can use the guarded, single-snapshot direct action.
   if(!['protectedAdd','protectedReduce','protectedClose','nativeGroupClose','nativeGroupReduce','nativeTargetExit','nativeUnitEntry','nativeUnitMove'].includes(action.kind)&&skipPracticeConfirmation(action,scope.current?.confirmationPreferences,false)){
    await executeTicket(s,c,null,action);
    return;
   }
   const at=performance.now();tradingTrace.record('preview-start',{operation,action:action.kind});const next=await (action.kind==='nativeUnitMove'?s.previewNativeMove(action):s.preview(action));tradingTrace.record('preview-end',{operation,durationMs:performance.now()-at,route:next.route});
   if(controller.current===c&&!c.signal.aborted){
    previewDuration.current=Math.round(performance.now()-at);
    // Only a saved opt-out and an explicit action in this active scope may
    // bypass the UI modal. The same guarded confirmation still reads fresh
    // state, validates identity and sends once. No effect-driven submission.
    if(chartRelease){
     // The explicit chart drop is the operator's instruction. The exact
     // prepared ticket still goes through the guarded confirmation engine,
     // including fresh scope/market checks and the durable attempt record.
     await executeChartTargetRelease(action,next,{
      active:()=>controller.current===c&&!c.signal.aborted&&session.current===s&&isReady({accountId,contractId})&&!s.locked()&&!settlingRef.current,
      execute:reviewed=>executeTicket(s,c,reviewed,null,actionStarted)
     });
    }else if(normalNative&&action.nativeBracketConfirmed===true){
     if(action.kind!=='nativeUnitEntry'||next.nativeUnitEntry!==true||next.route!=='Order/place'||next.body.size!==1||!isReady({accountId,contractId})||s.locked()||settlingRef.current)throw Error('Native entry context changed.');
     await executeTicket(s,c,next);
    }
    else if(skipPracticeConfirmation(action,scope.current?.confirmationPreferences,s.requiresSafetyConfirmation(next))&&isReady({accountId,contractId})&&!s.locked())await executeTicket(s,c,next);
    else setTicket(next);
   }
  }catch(e){tradingTrace.record('preview-error',{operation});if(controller.current===c&&!c.signal.aborted)setError((action.kind==='nativeUnitMove'&&Object.values(MOVE_REJECTIONS).includes(e?.message)||action.kind==='nativeTargetExit'&&Object.values(CHART_TARGET_REJECTIONS).includes(e?.message))?e.message:s.requestReport?.()?.lastRateLimit?'Provider API rate limit reached. No order sent. Allow the provider cooldown to expire.':'Preview unavailable. Verify the current Practice account, contract, order/position state and price. No order sent.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 // Diagnostic only. This is local control availability, never order authorization.
 useEffect(()=>{require('../../utils/recovery').record('entry-controls',unavailable?'unavailable':'ok');},[!!unavailable]);
 const canReview=connected&&deviceAuth?.has()&&!session.current?.recoveryOnly&&marketReady&&!busy&&(!settling&&!blocked||continuationReady)&&!ticket&&!edit&&!showEvidence;
 const canManage=canReview&&!protectedReview&&!trailDraft&&!bracketDraft;
 const canEditTrail=o=>{
  if(!canManage||settling||blocked||o?.providerType!==5||![1,6].includes(o.providerStatus)||o.fillVolume!==0||distanceTicks(o.trailDistance,spec.tickSize)===null)return false;
  if(!position)return orders.length===1&&o.parentOrderId==null&&o.linkedOrderId==null;
  const target=orders.find(r=>r.providerId!==o.providerId);
  return orders.length===2&&target?.providerType===1&&Number.isSafeInteger(o.parentOrderId)&&o.parentOrderId>0&&target.parentOrderId===o.parentOrderId&&orders.every(r=>[1,6].includes(r.providerStatus)&&r.quantity===position.quantity&&r.direction!==position.direction&&r.fillVolume===0)&&(o.linkedOrderId==null||o.linkedOrderId===target.providerId)&&(target.linkedOrderId==null||target.linkedOrderId===o.providerId);
 };
 const openTrail=(side='buy',level=null)=>{if(unavailable||position||orders.length)return;setTrailDraft({side,level:level===null?'':String(level),quantity});};
 const openBracket=(clicked=null)=>{
  if(unavailable||edit||position||orders.length)return;
  setBracketDraft({direction:clicked!==null&&clicked>price?'short':'long',type:clicked!==null?'limit':orderType,price:clicked!==null?String(clicked):orderPrice,quantity:String(quantity),stopKind:'fixed',stopTicks:'',targetTicks:'',confirmed:false});
 };
 const bracketConfig=bracketDraft?{mode:'auto-oco',stopKind:bracketDraft.stopKind,stopTicks:Number(bracketDraft.stopTicks),targetTicks:Number(bracketDraft.targetTicks)}:null;
 const bracketEntry=bracketDraft?{direction:bracketDraft.direction,type:bracketDraft.type,price:Number(bracketDraft.price),quantity:Number(bracketDraft.quantity)}:null;
 const bracketReady=!!bracketDraft?.confirmed&&!!bracketFields(bracketConfig)&&!position&&!orders.length&&practiceChartDraftAllowed({entryReady:canReview&&!blocked&&!settling&&!protectedReview&&!trailDraft,position,orders,price,spec,maxQuantity},bracketEntry);
 const stop=position&&orders.filter(o=>o.providerType===4&&[1,6].includes(o.providerStatus)&&!(o.fillVolume>0)&&o.direction!==position.direction&&o.quantity===position.quantity);
 const protectedCandidate=protectedControlCandidate(position,orders);
 // Dynamic OCO: the exit orders of this position as SL and TP lines.
 const bracketExit=o=>!!o&&!o.waiting&&bracketMode&&!!position&&[1,4].includes(o.providerType)&&o.parentOrderId==null&&o.direction!==position.direction&&[1,6].includes(o.providerStatus);
 const bracketSides=bracketMode&&position&&position.entryPrice>0?sidesOf({side:position.direction,size:position.quantity,averagePrice:position.entryPrice,tickSize:spec.tickSize,rows:orders.filter(bracketExit).map(o=>({id:o.providerId,kind:o.providerType===4?'stop':'target',price:o.rawPrice,quantity:o.quantity-(o.fillVolume>0?o.fillVolume:0)}))}):null;
 const bracketKindOf=o=>bracketSides&&bracketExit(o)?o.providerType===4?'stop':'target':null;
 const bracketNative=o=>{const kind=bracketKindOf(o);return !!kind&&bracketSides[kind].native?.id===o.providerId;};
 const bracketHidden=o=>bracketNative(o)&&bracketSides[bracketKindOf(o)].native.hidden;
 const splitLines=splitOpen(bracketSides);
 const nativeCloseAction=nativeCloseRequest({position,orders,price,spec});
 const coordinatedFullClose=position?coordinatedNativeRequest({contractId,position,orders,spec},position.quantity):null;
 const closeAllowed=bracketMode||!orders.length||!!coordinatedFullClose||!!nativeCloseAction||protectedCloseAvailable(position,orders);
 const reviewProtected=(kind,amount=position?.quantity)=>{const key=protectedReviewKey(position,orders);if(canManage&&key)setProtectedReview({kind,key,positionId:position.providerId,quantity:amount,originalQuantity:position.quantity});};
 const be=bracketSides?!!bracketSides.stop.native:!!(position&&stop?.length===1&&orders.filter(o=>o.providerType===4&&[1,6].includes(o.providerStatus)&&o.direction!==position.direction).length===1&&Number.isFinite(position.entryPrice)&&Number.isFinite(stop[0].rawPrice));
 const nativeConfig=compactMode?{enabled:true,stopTicks:STANDBY_TICKS,targetTicks:STANDBY_TICKS}:{enabled:nativeEnabled&&!bracketMode,stopTicks:Number(nativeStop),targetTicks:Number(nativeTarget)};
 const draftState={contractId,entryReady:!unavailable&&!edit&&(!compactMode||price>STANDBY_TICKS*spec.tickSize),position,orders,price,spec,maxQuantity:bracketMode?Math.min(maxQuantity,BRACKET_MAX):maxQuantity,nativeEntry:nativeConfig,nativeEntryConfirmed,bracketMode};
 // Routine work on another order never greys out Buy and Sell; a tap then
 // waits its turn (orderTaps). Anything that may be a problem still does.
 const catchingUp=pausedNow&&!pausedLong&&readiness.code==='market-account',ownWork=(bracketBusy||settling)&&!workLong;
 const tapCanWait=bracketMode&&!edit&&(ownWork||otherOrder&&!otherOrderLong||catchingUp)&&(marketReady||catchingUp)&&(ownWork||!busy&&!blocked)&&
  ticketPrefsReady&&connected&&!!deviceAuth?.has()&&!session.current?.recoveryOnly&&!ticket&&!showEvidence&&!protectedReview&&!trailDraft&&!bracketDraft&&!closingAll;
 const tapState=tapCanWait?{...draftState,entryReady:true}:draftState;
 const saveNativeConfig=cfg=>{if(validNativeEntryPreference(cfg)){saveDraft({nativeEntry:cfg});}};
 const toggleNativeEntry=enabled=>{setNativeEnabled(enabled);setNativeEntryConfirmed(false);saveNativeConfig({...nativeConfig,enabled});};
 const saveBracketEntry=(enabled=bracketMode)=>{const stopTicks=ticksFromField(bracketStop),targetTicks=ticksFromField(bracketTarget);if(stopTicks!==undefined&&targetTicks!==undefined)saveDraft({bracketEntry:{enabled,stopTicks,targetTicks}});};
 const toggleBracketMode=enabled=>{setBracketMode(enabled);setError('');saveBracketEntry(enabled);};
 const compactReduce=draft=>compactMode&&nativeEntryConfirmed&&draftState.entryReady&&position&&draft.direction!==position.direction&&draft.type==='market'&&draft.quantity===1?nativeCloseUnitAction({position,orders,price,spec}):null;
 // Messages float above the Buy/Sell row or cover it while both buttons are
 // unavailable, so the ticket never jumps (owner direction 2026-12-28).
 // Successful actions show on the chart and in Open positions, not as text.
 const ticketNotice=workLong?{text:ownedTarget?'Checking target fill and remaining protection. Do not repeat.':'Waiting for TopstepX. Do not repeat the action.'}
  :connectingLong?{text:'Connecting…'}
  :!connected&&connectError?{text:'Could not connect · '+connectError,action:<button type="button" className="shrink-0 underline" disabled={!secure||!(blocked?recoverable:ready)} onClick={()=>{autoBindAttempt.current=true;void connect();}}>Retry</button>}
  :ticketPrefsError?{text:ticketPrefsError}
  :prefsLong?{text:'Loading saved order preferences…'}
  :otherOrderLong?{text:'Another device has an unfinished order. New orders wait until it is done.'}
  :reservation?.localReservation&&!reservation.sameScope?{text:'Reopen the earlier account and market to finish its order.'}
  :releaseLong?{text:'The server has not confirmed that your last order is finished.',action:<button type="button" className="shrink-0 underline" onClick={()=>void guard.retryRelease().then(()=>guard.status()).then(setReservation).catch(e=>setError(e.message))}>Retry</button>}
  :accountLong?{text:'Waiting for synchronized account data.'}
  :pausedLong?{text:'Paused · '+readiness.reason}
  :null;
 // While trading is closed the whole ticket is covered. Topstep flattens
 // everything before the close, so nothing can be left to manage (owner,
 // 2026-12-29). Not during the flattening window (closedTicketText).
 const ticketCover=(connected||!busy&&!connectError)&&!ownedTarget?closedTicketText(readiness):null;
 const ticketToast=closeAllResult&&closeAllResult.status!=='flat'&&closeAllResult.message?{key:'close-all',text:closeAllResult.message,tone:'error',onDismiss:()=>setCloseAllResult(null)}
  :trailWarning?{key:'trail:'+trailWarning,text:trailWarning,tone:'warning',onDismiss:()=>setTrailWarning('')}
  :drawingWarning?{key:'drawing:'+drawingWarning,text:drawingWarning,tone:'warning',onDismiss:()=>setDrawingWarning('')}
  :strategyWarning?{key:'strategy:'+strategyWarning,text:strategyWarning,tone:'warning',onDismiss:()=>setStrategyWarning('')}
  :null;
 const entryBlocked=direction=>{const draft={direction,type:orderType,quantity,price:Number(orderPrice)};return !compactReduce(draft)&&!practiceChartDraftAllowed(tapState,draft);};
 const preview=(direction,draft={direction,type:orderType,quantity,price:Number(orderPrice)})=>{
  if(draft.direction!==direction)return;
  if(bracketMode){
   const kind=bracketDraftKind(draftState,draft);
   if(kind==='wait'){bracketWait(direction,draft);return;}
   if(kind==='line'){const seen=bracketSeen();const join=draft.type==='join';void runBracket(engine=>engine.exitLine({kind:join||draft.type==='limit'?'target':'stop',...(join?{join}:{price:snapReplayPrice(draft.price,spec)}),quantity:draft.quantity,seen}));return;}
   if(kind==='open'||kind==='add'){bracketEnter(direction,draft.quantity);return;}
   if(kind){const seen=bracketSeen();void runBracket(engine=>engine.reduce({quantity:draft.quantity,seen}));return;}
   return;
  }
  const coordinated=coordinatedNativeDraft(draftState,draft);if(coordinated){void coordinatedClose(coordinated,'market-opposite');return;}
  const reduce=compactReduce(draft);if(reduce){void previewAction(reduce);return;}
  if(!practiceChartDraftAllowed(draftState,draft))return;
  const {type,quantity:amount}=draft;
  if(nativeConfig.enabled){const action=nativeEntryAction(draftState,draft);if(action)void previewAction(action,false,true);return;}
  if(orders.length){const kind=protectedMarketAction(position,orders,direction,amount,type);if(kind)reviewProtected(kind,amount);return;}
  if(position&&direction!==position.direction){
   void previewAction({kind:amount===position.quantity?'close':'partialClose',positionId:position.providerId,quantity:amount});
   return;
  }
  void previewAction({kind:'place',...(position?{positionId:position.providerId}:{}),side:direction==='long'?'buy':'sell',type:type==='stop_market'?'stop':type,quantity:amount,price:type==='market'?undefined:snapReplayPrice(draft.price,spec)});
 };
 const findOrder=key=>orders.find(o=>o.id===key||'provider:'+accountId+':order:'+o.providerId===key);
 const close=(key,gesture='ticket-close')=>{if(!canManage||!position||!closeAllowed||!(key===position.id||key==='provider:'+accountId+':position:'+position.providerId))return;if(bracketMode){const seen=bracketSeen();void runBracket(engine=>engine.reduce({quantity:position.quantity,seen}));return;}if(coordinatedFullClose){void coordinatedClose(coordinatedFullClose,gesture);return;}if(nativeCloseAction){void closeNative(nativeCloseAction);return;}if(orders.length)reviewProtected('protectedClose');else void previewAction({kind:'close',positionId:position.providerId});};
 // Removing TopstepX's own SL or TP moves it far away; it is never cancelled.
 const cancel=key=>{const o=findOrder(key),kind=bracketKindOf(o);if(o?.waiting){waiting({action:'cancel',orderId:o.providerId});return;}if(kind){void runBracket(engine=>engine.setLine({kind,orderId:o.providerId,ticks:null}));return;}if(canManage&&continuationAllows('cancel')&&o&&[1,4,5].includes(o.providerType)&&[1,6].includes(o.providerStatus)&&(o.providerType!==5||!settling&&!blocked))void previewAction({kind:'cancel',orderId:o.providerId,expectedSize:o.quantity,...(o.providerType===5?{expectedTrailDistance:o.trailDistance}:{expectedPrice:o.rawPrice})});};
 const modify=(key,nextPrice,previousPrice)=>{const o=findOrder(key),kind=bracketKindOf(o);
  if(o?.waiting&&nextPrice!==undefined)return waiting({action:'move',orderId:o.providerId,price:nextPrice});
  if(kind&&nextPrice!==undefined){
   const snapped=Number.isFinite(nextPrice)?snapReplayPrice(nextPrice,spec):null;
   if(!canManage||running.current||!(snapped>0)||snapped===o.rawPrice)return false;
   void runBracket(engine=>engine.setLine({kind,orderId:o.providerId,price:snapped}));
   return true;
  }
  if(!canManage||!continuationAllows('modify')||!o)return;if(o.providerType===5){if(nextPrice===undefined&&canEditTrail(o))setTrailDraft({orderId:o.providerId,side:o.direction==='long'?'buy':'sell',level:'',quantity:o.quantity,expectedTrailDistance:o.trailDistance});return;}if(o.fillVolume>0){setError('Cancel the unfilled remainder before changing a partially filled order.');return;}if(!editableOrder(o)||orders.some(child=>child.parentOrderId===o.providerId))return;
  if(nextPrice!==undefined){
   if(previousPrice!==undefined&&previousPrice!==o.rawPrice){setError('Order price changed. Review the current working order.');return;}
   const snapped=Number.isFinite(nextPrice)?snapReplayPrice(nextPrice,spec):null;
   if(Number.isFinite(snapped)&&snapped>0&&snapped!==o.rawPrice)void previewAction({kind:'modify',orderId:o.providerId,price:snapped,expectedPrice:o.rawPrice,expectedSize:o.quantity});
  }else setEdit({id:o.providerId,price:String(o.rawPrice),originalPrice:o.rawPrice,quantity:String(o.quantity),originalQuantity:o.quantity,resize:resizeableOrder({resizeEligible,position,orders},o)});
 };
 const openQuantityEditor=payload=>{
  const o=quantityClickOrder({ready:canManage&&continuationAllows('modify'),accountId,resizeEligible,position,orders},payload);
  if(!o){if(canManage)setError('Order context changed. Review the current working order.');return;}
  setEdit({id:o.providerId,price:String(o.rawPrice),originalPrice:o.rawPrice,quantity:String(o.quantity),originalQuantity:o.quantity,resize:true,quantityOnly:true});
 };
 const resize=(key,amount)=>{const o=findOrder(key);if(!o)return;
  const action=quantityAmendment({ready:canManage&&continuationAllows('modify'),accountId,resizeEligible,position,orders,maxQuantity},{orderId:key,quantity:o.quantity,price:o.rawPrice},amount);
  if(action)void previewAction(action);
 };
 // Quantity-only presets are actionable immediately. Custom input uses Apply.
 // Both still enter the same guarded path and honor the latest saved setting.
 const applyQuantityEdit=amount=>{
  if(!edit?.quantityOnly||busy||!continuationAllows('modify')||!marketReady||ticket||running.current)return;
  const action=quantityAmendment({ready:connected&&deviceAuth?.has()&&!session.current?.recoveryOnly,accountId,resizeEligible,position,orders,maxQuantity},{orderId:'provider:'+accountId+':order:'+edit.id,quantity:edit.originalQuantity,price:edit.originalPrice},amount);
  if(!action){setError('Order context or quantity changed. Review the current working order.');return;}
  setEdit(null);void previewAction(action);
 };
 // A gesture on a waiting entry or on one of its planned lines. A planned
 // line exists only in RR, so moving it sends nothing to TopstepX.
 const waiting=({action,orderId,tag,kind,price:level,entry})=>{
  if(!canManage||running.current||settlingRef.current||guard.blocked())return false;
  if(action==='cancel'){void runBracket(engine=>engine.cancelWaiting({orderId}));return true;}
  const snapped=level===null?null:snapReplayPrice(level,spec);
  if(snapped!==null&&!(snapped>0))return false;
  if(action==='move'){void runBracket(engine=>engine.moveWaiting({orderId,price:snapped}));return true;}
  const plan=waitingPlans.find(p=>p.tag===tag);if(!plan||action!=='plan')return false;
  const problem=text=>{setError(text);onBracketNotice?.({text});return false;};
  if(snapped!==null){
   if(!beyondEntry(plan.side,kind,snapped,entry))return problem((kind==='stop'?'SL':'TP')+' goes '+((plan.side==='long')===(kind==='target')?'above':'below')+' this order.');
   if(bracketDistanceIsNone(snapped,entry,spec.tickSize))return problem('That is too far from the order for '+(kind==='stop'?'an SL.':'a TP.'));
   if(snapped===plannedPrice(plan,kind,entry,spec.tickSize))return false;
  }
  setError('');onBracketNotice?.(null);
  void planStore.save({...plan,[kind]:snapped===null?null:{price:snapped}}).catch(()=>{if(scope.current)problem('The planned '+(kind==='stop'?'SL':'TP')+' could not be saved. It is where it was.');});
  return true;
 };
 // A gesture on one SL or TP line in the chart: move, split, merge, add or X.
 const bracketLine=({kind,orderId,shown,quantity:amount,price:level,ticks})=>{
  const row=orders.find(o=>'provider:'+accountId+':order:'+o.providerId===orderId),snapped=level===undefined?undefined:Number.isFinite(level)?snapReplayPrice(level,spec):NaN;
  if(!canManage||running.current||settlingRef.current||guard.blocked()||!row||bracketKindOf(row)!==kind||snapped!==undefined&&!(snapped>0))return false;
  // What the drag asked for, so a recording explains a refusal.
  tradingTrace.record('bracket-gesture',{bracketLine:kind,bracketCode:ticks===null?'remove':bracketHidden(row)?'add':amount?'split':'move',quantity:amount??shown,side:position.direction==='long'?'Long':'Short',size:position.quantity,averagePrice:position.entryPrice,marketPrice:price,...(snapped===undefined?{}:kind==='stop'?{stopPrice:snapped}:{limitPrice:snapped})});
  void runBracket(engine=>engine.setLine({kind,orderId:row.providerId,shown,...(amount===undefined?{}:{quantity:amount}),...(ticks===null?{ticks:null}:{price:snapped})}));
  return true;
 };
 const breakeven=()=>{if(bracketSides&&canManage&&be){const ticks=position.entryPrice/spec.tickSize,level=Number(((position.direction==='long'?Math.ceil(ticks-1e-8):Math.floor(ticks+1e-8))*spec.tickSize).toPrecision(14));if(position.direction==='long'?level<price:level>price)void runBracket(engine=>engine.setLine({kind:'stop',price:level,all:true}));else setError('Breakeven is not possible at the current price.');return;}if(canManage&&be)void previewAction({kind:'breakeven',orderId:stop[0].providerId,positionId:position.providerId,marketPrice:price});};
 // Trail: RR moves every visible SL line the same number of ticks while the
 // market moves the position's way. Only while RR is open here; otherwise the
 // lines stay where they are. Turns itself off when the position closes or
 // there is no SL left.
 const trailRef=useRef(null),[trailing,setTrailing]=useState(false);
 const canTrail=!!(bracketSides&&bracketSides.stop.lines.length&&canManage&&price>0);
 const stopTrail=()=>{trailRef.current=null;setTrailing(false);};
 const toggleTrail=()=>{
  if(trailRef.current){stopTrail();return;}
  if(!canTrail||!position)return;
  const t=createTrail({direction:position.direction,tickSize:spec.tickSize,stepTicks:TRAIL_STEP_TICKS,gapMs:TRAIL_GAP_MS});
  if(!t.start(price))return;
  trailRef.current={t,positionId:position.providerId,direction:position.direction};setTrailing(true);setError('');
 };
 useEffect(()=>{
  const tr=trailRef.current;if(!tr)return;
  if(!position||position.providerId!==tr.positionId||position.direction!==tr.direction||!bracketSides?.stop.lines.length){stopTrail();return;}
  const n=tr.t.due(price,Date.now());if(!n||!canManage||running.current)return;
  const seen=bracketSeen();
  void runBracket(async engine=>{
   const r=await engine.trailStops({ticks:n,seen});
   if(r.status==='done')tr.t.done(n,Date.now());
   // The market came back since: try again on the next move, quietly.
   if(r.code==='too-close')return {status:'done',message:''};
   if(r.status!=='done'&&trailRef.current===tr)stopTrail();
   return r;
  },canManage,true,null,true);
 });
 useLayoutEffect(()=>{
  if(!actionRef)return;
  chartMenuState.current={...draftState,accountId,contractId,resizeEligible,ready:canManage,quantity,presets:quantityPresets,openTrail,openBracket,canEditTrail,canClose:closeAllowed,canBreakeven:be,canTrail,trailing,toggleTrail,isHidden:bracketHidden,submit:draft=>preview(draft.direction,draft),modify,resize,cancel,close:key=>close(key,'chart-menu-close'),breakeven,reject:setError};
  const actions={contractId,accountId,modify,cancel,bracketLine,waiting,close:key=>close(key,'chart-position-x'),openQuantityEditor,nativeMove:intent=>{if(!canManage||blocked||settling||!position)return false;if(!Number.isSafeInteger(intent.moveQuantity)||intent.moveQuantity<1||intent.moveQuantity>intent.quantity||intent.moveQuantity>3)return false;const next=snapReplayPrice(intent.price,spec);if(!Number.isFinite(next)||next<=0)return false;const action={...intent,positionId:position.providerId,price:next,marketPrice:price};const exit=coordinatedCrossMarketRequest({contractId,position,orders,spec,price},action);if(exit){if(exit.request){void coordinatedClose(exit.request,'chart-cross-market');return true;}setError(CROSS_MARKET_REJECTIONS[exit.error]);return false;}void previewAction({...action,kind:'nativeUnitMove'});return true;},chartMenuItems:(context,options)=>practiceChartMenu(context,()=>chartMenuState.current,options)};
  actionRef.current=actions;
  return()=>{chartMenuState.current=null;if(actionRef.current===actions)actionRef.current=null;};
 });
 useLayoutEffect(()=>{onBracketMode?.(bracketMode);return()=>onBracketMode?.(false);},[bracketMode,onBracketMode]);
 useLayoutEffect(()=>{onQuantityPresets?.(quantityPresets);},[quantityPresets,onQuantityPresets]);
 useLayoutEffect(()=>{onAvailability?.(canManage);return()=>onAvailability?.(false);},[canManage,onAvailability]);
 // Tell the chart when a gesture has finished, so a pending drag display
 // snaps back at once on a refusal and otherwise waits for the new book.
 const gestureActive=useRef(false),gestureError=useRef('');
 useEffect(()=>{const active=busy||settling||!!ticket,fresh=!!error&&error!==gestureError.current;gestureError.current=error;if(gestureActive.current&&!active)onGestureSettled?.({failed:!!error});else if(!active&&fresh)onGestureSettled?.({failed:true});gestureActive.current=active;},[busy,settling,ticket,error,onGestureSettled]);
 useEffect(()=>{tradingTrace.record('controls',{available:canManage,ready,blocked,busy,settling,connected,marketReady,stale:staleSnapshot,reason:readiness.code});},[canManage,ready,blocked,busy,settling,connected,marketReady,staleSnapshot,readiness.code]);
 async function runScenario(source){
  if(!practiceAccount)return;
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||settlingRef.current||s.locked()||!canManage||!ticketPrefsReady||!workspaceVisible||document.visibilityState!=='visible'||tradingTrace.isRecording()||compactMode||bracketMode||position||orders.length)return;
  let run,suite=false;
  try{
   const reviewed=parsePracticeTest(source),native=reviewed.native;suite=reviewed.kind==='suite';
   if(native?!(instrument==='MGC'&&nativeEnabled&&nativeEntryConfirmed):nativeEnabled)throw Error('Scenario mode mismatch.');
   const live=()=>controller.current===c&&!c.signal.aborted;
   // Every scenario of a suite gets its own fresh single-scenario runner with
   // the same scope, attestation and adapter; each one checks the flat book.
   const createRun=(scenarioSource,onProgress,trace=tradingTrace)=>createAutomatedScenario({source:scenarioSource,nativeAttested:native&&nativeEntryConfirmed,trace,setOperation:v=>{traceOperation.current=v;},
    active:()=>controller.current===c&&!c.signal.aborted&&session.current===s&&scope.current?.workspaceVisible===true&&scope.current?.accountId===accountId&&scope.current?.contractId===contractId&&deviceAuth?.has()&&document.visibilityState==='visible',
    mark:()=>isReady({accountId,contractId})?scope.current?.series?.price:null,
    adapter:{locked:s.locked,rateLimited:()=>!!s.requestReport?.()?.lastRateLimit,readBook:s.readScenarioBook,preview:s.preview,submitReviewed:s.confirmPracticeCommand,coordinatedClose:s.coordinatedCloseExperiment,reconcile:s.reconcileScenario,canRetry:s.canRetryVerification,diagnostic:s.diagnostic},
    onProgress:value=>{if(live())onProgress(value);}
   });
   if(suite){
    let snapshot=null;
    // Learning mode: read-only flat check (shared with the engine tests).
    const recoverFlat=readOnlyFlatRecovery(()=>session.current===s?s:null,{live});
    run=createAutomatedSuite({suite:reviewed.suite,trace:tradingTrace,recoverFlat,onProgress:value=>{snapshot=value;if(live())setScenarioResult(value);},
     createRun:(scenarioSource,i,trace)=>createRun(scenarioSource,value=>setScenarioResult({...(snapshot??{schema:'rr-practice-automated-suite-result-v1',name:reviewed.suite.name,scenarios:[],durationMs:0}),status:'running',message:'Scenario '+(i+1)+' of '+reviewed.suite.scenarios.length+': '+value.message,scenarios:[...(snapshot?.scenarios??[]),value]}),trace)});
   }else run=createRun(source,setScenarioResult);
  }catch{setScenarioResult({status:'stopped',message:'Invalid scenario. No order sent.',steps:[]});return;}
  scenarioLate.current=null;scenarioRun.current=run;running.current=true;setScenarioActive(true);setBusy(true);setError('');setResult('');setReconcileDetails(null);
  saveScenario(source,null);
  try{const report=await run.run();if(controller.current===c&&!c.signal.aborted){
   saveScenario(source,report);
   // Late native-exit annotation applies to a single scenario only; a suite
   // stops at its first unverified scenario and is never resumed.
   const key=suite?null:pendingScenarioExitKey(report,guard.recovery()?.record);
   if(key)scenarioLate.current={source,report,key,stoppedAt:performance.now(),operation:run.pendingTraceOperation(),finishTrace:run.finishTrace};
  }}
  catch{if(controller.current===c&&!c.signal.aborted)setScenarioResult({status:'stopped',message:'Run unavailable. Check TopstepX.',steps:[]});}
  finally{
   if(scenarioRun.current===run)scenarioRun.current=null;
   running.current=false;
   if(controller.current===c&&!c.signal.aborted){setScenarioActive(false);setBusy(false);setReconcileDetails(s.diagnostic());refresh?.();}
  }
 }
 // In a Combine or XFA every entry goes through the bracket engine, with its
 // checks. The older order path may still make a waiting order larger.
 async function checkOlderPath(change){
  if(practiceAccount||!change?.command)return;
  const {route,body}=change.command;
  if(route==='Order/place')throw Error('This order type is only available in Practice accounts. Nothing was sent.');
  if(route!=='Order/modify'||body.size===undefined)return;
  const old=change.context?.orders?.find(o=>o.id===body.orderId);
  if(!old)throw Error('Order context changed. Nothing was sent.');
  if(body.size<=old.size)return;
  const problem=await entryCheck({book:await directIo(accountId).readBook(),direction:old.side===0?'long':'short',quantity:body.size-old.size});
  if(problem)throw Error(problem);
 }
 function directIo(id){return createPracticeDirectIo({accountId:id,getToken:()=>deviceAuth.get({secure}),authorize:()=>deviceAuth.authorize(),fetcher:createPracticeRequestTrace((...a)=>fetch(...a),Date.now,deviceAuth.recordTraffic).fetch});}
 // Direct provider access for Close all and the independent-order tests. It
 // needs neither the trading session, the mirror nor RR's stored order state.
 function directTools(){
  if(directRef.current?.deviceAuth===deviceAuth&&directRef.current.accountId===accountId)return directRef.current;
  const io=directIo(accountId);
  // The provider's own account list decides once per session that RR may trade here.
  let verified=null;const verify=()=>verified??=io.verifyPractice().catch(e=>{verified=null;throw e;});
  return directRef.current={deviceAuth,accountId,io,verify,closeAll:createPracticeCloseAll({io})};
 }
 // Dynamic OCO on Position Brackets. One action at a time under the shared
 // device lock; the engine reads, sends once and reads the result.
 // still: no busy state on screen, for Trail's repeated small moves.
 async function runBracket(task,allowed=canManage,quiet=false,other=null,still=false){
  if(!allowed||running.current||settlingRef.current||guard.blocked()){if(!quiet)tradingTrace.record('bracket-result',{bracketStatus:'not-started'});return null;}
  running.current=true;if(!still){setBusy(true);setBracketBusy(true);}if(!quiet){setError('');setResult('');onBracketNotice?.(null);}
  // Problems are shown on the chart too: that is where the finger is.
  const problem=text=>{const message=text&&other?friendlyContract(other.contractId)+': '+text:text;if(message)tapFailed.current=true;setError(message);if(message)onBracketNotice?.({text:message});};
  try{
   // The stream's report of an order that has finished, when the stream is
   // whole; null sends the engine to TopstepX instead.
   const streamOrder=orderId=>streamFinishedOrder(getPracticeFastView?.(),accountId,orderId);
   const tools=directTools(),engine=createBracketTrading({io:{...tools.io,streamOrder},contractId:other?.contractId??contractId,tickSize:other?.tickSize??spec.tickSize,plans:planStore,entryCheck,allowSplit:practiceAccount,
    quote:()=>{const s=scope.current;return !other&&s?.contractId===contractId?freshExecutableQuote(s.series?.liveQuoteObservation,contractId):null;},
    mark:()=>{if(other)return null;const s=scope.current;return s&&s.contractId===contractId&&practiceMarketReadiness(true,s.series,s.instrument,contractId).ready?s.series.price:null;}});
   const outcome=await guard.runNew(async()=>{await tools.verify();return task(engine);});
   tradingTrace.record('bracket-result',{bracketStatus:outcome.status,bracketCode:outcome.code});
   if(scope.current){if(quiet&&!outcome.message)return outcome;if(outcome.status==='done')setResult(outcome.message);else problem(outcome.message);}
   return outcome;
  }catch{tradingTrace.record('bracket-result',{bracketStatus:'failed'});if(scope.current&&!quiet)problem('Nothing confirmed. RR could not start or finish this action. Check TopstepX before trying again.');}
  finally{running.current=false;if(scope.current){if(!still){setBusy(false);setBracketBusy(false);}refresh?.();}}
  return null;
 }
 // After a fill, a reload or on another device the separate orders of a split
 // can cover too much. RR puts that right once per book state, and tries again
 // a few times if TopstepX's answers do not settle.
 const tidied=useRef({key:null,tries:0}),[tidyTurn,setTidyTurn]=useState(0);
 const tidyKey=bracketMode&&(position?needsTidy(bracketSides):orders.some(o=>!o.waiting&&[1,4].includes(o.providerType)&&o.parentOrderId==null))?JSON.stringify([position?.quantity??0,position?.direction??null,orders.map(o=>[o.providerId,o.quantity,o.rawPrice])]):null;
 useEffect(()=>{
  if(!tidyKey||!canManage||staleSnapshot||running.current)return;
  const last=tidied.current;if(last.key===tidyKey&&last.tries>=3)return;
  // RR's own change is often still arriving here. Only a state that lasts is
  // looked at; a new one starts the wait again.
  const timer=setTimeout(()=>{
   if(running.current)return;
   tidied.current={key:tidyKey,tries:last.key===tidyKey?last.tries+1:1};
   void runBracket(async engine=>{const r=await engine.tidy();if(r.status==='done')tidied.current={key:tidyKey,tries:3};return r;},canManage,true).then(()=>setTimeout(()=>{if(scope.current)setTidyTurn(n=>n+1);},3000));
  },TIDY_WAIT_MS);
  return()=>clearTimeout(timer);
 },[tidyKey,canManage,staleSnapshot,tidyTurn]);
 // A waiting entry filled, or the position it was to add to is gone. Also
 // looked at when RR opens again. A new state is looked at almost at once.
 const myPlans=waitingPlans.filter(p=>p.accountId===accountId&&p.contractId===contractId),settled=useRef({key:null,tries:0}),settleSeen=useRef({key:null,at:0}),[settleTurn,setSettleTurn]=useState(0);
 const waitPosition=position?{side:position.direction,size:position.quantity}:null,waitOrders=orders.map(o=>({id:o.providerId,fillVolume:o.fillVolume}));
 const settleNow=myPlans.length&&needsSettle(myPlans,waitPosition,waitOrders)?settleKey(myPlans,waitPosition,waitOrders):null;
 useEffect(()=>{
  if(!settleNow||!canManage||staleSnapshot||running.current)return;
  const last=settled.current,tries=last.key===settleNow?last.tries:0;if(tries>=4)return;
  if(settleSeen.current.key!==settleNow){settleSeen.current={key:settleNow,at:performance.now()};tradingTrace.record('waiting-settle',{stage:'seen'});}
  const timer=setTimeout(()=>{
   if(running.current)return;
   tradingTrace.record('waiting-settle',{stage:'start',durationMs:performance.now()-settleSeen.current.at});
   settled.current={key:settleNow,tries:tries+1};
   void runBracket(engine=>engine.settle(),canManage,true).then(()=>setTimeout(()=>{if(scope.current)setSettleTurn(n=>n+1);},2000));
  },tries?1000:50);
  return()=>clearTimeout(timer);
 },[settleNow,canManage,staleSnapshot,settleTurn]);
 // Placed on another device: get its plan.
 const strangers=bracketMode&&ticketPrefsReady?bookOrders.filter(o=>[1,4].includes(o.providerType)&&o.parentOrderId==null&&!waitingPlans.some(p=>p.orderId===o.providerId)).map(o=>o.providerId).sort((a,b)=>a-b).join():'';
 useEffect(()=>{if(!strangers)return;const t=setTimeout(()=>{void planStore.load().catch(()=>{});},1500);return()=>clearTimeout(t);},[strangers]);
 // The same for markets that are not on screen: a line can fill there while
 // another market is being traded. This market being closed does not matter.
 const otherTidied=useRef(new Map()),otherJob=otherTidy?.find(m=>{const last=otherTidied.current.get(m.contractId);return last?.key!==m.key||last.tries<3;})??null;
 const canTidyOther=connected&&!!deviceAuth?.has()&&!session.current?.recoveryOnly&&!busy&&!settling&&!blocked&&!ticket&&!staleSnapshot;
 useEffect(()=>{
  if(!otherJob||!canTidyOther)return;
  const timer=setTimeout(()=>{
   if(running.current)return;
   const last=otherTidied.current.get(otherJob.contractId),note=tries=>otherTidied.current.set(otherJob.contractId,{key:otherJob.key,tries});
   note(last?.key===otherJob.key?last.tries+1:1);
   void runBracket(async engine=>{const s=otherJob.settle?await engine.settle():null,r=await engine.tidy();if(r.status==='done'&&s?.status!=='unclear')note(3);return s?.message?s:r;},true,true,otherJob).then(()=>setTimeout(()=>{if(scope.current)setTidyTurn(n=>n+1);},3000));
  },TIDY_WAIT_MS);
  return()=>clearTimeout(timer);
 },[otherJob?.key,canTidyOther,tidyTurn]);
 const bracketSeen=()=>position?{side:position.direction,size:position.quantity}:null;
 // Same optional journal evidence as the other entries.
 function entryEvidence(direction,amount){
  const selected=scope.current?.strategySelection,recorded=scope.current?.onStrategyRecorded,observedAt=Date.now(),identity={connectionId,accountId,contractId,directAction:{kind:'place',side:direction==='long'?'buy':'sell',quantity:amount},ticket:null,now:()=>observedAt};
  const drawings=captureLiveEntryDrawings({...identity,capture:drawingSnapshotRef?.current}),strategy=captureLiveEntryStrategy({...identity,selection:selected});
  return ack=>{
   if(drawings)void saveLiveEntryDrawings(drawings,ack).then(saved=>{if(scope.current)setDrawingWarning(saved?'':'Order submitted. Optional original drawings could not be saved.');});
   if(strategy)void saveLiveEntryStrategy(strategy,ack).then(saved=>{if(!scope.current)return;setStrategyWarning(saved?'':'Order acknowledged. Original checklist could not be saved; answers retained.');if(saved)recorded?.(selected);});
  };
 }
 function bracketEnter(direction,amount,wait=null){
  const stopTicks=ticksFromField(bracketStop),targetTicks=ticksFromField(bracketTarget);
  if(stopTicks===undefined||targetTicks===undefined){setError('Check the SL and TP fields. Nothing was sent.');return;}
  const entry={direction,quantity:amount,seen:bracketSeen(),stopTicks,targetTicks,onSent:entryEvidence(direction,amount)};
  void runBracket(engine=>wait?engine.placeWaiting({...entry,...wait}):engine.enter(entry));
 }
 const taps=useRef(null),tapFailed=useRef(false),[tapsWaiting,setTapsWaiting]=useState(false);taps.current??=createOrderTaps();
 const tapReady=()=>!running.current&&!settlingRef.current&&!guard.blocked()&&draftState.entryReady&&canManage;
 const pressEntry=direction=>{
  if(!bracketMode){preview(direction);return;}
  if(!taps.current.accept(direction)||entryBlocked(direction))return;
  if(!taps.current.size&&tapReady()){preview(direction);return;}
  const stopTicks=ticksFromField(bracketStop),targetTicks=ticksFromField(bracketTarget);
  if(stopTicks===undefined||targetTicks===undefined){setError('Check the SL and TP fields. Nothing was sent.');return;}
  if(!taps.current.size){tapFailed.current=false;setError('');}
  const draft={direction,type:orderType,quantity,...(['market','join'].includes(orderType)?{}:{price:snapReplayPrice(Number(orderPrice),spec)})};
  const waitedFor=running.current||settlingRef.current||ownWork?'order':otherOrder?'device':catchingUp?'account':null;
  if(taps.current.add({waitedFor,draft,seen:bracketSeen(),maxQuantity:draftState.maxQuantity,stopTicks,targetTicks,onSent:entryEvidence(direction,quantity)}))setTapsWaiting(true);
 };
 // Always the newest render: the order before may just have ended.
 const tapStep=useRef(null);tapStep.current=()=>{
  const next=taps.current.step({ready:tapReady(),failed:tapFailed.current||!!error||blocked&&!busy&&!settling});
  if(next?.dropped){const text=droppedTapText(next);setError(was=>was?was+' '+text:text);}
  if(next?.send){const {at,waitedFor,...tap}=next.send;void runBracket(engine=>engine.press(tap));}
  if(!taps.current.size)setTapsWaiting(false);
 };
 useEffect(()=>{if(!tapsWaiting)return;const timer=setInterval(()=>tapStep.current(),50);return()=>clearInterval(timer);},[tapsWaiting]);
 const bracketWait=(direction,draft)=>bracketEnter(direction,draft.quantity,draft.type==='join'?{type:'limit',join:true}:{type:draft.type==='limit'?'limit':'stop',price:snapReplayPrice(draft.price,spec)});
 async function closeEverything(){
  if(!deviceAuth||!secure||closingAll)return;
  if(!closeAllArmed){setCloseAllArmed(true);setCloseAllResult(null);return;}
  setCloseAllArmed(false);setClosingAll(true);taps.current.clear();scenarioRun.current?.stop();
  // Hold new ticket actions while closing, without waiting for a stuck one.
  const hold=!running.current;if(hold)running.current=true;
  try{const r=await directTools().closeAll.run();if(scope.current)setCloseAllResult(r);refresh?.();}
  finally{if(hold)running.current=false;if(scope.current)setClosingAll(false);}
 }
 async function runIndependent({side,tests}){
  if(!practiceAccount||!canManage||running.current||settlingRef.current||position||orders.length||instrument!=='MGC'||compactMode||!workspaceVisible||document.visibilityState!=='visible')return;
  let run,awake=null;
  const show=value=>{try{window.localStorage.setItem(INDEPENDENT_KEY,JSON.stringify(value));}catch{}if(scope.current)setIndependentResult(value);};
  running.current=true;setIndependentActive(true);setBusy(true);setError('');setResult('');
  try{
   const tools=directTools();
   run=createIndependentOrderTests({io:tools.io,closeAll:tools.closeAll,contractId,tickSize:spec.tickSize,side,tests,onProgress:show,
    active:()=>{const s=scope.current;return !!s&&s.workspaceVisible&&s.accountId===accountId&&s.contractId===contractId&&deviceAuth.has()&&document.visibilityState==='visible';},
    // The tests read the account directly; only the price comes from the stream.
    mark:()=>{const s=scope.current;return s&&s.contractId===contractId&&practiceMarketReadiness(true,s.series,s.instrument,contractId).ready?s.series.price:null;}});
   scenarioRun.current={stop:run.stop,canSend:()=>false};
   // A phone that locks its screen would stop the run.
   try{awake=await navigator.wakeLock?.request('screen');}catch{}
   await guard.runNew(run.run);
  }catch{show({schema:INDEPENDENT_SCHEMA,name:'Independent orders',side,status:'stopped',message:'The tests could not start or finish. Check TopstepX; use Close all if anything is open.',tests:[],durationMs:0});}
  finally{
   try{await awake?.release();}catch{}
   scenarioRun.current=null;running.current=false;
   if(scope.current){setIndependentActive(false);setBusy(false);refresh?.();}
  }
 }
 async function coordinatedClose(request,gesture){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||settlingRef.current||s.locked()||!isReady({accountId,contractId}))return;
  const operation=tradingTrace.nextOperation();traceOperation.current=operation;
  const actionAt=performance.now();tradingTrace.record('action',{operation,action:request.retireTargetId?'partialClose':'close',quantity:request.quantity??1,position:request.positionId,gesture});
  running.current=true;setBusy(true);setSettling(true);setError('');setResult('');setReconcileDetails(null);
  try{
   const started=performance.now();
   tradingTrace.record('submit-start',{operation,route:request.retireTargetId?'Position/partialCloseContract':'Position/closeContract'});
   const ack=await s.coordinatedCloseExperiment(request);
   if(controller.current!==c||c.signal.aborted)return;
   tradingTrace.record('ack',{operation,...ack.timings,source:ack.preflightSource,acknowledged:ack.acknowledged===true,actionToAckMs:Math.round(performance.now()-actionAt)});
   tradingTrace.record('verify-start',{operation,attempt:1});
   let verified=await s.reconcile();
   if(verified.locked&&!s.requestReport?.()?.lastRateLimit){
    await new Promise(resolve=>setTimeout(resolve,250));
    if(controller.current===c&&!c.signal.aborted)verified=await s.reconcile();
   }
   if(controller.current!==c||c.signal.aborted)return;
   tradingTrace.record('verify-end',{operation,durationMs:performance.now()-started,...s.diagnostic(),outcome:verified.outcome,locked:verified.locked});
   setReconcileDetails(s.diagnostic());
   if(verified.outcome==='protected-flat-confirmed'&&!verified.locked)setResult('Position closed · native protection cancelled.');
   else if(verified.outcome==='protected-reduced'&&!verified.locked)setResult('Position reduced · remaining native protection verified.');
   else setError('Market close unresolved. Check position and orders in TopstepX immediately; do not repeat.');
   refresh?.();
  }catch{if(controller.current===c&&!c.signal.aborted){setReconcileDetails(s.diagnostic());setError(guard.blocked()?'Market close unresolved. Check TopstepX immediately; do not repeat.':'Market close unavailable. No request sent.');}}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted){setBusy(false);setSettling(false);}}
 }
 async function closeNative(request){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||settlingRef.current||s.locked()||!isReady({accountId,contractId}))return;
  const operation=tradingTrace.nextOperation();traceOperation.current=operation;
  tradingTrace.record('action',{operation,action:'close',quantity:request.quantity,position:request.positionId,marketPrice:price});
  running.current=true;setBusy(true);setSettling(true);setError('');setResult('');setReconcileDetails(null);
  try{
   const started=performance.now(),batch=await s.closeNativePosition(request);
   if(controller.current!==c||c.signal.aborted)return;
   tradingTrace.record('verify-end',{operation,durationMs:performance.now()-started,outcome:batch.outcome,previousQuantity:request.quantity,currentQuantity:batch.outcome==='native-position-closed'?0:undefined,completedSteps:batch.completedSteps,totalSteps:batch.totalSteps,reason:batch.reason,locked:batch.locked});
   setReconcileDetails(s.diagnostic());
   if(batch.outcome==='native-position-closed')setResult('Position closed · all native pairs verified.');
   else setError('Close stopped after '+batch.completedSteps+' of '+batch.totalSteps+' verified contracts. Check the actual remaining position and orders in TopstepX. No further close was sent.');
   refresh?.();
  }catch{if(controller.current===c&&!c.signal.aborted)setError(guard.blocked()?'Close outcome unresolved. Check TopstepX; do not repeat.':'Close unavailable: account, price or native pairs changed. No further order sent.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted){setBusy(false);setSettling(false);}}
 }
 async function submit(){
  const s=session.current,c=controller.current,selectedTicket=ticket;
  if(!s||!c||!selectedTicket||running.current||settlingRef.current||s.locked()||!isReady({accountId,contractId}))return;
  running.current=true;setBusy(true);
  try{await executeTicket(s,c,selectedTicket);}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted){setTicket(null);setBusy(false);}}
 }
 async function executeTicket(s,c,selectedTicket,directAction=null,gestureStarted=null){
  const operation=traceOperation.current??tradingTrace.nextOperation(),submitStarted=performance.now(),actionStarted=manualActionTiming.current?.operation===operation?manualActionTiming.current.startedAt:null;
  tradingTrace.record('submit-start',{operation,route:selectedTicket?.route,action:directAction?.kind});
  setError('');setTrailWarning('');setReconcileDetails(null);setResult('');setSettling(true);setSettlingSlow(false);
  try{
   if(selectedTicket?.nativeBatchMove){
    const batch=await s.confirmNativeMoveBatch(selectedTicket);
    if(controller.current===c&&!c.signal.aborted){setReconcileDetails(s.diagnostic());setSettling(false);setSettlingSlow(false);if(batch.outcome==='native-batch-moved')setResult('Native exit move verified · '+batch.completedSteps+' amendments.');else if(batch.reason==='request-budget')setError('Native move not sent: temporarily insufficient API capacity for all amendments. Existing protection is unchanged by this action; drag again after the request window clears.');else setError('Native move stopped after '+batch.completedSteps+' of '+batch.totalSteps+' verified amendments. Check the actual protection in TopstepX; do not repeat the original gesture. No further requests were sent.');refresh?.();}return;
   }
   // Optional bounded observation at the explicit submission action.
   // No local or provider network call is awaited before the existing send.
   streamReport.current=null;
   streamAtAction.current={view:streamViewRef.current,at:Date.now()};
   const captureStarted=performance.now();
   const selected=scope.current?.strategySelection,recorded=scope.current?.onStrategyRecorded;
   const observedAt=Date.now(),identity={connectionId,accountId,contractId,directAction,ticket:selectedTicket,now:()=>observedAt};
   const observation=captureLiveEntryDrawings({...identity,capture:drawingSnapshotRef?.current});
   const strategyObservation=captureLiveEntryStrategy({...identity,selection:selected});
   const at=performance.now(),drawingCaptureMs=Math.round(at-captureStarted),ack=directAction?await s.submitDirect(directAction,()=>scope.current?.confirmationPreferences):await s.confirmPracticeCommand(selectedTicket);
   if(observation&&ack.acknowledged===true&&ack.orderId!=null)
    void saveLiveEntryDrawings(observation,ack).then(saved=>{if(scope.current&&controller.current===c&&!c.signal.aborted)setDrawingWarning(saved?'':'Order submitted. Optional original drawings could not be saved.');});
   if(strategyObservation&&ack.acknowledged===true&&ack.orderId!=null)
    void saveLiveEntryStrategy(strategyObservation,ack).then(saved=>{
     if(!scope.current||controller.current!==c||c.signal.aborted)return;
     setStrategyWarning(saved?'':'Order acknowledged. Original checklist could not be saved; answers retained.');
     if(saved)recorded?.(selected);
    });
   if(controller.current===c&&!c.signal.aborted){
    if(ack.reviewTicket){previewDuration.current=Math.round(performance.now()-at);setSettling(false);setResult('');setTicket(ack.reviewTicket);return;}
    const ackAt=performance.now();
    const measured={drawingCaptureMs,previewMs:previewDuration.current,direct:!!directAction,preflightSource:ack.preflightSource??'rest',...(ack.fastAnchorSource?{fastAnchorSource:ack.fastAnchorSource}:{}),...(ack.fastFallbackReason?{fastFallbackReason:ack.fastFallbackReason}:{}),...ack.timings,...manualTradingPhases({actionStarted,submitStarted,at:ackAt,phase:'ack'}),...(gestureStarted!==null?{gestureToAckMs:Math.round(ackAt-gestureStarted)}:{}),streamComparison:streamReport.current,streamReceiptAtAck:s.streamReceipt?.()??null};
    tradingTrace.record('ack',{operation,...measured,source:measured.preflightSource,acknowledged:ack.acknowledged===true});
    for(const report of [measured.streamComparison?.atAction,measured.streamComparison?.afterPreflight])if(report)tradingTrace.record('stream-comparison',{operation,status:report.status,ageMs:report.ageMs,relayAgeMs:report.relayAgeMs,reasons:report.reasons});
    const observationAtAck=scope.current?.series?.livePriceObservation;tradingTrace.record('market',{operation,marketPrice:scope.current?.series?.price,sourceMs:observationAtAck?.observedAt,marketAgeMs:observationAtAck?Math.max(Date.now()-observationAtAck.receivedAt,Date.now()-observationAtAck.observedAt):undefined});setLatency(measured);
    // Foreground returns at acknowledgment. Provider state drives the chart;
    // the durable marker still protects subsequent sends until verification.
    const task={controller:c,gestureStarted,actionStarted,submitStarted,operation,compactEntry:compactMode&&selectedTicket?.nativeUnitEntry===true?{parentId:ack.orderId,body:selectedTicket.body}:null,wake:selectedTicket?.nativeTargetExit===true?createVerificationWake():null};settlingRef.current=task;setSettling(true);
    void settleAcknowledged(s,c,task,measured,captureStarted);
   }
  }catch{
   tradingTrace.record('submit-error',{operation,blocked:guard.blocked()});
   if(controller.current===c&&!c.signal.aborted){if(!settlingRef.current)setSettling(false);setResult('');setError(guard.blocked()?'Order outcome unresolved. Do not repeat it. Check TopstepX and reconcile.':'Order not submitted: confirmation expired, state changed or interlock unavailable. Review again.');}
  }
 }
 async function settleAcknowledged(s,c,task,measured,captureStarted){
  const active=()=>controller.current===c&&!c.signal.aborted&&settlingRef.current===task;
  const verifyAt=performance.now();
  const slow=setTimeout(()=>{if(active())setSettlingSlow(true);},1200);
  try{
   let standbyRecord=null;
   const verified=await verifyAcknowledgedInBackground({reconcile:async()=>{const result=await s.reconcile();if(result.outcome==='native-unit-filled'&&!result.locked)standbyRecord=result.standbyRecord??null;return result;},canRetry:()=>s.canRetryVerification()&&!s.requestReport?.()?.lastRateLimit,continuePending:()=>s.diagnostic()?.nativeTargetExit===true&&(s.diagnostic()?.targetStillWorking===true||s.diagnostic()?.targetRepricedWorking===true),active,wake:task.wake,operation:task.operation});
   if(!active())return;
   if(task.compactEntry&&verified.outcome==='native-unit-filled'&&standbyRecord?.parentId===task.compactEntry.parentId&&standbyRecord.accountId===accountId&&standbyRecord.contractId===contractId)onCompactVerified?.(standbyRecord);
   const verifiedAt=performance.now(),phases=manualTradingPhases({actionStarted:task.actionStarted,submitStarted:task.submitStarted,at:verifiedAt,phase:'verification'});
   tradingTrace.record('verify-end',{operation:task.operation,...s.diagnostic(),reason:s.diagnostic()?.targetPendingReason,outcome:verified.outcome,verificationAttempts:verified.attempts,verificationMs:verifiedAt-verifyAt,...phases});
   setReconcileDetails(s.diagnostic());
   setLatency({...measured,verificationMs:Math.round(verifiedAt-verifyAt),...phases,verificationAttempts:verified.attempts,verificationOutcome:verified.outcome??null,...(verified.failures?{verificationReadFailures:verified.failures}:{}),...(task.gestureStarted!==null?{gestureToVerificationMs:Math.round(performance.now()-task.gestureStarted),nativeTargetPendingReason:s.diagnostic()?.targetPendingReason??null}:{}),trailingDistance:s.diagnostic()?.trailingDistance??null,streamReceiptAtVerification:s.diagnostic()?.streamReceipt??null});
   if(verified.problem)setError(verified.problem);
   if(s.diagnostic()?.nativeGroupClose&&verified.outcome)setResult('Native OCO close verified · '+s.diagnostic().verifiedGroups+' surviving groups.');
   if(s.diagnostic()?.nativeGroupClose&&!verified.outcome)setError('Native OCO close unresolved. Check position and every remaining order in TopstepX immediately; do not repeat.');
   if(s.diagnostic()?.nativeUnitMove&&verified.outcome==='native-unit-moved')setResult('Native exit moved · all independent pairs verified.');
   if(s.diagnostic()?.nativeUnitMove&&!verified.outcome)setError('Native exit move unresolved. Check TopstepX protection immediately; do not repeat.');
   if(s.diagnostic()?.nativeUnitEntry&&verified.outcome==='native-unit-filled')setResult('Native unit verified · '+s.diagnostic().verifiedGroups+' independent groups.');
   if(s.diagnostic()?.nativeUnitEntry&&!verified.outcome)setError('Native unit entry unresolved. Check all provider orders and protection in TopstepX immediately; do not repeat.');
   if(s.diagnostic()?.nativeTargetExit&&verified.outcome==='native-target-filled')setResult('Native TP filled · sibling SL cancelled · '+s.diagnostic().verifiedGroups+' surviving groups.');
   if(task.wake&&!verified.outcome)setError(verified.failures?.at(-1)?.attempt===verified.attempts
    ?'Target verification unavailable. Check the position and exits in TopstepX immediately. Do not repeat.'
    :(s.diagnostic()?.targetStillWorking||s.diagnostic()?.targetRepricedWorking)?'Target was still working at the last check. Check TopstepX. Do not repeat.'
    :'Target fill or remaining protection unverified. Check TopstepX immediately. Do not repeat.');
   if(verified.outcome==='cancelled-with-linked-orders'&&s.diagnostic()?.currentQuantity>0)setError('Linked orders were cancelled while the position remains open. Check remaining protection in TopstepX.');
   const trail=s.diagnostic()?.trailingDistance;
   if(trail?.differs||trail?.exceedsLimit)setTrailWarning('Provider trail: '+trail.actualTicks+' ticks; estimated at send: '+trail.expectedTicks+' ticks. Market moved or distance differs. Check the order in TopstepX.');
   if(verified.outcome||verified.problem)refresh?.();
  }catch{
   if(active())setError('Verification unavailable. Check TopstepX; do not repeat the action.');
  }finally{
   clearTimeout(slow);task.wake?.dispose();
   if(active()){settlingRef.current=null;setSettling(false);setSettlingSlow(false);}
  }
 }
 async function inspectProtection(nativeGroups=false){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||settlingRef.current||!readReady({accountId,contractId}))return;
  running.current=true;setBusy(true);setError('');setEvidence(null);setShowEvidence(true);setNativeEvidenceMode(nativeGroups===true);
  try{
   const next=await s.inspectProtection(nativeGroups===true?{nativeGroups:true}:undefined);
   if(controller.current===c&&!c.signal.aborted)setEvidence(next);
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Read-only evidence unavailable. No order was sent.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 async function recoverFlat(confirm=false){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||settlingRef.current||!s.canReconcile()){const why=lockedActionUnavailable(s,c,running.current,settlingRef.current);if(why)setError(why);return;}
  running.current=true;setBusy(true);setError('');
  try{
   if(confirm){
    await s.confirmFlatRecovery();
    if(controller.current===c&&!c.signal.aborted){setFlatReview(false);setReconcileDetails(null);setResult('Flat state verified after external close. Previous action not attributed. '+(s.recoveryOnly?'Resume trading before new orders.':''));refresh?.();}
   }else{await s.reviewFlatRecovery();if(controller.current===c&&!c.signal.aborted)setFlatReview(true);}
  }catch(error){if(controller.current===c&&!c.signal.aborted){setFlatReview(false);setError('Flat recovery unavailable. '+(typeof error?.flatRecoveryReason==='string'&&error.flatRecoveryReason?error.flatRecoveryReason+' ':'')+'Check the original Practice contract in TopstepX; no order was sent.');}}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 async function reconcile(){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||settlingRef.current||!s.canReconcile()){const why=lockedActionUnavailable(s,c,running.current,settlingRef.current);if(why)setError(why);return;}
  running.current=true;setBusy(true);setError('');
  const previousOperation=traceOperation.current,pending=guard.recovery()?.record,prior=scenarioLate.current;
  if(prior?.operation!=null&&prior.key===pendingScenarioExitKey(prior.report,pending))traceOperation.current=prior.operation;
  try{
   const lateStarted=performance.now();tradingTrace.record('late-verify-start',{operation:traceOperation.current});const r=await s.reconcile(),diagnostic=s.diagnostic();tradingTrace.record('late-verify-end',{operation:traceOperation.current,...diagnostic,outcome:r.outcome,locked:r.locked,durationMs:performance.now()-lateStarted});
   if(controller.current===c&&!c.signal.aborted){if(prior&&scenarioLate.current===prior){const updated=lateScenarioResult(prior.report,prior.key,pending,r,diagnostic,performance.now()-prior.stoppedAt);if(updated){scenarioLate.current=null;prior.finishTrace();setScenarioResult(updated);saveScenario(prior.source,updated);}}setReconcileDetails(diagnostic);if(r.outcome==='native-target-filled'&&!r.locked)setLatency(old=>old?{...old,lateVerificationOutcome:r.outcome,lateVerificationMs:Math.round(performance.now()-lateStarted)}:old);}
   if(controller.current===c&&!c.signal.aborted){setResult(r.outcome==='modify-rejected-unchanged'&&!r.locked?'The provider rejected that change and the order is verified unchanged. Nothing was modified; trading is unlocked.':r.outcome==='modify-rejected-order-ended'&&!r.locked?'The provider rejected that change because the order had already ended. The contract is verified flat with no working orders; trading is unlocked.':r.outcome&&!r.locked?'Verified: '+r.outcome+(s.recoveryOnly?'. Resume trading before new orders.':'.'):'Outcome not yet verified. Check TopstepX; no retry was sent.');if(r.outcome&&!r.locked)refresh?.();}
  }catch(error){
   if(controller.current===c&&!c.signal.aborted){
    const failure=verificationFailure(error);
    tradingTrace.record('verify-failure',{operation:traceOperation.current,...failure,statusCode:failure.httpStatus});
    setError('Reconciliation unavailable. Check TopstepX. Do not repeat the order.');
   }
  }
  finally{traceOperation.current=previousOperation;running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 // Mirror-driven wake, at most once per exact unresolved attempt in
 // this mounted scope. Reconcile remains authoritative and read-only.
 const lastNativeMirrorWake=useRef(null),lastNativeReceiptWake=useRef(null);
 const nativeMirrorWake=nativeTargetMirrorWake({record:recovery?.record,accountId,contractId,position,orders,fresh:ready&&accountAvailable&&!staleSnapshot});
 useEffect(()=>{
  if(!nativeMirrorWake||lastNativeMirrorWake.current===nativeMirrorWake||!blocked||!connected||!session.current?.canReconcile()||session.current.requestReport?.()?.lastRateLimit||!readReady({accountId,contractId}))return;
  // Wake the existing read worker instead of waiting for its backoff timer.
  // Only that worker may reconcile; no concurrent provider request.
  if(settlingRef.current){settlingRef.current.wake?.notify();return;}
  if(busy||settling||running.current)return;
  lastNativeMirrorWake.current=nativeMirrorWake;
  tradingTrace.record('mirror-wake',{operation:traceOperation.current});void reconcile();
 },[nativeMirrorWake,blocked,busy,settling,connected,ready,accountId,contractId]);
 // A modify the provider explicitly rejected is checked once, read-only,
 // against the exact original order. Unchanged releases the lock; anything
 // else stays locked for the existing recovery paths. No order is resent.
 const lastRejectedCheck=useRef(null);
 useEffect(()=>{
  const record=guard.recovery()?.record;
  if(!blocked||!connected||!explicitModifyRejection(record)||busy||settling||running.current||!session.current?.canReconcile()||!readReady({accountId,contractId}))return;
  const key=String(record.sentAt);
  if(lastRejectedCheck.current===key)return;
  lastRejectedCheck.current=key;tradingTrace.record('rejected-modify-check',{operation:traceOperation.current});void reconcile();
 },[blocked,connected,busy,settling,ready,accountId,contractId,recovery]);
 // The exact terminal events arrive before the managed account display is
 // refreshed. Use them solely to schedule one existing read-only check.
 useEffect(()=>{
  if(!blocked||!connected||!session.current?.canReconcile()||session.current.requestReport?.()?.lastRateLimit||!readReady({accountId,contractId}))return;
  const key=nativeTargetReceiptWake({record:guard.recovery()?.record,accountId,contractId,view:getPracticeFastView?.()});
  if(!key||lastNativeReceiptWake.current===key)return;
  if(settlingRef.current){
   if(settlingRef.current.wake?.notify()){lastNativeReceiptWake.current=key;tradingTrace.record('receipt-wake',{operation:traceOperation.current});}
   return;
  }
  if(busy||settling||running.current)return;
  lastNativeReceiptWake.current=key;tradingTrace.record('receipt-wake',{operation:traceOperation.current});void reconcile();
 },[streamComparisonView?.diagnostics?.lastRelayAt,blocked,busy,settling,connected,ready,accountId,contractId,getPracticeFastView]);
 const changeQuantity=value=>{if(!ticketPrefsReady||!Number.isSafeInteger(value)||value<1||value>maxQuantity||value===quantityRef.current)return;quantityRef.current=value;setQuantity(value);saveDraft({quantity:value});};
 const savePresets=async()=>{const values=presetDraft.map(Number);if(!validPresets(values)){setError('Presets must be five whole numbers from 1 to '+PRESET_MAX+'.');return;}if(presetSaveRef.current||!ticketPrefsReady)return;presetSaveRef.current=true;setSavingPresets(true);try{const saved=await saveTicketPreferences(authFetch,{presets:values});if(prefsAlive.current){setQuantityPresets(saved.presets);setEditingPresets(false);setError('');setTicketPrefsError('');}}catch{if(prefsAlive.current)setError('Could not save shared presets. Previous presets retained; retry.');}finally{presetSaveRef.current=false;if(prefsAlive.current)setSavingPresets(false);}};
 return <>
  {connected&&session.current?.recoveryOnly&&!blocked&&<div className="flex justify-end text-xs px-1"><button type="button" className={button} disabled={busy||guard.owns()} onClick={disconnect}>Resume trading</button></div>}
  {(developerTools||independentActive)&&<PracticeIndependentOrdersPanel enabled={canManage&&ticketPrefsReady&&workspaceVisible&&instrument==='MGC'&&!compactMode&&!position&&!orders.length&&!closingAll} blockedReason={instrument!=='MGC'?'Select Micro Gold (MGC).':position||orders.length?'The account must be flat with no working orders. Use Close all first.':compactMode?'Turn off compact position brackets.':!marketReady?'Not available: '+readiness.reason+'.':!canManage?'Trading controls are not ready yet.':''} active={independentActive} result={independentResult} onRun={options=>void runIndependent(options)} onStop={()=>scenarioRun.current?.stop()}/>}
  {(developerTools||scenarioActive)&&<PracticeAutomatedScenarioPanel blockedReason={tradingTrace.isRecording()?'Stop the trace recording first. The test records its own trace; export it from Trading Diagnostics afterwards.':position||orders.length?'The account must be flat with no working orders. Close everything in TopstepX and wait for RR to update.':compactMode?'Turn off compact position brackets.':bracketMode?'Turn off Dynamic OCO · Position Brackets.':!marketReady?'Not available: '+readiness.reason+'.':!canManage?'Trading controls are not ready yet.':''} accountLabel={accountLabel} contractId={contractId} enabled={canManage&&ticketPrefsReady&&workspaceVisible&&!compactMode&&!bracketMode&&!position&&!orders.length&&!tradingTrace.isRecording()} nativeReady={instrument==='MGC'&&nativeEnabled&&nativeEntryConfirmed} nativeEnabled={nativeEnabled} active={scenarioActive} result={scenarioResult} source={scenarioSource} onSourceChange={setScenarioSource} sourceReady={ticketPrefsReady} onRun={runScenario} onStop={()=>scenarioRun.current?.stop()} onContinue={()=>scenarioRun.current?.resume?.()}/>}
  {developerTools&&!compactMode&&<label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={bracketMode} disabled={!ticketPrefsReady||busy||settling||blocked||!!position||orders.length>0} onChange={e=>toggleBracketMode(e.target.checked)}/>Dynamic OCO · Position Brackets (developer tools: off for the Auto OCO tests)</label>}
  {!bracketMode&&<fieldset disabled={!ticketPrefsReady||busy||settling||blocked||!!ticket} className="rounded border border-border p-2 text-xs space-y-2">
   {compactAvailable&&(developerTools||compactMode)&&<label className="flex items-start gap-2"><input type="checkbox" disabled={!!position||orders.length>0} checked={compactMode} onChange={e=>{setNativeEntryConfirmed(false);onCompactMode?.(e.target.checked);}}/> Compact position brackets · Practice experiment (MGC)</label>}
   {compactMode?<><p className="text-warning">Real 10,000-tick TP/SL orders are placed for each unit; they can execute. Chart hides only verified distant legs. Orders remain in account details; reload reveals them. No automatic order movement.</p><label className="flex items-start gap-2"><input type="checkbox" checked={nativeEntryConfirmed} onChange={e=>setNativeEntryConfirmed(e.target.checked)}/>I verified Auto OCO mode and understand these are executable orders.</label></>:<label className="flex items-center gap-2"><input type="checkbox" checked={nativeEnabled} onChange={e=>toggleNativeEntry(e.target.checked)}/> Fixed native TP + SL (Practice)</label>}
   {nativeEnabled&&!compactMode&&<><div className="grid grid-cols-2 gap-2"><label>Stop distance (ticks)<input className={field} type="number" min={MIN_BRACKET_TICKS} step="1" value={nativeStop} onChange={e=>setNativeStop(e.target.value)} onBlur={()=>saveNativeConfig(nativeConfig)}/></label><label>Target distance (ticks)<input className={field} type="number" min={MIN_BRACKET_TICKS} step="1" value={nativeTarget} onChange={e=>setNativeTarget(e.target.value)} onBlur={()=>saveNativeConfig(nativeConfig)}/></label></div><label className="flex items-start gap-2"><input type="checkbox" checked={nativeEntryConfirmed} onChange={e=>{setNativeEntryConfirmed(e.target.checked);if(e.target.checked)saveNativeConfig(nativeConfig);}}/>I verified Auto OCO mode in this Practice account.</label><p className="text-text-secondary">Market entry or same-direction add, one contract at a time, maximum three native units. Existing pairs must remain unchanged. RR verifies each entry before another can be sent.</p>{!validNativeEntryPreference(nativeConfig)&&<p className="text-warning">Set valid stop and target distances before entering.</p>}</>}
  </fieldset>}
  {/* Close all: every position and order in the account, from a fresh
      TopstepX read, even when RR is unsure. Discreet, top right of order
      entry (owner decision 2026-12-28); two taps. */}
  <TradingOrderPanel phone={mobile} joinAvailable={joinAvailable} headerAction={<button type="button" className={'shrink-0 text-[11px] '+(closeAllArmed?'text-warning font-semibold':'text-text-secondary hover:text-text-primary')+' disabled:opacity-40'} disabled={!deviceAuth||!secure||closingAll} onClick={()=>void closeEverything()}>{closingAll?'Closing all…':closeAllArmed?mobile?'Tap again':'Tap again to close all':'Close all'}</button>} cover={ticketCover} notice={ticketNotice} toast={ticketToast} exitRow={bracketMode?<PracticeExitRow stop={bracketStop} target={bracketTarget} onStop={setBracketStop} onTarget={setBracketTarget} onSave={()=>saveBracketEntry()} tickValue={spec.tickValue} quantity={quantity} disabled={!ticketPrefsReady} split={splitLines}/>:null} reduceOnly={bracketMode} maxQuantity={draftState.maxQuantity} presetMaxQuantity={PRESET_MAX} savingPresets={savingPresets} readOnly={!connected||!ticketPrefsReady} marketLabel={marketLabel} orderType={orderType} orderPrice={orderPrice} spec={spec} quantity={quantity} quantityPresets={quantityPresets} presetDraft={presetDraft} editingPresets={editingPresets} currentPrice={price} historicalLoading={!marketReady} compactPositions position={position} blocked={entryBlocked} closeDisabled={!canManage||!closeAllowed} displayCloseDisabled={!canManage||!closeAllowed} breakevenDisabled={!canManage} breakevenAvailable={be&&canManage} onTrail={bracketMode?toggleTrail:undefined} trailing={trailing} trailAvailable={canTrail} changeOrderType={changeOrderType} setOrderPrice={setOrderPrice} setError={setError} resetOrderPrice={resetOrderPrice} adjustQuantity={delta=>changeQuantity(quantityRef.current+delta)} setQuantity={changeQuantity} setPresetDraft={setPresetDraft} setEditingPresets={setEditingPresets} savePresets={savePresets} openPosition={pressEntry} closeFromChart={close} moveToBreakeven={breakeven} error={ownedTarget||blocked?null:error} additionalDraftError={draft=>nativeTicketDraftError(draftState,draft)}/>
  {/* The Trailing stop… and Bracket order… buttons were removed (owner, 2026-12-28): SL and TP are set at the order and Trail follows a position. */}
  {bracketDraft&&<AppModal title="Native Auto OCO bracket order" onCancel={()=>setBracketDraft(null)}><form className="space-y-3 text-sm" onSubmit={event=>{
   event.preventDefault();if(!bracketReady)return;
   const draft=bracketEntry,brackets=bracketConfig;
   setBracketDraft(null);void previewAction({kind:'place',side:draft.direction==='long'?'buy':'sell',type:draft.type==='stop_market'?'stop':draft.type,quantity:draft.quantity,price:draft.type==='market'?undefined:snapReplayPrice(draft.price,spec),brackets});
  }}>
   <p className="text-xs text-text-secondary">This attaches a native stop and target to one entry. It requires the selected Practice account to already use Auto OCO Brackets in TopstepX Risk Settings. RR will not change your settings. Position Brackets are a different mode.</p>
   <div className="grid grid-cols-2 gap-2"><label className="block text-xs">Side<select className={field} value={bracketDraft.direction} onChange={e=>setBracketDraft(old=>({...old,direction:e.target.value}))}><option value="long">Buy</option><option value="short">Sell</option></select></label><label className="block text-xs">Entry type<select className={field} value={bracketDraft.type} onChange={e=>setBracketDraft(old=>({...old,type:e.target.value}))}><option value="market">Market</option><option value="limit">Limit</option><option value="stop_market">Stop Market</option></select></label></div>
   <div className="grid grid-cols-2 gap-2"><label className="block text-xs">Contracts<input type="number" min="1" max={maxQuantity} step="1" required className={field} value={bracketDraft.quantity} onChange={e=>setBracketDraft(old=>({...old,quantity:e.target.value}))}/></label>{bracketDraft.type!=='market'&&<label className="block text-xs">Entry price<input type="number" step={spec.tickSize} required className={field} value={bracketDraft.price} onChange={e=>setBracketDraft(old=>({...old,price:e.target.value}))}/></label>}</div>
   <p className="text-xs text-text-secondary">Market: {formatMarketPrice(price,spec.decimals)}</p>
   <label className="block text-xs">Stop-loss type<select className={field} value={bracketDraft.stopKind} onChange={e=>setBracketDraft(old=>({...old,stopKind:e.target.value}))}><option value="fixed">Stop Market</option><option value="trailing">Trailing stop</option></select></label>
   <div className="grid grid-cols-2 gap-2"><label className="block text-xs">Stop distance (ticks)<input type="number" min={MIN_BRACKET_TICKS} max={bracketDraft.stopKind==='trailing'?MAX_BRACKET_TICKS:undefined} step="1" required className={field} value={bracketDraft.stopTicks} onChange={e=>setBracketDraft(old=>({...old,stopTicks:e.target.value}))}/></label><label className="block text-xs">Target distance (ticks)<input type="number" min={MIN_BRACKET_TICKS} step="1" required className={field} value={bracketDraft.targetTicks} onChange={e=>setBracketDraft(old=>({...old,targetTicks:e.target.value}))}/></label></div>
   <p className="text-xs text-text-secondary">Distances: {bracketFields(bracketConfig)?formatMarketPrice(bracketConfig.stopTicks*spec.tickSize,spec.decimals)+' / '+formatMarketPrice(bracketConfig.targetTicks*spec.tickSize,spec.decimals)+' points':'—'}. Stop execution price is not guaranteed.</p>
   <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={bracketDraft.confirmed} onChange={e=>setBracketDraft(old=>({...old,confirmed:e.target.checked}))}/><span>I verified that this Practice account is in Auto OCO mode. I will check both attached orders in TopstepX if verification fails.</span></label>
   <div className="flex justify-end gap-2"><button type="button" className={button} onClick={()=>setBracketDraft(null)}>Cancel</button><button type="submit" className={button} disabled={!bracketReady}>Review bracket</button></div>
  </form></AppModal>}
  {trailDraft&&<AppModal title={trailDraft.orderId?'Modify native trailing stop':'Native trailing stop entry'} onCancel={()=>setTrailDraft(null)}><form className="space-y-3 text-sm" onSubmit={event=>{
   event.preventDefault();const level=Number(trailDraft.level),side=trailDraft.side,qty=trailDraft.quantity;
   if(!marketReady||busy||blocked||settling||trailLevelTicks(level,price,side==='buy'?0:1,spec.tickSize)===null)return;
   const draft=trailDraft;setTrailDraft(null);void previewAction(draft.orderId?{kind:'modifyTrail',orderId:draft.orderId,expectedSize:qty,expectedTrailDistance:draft.expectedTrailDistance,price:level,marketPrice:price}:{kind:'place',type:'trailing',side,quantity:qty,price:level,marketPrice:price});
  }}><p className="text-xs text-text-secondary">Native provider order. Enter an absolute starting price, not a distance. Buy above market; sell below. The provider calculates the actual trailing distance on receipt. For an attached trailing exit RR verifies that the existing position and target remain unchanged.</p>{!trailDraft.orderId&&<label className="block text-xs">Side<select className={field} value={trailDraft.side} onChange={e=>setTrailDraft(old=>({...old,side:e.target.value}))}><option value="buy">Buy</option><option value="sell">Sell</option></select></label>}<p>Contracts: {trailDraft.quantity} · {trailDraft.side==='buy'?'Buy':'Sell'}</p><label className="block text-xs">Initial stop price<input className={field} type="number" step={spec.tickSize} required value={trailDraft.level} onChange={e=>setTrailDraft(old=>({...old,level:e.target.value}))}/></label><p>Market: {formatMarketPrice(price,spec.decimals)} · Estimated trail: {trailLevelTicks(Number(trailDraft.level),price,trailDraft.side==='buy'?0:1,spec.tickSize)??'—'} ticks</p>{trailDraft.orderId&&<p>Current reported distance: {distanceTicks(trailDraft.expectedTrailDistance,spec.tickSize)??'—'} ticks</p>}<div className="flex justify-end gap-2"><button type="button" className={button} onClick={()=>setTrailDraft(null)}>Cancel</button><button type="submit" className={button} disabled={!marketReady||busy||blocked||settling||trailLevelTicks(Number(trailDraft.level),price,trailDraft.side==='buy'?0:1,spec.tickSize)===null}>Review</button></div></form></AppModal>}
  {protectedReview&&<AppModal title={protectedReview.kind==='protectedAdd'?'Add to protected position':protectedReview.kind==='protectedReduce'?'Reduce protected position':'Close protected position'} onCancel={()=>setProtectedReview(false)}><div className="space-y-3 text-sm"><p>Confirm these are native Position Brackets created in TopstepX, not independent orders, and that there are no other orders or positions in this Practice account. {protectedReview.kind==='protectedAdd'?'Add '+protectedReview.quantity+' contract(s) and verify both existing exits resize to '+(protectedReview.originalQuantity+protectedReview.quantity)+' at unchanged prices.':protectedReview.kind==='protectedReduce'?'Reduce by '+protectedReview.quantity+' contract(s) and verify both existing exits resize to '+(protectedReview.originalQuantity-protectedReview.quantity)+' at unchanged prices.':'Close the position and verify both existing exits are cancelled.'} If the resulting protection is incorrect, manage the remaining position and orders immediately in TopstepX. RR will not retry or send extra cancellations.</p><div className="flex justify-end gap-2"><button className={button} onClick={()=>setProtectedReview(false)}>Cancel</button><button className={button} disabled={!canReview||protectedReview.key!==protectedReviewKey(position,orders)} onClick={()=>{const {kind,positionId,key,quantity:reviewedQuantity}=protectedReview;if(key!==protectedReviewKey(position,orders)||!canReview)return;setProtectedReview(false);void previewAction({kind,positionId,nativeBracketConfirmed:true,...(kind==='protectedClose'?{}:{quantity:reviewedQuantity})});}}>I verified native brackets · Review action</button></div></div></AppModal>}
  <OpenTradingPositions positions={position?[{...position,closeDisabled:!canManage||!closeAllowed}]:[]} orders={orders.filter(o=>!bracketHidden(o)).map(o=>({...o,...(bracketNative(o)?{typeLabel:splitLines?'whole position · '+Math.max(0,position.quantity-bracketSides[bracketKindOf(o)].held)+' on this line':'Order'}:{}),cancelDisabled:!canManage||!continuationAllows('cancel')||![1,4,5].includes(o.providerType)||![1,6].includes(o.providerStatus)||o.providerType===5&&(blocked||settling)}))} readOnly phone={mobile} manageProvider={connected} onClose={(_market,id)=>close(id,'position-table-close')} onCancel={(_market,id)=>cancel(id)} available={accountAvailable} staleSnapshot={staleSnapshot} compactMarkDetails liveMarks/>
  {edit&&<AppModal title={edit.quantityOnly?"Change order quantity":"Modify order"} onCancel={()=>setEdit(null)}><form className="space-y-3 text-sm" onSubmit={e=>{
   e.preventDefault();
   if(edit.quantityOnly){applyQuantityEdit(Number(edit.quantity));return;}
   const nextQuantity=Number(edit.quantity),nextPrice=Number(edit.price),resize=edit.resize&&nextQuantity!==edit.originalQuantity;
   if(resize&&(!Number.isSafeInteger(nextQuantity)||nextQuantity<1||nextQuantity>maxQuantity))return;
   if(!Number.isFinite(nextPrice)||nextPrice<=0||!resize&&nextPrice===edit.originalPrice||edit.quantityOnly&&!resize)return;
   const action={kind:'modify',orderId:edit.id,...(edit.quantityOnly?{}:{price:nextPrice}),expectedSize:edit.originalQuantity,expectedPrice:edit.originalPrice,...(resize?{quantity:nextQuantity}:{})};
   const line=bracketKindOf(orders.find(o=>o.providerId===edit.id));
   setEdit(null);
   if(line){void runBracket(engine=>engine.setLine({kind:line,orderId:edit.id,price:snapReplayPrice(nextPrice,spec)}),connected&&marketReady&&!busy&&!blocked);return;}
   void previewAction(action);
  }}>{edit.quantityOnly?<p className="text-xs text-text-secondary">{marketLabel} · Order #{edit.id} · Price {formatMarketPrice(edit.originalPrice,spec.decimals)} (unchanged)</p>:<label className="block text-xs">New order price<input type="number" step={spec.tickSize} required value={edit.price} onChange={e=>setEdit(old=>({...old,price:e.target.value}))} className={field}/></label>}
  {edit.resize&&<><div className="flex flex-wrap gap-2" aria-label="Contract quantity presets">{[...new Set([...quantityPresets,quantity,edit.originalQuantity])].filter(q=>Number.isSafeInteger(q)&&q>=1&&q<=maxQuantity).sort((a,b)=>a-b).map(q=><button key={q} type="button" aria-pressed={Number(edit.quantity)===q} className={button+(Number(edit.quantity)===q?" border-accent text-accent":"")} disabled={edit.quantityOnly&&(q===edit.originalQuantity||!marketReady||!continuationAllows('modify')||busy)} onClick={()=>edit.quantityOnly?applyQuantityEdit(q):setEdit(old=>({...old,quantity:String(q)}))}>{q}</button>)}</div><label className="block text-xs">Contracts<input type="number" min="1" max={maxQuantity} step="1" required value={edit.quantity} onChange={e=>setEdit(old=>({...old,quantity:e.target.value}))} className={field}/></label><p className="text-xs text-text-secondary">{edit.quantityOnly?'Choose a preset to apply, or enter a custom quantity. ':'Quantity changes are limited to a single unfilled, unlinked entry in a flat Practice account. '}{skipPracticeConfirmation({kind:'modify'},confirmationPreferences,false)?'Automatic verification is enabled.':'A confirmation will be shown before sending.'}</p></>}
  <div className="flex justify-end gap-2"><button type="button" className={button} onClick={()=>setEdit(null)}>Cancel</button><button type="submit" className={button} disabled={!marketReady||!continuationAllows('modify')||busy||Number(edit.quantity)===edit.originalQuantity&&Number(edit.price)===edit.originalPrice}>Apply</button></div></form></AppModal>}
  {connected&&developerTools&&<button type="button" className={button} disabled={busy||settling||!ready||!!ticket||!!edit||showEvidence||!!protectedReview} onClick={()=>inspectProtection(false)}>Inspect provider order evidence</button>}
  {reconcileDetails?.coordinatedClose&&<details className="text-xs text-text-secondary"><summary>Coordinated close verification</summary><p>Close / TP cancel / SL cancel: {reconcileDetails.requestResults?.join(' / ')}</p><button type="button" className="underline" onClick={()=>navigator.clipboard.writeText(JSON.stringify(reconcileDetails,null,2)).catch(()=>{})}>Copy verification details</button></details>}
  {showEvidence&&<AppModal title="Practice · read-only order evidence" busy={busy} onCancel={()=>setShowEvidence(false)}><div className="space-y-3 text-sm">
   <p className="text-xs text-text-secondary">{marketLabel} · Practice · read-only. No new login or order transmission.</p>
   {evidence?<PracticeProtectionEvidence evidence={evidence}/>:<p role="status">{busy?'Reading provider state…':error||'Evidence unavailable.'}</p>}
   <div className="flex flex-wrap justify-end gap-2"><button type="button" className={button} disabled={busy||!ready} onClick={()=>inspectProtection(!nativeEvidenceMode)}>{nativeEvidenceMode?'Basic order evidence':'Inspect native OCO groups'}</button><button type="button" className={button} disabled={busy||!ready} onClick={()=>inspectProtection(nativeEvidenceMode)}>Refresh evidence</button><button type="button" className={button} disabled={busy} onClick={()=>setShowEvidence(false)}>Close</button></div>
  </div></AppModal>}
  {developerTools&&result&&!ownedTarget&&!blocked&&<p role="status" className="text-xs text-text-secondary">{result}</p>}
  {reconcileDetails?.nativeUnitMove&&<div className="rounded border border-border p-2 text-xs space-y-1"><p>Native exit move: {reconcileDetails.exactAmendmentVerified?'exact amendment and all pairs verified':'not verified'}{reconcileDetails.nativeBatchMove?' · '+reconcileDetails.completedSteps+'/'+reconcileDetails.totalSteps+' amendments':''}</p><button type="button" className="underline" onClick={()=>navigator.clipboard.writeText(JSON.stringify(reconcileDetails,null,2)).catch(()=>{})}>Copy native move verification</button></div>}
  {reconcileDetails?.nativeUnitEntry&&<div className="rounded border border-border p-2 text-xs space-y-1"><p>Native unit verification: {reconcileDetails.newNativePairVerified?'new independent pair confirmed':'not verified'}</p><p>Position {reconcileDetails.previousQuantity} → {reconcileDetails.currentQuantity} · exits: {reconcileDetails.workingOrders}</p><button type="button" className="underline" onClick={()=>navigator.clipboard.writeText(JSON.stringify(reconcileDetails,null,2)).catch(()=>{})}>Copy native unit verification</button></div>}
  {reconcileDetails?.nativeTargetExit&&<details className="text-xs text-text-secondary space-y-1"><summary>Native target verification · {reconcileDetails.singlePairExitObserved?'verified':reconcileDetails.targetStillWorking?'awaiting fill':'unresolved'}</summary><p>Position {reconcileDetails.previousQuantity} → {reconcileDetails.currentQuantity} · working exits: {reconcileDetails.workingOrders} · target status: {reconcileDetails.targetStatus??'unknown'} · sibling status: {reconcileDetails.siblingStatus??'unknown'}</p><button type="button" className="underline" onClick={()=>navigator.clipboard.writeText(JSON.stringify(reconcileDetails,null,2)).catch(()=>{})}>Copy native target verification</button></details>}
   {connected&&developerTools&&<details className="text-xs text-text-secondary"><summary>Order latency details</summary><button type="button" className="underline block py-1" onClick={async()=>{const direct=session.current?.requestReport?.()??null,shared=await deviceAuth?.readBudget?.()??null;try{await navigator.clipboard.writeText(JSON.stringify({direct,shared},null,2));}catch{}}}>Copy API request counts (last 60 seconds)</button>{!session.current?.recoveryOnly&&<label className="flex items-start gap-2 py-1"><input type="checkbox" checked={fastEnabled} disabled={busy||blocked||settling||!!ticket||!!edit||!!protectedReview} onChange={e=>{fastEnabledRef.current=e.target.checked;setFastEnabled(e.target.checked);}}/><span>WebSocket-first Practice execution <span className="block">Experimental, default on. Uncertain state uses direct REST. Stream gaps remain possible.</span></span></label>}{latency&&<><p>Preflight: {latency.preflightSource==='websocket-chain'?'WebSocket · confirmed preceding action':latency.preflightSource==='websocket-anchored'?(latency.fastAnchorSource==='background-rest'?'WebSocket + background REST snapshot':'WebSocket + recent direct snapshot'):'Direct REST'}</p>{fastEnabled&&latency.fastFallbackReason&&<p>REST fallback: {latency.fastFallbackReason}.</p>}<div className="grid grid-cols-2 gap-x-2 gap-y-1 py-1 tabular-nums">{[['Preview',latency.previewMs],['Original evidence capture',latency.drawingCaptureMs],['Fresh state',latency.stateMs],['Server authorization',latency.authorizationMs],['Provider request / response',latency.providerMs],[latency.direct?'Direct to acknowledgment':'Confirm to acknowledgment',latency.totalMs],['Submit to acknowledgment',latency.submitToAckMs],['Action to acknowledgment (includes review)',latency.actionToAckMs],['Chart release to acknowledgment',latency.gestureToAckMs],['Late verification read',latency.lateVerificationMs],['Outcome verification',latency.verificationMs],['Submit to verification result',latency.submitToVerificationMs],['Action to verification result (includes review)',latency.actionToVerificationMs]].filter(([,v])=>Number.isFinite(v)).map(([label,value])=><React.Fragment key={label}><span>{label}</span><span className="text-right">{value} ms</span></React.Fragment>)}</div>{latency.streamComparison&&<div className="space-y-1">{[['At action',latency.streamComparison.atAction],['After preflight',latency.streamComparison.afterPreflight]].map(([label,report])=><p key={label}>User Hub · {label}: {report.status}{Number.isFinite(report.ageMs)?' · baseline '+report.ageMs+' ms old':''}{Number.isFinite(report.relayAgeMs)?' · relay '+report.relayAgeMs+' ms old':''}</p>)}<p>Comparison only; direct preflight remains authoritative.</p></div>}<button type="button" className="underline" onClick={()=>navigator.clipboard.writeText(JSON.stringify(latency,null,2)).catch(()=>{})}>Copy order timings</button><p>Provider timing includes network and response processing, not measured exchange fill latency.</p></>}</details>}
  {blocked&&!settling&&<div role="status" className="rounded border border-border p-2 text-xs space-y-2">{ownedTarget?<p className="text-warning">Trading paused. {error||(busy?'Checking target and remaining exits. Do not repeat.':result||'Check the position and exits in TopstepX. Do not repeat.')}</p>:<p className="text-warning">New orders are locked. {guard.owns()?'Verify the last submission before continuing.':canRecover?'Reconnect to verify the previous submission; no order will be resent.':'An unresolved submission or unavailable browser interlock prevents new orders. Select the original account and contract. Check TopstepX if recovery evidence is unavailable.'}</p>}{!ownedTarget&&error&&<p role="alert" className="text-warning">{error}</p>}{!ownedTarget&&!error&&result&&<p role="status" className="text-text-secondary">{result}</p>}{guard.owns()&&connected&&<button type="button" className={button} disabled={busy||!ready} onClick={reconcile}>Verify order outcome</button>}{recovery?.records&&<p>Unresolved chain: {recovery.records.length} actions · final order state must be verified.</p>}{ownedTarget&&verification&&<details><summary>Verification details</summary><p>Target amendment acknowledged. Outcome pending.</p>{verification.details&&<p>Last observed working orders · {verification.details.workingOrders??'unknown'}</p>}</details>}{verification&&!ownedTarget&&<p>Current unresolved action: {verification.action} · {verification.acknowledged?'acknowledged':'not acknowledged'}</p>}{verification?.providerResult&&<div className="space-y-1"><p>Provider response: {verification.providerResult.kind} · HTTP {verification.providerResult.httpStatus??'unknown'} · code {verification.providerResult.errorCode??'unknown'}</p><p>Message categories: {verification.providerResult.messageTags.join(', ')||'none'}</p></div>}{!ownedTarget&&verification?.details&&<div className="space-y-1"><p>{reconcileDetails.action} · {reconcileDetails.acknowledged?'acknowledged':'not acknowledged'} · quantity {reconcileDetails.previousQuantity} → {reconcileDetails.currentQuantity}</p><p>Position ID: {String(reconcileDetails.positionIdentityMatches)} · Average price: {String(reconcileDetails.averagePriceMatches)} · Side: {String(reconcileDetails.sideMatches)}</p></div>}{!ownedTarget&&verification?.protectedClose&&verification.details?.workingOrders!==undefined&&<p>Protection orders in the last verification snapshot: {verification.details.workingOrders} (may no longer be current). Check current positions and exits in TopstepX; do not repeat the action.</p>}{verification&&<button type="button" className="underline" onClick={()=>navigator.clipboard.writeText(JSON.stringify(verification,null,2)).catch(()=>{})}>Copy verification details</button>}{guard.owns()&&connected&&flatRecoverable&&<button type="button" className={button} disabled={busy||!ready} onClick={()=>recoverFlat()}>Recover after closing in TopstepX</button>}</div>}
  {flatReview&&<AppModal title="Recover verified flat Practice contract" busy={busy} onCancel={()=>setFlatReview(false)}><div className="space-y-3 text-sm"><p>{bracketRequested(recovery?.record?.command)?'The complete Practice account is flat and the exact original bracket entry is terminal. This permits retiring the unresolved action after independent cleanup, not claiming its historical outcome.':recovery?.records?'The complete Practice account is flat, with exact terminal evidence for the final chain order. This does not prove the earlier historical states; it permits retiring the unresolved chain after independent cleanup.':(recovery?.record?.command?.body?.type===5||recovery?.record?.context?.orders?.some(o=>o.id===recovery.record.orderId&&o.type===5))?'The complete Practice account is flat and exact terminal trailing-order evidence has been verified. This does not prove the previous action; it permits retiring the unresolved record after independent cleanup.':'The original Practice contract has no open position or working orders in the direct provider snapshot. This does not prove the previous action; it permits retiring the unresolved record after independently closing in TopstepX.'} For modifications and protected-close tests, original orders must also be verified terminal. No order will be sent.</p><div className="flex justify-end gap-2"><button className={button} disabled={busy} onClick={()=>setFlatReview(false)}>Cancel</button><button className={button} disabled={busy} onClick={()=>recoverFlat(true)}>Confirm flat recovery</button></div></div></AppModal>}
  {ticket&&<AppModal title="Confirm order" busy={busy} onCancel={()=>setTicket(null)}><div className="space-y-3 text-sm">
   <p className="text-text-secondary">{accountLabel} · {accountTypeLabel}</p>
   <p><strong>{ticket.nativeTargetExit?'Execute existing TP · 1 contract @ '+formatMarketPrice(ticket.body.limitPrice,spec.decimals):ticket.nativeBatchMove?'Move '+ticket.moveQuantity+' '+(ticket.exitKind==='target'?'TP':'SL')+' contract(s) to '+formatMarketPrice(ticket.newPrice,spec.decimals):ticket.route==='Order/place'?(ticket.protectedClose?'Protected scale in · ':'')+(ticket.body.side===0?'Buy ':'Sell ')+ticket.body.size+' '+marketLabel:ticket.route==='Order/cancel'?'Cancel order #'+ticket.body.orderId:ticket.route==='Order/modify'?'Modify order #'+ticket.body.orderId+(ticket.body.size!==undefined?' · '+ticket.body.size+' contracts':'')+(ticket.body.limitPrice!==undefined||ticket.body.stopPrice!==undefined||ticket.body.trailPrice!==undefined?' @ '+formatMarketPrice(ticket.body.limitPrice??ticket.body.stopPrice??ticket.body.trailPrice,spec.decimals):' · unchanged price'):ticket.route==='Position/partialCloseContract'?(ticket.protectedClose?'Protected scale out · ':'Reduce ')+marketLabel+' position by '+ticket.body.size+' contracts':(ticket.protectedClose?'Protected close · ':'Close ')+marketLabel+' position'}</strong>{ticket.route==='Order/place'&&<> · {({1:'Limit',2:'Market',4:'Stop market',5:'Trailing stop'})[ticket.body.type]}{ticket.body.type!==2?' @ ' +formatMarketPrice(ticket.body.limitPrice??ticket.body.stopPrice??ticket.body.trailPrice,spec.decimals):''}</>}</p>
   {ticket.nativeBatchMove&&<div className="rounded border border-border p-2 text-xs space-y-1"><strong>{ticket.steps.length} sequential native amendments</strong>{ticket.steps.map((step,i)=><p key={i}>{i+1}. #{step.orderId}: {formatMarketPrice(step.previousPrice,spec.decimals)} → {formatMarketPrice(step.newPrice,spec.decimals)}</p>)}<p>Each step must verify before the next. Not atomic; interruption can leave a partially moved but independently protected book. No automatic retry or rollback.</p></div>}
   {bracketRequested(ticket)&&<div className="rounded border border-border p-2 text-xs space-y-1"><strong>Native Auto OCO</strong><p>{ticket.body.stopLossBracket.type===5?'Trailing stop':'Stop loss'}: {Math.abs(ticket.body.stopLossBracket.ticks)} ticks · Target: {Math.abs(ticket.body.takeProfitBracket.ticks)} ticks.</p><p>RR verifies the parent and attached children; unexpected or missing protection locks new submissions. Per-entry brackets are not Position Brackets. Use TopstepX for any unresolved exposure or leftover orders.</p></div>}
   {Number.isFinite(ticket.body.trailPrice)&&<p className="text-xs text-warning">The submitted price is an initial level, not a fixed trail distance. The provider calculates the distance from its last trade when the request arrives. RR checks the returned distance and warns if it differs.</p>}
   <p className="text-xs text-text-secondary">This is sent directly from this device. {ticket.nativeBatchMove?'Experimental bounded native exit move. No order is cancelled or recreated. Each step preserves native pairs; any unexpected state stops the batch. ':ticket.nativeUnitMove?'Experimental single native exit price amendment. All native identities and the remaining book must be preserved. No multi-order send or automatic retry. ':ticket.nativeUnitEntry?'Experimental single native unit entry. Verify one new independent pair and unchanged existing protection; inspect TopstepX immediately if verification fails. ':ticket.nativeTargetExit?'One-contract native target limit amendment. Verify the displayed execution limit against TopstepX. RR will verify the exact TP fill and corresponding SL cancellation. A limit is not a guaranteed fill; if the order remains working or verification fails, inspect TopstepX immediately. ':ticket.nativeGroupClose?'Experimental native Auto OCO close. Send exactly one dedicated position request; verify every original exit and remaining whole-group coverage. If verification fails, manage the account immediately in TopstepX. ':ticket.protectedClose?(ticket.route==='Order/place'?'Protected Practice action: one same-direction market entry only. Verify the resulting position and both original protection orders resize to the expected quantity at unchanged prices. If protection is wrong, close in TopstepX and remove residual orders. ':ticket.route==='Position/partialCloseContract'?'Protected Practice action: one partial close request only. Verify the remaining position and both original protection orders resize to the expected quantity at unchanged prices. If protection is wrong, close in TopstepX and remove residual orders. ':'Protected Practice action: one full close request only. Verify flat with both original orders cancelled in TopstepX. If orders remain, manually cancel them there immediately. '):ticket.route==='Order/place'?(bracketRequested(ticket)?'Both native bracket objects are sent with the entry. ':'No explicit protection requested; provider account settings may still apply. '):ticket.route==='Order/cancel'?'Cancelling a protective or linked order can remove protection, including another linked exit. Check the remaining stop and target after cancellation. ':''}A fresh state check is required; confirmation expires after 15 seconds. An acknowledgment is not a fill. Personal risk and strategy rules are advisory only.</p>
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setTicket(null)}>Cancel</button><button type="button" className={button+' bg-accent text-accent-text'} disabled={busy||blocked||!marketReady} onClick={submit}>{busy?'Submitting…':'Confirm Practice action'}</button></div>
  </div></AppModal>}
 </>;
}
module.exports=PracticeEntryTicket;
