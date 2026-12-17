const tradingTrace=require('../../utils/tradingDiagnostics');
const React=require('react');
const {useState,useRef,useEffect,useCallback,useMemo}=React;
const {record,retryDelay}=require('../../utils/recovery');
const {runManagedBaseline,earlierManagedPoll}=require('../../utils/managedBaseline');
const {liveRequest,readLiveConnections}=require('../../utils/liveAccess');
const {observeLiveResume,resumeMirrorSession,markMirrorStale,accountDisplayRecovered}=require('../../utils/liveResume');
const {browserLiveConnectionIntent,providerResumeReady}=require('../../utils/liveConnectionIntent');
const {runMgcRegistrySetup,runMnqRegistrySetup}=require('../../utils/liveHistoricalProbe');
const {secureOrigin}=require('../../utils/liveDiagnostics');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {readMirrorEvents,readMarketEvents,releaseMarketView,streamReason,userStreamDiagnostics}=require('../../utils/liveMirrorEvents');
const {accountGroups,resolveLiveSelection,isStreamingMode,providerStatus}=require('../../utils/liveProviderConnections');
const LiveMirrorWorkspace=require('./LiveMirrorWorkspace');
const HistoricalDataProgress=require('./HistoricalDataProgress');
const ContinuousHistoryPreview=require('./ContinuousHistoryPreview');
const ProviderConnectionSwitch=require('./ProviderConnectionSwitch');
const PracticeDeviceCheck=require('./PracticeDeviceCheck');
const {AppModal}=require('../shared/AppModal');
const {mergeMirrorSnapshot}=require('../../utils/liveMirrorView');
const {createOrderProjection}=require('../../utils/liveOrderProjection');
const {createPositionProjection}=require('../../utils/livePositionProjection');
const {updateAdvisory}=require('../../utils/liveMirrorAdvisory');
const field='rounded-md border border-border bg-bg-input px-3 py-2 text-sm text-text-primary min-w-0';
const button='rounded-md border border-border px-3 py-2 text-sm disabled:opacity-40';
function LiveAccountMirror({visible,onActivity,mobile=false}){
 const secure=secureOrigin(window.location,window.isSecureContext),https=window.location.protocol==='https:';
 const input=useRef(null),sessions=useRef(new Map()),unlockingRef=useRef(null),menuRef=useRef(null),selectionQueue=useRef(Promise.resolve()),selectionRevision=useRef(0),accessGeneration=useRef(0),flushLayoutRef=useRef(null),chartActionsRef=useRef(null);
 const intentRef=useRef(null),restoredScope=useRef(null),pausedProviders=useRef(new Map()),providerVersions=useRef(new Map()),checkingConnections=useRef(null),lockingRef=useRef(false),accessRetryPending=useRef(false);
 const [chartDetails,setChartDetails]=useState(null);
 const [userCopyStatus,setUserCopyStatus]=useState('');
 const [dailyCopyStatus,setDailyCopyStatus]=useState(''),[chartLoadCopyStatus,setChartLoadCopyStatus]=useState('');
 const [sessionDate,setSessionDate]=useState(''),[sessionBusy,setSessionBusy]=useState(false),[sessionReport,setSessionReport]=useState(null),[sessionStatus,setSessionStatus]=useState('');
 const onChartDetails=useCallback(value=>setChartDetails(old=>JSON.stringify(old)===JSON.stringify(value)?old:value),[]);
 const [tradingExpiresAt,setTradingExpiresAt]=useState(null);
 const [connections,setConnections]=useState(null),[states,setStates]=useState({}),[remembered,setRemembered]=useState(null),[providerMessages,setProviderMessages]=useState({});
 const [unlocking,setUnlocking]=useState(false),[restoring,setRestoring]=useState(secure),[showUnlock,setShowUnlock]=useState(false),[showConnections,setShowConnections]=useState(false),[error,setError]=useState('');
 const [monitorEditing,setMonitorEditing]=useState(false),[monitorDraft,setMonitorDraft]=useState(null),[savingMonitor,setSavingMonitor]=useState(false);
 const groups=useMemo(()=>accountGroups(connections,states),[connections,states]);
 const account=resolveLiveSelection(groups,remembered),connectionId=account?.connectionId??Object.keys(states)[0]??'',selected=account?String(account.id):'',selectedKey=account?.selectionKey??'';
 const current=states[connectionId],snapshot=current?.snapshot??null,accounts=snapshot?.accounts??[];
 const active=Object.keys(states).length>0;
 const currentSession=sessions.current.get(connectionId);
 const [journalState,setJournalState]=useState(null),[resumeRevision,setResumeRevision]=useState(0);
 const [archiveControl,setArchiveControl]=useState(null),[archiveSaving,setArchiveSaving]=useState(false);
 const [archiveProgressState,setArchiveProgressState]=useState(null);
 const [historyPreview,setHistoryPreview]=useState(null),[practiceCheck,setPracticeCheck]=useState(null);
 useEffect(()=>{if(!visible||!connections)setPracticeCheck(null);},[visible,connections]);
 useEffect(()=>{setHistoryPreview(null);},[currentSession,connectionId,visible]);
 const control=archiveControl?.session===currentSession?archiveControl:null;
 const archiveView=archiveProgressState?.session===currentSession?archiveProgressState:null;
 useEffect(()=>{
  if(!visible||!showConnections||!currentSession||archiveSaving)return;
  const controller=new AbortController(),session=currentSession;let timer;
  const valid=()=>!controller.signal.aborted&&sessions.current.get(connectionId)===session;
  const refresh=async()=>{
   try{
    const data=await liveRequest('market-archive-step',null,{connectionId,progressOnly:true},controller.signal);
    if(valid())setArchiveProgressState({session,data,error:null});
   }catch{if(valid())setArchiveProgressState(old=>({session,data:old?.session===session?old.data:null,error:'Collection status unavailable.'}));}
   finally{if(valid())timer=setTimeout(refresh,10000);}
  };
  void refresh();return()=>{controller.abort();clearTimeout(timer);};
 },[visible,showConnections,currentSession,connectionId,archiveSaving]);
 const copyInitialHistory=async()=>{
  if(!currentSession||archiveSaving)return;const session=currentSession;setArchiveSaving(true);
  try{
   const data=await liveRequest('market-archive-step',null,{connectionId,coverage:true},session.controller.signal);
   if(sessions.current.get(connectionId)!==session)return;
   await navigator.clipboard.writeText(JSON.stringify({initialHistory:data.initialHistory??[],coverage:data.coverage??null,dailyValidation:data.dailyValidation??null},null,2));
   if(sessions.current.get(connectionId)===session)setArchiveControl({session,message:'Historical discovery report copied.'});
  }catch{if(sessions.current.get(connectionId)===session)setArchiveControl({session,error:'Could not copy historical discovery report.'});}
  finally{setArchiveSaving(false);}
 };
 const copyIntradayCoverage=async()=>{
  if(!currentSession||archiveSaving)return;const session=currentSession;setArchiveSaving(true);
  try{
   const data=await liveRequest('market-intraday-coverage',null,{connectionId},session.controller.signal);
   if(sessions.current.get(connectionId)!==session)return;
   if(!Array.isArray(data?.reports)||data.chartApproved!==false||data.intradayBoundariesVerified!==false)throw Error('Invalid intraday coverage report.');
   await navigator.clipboard.writeText(JSON.stringify(data,null,2));
   if(sessions.current.get(connectionId)===session)setArchiveControl({session,message:'Intraday coverage report copied.'});
  }catch{if(sessions.current.get(connectionId)===session)setArchiveControl({session,error:'Could not copy intraday coverage report.'});}
  finally{setArchiveSaving(false);}
 };
 const changeArchiveCollection=async enabled=>{
  if(!currentSession||archiveSaving)return;const session=currentSession;setArchiveSaving(true);
  try{const data=await liveRequest('market-archive-step',null,{connectionId,enabled,progressOnly:true},session.controller.signal);if(sessions.current.get(connectionId)===session)setArchiveProgressState({session,data,error:null});}
  catch{if(sessions.current.get(connectionId)===session)setArchiveProgressState(old=>({session,data:old?.session===session?old.data:null,error:'Could not change collection setting.'}));}
  finally{setArchiveSaving(false);}
 };
 const probeRef=useRef(null),[probeState,setProbeState]=useState(null);
 const activeProbe=probeState?.session===currentSession?probeState:null;
 useEffect(()=>()=>{probeRef.current?.abort();probeRef.current=null;},[currentSession,connectionId,visible]);
 const journal=journalState?.key===selectedKey&&journalState?.session===currentSession?journalState:null;
 useEffect(()=>{
  if(!visible||!selectedKey||!currentSession)return;
  const controller=new AbortController();let timer,failures=0,delay=30000;
  const valid=()=>!controller.signal.aborted&&sessions.current.get(connectionId)===currentSession;
  setJournalState({key:selectedKey,session:currentSession,data:null,status:'loading'});
  const load=async()=>{
   try{
    const data=await liveRequest('journal-statistics',null,{connectionId,accountId:Number(selected)},controller.signal);
    failures=0;delay=30000;
    if(valid())setJournalState({key:selectedKey,session:currentSession,data,status:'ready'});
   }catch(e){delay=require('../../utils/recovery').retryDelay(failures++,e)??30000;if(valid())setJournalState({key:selectedKey,session:currentSession,data:null,status:'error'});}
   finally{if(valid())timer=setTimeout(load,delay);}
  };
  void load();
  return()=>{controller.abort();clearTimeout(timer);};
 },[visible,connectionId,selected,selectedKey,currentSession,resumeRevision]);
 useEffect(()=>{onActivity(active);},[active,onActivity]);
 const patch=(s,change)=>{if(sessions.current.get(s.id)!==s)return;setStates(old=>sessions.current.get(s.id)===s?{...old,[s.id]:{...old[s.id],...(typeof change==='function'?change(old[s.id]):change)}}:old);};
 function cancelSession(s){clearTimeout(s.timer);s.stream?.abort();s.mirrorRead?.abort();s.controller.abort();}
 const stopProvider=useCallback((id,message='')=>{
  const s=sessions.current.get(id);if(s){sessions.current.delete(id);cancelSession(s);}
  setStates(old=>{const next={...old};delete next[id];return next;});
  setProviderMessages(old=>({...old,[id]:message}));
 },[]);
 const stopAll=()=>{for(const s of sessions.current.values())cancelSession(s);sessions.current.clear();setStates({});};
 const forgetAccess=()=>{accessRetryPending.current=false;stopAll();pausedProviders.current.clear();intentRef.current=null;restoredScope.current=null;selectionRevision.current++;accessGeneration.current++;setConnections(null);setTradingExpiresAt(null);setShowConnections(false);setMonitorEditing(false);};
 const verificationRequired=()=>{forgetAccess();window.location.replace('/device-access');};
 const acceptConnections=r=>{
  const scope=r.deviceAuthenticated===true&&typeof r.resumeScope==='string'?r.resumeScope:null;
  if(intentRef.current&&intentRef.current.scope!==scope){stopAll();pausedProviders.current.clear();restoredScope.current=null;accessGeneration.current++;selectionRevision.current++;}
  if(intentRef.current?.scope!==scope)intentRef.current={scope,store:browserLiveConnectionIntent(scope)};
  providerVersions.current=new Map(r.connections.map(c=>[c.id,c.sessionVersion??null]));
  setTradingExpiresAt(r.tradingExpiresAt??null);setConnections(r.connections);
 };
 const pauseProvider=(id,message)=>{
  const s=sessions.current.get(id);if(!s)return;
  pausedProviders.current.set(id,{mode:s.mode,version:providerVersions.current.get(id)??null});stopProvider(id,message);setError(message);
 };
 useEffect(()=>{
  if(!secure){setRestoring(false);return;}
  const controller=new AbortController();let timer,failures=0;
  const restore=async()=>{
   try{
    const result=await readLiveConnections(controller.signal);
    if(controller.signal.aborted)return;
    if(https&&!(Number.isFinite(result.tradingExpiresAt)&&result.tradingExpiresAt>Date.now())){setRestoring(false);return;}
    acceptConnections(result);setRemembered(result.selection??null);setError('');setRestoring(false);
   }catch(e){
    if(controller.signal.aborted)return;
    if(e.deviceAuthRequired){setRestoring(false);verificationRequired();return;}
    if(e.status===403||e.status===401){setRestoring(false);return;}
    setError('Reconnecting to Babylon…');timer=setTimeout(restore,[2000,5000,15000,30000][Math.min(failures++,3)]);
   }
  };
  void restore();return()=>{controller.abort();clearTimeout(timer);};
 },[secure,https]);
 useEffect(()=>()=>{for(const s of sessions.current.values())cancelSession(s);sessions.current.clear();unlockingRef.current?.abort();selectionRevision.current++;accessGeneration.current++;},[]);
 const unlock=async e=>{
  e.preventDefault();if(!secure||unlockingRef.current)return;
  const key=input.current?.value.trim()||'';if(input.current)input.current.value='';
  const c=new AbortController();unlockingRef.current=c;setUnlocking(true);setError('');
  try{
   const r=await liveRequest('connections',key,{},c.signal);
   if(unlockingRef.current!==c)return;
   if(https&&!(Number.isFinite(r.tradingExpiresAt)&&r.tradingExpiresAt>Date.now()))throw Error('Trading authorization unavailable. Use a same-origin trusted HTTPS browser.');
   accessGeneration.current++;acceptConnections(r);setRemembered(r.selection??null);setShowUnlock(false);setShowConnections(true);
  }catch(e){if(unlockingRef.current===c)setError(e.message);}
  finally{if(unlockingRef.current===c){unlockingRef.current=null;setUnlocking(false);}}
 };
 const lock=async()=>{
  if(lockingRef.current)return;lockingRef.current=true;accessGeneration.current++;
  try{
   try{await flushLayoutRef.current?.();}catch{/* Lock takes priority over layout saving. */}
   intentRef.current?.store.clear();pausedProviders.current.clear();accessRetryPending.current=false;stopAll();setError('');
   const result=await liveRequest('lock',null);forgetAccess();setRemembered(null);if(result?.signedOut)window.location.replace('/device-access');
  }catch(e){if(e.deviceAuthRequired){verificationRequired();return;}if(e.status===403)forgetAccess();else setError('Could not lock this browser. '+e.message);}
  finally{lockingRef.current=false;}
 };
 useEffect(()=>{if(!https||!connections||!Number.isFinite(tradingExpiresAt))return;const timer=setTimeout(()=>{if(intentRef.current?.scope){verificationRequired();return;}forgetAccess();setError('Browser authorization expired. Unlock again.');},Math.max(0,tradingExpiresAt-Date.now()));return()=>clearTimeout(timer);},[https,connections,tradingExpiresAt]);
 const refreshConnections=async()=>{
  if(lockingRef.current||checkingConnections.current||!intentRef.current)return;
  const generation=accessGeneration.current,check={};checkingConnections.current=check;
  try{
   const r=await readLiveConnections();
   if(generation!==accessGeneration.current)return;
   if(https&&!(Number.isFinite(r.tradingExpiresAt)&&r.tradingExpiresAt>Date.now())){forgetAccess();setError('Browser authorization expired. Unlock again.');return;}
   const recovered=accessRetryPending.current;accessRetryPending.current=false;
   acceptConnections(r);
   for(const id of sessions.current.keys())if(!r.connections.some(c=>c.id===id)){intentRef.current?.store.disconnect(id);stopProvider(id,'Live availability disabled');}
   for(const [id,paused] of pausedProviders.current){
    const c=r.connections.find(c=>c.id===id);
    if(!c){pausedProviders.current.delete(id);intentRef.current?.store.disconnect(id);setProviderMessages(old=>({...old,[id]:'Live availability disabled'}));}
    else if(providerResumeReady(paused,c)){pausedProviders.current.delete(id);start(id,paused.mode,r.connections);}
    else if(c.sessionAvailable===false)paused.version=null;
   }
   if(!pausedProviders.current.size)setError(old=>old==='Could not reach Babylon for Live access'||old==='Reconnecting to Babylon…'?'':old);
   if(recovered){setResumeRevision(n=>n+1);for(const s of sessions.current.values())if(s.fastStale)invalidate(s);}
  }catch(e){if(generation!==accessGeneration.current)return;if(e.deviceAuthRequired){verificationRequired();return;}if(e.status===403||e.status===401){forgetAccess();setError(e.message);}else{accessRetryPending.current=true;setError('Reconnecting to Babylon…');}}
  finally{if(checkingConnections.current===check)checkingConnections.current=null;}
 };
 useEffect(()=>{if(visible&&connections)void refreshConnections();else if(!visible){setShowConnections(false);setMonitorEditing(false);}},[visible]);
 // Restore explicit connection intent only after fresh server authorization,
 // once per credential scope. No credentials or account snapshots are stored.
 useEffect(()=>{
  if(!visible||!connections||!intentRef.current?.scope||restoredScope.current===intentRef.current.scope)return;
  restoredScope.current=intentRef.current.scope;
  for(const p of intentRef.current.store.restore(connections))start(p.id,p.mode,connections);
 },[visible,connections]);
 // Retry failed local access independently of a paused provider; no provider login.
 useEffect(()=>{if(!visible||!connections)return;const timer=setInterval(()=>{if(accessRetryPending.current)void refreshConnections();},5000);return()=>clearInterval(timer);},[visible,connections]);
 // Only local authorization checks while waiting for the journal to renew
 // its token. Do not repeatedly contact or log in to the provider.
 useEffect(()=>{if(!visible||!connections)return;const timer=setInterval(()=>{if(pausedProviders.current.size)void refreshConnections();},30000);return()=>clearInterval(timer);},[visible,connections]);
 useEffect(()=>{
  if(!showConnections)return;
  const close=e=>{if(!menuRef.current?.contains(e.target))setShowConnections(false);};
  const escape=e=>{if(e.key==='Escape')setShowConnections(false);};
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape);};
 },[showConnections]);
 useEffect(()=>{
  if(!visible)return;
  return observeLiveResume(document,window,()=>{
   setResumeRevision(n=>n+1);
   void refreshConnections();
   for(const s of sessions.current.values()){
    const at=resumeMirrorSession(s,Date.now());
    patch(s,{stale:true,displayStale:true,status:'Refreshing after app switch',userStream:s.mode==='websocket'?'Reconnecting User stream':null,userDiagnostics:null});
    if(!s.running)schedule(s,at);
   }
  });
 },[visible]);
 function schedule(s,at){
  if(sessions.current.get(s.id)!==s)return;
  clearTimeout(s.timer);s.next=at;s.timer=setTimeout(()=>void poll(s),Math.max(0,at-Date.now()));
 }
 function invalidate(s){
  if(sessions.current.get(s.id)!==s)return;
  s.dirty=true;if(!s.running)schedule(s,Math.max(Date.now(),s.earliest));
 }
 const displayedSnapshot=s=>s.managedView??s.positionProjection.project(s.orderProjection.project(s.snapshot));
 // A separate local wait preserves the original independent browser fast
 // barrier without delaying warm display or causing a new provider poll.
 async function maintainManagedBaseline(s,health,signal){
  const valid=()=>!signal.aborted&&sessions.current.get(s.id)===s&&s.fast===health&&health.connected&&s.managed;
  await runManagedBaseline({signal,valid,capture:()=>({orderBarrier:s.orderProjection.barrier(),positionBarrier:s.positionProjection.barrier(),startedAt:Date.now(),accountEvents:health.diagnostics?.counts?.account}),read:child=>liveRequest('mirror',null,{connectionId:s.id,managed:true,transport:s.mode,baseline:true},child),accept:(data,before)=>{
    if(data.sharedSnapshot!==false||data.managedSnapshot!==true||data.managedCurrent!==true||health.unsafe||data.accountReceivedAt<(s.snapshot?.accountReceivedAt??0))return false;
    s.snapshot=mergeMirrorSnapshot(s.snapshot,data);s.orderProjection.reconcile(s.snapshot,before.orderBarrier);s.positionProjection.reconcile(s.snapshot,before.positionBarrier);
    record('fast-baseline');s.fastStale=false;health.baselineReady=true;health.baselinePollStartedAt=before.startedAt;health.baselineAccountEvents=health.diagnostics?.counts?.account===before.accountEvents?before.accountEvents:null;
    const earlier=earlierManagedPoll(s,Date.now());
    if(earlier!==null){s.earliest=earlier;schedule(s,earlier);tradingTrace.record('recovery',{component:'managed-poll-wake',status:'wake'});}
    return true;
   },observe:fields=>tradingTrace.record('baseline-read',fields)});
 }
 function startUserStream(s,data){
  if(s.mode!=='websocket'||sessions.current.get(s.id)!==s)return;
  const ids=data.accounts.filter(a=>a.monitored!==false).map(a=>a.id).sort((a,b)=>a-b).join(',');
  if(s.streamKey===ids||s.streamLimitedUntil>Date.now())return;
  s.stream?.abort();s.fast=null;s.streamKey=ids;s.orderProjection.reset();s.positionProjection.reset();
  patch(s,{snapshot:displayedSnapshot(s),orderProjection:s.orderProjection.stats(),positionProjection:s.positionProjection.stats()});
  const controller=new AbortController();s.stream=controller;
  patch(s,{userStream:'Connecting User stream',userDiagnostics:null});
  setUserCopyStatus('');
  const valid=()=>sessions.current.get(s.id)===s&&s.stream===controller&&!controller.signal.aborted;
  let failures=0,preferSocket=true;
  const run=async()=>{
   let terminal=false,connectedAt=null,retryAfter=0,relayTransport=null;
   const health={generation:{},connected:false,baselineReady:false,unsafe:false,diagnostics:null};s.fast=health;
   const baselineController=new AbortController(),cancelBaseline=()=>baselineController.abort();
   controller.signal.addEventListener('abort',cancelBaseline,{once:true});
   try{
    await readMirrorEvents(null,s.id,controller.signal,batch=>{
     if(!valid())return;
     if(batch.status==='revoked'||batch.revoked){pauseProvider(s.id,'Provider session unavailable — waiting for journal authentication');return;}
     if(batch.status==='disconnected')terminal=true;
     const receivedAt=Date.now(),projectionStarted=performance.now();if(batch.status==='connected'&&connectedAt===null)connectedAt=receivedAt;
     const diagnostics=userStreamDiagnostics(health.diagnostics,batch,receivedAt);
     health.connected=batch.status==='connected';
     if(!health.connected){health.baselineReady=false;if(terminal)cancelBaseline();}
     if(batch.orderOverflow||batch.positionOverflow||!Array.isArray(batch.orders)||!Array.isArray(batch.positions)||!diagnostics||diagnostics.lastRelayAt!==receivedAt||diagnostics.rejectedOrders!==0||diagnostics.rejectedPositions!==0||diagnostics.unrecognizedCount!==0||diagnostics.rejectedTrades!==0||batch.truncated)health.unsafe=true;
     health.diagnostics=diagnostics;
     tradingTrace.record('user-batch',{status:batch.status,orderCount:batch.orders?.length,positionCount:batch.positions?.length,tradeCount:batch.trades?.length,rejectedOrders:batch.rejectedOrders,rejectedPositions:batch.rejectedPositions,rejectedTrades:batch.rejectedTrades,unrecognizedCount:diagnostics?.unrecognizedCount,accountEventCount:diagnostics?.counts?.account,tradeEventCount:diagnostics?.counts?.trade,orderOverflow:batch.orderOverflow,positionOverflow:batch.positionOverflow,dirty:batch.dirty,unsafe:health.unsafe,baselineReady:health.baselineReady,eventAgeMs:Number.isFinite(batch.lastEventAt)?receivedAt-batch.lastEventAt:undefined});
     tradingTrace.recordUserBatchRows(tradingTrace,batch);
     if((batch.rejectedOrders??0)>(health.lastTraceRejectedOrders??0))for(const sample of (diagnostics?.orderRejectionSamples??[])){const shape=sample.nested?.data??sample.arguments?.[0];const fields=shape?.fields;tradingTrace.record('order-rejection',{reasons:sample.reasons,rejectedOrders:batch.rejectedOrders,orderStatus:sample.orderStatus,orderType:sample.orderType,argumentCount:sample.argumentCount,limitPriceKind:fields?.limitPrice,stopPriceKind:fields?.stopPrice,trailPriceKind:fields?.trailPrice,parentOrderIdKind:fields?.parentOrderId,linkedOrderIdKind:fields?.linkedOrderId});}
     health.lastTraceRejectedOrders=batch.rejectedOrders??0;
      // Publish the projected book and its stream diagnostics together; no intermediate React update.
     if(batch.status==='connected'&&Array.isArray(batch.orders)&&!batch.orderOverflow){
      if(!s.orderProjection.apply(s.snapshot,batch.orders,receivedAt)){health.unsafe=true;s.orderProjection.reset();}
     }else if(batch.status==='disconnected'||batch.orderOverflow)s.orderProjection.reset();
     if(batch.status==='connected'&&Array.isArray(batch.positions)&&!batch.positionOverflow){
      if(!s.positionProjection.apply(s.snapshot,batch.positions)){health.unsafe=true;s.positionProjection.reset();}
     }else if(batch.status==='disconnected'||batch.positionOverflow)s.positionProjection.reset();
     const projected={snapshot:displayedSnapshot(s),orderProjection:s.orderProjection.stats(),positionProjection:s.positionProjection.stats()};
     patch(s,old=>({userStream:batch.status==='connected'?'User WebSocket connected':batch.status==='connecting'?'Connecting User stream':'User stream disconnected · '+streamReason(batch.reason),userDiagnostics:userStreamDiagnostics(old.userDiagnostics,batch,receivedAt),...projected}));
     if(batch.relayTiming)tradingTrace.record('relay-projected',{relaySequence:batch.relayTiming.sequence,durationMs:Math.max(0,performance.now()-projectionStarted),status:batch.status});
     if(batch.dirty)invalidate(s);
     if(health.connected&&s.managed&&!health.baselineTask){health.baselineTask=true;void maintainManagedBaseline(s,health,baselineController.signal);}
    },undefined,{preferSocket,onTransport:transport=>{relayTransport=transport;}});
    health.connected=false;health.baselineReady=false;
    if(valid()&&!terminal){s.orderProjection.reset();s.positionProjection.reset();patch(s,{userStream:'User stream disconnected · event relay ended',snapshot:displayedSnapshot(s),orderProjection:s.orderProjection.stats(),positionProjection:s.positionProjection.stats()});}
   }catch(e){
    health.connected=false;health.baselineReady=false;
    if(!valid())return;
    if(e.deviceAuthRequired){verificationRequired();return;}
    if(e.status===403){s.streamKey=null;markMirrorStale(s);patch(s,{stale:true,displayStale:true,userStream:'Verifying connection'});void refreshConnections();invalidate(s);return;}
    if(e.status===401){pauseProvider(s.id,'Provider session unavailable — waiting for journal authentication');return;}
    if(e.status===404){s.streamKey=null;void refreshConnections();invalidate(s);return;}
    if(e.status===409){s.streamKey=null;invalidate(s);return;}
    if(e.status===429)retryAfter=Math.max(60000,e.retryAfterMs??60000);
    s.orderProjection.reset();s.positionProjection.reset();patch(s,{userStream:'User stream unavailable · '+streamReason(e.message),snapshot:displayedSnapshot(s),orderProjection:s.orderProjection.stats(),positionProjection:s.positionProjection.stats()});
   }finally{cancelBaseline();controller.signal.removeEventListener('abort',cancelBaseline);}
   if(!valid())return;
   // A failed established socket gets a fresh SSE generation; if that
   // ends, retry WebSocket. Foreground/scope restart prefers WebSocket.
   preferSocket=relayTransport!=='websocket';
   // Continue REST account snapshots while the User Hub recovers. Rebuild
   // event projections from fresh snapshots, never replay old order events.
   if(connectedAt!==null&&Date.now()-connectedAt>=60000)failures=0;
   const delay=Math.max(retryAfter,[2000,5000,15000,60000][Math.min(failures++,3)]);
   if(retryAfter)s.streamLimitedUntil=Date.now()+retryAfter;
   patch(s,{userStream:'User stream disconnected · retrying in '+Math.ceil(delay/1000)+'s',userDiagnostics:null});
   const retryTimer=setTimeout(()=>{controller.signal.removeEventListener('abort',cancelRetry);if(valid()){s.orderProjection.reset();s.positionProjection.reset();void run();}},delay);
   const cancelRetry=()=>clearTimeout(retryTimer);
   controller.signal.addEventListener('abort',cancelRetry,{once:true});
  };
  void run();
 }
 async function poll(s){
  if(sessions.current.get(s.id)!==s||s.running)return;
  clearTimeout(s.timer);s.running=true;s.dirty=false;patch(s,old=>({busy:!s.managed||!s.snapshot,status:s.managed&&s.snapshot?old.status:'Refreshing',lastRestStartedAt:Date.now()}));
  let delay=30000;
  const orderBarrier=s.orderProjection.barrier(),positionBarrier=s.positionProjection.barrier(),health=s.fast?.connected?s.fast:null;
  const baselineStartedAt=Date.now(),baselineAccountEvents=health?.diagnostics?.counts?.account,resumeGeneration=s.resumeGeneration||0;
  const readController=new AbortController();s.mirrorRead=readController;
  const timeout=setTimeout(()=>readController.abort(),65000);
  try{
   let data=await liveRequest('mirror',null,{connectionId:s.id,managed:true,enroll:!s.managed,transport:s.mode,knownVersion:s.managedVersion},readController.signal);
   if(sessions.current.get(s.id)!==s)return;
   // A response started before foreground recovery cannot restore freshness.
   if((s.resumeGeneration||0)!==resumeGeneration){delay=s.managed?0:3000;return;}
   if(data.unchanged===true){if(!s.managedPayload||s.managedVersion!==data.managedVersion)throw Error('Managed account cache changed.');data={...s.managedPayload,...data};}
   else if(data.managedSnapshot===true){s.managedPayload=data;s.managedVersion=data.managedVersion;}
   s.managed=data.managedSnapshot===true;
   if(s.managed&&data.accountReceivedAt<(s.snapshot?.accountReceivedAt??0)){delay=1000;return;}
   const serverCurrent=s.managed&&data.managedCurrent===true;
   s.managedCurrent=serverCurrent;
   const managedFault=data.managedFault??null;
   if(s.lastTraceManagedCurrent!==serverCurrent||s.lastTraceManagedFault!==managedFault){tradingTrace.record('managed-account',{ready:serverCurrent,reason:managedFault});s.lastTraceManagedCurrent=serverCurrent;s.lastTraceManagedFault=managedFault;}
   const sameShared=data.sharedSnapshot===true&&s.snapshot?.accountReceivedAt===data.accountReceivedAt;
   if(!sameShared){s.snapshot=mergeMirrorSnapshot(s.snapshot,data);
    // A reused snapshot predates this browser's request barrier. Do not
    // discard newer User Hub projections or authorize a fast baseline from it.
    if(!data.sharedSnapshot){s.orderProjection.reconcile(s.snapshot,orderBarrier);s.positionProjection.reconcile(s.snapshot,positionBarrier);}
   }
   if(data.unchanged!==true)s.managedView=s.managed&&data.managedView?mergeMirrorSnapshot(s.managedView??s.snapshot,data.managedView):null;
   s.fastStale=s.managed?(data.sharedSnapshot===true&&(!sameShared||s.fastStale===true)):data.sharedSnapshot===true&&s.fastStale===true;
   if(accountDisplayRecovered(data,s.staleAccountAt,Date.now()))s.displayStale=false;
   if(serverCurrent)s.displayStale=false;
   if(s.managed&&!serverCurrent){s.fastStale=true;if(s.fast)s.fast.baselineReady=false;}
   const accountStale=s.managed?!serverCurrent:s.fastStale===true;
   s.readFailures=0;if(!accountStale)record('account-current');
   // Server-current data enables ordinary device binding only. Shared
   // evidence never establishes this browser's fast execution barrier.
   if(data.sharedSnapshot&&health&&(!s.managed||!sameShared))health.baselineReady=false;if(!data.sharedSnapshot&&health&&s.fast===health&&health.connected&&!health.unsafe){health.baselineReady=true;health.baselineAccountEvents=health.diagnostics?.counts?.account===baselineAccountEvents?baselineAccountEvents:null;health.baselinePollStartedAt=baselineStartedAt;}
   patch(s,old=>({snapshot:displayedSnapshot(s),orderProjection:s.orderProjection.stats(),positionProjection:s.positionProjection.stats(),lastRestCompletedAt:data.sharedSnapshot?data.accountReceivedAt:Date.now(),managed:s.managed,stale:accountStale,displayStale:accountStale&&s.displayStale!==false,retryAt:null,error:'',status:accountStale?'Waiting for fresh account snapshot':data.snapshots.some(a=>a.error)?'Some accounts unavailable':'Connected',advisories:Object.fromEntries(Object.entries(old.advisories??{}).filter(([id])=>data.accounts.some(a=>String(a.id)===id&&a.monitored!==false)))}));
   startUserStream(s,data);
   delay=s.managed?1000:data.nextPollMs+250;s.earliest=Date.now()+(s.managed?1000:Math.max(3000,data.minPollMs??data.nextPollMs)+250);
  }catch(e){
   if(sessions.current.get(s.id)!==s)return;
   if((s.resumeGeneration||0)!==resumeGeneration){delay=s.managed?0:3000;return;}
   if(e.deviceAuthRequired){verificationRequired();return;}
   if(e.status===403||e.status===404){markMirrorStale(s);if(s.fast)s.fast.baselineReady=false;patch(s,{stale:true,displayStale:true,status:'Verifying connection'});void refreshConnections();return;}
   if(e.status===401){pauseProvider(s.id,'Provider session unavailable — waiting for journal authentication');return;}
   if(e.status===429){delay=(e.retryAfterMs??60000)+500;s.limitedUntil=Date.now()+delay;}
   else if(s.managed){delay=retryDelay(s.readFailures||0,e)??30000;s.readFailures=(s.readFailures||0)+1;}
   markMirrorStale(s);if(s.fast)s.fast.baselineReady=false;
   patch(s,{error:e.message,stale:true,displayStale:true,status:e.status===429?'Waiting for retry':'Unavailable',retryAt:e.status===429?Date.now()+delay:null});
   s.earliest=Date.now()+delay;
  }finally{
   clearTimeout(timeout);if(s.mirrorRead===readController)s.mirrorRead=null;
   s.running=false;
   if(sessions.current.get(s.id)===s){patch(s,{busy:false});schedule(s,s.dirty?Math.max(Date.now(),s.earliest):Date.now()+delay);}
  }
 }
 function start(id,mode='websocket',available=connections){
  const connection=available?.find(c=>c.id===id);
  if(lockingRef.current||sessions.current.has(id)||!secure||!connection||!(mode==='rest'||isStreamingMode(mode)))return;
  intentRef.current?.store.connect(id,mode);
  if(connection.sessionAvailable===false){pausedProviders.current.set(id,{mode,version:null});setProviderMessages(old=>({...old,[id]:'Waiting for a valid stored provider session'}));setError('Provider session unavailable — waiting for journal authentication');return;}
  pausedProviders.current.delete(id);
  const s={id,mode,controller:new AbortController(),timer:null,running:false,next:0,earliest:0,dirty:false,snapshot:null,stream:null,streamKey:null,orderProjection:createOrderProjection(),positionProjection:createPositionProjection()};
  sessions.current.set(id,s);
  setStates(old=>({...old,[id]:{mode,snapshot:null,status:'Connecting',busy:true,stale:false,advisories:{},userStream:mode==='websocket'?'Waiting for account snapshot':null,marketStream:isStreamingMode(mode)?'Waiting for charts':null}}));
  setProviderMessages(old=>({...old,[id]:''}));setError('');void poll(s);
 }
 function remember(next){
  const value={connectionId:next.connectionId,accountId:next.id},revision=++selectionRevision.current;
  setRemembered(value);
  // Serialize writes so rapid account switching cannot persist an older choice.
  selectionQueue.current=selectionQueue.current.catch(()=>{}).then(async()=>{
   if(revision!==selectionRevision.current)return;
   try{await liveRequest('selection',null,value);}
   catch(e){if(revision===selectionRevision.current)setError('Could not remember account: '+e.message);}
  });
 }
 useEffect(()=>{if(connections&&account&&!remembered)remember(account);},[connections,account?.selectionKey,remembered]);
 const selectAccount=async key=>{const next=groups.flatMap(g=>g.accounts).find(a=>a.selectionKey===key);if(next){if(next.connectionId!==connectionId)await flushLayoutRef.current?.();remember(next);}};
 const requestMarket=useCallback((action,body,signal)=>liveRequest(action,null,{...body,connectionId},signal),[connectionId]);
 const requestChartExecutions=useCallback((body,signal)=>liveRequest('journal-chart-executions',null,{...body,connectionId},signal),[connectionId]);
 const requestJournalHistory=useCallback((body,signal)=>liveRequest('journal-history',null,{...body,connectionId},signal),[connectionId]);
 const onChartStatus=useCallback(value=>setStates(old=>old[connectionId]&&old[connectionId].marketStream!==value?{...old,[connectionId]:{...old[connectionId],marketStream:value}}:old),[connectionId]);
 const readMarketStream=useCallback((ids,signal,onBatch,view)=>readMarketEvents(null,connectionId,ids,signal,onBatch,fetch,{continuity:true,view,snapshotMinutes:1440}),[connectionId]);
 const releaseMarketStream=useCallback(view=>releaseMarketView(connectionId,view),[connectionId]);
 const onStreamRevoked=useCallback(error=>{if(error?.deviceAuthRequired){verificationRequired();return;}pauseProvider(connectionId,'Provider session unavailable — waiting for journal authentication');void refreshConnections();},[connectionId,stopProvider]);
 const refresh=()=>{const s=sessions.current.get(connectionId);if(s)invalidate(s);};
 const getPracticeFastView=useCallback(()=>{
  const s=sessions.current.get(connectionId),h=s?.fast;
  if(!s||!h||s.controller.signal.aborted||s.stream?.signal.aborted)return null;
  const o=s.orderProjection.stats(),p=s.positionProjection.stats();
  return {mode:s.mode,userStream:h.connected?'User WebSocket connected':'disconnected',stale:s.fastStale!==false,managedCurrent:s.managed===true&&s.managedCurrent===true&&s.displayStale===false,generation:h.generation,baselineReady:h.baselineReady,unsafe:h.unsafe,orderBarrier:s.orderProjection.barrier(),getOrderReceipt:(accountId,orderId)=>s.orderProjection.receipt(accountId,orderId),getOrderReceiptsAfter:(accountId,barrier)=>s.orderProjection.receiptsAfter(accountId,barrier),rawSnapshot:s.snapshot,baselineAccountEvents:h.baselineAccountEvents,baselinePollStartedAt:h.baselinePollStartedAt,snapshot:s.positionProjection.project(s.orderProjection.project(s.snapshot)),diagnostics:h.diagnostics,orderConflicts:o.conflicts,positionConflicts:p.conflicts,orderRejected:o.rejected,positionRejected:p.rejected};
 },[connectionId]);
 const copyUserDiagnostics=async()=>{
  try{
   if(current?.mode!=='websocket'||!current.userDiagnostics)throw Error('User stream diagnostics unavailable');
   const report={version:1,transport:current.mode,userStream:current.userStream,events:current.userDiagnostics,orderProjection:current.orderProjection??null,positionProjection:current.positionProjection??null,rest:{minimumPollMs:current.snapshot?.minPollMs??null,lastStartedAt:current.lastRestStartedAt??null,lastCompletedAt:current.lastRestCompletedAt??null,accountReceivedAt:current.snapshot?.accountReceivedAt??null,stale:!!current.stale}};
   await navigator.clipboard.writeText(JSON.stringify(report,null,2));setUserCopyStatus('User Hub diagnostics copied.');
  }catch{setUserCopyStatus('Could not copy User Hub diagnostics.');}
 };
 const copyChartLoadDetails=async()=>{
  try{const details=chartActionsRef.current?.chartLoadDetails();if(!details)throw Error('No chart timings');await navigator.clipboard.writeText(JSON.stringify(details,null,2));setChartLoadCopyStatus('Chart loading timings copied.');}catch{setChartLoadCopyStatus('Could not copy chart loading timings.');}
 };
 const copyDailyCandleDetails=async()=>{
  try{const details=chartActionsRef.current?.dailyCandleDetails();if(!details?.charts.length){setDailyCopyStatus('Open a daily chart first.');return;}await navigator.clipboard.writeText(JSON.stringify(details,null,2));setDailyCopyStatus('Daily candle details copied.');}catch{setDailyCopyStatus('Could not copy daily candle details.');}
 };
 const runSessionDiagnostics=async()=>{
  if(sessionBusy||probeRef.current||!sessionDate)return;setSessionBusy(true);setSessionReport(null);setSessionStatus('Reading hourly history…');
  try{const report=await chartActionsRef.current?.dailySessionDetails(sessionDate);if(!report)throw Error('Charts not ready.');setSessionReport(report);setSessionStatus(report.hourly.length?'Daily session comparison ready to copy.':'No hourly bars returned for this date; copy the comparison anyway.');}
  catch(e){setSessionStatus(['Select a daily chart first.','Choose a completed date at least four UTC days ago.','Charts not ready.'].includes(e.message)?e.message:'Historical hourly request failed; retry later.');}
  finally{setSessionBusy(false);}
 };
 const copySessionDetails=async()=>{try{await navigator.clipboard.writeText(JSON.stringify(sessionReport,null,2));setSessionStatus('Daily session comparison copied.');}catch{setSessionStatus('Could not copy daily session comparison.');}};
 const runMgcProbe=async(mode='registry')=>{
  if(!currentSession||probeRef.current||sessionBusy)return;
  const controller=new AbortController(),session=currentSession;probeRef.current=controller;
  const signal=AbortSignal.any([controller.signal,session.controller.signal]);
  const valid=()=>!signal.aborted&&probeRef.current===controller&&sessions.current.get(connectionId)===session;
  setProbeState({session,busy:true,status:mode==='mnq-registry'?'Checking MNQ registry…':'Checking MGC registry…',report:null});
  try{
   const report=await (mode==='mnq-registry'?runMnqRegistrySetup:runMgcRegistrySetup)(requestMarket,signal,(done,total,contract,step)=>{if(valid())setProbeState({session,busy:true,status:done+'/'+total+' · '+contract+' · '+step,report:null});});
   if(valid())setProbeState({session,busy:false,status:report.stopped?'Probe stopped: '+report.stopped+' · '+report.results.length+'/'+report.totalSteps:(mode==='registry'||mode==='mnq-registry')?'Registry: '+(report.registry?.status??'unavailable')+' · Copy report to inspect stored records.':'Probe complete · '+report.results.length+'/'+report.totalSteps,report});
  }catch{if(valid())setProbeState({session,busy:false,status:'Historical probe failed.',report:null});}
  finally{if(probeRef.current===controller)probeRef.current=null;}
 };
 const copyMgcProbe=async()=>{if(!activeProbe?.report)return;try{await navigator.clipboard.writeText(JSON.stringify(activeProbe.report));setProbeState(old=>old?.session===currentSession?{...old,status:'Historical comparison copied.'}:old);}catch{setProbeState(old=>old?.session===currentSession?{...old,status:'Could not copy historical comparison.'}:old);}};
 const saveMonitor=async()=>{
  const s=sessions.current.get(connectionId);if(!s||savingMonitor)return;setSavingMonitor(true);
  try{await liveRequest('mirror-settings',null,{connectionId:s.id,accountIds:monitorDraft},s.controller.signal);if(sessions.current.get(s.id)===s){setMonitorEditing(false);invalidate(s);}}
  catch(e){if(sessions.current.get(s.id)===s)setError(e.message);}
  finally{setSavingMonitor(false);}
 };
 // The app hides the stable Live host on navigation. Keep both the selected
 // chart source and provider sessions mounted until explicit disconnection.
 const headerButton='w-[7.5rem] max-w-full whitespace-nowrap rounded-lg border border-border bg-bg-input px-3 py-1.5 text-sm font-semibold disabled:opacity-40';
 const selectedGroup=connections?.find(c=>c.id===connectionId)?.label??'TopstepX';
 const openSettings=()=>{setMonitorDraft(snapshot?.monitorIds??null);setMonitorEditing(true);};
 return <>
  <LiveMirrorWorkspace mobile={mobile} key={connectionId||'disconnected'} chartEnabled={!!current} connectionId={connectionId} transport={current?.mode??'rest'} getPracticeFastView={getPracticeFastView} streamComparisonView={{mode:current?.mode,userStream:current?.userStream,stale:current?.stale,snapshot,diagnostics:current?.userDiagnostics,orderConflicts:current?.orderProjection?.conflicts,positionConflicts:current?.positionProjection?.conflicts,orderRejected:current?.orderProjection?.rejected,positionRejected:current?.positionProjection?.rejected}} requestMarket={requestMarket} requestJournalHistory={requestJournalHistory} requestChartExecutions={requestChartExecutions} visible={visible} resumeRevision={resumeRevision} readMarketStream={readMarketStream} releaseMarketStream={releaseMarketStream} onChartStatus={onChartStatus} onStreamRevoked={onStreamRevoked} snapshot={snapshot} journalStatistics={journal?.data??null} journalStatisticsStatus={journal?.status??'loading'} selected={selected} selectedKey={selectedKey} flushLayoutRef={flushLayoutRef} chartActionsRef={chartActionsRef} onChartDetails={onChartDetails} setSelected={selectAccount} accountGroups={groups} group={selectedGroup} refresh={refresh} busy={current?.busy} stale={current?.stale} displayStale={current?.displayStale??current?.stale} locked={!connections} status={current?current.status+(current.userStream?' · '+current.userStream:''):connections?'No provider connected':'Locked'} advisories={current?.advisories??{}} onAdvisory={(id,action)=>setStates(old=>old[connectionId]?{...old,[connectionId]:{...old[connectionId],advisories:{...old[connectionId].advisories,[id]:updateAdvisory(old[connectionId].advisories[id],action)}}}:old)}
   left={connections?<div ref={menuRef} className="relative">
    <button type="button" className={mobile?'rr-live-header-icon':headerButton} aria-label="Connections" title={active?'Connections · '+Object.keys(states).length+' active':'Connections'} aria-expanded={showConnections} onClick={()=>{setShowConnections(v=>!v);if(!showConnections)void refreshConnections();}}>{mobile?<><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 2v6m6-6v6M7 8h10v4a5 5 0 0 1-5 5 5 5 0 0 1-5-5zM12 17v5"/></svg>{active&&<span className="rr-live-connection-dot" aria-hidden="true"/>}</>:<>Connections{active?' · '+Object.keys(states).length:''}</>}</button>
    {showConnections&&<div className="absolute left-0 top-full mt-2 w-[min(360px,calc(100vw-32px))] z-50 border border-border bg-bg-surface rounded-lg shadow-xl p-3 space-y-3 max-h-[70vh] overflow-y-auto">
     <div className="flex items-center justify-between"><strong className="text-sm">Provider connections</strong><button type="button" className="text-xs underline" onClick={()=>void lock()}>Lock browser</button></div>
     {!connections.length&&<p className="text-xs text-text-secondary">No Live-enabled providers. Enable a configured connection in Settings → Providers.</p>}
     {connections.map(c=>{const state=states[c.id],mode=state?.mode??'websocket',status=providerStatus(state,c.id===connectionId);return <div key={c.id} className="rounded-md border border-border p-2 space-y-2">
      <ProviderConnectionSwitch label={c.label} active={!!state||pausedProviders.current.has(c.id)} status={pausedProviders.current.has(c.id)?'Waiting for authentication':status} onToggle={async next=>{
        if(next){start(c.id);return;}
        if(c.id===connectionId)await flushLayoutRef.current?.();
        intentRef.current?.store.disconnect(c.id);pausedProviders.current.delete(c.id);stopProvider(c.id);
        void liveRequest('mirror-disconnect',null,{connectionId:c.id}).catch(e=>setError(e.message));
      }}/>
      {state&&<p className="text-xs text-text-secondary">Accounts: {state.userStream??'REST monitoring'}</p>}{state&&isStreamingMode(mode)&&<p className="text-xs text-text-secondary">Market: {c.id===connectionId?state.marketStream??'Waiting for charts':'Not selected for charts'}</p>}
      {state&&c.id===connectionId&&account&&<button type="button" className="text-xs underline" onClick={()=>{setShowConnections(false);setPracticeCheck({selectedKey,accountId:account.id,contractId:chartDetails?.connectionId===connectionId?chartDetails.contractId:null,marketLabel:chartDetails?.connectionId===connectionId?chartDetails.market:null});}}>Practice execution · device check</button>}
      {state&&c.id===connectionId&&<HistoricalDataProgress progress={archiveView?.data} error={archiveView?.error} busy={archiveSaving} onToggle={changeArchiveCollection} onPreview={market=>{setShowConnections(false);setHistoryPreview({session:currentSession,connectionId,market});}}/>}
      {state&&c.id===connectionId&&<details className="text-xs text-text-secondary"><summary className="cursor-pointer">Diagnostics</summary><div className="mt-2 space-y-1"><p>Accounts received: {state.snapshot?.accountReceivedAt?formatDateTimeEST(state.snapshot.accountReceivedAt):'Waiting'}</p><p>Polling: ~{Math.round((state.snapshot?.nextPollMs??0)/1000)} s + request time</p>{state.mode==='websocket'&&<div className="border-t border-border pt-2 mt-2 space-y-1"><p className="font-medium text-text-primary">User Hub events</p>{state.userDiagnostics?<><p>Total: {state.userDiagnostics.count} · Accounts monitored: {state.userDiagnostics.subscribedAccountCount}</p><div className="grid grid-cols-2 gap-x-3"><span>Accounts: {state.userDiagnostics.counts.account}</span><span>Orders: {state.userDiagnostics.counts.order}</span><span>Positions: {state.userDiagnostics.counts.position}</span><span>Trades: {state.userDiagnostics.counts.trade}</span></div><p>Last event: {state.userDiagnostics.lastEventKind??'None'}{state.userDiagnostics.lastEventAt?' · '+formatDateTimeEST(state.userDiagnostics.lastEventAt):''}</p><p>Event received: {state.userDiagnostics.lastEventReceivedAt?formatDateTimeEST(state.userDiagnostics.lastEventReceivedAt):'Waiting'}</p><p>Last relay: {formatDateTimeEST(state.userDiagnostics.lastRelayAt)}</p><p>Order updates applied: {state.orderProjection?.applied??0} · Awaiting REST: {state.orderProjection?.pending??0}</p><p>Position updates applied: {state.positionProjection?.applied??0} · Awaiting REST: {state.positionProjection?.pending??0} · Rejected: {state.userDiagnostics.rejectedPositions??'Unknown'}</p><p>Rejected order payloads: {state.userDiagnostics.rejectedOrders??'Unknown'} · Projection conflicts: {state.orderProjection?.conflicts??0}</p>{!!state.userDiagnostics.orderRejectionSamples?.length&&<p className="text-warning">Latest rejection: {state.userDiagnostics.orderRejectionSamples.at(-1).reasons.join(', ')||'Unknown'} · Copy diagnostics for field types</p>}<p>REST completed: {state.lastRestCompletedAt?formatDateTimeEST(state.lastRestCompletedAt):'Waiting'}</p>{(state.userDiagnostics.unrecognizedCount>0||state.userDiagnostics.rejectedTrades>0)&&<p className="text-warning">Unrecognized events: {state.userDiagnostics.unrecognizedCount} · Rejected trade events: {state.userDiagnostics.rejectedTrades}</p>}<button type="button" className="underline" onClick={copyUserDiagnostics}>Copy User Hub diagnostics</button>{userCopyStatus&&<p role="status">{userCopyStatus}</p>}</>:<p>Waiting for User Hub diagnostics…</p>}</div>}<p>Bars received: {chartDetails?.bars??'Waiting'}</p><p>Last bar: {chartDetails?.last??'Waiting'}</p><div className="flex flex-wrap gap-3"><button type="button" className="underline" disabled={state.busy} onClick={refresh}>Refresh accounts</button>{isStreamingMode(mode)&&<button type="button" className="underline" onClick={()=>chartActionsRef.current?.reconnect()}>Reconnect charts</button>}<button type="button" className="underline" onClick={copyChartLoadDetails}>Copy chart loading timings</button><button type="button" className="underline" onClick={copyDailyCandleDetails}>Copy daily candle details</button></div>{dailyCopyStatus&&<p role="status">{dailyCopyStatus}</p>}{chartLoadCopyStatus&&<p role="status">{chartLoadCopyStatus}</p>}<div className="border-t border-border pt-2 mt-2 space-y-1"><label className="block" htmlFor="live-session-diagnostic-date">Compare daily session (selected daily chart)</label><div className="flex flex-wrap items-center gap-2"><input id="live-session-diagnostic-date" type="date" className={field} value={sessionDate} disabled={sessionBusy} onChange={e=>{setSessionDate(e.target.value);setSessionReport(null);setSessionStatus('');}}/><button type="button" className="underline disabled:opacity-40" disabled={sessionBusy||!!activeProbe?.busy||!sessionDate} onClick={runSessionDiagnostics}>Check daily session</button>{sessionReport&&<button type="button" className="underline" onClick={copySessionDetails}>Copy session comparison</button>}</div>{sessionStatus&&<p role="status">{sessionStatus}</p>}</div><div className="border-t border-border pt-2 mt-2 space-y-1"><p className="font-medium text-text-primary">Historical data</p><p>Selected market: {chartDetails?.market??'None'}</p>{control?.error&&<p role="status">{control.error}</p>}{control?.message&&<p role="status">{control.message}</p>}<button type="button" className="underline disabled:opacity-40" disabled={archiveSaving} onClick={copyInitialHistory}>Copy historical discovery report</button>{' · '}<button type="button" className="underline disabled:opacity-40" disabled={archiveSaving} onClick={copyIntradayCoverage}>Copy intraday coverage report</button>{chartDetails?.continuousHistory&&<><p>Continuous 1D / 1h history from {chartDetails.continuousHistory.firstTradingDate}</p>{chartDetails.continuousHistory.nativeIntraday&&<p>Continuous {chartDetails.continuousHistory.nativeIntraday.timeframes.join(' / ')} from {chartDetails.continuousHistory.nativeIntraday.firstHourUtc.slice(0,16).replace('T',' ')} UTC</p>}<p>Representative history is automatic across supported intervals; exact delivery is used when rollover evidence is unavailable.</p></>}{chartDetails?.archiveStatus&&<><p>Local history archive: {chartDetails.archiveProgress?.status==='unavailable'?'unavailable':chartDetails.archiveStatus}</p>{chartDetails.archiveProgress?.backfillBefore&&<p>Minute backfill: {chartDetails.archiveProgress.backfillDone?'Search finished':new Date(chartDetails.archiveProgress.backfillBefore).toISOString().slice(0,16).replace('T',' ')+' UTC'}</p>}{chartDetails.archiveProgress?.forwardUntil&&<p>Forward collection cursor: {new Date(chartDetails.archiveProgress.forwardUntil).toISOString().slice(0,16).replace('T',' ')} UTC</p>}{chartDetails.archiveProgress?.collectionStatus&&<p>Collector: {chartDetails.archiveProgress.collectionStatus}</p>}<p>Cursor dates are collection attempts, not guaranteed gap-free coverage.</p></>}<div className="flex flex-wrap gap-2"><button type="button" className="underline disabled:opacity-40" disabled={!!activeProbe?.busy||sessionBusy} onClick={()=>runMgcProbe('registry')}>Register verified MGC history</button><button type="button" className="underline disabled:opacity-40" disabled={!!activeProbe?.busy||sessionBusy} onClick={()=>runMgcProbe('mnq-registry')}>Register verified MNQ history</button>{activeProbe?.report&&<button type="button" className="underline" onClick={copyMgcProbe}>Copy historical comparison</button>}</div>{activeProbe?.status&&<p role="status">{activeProbe.status}</p>}</div></div></details>}
      {(state?.error||providerMessages[c.id])&&<p className="text-xs text-warning">{state?.error||providerMessages[c.id]}</p>}
     </div>;})}
    </div>}
   </div>:<button type="button" disabled={!secure||restoring} className={headerButton} onClick={()=>{setError('');setShowUnlock(true);}}>{restoring?'Checking…':'Unlock'}</button>}
   onMonitorSettings={openSettings} monitorSettingsDisabled={!snapshot||current?.stale}
   accountNotice={snapshot&&current?.stale?(current.managed?'Account synchronization interrupted · trading paused.':current.displayStale===false?'Account data refreshed · waiting for trading verification.':'Last known account data · risk evaluation paused.') : null}
   notice={<>{!secure&&<p role="alert" className="shrink-0 px-3 py-2 text-xs text-warning">Use trusted HTTPS to unlock Live access.</p>}{(error||current?.error)&&<p role="status" className="shrink-0 px-3 py-2 text-xs text-warning">{error||current.error}{current?.retryAt?' Next automatic retry: '+formatDateTimeEST(current.retryAt)+'.':''}</p>}</>}/>
  {visible&&practiceCheck&&connections&&<PracticeDeviceCheck key={practiceCheck.selectedKey} accountId={practiceCheck.accountId} contractId={practiceCheck.contractId} marketLabel={practiceCheck.marketLabel} onClose={()=>setPracticeCheck(null)}/>}
  {visible&&currentSession&&historyPreview?.session===currentSession&&historyPreview.connectionId===connectionId&&<ContinuousHistoryPreview connectionId={connectionId} market={historyPreview.market} onClose={()=>setHistoryPreview(null)}/>}
  {showUnlock&&visible&&<AppModal title="Unlock Live" busy={unlocking} onCancel={()=>setShowUnlock(false)}><form className="space-y-3" autoComplete="off" onSubmit={unlock}><label className="block text-xs text-text-secondary">RR Live access key<input ref={input} type="password" autoComplete="off" disabled={!secure||unlocking} required autoFocus className={field+' w-full mt-1'}/></label><p className="text-xs text-text-secondary">Unlock this browser for Live monitoring and Practice trading for 24 hours over HTTPS. Connecting a provider enables direct device authentication automatically when an eligible Practice account is selected. No provider connects until you turn on its switch.</p>{error&&<p role="alert" className="text-xs text-negative">{error}</p>}<div className="flex justify-end gap-2"><button type="button" className={button} disabled={unlocking} onClick={()=>setShowUnlock(false)}>Cancel</button><button type="submit" className={button+' bg-accent text-accent-text'} disabled={!secure||unlocking}>{unlocking?'Unlocking…':'Unlock'}</button></div></form></AppModal>}
  {monitorEditing&&visible&&snapshot&&<AppModal title="Monitored accounts" busy={savingMonitor} onCancel={()=>setMonitorEditing(false)}><div className="space-y-3 text-sm"><p className="text-xs text-text-secondary">Independent of journal import selection. All monitored accounts continue refreshing when you switch the account bar.</p><label className="flex gap-2 items-center"><input type="checkbox" checked={monitorDraft===null} onChange={e=>setMonitorDraft(e.target.checked?null:accounts.map(a=>a.id))}/>Automatically monitor all visible active accounts</label>{monitorDraft!==null&&accounts.map(a=><label key={a.id} className="flex items-center gap-2"><input type="checkbox" checked={monitorDraft.includes(a.id)} onChange={e=>setMonitorDraft(old=>e.target.checked?[...old,a.id]:old.filter(id=>id!==a.id))}/>{a.displayName??a.name}</label>)}{error&&<p role="alert" className="text-xs text-negative">{error}</p>}<div className="flex justify-end gap-2"><button type="button" className={button} disabled={savingMonitor} onClick={()=>setMonitorEditing(false)}>Cancel</button><button type="button" className={button+' bg-accent text-accent-text'} disabled={savingMonitor||current?.stale} onClick={saveMonitor}>{savingMonitor?'Saving…':'Save'}</button></div></div></AppModal>}
 </>;
}
module.exports=LiveAccountMirror;
