const React=require('react');
const {useState,useRef,useEffect,useMemo}=React;
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const {secureOrigin}=require('../../utils/liveDiagnostics');
const {startMarketSession}=require('../../utils/liveMarketData');
const field='w-full min-w-0 px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm';
function LiveChartWorkspace(){
 const secure=secureOrigin(window.location,window.isSecureContext);
 const [symbol,setSymbol]=useState('MNQ'),[live,setLive]=useState(false),[status,setStatus]=useState('Disconnected'),[active,setActive]=useState(false),[data,setData]=useState(null),[chartError,setChartError]=useState('');
 const user=useRef(null),key=useRef(null),session=useRef(null);
 const [generation,setGeneration]=useState(0);
 useEffect(()=>()=>{session.current?.abort();session.current=null;},[]);
 const disconnect=()=>{session.current?.abort();session.current=null;setActive(false);setStatus('Disconnected');};
 const connect=async e=>{
  e.preventDefault();if(!secure||session.current||!key.current?.value||!user.current?.value)return;
  const controller=new AbortController();session.current=controller;setActive(true);setData(null);setChartError('');setGeneration(v=>v+1);
  const username=user.current.value.trim(),apiKey=key.current.value.trim();key.current.value='';
  try{
   await startMarketSession({username,apiKey,symbol,live,signal:controller.signal,onStatus:s=>{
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
 return <div className="space-y-3 min-w-0">
  <section className="rounded-xl border border-border bg-bg-surface p-3 space-y-3">
   {!secure&&<p role="alert" className="text-sm text-text-secondary">Use HTTPS or the existing localhost SSH tunnel to connect. Credentials are disabled on insecure origins.</p>}
   <form onSubmit={connect} autoComplete="off" className="flex flex-wrap gap-2 items-end">
    {!active&&<><label className="text-xs text-text-secondary flex-1 min-w-[130px]">Topstep username<input ref={user} required disabled={!secure} autoComplete="off" autoCapitalize="none" spellCheck={false} className={field+' mt-1'}/></label>
    <label className="text-xs text-text-secondary flex-1 min-w-[130px]">API key<input ref={key} type="password" required disabled={!secure} autoComplete="off" spellCheck={false} className={field+' mt-1'}/></label></>}
    <label className="text-xs text-text-secondary">Instrument<select value={symbol} disabled={active} onChange={e=>setSymbol(e.target.value)} className={field+' mt-1'}>{['MNQ','MGC','ES','NQ','GC','MES'].map(s=><option key={s}>{s}</option>)}</select></label>
    <label className="text-xs text-text-secondary">Data entitlement<select value={live?'live':'sim'} disabled={active} onChange={e=>setLive(e.target.value==='live')} className={field+' mt-1'}><option value="sim">Simulated</option><option value="live">Live</option></select></label>
    {active?<button type="button" className="px-3 py-2 rounded-lg border border-border text-sm" onClick={disconnect}>Disconnect</button>:<button type="submit" className="px-4 py-2 rounded-lg bg-accent text-accent-text text-sm font-medium disabled:opacity-50" disabled={!secure}>Connect</button>}
   </form>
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
    {data.invalid>0&&<span>{data.invalid} invalid events ignored.</span>}
    {!active&&<span className="text-warning">Disconnected snapshot — not current.</span>}
    {chartError&&<span role="alert" className="text-negative">{chartError}</span>}
   </div>
  </section>}
  {!ready&&<div className="rounded-xl border border-border bg-bg-surface p-8 text-center text-sm text-text-secondary">{active?'Preparing history and live stream…':'Connect to display the same TradeCanvas chart grid used in Virtual Trading.'}</div>}
 </div>;
}
module.exports=LiveChartWorkspace;
