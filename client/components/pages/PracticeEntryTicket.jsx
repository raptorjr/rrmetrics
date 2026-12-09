const React=require('react');
const {useState,useRef,useEffect,useLayoutEffect}=React;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const {AppModal}=require('../shared/AppModal');
const {createGuardedPracticeEntry,secureOrigin,PRACTICE_MAX_SIZE}=require('../../utils/projectxPracticeExecution');
const {browserPracticeGuard,KEY}=require('../../utils/practiceSubmissionGuard');
const {regularSession}=require('../../utils/liveTradingCalendar');
const {snapReplayPrice}=require('../../utils/backtestingReplay');
const noop=()=>{};
const field='w-full rounded border border-border bg-bg-input px-3 py-2 text-sm';
const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
// Regular schedule is an additional conservative restriction, not proof
// of holiday hours or broker permission. Provider state remains authoritative.
const fresh=(ready,series,instrument)=>{
 const now=Date.now(),schedule=regularSession(instrument,now);
 return !!(ready&&schedule?.tradingOpen&&!schedule.label&&series?.status==='Connected'&&Number.isFinite(series.receivedAt)&&now>=series.receivedAt&&now-series.receivedAt<15000&&Number.isFinite(series.price)&&series.price>0);
};
function PracticeEntryTicket({accountId,contractId,accountLabel,marketLabel,instrument,spec,position,orders,ready,series}){
 const session=useRef(null),controller=useRef(null),scope=useRef(null),running=useRef(false);
 const username=useRef(null),apiKey=useRef(null);
 const [guard]=useState(browserPracticeGuard);
 const [,updateGuard]=useState(0);
 const [connected,setConnected]=useState(false),[showLogin,setShowLogin]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[ticket,setTicket]=useState(null),[result,setResult]=useState('');
 const [orderType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1);
 const [quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[presetDraft,setPresetDraft]=useState([]),[editingPresets,setEditingPresets]=useState(false);
 const secure=secureOrigin(window.location,window.isSecureContext);
 useLayoutEffect(()=>{scope.current={accountId,contractId,ready,series,instrument};},[accountId,contractId,ready,series,instrument]);
 useLayoutEffect(()=>()=>{scope.current=null;controller.current?.abort();controller.current=null;session.current=null;},[]);
 useEffect(()=>{
  const changed=e=>{if(e.key===KEY||e.key===null)updateGuard(n=>n+1);};
  window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
 },[]);
 const isReady=identity=>{const s=scope.current;return !!s&&s.accountId===identity.accountId&&s.contractId===identity.contractId&&fresh(s.ready,s.series,s.instrument);};
 const marketReady=fresh(ready,series,instrument),blocked=guard.blocked();
 function disconnect(){
  if(running.current||guard.owns())return;
  controller.current?.abort();controller.current=null;session.current=null;setConnected(false);setBusy(false);setShowLogin(false);setTicket(null);setError('');setResult('');
 }
 async function connect(event){
  event.preventDefault();if(controller.current||running.current||!secure||!marketReady||guard.blocked())return;
  const c=new AbortController();controller.current=c;running.current=true;setBusy(true);setError('');
  const name=username.current.value.trim(),key=apiKey.current.value.trim();
  username.current.value='';apiKey.current.value='';
  try{
   const next=await createGuardedPracticeEntry({guard,username:name,apiKey:key,accountId,contractId,secure,signal:c.signal,isReady});
   if(controller.current!==c||c.signal.aborted)return;
   session.current=next;setConnected(true);setShowLogin(false);
  }catch{
   if(controller.current===c){c.abort();controller.current=null;setError('Practice connection unavailable. Check credentials, account identity, browser interlock and live market state.');}
  }finally{running.current=false;if(scope.current)setBusy(false);}
 }
 const price=series?.price??0;
 const resetOrderPrice=()=>{setOrderPrice(price>0?String(snapReplayPrice(price,spec)):'');setError('');};
 const changeOrderType=type=>{setOrderType(type);setError('');if(type!=='market'&&!orderPrice)resetOrderPrice();};
 const unavailable=!connected||!marketReady||busy||blocked||!!ticket||!!position||orders.length>0;
 async function preview(direction){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||s.locked()||!isReady({accountId,contractId})||position||orders.length)return;
  running.current=true;setBusy(true);setError('');setTicket(null);setResult('');
  try{
   const next=await s.preview({kind:'place',side:direction==='long'?'buy':'sell',type:orderType==='stop_market'?'stop':orderType,quantity,price:orderType==='market'?undefined:Number(orderPrice)});
   if(controller.current===c&&!c.signal.aborted)setTicket(next);
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Preview unavailable. Verify the current Practice account, contract, working orders and tick-aligned price. No order sent.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 async function submit(){
  const s=session.current,c=controller.current,selectedTicket=ticket;
  if(!s||!c||!selectedTicket||running.current||s.locked()||!isReady({accountId,contractId}))return;
  running.current=true;setBusy(true);setError('');setResult('Submitting Practice order…');
  try{
   const at=performance.now();await s.confirmPracticeCommand(selectedTicket);
   if(controller.current===c&&!c.signal.aborted)setResult('Provider acknowledged · '+Math.round(performance.now()-at)+' ms including fresh state check. Fill not yet verified.');
  }catch{
   if(controller.current===c&&!c.signal.aborted){setResult('');setError(guard.blocked()?'Order outcome unresolved. Do not repeat it. Check TopstepX and reconcile.':'Order not submitted: confirmation expired, state changed or interlock unavailable. Review again.');}
  }finally{
   running.current=false;
   if(controller.current===c&&!c.signal.aborted){setTicket(null);setBusy(false);}
  }
 }
 async function reconcile(){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||!s.canReconcile())return;
  running.current=true;setBusy(true);setError('');
  try{
   const r=await s.reconcile();
   if(controller.current===c&&!c.signal.aborted)setResult(r.outcome&&!r.locked?'Verified: '+r.outcome+'.':'Outcome not yet verified. Check TopstepX; no retry was sent.');
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Reconciliation unavailable. Check TopstepX; do not repeat the order.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 const clamp=v=>Math.max(1,Math.min(PRACTICE_MAX_SIZE,v));
 const savePresets=()=>{const values=presetDraft.map(Number);if(values.length!==5||values.some(v=>!Number.isSafeInteger(v)||v<1||v>PRACTICE_MAX_SIZE)){setError('Presets must be whole numbers from 1 to '+PRACTICE_MAX_SIZE+'.');return;}setQuantityPresets(values);setEditingPresets(false);setError('');};
 return <>
  <div className="flex items-center justify-between gap-2 text-xs px-1">
   <span className="text-text-secondary">{connected?'Practice execution connected':'Practice device execution'}</span>
   {connected?<button type="button" className={button} disabled={busy||guard.owns()} onClick={disconnect}>Disconnect</button>:<button type="button" className={button} disabled={!secure||!marketReady||busy||blocked} onClick={()=>{setError('');setShowLogin(true);}}>Connect</button>}
  </div>
  <TradingOrderPanel readOnly={!connected} marketLabel={marketLabel} orderType={orderType} orderPrice={orderPrice} spec={spec} quantity={quantity} quantityPresets={quantityPresets} presetDraft={presetDraft} editingPresets={editingPresets} currentPrice={price} historicalLoading={!marketReady} compactPositions position={position} blocked={()=>unavailable} closeDisabled changeOrderType={changeOrderType} setOrderPrice={setOrderPrice} setError={setError} resetOrderPrice={resetOrderPrice} adjustQuantity={delta=>setQuantity(v=>clamp(v+delta))} setQuantity={v=>setQuantity(clamp(v))} setPresetDraft={setPresetDraft} setEditingPresets={setEditingPresets} savePresets={savePresets} openPosition={preview} closeFromChart={noop} moveToBreakeven={noop} error={!showLogin?error:''} additionalDraftError={()=>quantity>PRACTICE_MAX_SIZE?'Practice quantity limit':''}/>
  {connected&&!marketReady&&<p role="status" className="text-xs text-warning">Practice entry paused · waiting for fresh market/account data and regular trading hours.</p>}
  {connected&&(position||orders.length>0)&&<p className="text-xs text-text-secondary">First Practice entry requires a flat selected contract with no working orders. Manage existing orders and positions in TopstepX.</p>}
  {result&&<p role="status" className="text-xs text-text-secondary">{result}</p>}
  {blocked&&<div role="status" className="rounded border border-border p-2 text-xs space-y-2"><p className="text-warning">Practice submissions locked. {guard.owns()?'Verify the last submission before continuing.':'An unresolved submission or unavailable browser interlock prevents new orders. Check TopstepX; reconnecting does not clear this lock.'}</p>{guard.owns()&&<button type="button" className={button} disabled={busy||!marketReady} onClick={reconcile}>Verify order outcome</button>}</div>}
  {showLogin&&<AppModal title="Connect Practice execution" busy={busy} onCancel={()=>{setShowLogin(false);setError('');}}><form className="space-y-3 text-sm" onSubmit={connect} autoComplete="off">
   <p className="text-xs text-text-secondary">Authenticate directly on this device for {accountLabel} · {marketLabel}. Only verified Practice accounts are eligible. Each submission requires explicit confirmation. A new API login may affect existing API sessions. Risk and strategy panels remain advisory.</p>
   <label className="block text-xs">Topstep API username<input ref={username} type="text" className={field} required disabled={busy} autoComplete="off"/></label>
   <label className="block text-xs">API key<input ref={apiKey} type="password" className={field} required disabled={busy} autoComplete="off"/></label>
   {error&&<p role="alert" className="text-xs text-warning">{error}</p>}
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>{setShowLogin(false);setError('');}}>Cancel</button><button type="submit" className={button+' bg-accent text-accent-text'} disabled={busy||!marketReady||blocked}>{busy?'Checking…':'Connect Practice'}</button></div>
  </form></AppModal>}
  {ticket&&<AppModal title="Confirm Practice order" busy={busy} onCancel={()=>setTicket(null)}><div className="space-y-3 text-sm">
   <p className="text-text-secondary">{accountLabel} · Practice</p>
   <p><strong>{ticket.body.side===0?'Buy':'Sell'} {ticket.body.size} {marketLabel}</strong> · {({1:'Limit',2:'Market',4:'Stop market'})[ticket.body.type]}{ticket.body.type!==2?' @ '+(ticket.body.limitPrice??ticket.body.stopPrice):''}</p>
   <p className="text-xs text-text-secondary">This sends a Practice order directly from this device. No protective stop or target is attached. A fresh state check is required; confirmation expires after 15 seconds. An acknowledgment is not a fill. Personal risk and strategy rules are advisory only.</p>
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setTicket(null)}>Cancel</button><button type="button" className={button+' bg-accent text-accent-text'} disabled={busy||blocked||!marketReady} onClick={submit}>{busy?'Submitting…':'Submit Practice order'}</button></div>
  </div></AppModal>}
 </>;
}
module.exports=PracticeEntryTicket;
