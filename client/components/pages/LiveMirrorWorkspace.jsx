const React=require('react');
const {useState,useEffect,useRef,useMemo}=React;
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {mirrorView,mirrorMarketOptions,selectMirrorMarket,mirrorMarketRows}=require('../../utils/liveMirrorView');
const {emptyAdvisory,liveAdvisoryRisk}=require('../../utils/liveMirrorAdvisory');
const {INSTRUMENT_SPECS}=require('../../utils/backtestingReplay');
const {createRestChartSource}=require('../../utils/liveRestCharts');
const {createStreamingChartSource}=require('../../utils/liveStreamingCharts');
const {liveMarketSpec}=require('../../utils/liveMarketCatalogue');
const {isStreamingMode}=require('../../utils/liveProviderConnections');
const {regularSession}=require('../../utils/liveTradingCalendar');
const {projectLiveAccountOverlays}=require('../../utils/liveAccountOverlays');
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const {authFetch}=require('../../helper');
const {compatibleLiveLayout,loadLiveWorkspaceLayout,saveLiveWorkspaceLayout,createLiveLayoutSaver}=require('../../utils/liveWorkspaceLayout');
const {TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory}=require('../shared/TradingWorkspaceLayout');
const ReplayAccountPanel=require('../shared/ReplayAccountPanel');
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const ReplayRiskPanel=require('../shared/ReplayRiskPanel');
const ReplayStrategyPanel=require('../shared/ReplayStrategyPanel');
const ReplayStatisticsPanel=require('../shared/ReplayStatisticsPanel');
const ReplayTradeHistory=require('../shared/ReplayTradeHistory');
const {liveHistoryRows,friendlyContract}=require('../../utils/liveTradeHistory');
const format=(v,digits=8)=>Number.isFinite(v)?v.toLocaleString(undefined,{maximumFractionDigits:digits}):'—';
const money=(v,currency)=>Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency:'—';
const th='text-left text-text-secondary font-medium whitespace-nowrap py-2 pr-3';
const td='py-2 pr-3 whitespace-nowrap';
const noop=()=>{};
function LiveMirrorWorkspace({snapshot,selected,setSelected,group,refresh,busy,stale=false,advisories,onAdvisory,left,right,status,locked,notice,chartEnabled,connectionId,requestMarket,transport='rest',readMarketStream,onChartStatus,onStreamRevoked,accountGroups,selectedKey,flushLayoutRef}){
 const [historyLimit,setHistoryLimit]=useState(25),[marketByAccount,setMarketByAccount]=useState({});
 const [chartData,setChartData]=useState({markets:[],series:{}}),[chartStatus,setChartStatus]=useState('Charts disconnected'),[chartFocus,setChartFocus]=useState(null),[chartRevision,setChartRevision]=useState(0);
 const sourceRef=useRef(null),captureRef=useRef(null),saveRef=useRef(null),saverRef=useRef(null),mountedRef=useRef(true);
 if(!saverRef.current)saverRef.current=createLiveLayoutSaver(value=>saveLiveWorkspaceLayout(authFetch,'provider',value));
 const [layout,setLayout]=useState(undefined),[layoutSaving,setLayoutSaving]=useState(false),[layoutError,setLayoutError]=useState(''),[layoutLoaded,setLayoutLoaded]=useState(false),[gridReady,setGridReady]=useState(false);
 useEffect(()=>{
  setLayout(undefined);setLayoutLoaded(false);setGridReady(false);setLayoutError('');if(!chartEnabled)return;
  const controller=new AbortController();loadLiveWorkspaceLayout(authFetch,'provider',controller.signal).then(value=>{if(!controller.signal.aborted){saverRef.current.seed(value);setLayout(value);setLayoutLoaded(true);}}).catch(e=>{if(!controller.signal.aborted){setLayout(null);setLayoutError(e.message||'Could not load layout.');}});
  return()=>controller.abort();
 },[chartEnabled,connectionId,chartRevision]);
 useEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false;};},[]);
 const saveLayout=async(manual=false,replaceIncompatible=false)=>{
  if(saveRef.current){if(!manual)return;await saveRef.current;}
  if(!layoutLoaded||!gridReady||!captureRef.current)return;
  // Do not silently replace an older saved layout when its contracts are unavailable.
  if(!replaceIncompatible&&layout&&!compatibleLiveLayout(layout,chartData.markets))return;
  let value;try{value=captureRef.current();}catch(e){if(manual)setLayoutError(e.message||'Chart layout is not ready.');return;}
  if(!value)return;
  if(manual)setLayoutSaving(true);
  const task=saverRef.current.save(value).then(()=>{if(mountedRef.current)setLayoutError('');}).catch(e=>{if(mountedRef.current)setLayoutError(e.message||'Could not save layout.');});
  saveRef.current=task;
  try{await task;}finally{if(saveRef.current===task)saveRef.current=null;if(manual&&mountedRef.current)setLayoutSaving(false);}
 };
 useEffect(()=>{
  if(!layoutLoaded||!gridReady||!chartEnabled)return;
  const timer=setInterval(()=>void saveLayout(),4000);
  const onHide=()=>{if(document.visibilityState==='hidden')void saveLayout();};
  document.addEventListener('visibilitychange',onHide);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onHide);};
 },[layoutLoaded,gridReady,chartEnabled,layout,chartData.markets]);
 useEffect(()=>{
  if(!flushLayoutRef)return;
  const flush=()=>saveLayout(true);
  flushLayoutRef.current=flush;
  return()=>{if(flushLayoutRef.current===flush)flushLayoutRef.current=null;};
 });
 useEffect(()=>{
  setChartData({markets:[],series:{}});setChartFocus(null);
  if(!chartEnabled){setChartStatus('Charts disconnected');return;}
  const controller=new AbortController(),create=isStreamingMode(transport)?createStreamingChartSource:createRestChartSource,source=create({request:requestMarket,signal:controller.signal,onChange:setChartData,onStatus:setChartStatus,readEvents:readMarketStream,onRevoked:onStreamRevoked});
  sourceRef.current=source;void source.start();
  return()=>{controller.abort();source.stop();if(sourceRef.current===source)sourceRef.current=null;};
 },[chartEnabled,connectionId,requestMarket,chartRevision,transport,readMarketStream,onStreamRevoked]);
 useEffect(()=>{onChartStatus?.(chartStatus);},[chartStatus,onChartStatus]);
 const view=selected?mirrorView(snapshot,selected):{rows:[],positions:[],orders:[],trades:[],complete:false};
 const {rows}=view,account=rows[0]?.account,hasAccounts=!!account;
 const {trades,ungrouped,incomplete}=useMemo(()=>liveHistoryRows(rows[0]?.history,chartData.markets),[rows[0]?.history,chartData.markets]);
 const markets=mirrorMarketOptions(view);
 const primary=chartData.markets.find(m=>m.instrument==='MNQ'&&m.contract.activeContract)||chartData.markets.find(m=>m.contract.activeContract)||chartData.markets[0];
 const chartReady=chartEnabled&&layout!==undefined&&!!primary&&!!chartData.series[primary.displaySymbol];
 const activeMarket=chartData.markets.find(m=>m.key===chartFocus)??primary;
 const focused=chartReady&&activeMarket?{id:activeMarket.key,label:activeMarket.displaySymbol,root:activeMarket.instrument}:selectMirrorMarket(view,marketByAccount[selectedKey]);
 // Retain exact delivery focus even when the last working order disappears.
 useEffect(()=>{setHistoryLimit(25);},[selected]);
 useEffect(()=>{if(locked)setMarketByAccount({});},[locked]);
 useEffect(()=>{if(account&&focused&&marketByAccount[selectedKey]!==focused.id)setMarketByAccount(old=>({...old,[selectedKey]:focused.id}));},[selectedKey,account?.id,focused?.id,marketByAccount]);
 const {positions,orders}=mirrorMarketRows(view,focused?.id);
 const advisory=advisories?.[selected]??emptyAdvisory();
 const risk=liveAdvisoryRisk(advisory.profile,account,stale?null:rows[0]?.history,snapshot?.accountReceivedAt,Math.max(30000,(snapshot?.nextPollMs??10000)*(snapshot?.accounts?.length??1)*2+15000));
 const ready=!stale&&!!account&&!!rows[0]?.available;
 const spec=chartReady&&activeMarket?liveMarketSpec(activeMarket.contract):INSTRUMENT_SPECS[focused?.root]??INSTRUMENT_SPECS.MNQ;
 const currentSeries=activeMarket?chartData.series[activeMarket.displaySymbol]:null;
 const [sessionClock,setSessionClock]=useState(Date.now);
 useEffect(()=>{if(!chartEnabled)return;setSessionClock(Date.now());const timer=setInterval(()=>setSessionClock(Date.now()),1000);return()=>clearInterval(timer);},[chartEnabled]);
 const scheduled=chartEnabled&&activeMarket?regularSession(activeMarket.instrument,sessionClock):null;
 const overlays=useMemo(()=>projectLiveAccountOverlays({active:!!account&&!stale,state:{selected,accounts:snapshot?.accounts??[],snapshot:rows[0]?.available?rows[0].current:null,sync:'current',stream:'idle',accountFresh:!stale},markets:chartData.markets}),[account,stale,selected,snapshot,chartData.markets]);
 const position=positions.length===1?positions[0]:null;
 const accounts=(snapshot?.accounts??[]).filter(a=>a.monitored!==false);
 return <section data-live-workspace="true" className="flex flex-col overflow-hidden min-w-0 bg-bg-page text-text-primary" style={{height:'100dvh'}}>
  <TradingWorkspaceHeader left={left} account={<ReplayAccountPanel providerAccounts={accounts} providerGroup={group} providerGroups={accountGroups} selectedAccount={selectedKey??''} onSelectAccount={setSelected} disabled={locked||!accountGroups?.length} balance={account?.balance} currencyCode={account?.currencyCode??'USD'}/>} right={right}/>
  {notice}
  <TradingWorkspaceBody chart={<>
   {chartReady?<div className="relative flex flex-1 min-w-0 min-h-0" aria-busy={!gridReady}>
    <div inert={!gridReady} className={"relative flex flex-1 min-w-0 min-h-0"+(!gridReady?" opacity-0 pointer-events-none":"")}>
    <ChartGrid key={connectionId+':'+chartRevision} liveMode ticker={primary.displaySymbol} executionMarket={primary} markets={chartData.markets} marketSeries={chartData.series} providerOverlays={overlays.bySymbol}
     captureRef={captureRef} restoreLayout={compatibleLiveLayout(layout,chartData.markets)} loadLiveSeries={symbol=>sourceRef.current?.load(symbol)} onLiveSymbols={symbols=>sourceRef.current?.setVisible(symbols)} onMarketFocus={setChartFocus}
     fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={primary.availableTimeframes} baseCandles={chartData.series[primary.displaySymbol].candles} replayTime={Math.floor(Date.now()/1000)} spec={liveMarketSpec(primary.contract)} currentPrice={currentSeries?.price} onReady={setGridReady} onRestoreError={message=>{setGridReady(false);setLayoutError(message);}}/>
    </div>
    {!gridReady&&<div className="absolute inset-0 z-40 flex items-center justify-center bg-bg-page p-6 text-center"><div role="status" className="space-y-2 text-sm text-text-secondary">{layoutError?<><p>{layoutError}</p><button type="button" className="underline" onClick={()=>setChartRevision(n=>n+1)}>Retry chart layout</button></>:<><div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent"/><p>{layout?"Restoring chart layout…":"Loading charts…"}</p></>}</div></div>}
   </div>:<>
    {chartEnabled&&<div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
     <select aria-label="Selected market" disabled={locked||!account||!markets.length} value={focused?.id??''} onChange={e=>setMarketByAccount(old=>({...old,[selectedKey]:e.target.value}))} className="bg-bg-input border border-border rounded px-2 py-1 text-sm">{!markets.length&&<option value="">Select market</option>}{markets.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select>
     <span className="text-xs text-text-secondary">{focused?.placeholder?'Delivery not yet observed':focused?.id??'No observed contracts'}</span>
    </div>}
    <div className="relative flex flex-1 min-w-0 min-h-0 items-center justify-center p-6 text-center"><div className="space-y-2"><p className="text-sm font-semibold text-text-secondary">{locked?'Unlock Live':chartStatus}</p>{!locked&&chartEnabled&&<button type="button" className="text-xs underline" onClick={()=>setChartRevision(n=>n+1)}>Retry charts</button>}</div></div>
   </>}
   <div className="shrink-0 border-t border-border px-3 py-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary"><span role="status">{status}</span>{chartEnabled&&<span>{chartStatus}</span>}{scheduled?.label&&<span title="Regular Chicago schedule; holiday and contract-specific exceptions not yet included">{scheduled.label}</span>}{currentSeries&&<span>Bars received {formatDateTimeEST(currentSeries.receivedAt)}{currentSeries.candles.length?' · last bar '+formatDateTimeEST(currentSeries.candles.at(-1).time*1000):''}</span>}{chartReady&&isStreamingMode(transport)&&chartStatus.startsWith('WebSocket disconnected')&&<button type="button" className="underline" onClick={()=>sourceRef.current?.reconnect?.()}>Reconnect charts</button>}{chartReady&&<button type="button" className="underline disabled:opacity-40" disabled={layoutSaving||!layoutLoaded||!gridReady} onClick={()=>void saveLayout(true,true)}>{layoutSaving?'Saving…':'Save layout'}</button>}{layoutError&&<span role="alert" className="text-warning">{layoutError}{!layoutLoaded&&<button type="button" className="ml-2 underline" onClick={()=>setChartRevision(n=>n+1)}>Retry layout</button>}</span>}{chartReady&&layout&&!compatibleLiveLayout(layout,chartData.markets)&&<span className="text-warning">Saved layout contains unavailable contracts.</span>}{snapshot&&<span>{stale?'Last known':'Received'} {formatDateTimeEST(snapshot.accountReceivedAt)} · ~{Math.round(snapshot.nextPollMs/1000)} s + request time</span>}{!locked&&<button type="button" className="ml-auto underline disabled:opacity-40" disabled={busy} onClick={refresh}>Refresh</button>}</div>
  </>} sidebar={<>
   <TradingOrderPanel readOnly marketLabel={account?focused?.label:undefined} orderType="market" orderPrice="" spec={spec} quantity={1} quantityPresets={[1,2,3,5,10]} presetDraft={[]} editingPresets={false} currentPrice={currentSeries?.price??0} historicalLoading compactPositions position={position} blocked={()=>true} closeDisabled changeOrderType={noop} setOrderPrice={noop} setError={noop} resetOrderPrice={noop} adjustQuantity={noop} setQuantity={noop} setPresetDraft={noop} setEditingPresets={noop} savePresets={noop} openPosition={noop} closeFromChart={noop} moveToBreakeven={noop}/>
   <OpenTradingPositions positions={positions} orders={orders} readOnly available={!!account&&!!rows[0]?.available&&!!focused} staleSnapshot={stale} compactMarkDetails liveMarks/>
   <ReplayRiskPanel key={'risk:'+selectedKey} monitorOnly monitorReason={risk.reason} profile={advisory.profile} rows={risk.rows} ready={ready} canAssign={ready} onPause={noop} onAssign={profile=>onAdvisory(selected,{kind:'profile',profile})}/>
   <ReplayStrategyPanel key={'strategy:'+selectedKey} monitorOnly selection={advisory.selection} canChange={ready} canEdit={ready} onPause={noop} onSelect={strategy=>onAdvisory(selected,{kind:'strategy',strategy})} onAnswer={(id,answer)=>onAdvisory(selected,{kind:'answer',id,answer})} onClear={()=>onAdvisory(selected,{kind:'clear'})}/>
   <ReplayStatisticsPanel key={'stats:'+selectedKey} monitorOnly liveRealized={risk.net} replayTime={(snapshot?.accountReceivedAt??0)/1000}/>
  </>}/>
  <TradingWorkspaceHistory title={'Trade history · '+trades.length+' closed'+(ungrouped.length?' · '+ungrouped.length+' other executions':'')}><div className="p-3 space-y-2">
   <div className="flex flex-wrap gap-2 justify-between items-center"><span className="text-xs text-text-secondary">Rolling 24 hours · {rows[0]?.history?.error?'History unavailable':rows[0]?.history?.receivedAt?'Received '+formatDateTimeEST(rows[0].history.receivedAt):'Awaiting history'}</span></div>
   {incomplete&&<p role="status" className="text-xs text-warning">Some executions cannot be reconstructed safely in this history window.</p>}
   <ReplayTradeHistory key={selectedKey} trades={trades} session={{id:selectedKey}} showMarket reviewEnabled={false} providerMode currencyCode={account?.currencyCode??'USD'}/>
   {!!ungrouped.length&&<details className="border border-border rounded-md p-2"><summary className="cursor-pointer text-xs">Other executions · {ungrouped.length} (open, voided or unmatched)</summary>
    <div className="overflow-auto"><table className="w-full text-xs"><thead><tr>{['Time','Contract','Side','Qty','Price','Gross P/L','Fees','Commission','Order / trade ID','Status'].map(label=><th key={label} className={th}>{label}</th>)}</tr></thead><tbody>{ungrouped.slice(0,historyLimit).map(t=><tr key={t.id} className={'border-t border-border '+(t.voided?'opacity-60':'')}><td className={td}>{formatDateTimeEST(t.creationTimestamp)}</td><td className={td} title={t.contractId}>{friendlyContract(t.contractId,chartData.markets)}</td><td className={td}>{t.side===0?'Buy':'Sell'}</td><td className={td}>{t.size}</td><td className={td}>{format(t.price)}</td><td className={td}>{money(t.profitAndLoss,account?.currencyCode??'USD')}</td><td className={td}>{money(t.fees,account?.currencyCode??'USD')}</td><td className={td}>{money(t.commissions,account?.currencyCode??'USD')}</td><td className={td}>{t.orderId} / {t.id}</td><td className={td}>{t.voided?'Voided':'Ungrouped'}</td></tr>)}</tbody></table></div>
    {ungrouped.length>historyLimit&&<button type="button" className="text-xs underline" onClick={()=>setHistoryLimit(n=>n+25)}>Show more</button>}
   </details>}
  </div></TradingWorkspaceHistory>
 </section>;
}
module.exports=LiveMirrorWorkspace;
