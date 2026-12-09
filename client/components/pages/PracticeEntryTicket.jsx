const React=require('react');
const {useState,useRef,useEffect,useLayoutEffect}=React;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const OpenTradingPositions=require('../shared/OpenTradingPositions');
const {AppModal}=require('../shared/AppModal');
const PracticeProtectionEvidence=require('../shared/PracticeProtectionEvidence');
const {createGuardedPracticeEntry,validRecoveryRecord,safeMutationDiagnostic,secureOrigin,PRACTICE_MAX_SIZE}=require('../../utils/projectxPracticeExecution');
const {browserPracticeGuard,KEY}=require('../../utils/practiceSubmissionGuard');
const {practiceMarketReadiness}=require('../../utils/practiceMarketReadiness');
const {snapReplayPrice}=require('../../utils/backtestingReplay');
const noop=()=>{};
const field='w-full rounded border border-border bg-bg-input px-3 py-2 text-sm';
const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
function PracticeEntryTicket({accountId,contractId,accountLabel,marketLabel,instrument,spec,position,orders,ready,series,actionRef,onAvailability,refresh,accountAvailable,staleSnapshot}){
 const session=useRef(null),controller=useRef(null),scope=useRef(null),running=useRef(false);
 const username=useRef(null),apiKey=useRef(null);
 const [guard]=useState(browserPracticeGuard);
 const [,updateGuard]=useState(0);
 const [connected,setConnected]=useState(false),[showLogin,setShowLogin]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[ticket,setTicket]=useState(null),[result,setResult]=useState(''),[edit,setEdit]=useState(null),[showEvidence,setShowEvidence]=useState(false),[evidence,setEvidence]=useState(null),[reconcileDetails,setReconcileDetails]=useState(null),[flatReview,setFlatReview]=useState(false),[protectedReview,setProtectedReview]=useState(false);
 const [orderType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1);
 const [quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[presetDraft,setPresetDraft]=useState([]),[editingPresets,setEditingPresets]=useState(false);
 const secure=secureOrigin(window.location,window.isSecureContext);
 useLayoutEffect(()=>{scope.current={accountId,contractId,ready,series,instrument};},[accountId,contractId,ready,series,instrument]);
 useLayoutEffect(()=>()=>{scope.current=null;controller.current?.abort();controller.current=null;session.current=null;},[]);
 useEffect(()=>{
  const changed=e=>{if(e.key===KEY||e.key===null)updateGuard(n=>n+1);};
  window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
 },[]);
 const isReady=identity=>{const s=scope.current;return !!s&&s.accountId===identity.accountId&&s.contractId===identity.contractId&&practiceMarketReadiness(s.ready,s.series,s.instrument,s.contractId).ready;};
 const readiness=practiceMarketReadiness(ready,series,instrument,contractId),marketReady=readiness.ready,blocked=guard.blocked();
 const recovery=guard.recovery(),canRecover=blocked&&validRecoveryRecord(recovery?.record,accountId,contractId);
 const recoverable=canRecover&&ready;
 const unresolved=blocked&&recovery?.record?{action:recovery.record.command?.route??null,acknowledged:recovery.record.acknowledged===true,protectedClose:recovery.record.command?.protectedClose===true,providerResult:safeMutationDiagnostic(recovery.record.providerResult)}:null;
 const verification=unresolved?{...unresolved,details:reconcileDetails?.action===unresolved.action?reconcileDetails:null}:null;
 const flatRecoverable=unresolved?.protectedClose===true||unresolved?.action==='Order/modify'||unresolved?.action==='Position/partialCloseContract'&&unresolved.acknowledged;
 const readReady=identity=>{const s=scope.current;return !!s&&s.ready&&s.accountId===identity.accountId&&s.contractId===identity.contractId;};
 function disconnect(){
  if(running.current||guard.owns())return;
  controller.current?.abort();controller.current=null;session.current=null;setConnected(false);setBusy(false);setShowLogin(false);setTicket(null);setShowEvidence(false);setEvidence(null);setFlatReview(false);setProtectedReview(false);setReconcileDetails(null);setError('');setResult('');
 }
 async function connect(event){
  event.preventDefault();if(controller.current||running.current||!secure||!(guard.blocked()?recoverable:ready))return;
  const c=new AbortController();controller.current=c;running.current=true;setBusy(true);setError('');
  const name=username.current.value.trim(),key=apiKey.current.value.trim();
  username.current.value='';apiKey.current.value='';
  try{
   const next=await createGuardedPracticeEntry({guard,management:true,username:name,apiKey:key,accountId,contractId,secure,signal:c.signal,isReady,isReadReady:readReady});
   if(controller.current!==c||c.signal.aborted)return;
   session.current=next;setConnected(true);setShowLogin(false);
  }catch{
   if(controller.current===c){c.abort();controller.current=null;setError('Practice connection unavailable. Check credentials, account identity and browser interlock.');}
  }finally{running.current=false;if(scope.current)setBusy(false);}
 }
 const price=series?.price??0;
 const resetOrderPrice=()=>{setOrderPrice(price>0?String(snapReplayPrice(price,spec)):'');setError('');};
 const changeOrderType=type=>{setOrderType(type);setError('');if(type!=='market'&&!orderPrice)resetOrderPrice();};
 const unavailable=!connected||session.current?.recoveryOnly||!marketReady||busy||blocked||!!ticket||showEvidence||protectedReview||orders.length>0;
 async function previewAction(action){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||s.locked()||!isReady({accountId,contractId})||ticket||edit&&action.kind!=='modify')return;
  running.current=true;setBusy(true);setError('');setTicket(null);setResult('');setReconcileDetails(null);
  try{
   const next=await s.preview(action);
   if(controller.current===c&&!c.signal.aborted)setTicket(next);
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Preview unavailable. Verify the current Practice account, contract, order/position state and price. No order sent.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 const canManage=connected&&!session.current?.recoveryOnly&&marketReady&&!busy&&!blocked&&!ticket&&!edit&&!showEvidence;
 const stop=position&&orders.filter(o=>o.providerType===4&&[1,6].includes(o.providerStatus)&&!(o.fillVolume>0)&&o.direction!==position.direction&&o.quantity===position.quantity);
 const protectedCandidate=!!([1,2].includes(position?.quantity)&&orders.length===2&&orders.every(o=>o.quantity===position.quantity&&o.direction!==position.direction&&[1,6].includes(o.providerStatus)&&o.fillVolume===0)&&orders.some(o=>o.exitRole==='TP'&&o.providerType===1)&&orders.some(o=>o.exitRole==='SL'&&o.providerType===4));
 const be=!!(position&&stop?.length===1&&orders.filter(o=>o.providerType===4&&[1,6].includes(o.providerStatus)&&o.direction!==position.direction).length===1&&Number.isFinite(position.entryPrice)&&Number.isFinite(stop[0].rawPrice));
 const entryBlocked=direction=>unavailable||!!edit||(position&&(direction===position.direction?position.quantity+quantity>PRACTICE_MAX_SIZE:orderType!=='market'||quantity>position.quantity));
 const preview=direction=>{
  if(entryBlocked(direction))return;
  if(position&&direction!==position.direction){
   void previewAction({kind:quantity===position.quantity?'close':'partialClose',positionId:position.providerId,quantity});
   return;
  }
  void previewAction({kind:'place',...(position?{positionId:position.providerId}:{}),side:direction==='long'?'buy':'sell',type:orderType==='stop_market'?'stop':orderType,quantity,price:orderType==='market'?undefined:Number(orderPrice)});
 };
 const findOrder=key=>orders.find(o=>o.id===key||'provider:'+accountId+':order:'+o.providerId===key);
 const close=key=>{if(canManage&&position&&!orders.length&&(key===position.id||key==='provider:'+accountId+':position:'+position.providerId))void previewAction({kind:'close',positionId:position.providerId});};
 const cancel=key=>{const o=findOrder(key);if(canManage&&o&&[1,4].includes(o.providerType)&&[1,6].includes(o.providerStatus))void previewAction({kind:'cancel',orderId:o.providerId});};
 const modify=(key,nextPrice)=>{const o=findOrder(key);if(!canManage||!o||![1,4].includes(o.providerType)||![1,6].includes(o.providerStatus))return;if(o.fillVolume>0){setError('Cancel the unfilled remainder before changing a partially filled order.');return;}if(nextPrice!==undefined){if(Number.isFinite(nextPrice))void previewAction({kind:'modify',orderId:o.providerId,price:snapReplayPrice(nextPrice,spec)});}else setEdit({id:o.providerId,price:String(o.rawPrice)});};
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
  running.current=true;setBusy(true);setError('');setReconcileDetails(null);setResult('Submitting Practice order…');
  try{
   const at=performance.now();await s.confirmPracticeCommand(selectedTicket);
   if(controller.current===c&&!c.signal.aborted){
    const timing=Math.round(performance.now()-at)+' ms including fresh state check';
    setResult('Provider acknowledged · '+timing+'. Verifying outcome…');
    // Reconciliation is read-only. Try once automatically after a successful
    // acknowledgement; an incomplete result remains locked for manual review.
    // Never retry a mutation, including when this read fails.
    try{
     const verified=await s.reconcile();
     if(controller.current===c&&!c.signal.aborted)setReconcileDetails(s.diagnostic());
     if(controller.current===c&&!c.signal.aborted)setResult(verified.outcome&&!verified.locked?'Verified: '+verified.outcome+' · '+timing+'.':'Provider acknowledged · '+timing+'. Outcome not yet verified.');
    }catch{
     if(controller.current===c&&!c.signal.aborted)setResult('Provider acknowledged · '+timing+'. Verification unavailable; check the order outcome.');
    }
    if(controller.current===c&&!c.signal.aborted)refresh?.();
   }
  }catch{
   if(controller.current===c&&!c.signal.aborted){setResult('');setError(guard.blocked()?'Order outcome unresolved. Do not repeat it. Check TopstepX and reconcile.':'Order not submitted: confirmation expired, state changed or interlock unavailable. Review again.');}
  }finally{
   running.current=false;
   if(controller.current===c&&!c.signal.aborted){setTicket(null);setBusy(false);}
  }
 }
 async function inspectProtection(){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||!readReady({accountId,contractId}))return;
  running.current=true;setBusy(true);setError('');setEvidence(null);setShowEvidence(true);
  try{
   const next=await s.inspectProtection();
   if(controller.current===c&&!c.signal.aborted)setEvidence(next);
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Read-only evidence unavailable. No order was sent.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 async function recoverFlat(confirm=false){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||!s.canReconcile())return;
  running.current=true;setBusy(true);setError('');
  try{
   if(confirm){
    await s.confirmFlatRecovery();
    if(controller.current===c&&!c.signal.aborted){setFlatReview(false);setReconcileDetails(null);setResult('Flat state verified after external close. Previous action not attributed. '+(s.recoveryOnly?'Disconnect and reconnect before new orders.':''));refresh?.();}
   }else{await s.reviewFlatRecovery();if(controller.current===c&&!c.signal.aborted)setFlatReview(true);}
  }catch{if(controller.current===c&&!c.signal.aborted){setFlatReview(false);setError('Flat recovery unavailable. Check the original Practice contract in TopstepX; no order was sent.');}}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 async function reconcile(){
  const s=session.current,c=controller.current;
  if(!s||!c||running.current||!s.canReconcile())return;
  running.current=true;setBusy(true);setError('');
  try{
   const r=await s.reconcile();
   if(controller.current===c&&!c.signal.aborted)setReconcileDetails(s.diagnostic());
   if(controller.current===c&&!c.signal.aborted){setResult(r.outcome&&!r.locked?'Verified: '+r.outcome+(s.recoveryOnly?'. Disconnect and reconnect before new orders.':'.'):'Outcome not yet verified. Check TopstepX; no retry was sent.');if(r.outcome&&!r.locked)refresh?.();}
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Reconciliation unavailable. Check TopstepX; do not repeat the order.');}
  finally{running.current=false;if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 const clamp=v=>Math.max(1,Math.min(PRACTICE_MAX_SIZE,v));
 const savePresets=()=>{const values=presetDraft.map(Number);if(values.length!==5||values.some(v=>!Number.isSafeInteger(v)||v<1||v>PRACTICE_MAX_SIZE)){setError('Presets must be whole numbers from 1 to '+PRACTICE_MAX_SIZE+'.');return;}setQuantityPresets(values);setEditingPresets(false);setError('');};
 return <>
  <div className="flex items-center justify-between gap-2 text-xs px-1">
   <span className="text-text-secondary">{connected?'Practice execution connected':'Practice device execution'}</span>
   {connected?<button type="button" className={button} disabled={busy||guard.owns()} onClick={disconnect}>Disconnect</button>:<button type="button" className={button} disabled={!secure||busy||!(blocked?recoverable:ready)} onClick={()=>{setError('');setShowLogin(true);}} >{canRecover?'Recover session':'Connect'}</button>}
  </div>
  {!connected&&!busy&&!blocked&&!ready&&<p role="status" className="text-xs text-text-secondary">Connect unavailable · waiting for synchronized account data.</p>}
  <TradingOrderPanel readOnly={!connected} marketLabel={marketLabel} orderType={orderType} orderPrice={orderPrice} spec={spec} quantity={quantity} quantityPresets={quantityPresets} presetDraft={presetDraft} editingPresets={editingPresets} currentPrice={price} historicalLoading={!marketReady} compactPositions position={position} blocked={entryBlocked} closeDisabled={!canManage||orders.length>0} displayCloseDisabled={!canManage||orders.length>0} breakevenDisabled={!canManage} breakevenAvailable={be&&canManage} changeOrderType={changeOrderType} setOrderPrice={setOrderPrice} setError={setError} resetOrderPrice={resetOrderPrice} adjustQuantity={delta=>setQuantity(v=>clamp(v+delta))} setQuantity={v=>setQuantity(clamp(v))} setPresetDraft={setPresetDraft} setEditingPresets={setEditingPresets} savePresets={savePresets} openPosition={preview} closeFromChart={close} moveToBreakeven={breakeven} error={!showLogin?error:''} additionalDraftError={()=>quantity>PRACTICE_MAX_SIZE?'Practice quantity limit':''}/>
  {connected&&!marketReady&&<p role="status" className="text-xs text-warning">Practice entry paused · {readiness.reason}</p>}
  {connected&&protectedCandidate&&<button type="button" className={button} disabled={!canManage} onClick={()=>setProtectedReview(position.quantity===2?'reduce':'close')}>{position.quantity===2?'Test native protected scale out':'Test native protected close'}</button>}
  {connected&&protectedCandidate&&position.quantity===1&&<button type="button" className={button} disabled={!canManage} onClick={()=>setProtectedReview('add')}>Test native protected scale in</button>}
  {protectedReview&&<AppModal title={protectedReview==='add'?'Practice native protected scale-in test':protectedReview==='reduce'?'Practice native protected scale-out test':'Practice native protected close test'} onCancel={()=>setProtectedReview(false)}><div className="space-y-3 text-sm"><p>Use only a {protectedReview==='reduce'?'two-contract':'one-contract'} Practice position with native Position Brackets created in TopstepX. Verify there are no other orders or positions anywhere in this Practice account. {protectedReview==='add'?'This adds one contract in the existing direction. Verify two contracts and both original exits resized to two at unchanged prices. If protection is wrong, close in TopstepX and remove residual orders.':protectedReview==='reduce'?'The API does not document automatic bracket resizing. Verify the remaining position and both exits have quantity one and unchanged exit prices. If protection is wrong, close the remaining position in TopstepX and remove residual orders.':'If the close leaves an order behind, immediately cancel it in TopstepX and check the account is flat.'} No cancellation or retry will be sent by RR.</p><div className="flex justify-end gap-2"><button className={button} onClick={()=>setProtectedReview(false)}>Cancel</button><button className={button} disabled={!canManage||!protectedCandidate||position.quantity!==(protectedReview==='reduce'?2:1)} onClick={()=>{const reduce=protectedReview==='reduce',add=protectedReview==='add';setProtectedReview(false);void previewAction({kind:add?'protectedAdd':reduce?'protectedReduce':'protectedClose',positionId:position.providerId,nativeBracketConfirmed:true,...(reduce||add?{quantity:1}:{})});}}>I verified native brackets · Review {protectedReview==='add'?'scale in':protectedReview==='reduce'?'scale out':'close'}</button></div></div></AppModal>}
  {connected&&(position||orders.length>0)&&<p className="text-xs text-text-secondary">With no working orders, use the same-side ticket to add contracts or an opposite-side market order to reduce or close. Existing stop and target orders can be edited or cancelled. Ordinary position size changes with working orders remain unavailable; separately confirmed native protected-close, scale-out and scale-in tests are available for eligible one- or two-contract Practice positions.</p>}
  <OpenTradingPositions positions={position?[{...position,closeDisabled:!canManage||orders.length>0}]:[]} orders={orders.map(o=>({...o,cancelDisabled:!canManage||![1,4].includes(o.providerType)||![1,6].includes(o.providerStatus)}))} readOnly manageProvider={connected} onClose={(_market,id)=>close(id)} onCancel={(_market,id)=>cancel(id)} onModify={(_market,id)=>modify(id)} available={accountAvailable} staleSnapshot={staleSnapshot} compactMarkDetails liveMarks/>
  {edit&&<AppModal title="Modify Practice order" onCancel={()=>setEdit(null)}><form className="space-y-3 text-sm" onSubmit={e=>{e.preventDefault();const action={kind:'modify',orderId:edit.id,price:Number(edit.price)};setEdit(null);void previewAction(action);}}><label className="block text-xs">New order price<input type="number" step={spec.tickSize} required value={edit.price} onChange={e=>setEdit(old=>({...old,price:e.target.value}))} className={field}/></label><div className="flex justify-end gap-2"><button type="button" className={button} onClick={()=>setEdit(null)}>Cancel</button><button type="submit" className={button} disabled={!marketReady||blocked}>Review change</button></div></form></AppModal>}
  {connected&&<button type="button" className={button} disabled={busy||!ready||!!ticket||!!edit||showEvidence} onClick={inspectProtection}>Inspect provider order evidence</button>}
  {showEvidence&&<AppModal title="Practice · read-only order evidence" busy={busy} onCancel={()=>setShowEvidence(false)}><div className="space-y-3 text-sm">
   <p className="text-xs text-text-secondary">{marketLabel} · Practice · read-only. No new login or order transmission.</p>
   {evidence?<PracticeProtectionEvidence evidence={evidence}/>:<p role="status">{busy?'Reading provider state…':error||'Evidence unavailable.'}</p>}
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy||!ready} onClick={inspectProtection}>Refresh evidence</button><button type="button" className={button} disabled={busy} onClick={()=>setShowEvidence(false)}>Close</button></div>
  </div></AppModal>}
  {result&&<p role="status" className="text-xs text-text-secondary">{result}</p>}
  {blocked&&<div role="status" className="rounded border border-border p-2 text-xs space-y-2"><p className="text-warning">Practice submissions locked. {guard.owns()?'Verify the last submission before continuing.':canRecover?'Reconnect to verify the previous submission; no order will be resent.':'An unresolved submission or unavailable browser interlock prevents new orders. Select the original Practice account and contract. Check TopstepX if recovery evidence is unavailable.'}</p>{guard.owns()&&connected&&<button type="button" className={button} disabled={busy||!ready} onClick={reconcile}>Verify order outcome</button>}{verification&&<p>Current unresolved action: {verification.action} · {verification.acknowledged?'acknowledged':'not acknowledged'}</p>}{verification?.providerResult&&<div className="space-y-1"><p>Provider response: {verification.providerResult.kind} · HTTP {verification.providerResult.httpStatus??'unknown'} · code {verification.providerResult.errorCode??'unknown'}</p><p>Message categories: {verification.providerResult.messageTags.join(', ')||'none'}</p></div>}{verification?.details&&<div className="space-y-1"><p>{reconcileDetails.action} · {reconcileDetails.acknowledged?'acknowledged':'not acknowledged'} · quantity {reconcileDetails.previousQuantity} → {reconcileDetails.currentQuantity}</p><p>Position ID: {String(reconcileDetails.positionIdentityMatches)} · Average price: {String(reconcileDetails.averagePriceMatches)} · Side: {String(reconcileDetails.sideMatches)}</p></div>}{verification&&<button type="button" className="underline" onClick={()=>navigator.clipboard.writeText(JSON.stringify(verification,null,2)).catch(()=>{})}>Copy verification details</button>}{guard.owns()&&connected&&flatRecoverable&&<button type="button" className={button} disabled={busy||!ready} onClick={()=>recoverFlat()}>Recover after closing in TopstepX</button>}</div>}
  {flatReview&&<AppModal title="Recover verified flat Practice contract" busy={busy} onCancel={()=>setFlatReview(false)}><div className="space-y-3 text-sm"><p>The original Practice contract has no open position or working orders in the direct provider snapshot. This does not prove the previous action; it permits retiring the unresolved record after independently closing in TopstepX. For modifications and protected-close tests, original orders must also be verified terminal. No order will be sent.</p><div className="flex justify-end gap-2"><button className={button} disabled={busy} onClick={()=>setFlatReview(false)}>Cancel</button><button className={button} disabled={busy} onClick={()=>recoverFlat(true)}>Confirm flat recovery</button></div></div></AppModal>}
  {showLogin&&<AppModal title="Connect Practice execution" busy={busy} onCancel={()=>{setShowLogin(false);setError('');}}><form className="space-y-3 text-sm" onSubmit={connect} autoComplete="off">
   <p className="text-xs text-text-secondary">Authenticate directly on this device for {accountLabel} · {marketLabel}. Only verified Practice accounts are eligible. Each submission requires explicit confirmation. A new API login may affect existing API sessions. Risk and strategy panels remain advisory.</p>
   <label className="block text-xs">Topstep API username<input ref={username} type="text" className={field} required disabled={busy} autoComplete="off"/></label>
   <label className="block text-xs">API key<input ref={apiKey} type="password" className={field} required disabled={busy} autoComplete="off"/></label>
   {error&&<p role="alert" className="text-xs text-warning">{error}</p>}
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>{setShowLogin(false);setError('');}}>Cancel</button><button type="submit" className={button+' bg-accent text-accent-text'} disabled={busy||!(blocked?recoverable:ready)}>{busy?'Checking…':canRecover?'Connect for recovery':'Connect Practice'}</button></div>
  </form></AppModal>}
  {ticket&&<AppModal title="Confirm Practice order" busy={busy} onCancel={()=>setTicket(null)}><div className="space-y-3 text-sm">
   <p className="text-text-secondary">{accountLabel} · Practice</p>
   <p><strong>{ticket.route==='Order/place'?(ticket.protectedClose?'Test protected scale in · ':'')+(ticket.body.side===0?'Buy ':'Sell ')+ticket.body.size+' '+marketLabel:ticket.route==='Order/cancel'?'Cancel order #'+ticket.body.orderId:ticket.route==='Order/modify'?'Modify order #'+ticket.body.orderId+' to '+(ticket.body.limitPrice??ticket.body.stopPrice):ticket.route==='Position/partialCloseContract'?(ticket.protectedClose?'Test protected scale out · ':'Reduce ')+marketLabel+' position by '+ticket.body.size+' contracts':(ticket.protectedClose?'Test protected close · ':'Close ')+marketLabel+' position'}</strong>{ticket.route==='Order/place'&&<> · {({1:'Limit',2:'Market',4:'Stop market'})[ticket.body.type]}{ticket.body.type!==2?' @ '+(ticket.body.limitPrice??ticket.body.stopPrice):''}</>}</p>
   <p className="text-xs text-text-secondary">This sends a Practice action directly from this device. {ticket.protectedClose?(ticket.route==='Order/place'?'Practice test: one same-direction market entry only. Verify two contracts and both original protection orders resized to two at unchanged prices. If protection is wrong, close in TopstepX and remove residual orders. ':ticket.route==='Position/partialCloseContract'?'Practice test: one partial close request only. Verify one remaining contract and both original protection orders resized to one at unchanged prices. If protection is wrong, close in TopstepX and remove residual orders. ':'Practice test: one full close request only. Verify flat with both original orders cancelled in TopstepX. If orders remain, manually cancel them there immediately. '):ticket.route==='Order/place'?'No explicit protection requested; provider account settings may still apply. ':ticket.route==='Order/cancel'?'Cancelling an order may also cancel linked orders and leave a position unprotected. ':''}A fresh state check is required; confirmation expires after 15 seconds. An acknowledgment is not a fill. Personal risk and strategy rules are advisory only.</p>
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setTicket(null)}>Cancel</button><button type="button" className={button+' bg-accent text-accent-text'} disabled={busy||blocked||!marketReady} onClick={submit}>{busy?'Submitting…':'Confirm Practice action'}</button></div>
  </div></AppModal>}
 </>;
}
module.exports=PracticeEntryTicket;
