const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal}=require('./AppModal');
const TimeframeQuickPicker=require('./TimeframeQuickPicker');
const {marketRoot,marketDecimals,formatMarketPrice}=require('../../utils/marketPriceFormat');
const {marketOptionLabel}=require('../../utils/marketNames');
const button='rounded-md border border-border bg-bg-input px-3 py-1.5 text-sm disabled:opacity-40';
const icon='shrink-0 p-1.5 rounded hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-40';
const cell='rounded px-1 py-1 tabular-nums hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-50';
const input='block w-full rounded-md border border-border bg-bg-input p-2 text-sm text-text-primary';
const label='block space-y-1 text-xs text-text-secondary';
const contractFor=(data,a)=>data?.sources?.find(s=>s.id===a.source_id)?.contracts?.find(c=>c.contract_id===a.contract_id);
const marketLabel=(a,c)=>marketRoot(a.contract_id)||c?.name||a.contract_id;
const priceLabel=(a,c)=>formatMarketPrice(a.level,marketDecimals(a.contract_id,{tickSize:c?.tick_size}));
const newDraft=ctx=>({sourceId:ctx.sourceId,contractId:ctx.contractId||'',timeframe:ctx.timeframe||'1m',level:''});
function Icon({type}){
 return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{type==='arm'?<path d="m8 5 12 7-12 7z"/>:type==='disarm'?<><path d="M9 5v14M15 5v14"/></>:type==='check'?<path d="m4 12 5 5 11-11"/>:type==='cancel'?<path d="m6 6 12 12M18 6 6 18"/>:<><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></>}</svg>;
}
function ChartNotificationList({context,data,highlight,busy,error,waiting,onRetry,onClose,onCreate,onEdit,onRemove,onArm,onPause,onManage}){
 const [draft,setDraft]=useState(null),[picker,setPicker]=useState(null),[priceEdit,setPriceEdit]=useState(null);
 const highlightRef=useRef(null),priceRef=useRef(null);
 useEffect(()=>{highlightRef.current?.scrollIntoView({block:'nearest'});},[highlight]);
 const sources=data?.sources||[],rows=data?.alerts||[];
 const editingRow=priceEdit&&rows.find(a=>a.id===priceEdit.id);
 const pickerRow=picker?.id&&rows.find(a=>a.id===picker.id);
 useEffect(()=>{
  if(data&&priceEdit&&!data.alerts?.some(a=>a.id===priceEdit.id))setPriceEdit(null);
  if(data&&picker?.id&&!data.alerts?.some(a=>a.id===picker.id))setPicker(null);
 },[data,priceEdit?.id,picker?.id]);
 useEffect(()=>{if(priceEdit?.id){priceRef.current?.focus();priceRef.current?.select();}},[priceEdit?.id]);
 const source=sources.find(s=>s.id===draft?.sourceId),contracts=source?.contracts||[];
 const change=p=>setDraft(d=>({...d,...p}));
 const begin=()=>{
  const d=newDraft(context),s=sources.find(s=>s.id===d.sourceId&&s.enabled&&s.contracts?.length)||sources.find(s=>s.enabled&&s.contracts?.length);
  setPriceEdit(null);
  setDraft({...d,sourceId:s?.id||'',contractId:s?.contracts?.some(c=>c.contract_id===d.contractId)?d.contractId:s?.contracts?.[0]?.contract_id||''});
 };
 const submit=e=>{
  e.preventDefault();
  if(!draft||busy||!draft.level.trim()||!Number.isFinite(Number(draft.level)))return;
  const c=contracts.find(c=>c.contract_id===draft.contractId),a={contract_id:draft.contractId,level:Number(draft.level)};
  const body={sourceId:draft.sourceId,contractId:draft.contractId,name:marketLabel(a,c)+' @ '+priceLabel(a,c),level:a.level,timeframe:draft.timeframe};
  onCreate(body,()=>setDraft(null));
 };
 const savePrice=e=>{
  e.preventDefault();
  if(!editingRow||busy||!priceEdit.value.trim()||!Number.isFinite(Number(priceEdit.value)))return;
  const value=Number(priceEdit.value);
  if(value===editingRow.level){setPriceEdit(null);return;}
  onEdit(editingRow.id,{level:value},()=>setPriceEdit(null));
 };
 const chooseTf=value=>{
  if(picker?.manual){change({timeframe:value});setPicker(null);return;}
  if(!pickerRow||busy)return;
  if(pickerRow.timeframe===value){setPicker(null);return;}
  // Close the picker only after an acknowledged save; on error, put
  // recovery controls in the parent rather than trap the user in a modal.
  setPicker(null);
  onEdit(pickerRow.id,{timeframe:value});
 };
 return <><AppModal title="Price notifications" onCancel={onClose} busy={busy} dismissOnBackdrop>
  <div className="space-y-3" data-chart-notifications>
   {!data&&<p role="status" className="text-xs text-text-secondary">Loading notifications…</p>}
   {waiting&&<p role="status" className="text-xs text-text-secondary">Saving selected drawing before creating its notification…</p>}
   {error&&<p role="alert" className="text-xs text-warning break-words">{error}</p>}
   {onRetry&&<button className={button} type="button" disabled={busy} onClick={onRetry}>Retry notification change</button>}
   {data&&<div className="max-h-[46vh] overflow-y-auto space-y-1" aria-label="Notification list">
    {!rows.length&&<p className="text-xs text-text-secondary py-2">No notifications yet.</p>}
    {rows.map(a=>{
     const c=contractFor(data,a),s=sources.find(s=>s.id===a.source_id),selected=a.id===highlight,armed=a.status==='armed',linked=!!(a.attached_drawing_id||a.drawing_id);
     const monitoring=armed&&s?.monitoringEnabled&&s?.monitorState==='listening'&&s?.subscribedContracts?.includes(a.contract_id)&&data.devices>0&&data.liveEnabled&&data.schedulerStarted;
     const market=marketLabel(a,c),price=priceLabel(a,c),name=market+' @ '+price;
     const editable=data.liveEnabled&&!!c&&!busy;
     const armLabel=armed?'Disarm':a.status==='triggered'?'Rearm':'Arm';
     return <div key={a.id} ref={selected?highlightRef:undefined} data-notification-id={a.id} data-highlighted={selected?'true':undefined} className={'rounded-md border px-2 py-1.5 '+(selected?'border-accent ring-1 ring-accent':'border-border')}>
      <div className="flex items-center gap-1 text-sm">
       <button type="button" className={icon+' '+(armed?(monitoring?'text-positive':'text-warning'):'text-text-secondary')} aria-pressed={armed} aria-label={armLabel+' '+name} title={armLabel+' notification'} disabled={busy||!armed&&!editable} onClick={()=>armed?onPause(a.id):onArm(a.id)}><Icon type={armed?'disarm':'arm'}/></button>
       <span className="font-medium min-w-0 truncate" title={a.contract_id}>{market} @ </span>
       {priceEdit?.id===a.id?<form className="flex min-w-0 flex-1 items-center gap-0.5" onSubmit={savePrice}>
        <input ref={priceRef} className="min-w-0 w-full rounded border border-border bg-bg-input px-1 py-1 tabular-nums" aria-label="Price level" required type="number" step="any" value={priceEdit.value} disabled={busy} onChange={e=>setPriceEdit(v=>({...v,value:e.target.value}))} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setPriceEdit(null);}}}/>
        <button className={icon} type="submit" disabled={busy} aria-label="Save price" title="Save price"><Icon type="check"/></button>
        <button className={icon} type="button" disabled={busy} aria-label="Cancel price edit" title="Cancel" onClick={()=>setPriceEdit(null)}><Icon type="cancel"/></button>
       </form>:linked?<span className="flex-1 min-w-0 truncate tabular-nums px-1" title="Linked to chart drawing. Move the drawing to change the price.">{price}</span>:<button type="button" className={cell+' flex-1 min-w-0 truncate text-left'} title="Edit price" aria-label={'Edit price '+name} disabled={!editable} onClick={()=>{setDraft(null);setPriceEdit({id:a.id,value:String(a.level)});}}>{price}</button>}
       {a.condition==='touch'?<button type="button" className={cell+' shrink-0 text-xs text-text-secondary'} title="Change timeframe" aria-label={'Timeframe '+name} aria-haspopup="dialog" disabled={!editable} onClick={()=>setPicker({id:a.id})}>{a.timeframe||'—'}</button>:<span className="text-xs text-text-secondary" title="Existing directional notification">{a.timeframe||'—'}</span>}
       <button type="button" className={icon+' text-negative'} disabled={busy} aria-label={'Delete '+name} title="Delete notification only" onClick={()=>onRemove(a)}><Icon type="delete"/></button>
      </div>
      <div className="flex items-center justify-between gap-2 pl-8 text-[10px] text-text-secondary">
       <span>{a.condition==='touch'?'Touch':a.direction==='below'?'Cross below (existing)':'Cross above (existing)'}{linked?' · Linked':''}</span>
       <span className={a.status==='triggered'?'text-positive':armed&&!monitoring?'text-warning':''}>{a.status==='triggered'?'Triggered':!armed?'Disarmed':monitoring?'Armed':'Not monitoring'}</span>
      </div>
     </div>;
    })}
   </div>}
   {draft&&<form className="border border-border rounded-md p-3 space-y-2" onSubmit={submit}>
    <h4 className="text-sm font-semibold">Add manual level</h4>
    <label className={label}>Market source<select className={input} value={draft.sourceId} onChange={e=>{const s=sources.find(s=>s.id===e.target.value);change({sourceId:e.target.value,contractId:s?.contracts?.[0]?.contract_id||''});}}>{sources.filter(s=>s.enabled).map(s=><option key={s.id} value={s.id}>{s.label||s.provider||s.id}</option>)}</select></label>
    <label className={label}>Market<select className={input} value={draft.contractId} onChange={e=>change({contractId:e.target.value})}>{contracts.map(c=><option key={c.contract_id} value={c.contract_id}>{marketOptionLabel(c)}</option>)}</select></label>
    <div className="grid grid-cols-2 gap-2"><label className={label}>Price level<input className={input} required type="number" step="any" value={draft.level} onChange={e=>change({level:e.target.value})}/></label><div className={label}><span>Timeframe</span><button type="button" className={input+' text-left'} aria-label="Timeframe" aria-haspopup="dialog" disabled={busy} onClick={()=>setPicker({manual:true})}>{draft.timeframe}</button></div></div>
    <div className="flex gap-2"><button type="submit" disabled={busy||!data?.liveEnabled||!draft.contractId} className={button}>Add level</button><button className={button} type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button></div>
   </form>}
   {!draft&&<button type="button" className={button+' w-full'} disabled={busy||!data?.liveEnabled||!sources.some(s=>s.enabled&&s.contracts?.length)} onClick={begin}>+ Add manual level</button>}
   <div className="flex justify-between gap-2"><button type="button" className="text-xs text-accent underline disabled:opacity-40" disabled={busy||!onManage} onClick={onManage}>Monitoring settings</button><button type="button" className={button} disabled={busy} onClick={onClose}>Close</button></div>
  </div>
 </AppModal>
 {picker&&(picker.manual?draft:pickerRow)&&<TimeframeQuickPicker favorites={context.favorites||[]} value={picker.manual?draft.timeframe:pickerRow.timeframe} onCancel={()=>setPicker(null)} onSelect={chooseTf}/>}
 </>;
}
module.exports=ChartNotificationList;
