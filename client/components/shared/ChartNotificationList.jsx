const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal}=require('./AppModal');
const TimeframeQuickPicker=require('./TimeframeQuickPicker');
const {marketRoot,marketDecimals,formatMarketPrice}=require('../../utils/marketPriceFormat');
const button='rounded-md border border-border bg-bg-input px-3 py-1.5 text-sm disabled:opacity-40';
const icon='p-1.5 rounded hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-40';
const input='block w-full rounded-md border border-border bg-bg-input p-2 text-sm text-text-primary';
const label='block space-y-1 text-xs text-text-secondary';
const contractFor=(data,a)=>data?.sources?.find(s=>s.id===a.source_id)?.contracts?.find(c=>c.contract_id===a.contract_id);
const marketLabel=(a,c)=>marketRoot(a.contract_id)||c?.name||a.contract_id;
const priceLabel=(a,c)=>formatMarketPrice(a.level,marketDecimals(a.contract_id,{tickSize:c?.tick_size}));
const newDraft=ctx=>({sourceId:ctx.sourceId,contractId:ctx.contractId||'',timeframe:ctx.timeframe||'1m',level:'',id:null});
function Icon({type}){
 return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{type==='edit'?<><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/></>:<><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></>}</svg>;
}
function ChartNotificationList({context,data,highlight,busy,error,waiting,onRetry,onClose,onCreate,onEdit,onRemove,onArm,onPause,onManage}){
 const [draft,setDraft]=useState(null),[timeframeOpen,setTimeframeOpen]=useState(false);
 const highlightRef=useRef(null);
 useEffect(()=>{highlightRef.current?.scrollIntoView({block:'nearest'});},[highlight]);
 const sources=data?.sources||[],rows=data?.alerts||[];
 // The acknowledged server list is authoritative. Keep the draft if a
 // delete fails, but close it on confirmed removal (including another device).
 useEffect(()=>{if(data&&draft?.id&&!data.alerts?.some(a=>a.id===draft.id)){setDraft(null);setTimeframeOpen(false);}},[data,draft?.id]);
 const source=sources.find(s=>s.id===draft?.sourceId),contracts=source?.contracts||[];
 const change=p=>setDraft(d=>({...d,...p}));
 const begin=()=>{
  const d=newDraft(context),s=sources.find(s=>s.id===d.sourceId&&s.enabled&&s.contracts?.length)||sources.find(s=>s.enabled&&s.contracts?.length);
  setDraft({...d,sourceId:s?.id||'',contractId:s?.contracts?.some(c=>c.contract_id===d.contractId)?d.contractId:s?.contracts?.[0]?.contract_id||''});
 };
 const edit=a=>setDraft({id:a.id,sourceId:a.source_id,contractId:a.contract_id,timeframe:a.timeframe||context.timeframe||'1m',level:String(a.level),linked:!!(a.attached_drawing_id||a.drawing_id),legacy:a.condition!=='touch',status:a.status,name:a.name,direction:a.direction});
 const submit=e=>{
  e.preventDefault();
  if(!draft||busy||!draft.level.trim()||!Number.isFinite(Number(draft.level)))return;
  const c=contracts.find(c=>c.contract_id===draft.contractId),a={contract_id:draft.contractId,level:Number(draft.level)};
  const body={sourceId:draft.sourceId,contractId:draft.contractId,name:draft.name||marketLabel(a,c)+' @ '+priceLabel(a,c),level:a.level,timeframe:draft.timeframe};
  const done=()=>setDraft(null);
  if(draft.id)onEdit(draft,body,done);else onCreate(body,done);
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
     const c=contractFor(data,a),s=sources.find(s=>s.id===a.source_id),selected=a.id===highlight;
     const monitoring=a.status!=='armed'||s?.monitoringEnabled&&s?.monitorState==='listening'&&s?.subscribedContracts?.includes(a.contract_id)&&data.devices>0&&data.liveEnabled&&data.schedulerStarted;
     const name=marketLabel(a,c)+' @ '+priceLabel(a,c);
     return <div key={a.id} ref={selected?highlightRef:undefined} data-notification-id={a.id} data-highlighted={selected?'true':undefined} className={'rounded-md border px-2 py-1.5 '+(selected?'border-accent ring-1 ring-accent':'border-border')}>
      <div className="flex items-center gap-2">
       <span className="text-sm font-medium flex-1 min-w-0 truncate" title={a.contract_id}>{name}</span>
       <span className="text-xs tabular-nums text-text-secondary" title="Creation timeframe">{a.timeframe||'—'}</span>
       <button type="button" className={icon} disabled={busy} aria-label={'Edit '+name} title="Edit notification" onClick={()=>edit(a)}><Icon type="edit"/></button>
       <button type="button" className={icon+' text-negative'} disabled={busy} aria-label={'Delete '+name} title="Delete notification only" onClick={()=>onRemove(a)}><Icon type="delete"/></button>
      </div>
      <div className="flex items-center justify-between gap-2 text-[10px] text-text-secondary">
       <span>{a.condition==='touch'?'Touch':a.direction==='below'?'Cross below (existing)':'Cross above (existing)'}{a.attached_drawing_id||a.drawing_id?' · Linked':''}</span>
       <span className={a.status==='triggered'?'text-positive':!monitoring?'text-warning':''}>{a.status==='triggered'?'Triggered':a.status==='paused'?'Paused':monitoring?'Armed':'Not monitoring'}</span>
      </div>
     </div>;
    })}
   </div>}
   {draft&&<form className="border border-border rounded-md p-3 space-y-2" onSubmit={submit}>
    <h4 className="text-sm font-semibold">{draft.id?'Edit notification':'Add manual level'}</h4>
    {!draft.linked&&<><label className={label}>Market source<select className={input} value={draft.sourceId} onChange={e=>{const s=sources.find(s=>s.id===e.target.value);change({sourceId:e.target.value,contractId:s?.contracts?.[0]?.contract_id||''});}}>{sources.filter(s=>s.enabled).map(s=><option key={s.id} value={s.id}>{s.label||s.provider||s.id}</option>)}</select></label>
    <label className={label}>Market<select className={input} value={draft.contractId} onChange={e=>change({contractId:e.target.value})}>{contracts.map(c=><option key={c.contract_id} value={c.contract_id}>{marketLabel({contract_id:c.contract_id},c)} · {c.name}</option>)}</select></label></>}
    <div className="grid grid-cols-2 gap-2"><label className={label}>Price level<input className={input} required type="number" step="any" value={draft.level} disabled={draft.linked} onChange={e=>change({level:e.target.value})}/></label><div className={label}><span>Timeframe</span><button type="button" className={input+' flex items-center justify-between text-left'} aria-label="Timeframe" aria-haspopup="dialog" disabled={busy||draft.legacy} onClick={()=>setTimeframeOpen(true)}><span>{draft.timeframe}</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></button></div></div>
    {draft.linked&&<p className="text-xs text-text-secondary">Move the chart drawing to change its price.</p>}
    {draft.legacy&&<p className="text-xs text-text-secondary">Existing directional notification. Its original condition is retained.</p>}
    <div className="flex flex-wrap gap-2">
     {!draft.legacy||!draft.linked?<button type="submit" disabled={busy||!data?.liveEnabled||!draft.contractId} className={button}>{draft.id?'Save':'Add level'}</button>:null}
     {draft.id&&<button type="button" disabled={busy||draft.status!=='armed'&&!data?.liveEnabled} className={button} onClick={()=>{(draft.status==='armed'?onPause:onArm)(draft.id,()=>setDraft(null));}}>{draft.status==='armed'?'Pause':'Rearm'}</button>}
     <button className={button} type="button" disabled={busy} onClick={()=>setDraft(null)}>Cancel</button>
    </div>
   </form>}
   {!draft&&<button type="button" className={button+' w-full'} disabled={busy||!data?.liveEnabled||!sources.some(s=>s.enabled&&s.contracts?.length)} onClick={begin}>+ Add manual level</button>}
   <div className="flex justify-between gap-2"><button type="button" className="text-xs text-accent underline disabled:opacity-40" disabled={busy||!onManage} onClick={onManage}>Monitoring settings</button><button type="button" className={button} disabled={busy} onClick={onClose}>Close</button></div>
  </div>
 </AppModal>
 {timeframeOpen&&draft&&!draft.legacy&&<TimeframeQuickPicker favorites={context.favorites||[]} value={draft.timeframe} onCancel={()=>setTimeframeOpen(false)} onSelect={value=>{change({timeframe:value});setTimeframeOpen(false);}}/>}
 </>;
}
module.exports=ChartNotificationList;
