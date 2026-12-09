const React=require('react');
const {useState,useRef,useEffect,useLayoutEffect}=React;
const TradingOrderPanel=require('../shared/TradingOrderPanel');
const {AppModal}=require('../shared/AppModal');
const {createPracticeDevicePreview,secureOrigin,PRACTICE_MAX_SIZE}=require('../../utils/projectxPracticeExecution');
const {snapReplayPrice}=require('../../utils/backtestingReplay');
const noop=()=>{};
const field='w-full rounded border border-border bg-bg-input px-3 py-2 text-sm';
const button='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
const fresh=(ready,series)=>ready&&series?.status==='Connected'&&Number.isFinite(series.receivedAt)&&Date.now()>=series.receivedAt&&Date.now()-series.receivedAt<15000&&Number.isFinite(series.price)&&series.price>0;

// The host keys this component by connection, provider account and exact
// delivery and removes it on lock, disconnect or leaving Live. Credentials
// and the restricted preview session are never stored outside this component.
function PracticeEntryTicket({accountId,contractId,marketLabel,spec,position,orders,ready,series}){
 const session=useRef(null),controller=useRef(null),scope=useRef(null);
 const username=useRef(null),apiKey=useRef(null);
 const [connected,setConnected]=useState(false),[showLogin,setShowLogin]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[ticket,setTicket]=useState(null);
 const [orderType,setOrderType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1);
 const [quantityPresets,setQuantityPresets]=useState([1,2,3,5,10]),[presetDraft,setPresetDraft]=useState([]),[editingPresets,setEditingPresets]=useState(false);
 const secure=secureOrigin(window.location,window.isSecureContext);
 useLayoutEffect(()=>{scope.current={accountId,contractId,ready,series};},[accountId,contractId,ready,series]);
 useLayoutEffect(()=>()=>{scope.current=null;controller.current?.abort();controller.current=null;session.current=null;},[]);
 const isReady=identity=>{const s=scope.current;return !!s&&s.accountId===identity.accountId&&s.contractId===identity.contractId&&fresh(s.ready,s.series);};
 const marketReady=fresh(ready,series);
 function disconnect(){
  controller.current?.abort();controller.current=null;session.current=null;setConnected(false);setBusy(false);setShowLogin(false);setTicket(null);setError('');
 }
 async function connect(event){
  event.preventDefault();if(controller.current||!secure||!marketReady)return;
  const c=new AbortController();controller.current=c;setBusy(true);setError('');
  const name=username.current.value.trim(),key=apiKey.current.value.trim();
  username.current.value='';apiKey.current.value='';
  try{
   const next=await createPracticeDevicePreview({username:name,apiKey:key,accountId,contractId,secure,signal:c.signal,isReady});
   if(controller.current!==c||c.signal.aborted)return;
   session.current=next;setConnected(true);setShowLogin(false);
  }catch{
   if(controller.current===c){c.abort();controller.current=null;setError('Practice preview unavailable. Check credentials, account identity and live market state.');}
  }finally{if(controller.current===c||controller.current===null&&!c.signal.aborted)setBusy(false);else if(controller.current===null&&c.signal.aborted&&scope.current)setBusy(false);}
 }
 const price=series?.price??0;
 const resetOrderPrice=()=>{setOrderPrice(price>0?String(snapReplayPrice(price,spec)):'');setError('');};
 const changeOrderType=type=>{setOrderType(type);setError('');if(type!=='market'&&!orderPrice)resetOrderPrice();};
 const unavailable=!connected||!marketReady||busy||!!position||orders.length>0;
 async function preview(direction){
  const s=session.current,c=controller.current;
  if(!s||!c||s.locked()||!isReady({accountId,contractId})||position||orders.length)return;
  setBusy(true);setError('');setTicket(null);
  try{
   const next=await s.preview({kind:'place',side:direction==='long'?'buy':'sell',type:orderType==='stop_market'?'stop':orderType,quantity,price:orderType==='market'?undefined:Number(orderPrice)});
   if(controller.current===c&&!c.signal.aborted)setTicket(next);
  }catch{if(controller.current===c&&!c.signal.aborted)setError('Preview unavailable. Verify the current Practice account, contract, working orders and tick-aligned price. No order sent.');}
  finally{if(controller.current===c&&!c.signal.aborted)setBusy(false);}
 }
 const clamp=v=>Math.max(1,Math.min(PRACTICE_MAX_SIZE,v));
 const savePresets=()=>{const values=presetDraft.map(Number);if(values.length!==5||values.some(v=>!Number.isSafeInteger(v)||v<1||v>PRACTICE_MAX_SIZE)){setError('Presets must be whole numbers from 1 to '+PRACTICE_MAX_SIZE+'.');return;}setQuantityPresets(values);setEditingPresets(false);setError('');};
 return <>
  <div className="flex items-center justify-between gap-2 text-xs px-1">
   <span className="text-text-secondary">{connected?'Practice preview connected':'Practice device preview'}</span>
   {connected?<button type="button" className={button} onClick={disconnect}>Disconnect</button>:<button type="button" className={button} disabled={!secure||!marketReady||busy} onClick={()=>{setError('');setShowLogin(true);}}>Connect</button>}
  </div>
  <TradingOrderPanel readOnly={!connected} previewOnly={connected} marketLabel={marketLabel} orderType={orderType} orderPrice={orderPrice} spec={spec} quantity={quantity} quantityPresets={quantityPresets} presetDraft={presetDraft} editingPresets={editingPresets} currentPrice={price} historicalLoading={!marketReady} compactPositions position={position} blocked={()=>unavailable} closeDisabled changeOrderType={changeOrderType} setOrderPrice={setOrderPrice} setError={setError} resetOrderPrice={resetOrderPrice} adjustQuantity={delta=>setQuantity(v=>clamp(v+delta))} setQuantity={v=>setQuantity(clamp(v))} setPresetDraft={setPresetDraft} setEditingPresets={setEditingPresets} savePresets={savePresets} openPosition={preview} closeFromChart={noop} moveToBreakeven={noop} error={!showLogin?error:''} additionalDraftError={()=>quantity>PRACTICE_MAX_SIZE?'Practice quantity limit':''}/>
  {connected&&!marketReady&&<p role="status" className="text-xs text-warning">Preview paused · waiting for fresh market and account data.</p>}
  {connected&&(position||orders.length>0)&&<p className="text-xs text-text-secondary">First Practice entry preview requires a flat selected contract with no working orders.</p>}
  {showLogin&&<AppModal title="Connect Practice preview" busy={busy} onCancel={()=>{setShowLogin(false);setError('');}}><form className="space-y-3 text-sm" onSubmit={connect} autoComplete="off">
   <p className="text-xs text-text-secondary">Authenticate directly on this device for the selected account and {marketLabel}. Only verified Practice accounts can preview. No orders can be sent. A new login may affect the existing API session.</p>
   <label className="block text-xs">Topstep API username<input ref={username} type="text" className={field} required disabled={busy} autoComplete="off"/></label>
   <label className="block text-xs">API key<input ref={apiKey} type="password" className={field} required disabled={busy} autoComplete="off"/></label>
   {error&&<p role="alert" className="text-xs text-warning">{error}</p>}
   <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={()=>{setShowLogin(false);setError('');}}>Cancel</button><button type="submit" className={button+' bg-accent text-accent-text'} disabled={busy||!marketReady}>{busy?'Checking…':'Connect preview'}</button></div>
  </form></AppModal>}
  {ticket&&<AppModal title="Practice order preview" onCancel={()=>setTicket(null)}><div className="space-y-3 text-sm">
   <p><strong>{ticket.body.side===0?'Buy':'Sell'} {ticket.body.size} {marketLabel}</strong> · {({1:'Limit',2:'Market',4:'Stop market'})[ticket.body.type]}{ticket.body.type!==2?' @ '+(ticket.body.limitPrice??ticket.body.stopPrice):''}</p>
   <p className="text-xs text-text-secondary">The direct provider state and order parameters were validated. This preview does not submit or reserve an order. Actual transmission remains disabled.</p>
   <div className="flex justify-end"><button type="button" className={button} onClick={()=>setTicket(null)}>Close preview</button></div>
  </div></AppModal>}
 </>;
}
module.exports=PracticeEntryTicket;
