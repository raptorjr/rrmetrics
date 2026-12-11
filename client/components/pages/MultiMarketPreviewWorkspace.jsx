const React=require('react');
const {useState,useRef,useEffect,useMemo}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('../shared/AppModal');
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const ReplayTradeHistory=require('../shared/ReplayTradeHistory');
const {replayMarketSymbol}=require('../../utils/replayChartMarkets');
const {practiceTimeLabel}=require('../../utils/replayPracticeMask');
const {loadMultiMarketPreview}=require('../../utils/multiMarketPreview');
const {createMultiMarketReplay,marketBook,advanceMarketFrame,submitMarketReplayOrder,changeMarketProtection,cancelMarketReplayOrder,moveMarketReplayOrder,closeMarketReplayPosition,multiMarketTotals}=require('../../utils/multiMarketReplay');
const {INSTRUMENT_SPECS,calculateTradePnl,replayOrderMenu,seedReplayOrderPrice,replayBreakevenPrice,canMoveToBreakeven,snapReplayPrice}=require('../../utils/backtestingReplay');
const {MARKET_DRAFT,afterTicketSubmission}=require('../../utils/orderTicketDraft');
const money=n=>(n<0?'-$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const control='rounded-lg bg-bg-input border border-border px-3 py-1.5 text-sm disabled:opacity-40';
const fresh=(state,b)=>!!b?.lastBar&&b.lastBar.time+b.intervalSeconds===state.clock;
function MultiMarketPreviewWorkspace({session,datasets,onExit,visible=true}){
 const askConfirm=useConfirm();
 const [loaded,setLoaded]=useState(null),[loadError,setLoadError]=useState(''),[loadRevision,setLoadRevision]=useState(0);
 const [state,setState]=useState(null),stateRef=useRef(null),indexRef=useRef(-1),[index,setIndex]=useState(-1);
 const [activeKey,setActiveKey]=useState(''),[chartReady,setChartReady]=useState(false),[playing,setPlaying]=useState(false),[speed,setSpeed]=useState(60);
 const [error,setError]=useState(''),[orderType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState('');
 const [quantity,setQuantity]=useState(1),[quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[editingPresets,setEditingPresets]=useState(false),[presetDraft,setPresetDraft]=useState(['1','2','3','5','10']);
 const previousTicket=useRef(MARKET_DRAFT),exiting=useRef(false),visibleRef=useRef(visible);
 React.useLayoutEffect(()=>{visibleRef.current=visible;if(!visible)setPlaying(false);},[visible]);
 const commit=next=>{stateRef.current=next;setState(next);};
 const apply=result=>{if(result.error){setError(result.error);return false;}setError('');commit(result.state);return true;};
 useEffect(()=>{
  let alive=true;const controller=new AbortController();
  setLoadError('');setLoaded(null);stateRef.current=null;setState(null);indexRef.current=-1;setIndex(-1);setChartReady(false);setPlaying(false);
  loadMultiMarketPreview(datasets,session,authFetch,controller.signal).then(result=>{
   if(!alive)return;
   let next=createMultiMarketReplay(result.sources);
   for(let i=0;i<=result.initialIndex;i++){
    const f=result.frames[i],r=advanceMarketFrame(next,f.clock,f.events);
    if(r.error)throw Error(r.error);next=r.state;
   }
   indexRef.current=result.initialIndex;setIndex(result.initialIndex);
   setActiveKey(result.markets[0].key);commit(next);setLoaded(result);
  }).catch(e=>{if(alive)setLoadError(e.message||'Unable to prepare historical preview.');});
  return()=>{alive=false;controller.abort();};
 },[session.id,loadRevision]);
 useEffect(()=>{
  const warn=e=>{const s=stateRef.current;if(s&&(s.sequence||s.trades.length)){e.preventDefault();e.returnValue='';}};
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[]);
 const exit=async()=>{
  if(exiting.current)return;exiting.current=true;setPlaying(false);
  try{const s=stateRef.current;if(s?.sequence&&!(await askConfirm({title:'Discard multi-market preview?',message:'Preview trades, positions and chart layout are temporary. Your saved Virtual account is unchanged.',confirmLabel:'Discard preview',danger:true})))return;onExit();}
  finally{exiting.current=false;}
 };
 const nextFrame=()=>{
  if(!visibleRef.current||!loaded||!chartReady||exiting.current||indexRef.current>=loaded.frames.length-1)return false;
  const f=loaded.frames[indexRef.current+1],result=advanceMarketFrame(stateRef.current,f.clock,f.events);
  if(result.error){setError(result.error);setPlaying(false);return false;}
  indexRef.current++;setIndex(indexRef.current);commit(result.state);
  const issue=result.outcomes.find(o=>o.error);if(issue)setError(issue.error);
  if(indexRef.current>=loaded.frames.length-1)setPlaying(false);
  return true;
 };
 useEffect(()=>{
  if(!visible||!playing||!loaded||!chartReady)return;
  let previous=performance.now(),carry=0;
  const timer=setInterval(()=>{
   const now=performance.now();carry+=Math.min(250,now-previous)*speed/1000;previous=now;
   for(let i=0;i<100;i++){
    const j=indexRef.current;if(j>=loaded.frames.length-1){setPlaying(false);break;}
    // Compress long inactive gaps, preserve the merged event ordering.
    const delta=Math.min(60,loaded.frames[j+1].clock-loaded.frames[j].clock);
    if(carry<delta)break;
    carry-=delta;if(!nextFrame())break;
   }
  },50);
  return()=>clearInterval(timer);
 },[visible,playing,loaded,chartReady,speed]);
 const active=state&&marketBook(state,activeKey),market=loaded?.markets.find(m=>m.key===activeKey);
 const spec=INSTRUMENT_SPECS[active?.instrument]||INSTRUMENT_SPECS.MNQ;
 const price=active?.lastBar?.close||0,position=active?.position,pendingOrder=active?.pendingOrder;
 const ready=!!loaded&&!!state&&chartReady;
 const ended=!!loaded&&index>=loaded.frames.length-1;
 const totals=state?multiMarketTotals(state,session.startingBalance):null;
 const canAct=(key,s=stateRef.current)=>!!s&&chartReady&&!exiting.current&&fresh(s,marketBook(s,key));
 const canEnter=(key)=>canAct(key)&&indexRef.current<loaded.frames.length-1;
 const changeFocus=key=>{
  if(!loaded?.markets.some(m=>m.key===key)||key===activeKey)return;
  setActiveKey(key);setOrderType('market');setOrderPrice('');previousTicket.current=MARKET_DRAFT;setError('');
 };
 const submit=(key,draft)=>{
  if(!canEnter(key)){setError('Wait for a current completed candle. New orders are unavailable at the end of the preview.');return false;}
  return apply(submitMarketReplayOrder(stateRef.current,key,draft));
 };
 const openPosition=(direction,options={})=>{
  const type=options.type??orderType;
  if(submit(activeKey,{direction,type,quantity:Number(options.quantity??quantity),price:options.price??orderPrice})){
   const restore=afterTicketSubmission({options,type,previous:previousTicket.current});
   if(restore){setOrderType(restore.type);setOrderPrice(restore.price);previousTicket.current=MARKET_DRAFT;}
  }
 };
 const close=(key,id)=>{if(!canAct(key)){setError('Wait for a current completed candle for this market.');return;}apply(closeMarketReplayPosition(stateRef.current,key,id));};
 const cancel=(key,id)=>{if(!chartReady||exiting.current)return;apply(cancelMarketReplayOrder(stateRef.current,key,id));};
 const move=(key,id,p)=>{if(!canAct(key))return;apply(moveMarketReplayOrder(stateRef.current,key,id,p));};
 const protect=(key,id,changes)=>{if(!canAct(key))return;apply(changeMarketProtection(stateRef.current,key,id,changes));};
 const breakeven=(key,id)=>{
  const s=stateRef.current,b=marketBook(s,key),p=b?.position,sp=INSTRUMENT_SPECS[b?.instrument];
  if(p?.id===id&&canAct(key)&&canMoveToBreakeven(p,b.lastBar.close,sp))protect(key,id,{stopPrice:replayBreakevenPrice(p,sp)});
 };
 const menu=(ctx,key)=>{
  const s=stateRef.current,b=marketBook(s,key),p=b?.position,o=b?.pendingOrder,sp=INSTRUMENT_SPECS[b?.instrument],current=b?.lastBar?.close;
  if(!canAct(key)||ctx.price==null||!Number.isFinite(ctx.price))return [];
  const clicked=snapReplayPrice(ctx.price,sp);
  if(!Number.isFinite(clicked)||clicked<=0)return [];
  const items=[];
  if(p){
   items.push({label:'Close position',onSelect:()=>close(key,p.id)});
   if(canMoveToBreakeven(p,current,sp))items.push({label:'Move to breakeven',onSelect:()=>breakeven(key,p.id)});
   if(p.direction==='long'?clicked<current:clicked>current)items.push({label:'Set stop loss',onSelect:()=>protect(key,p.id,{stopPrice:clicked})});
   if(p.direction==='long'?clicked>current:clicked<current)items.push({label:'Set take profit',onSelect:()=>protect(key,p.id,{targetPrice:clicked})});
  }
  if(o)items.push({label:'Cancel pending order',onSelect:()=>cancel(key,o.id)});
  if(!o&&canEnter(key))items.push(...replayOrderMenu(clicked,current,quantityPresets,quantity,v=>Number(v).toFixed(sp.decimals),draft=>{
   const latest=marketBook(stateRef.current,key);
   if(latest?.position?.id!==p?.id||latest?.position?.quantity!==p?.quantity||latest?.pendingOrder){setError('Order context changed. Reopen the chart menu.');return;}
   submit(key,draft);
  },{spec:sp,position:p}));
  return items;
 };
 const books=useMemo(()=>{
  if(!loaded||!state)return null;
  return Object.fromEntries(loaded.markets.map(m=>{
   const b=marketBook(state,m.key);
   return [replayMarketSymbol(m),{...b,spec:INSTRUMENT_SPECS[b.instrument],currentPrice:b.lastBar?.close||0,closedTrades:state.trades.filter(t=>t.marketKey===m.key)}];
  }));
 },[loaded,state]);
 const positions=loaded&&state?state.books.filter(b=>b.position).map(b=>({...b.position,marketKey:b.key,label:loaded.markets.find(m=>m.key===b.key).label,
  unrealizedPnl:calculateTradePnl(b.position,b.lastBar.close,INSTRUMENT_SPECS[b.instrument].pointValue),stale:!fresh(state,b),closeDisabled:!ready||!fresh(state,b)})):[];
 const orders=loaded&&state?state.books.filter(b=>b.pendingOrder).map(b=>({...b.pendingOrder,marketKey:b.key,label:loaded.markets.find(m=>m.key===b.key).label})):[];
 const exportPreview=()=>{
  const payload={mode:'isolated-multi-market-historical-preview',range:{start:session.startTime,end:session.endTime},sources:loaded.sources.map(({bars,...s})=>s),state:stateRef.current};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='rr-multi-market-preview.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const ticket={orderType,orderPrice,spec,pendingOrder,position,quantity,quantityPresets,editingPresets,presetDraft,currentPrice:price,historicalLoading:!ready,
  unrealizedPnl:position?calculateTradePnl(position,price,spec.pointValue):0,realizedOpenPnl:position?.realizedPnl||0,error,
  changeOrderType:type=>{if(type===orderType)return;previousTicket.current={type:orderType,price:orderPrice};setOrderType(type);setOrderPrice(seedReplayOrderPrice(type,price,spec));setError('');},
  setOrderPrice,setError,resetOrderPrice:()=>setOrderPrice(seedReplayOrderPrice(orderType,price,spec)),
  adjustQuantity:n=>setQuantity(q=>Math.min(100,Math.max(1,q+n))),setQuantity,setPresetDraft,setEditingPresets,
  savePresets:()=>{const values=presetDraft.map(Number);if(values.some(n=>!Number.isInteger(n)||n<1||n>100)){setError('Presets must be whole numbers between 1 and 100.');return;}setQuantityPresets(values);setEditingPresets(false);setError('');},
  openPosition,cancelPendingOrder:id=>cancel(activeKey,id),closeFromChart:id=>close(activeKey,id),moveToBreakeven:()=>breakeven(activeKey,position?.id),
  blocked:()=>!ready||ended||!fresh(state,active),closeDisabled:!ready||!fresh(state,active),compactPositions:true,marketLabel:market?.label};
 return <div data-replay-workspace="true" className="relative min-w-0 bg-bg-page text-text-primary flex flex-col overflow-hidden" style={{height:'100dvh'}}>
  <header className="shrink-0 flex items-center gap-3 justify-between border-b border-border bg-bg-surface px-3 py-2">
   <button className={control} onClick={exit}>← Exit preview</button>
   <div className="min-w-0 overflow-x-auto"><div className="flex w-max mx-auto items-center gap-3 whitespace-nowrap text-xs rounded-lg border border-border bg-bg-input px-3 py-2"><strong className="text-sm">Multi-market preview</strong>{totals&&[['Starting',session.startingBalance],['Balance',totals.balance],['Equity',totals.equity],['Realized P/L',totals.realized],['Unrealized P/L',totals.unrealized]].map(([label,n])=><span key={label} className="text-text-secondary">{label} <strong className={label.includes('P/L')?(n<0?'text-negative':'text-positive'):'text-text-primary'}>{money(n)}</strong></span>)}</div></div>
   <button className={control} disabled={!ready} onClick={exportPreview}>Export</button>
  </header>
  {loadError?<div role="alert" className="p-6 text-negative text-sm">{loadError} <button className="underline" onClick={()=>setLoadRevision(v=>v+1)}>Retry</button></div>:!loaded?<div role="status" className="p-6 text-text-secondary">Loading overlapping historical markets…</div>:<>
   <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_300px] gap-1 overflow-auto">
    <div className="flex flex-col min-h-[320px] lg:min-h-0 min-w-0 overflow-hidden bg-bg-surface">
     <div className="relative flex flex-1 min-w-0 min-h-0">
      <ChartGrid ticker={loaded.markets[0].instrument} executionMarket={loaded.markets[0]} markets={loaded.markets} marketSeries={loaded.series} marketBooks={books} onMarketFocus={changeFocus}
       fullHeight timeframe={loaded.markets[0].baseTimeframe} baseTimeframe={loaded.markets[0].baseTimeframe} availableTimeframes={loaded.markets[0].availableTimeframes}
       baseCandles={loaded.sources[0].bars} replayTime={state.clock} spec={spec} currentPrice={price} onReady={setChartReady} onRestoreError={setError}
       position={position} pendingOrder={pendingOrder} closedTrades={state.trades} chartMenuItems={menu}
       onOrderModify={({orderId,newPrice},key)=>move(key,orderId,newPrice)} onOrderCancel={({orderId},key)=>cancel(key,orderId)}
       onPositionModify={({positionId,stopLoss,takeProfit},key)=>protect(key,positionId,{stopPrice:stopLoss,targetPrice:takeProfit})} onPositionClose={({positionId},key)=>close(key,positionId)}/>
     </div>
     <div className="shrink-0 border-t border-border px-3 py-2 space-y-2">
      <div className="flex flex-wrap gap-2 items-center justify-between"><span className="text-xs text-text-secondary">{practiceTimeLabel(state.clock,session)}</span><div className="flex gap-2"><button className={control} disabled={!ready||ended} onClick={()=>setPlaying(v=>!v)}>{playing?'Pause':'▶ Play'}</button><button className={control} disabled={!ready||ended} onClick={()=>{setPlaying(false);nextFrame();}}>Step</button></div><label className="flex items-center gap-2 text-xs">Speed <select className={control} value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{[1,10,30,60,120,240,600,1200].map(n=><option key={n} value={n}>{n}×</option>)}</select></label></div>
      <div className="h-1.5 bg-bg-input rounded-full"><div className="h-full bg-accent rounded-full" style={{width:(100*index/Math.max(1,loaded.frames.length-1))+'%'}}/></div>
      {ended&&<p className="text-xs text-warning">End of overlapping data. New orders disabled; remaining positions can be closed only at a current market mark.</p>}
     </div>
    </div>
    <aside className="overflow-y-auto space-y-2 p-1 bg-bg-page">
     <TradingOrderPanel {...ticket}/>
     <OpenTradingPositions positions={positions} orders={orders} onClose={close} onCancel={cancel}/>
     {!fresh(state,active)&&<p className="text-xs text-warning px-2">Selected market has no current completed candle. Wait for its next event.</p>}
    </aside>
   </div>
   <details className="shrink-0 max-h-[34vh] overflow-auto border-t border-border bg-bg-surface"><summary className="cursor-pointer px-3 py-2 text-sm">Trade history · {state.trades.length} closed</summary><ReplayTradeHistory trades={state.trades} session={{id:'multi-market-preview'}} reviewEnabled={false} showMarket={true}/></details>
  </>}
  <footer className="shrink-0 border-t border-border px-3 py-1.5 text-xs text-text-secondary">Historical preview · Temporary, not saved to account · No strategy/risk enforcement · Gross P/L before fees and slippage</footer>
 </div>;
}
module.exports=MultiMarketPreviewWorkspace;
