const React=require('react');
const {useState,useRef,useEffect,useMemo}=React;
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const {secureOrigin}=require('../../utils/liveDiagnostics');
const {startMarketSession}=require('../../utils/liveMarketData');
const {startDemoSession}=require('../../utils/demoMarketData');
const {liveRequest}=require('../../utils/liveAccess');
const usePaperTrading=require('../../utils/usePaperTrading');
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const ReplayTradeHistory=require('../shared/ReplayTradeHistory');
const field='w-full min-w-0 px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm';
function LiveChartWorkspace({leaveGuard}){
 const paper=usePaperTrading(leaveGuard);
 const secure=secureOrigin(window.location,window.isSecureContext);
 const [symbol,setSymbol]=useState('MNQ'),[live,setLive]=useState(false),[status,setStatus]=useState('Disconnected'),[active,setActive]=useState(false),[data,setData]=useState(null),[chartError,setChartError]=useState('');
 const user=useRef(null),key=useRef(null),session=useRef(null),accessInput=useRef(null),accessKey=useRef(''),unlockRef=useRef(null);
 const [method,setMethod]=useState('demo'),[connections,setConnections]=useState(null),[connectionId,setConnectionId]=useState(''),[unlocking,setUnlocking]=useState(false),[accessError,setAccessError]=useState('');
 const [generation,setGeneration]=useState(0);
 const [showFeedDetails,setShowFeedDetails]=useState(false);
 const [expandedWorkspace,setExpandedWorkspace]=useState(false);
 const demo=method==='demo';
 useEffect(()=>()=>{session.current?.abort();session.current=null;unlockRef.current?.abort();unlockRef.current=null;accessKey.current='';},[]);
 const lock=()=>{unlockRef.current?.abort();unlockRef.current=null;accessKey.current='';setConnections(null);setConnectionId('');setUnlocking(false);setAccessError('');};
 const unlock=async()=>{
  if(method!=='stored'||!secure||unlockRef.current||session.current)return;
  const value=accessInput.current?.value.trim()||'';if(accessInput.current)accessInput.current.value='';
  const controller=new AbortController();unlockRef.current=controller;setUnlocking(true);setAccessError('');
  try{const result=await liveRequest('connections',value,{},controller.signal);if(unlockRef.current!==controller)return;accessKey.current=value;setConnections(result.connections);setConnectionId(result.connections[0]?.id||'');}
  catch(e){if(unlockRef.current===controller)setAccessError(e.message);}
  finally{if(unlockRef.current===controller){unlockRef.current=null;setUnlocking(false);}}
 };
 const disconnect=e=>{e?.preventDefault();e?.stopPropagation();const current=session.current;session.current=null;current?.abort();paper.disconnect();setActive(false);setStatus('Disconnected');};
 const connect=async e=>{
  e.preventDefault();if(session.current||(!demo&&!secure))return;
  if(method==='stored'&&(!accessKey.current||!connectionId))return;
  if(method==='manual'&&(!key.current?.value||!user.current?.value))return;
  const controller=new AbortController();session.current=controller;paper.disconnect();setActive(true);setData(null);setChartError('');setGeneration(v=>v+1);
  const username=method==='manual'?user.current.value.trim():'',apiKey=method==='manual'?key.current.value.trim():'';
  if(key.current)key.current.value='';
  const getSession=method==='stored'?signal=>liveRequest('session',accessKey.current,{connectionId},signal):undefined;
  try{
   const callbacks={symbol,signal:controller.signal,onStatus:s=>{
    if(session.current!==controller)return;paper.onStatus(s);setStatus(s);
    if(s.startsWith('Disconnected')){controller.abort();session.current=null;setActive(false);}
   },onData:d=>{if(session.current===controller)setData(d);},onTrade:t=>{if(session.current===controller)paper.onTrade(t);},onIntegrityIssue:()=>{if(session.current===controller)paper.onIntegrityIssue();}};
   // The demo branch never enters provider auth, REST or WebSocket code.
   if(demo)startDemoSession(callbacks);
   else await startMarketSession({...callbacks,username,apiKey,getSession,live});
  }catch(e){if(session.current===controller){controller.abort();session.current=null;paper.disconnect();setActive(false);setStatus('Connection failed — '+(e.message||'Unknown error'));}}
 };
 const market=useMemo(()=>data?{key:data.contract.id,instrument:data.contract.name,sourceSymbol:data.contract.name,displaySymbol:data.contract.name,label:data.contract.name,baseTimeframe:'1m',availableTimeframes:['1m','2m','3m','5m','10m','15m','30m','1h','2h','4h','1d']}:null,[data?.contract.id]);
 const markets=useMemo(()=>market?[market]:[],[market]);
 const spec=useMemo(()=>({decimals:Math.max(0,String(data?.contract.tickSize||0.25).split('.')[1]?.length||0),tickSize:data?.contract.tickSize||0.25,tickValue:data?.contract.tickValue||0}),[data?.contract.id]);
 const price=data?.quote?.price??data?.bars?.at(-1)?.close;
 const contractSpec=useMemo(()=>({decimals:Math.max(0,String(data?.contract.tickSize).split('.')[1]?.length||0),tickSize:data?.contract.tickSize,pointValue:data?.contract.tickValue/data?.contract.tickSize}),[data?.contract.id]);
 const paperHere=!!paper.state&&paper.state.contractId===data?.contract.id;
 const ready=!!data&&!!market;
 const [copyStatus,setCopyStatus]=useState('');
 const copyFeedReport=async()=>{
  const lines=['RR Live feed report v4','Source: '+(data.source==='demo'?'synthetic demo':'ProjectX'),'Status: '+status,'Price quotes: '+data.quoteCount,'Market trades: '+data.tradeCount,'Trade batches: '+data.tradeBatches,'Quote batches: '+data.quoteBatches,'Sparse quotes: '+data.sparseQuotes,'Rejected trades: '+data.invalidTrades,'Rejected quotes: '+data.invalidQuotes,'Trades outside retained stream window: '+data.beforeCutoff,'Rejected trade reasons: '+JSON.stringify(data.invalidTradeReasons),'Rejected quote reasons: '+JSON.stringify(data.invalidQuoteReasons),'Bars: '+data.bars.length,'Last candle: '+new Date(data.bars.at(-1).time*1000).toISOString(),'Paper timing (receipt minus source, ms): '+JSON.stringify(paper.timingReport()),'Paper suspension: '+(paper.state?.pausedReason||'none')];
  try{await navigator.clipboard.writeText(lines.join('\n'));setCopyStatus('Copied');}catch{setCopyStatus('Could not copy report.');}
 };
 const money=value=>Number.isFinite(value)?(value<0?'-<p role="alert" className="text-sm text-text-secondary">Use HTTPS or the existing localhost SSH tunnel to connect. Credentials are disabled on insecure origins.</p>}
   {!active&&<div className="flex flex-wrap gap-2 items-center"><label className="text-xs text-text-secondary">Connection source<select className={field+' mt-1'} value={method} disabled={!!paper.state} onChange={e=>{lock();setData(null);setStatus('Disconnected');setShowFeedDetails(false);setMethod(e.target.value);}}><option value="demo">Demo (offline)</option><option value="stored">Existing Topstep provider</option><option value="manual">Manual credentials</option></select></label>{connections&&method==='stored'&&<button type="button" className="px-3 py-2 rounded-lg border border-border text-sm self-end" onClick={lock}>Lock Live access</button>}</div>}
   {!active&&method==='stored'&&!connections&&<form onSubmit={e=>{e.preventDefault();unlock();}} className="flex flex-wrap items-end gap-2" autoComplete="off"><label className="text-xs text-text-secondary flex-1 min-w-[180px]">RR Live access key<input ref={accessInput} type="password" autoComplete="off" spellCheck={false} required disabled={!secure||unlocking} className={field+' mt-1'}/></label><button type="submit" disabled={!secure||unlocking} className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50">{unlocking?'Unlocking…':'Unlock'}</button><p className="w-full text-xs text-text-secondary">One-time server setup required. Run <code className="break-all">docker exec rrmetrics node server/scripts/live-access-key.cjs</code> in Unraid. Keep the generated key private. Your Topstep API key stays on Babylon.</p>{accessError&&<p role="alert" className="w-full text-sm text-negative">{accessError}</p>}</form>}
   <form onSubmit={connect} autoComplete="off" className={active?'hidden':'flex flex-wrap gap-2 items-end'}>
    {!active&&method==='stored'&&connections&&<label className="text-xs text-text-secondary flex-1 min-w-[150px]">Topstep provider<select className={field+' mt-1'} value={connectionId} onChange={e=>setConnectionId(e.target.value)}>{connections.length?connections.map(c=><option key={c.id} value={c.id}>{c.label}</option>):<option value="">No configured Topstep connection</option>}</select></label>}
    {!active&&method==='manual'&&<><label className="text-xs text-text-secondary flex-1 min-w-[130px]">Topstep username<input ref={user} required disabled={!secure} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field+' mt-1'}/></label>
    <label className="text-xs text-text-secondary flex-1 min-w-[130px]">API key<input ref={key} type="password" required disabled={!secure} autoComplete="off" spellCheck={false} className={field+' mt-1'}/></label></>}
    <label className="text-xs text-text-secondary">Instrument<select value={symbol} disabled={active||!!paper.state} onChange={e=>setSymbol(e.target.value)} className={field+' mt-1'}>{['MNQ','MGC','ES','NQ','GC','MES'].map(s=><option key={s}>{s}</option>)}</select></label>
    {!demo&&<label className="text-xs text-text-secondary">Data entitlement<select value={live?'live':'sim'} disabled={active||!!paper.state} onChange={e=>setLive(e.target.value==='live')} className={field+' mt-1'}><option value="sim">Simulated</option><option value="live">Live</option></select></label>}
    {!active&&<button key="connect" type="submit" className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50" disabled={(!demo&&!secure)||(method==='stored'&&(!connections||!connectionId))}>{demo?'Open demo':'Connect'}</button>}
   </form>
   <div className="flex flex-wrap items-center justify-between gap-2">
    <div className="flex items-center flex-wrap gap-3"><strong className="text-sm text-text-primary">{demo?'Demo': 'TopstepX'}</strong><p role="status" className={'text-xs '+(status==='Connected'?'text-positive':'text-text-secondary')}>{status}</p><span className="text-xs text-text-secondary">{paper.state?(paperDemo?'DEMO PAPER':'PAPER TRADING'):'Chart only'}</span></div>
    <div className="flex flex-wrap gap-2 items-center">
     {ready&&!paper.state&&<button type="button" disabled={!active||status!=='Connected'} onClick={()=>paper.start(data.contract.id,contractSpec)} className="rounded-lg bg-accent text-accent-text px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Start Paper Trading</button>}
     {active&&<button key="disconnect" type="button" className="px-3 py-1.5 rounded-lg border border-border text-xs" onClick={disconnect}>Disconnect</button>}
     {ready&&<button type="button" onClick={()=>setExpandedWorkspace(v=>!v)} className="px-3 py-1.5 rounded-lg border border-border text-xs" aria-pressed={expandedWorkspace}>{expandedWorkspace?'Exit workspace view':'Workspace view'}</button>}
    </div>
   </div>
   {!paper.state&&paper.error&&<p role="alert" className="text-xs text-negative">{paper.error}</p>}
  </section>
  {paper.state&&<div className="shrink-0 rounded-lg border border-border bg-bg-surface px-3 py-2 space-y-2 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <div className="flex flex-wrap items-center gap-3">
      <strong className="text-text-primary">{paperDemo?'Demo paper account':'Temporary paper account'}</strong><span className="text-text-secondary">Session only</span>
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
    <div><div className="text-sm font-semibold text-text-primary">{market.label}</div><div className="text-xs text-text-secondary">1m source · {data.source==='demo'?'synthetic prices':'actual prices'} · {data.bars.length} bars</div></div>
    <div className="text-right"><div className="font-mono text-lg text-text-primary">{Number.isFinite(price)?price.toFixed(spec.decimals):'—'}</div><div className="text-xs text-text-secondary">{data.source==='demo'?'Synthetic last price':'Last market price'}</div></div>
   </div>
   <div className="flex flex-1 min-h-0 min-w-0 overflow-auto flex-col lg:flex-row">
    <div className="relative flex flex-1 min-h-[320px] min-w-0">
    <ChartGrid key={generation} liveMode ticker={market.displaySymbol} executionMarket={market} markets={markets} fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={market.availableTimeframes} baseCandles={data.bars} replayTime={Math.floor(Date.now()/1000)} spec={paperHere?paper.state.spec:spec} currentPrice={paperHere?paper.currentPrice:price} onRestoreError={setChartError} paperMode={paperHere} position={paperHere?paper.state.position:null} pendingOrder={paperHere?paper.state.pendingOrder:null} closedTrades={paperHere?paper.state.trades:[]} chartMenuItems={paper.chartMenuItems} onOrderModify={paper.modifyPendingOrder} onOrderCancel={({orderId})=>paper.cancelPendingOrder(orderId)} onPositionModify={({positionId,stopLoss,takeProfit})=>paper.applyPositionLevels(positionId,{stopPrice:stopLoss,targetPrice:takeProfit})} onPositionClose={({positionId})=>paper.closeFromChart(positionId)}/>
    </div>
    {paperHere&&<aside className="shrink-0 lg:w-[300px] overflow-y-auto p-2 border-l border-border"><TradingOrderPanel {...paper.ticket}/><div className="mt-2 rounded-lg border border-border p-3 text-xs space-y-2"><h3 className="font-semibold text-sm">Paper session statistics</h3><div className="flex justify-between"><span>Completed trades</span><strong>{paper.stats.total}</strong></div><div className="flex justify-between"><span>Win rate</span><strong>{paper.stats.winRate.toFixed(1)}%</strong></div><div className="flex justify-between"><span>Realized P/L</span><strong>{paper.realized.toFixed(2)} USD</strong></div></div></aside>}
   </div>
   <div className="shrink-0 px-3 py-2 border-t border-border text-xs text-text-secondary flex flex-wrap gap-x-3 gap-y-1">
    <span>{data.source==='demo'?'Synthetic feed · not market data':'First streamed minute may be partial.'}</span>
    {(data.invalidTrades>0||data.invalidQuotes>0)&&<span className="text-warning">Rejected: {data.invalidTrades} trades, {data.invalidQuotes} quotes.</span>}
    {active&&status!=='Connected'&&<span className="text-warning">Chart may be stale — {status}.</span>}
    <button type="button" className="ml-auto underline" aria-expanded={showFeedDetails} onClick={()=>setShowFeedDetails(v=>!v)}>{showFeedDetails?'Hide feed details':'Feed details'}</button>
    {showFeedDetails&&<div className="w-full flex items-center flex-wrap gap-3"><span>{data.quoteCount} quotes · {data.tradeCount} trades · {data.bars.length} bars</span><span>Simulation excludes fees, queue and liquidity.</span><button type="button" className="underline" onClick={copyFeedReport}>Copy feed report</button>{copyStatus&&<span role="status">{copyStatus}</span>}</div>}
    {!active&&<span className="text-warning">Disconnected snapshot — not current.</span>}
    {chartError&&<span role="alert" className="text-negative">{chartError}</span>}
   </div>
  </section>}
  {paper.state&&<section className="rounded-xl border border-border bg-bg-surface p-3"><h2 className="font-semibold text-sm mb-2">Paper trade history</h2><ReplayTradeHistory trades={paper.state.trades} session={{id:'temporary-paper'}} reviewEnabled={false}/></section>}
  {!ready&&<div className="rounded-xl border border-border bg-bg-surface p-8 text-center text-sm text-text-secondary">{active?'Preparing history and live stream…':demo?'Open demo to use the trading workspace without any provider connection.':'Connect to display the same TradeCanvas chart grid used in Virtual Trading.'}</div>}
 </div>;
}
module.exports=LiveChartWorkspace;
:'<p role="alert" className="text-sm text-text-secondary">Use HTTPS or the existing localhost SSH tunnel to connect. Credentials are disabled on insecure origins.</p>}
   {!active&&<div className="flex flex-wrap gap-2 items-center"><label className="text-xs text-text-secondary">Connection source<select className={field+' mt-1'} value={method} onChange={e=>{lock();setMethod(e.target.value);}}><option value="stored">Existing Topstep provider</option><option value="manual">Manual credentials</option></select></label>{connections&&method==='stored'&&<button type="button" className="px-3 py-2 rounded-lg border border-border text-sm self-end" onClick={lock}>Lock Live access</button>}</div>}
   {!active&&method==='stored'&&!connections&&<form onSubmit={e=>{e.preventDefault();unlock();}} className="flex flex-wrap items-end gap-2" autoComplete="off"><label className="text-xs text-text-secondary flex-1 min-w-[180px]">RR Live access key<input ref={accessInput} type="password" autoComplete="off" spellCheck={false} required disabled={!secure||unlocking} className={field+' mt-1'}/></label><button type="submit" disabled={!secure||unlocking} className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50">{unlocking?'Unlocking…':'Unlock'}</button><p className="w-full text-xs text-text-secondary">One-time server setup required. Run <code className="break-all">docker exec rrmetrics node server/scripts/live-access-key.cjs</code> in Unraid. Keep the generated key private. Your Topstep API key stays on Babylon.</p>{accessError&&<p role="alert" className="w-full text-sm text-negative">{accessError}</p>}</form>}
   <form onSubmit={connect} autoComplete="off" className="flex flex-wrap gap-2 items-end">
    {!active&&method==='stored'&&connections&&<label className="text-xs text-text-secondary flex-1 min-w-[150px]">Topstep provider<select className={field+' mt-1'} value={connectionId} onChange={e=>setConnectionId(e.target.value)}>{connections.length?connections.map(c=><option key={c.id} value={c.id}>{c.label}</option>):<option value="">No configured Topstep connection</option>}</select></label>}
    {!active&&method==='manual'&&<><label className="text-xs text-text-secondary flex-1 min-w-[130px]">Topstep username<input ref={user} required disabled={!secure} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field+' mt-1'}/></label>
    <label className="text-xs text-text-secondary flex-1 min-w-[130px]">API key<input ref={key} type="password" required disabled={!secure} autoComplete="off" spellCheck={false} className={field+' mt-1'}/></label></>}
    <label className="text-xs text-text-secondary">Instrument<select value={symbol} disabled={active||!!paper.state} onChange={e=>setSymbol(e.target.value)} className={field+' mt-1'}>{['MNQ','MGC','ES','NQ','GC','MES'].map(s=><option key={s}>{s}</option>)}</select></label>
    <label className="text-xs text-text-secondary">Data entitlement<select value={live?'live':'sim'} disabled={active||!!paper.state} onChange={e=>setLive(e.target.value==='live')} className={field+' mt-1'}><option value="sim">Simulated</option><option value="live">Live</option></select></label>
    {!active&&<button key="connect" type="submit" className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50" disabled={!secure||(method==='stored'&&(!connections||!connectionId))}>Connect</button>}
   </form>
   {active&&<button key="disconnect" type="button" className="px-3 py-2 rounded-lg border border-border text-sm" onClick={disconnect}>Disconnect</button>}
   <div className="flex flex-wrap items-center justify-between gap-2"><p role="status" className={'text-sm '+(status==='Connected'?'text-positive':'text-text-secondary')}>{status}</p><p className="text-xs text-text-secondary">{paper.state?'PAPER TRADING · RR simulation only':'Read-only market data · No broker orders'}</p></div>
  </section>
  {ready&&!paper.state&&<div className="flex flex-wrap items-center gap-2"><button type="button" disabled={!active||status!=='Connected'} onClick={()=>paper.start(data.contract.id,contractSpec)} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40">Start temporary Paper Trading</button><span className="text-xs text-text-secondary">Local simulated fills; nothing sent to Topstep.</span>{paper.error&&<span role="alert" className="text-xs text-negative">{paper.error}</span>}</div>}
  {paper.state&&<div className="rounded-lg border border-border p-3 flex flex-wrap items-center gap-3 text-xs"><strong className="text-text-primary">Temporary paper session</strong><span>Not saved to journal. No fees, liquidity or queue model.</span><span className="ml-auto">Realized P/L <strong className={paper.realized>=0?'text-positive':'text-negative'}>{paper.realized.toFixed(2)} USD</strong></span><button type="button" className="underline" onClick={paper.exportSession}>Export session</button><button type="button" className="underline" onClick={paper.reset}>End session</button>{paper.state.pausedReason&&<div role="alert" className="w-full text-warning">{paper.state.pausedReason} No fills inferred during the interruption. <button type="button" className="underline disabled:opacity-40" disabled={!paper.available()} onClick={paper.resume}>Resume simulation</button>{paper.error&&<span role="alert" className="ml-2 text-negative">{paper.error}</span>}</div>}{ready&&!paperHere&&<p role="alert" className="w-full text-negative">Original contract is unavailable. Export or end this paper session; no fills will occur on the new contract.</p>}</div>}
  {ready&&<section data-replay-workspace className="rounded-xl border border-border bg-bg-surface flex flex-col min-w-0 overflow-hidden" style={{height:'max(430px, calc(100dvh - 245px))'}}>
   <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border">
    <div><div className="text-sm font-semibold text-text-primary">{market.label}</div><div className="text-xs text-text-secondary">1m source · actual dates and prices · {data.bars.length} bars</div></div>
    <div className="text-right"><div className="font-mono text-lg text-text-primary">{Number.isFinite(price)?price.toFixed(spec.decimals):'—'}</div><div className="text-xs text-text-secondary">{data.quoteCount} quotes · {data.tradeCount} trades</div></div>
   </div>
   <div className="flex flex-1 min-h-0 min-w-0 overflow-auto flex-col lg:flex-row">
    <div className="relative flex flex-1 min-h-[320px] min-w-0">
    <ChartGrid key={generation} liveMode ticker={market.displaySymbol} executionMarket={market} markets={markets} fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={market.availableTimeframes} baseCandles={data.bars} replayTime={Math.floor(Date.now()/1000)} spec={paperHere?paper.state.spec:spec} currentPrice={paperHere?paper.currentPrice:price} onRestoreError={setChartError} paperMode={paperHere} position={paperHere?paper.state.position:null} pendingOrder={paperHere?paper.state.pendingOrder:null} closedTrades={paperHere?paper.state.trades:[]} chartMenuItems={paper.chartMenuItems} onOrderModify={paper.modifyPendingOrder} onOrderCancel={({orderId})=>paper.cancelPendingOrder(orderId)} onPositionModify={({positionId,stopLoss,takeProfit})=>paper.applyPositionLevels(positionId,{stopPrice:stopLoss,targetPrice:takeProfit})} onPositionClose={({positionId})=>paper.closeFromChart(positionId)}/>
    </div>
    {paperHere&&<aside className="shrink-0 lg:w-[300px] overflow-y-auto p-2 border-l border-border"><TradingOrderPanel {...paper.ticket}/><div className="mt-2 rounded-lg border border-border p-3 text-xs space-y-2"><h3 className="font-semibold text-sm">Paper session statistics</h3><div className="flex justify-between"><span>Completed trades</span><strong>{paper.stats.total}</strong></div><div className="flex justify-between"><span>Win rate</span><strong>{paper.stats.winRate.toFixed(1)}%</strong></div><div className="flex justify-between"><span>Realized P/L</span><strong>{paper.realized.toFixed(2)} USD</strong></div></div></aside>}
   </div>
   <div className="shrink-0 px-3 py-2 border-t border-border text-xs text-text-secondary flex flex-wrap gap-x-3 gap-y-1">
    <span>First streamed minute may be partial; history is completed bars only.</span>
    {(data.invalidTrades>0||data.invalidQuotes>0)&&<span className="text-warning">Rejected: {data.invalidTrades} trades, {data.invalidQuotes} quotes.</span>}
    {active&&status!=='Connected'&&<span className="text-warning">Chart may be stale — {status}.</span>}
    <button type="button" className="ml-auto underline" onClick={copyFeedReport}>Copy feed report</button>{copyStatus&&<span role="status">{copyStatus}</span>}
    {!active&&<span className="text-warning">Disconnected snapshot — not current.</span>}
    {chartError&&<span role="alert" className="text-negative">{chartError}</span>}
   </div>
  </section>}
  {paper.state&&<section className="rounded-xl border border-border bg-bg-surface p-3"><h2 className="font-semibold text-sm mb-2">Paper trade history</h2><ReplayTradeHistory trades={paper.state.trades} session={{id:'temporary-paper'}} reviewEnabled={false}/></section>}
  {!ready&&<div className="rounded-xl border border-border bg-bg-surface p-8 text-center text-sm text-text-secondary">{active?'Preparing history and live stream…':'Connect to display the same TradeCanvas chart grid used in Virtual Trading.'}</div>}
 </div>;
}
module.exports=LiveChartWorkspace;
)+Math.abs(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
 const paperDemo=paper.state?.contractId.startsWith('RR-DEMO:');
 return <div className={expandedWorkspace?'fixed inset-0 z-[9999] bg-bg-page text-text-primary flex flex-col overflow-y-auto p-2 gap-2':'space-y-2 min-w-0'}>
  {demo&&<div className="shrink-0 rounded-lg border border-border bg-bg-surface px-3 py-2 flex items-center justify-between gap-2 text-xs"><strong className="text-warning">DEMO · Synthetic market data</strong><span className="text-text-secondary">No Topstep connection or real orders.</span></div>}
  <section className="shrink-0 rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   {!active&&!demo&&!secure&&<p role="alert" className="text-sm text-text-secondary">Use HTTPS or the existing localhost SSH tunnel to connect. Credentials are disabled on insecure origins.</p>}
   {!active&&<div className="flex flex-wrap gap-2 items-center"><label className="text-xs text-text-secondary">Connection source<select className={field+' mt-1'} value={method} onChange={e=>{lock();setMethod(e.target.value);}}><option value="stored">Existing Topstep provider</option><option value="manual">Manual credentials</option></select></label>{connections&&method==='stored'&&<button type="button" className="px-3 py-2 rounded-lg border border-border text-sm self-end" onClick={lock}>Lock Live access</button>}</div>}
   {!active&&method==='stored'&&!connections&&<form onSubmit={e=>{e.preventDefault();unlock();}} className="flex flex-wrap items-end gap-2" autoComplete="off"><label className="text-xs text-text-secondary flex-1 min-w-[180px]">RR Live access key<input ref={accessInput} type="password" autoComplete="off" spellCheck={false} required disabled={!secure||unlocking} className={field+' mt-1'}/></label><button type="submit" disabled={!secure||unlocking} className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50">{unlocking?'Unlocking…':'Unlock'}</button><p className="w-full text-xs text-text-secondary">One-time server setup required. Run <code className="break-all">docker exec rrmetrics node server/scripts/live-access-key.cjs</code> in Unraid. Keep the generated key private. Your Topstep API key stays on Babylon.</p>{accessError&&<p role="alert" className="w-full text-sm text-negative">{accessError}</p>}</form>}
   <form onSubmit={connect} autoComplete="off" className="flex flex-wrap gap-2 items-end">
    {!active&&method==='stored'&&connections&&<label className="text-xs text-text-secondary flex-1 min-w-[150px]">Topstep provider<select className={field+' mt-1'} value={connectionId} onChange={e=>setConnectionId(e.target.value)}>{connections.length?connections.map(c=><option key={c.id} value={c.id}>{c.label}</option>):<option value="">No configured Topstep connection</option>}</select></label>}
    {!active&&method==='manual'&&<><label className="text-xs text-text-secondary flex-1 min-w-[130px]">Topstep username<input ref={user} required disabled={!secure} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field+' mt-1'}/></label>
    <label className="text-xs text-text-secondary flex-1 min-w-[130px]">API key<input ref={key} type="password" required disabled={!secure} autoComplete="off" spellCheck={false} className={field+' mt-1'}/></label></>}
    <label className="text-xs text-text-secondary">Instrument<select value={symbol} disabled={active||!!paper.state} onChange={e=>setSymbol(e.target.value)} className={field+' mt-1'}>{['MNQ','MGC','ES','NQ','GC','MES'].map(s=><option key={s}>{s}</option>)}</select></label>
    <label className="text-xs text-text-secondary">Data entitlement<select value={live?'live':'sim'} disabled={active||!!paper.state} onChange={e=>setLive(e.target.value==='live')} className={field+' mt-1'}><option value="sim">Simulated</option><option value="live">Live</option></select></label>
    {!active&&<button key="connect" type="submit" className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50" disabled={!secure||(method==='stored'&&(!connections||!connectionId))}>Connect</button>}
   </form>
   {active&&<button key="disconnect" type="button" className="px-3 py-2 rounded-lg border border-border text-sm" onClick={disconnect}>Disconnect</button>}
   <div className="flex flex-wrap items-center justify-between gap-2"><p role="status" className={'text-sm '+(status==='Connected'?'text-positive':'text-text-secondary')}>{status}</p><p className="text-xs text-text-secondary">{paper.state?'PAPER TRADING · RR simulation only':'Read-only market data · No broker orders'}</p></div>
  </section>
  {ready&&!paper.state&&<div className="flex flex-wrap items-center gap-2"><button type="button" disabled={!active||status!=='Connected'} onClick={()=>paper.start(data.contract.id,contractSpec)} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40">Start temporary Paper Trading</button><span className="text-xs text-text-secondary">Local simulated fills; nothing sent to Topstep.</span>{paper.error&&<span role="alert" className="text-xs text-negative">{paper.error}</span>}</div>}
  {paper.state&&<div className="rounded-lg border border-border p-3 flex flex-wrap items-center gap-3 text-xs"><strong className="text-text-primary">Temporary paper session</strong><span>Not saved to journal. No fees, liquidity or queue model.</span><span className="ml-auto">Realized P/L <strong className={paper.realized>=0?'text-positive':'text-negative'}>{paper.realized.toFixed(2)} USD</strong></span><button type="button" className="underline" onClick={paper.exportSession}>Export session</button><button type="button" className="underline" onClick={paper.reset}>End session</button>{paper.state.pausedReason&&<div role="alert" className="w-full text-warning">{paper.state.pausedReason} No fills inferred during the interruption. <button type="button" className="underline disabled:opacity-40" disabled={!paper.available()} onClick={paper.resume}>Resume simulation</button>{paper.error&&<span role="alert" className="ml-2 text-negative">{paper.error}</span>}</div>}{ready&&!paperHere&&<p role="alert" className="w-full text-negative">Original contract is unavailable. Export or end this paper session; no fills will occur on the new contract.</p>}</div>}
  {ready&&<section data-replay-workspace className="rounded-xl border border-border bg-bg-surface flex flex-col min-w-0 overflow-hidden" style={{height:'max(430px, calc(100dvh - 245px))'}}>
   <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border">
    <div><div className="text-sm font-semibold text-text-primary">{market.label}</div><div className="text-xs text-text-secondary">1m source · actual dates and prices · {data.bars.length} bars</div></div>
    <div className="text-right"><div className="font-mono text-lg text-text-primary">{Number.isFinite(price)?price.toFixed(spec.decimals):'—'}</div><div className="text-xs text-text-secondary">{data.quoteCount} quotes · {data.tradeCount} trades</div></div>
   </div>
   <div className="flex flex-1 min-h-0 min-w-0 overflow-auto flex-col lg:flex-row">
    <div className="relative flex flex-1 min-h-[320px] min-w-0">
    <ChartGrid key={generation} liveMode ticker={market.displaySymbol} executionMarket={market} markets={markets} fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={market.availableTimeframes} baseCandles={data.bars} replayTime={Math.floor(Date.now()/1000)} spec={paperHere?paper.state.spec:spec} currentPrice={paperHere?paper.currentPrice:price} onRestoreError={setChartError} paperMode={paperHere} position={paperHere?paper.state.position:null} pendingOrder={paperHere?paper.state.pendingOrder:null} closedTrades={paperHere?paper.state.trades:[]} chartMenuItems={paper.chartMenuItems} onOrderModify={paper.modifyPendingOrder} onOrderCancel={({orderId})=>paper.cancelPendingOrder(orderId)} onPositionModify={({positionId,stopLoss,takeProfit})=>paper.applyPositionLevels(positionId,{stopPrice:stopLoss,targetPrice:takeProfit})} onPositionClose={({positionId})=>paper.closeFromChart(positionId)}/>
    </div>
    {paperHere&&<aside className="shrink-0 lg:w-[300px] overflow-y-auto p-2 border-l border-border"><TradingOrderPanel {...paper.ticket}/><div className="mt-2 rounded-lg border border-border p-3 text-xs space-y-2"><h3 className="font-semibold text-sm">Paper session statistics</h3><div className="flex justify-between"><span>Completed trades</span><strong>{paper.stats.total}</strong></div><div className="flex justify-between"><span>Win rate</span><strong>{paper.stats.winRate.toFixed(1)}%</strong></div><div className="flex justify-between"><span>Realized P/L</span><strong>{paper.realized.toFixed(2)} USD</strong></div></div></aside>}
   </div>
   <div className="shrink-0 px-3 py-2 border-t border-border text-xs text-text-secondary flex flex-wrap gap-x-3 gap-y-1">
    <span>First streamed minute may be partial; history is completed bars only.</span>
    {(data.invalidTrades>0||data.invalidQuotes>0)&&<span className="text-warning">Rejected: {data.invalidTrades} trades, {data.invalidQuotes} quotes.</span>}
    {active&&status!=='Connected'&&<span className="text-warning">Chart may be stale — {status}.</span>}
    <button type="button" className="ml-auto underline" onClick={copyFeedReport}>Copy feed report</button>{copyStatus&&<span role="status">{copyStatus}</span>}
    {!active&&<span className="text-warning">Disconnected snapshot — not current.</span>}
    {chartError&&<span role="alert" className="text-negative">{chartError}</span>}
   </div>
  </section>}
  {paper.state&&<section className="rounded-xl border border-border bg-bg-surface p-3"><h2 className="font-semibold text-sm mb-2">Paper trade history</h2><ReplayTradeHistory trades={paper.state.trades} session={{id:'temporary-paper'}} reviewEnabled={false}/></section>}
  {!ready&&<div className="rounded-xl border border-border bg-bg-surface p-8 text-center text-sm text-text-secondary">{active?'Preparing history and live stream…':'Connect to display the same TradeCanvas chart grid used in Virtual Trading.'}</div>}
 </div>;
}
module.exports=LiveChartWorkspace;
