const React=require('react');
const {useState,useRef,useEffect,useLayoutEffect}=React;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const {AppModal}=require('../shared/AppModal');
const {createGuardedPracticeEntry,validRecoveryRecord,secureOrigin,PRACTICE_MAX_SIZE}=require('../../utils/projectxPracticeExecution');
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
function PracticeEntryTicket({accountId,contractId,accountLabel,marketLabel,instrument,spec,position,orders,ready,series,actionRef,onAvailability,refresh,accountAvailable,staleSnapshot}){
 const session=useRef(null),controller=useRef(null),scope=useRef(null),running=useRef(false);
 const username=useRef(null),apiKey=useRef(null);
 const [guard]=useState(browserPracticeGuard);
 const [,updateGuard]=useState(0);
 const [connected,setConnected]=useState(false),[showLogin,setShowLogin]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[ticket,setTicket]=useState(null),[result,setResult]=useState(''),[edit,setEdit]=useState(null);
 const [orderType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1);
 const [nativeBracket,setNativeBracket]=useState(false),[stopTicks,setStopTicks]=useState(''),[targetTicks,setTargetTicks]=useState('');
 const [quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[presetDraft,setPresetDraft]=useState([]),[editingPresets,setEditingPresets]=useState(false);
 const secure=secureOrigin(window.location,window.isSecureContext);
 useLayoutEffect(()=>{scope.current={accountId,contractId,ready,series,instrument};},[accountId,contractId,ready,series,instrument]);
 useLayoutEffect(()=>()=>{scope.current=null;controller.current?.abort();controller.current=null;session.current=null;},[]);
 useEffect(()=>{
  const changed=e=>{if(e.key===KEY||e.key===null)updateGuard(n=>n+1);};
  window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
 },[]);
 const isReady=identity=>{const s=scope.current;return !!s&&s.accountId===identity.accountId&&s.contractId===identity.contractId&&(session.current?.recoveryOnly?s.ready:fresh(s.ready,s.series,s.instrument));};
 const marketReady=fresh(ready,series,instrument),blocked=guard.blocked();
 const recovery=guard.recovery(),canRecover=blocked&&validRecoveryRecord(recovery?.record,accountId,contractId);
 const recoverable=canRecover&&ready;
 function disconnect(){
  if(running.current||guard.owns())return;
  controller.current?.abort();controller.current=null;session.current=null;setConnected(false);setBusy(false);setShowLogin(false);setTicket(null);setError('');setResult('');
 }
 async function connect(event){
  event.preventDefault();if(controller.current||running.current||!secure||!(guard.blocked()?recoverable:marketReady))return;
  const c=new AbortController();controller.current=c;running.current=true;setBusy(true);setError('');
  const name=username.current.value.trim(),key=apiKey.current.value.trim();
  username.current.value='';apiKey.current.value='';
  try{
   const recoveryLogin=guard.blocked();
   const readyForSession=recoveryLogin?identity=>{const s=scope.current;return !!s&&s.accountId===identity.accountId&&s.contractId===identity.contractId&&s.ready;}:isReady;
   const next=await createGuardedPracticeEntry({guard,management:true,username:name,apiKey:key,accountId,contractId,secure,signal:c.signal,isReady:readyForSession});
   if(controller.current!==c||c.signal.aborted)return;
   session.current=next;setConnected(true);setShowLogin(false);
  }catch{
   if(controller.current===c){c.abort();controller.current=null;setError('Practice connection unavailable. Check credentials, account identity, browser interlock and live market state.');}
  }finally{running.current=false;if(scope.current)setBusy(false);}
 }
 const price=series?.price??0;
 const resetOrderPrice=()=>{setOrderPrice(price>0?String(snapReplayPrice(price,spec)):'');setError('');};
 const changeOrderType=type=>{setOrderType(type);setError('');if(type!=='market'&&!orderPrice)resetOrderPrice();};
 const unavailable=!connected||session.current?.recoveryOnly||!marketReady||busy||blocked||!!ticket||!!position||orders.length>0;
 async function previewAction(action){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||s.locked()||!isReady({accountId,contractId})||ticket||edit&&action.kind!=='modify')return;
  running.current=true;setBusy(true);setError('');setTicket(null);setResult('');
  try{
   const next=await s.preview(action);
   if(controller.current===c&&!c.signal.aborted)setTicket(next);
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Preview unavailable. Verify the current Practice account, contract, order/position state and price. No order sent.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 const canManage=connected&&!session.current?.recoveryOnly&&marketReady&&!busy&&!blocked&&!ticket&&!edit;
 const stop=position&&orders.filter(o=>o.providerType===4&&[1,6].includes(o.providerStatus)&&o.direction!==position.direction&&o.quantity===position.quantity);
 const be=!!(position&&stop?.length===1&&orders.filter(o=>o.providerType===4&&[1,6].includes(o.providerStatus)&&o.direction!==position.direction).length===1&&Number.isFinite(position.entryPrice)&&Number.isFinite(stop[0].rawPrice));
 const validBracket=!nativeBracket||[stopTicks,targetTicks].every(v=>Number.isSafeInteger(Number(v))&&Number(v)>=1&&Number(v)<=100000);
 const preview=direction=>{if(!position&&!orders.length&&validBracket)void previewAction({kind:'place',side:direction==='long'?'buy':'sell',type:orderType==='stop_market'?'stop':orderType,quantity,price:orderType==='market'?undefined:Number(orderPrice),...(nativeBracket?{brackets:{mode:'auto-oco',stopTicks:Number(stopTicks),targetTicks:Number(targetTicks)}}:{})});};
 const findOrder=key=>orders.find(o=>o.id===key||'provider:'+accountId+':order:'+o.providerId===key);
 const close=key=>{if(canManage&&position&&!orders.length&&(key===position.id||key==='provider:'+accountId+':position:'+position.providerId))void previewAction({kind:'close',positionId:position.providerId});};
 const cancel=key=>{const o=findOrder(key);if(canManage&&o&&[1,4].includes(o.providerType)&&[1,6].includes(o.providerStatus))void previewAction({kind:'cancel',orderId:o.providerId});};
 const modify=(key,nextPrice)=>{const o=findOrder(key);if(!canManage||!o||![1,4].includes(o.providerType)||![1,6].includes(o.providerStatus))return;if(nextPrice!==undefined){if(Number.isFinite(nextPrice))void previewAction({kind:'modify',orderId:o.providerId,price:snapReplayPrice(nextPrice,spec)});}else setEdit({id:o.providerId,price:String(o.rawPrice)});};
 const breakeven=()=>{if(canManage&&be)void previewAction({kind:'breakeven',orderId:stop[0].providerId,positionId:position.providerId,marketPrice:price});};
 useLayoutEffect(()=>{
  if(!actionRef)return;
  const actions={contractId,accountId,modify,cancel,close};
  actionRef.current=actions;
  return()=>{if(actionRef.current===actions)actionRef.current=null;};
 });
 useLayoutEffect(()=>{onAvailability?.(canManage);return()=>onAvailability?.(false);},[canManage,onAvailability]);
 async function submit(){
  const s=session.current,c=controller.current,selectedTicket=ticket;
  if(!s||!c||!selectedTicket||running.current||s.locked()||!isReady({accountId,contractId}))return;
  running.current=true;setBusy(true);setError('');setResult('Submitting Practice order…');
  try{
   const at=performance.now();await s.confirmPracticeCommand(selectedTicket);
   if(controller.current===c&&!c.signal.aborted){setResult('Provider acknowledged · '+Math.round(performance.now()-at)+' ms including fresh state check. Outcome not yet verified.');refresh?.();}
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
   if(controller.current===c&&!c.signal.aborted){setResult(r.outcome&&!r.locked?'Verified: '+r.outcome+(s.recoveryOnly?'. Disconnect and reconnect before new orders.':'.'):'Outcome not yet verified. Check TopstepX; no retry was sent.');if(r.outcome&&!r.locked)refresh?.();}
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Reconciliation unavailable. Check TopstepX; do not repeat the order.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 const clamp=v=>Math.max(1,Math.min(PRACTICE_MAX_SIZE,v));
 const savePresets=()=>{const values=presetDraft.map(Number);if(values.length!==5||values.some(v=>!Number.isSafeInteger(v)||v<1||v>PRACTICE_MAX_SIZE)){setError('Presets must be whole numbers from 1 to '+PRACTICE_MAX_SIZE+'.');return;}setQuantityPresets(values);setEditingPresets(false);setError('');};
 return <>
  <div className="flex items-center justify-between gap-2 text-xs px-1">
   <span className="text-text-secondary">{connected?'Practice execution connected':'Practice device execution'}</span>
   {connected?<button type="button" className={button} disabled={busy||guard.owns()} onClick={disconnect}>Disconnect</button>:<button type="button" className={button} disabled={!secure||busy||!(blocked?recoverable:marketReady)} onClick={()=>{setError('');setShowLogin(true);}} >{canRecover?'Recover session':'Connect'}</button>}
  </div>
  <TradingOrderPanel readOnly={!connected} marketLabel={marketLabel} orderType={orderType} orderPrice={orderPrice} spec={spec} quantity={quantity} quantityPresets={quantityPresets} presetDraft={presetDraft} editingPresets={editingPresets} currentPrice={price} historicalLoading={!marketReady} compactPositions position={position} blocked={()=>unavailable||!!edit||!validBracket} closeDisabled={!canManage||orders.length>0} displayCloseDisabled={!canManage||orders.length>0} breakevenDisabled={!canManage} breakevenAvailable={be&&canManage} changeOrderType={changeOrderType} setOrderPrice={setOrderPrice} setError={setError} resetOrderPrice={resetOrderPrice} adjustQuantity={delta=>setQuantity(v=>clamp(v+delta))} setQuantity={v=>setQuantity(clamp(v))} setPresetDraft={setPresetDraft} setEditingPresets={setEditingPresets} savePresets={savePresets} openPosition={preview} closeFromChart={close} moveToBreakeven={breakeven} error={!showLogin?error:''} additionalDraftError={()=>quantity>PRACTICE_MAX_SIZE?'Practice quantity limit':''}/>
  {connected&&!position&&!orders.length&&<div className="rounded border border-border bg-bg-surface p-3 text-xs space-y-2"><label className="flex items-center gap-2"><input type="checkbox" checked={nativeBracket} disabled={busy||blocked||!!ticket} onChange={e=>setNativeBracket(e.target.checked)}/>Attach native Auto OCO SL / TP</label>{nativeBracket&&<><p className="text-text-secondary">Enable Auto OCO Brackets for this Practice account in TopstepX first. Distances are measured in ticks from entry.</p><div className="grid grid-cols-2 gap-2"><label>Stop loss (ticks)<input className={field} type="number" min="1" max="100000" step="1" value={stopTicks} onChange={e=>setStopTicks(e.target.value)}/></label><label>Take profit (ticks)<input className={field} type="number" min="1" max="100000" step="1" value={targetTicks} onChange={e=>setTargetTicks(e.target.value)}/></label></div></>}</div>}
  {connected&&!marketReady&&<p role="status" className="text-xs text-warning">Practice entry paused · waiting for fresh market/account data and regular trading hours.</p>}
  {connected&&(position||orders.length>0)&&<p className="text-xs text-text-secondary">New entries require a flat selected contract. Cancel working orders before closing a position. Existing stop and target orders can be edited or cancelled.</p>}
  <OpenTradingPositions positions={position?[{...position,closeDisabled:!canManage||orders.length>0}]:[]} orders={orders.map(o=>({...o,cancelDisabled:!canManage||![1,4].includes(o.providerType)||![1,6].includes(o.providerStatus)}))} readOnly manageProvider={connected} onClose={(_market,id)=>close(id)} onCancel={(_market,id)=>cancel(id)} onModify={(_market,id)=>modify(id)} available={accountAvailable} staleSnapshot={staleSnapshot} compactMarkDetails liveMarks/>
  {edit&&<AppModal title="Modify Practice order" onCancel={()=>setEdit(null)}><form className="space-y-3 text-sm" onSubmit={e=>{e.preventDefault();const action={kind:'modify',orderId:edit.id,price:Number(edit.price)};setEdit(null);void previewAction(action);}}><label className="block text-xs">New order price<input type="number" step={spec.tickSize} required value={edit.price} onChange={e=>setEdit(old=>({...old,price:e.target.value}))} className={field}/></label><div className="flex justify-end gap-2"><button type="button" className={button} onClick={()=>setEdit(null)}>Cancel</button><button type="submit" className={button} disabled={!marketReady||blocked}>Review change</button></div></form></AppModal>}
  {result&&<p role="status" className="text-xs text-text-secondary">{result}</p>}
  {blocked&&<div role="status" className="rounded border border-border p-2 text-xs space-y-2"><p className="text-warning">Practice submissions locked. {guard.owns()?'Verify the last submission before continuing.':canRecover?'Reconnect to verify the previous submission; no order will be resent.':'An unresolved submission or unavailable browser interlock prevents new orders. Select the original Practice account and contract. Check TopstepX if recovery evidence is unavailable.'}</p>{guard.owns()&&connected&&<button type="button" className={button} disabled={busy||!(session.current?.recoveryOnly?ready:marketReady)} onClick={reconcile}>Verify order outcome</button>}</div>}
  {showLogin&&<AppModal title="Connect Practice execution" busy={busy} onCancel={()=>{setShowLogin(false);setError('');}}><form className="space-y-3 text-sm" onSubmit={connect} autoComplete="off">
   <p className="text-xs text-text-secondary">Authenticate directly on this device for {accountLabel} · {marketLabel}. Only verified Practice accounts are eligible. Each submission requires explicit confirmation. A new API login may affect existing API sessions. Risk and strategy panels remain advisory.</p>
   <label className="block text-xs">Topstep API username<input ref={username} type="text" className={field} required disabled={busy} autoComplete="off"/></label>
   <label className="block text-xs">API key<input ref={apiKey} type="password" className={field} required disabled={busy} autoComplete="off"/></label>
   {error&&<p role="alert" className="text-xs text-warning">{error}</p>}
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>{setShowLogin(false);setError('');}}>Cancel</button><button type="submit" className={button+' bg-accent text-accent-text'} disabled={busy||!(blocked?recoverable:marketReady)}>{busy?'Checking…':canRecover?'Connect for recovery':'Connect Practice'}</button></div>
  </form></AppModal>}
  {ticket&&<AppModal title="Confirm Practice order" busy={busy} onCancel={()=>setTicket(null)}><div className="space-y-3 text-sm">
   <p className="text-text-secondary">{accountLabel} · Practice</p>
   <p><strong>{ticket.route==='Order/place'?(ticket.body.side===0?'Buy ':'Sell ')+ticket.body.size+' '+marketLabel:ticket.route==='Order/cancel'?'Cancel order #'+ticket.body.orderId:ticket.route==='Order/modify'?'Modify order #'+ticket.body.orderId+' to '+(ticket.body.limitPrice??ticket.body.stopPrice):'Close '+marketLabel+' position'}</strong>{ticket.route==='Order/place'&&<> · {({1:'Limit',2:'Market',4:'Stop market'})[ticket.body.type]}{ticket.body.type!==2?' @ '+(ticket.body.limitPrice??ticket.body.stopPrice):''}</>}</p>
   <p className="text-xs text-text-secondary">This sends a Practice action directly from this device. {ticket.route==='Order/place'?(ticket.body.stopLossBracket?'Native Auto OCO requested: stop '+ticket.body.stopLossBracket.ticks+' ticks · target '+ticket.body.takeProfitBracket.ticks+' ticks. ':'No explicit protection requested; provider account settings may still apply. '):ticket.route==='Order/cancel'?'Cancelling a protective order may leave a position unprotected. ':''}A fresh state check is required; confirmation expires after 15 seconds. An acknowledgment is not a fill. Personal risk and strategy rules are advisory only.</p>
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setTicket(null)}>Cancel</button><button type="button" className={button+' bg-accent text-accent-text'} disabled={busy||blocked||!marketReady} onClick={submit}>{busy?'Submitting…':'Confirm Practice action'}</button></div>
  </div></AppModal>}
 </>;
}
module.exports=PracticeEntryTicket;
