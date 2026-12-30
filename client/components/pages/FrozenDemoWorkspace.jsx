const React=require('react');
const {useState,useRef,useMemo}=React;
const ChartGrid=require('./ReplayTradeCanvasGrid').default;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const ReplayAccountPanel=require('../shared/ReplayAccountPanel');
const ReplayTradeHistory=require('../shared/ReplayTradeHistory');
const ReplayStatisticsPanel=require('../shared/ReplayStatisticsPanel');
const {TradingWorkspaceHeader,TradingWorkspaceBody,TradingWorkspaceHistory,useMobileCameraSide,usePhoneViewHome}=require('../shared/TradingWorkspaceLayout');
const {AppModal,useConfirm}=require('../shared/AppModal');
const ChartStatusInfo=require('../shared/ChartStatusInfo');
const {chartStatusInfo}=require('../../utils/chartFullScreen');
const {createFrozenDemo,fillDemoOrder,submitDemoBracket,scenarios,STARTING_BALANCE}=require('../../utils/frozenDemo');
const {marketBook,submitMarketReplayOrder,changeMarketProtection,cancelMarketReplayOrder,moveMarketReplayOrder,moveMarketBracketOrder,closeMarketReplayPosition,multiMarketTotals}=require('../../utils/multiMarketReplay');
const {INSTRUMENT_SPECS,calculateTradePnl,replayOrderMenu,seedReplayOrderPrice,replayBreakevenPrice,canMoveToBreakeven,snapReplayPrice}=require('../../utils/backtestingReplay');
const control='rounded-lg bg-bg-input border border-border px-3 py-2 text-sm disabled:opacity-40';
const field=control+' w-full min-w-0';
function FrozenDemoWorkspace({mobile=false}){
 usePhoneViewHome(mobile);
 const askConfirm=useConfirm(),cameraSide=useMobileCameraSide(mobile);
 const [fixture,setFixture]=useState(()=>createFrozenDemo()),[state,setState]=useState(()=>fixture.state);
 const stateRef=useRef(state),[scenario,setScenario]=useState('flat'),[revision,setRevision]=useState(0);
 const [activeKey,setActiveKey]=useState(fixture.markets[0].key),[ready,setReady]=useState(false),[error,setError]=useState('');
 const [orderType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1),[quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[editingPresets,setEditingPresets]=useState(false),[presetDraft,setPresetDraft]=useState(['1','2','3','5','10']);
 const [chartFullWanted,setChartFullWanted]=useState(false),chartFull=mobile&&chartFullWanted;
 const [edit,setEdit]=useState(null),[bracket,setBracket]=useState(null);
 const apply=r=>{if(r.error){setError(r.error);return false;}stateRef.current=r.state;setState(r.state);setError('');return true;};
 const book=marketBook(state,activeKey),market=fixture.markets.find(m=>m.key===activeKey),spec=INSTRUMENT_SPECS[book.instrument],price=book.lastBar.close,position=book.position,totals=multiMarketTotals(state,STARTING_BALANCE);
 const canAct=key=>ready&&!!marketBook(stateRef.current,key);
 const run=(key,fn)=>{if(canAct(key))return apply(fn(stateRef.current));return false;};
 const submit=(key,draft)=>run(key,s=>submitMarketReplayOrder(s,key,draft));
 const close=(key,id)=>run(key,s=>closeMarketReplayPosition(s,key,id));
 const cancel=(key,id)=>run(key,s=>cancelMarketReplayOrder(s,key,id));
 const move=(key,id,p)=>run(key,s=>moveMarketReplayOrder(s,key,id,p));
 const protect=(key,id,changes)=>run(key,s=>changeMarketProtection(s,key,id,changes));
 const split=(key,intent)=>run(key,s=>moveMarketBracketOrder(s,key,intent));
 const focus=key=>{if(key===activeKey||!fixture.markets.some(m=>m.key===key))return;setActiveKey(key);setOrderType('market');setOrderPrice('');setError('');};
 const reset=async next=>{
  if(!await askConfirm({title:'Reset demo?',message:'Discard this temporary demo account and load the selected scenario?',confirmLabel:'Reset demo'}))return;
  const f=createFrozenDemo(next);setReady(false);setFixture(f);stateRef.current=f.state;setState(f.state);setScenario(next);setActiveKey(f.markets[0].key);setOrderType('market');setOrderPrice('');setQuantity(1);setEdit(null);setBracket(null);setError('');setRevision(n=>n+1);
 };
 const breakeven=(key,id)=>{const b=marketBook(stateRef.current,key),sp=INSTRUMENT_SPECS[b.instrument];if(b.position?.id===id&&canMoveToBreakeven(b.position,b.lastBar.close,sp))protect(key,id,{stopPrice:replayBreakevenPrice(b.position,sp)});};
 const menu=(ctx,key)=>{
  if(!canAct(key)||!Number.isFinite(ctx.price))return [];
  const b=marketBook(stateRef.current,key),sp=INSTRUMENT_SPECS[b.instrument],p=b.position,mark=b.lastBar.close,clicked=snapReplayPrice(ctx.price,sp);
  const items=p?[{label:'Close position',onSelect:()=>close(key,p.id)},...(canMoveToBreakeven(p,mark,sp)?[{label:'Move to breakeven',onSelect:()=>breakeven(key,p.id)}]:[]),{label:(p.direction==='long'?clicked<mark:clicked>mark)?'Set stop loss':'Set take profit',onSelect:()=>protect(key,p.id,(p.direction==='long'?clicked<mark:clicked>mark)?{stopPrice:clicked}:{targetPrice:clicked})}]:[];
  return [...items,...replayOrderMenu(clicked,mark,quantityPresets,quantity,v=>Number(v).toFixed(sp.decimals),draft=>submit(key,draft),{spec:sp,position:p})];
 };
 const books=useMemo(()=>Object.fromEntries(fixture.markets.map(m=>{const b=marketBook(state,m.key);return [m.displaySymbol,{...b,spec:INSTRUMENT_SPECS[b.instrument],currentPrice:b.lastBar.close,closedTrades:state.trades.filter(t=>t.marketKey===m.key)}];})),[fixture,state]);
 const positions=state.books.filter(b=>b.position).map(b=>({...b.position,marketKey:b.key,label:b.instrument+' DEMO',unrealizedPnl:calculateTradePnl(b.position,b.lastBar.close,INSTRUMENT_SPECS[b.instrument].pointValue),closeDisabled:!ready}));
 const orders=state.books.flatMap(b=>b.pendingOrders.map(o=>({...o,label:b.instrument+' DEMO',cancelDisabled:!ready})));
 const ticket={orderType,orderPrice,spec,position,quantity,quantityPresets,editingPresets,presetDraft,currentPrice:price,historicalLoading:!ready,compactPositions:true,marketLabel:market.label,error,unrealizedPnl:position?calculateTradePnl(position,price,spec.pointValue):0,realizedOpenPnl:position?.realizedPnl??0,changeOrderType:type=>{setOrderType(type);setOrderPrice(seedReplayOrderPrice(type,price,spec));setError('');},setOrderPrice,setError,resetOrderPrice:()=>setOrderPrice(seedReplayOrderPrice(orderType,price,spec)),adjustQuantity:n=>setQuantity(q=>Math.max(1,Math.min(100,q+n))),setQuantity,setPresetDraft,setEditingPresets,savePresets:()=>{const p=presetDraft.map(Number);if(p.some(n=>!Number.isInteger(n)||n<1||n>100)){setError('Use whole quantities from 1 to 100.');return;}setQuantityPresets(p);setEditingPresets(false);},openPosition:(direction,opts={})=>submit(activeKey,{direction,type:opts.type??orderType,quantity:Number(opts.quantity??quantity),price:opts.price??orderPrice}),closeFromChart:id=>close(activeKey,id),moveToBreakeven:()=>breakeven(activeKey,position?.id),blocked:()=>!ready,closeDisabled:!ready};
 return <section data-live-workspace="true" data-demo-trading="true" data-rr-chart-full={chartFull?'true':undefined} data-mobile-trading={mobile?'true':undefined} data-rr-page-lock={mobile?'true':undefined} data-rr-camera-side={mobile?cameraSide:undefined} className="flex flex-col overflow-hidden min-w-0 bg-bg-page text-text-primary" style={{height:'100dvh'}}>
  <TradingWorkspaceHeader mobile={mobile} left={<a className={control+' block'} href="/trades?tab=live">Exit demo</a>} account={<ReplayAccountPanel compact={mobile} providerAccounts={[{id:'demo',name:'DEMO · simulated account'}]} selectedAccount="demo" disabled {...totals} startingBalance={STARTING_BALANCE} realizedLabel="Today P/L"/>} right={<span className="text-xs font-semibold text-warning">DEMO</span>}/>
  <div className="rr-mobile-demo-notice shrink-0 px-3 py-2 bg-bg-input border-b border-border text-xs"><p className="font-semibold text-warning">Simulation · Frozen synthetic prices · No broker orders</p></div>
  <div className={mobile?'rr-mobile-scroll':'contents'}>
  <div className="rr-mobile-demo-scenario shrink-0 px-3 py-2 bg-bg-input border-b border-border text-xs"><div className="flex flex-wrap items-center gap-2"><label className="min-w-0 flex-1">Scenario <select className={field} value={scenario} onChange={e=>void reset(e.target.value)}>{scenarios.map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label><button type="button" className={control} onClick={()=>void reset(scenario)}>Reset</button></div></div>
  <TradingWorkspaceBody mobile={mobile} chart={<div className={"relative flex flex-1 min-w-0 min-h-0"+(mobile?" flex-col":"")}>
   <ChartGrid key={revision} mobile={mobile} chartFull={chartFull} onToggleChartFull={mobile?()=>setChartFullWanted(v=>!v):undefined} statusInfo={chartFull?<ChartStatusInfo info={chartStatusInfo({position:position?positions.find(p=>p.marketKey===activeKey):null,orderCount:book.pendingOrders.length,elsewhere:positions.filter(p=>p.marketKey!==activeKey).length})}/>:null} freshLayout ticker={fixture.markets[0].displaySymbol} executionMarket={fixture.markets[0]} markets={fixture.markets} marketSeries={fixture.series} marketBooks={books} onMarketFocus={focus} fullHeight timeframe="1m" baseTimeframe="1m" availableTimeframes={fixture.markets[0].availableTimeframes} baseCandles={fixture.sources[0].bars} replayTime={state.clock} spec={spec} currentPrice={price} onReady={setReady} onRestoreError={setError} position={position} closedTrades={state.trades} chartMenuItems={menu} onOrderModify={({orderId,newPrice},key)=>move(key,orderId,newPrice)} onOrderQuantityDrag={(intent,key)=>split(key,intent)} onOrderCancel={({orderId},key)=>cancel(key,orderId)} onPositionModify={({positionId,stopLoss,takeProfit},key)=>protect(key,positionId,{stopPrice:stopLoss,targetPrice:takeProfit})} onPositionClose={({positionId},key)=>close(key,positionId)}/>
   {chartFull&&ready&&error&&<p role="alert" className="absolute left-2 right-2 bottom-9 z-30 mx-auto max-w-md rounded-md border border-warning bg-bg-page px-3 py-2 text-xs">{error}</p>}
   {!ready&&<p role="status" className="absolute bottom-2 left-3 bg-bg-page px-2 py-1 text-xs">{error||'Loading demo chart…'}</p>}
  </div>} sidebar={<>
   <p className="px-2 text-xs text-text-secondary">{market.label} · Frozen price <strong className="text-text-primary tabular-nums">{price.toFixed(spec.decimals)}</strong></p>
   <TradingOrderPanel phone={mobile} {...ticket}/>
   <button type="button" className={control} disabled={!ready||!!position||book.pendingOrders.length>0} onClick={()=>setBracket({key:activeKey,direction:'long',quantity,stop:'40',target:'60'})}>Bracket order…</button>
   <OpenTradingPositions phone={mobile} positions={positions} orders={orders} onClose={close} onCancel={cancel}/>
   <section className="rounded-lg border border-border bg-bg-surface p-3 space-y-2"><h3 className="text-sm font-semibold">Demo management</h3>
    {positions.map(p=><button type="button" className={control+' w-full'} key={p.id} onClick={()=>setEdit({kind:'protection',key:p.marketKey,id:p.id,stop:p.stopPrice??'',target:p.targetPrice??''})} disabled={!ready}>Manage SL/TP · {p.label}</button>)}
    {orders.map(o=><div className="border-t border-border pt-2 space-y-1" key={o.id}><p className="text-xs">{o.label} · {o.direction} × {o.quantity} · {o.type}</p><div className="flex gap-2"><button className={control+' flex-1'} disabled={!ready} onClick={()=>setEdit({kind:'order',key:o.marketKey,id:o.id,price:o.triggerPrice})}>Modify</button><button className={control+' flex-1'} disabled={!ready} onClick={()=>run(o.marketKey,s=>fillDemoOrder(s,o.marketKey,o.id))}>Simulate fill</button></div></div>)}
    <p className="text-xs text-text-secondary">Market fills use the frozen mark. Working orders stay pending until you simulate a fill. No market ticks are generated.</p>
   </section>
   <div data-rr-mobile-section="stats" className={mobile?'rr-mobile-stats':'contents'}><ReplayStatisticsPanel phone={mobile} session={{id:'demo',mode:'practice'}} closedTrades={state.trades} openBooks={state.books} replayTime={state.clock} unrealizedPnl={totals.unrealized}/></div>
  </>}/>
  <TradingWorkspaceHistory mobile={mobile} title={'Demo history · '+state.trades.length+' closed'}><div className="p-3"><ReplayTradeHistory compact={mobile} trades={state.trades} session={{id:'demo'}} reviewEnabled={false} showMarket/></div></TradingWorkspaceHistory>
  </div>
  {edit&&<AppModal title={edit.kind==='order'?'Modify demo order':'Manage demo protection'} onCancel={()=>setEdit(null)}><form className="space-y-3" onSubmit={e=>{e.preventDefault();const ok=edit.kind==='order'?move(edit.key,edit.id,Number(edit.price)):protect(edit.key,edit.id,{stopPrice:edit.stop===''?null:Number(edit.stop),targetPrice:edit.target===''?null:Number(edit.target)});if(ok)setEdit(null);}}>
   {edit.kind==='order'?<label>Price<input className={field} type="number" step="any" required value={edit.price} onChange={e=>setEdit({...edit,price:e.target.value})}/></label>:<><label>Stop loss<input className={field} type="number" step="any" value={edit.stop} onChange={e=>setEdit({...edit,stop:e.target.value})}/></label><label>Take profit<input className={field} type="number" step="any" value={edit.target} onChange={e=>setEdit({...edit,target:e.target.value})}/></label><p className="text-xs text-text-secondary">Blank removes the level. Replacing a level may merge split exits.</p></>}
   {error&&<p role="alert" className="text-negative text-xs">{error}</p>}<div className="flex justify-end gap-2"><button type="button" className={control} onClick={()=>setEdit(null)}>Cancel</button><button className={control} type="submit">Apply</button></div></form></AppModal>}
  {bracket&&<AppModal title="Demo bracket order" onCancel={()=>setBracket(null)}><form className="space-y-3" onSubmit={e=>{e.preventDefault();if(run(bracket.key,s=>submitDemoBracket(s,bracket.key,{direction:bracket.direction,quantity:Number(bracket.quantity)},Number(bracket.stop),Number(bracket.target))))setBracket(null);}}>
   <label>Side<select className={field} value={bracket.direction} onChange={e=>setBracket({...bracket,direction:e.target.value})}><option value="long">Buy</option><option value="short">Sell</option></select></label>{[['quantity','Contracts'],['stop','Stop ticks'],['target','Target ticks']].map(([k,label])=><label className="block" key={k}>{label}<input className={field} type="number" min="1" step="1" required value={bracket[k]} onChange={e=>setBracket({...bracket,[k]:e.target.value})}/></label>)}{error&&<p role="alert" className="text-negative text-xs">{error}</p>}<div className="flex gap-2 justify-end"><button type="button" className={control} onClick={()=>setBracket(null)}>Cancel</button><button className={control} type="submit">Simulate bracket</button></div></form></AppModal>}
 </section>;
}
module.exports=FrozenDemoWorkspace;
