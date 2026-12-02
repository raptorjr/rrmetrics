const React=require('react');
const {useState,useRef,useEffect,useMemo}=React;
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const {secureOrigin}=require('../../utils/liveDiagnostics');
const {startMarketSession}=require('../../utils/liveMarketData');
const {liveRequest}=require('../../utils/liveAccess');
const field='w-full min-w-0 px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm';
function LiveChartWorkspace(){
 const secure=secureOrigin(window.location,window.isSecureContext);
 const [symbol,setSymbol]=useState('MNQ'),[live,setLive]=useState(false),[status,setStatus]=useState('Disconnected'),[active,setActive]=useState(false),[data,setData]=useState(null),[chartError,setChartError]=useState('');
 const user=useRef(null),key=useRef(null),session=useRef(null),accessInput=useRef(null),accessKey=useRef(''),unlockRef=useRef(null);
 const [method,setMethod]=useState('stored'),[connections,setConnections]=useState(null),[connectionId,setConnectionId]=useState(''),[unlocking,setUnlocking]=useState(false),[accessError,setAccessError]=useState('');
 const [generation,setGeneration]=useState(0);
 useEffect(()=>()=>{session.current?.abort();session.current=null;unlockRef.current?.abort();unlockRef.current=null;accessKey.current='';},[]);
 const lock=()=>{unlockRef.current?.abort();unlockRef.current=null;accessKey.current='';setConnections(null);setConnectionId('');setUnlocking(false);setAccessError('');};
 const unlock=async()=>{
  if(!secure||unlockRef.current)return;
  const value=accessInput.current?.value.trim()||'';if(accessInput.current)accessInput.current.value='';
  const controller=new AbortController();unlockRef.current=controller;setUnlocking(true);setAccessError('');
  try{const result=await liveRequest('connections',value,{},controller.signal);if(unlockRef.current!==controller)return;accessKey.current=value;setConnections(result.connections);setConnectionId(result.connections[0]?.id||'');}
  catch(e){if(unlockRef.current===controller)setAccessError(e.message);}
  finally{if(unlockRef.current===controller){unlockRef.current=null;setUnlocking(false);}}
 };
 const disconnect=e=>{e?.preventDefault();e?.stopPropagation();const current=session.current;session.current=null;current?.abort();setActive(false);setStatus('Disconnected');};
 const connect=async e=>{
  e.preventDefault();if(!secure||session.current)return;
  if(method==='stored'&&(!accessKey.current||!connectionId))return;
  if(method==='manual'&&(!key.current?.value||!user.current?.value))return;
  const controller=new AbortController();session.current=controller;setActive(true);setData(null);setChartError('');setGeneration(v=>v+1);
  const username=method==='manual'?user.current.value.trim():'',apiKey=method==='manual'?key.current.value.trim():'';
  if(key.current)key.current.value='';
  const getSession=method==='stored'?signal=>liveRequest('session',accessKey.current,{connectionId},signal):undefined;
  try{
   await startMarketSession({username,apiKey,getSession,symbol,live,signal:controller.signal,onStatus:s=>{
    if(session.current!==controller)return;setStatus(s);
    if(s.startsWith('Disconnected')){controller.abort();session.current=null;setActive(false);}
   },onData:d=>{if(session.current===controller)setData(d);}});
  }catch(e){if(session.current===controller){controller.abort();session.current=null;setActive(false);setStatus('Connection failed — '+(e.message||'Unknown error'));}}
 };
 const market=useMemo(()=>data?{key:data.contract.id,instrument:data.contract.name,sourceSymbol:data.contract.name,displaySymbol:data.contract.name,label:data.contract.name,baseTimeframe:'1m',availableTimeframes:['1m','2m','3m','5m','10m','15m','30m','1h','2h','4h','1d']}:null,[data?.contract.id]);
 const markets=useMemo(()=>market?[market]:[],[market]);
 const spec=useMemo(()=>({decimals:Math.max(0,String(data?.contract.tickSize||0.25).split('.')[1]?.length||0),tickSize:data?.contract.tickSize||0.25,tickValue:data?.contract.tickValue||0}),[data?.contract.id]);
 const price=data?.quote?.price??data?.bars?.at(-1)?.close;
 const ready=!!data&&!!market;
 const [copyStatus,setCopyStatus]=useState('');
 const copyFeedReport=async()=>{
  const lines=['RR Live feed report v2','Status: '+status,'Price quotes: '+data.quoteCount,'Market trades: '+data.tradeCount,'Trade batches: '+data.tradeBatches,'Quote batches: '+data.quoteBatches,'Sparse quotes: '+data.sparseQuotes,'Rejected trades: '+data.invalidTrades,'Rejected quotes: '+data.invalidQuotes,'Trades outside retained stream window: '+data.beforeCutoff,'Rejected trade reasons: '+JSON.stringify(data.invalidTradeReasons),'Rejected quote reasons: '+JSON.stringify(data.invalidQuoteReasons),'Bars: '+data.bars.length,'Last candle: '+new Date(data.bars.at(-1).time*1000).toISOString()];
  try{await navigator.clipboard.writeText(lines.join('\n'));setCopyStatus('Copied');}catch{setCopyStatus('Could not copy report.');}
 };
 return <div className="space-y-3 min-w-0">
  <section className="rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   {!secure&&<p role="alert" className="text-sm text-text-secondary">Use HTTPS or the existing localhost SSH tunnel to connect. Credentials are disabled on insecure origins.</p>}
   {!active&&<div className="flex flex-wrap gap-2 items-center"><label className="text-xs text-text-secondary">Connection source<select className={field+' mt-1'} value={method} onChange={e=>{lock();setMethod(e.target.value);}}><option value="stored">Existing Topstep provider</option><option value="manual">Manual credentials</option></select></label>{connections&&method==='stored'&&<button type="button" className="px-3 py-2 rounded-lg border border-border text-sm self-end" onClick={lock}>Lock Live access</button>}</div>}
   {!active&&method==='stored'&&!connections&&<form onSubmit={e=>{e.preventDefault();unlock();}} className="flex flex-wrap items-end gap-2" autoComplete="off"><label className="text-xs text-text-secondary flex-1 min-w-[180px]">RR Live access key<input ref={accessInput} type="password" autoComplete="off" spellCheck={false} required disabled={!secure||unlocking} className={field+' mt-1'}/></label><button type="submit" disabled={!secure||unlocking} className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50">{unlocking?'Unlocking…':'Unlock'}</button><p className="w-full text-xs text-text-secondary">One-time server setup required. Run <code className="break-all">docker exec rrmetrics node server/scripts/live-access-key.cjs</code> in Unraid. Keep the generated key private. Your Topstep API key stays on Babylon.</p>{accessError&&<p role="alert" className="w-full text-sm text-negative">{accessError}</p>}</form>}
   <form onSubmit={connect} autoComplete="off" className="flex flex-wrap gap-2 items-end">
    {!active&&method==='stored'&&connections&&<label className="text-xs text-text-secondary flex-1 min-w-[150px]">Topstep provider<select className={field+' mt-1'} value={connectionId} onChange={e=>setConnectionId(e.target.value)}>{connections.length?connections.map(c=><option key={c.id} value={c.id}>{c.label}</option>):<option value="">No configured Topstep connection</option>}</select></label>}
    {!active&&method==='manual'&&<><label className="text-xs text-text-secondary flex-1 min-w-[130px]">Topstep username<input ref={user} required disabled={!secure} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field+' mt-1'}/></label>
    <label className="text-xs text-text-secondary flex-1 min-w-[130px]">API key<input ref={key} type="password" required disabled={!secure} autoComplete="off" spellCheck={false} className={field+' mt-1'}/></label></>}
    <label className="text-xs text-text-secondary">Instrument<select value={symbol} disabled={active} onChange={e=>setSymbol(e.target.value)} className={field+' mt-1'}>{['MNQ','MGC','ES','NQ','GC','MES'].map(s=><option key={s}>{s}</option>)}</select></label>
    <label className="text-xs text-text-secondary">Data entitlement<select value={live?'live':'sim'} disabled={active} onChange={e=>setLive(e.target.value==='live')} className={field+' mt-1'}><option value="sim">Simulated</option><option value="live">Live</option></select></label>
    {!active&&<button key="connect" type="submit" className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50" disabled={!secure||(method==='stored'&&(!connections||!connectionId))}>Connect</button>}
   </form>
   {active&&<button key="disconnect" type="button" className="px-3 py-2 rounded-lg border border-border text-sm" onClick={disconnect}>Disconnect</button>}
   <div className="flex flex-wrap items-center justify-between gap-2"><p role="status" className={'text-sm '+(status==='Connected'?'text-positive':'text-text-secondary')}>{status}</p><p className="text-xs text-text-secondary">Read-only · No paper or broker orders yet</p></div>
  </section>
  {ready&&<section data-replay-workspace className="rounded-xl border border-border bg-bg-surface flex flex-col min-w-0 overflow-hidden" style={{height:'max(430px, calc(100dvh - 245px))'}}>
   <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border">
    <div><div className="text-sm font-semibold text-text-primary">{market.label}</div><div className="text-xs text-text-secondary">1m source · actual dates and prices · {data.bars.length} bars</div></div>
    <div className="text-right"><div className="font-mono text-lg text-text-primary">{Number.isFinite(price)?price.toFixed(spec.decimals):'—'}</div><div className="text-xs text-text-secondary">{data.quoteCount} quotes · {data.tradeCount} trades</div></div>
   </div>
   <div className="relative flex flex-1 min-h-0 min-w-0">
    <ChartGrid key={generation} liveMode ticker={market.displaySymbol} executionMarket={market} markets={markets} fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={market.availableTimeframes} baseCandles={data.bars} replayTime={Math.floor(Date.now()/1000)} spec={spec} currentPrice={price} onRestoreError={setChartError}/>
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
  {!ready&&<div className="rounded-xl border border-border bg-bg-surface p-8 text-center text-sm text-text-secondary">{active?'Preparing history and live stream…':'Connect to display the same TradeCanvas chart grid used in Virtual Trading.'}</div>}
 </div>;
}
module.exports=LiveChartWorkspace;
