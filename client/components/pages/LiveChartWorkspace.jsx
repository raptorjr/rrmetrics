const React=require('react');
const {useState,useRef,useEffect,useMemo,useLayoutEffect}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('../shared/AppModal');
const {compatibleLiveLayout,loadLiveWorkspaceLayout,saveLiveWorkspaceLayout}=require('../../utils/liveWorkspaceLayout');
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const {secureOrigin}=require('../../utils/liveDiagnostics');
const {startMarketSession}=require('../../utils/liveMarketData');
const {startDemoSession}=require('../../utils/demoMarketData');
const {LIVE_SYMBOLS,subscriptionSymbols,liveMarketSpec,liveMarketCatalogue,liveChartSeries}=require('../../utils/liveMarketCatalogue');
const {projectLiveAccountOverlays}=require('../../utils/liveAccountOverlays');
const useDemoProviderTicket=require('../../utils/useDemoProviderTicket');
const {liveRequest}=require('../../utils/liveAccess');
const usePaperTrading=require('../../utils/usePaperTrading');
const {createAccountSelection,createDemoAccountReader}=require('../../utils/liveAccounts');
const LiveAccountOverview=require('./LiveAccountOverview');
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const ReplayRiskPanel=require('../shared/ReplayRiskPanel');
const ReplayStrategyPanel=require('../shared/ReplayStrategyPanel');
const ReplayDiagnosticsButton=require('../shared/ReplayDiagnosticsButton');
const {createReplayActionTrace}=require('../../utils/replayActionTrace');
const ReplayTradeHistory=require('../shared/ReplayTradeHistory');
const field='w-full min-w-0 px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm';
// Only the visual chart is detached during navigation. Its capture API
// excludes working orders/positions; the still-running simulator remains
// authoritative and supplies the current overlays on return.
function LiveChartSurface({generation,layoutCache,contractId,layoutCapture,initialLayout,...props}){
 const captureRef=useRef(null);
 const saved=useRef(layoutCache.current?.generation===generation&&layoutCache.current?.contractId===contractId?layoutCache.current.layout:compatibleLiveLayout(initialLayout,props.markets));
 useLayoutEffect(()=>{layoutCapture.current=()=>captureRef.current?.();return()=>{layoutCapture.current=null;};},[layoutCapture]);
 useLayoutEffect(()=>()=>{
  try{
   const layout=captureRef.current?.();
   if(layout)layoutCache.current={generation,contractId,layout};
  }catch{
   // Keep the last valid snapshot if a chart is still restoring. Never
   // stop the feed or discard simulated positions for a chart UI error.
  }
 },[generation,contractId,layoutCache]);
 return <ChartGrid {...props} captureRef={captureRef} restoreLayout={saved.current}/>;
}
function LiveChartWorkspace({visible=true,onFeedActivity}){
 const paper=usePaperTrading(),askConfirm=useConfirm();
 const demoFeed=useRef(null),[manualDemo,setManualDemo]=useState(false);
 const actionTraceRef=useRef(null);if(!actionTraceRef.current)actionTraceRef.current=createReplayActionTrace();
 const [accountState,setAccountState]=useState({accounts:[],selected:'',snapshot:null,loading:false,error:'',group:''});
 const accountSelection=useRef(null);
 if(!accountSelection.current)accountSelection.current=createAccountSelection(setAccountState);
 const layoutCache=useRef(null),layoutCapture=useRef(null),layoutSaving=useRef(false);
 const [initialLayout,setInitialLayout]=useState(null),[layoutError,setLayoutError]=useState(''),[layoutBusy,setLayoutBusy]=useState(false);
 const secure=secureOrigin(window.location,window.isSecureContext);
 const [symbol,setSymbol]=useState('MNQ'),[live,setLive]=useState(false),[status,setStatus]=useState('Disconnected'),[active,setActive]=useState(false),[snapshots,setSnapshots]=useState({}),[chartError,setChartError]=useState('');
 const [additionalSymbols,setAdditionalSymbols]=useState(['MGC','ES']),[focusedKey,setFocusedKey]=useState(null);
 const symbols=useMemo(()=>subscriptionSymbols(symbol,additionalSymbols),[symbol,additionalSymbols]);
 const data=snapshots[symbol]??null;
 const user=useRef(null),key=useRef(null),session=useRef(null),accessInput=useRef(null),accessKey=useRef(''),unlockRef=useRef(null);
 const [method,setMethod]=useState('demo'),[connections,setConnections]=useState(null),[connectionId,setConnectionId]=useState(''),[unlocking,setUnlocking]=useState(false),[accessError,setAccessError]=useState('');
 const [generation,setGeneration]=useState(0);
 const [showFeedDetails,setShowFeedDetails]=useState(false);
 const [expandedWorkspace,setExpandedWorkspace]=useState(false);
 const demo=method==='demo';
 useEffect(()=>{onFeedActivity?.(active);},[active,onFeedActivity]);
 useEffect(()=>{if(!visible)setExpandedWorkspace(false);},[visible]);
 useEffect(()=>()=>{session.current?.abort();session.current=null;unlockRef.current?.abort();unlockRef.current=null;accessKey.current='';accountSelection.current.clear();},[]);
 const lock=()=>{unlockRef.current?.abort();unlockRef.current=null;accessKey.current='';setConnections(null);setConnectionId('');setUnlocking(false);setAccessError('');};
 const unlock=async()=>{
  if(method!=='stored'||!secure||unlockRef.current||session.current)return;
  const value=accessInput.current?.value.trim()||'';if(accessInput.current)accessInput.current.value='';
  const controller=new AbortController();unlockRef.current=controller;setUnlocking(true);setAccessError('');
  try{const result=await liveRequest('connections',value,{},controller.signal);if(unlockRef.current!==controller)return;accessKey.current=value;setConnections(result.connections);setConnectionId(result.connections[0]?.id||'');}
  catch(e){if(unlockRef.current===controller)setAccessError(e.message);}
  finally{if(unlockRef.current===controller){unlockRef.current=null;setUnlocking(false);}}
 };
 const disconnect=e=>{e?.preventDefault();e?.stopPropagation();const current=session.current;session.current=null;current?.abort();accountSelection.current.clear();paper.disconnect();setActive(false);setStatus('Disconnected');};
 const connect=async e=>{
  e.preventDefault();if(session.current||(!demo&&!secure))return;
  if(method==='stored'&&(!accessKey.current||!connectionId))return;
  if(method==='manual'&&(!key.current?.value||!user.current?.value))return;
  const controller=new AbortController();session.current=controller;accountSelection.current.clear();paper.disconnect();setActive(true);setSnapshots({});setFocusedKey(null);setChartError('');setGeneration(v=>v+1);demoFeed.current=null;setManualDemo(false);actionTraceRef.current=createReplayActionTrace();setInitialLayout(null);setLayoutError('');
  const username=method==='manual'?user.current.value.trim():'',apiKey=method==='manual'?key.current.value.trim():'';
  if(key.current)key.current.value='';
  const getSession=method==='stored'?signal=>liveRequest('session',accessKey.current,{connectionId},signal):undefined;
  try{
   try{const saved=await loadLiveWorkspaceLayout(authFetch,demo?'demo':'provider',controller.signal);if(session.current!==controller)return;setInitialLayout(saved);}catch(e){if(session.current!==controller)return;setLayoutError(e.message||'Could not load Live layout.');}
   const callbacks={symbol,additionalSymbols,signal:controller.signal,onStatus:s=>{
    if(session.current!==controller)return;paper.onStatus(s);setStatus(s);
    if(s.startsWith('Disconnected')){controller.abort();session.current=null;accountSelection.current.clear();setActive(false);}
   },onData:d=>{if(session.current===controller)setSnapshots(old=>({...old,[d.symbol]:d}));},onTrade:(t,root)=>{if(session.current!==controller)return;if(demo)accountSelection.current.trade(t);if(root===symbol)paper.onTrade(t);},onIntegrityIssue:root=>{if(session.current===controller&&root===symbol)paper.onIntegrityIssue();}};
   // The demo branch never enters provider auth, REST or WebSocket code.
   if(demo){await accountSelection.current.attach(createDemoAccountReader(Date.now,symbols),'Demo (offline)');if(session.current!==controller)return;demoFeed.current=startDemoSession(callbacks);}
   else await startMarketSession({...callbacks,username,apiKey,getSession,live,onAccountReader:reader=>{
    if(session.current===controller)void accountSelection.current.attach(reader,method==='stored'?(connections?.find(c=>c.id===connectionId)?.label||'TopstepX'):'TopstepX (manual)');
   }});
  }catch(e){if(session.current===controller){controller.abort();session.current=null;accountSelection.current.clear();paper.disconnect();setActive(false);setStatus('Connection failed — '+(e.message||'Unknown error'));}}
 };
 // The catalogue is fixed for this connection generation; every chart shares
 // one market series by exact identity, even when several panes use it.
 const catalogueIdentity=JSON.stringify(symbols.map(root=>snapshots[root]?.contract??null));
 const markets=useMemo(()=>liveMarketCatalogue(symbols,snapshots),[catalogueIdentity]);
 const market=markets.find(m=>m.instrument===symbol)??null;
 const marketSeries=useMemo(()=>liveChartSeries(markets,snapshots,active),[markets,snapshots,active]);
 const providerProjection=useMemo(()=>projectLiveAccountOverlays({active,paperActive:!!paper.state,state:accountState,markets,demo}),[active,!!paper.state,accountState,markets,demo]);
 const focused=markets.find(m=>m.key===focusedKey)??market;
 const focusedData=focused?snapshots[focused.instrument]:null;
 const spec=liveMarketSpec(data?.contract),focusedSpec=liveMarketSpec(focusedData?.contract);
 const price=data?.quote?.price??data?.bars?.at(-1)?.close;
 const focusedPrice=focusedData?.quote?.price??focusedData?.bars?.at(-1)?.close;
 const contractSpec=spec;
 const paperHere=!!paper.state&&paper.state.contractId===data?.contract.id;
 const paperFocused=paperHere&&focused?.key===market?.key;
 const demoProviderMode=demo&&active&&!paper.state&&accountState.selected==='RR-DEMO-PRACTICE';
 const providerTicket=useDemoProviderTicket({enabled:demoProviderMode,state:accountState,focused,marketSeries,markets,selection:accountSelection.current,trace:demo?actionTraceRef.current:null,generation});
 const demoHistory=useMemo(()=>demoProviderMode&&accountState.snapshot?Object.fromEntries(markets.map(m=>[m.displaySymbol,{trades:(accountState.snapshot.trades??[]).filter(t=>t.marketKey===m.key),position:accountState.snapshot.positions.find(p=>p.contractId===m.key)??null}])):null,[demoProviderMode,accountState.snapshot,markets]);
 const demoPolicy=providerTicket.policy,policyReady=demoProviderMode&&accountState.stream==='connected'&&accountState.sync==='current',policyFlat=policyReady&&!!demoPolicy?.flat;
 const resetDemo=async()=>{const owner=session.current;if(!demoProviderMode||!owner)return;if(!await askConfirm({title:'Reset offline Demo account?',message:'Clear synthetic positions, orders, history and daily rule evidence; restore the 50,000 USD sample balance. No real account or saved strategy is affected.',danger:true,confirmLabel:'Reset Demo'}))return;if(session.current!==owner)return;const result=accountSelection.current.mutate('RR-DEMO-PRACTICE',null,{kind:'resetFlat'});if(result.error)setChartError(result.error);};
 const demoUnrealized=providerTicket.positions.every(p=>Number.isFinite(p.unrealizedPnl))?providerTicket.positions.reduce((sum,p)=>sum+p.unrealizedPnl,0):null;
 const debugReport=()=>({mode:'offline-demo',chart:actionTraceRef.current.report(),provider:accountSelection.current.report()});
 const ready=!!data&&!!market&&markets.length===symbols.length;
 const saveLayout=async()=>{
  if(layoutSaving.current)return;
  layoutSaving.current=true;setLayoutBusy(true);setLayoutError('');
  try{const layout=layoutCapture.current?.();if(!layout)throw Error('Chart layout is still loading.');const saved=await saveLiveWorkspaceLayout(authFetch,demo?'demo':'provider',layout);setInitialLayout(saved);}
  catch(e){setLayoutError(e.message||'Could not save Live layout.');}
  finally{layoutSaving.current=false;setLayoutBusy(false);}
 };
 const [copyStatus,setCopyStatus]=useState('');
 const copyFeedReport=async()=>{
  const lines=['RR Live feed report v5 (initial market)','Source: '+(data.source==='demo'?'synthetic demo':'ProjectX'),'Status: '+status,'Price quotes: '+data.quoteCount,'Market trades: '+data.tradeCount,'Trade batches: '+data.tradeBatches,'Quote batches: '+data.quoteBatches,'Sparse quotes: '+data.sparseQuotes,'Rejected trades: '+data.invalidTrades,'Rejected quotes: '+data.invalidQuotes,'Trades outside retained stream window: '+data.beforeCutoff,'Rejected trade reasons: '+JSON.stringify(data.invalidTradeReasons),'Rejected quote reasons: '+JSON.stringify(data.invalidQuoteReasons),'Bars: '+data.bars.length,'Last candle: '+new Date(data.bars.at(-1).time*1000).toISOString(),'Paper timing (receipt minus source, ms): '+JSON.stringify(paper.timingReport()),'Paper suspension: '+(paper.state?.pausedReason||'none')];
  try{await navigator.clipboard.writeText(lines.join('\n'));setCopyStatus('Copied');}catch{setCopyStatus('Could not copy report.');}
 };
 const money=value=>Number.isFinite(value)?(value<0?'-':'')+String.fromCharCode(36)+Math.abs(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
 const paperDemo=paper.state?.contractId.startsWith('RR-DEMO:');
 // Keep this component (and all feed/session hooks) mounted, but remove
 // the visual tree and its global chart shortcuts when another page is open.
 if(!visible)return null;
 return <div className={expandedWorkspace?'fixed inset-0 z-[9999] bg-bg-page text-text-primary flex flex-col overflow-y-auto p-2 gap-2':'space-y-2 min-w-0'}>
  {demo&&<div className="shrink-0 rounded-lg border border-border bg-bg-surface px-3 py-2 flex items-center justify-between gap-2 text-xs"><strong className="text-warning">DEMO · Synthetic market data</strong><span className="text-text-secondary">No Topstep connection or real orders.</span></div>}
  <section className="shrink-0 rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   {!active&&!demo&&!secure&&<p role="alert" className="text-sm text-text-secondary">Use HTTPS or the existing localhost SSH tunnel to connect. Credentials are disabled on insecure origins.</p>}
   {!active&&<div className="flex flex-wrap gap-2 items-center"><label className="text-xs text-text-secondary">Connection source<select className={field+' mt-1'} value={method} disabled={!!paper.state} onChange={e=>{lock();setSnapshots({});setFocusedKey(null);setAdditionalSymbols(e.target.value==='demo'?['MGC','ES']:[]);setStatus('Disconnected');setShowFeedDetails(false);setMethod(e.target.value);}}><option value="demo">Demo (offline)</option><option value="stored">Existing Topstep provider</option><option value="manual">Manual credentials</option></select></label>{connections&&method==='stored'&&<button type="button" className="px-3 py-2 rounded-lg border border-border text-sm self-end" onClick={lock}>Lock Live access</button>}</div>}
   {!active&&method==='stored'&&!connections&&<form onSubmit={e=>{e.preventDefault();unlock();}} className="flex flex-wrap items-end gap-2" autoComplete="off"><label className="text-xs text-text-secondary flex-1 min-w-[180px]">RR Live access key<input ref={accessInput} type="password" autoComplete="off" spellCheck={false} required disabled={!secure||unlocking} className={field+' mt-1'}/></label><button type="submit" disabled={!secure||unlocking} className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50">{unlocking?'Unlocking…':'Unlock'}</button><p className="w-full text-xs text-text-secondary">One-time server setup required. Run <code className="break-all">docker exec rrmetrics node server/scripts/live-access-key.cjs</code> in Unraid. Keep the generated key private. Your Topstep API key stays on the server.</p>{accessError&&<p role="alert" className="w-full text-sm text-negative">{accessError}</p>}</form>}
   <form onSubmit={connect} autoComplete="off" className={active?'hidden':'flex flex-wrap gap-2 items-end'}>
    {!active&&method==='stored'&&connections&&<label className="text-xs text-text-secondary flex-1 min-w-[150px]">Topstep provider<select className={field+' mt-1'} value={connectionId} onChange={e=>setConnectionId(e.target.value)}>{connections.length?connections.map(c=><option key={c.id} value={c.id}>{c.label}</option>):<option value="">No configured Topstep connection</option>}</select></label>}
    {!active&&method==='manual'&&<><label className="text-xs text-text-secondary flex-1 min-w-[130px]">Topstep username<input ref={user} required disabled={!secure} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field+' mt-1'}/></label>
    <label className="text-xs text-text-secondary flex-1 min-w-[130px]">API key<input ref={key} type="password" required disabled={!secure} autoComplete="off" spellCheck={false} className={field+' mt-1'}/></label></>}
    <label className="text-xs text-text-secondary">Initial market<select value={symbol} disabled={active||!!paper.state} onChange={e=>setSymbol(e.target.value)} className={field+' mt-1'}>{LIVE_SYMBOLS.map(s=><option key={s}>{s}</option>)}</select></label>
    <fieldset className="text-xs text-text-secondary" disabled={active||!!paper.state}><legend>Additional markets</legend><div className="flex flex-wrap gap-2 mt-1">{LIVE_SYMBOLS.filter(s=>s!==symbol).map(s=><label key={s} className="flex items-center gap-1"><input type="checkbox" checked={additionalSymbols.includes(s)} onChange={e=>setAdditionalSymbols(old=>e.target.checked?[...new Set([...old,s])]:old.filter(v=>v!==s))}/>{s}</label>)}</div></fieldset>
    {!demo&&<label className="text-xs text-text-secondary">Data entitlement<select value={live?'live':'sim'} disabled={active||!!paper.state} onChange={e=>setLive(e.target.value==='live')} className={field+' mt-1'}><option value="sim">Simulated</option><option value="live">Live</option></select></label>}
    {!active&&<button key="connect" type="submit" className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50" disabled={(!demo&&!secure)||(method==='stored'&&(!connections||!connectionId))}>{demo?'Open demo':'Connect'}</button>}
   </form>
   <div className="flex flex-wrap items-center justify-between gap-2">
    <div className="flex items-center flex-wrap gap-3"><strong className="text-sm text-text-primary">{demo?'Demo': 'TopstepX'}</strong><p role="status" className={'text-xs '+(status==='Connected'?'text-positive':'text-text-secondary')}>{status}</p><span className="text-xs text-text-secondary">{paper.state?(paperDemo?'DEMO PAPER':'PAPER TRADING'):'Chart only'}{ready?' · '+markets.length+' market'+(markets.length===1?'':'s'):''}</span></div>
    <div className="flex flex-wrap gap-2 items-center">
     {ready&&!paper.state&&!demoProviderMode&&!demo&&<button type="button" disabled={!active||status!=='Connected'||focused?.key!==market?.key} onClick={()=>paper.start(data.contract.id,contractSpec)} className="rounded-lg bg-accent text-accent-text px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Start temporary Paper ({symbol})</button>}
     {active&&<button key="disconnect" type="button" className="px-3 py-1.5 rounded-lg border border-border text-xs" onClick={disconnect}>Disconnect</button>}
     {ready&&<button type="button" disabled={layoutBusy} className="px-3 py-1.5 rounded-lg border border-border text-xs disabled:opacity-40" onClick={saveLayout}>{layoutBusy?'Saving layout…':'Save layout'}</button>}
     {ready&&<button type="button" onClick={()=>setExpandedWorkspace(v=>!v)} className="px-3 py-1.5 rounded-lg border border-border text-xs" aria-pressed={expandedWorkspace}>{expandedWorkspace?'Exit workspace view':'Workspace view'}</button>}
    </div>
   </div>
   {layoutError&&<p role="alert" className="text-xs text-negative">{layoutError}</p>}
   {ready&&initialLayout&&!compatibleLiveLayout(initialLayout,markets)&&<p className="text-xs text-warning">Saved layout contains markets not subscribed in this connection. The saved layout is retained until you explicitly save another.</p>}
   {!paper.state&&paper.error&&<p role="alert" className="text-xs text-negative">{paper.error}</p>}
  </section>
  {active&&accountState.group&&<LiveAccountOverview state={accountState} select={accountSelection.current.select} refresh={accountSelection.current.refresh} demo={demo} simulate={accountSelection.current.simulate} toggleStream={accountSelection.current.toggleStream} unrealized={demoProviderMode?demoUnrealized:null}/>}
  {demoProviderMode&&<details className="rounded-lg border border-border px-3 py-2 text-xs"><summary className="cursor-pointer text-text-secondary">Demo test controls</summary><div className="flex flex-wrap gap-2 items-center pt-2"><button type="button" className="rounded border border-border px-2 py-1" disabled={!policyReady} onClick={resetDemo}>Reset to empty account</button><button type="button" className="rounded border border-border px-2 py-1" aria-pressed={manualDemo} onClick={()=>{const value=!manualDemo;demoFeed.current?.setManual(value);setManualDemo(value);}}>{manualDemo?'Resume random prices':'Hold prices'}</button>{manualDemo&&focused&&<><span>{focused.label}</span>{[-20,-4,-1,1,4,20].map(ticks=><button type="button" key={ticks} className="rounded border border-border px-2 py-1" onClick={()=>demoFeed.current?.move(focused.instrument,ticks)}>{ticks>0?'+':''}{ticks} ticks</button>)}</>}</div><p className="text-text-secondary mt-1">Holding prices keeps synthetic transactions flowing; steps apply on the next transaction. No provider traffic.</p></details>}
  {active&&accountState.selected&&<div className="px-3 text-xs text-text-secondary">{paper.state?'Provider chart overlays hidden during temporary Paper simulation.':demoProviderMode?'Demo account execution · synthetic only.':'Account chart lines are read-only.'}{providerProjection.unplotted>0?' · '+providerProjection.unplotted+' position/order entries have no matching chart market or supported price line; see account details.':''}</div>}
  {paper.state&&<div className="shrink-0 rounded-lg border border-border bg-bg-surface px-3 py-2 space-y-2 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <div className="flex flex-wrap items-center gap-3">
      <strong className="text-text-primary">{paperDemo?'Demo paper account':'Temporary paper account'}</strong><span className="text-text-secondary">Session only · {symbol}</span>
      {[['Realized P/L',paper.realized],['Unrealized P/L',paper.state.position&&paper.available()?paper.unrealizedPnl:null]].map(([label,value])=><div key={label} className="whitespace-nowrap"><span className="text-text-secondary mr-1">{label}</span><strong className={value==null?'text-text-secondary':value<0?'text-negative':'text-positive'}>{money(value)}</strong></div>)}
      <div className="whitespace-nowrap"><span className="text-text-secondary mr-1">Trades</span><strong>{paper.stats.total}</strong></div>
     </div>
     <div className="flex items-center gap-3"><button type="button" className="underline" onClick={paper.exportSession}>Export</button><button type="button" className="underline" onClick={paper.reset}>End session</button></div>
    </div>
    {paper.state.pausedReason&&<div role="alert" className="text-warning">{paper.state.pausedReason} No fills inferred during the interruption. <button type="button" className="underline disabled:opacity-40" disabled={!paper.available()} onClick={paper.resume}>Resume simulation</button>{paper.error&&<span role="alert" className="ml-2 text-negative">{paper.error}</span>}</div>}
    {ready&&!paperHere&&<p role="alert" className="text-negative">Original contract is unavailable. Export or end this paper session; no fills will occur on the new contract.</p>}
   </div>}
  {ready&&<section data-replay-workspace className="rounded-xl border border-border bg-bg-surface flex flex-col min-w-0 overflow-hidden" style={expandedWorkspace?{minHeight:430,flex:'1 0 430px'}:{height:'max(460px, calc(100dvh - 230px))'}}>
   <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border">
    <div><div className="text-sm font-semibold text-text-primary">{focused.label}</div><div className="text-xs text-text-secondary">1m source · {focusedData.source==='demo'?'synthetic prices':'actual prices'} · {focusedData.bars.length} bars{active&&focusedData.status!=='Connected'?' · '+focusedData.status:''}</div></div>
    <div className="text-right"><div className="font-mono text-lg text-text-primary">{Number.isFinite(focusedPrice)?focusedPrice.toFixed(focusedSpec.decimals):'—'}</div><div className="text-xs text-text-secondary">{data.source==='demo'?'Synthetic last price':'Last market price'}</div></div>
   </div>
   <div className="flex flex-1 min-h-0 min-w-0 overflow-auto flex-col lg:flex-row">
    <div className="relative flex flex-1 min-h-[320px] min-w-0">
    <LiveChartSurface key={generation} generation={generation} layoutCache={layoutCache} layoutCapture={layoutCapture} initialLayout={initialLayout} contractId={data.contract.id} liveMode ticker={market.displaySymbol} executionMarket={market} markets={markets} marketSeries={marketSeries} providerOverlays={providerProjection.bySymbol} demoProviderMode={demoProviderMode} onMarketFocus={setFocusedKey} demoExecutionHistory={demoHistory} actionTrace={demo?actionTraceRef.current:null} fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={market.availableTimeframes} baseCandles={data.bars} replayTime={Math.floor(Date.now()/1000)} spec={paperHere?paper.state.spec:spec} currentPrice={paperHere?paper.currentPrice:price} onRestoreError={setChartError} paperMode={paperHere} position={paperHere?paper.state.position:null} pendingOrder={paperHere?paper.state.pendingOrder:null} closedTrades={paperHere?paper.state.trades:[]} chartMenuItems={demoProviderMode?providerTicket.chartMenuItems:paper.chartMenuItems} onOrderModify={demoProviderMode?providerTicket.modifyOrder:paper.modifyPendingOrder} onOrderCancel={demoProviderMode?providerTicket.cancelOrder:({orderId})=>paper.cancelPendingOrder(orderId)} onPositionModify={demoProviderMode?providerTicket.modifyPosition:({positionId,stopLoss,takeProfit})=>paper.applyPositionLevels(positionId,{stopPrice:stopLoss,targetPrice:takeProfit})} onPositionClose={demoProviderMode?providerTicket.closePosition:({positionId})=>paper.closeFromChart(positionId)}/>
    </div>
    {demoProviderMode&&focused&&<aside className="shrink-0 lg:w-[300px] overflow-y-auto p-2 border-l border-border"><div className="space-y-2"><TradingOrderPanel key={focused.key} {...providerTicket.ticket}/><OpenTradingPositions positions={providerTicket.positions} orders={providerTicket.orders} onClose={providerTicket.close} onCancel={providerTicket.cancel} liveMarks/>{demoPolicy&&<><ReplayRiskPanel liveMode profile={demoPolicy.profile} rows={demoPolicy.risk.rows} pendingSave={false} ready={policyReady} canAssign={policyFlat} onAssign={profile=>providerTicket.policyAction({kind:'assignRisk',profile})} onOverride={reason=>providerTicket.policyAction({kind:'overrideRisk',reason})} onPause={()=>{}}/>
 <ReplayStrategyPanel liveMode selection={demoPolicy.selection} unavailable={false} workingEntryCount={providerTicket.orders.filter(o=>o.marketKey===focused.key&&o.intent==='entry').length} position={providerTicket.ticket.position} managementObservations={demoPolicy.management} canObserve={policyReady&&!!providerTicket.ticket.position} canChange={policyFlat} canEdit={policyReady} armed={demoPolicy.armed} onArm={()=>providerTicket.safePolicyAction({kind:'arm'})} onSelect={(strategy,policy)=>providerTicket.policyAction({kind:'chooseStrategy',strategy,policy})} onAnswer={(id,answer)=>providerTicket.safePolicyAction({kind:'answer',id,answer})} onClear={()=>providerTicket.safePolicyAction({kind:'clearAnswers'})} onManagementAnswer={(id,answer)=>providerTicket.safePolicyAction({kind:'observe',contractId:focused.key,positionId:providerTicket.ticket.position?.id,id,answer})} onPause={()=>{}}/></>}<ReplayDiagnosticsButton getReport={debugReport}/></div></aside>}
    {paperHere&&<aside className="shrink-0 lg:w-[300px] overflow-y-auto p-2 border-l border-border">{paperFocused?<TradingOrderPanel {...paper.ticket}/>:<div className="rounded-lg border border-border p-3 text-xs text-text-secondary">Temporary Paper is bound to {symbol}. Select its chart to manage the simulated orders. Other markets are chart-only.</div>}<div className="mt-2 rounded-lg border border-border p-3 text-xs space-y-2"><h3 className="font-semibold text-sm">Paper session statistics</h3><div className="flex justify-between"><span>Completed trades</span><strong>{paper.stats.total}</strong></div><div className="flex justify-between"><span>Win rate</span><strong>{paper.stats.winRate.toFixed(1)}%</strong></div><div className="flex justify-between"><span>Realized P/L</span><strong>{paper.realized.toFixed(2)} USD</strong></div></div></aside>}
   </div>
   <div className="shrink-0 px-3 py-2 border-t border-border text-xs text-text-secondary flex flex-wrap gap-x-3 gap-y-1">
    <span>{data.source==='demo'?'Synthetic feed · not market data':'First streamed minute may be partial.'}</span>
    {(data.invalidTrades>0||data.invalidQuotes>0)&&<span className="text-warning">Rejected: {data.invalidTrades} trades, {data.invalidQuotes} quotes.</span>}
    {active&&markets.some(m=>snapshots[m.instrument]?.status!=='Connected')&&<span className="text-warning">Some market feeds may be stale.</span>}
    <button type="button" className="ml-auto underline" aria-expanded={showFeedDetails} onClick={()=>setShowFeedDetails(v=>!v)}>{showFeedDetails?'Hide feed details':'Feed details'}</button>
    {showFeedDetails&&<div className="w-full flex items-center flex-wrap gap-3">{markets.map(m=><span key={m.key}>{m.label}: {snapshots[m.instrument].quoteCount} quotes · {snapshots[m.instrument].tradeCount} trades · {snapshots[m.instrument].bars.length} bars</span>)}<span>Simulation excludes fees, queue and liquidity.</span><button type="button" className="underline" onClick={copyFeedReport}>Copy feed report</button>{copyStatus&&<span role="status">{copyStatus}</span>}</div>}
    {!active&&<span className="text-warning">Disconnected snapshot — not current.</span>}
    {chartError&&<span role="alert" className="text-negative">{chartError}</span>}
   </div>
  </section>}
  {demoProviderMode&&<details className="rounded-xl border border-border bg-bg-surface p-3"><summary className="cursor-pointer text-sm font-semibold">Trade history · {accountState.snapshot?.trades?.length??0} closed</summary><ReplayTradeHistory trades={accountState.snapshot?.trades??[]} session={{id:'offline-demo-provider'}} reviewEnabled={false} showMarket/></details>}
  {paper.state&&<section className="rounded-xl border border-border bg-bg-surface p-3"><h2 className="font-semibold text-sm mb-2">Paper trade history</h2><ReplayTradeHistory trades={paper.state.trades} session={{id:'temporary-paper'}} reviewEnabled={false}/></section>}
  {!ready&&<div className="rounded-xl border border-border bg-bg-surface p-8 text-center text-sm text-text-secondary">{active?'Preparing history and live stream…':demo?'Open demo to use the trading workspace without any provider connection.':'Connect to display the same TradeCanvas chart grid used in Virtual Trading.'}</div>}
 </div>;
}
module.exports=LiveChartWorkspace;
