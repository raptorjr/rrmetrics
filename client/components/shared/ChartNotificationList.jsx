const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal,headerButton}=require('./AppModal');
const TimeframeQuickPicker=require('./TimeframeQuickPicker');
const {marketRoot,marketDecimals,formatMarketPrice}=require('../../utils/marketPriceFormat');
const {marketOptionLabel}=require('../../utils/marketNames');
const {alertWarnings,levelName,shortDate,closeTimeframe,alertKind,ALERT_KINDS,CLOSE_TIMEFRAMES}=require('../../utils/alertView');
const {LEVEL_KINDS,parseLevel,addLevel,valueText}=require('../../utils/positionMonitorView');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {InactivityRows,InactivityForm}=require('./InactivityAlerts');
const {inactivityWarnings,watchedAccounts}=require('../../utils/inactivityView');
const button='rounded-md border border-border bg-bg-input px-3 py-1.5 text-sm disabled:opacity-40';
const icon='shrink-0 p-1.5 rounded hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-40';
const cell='rounded px-1 py-1 tabular-nums hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-50';
const rowFocus='focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-accent ';
const input='block w-full rounded-md border border-border bg-bg-input p-2 text-sm text-text-primary';
const label='block space-y-1 text-xs text-text-secondary';
const contractFor=(data,a)=>data?.sources?.find(s=>s.id===a.source_id)?.contracts?.find(c=>c.contract_id===a.contract_id);
const marketLabel=(a,c)=>marketRoot(a.contract_id)||c?.name||a.contract_id;
const priceLabel=(a,c)=>formatMarketPrice(a.level,marketDecimals(a.contract_id,{tickSize:c?.tick_size}));
const newDraft=ctx=>({sourceId:ctx.sourceId,contractId:ctx.contractId||'',timeframe:ctx.timeframe||'1m',level:'',kind:'touch'});
function Icon({type}){
 return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{type==='arm'?<path d="m8 5 12 7-12 7z"/>:type==='disarm'?<><path d="M9 5v14M15 5v14"/></>:type==='check'?<path d="m4 12 5 5 11-11"/>:type==='cancel'?<path d="m6 6 12 12M18 6 6 18"/>:<><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></>}</svg>;
}
const Heading=({children})=><h4 className="text-xs font-semibold text-text-secondary">{children}</h4>;
function AccountAlertForm({account,onDone}){
 const choices=(account.data?.sources??[]).flatMap(s=>s.available.map(a=>({key:s.id+':'+a.id,source:s,account:a})));
 const [chosen,setChosen]=useState(''),[kind,setKind]=useState('day-loss'),[amount,setAmount]=useState('');
 const choice=choices.find(c=>c.key===chosen)??choices[0],next=choice&&parseLevel(choice.account.id,kind,amount);
 const value=choice?.source.values.find(v=>v.accountId===choice.account.id);
 const submit=async e=>{
  e.preventDefault();if(!next||account.busy)return;
  const s=choice.source,accounts=s.accounts===null||s.accounts.includes(next.accountId)?s.accounts:[...s.accounts,next.accountId].sort((x,y)=>x-y);
  if(await account.save(s,{accounts,levels:addLevel(s.levels,next)}))onDone();
 };
 return <form className="border border-border rounded-md p-3 space-y-2" onSubmit={submit}>
  <h4 className="text-sm font-semibold">New account alert</h4>
  {!choices.length?<p className="text-xs text-text-secondary">Waiting for your accounts. Connect TopstepX in Live first.</p>:<>
   {choices.length>1&&<label className={label}>Account<select className={input} value={choice.key} onChange={e=>setChosen(e.target.value)}>{choices.map(c=><option key={c.key} value={c.key}>{c.account.name}</option>)}</select></label>}
   <div className="space-y-2"><label className={label}>When<select className={input} value={kind} onChange={e=>setKind(e.target.value)}>{LEVEL_KINDS.map(([k,text])=><option key={k} value={k}>{text}</option>)}</select></label>
   <label className={label}>Amount ($)<input className={input} required type="number" step="any" placeholder={kind==='day-loss'?'-1800':''} value={amount} onChange={e=>setAmount(e.target.value)}/></label></div>
   <p className="text-xs text-text-secondary">{value?valueText(value)+'. ':''}Open positions and fees are included. One message a day.</p></>}
  <div className="flex gap-2"><button type="submit" disabled={account.busy||!next} className={button}>Add alert</button><button className={button} type="button" disabled={account.busy} onClick={onDone}>Cancel</button></div>
 </form>;
}
// `account` is what usePositionMonitor returns, `activity` what
// useAccountInactivity returns; `settings` renders the page behind the popup's
// own gear.
function ChartNotificationList({context,data,highlight,busy,error,waiting,onRetry,onClose,onCreate,onEdit,onRemove,onArm,onPause,onStart,account=null,activity=null,settings=null}){
 const [adding,setAdding]=useState(null),[page,setPage]=useState('list');
 const [draft,setDraft]=useState(null),[picker,setPicker]=useState(null),[priceEdit,setPriceEdit]=useState(null);
 const highlightRef=useRef(null),priceRef=useRef(null),listRef=useRef(null),focusSettled=useRef(false);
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
  setPriceEdit(null);setAdding('price');
  setDraft({...d,sourceId:s?.id||'',contractId:s?.contracts?.some(c=>c.contract_id===d.contractId)?d.contractId:s?.contracts?.[0]?.contract_id||''});
 };
 const submit=e=>{
  e.preventDefault();
  if(!draft||busy||!draft.level.trim()||!Number.isFinite(Number(draft.level)))return;
  const c=contracts.find(c=>c.contract_id===draft.contractId),a={contract_id:draft.contractId,level:Number(draft.level)};
  if(draft.kind!=='touch'&&!closeTimeframe(draft.timeframe))return;
  const body={sourceId:draft.sourceId,contractId:draft.contractId,name:marketLabel(a,c)+' @ '+priceLabel(a,c),level:a.level,timeframe:draft.timeframe,...(draft.kind!=='touch'?{kind:draft.kind}:{})};
  onCreate(body,()=>{setDraft(null);setAdding(null);});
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
 const pickerClose=picker?.manual?draft?.kind!=='touch':!!pickerRow?.on_close;
 const levels=(account?.data?.sources??[]).flatMap(s=>s.levels.map(l=>({s,l,name:s.available.find(a=>a.id===l.accountId)?.name??'Account '+l.accountId,value:s.values.find(v=>v.accountId===l.accountId)})));
 const warnings=[...inactivityWarnings(activity?.data),...alertWarnings(data,account?.data)];
 const closeForm=()=>{setDraft(null);setAdding(null);};
 const blocked=busy||!!account?.busy,canAddPrice=!!data?.liveEnabled&&sources.some(s=>s.enabled&&s.contracts?.length);
 // Once the lists have loaded, focus starts on the alert the popup was opened
 // for, else the first alert, else Add alert. The row itself takes it, so Enter
 // cannot disarm or delete. Anything the user focused first is left alone.
 const watched=watchedAccounts(activity?.data);
 const listed=rows.length>0||levels.length>0||watched.length>0,listsReady=!!data&&!waiting&&(rows.length>0||!account||!!account.data||!!account.error);
 useEffect(()=>{
  if(focusSettled.current)return;
  const root=listRef.current;
  if(!root||document.activeElement!==root){focusSettled.current=true;return;}
  if(!listsReady)return;
  const target=listed?root.querySelector('[data-highlighted]')??root.querySelector('[data-alert-row]'):root.querySelector('[data-add-alert]');
  target?.focus({preventScroll:true});
 });
 return <><AppModal initialFocusSelector="[data-chart-notifications]" title={page==='settings'?'Alert settings':'Alerts'} onCancel={onClose} onBack={page==='settings'?()=>setPage('list'):undefined} closeButton busy={busy} dismissOnBackdrop
  actions={settings&&page==='list'&&<button type="button" className={headerButton} aria-label="Alert settings" title="Alert settings" onClick={()=>setPage('settings')}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="M10 3h4l.6 2.4 2.1 1.2 2.4-.6 2 3.5-1.8 1.8v2.4l1.8 1.8-2 3.5-2.4-.6-2.1 1.2L14 22h-4l-.6-2.4-2.1-1.2-2.4.6-2-3.5 1.8-1.8v-2.4L2.9 9.5l2-3.5 2.4.6 2.1-1.2z"/></svg></button>}>
  {page==='settings'?settings:<div ref={listRef} tabIndex={-1} className="space-y-3 outline-none" data-chart-notifications>
   {!data&&<p role="status" className="text-xs text-text-secondary">Loading alerts…</p>}
   {warnings.map(w=><div key={w.key} role="status" data-alert-warning={w.key} className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1.5 text-xs text-warning"><span>{w.text}</span>{w.action&&(w.action!=='settings'||settings)&&<button type="button" className="shrink-0 underline min-h-[32px]" disabled={busy} onClick={()=>w.action==='start'?onStart?.(w.sourceId):setPage('settings')}>{w.label}</button>}</div>)}
   {waiting&&<p role="status" className="text-xs text-text-secondary">Saving the selected drawing before creating its alert…</p>}
   {error&&<p role="alert" className="text-xs text-warning break-words">{error}</p>}
   {onRetry&&<button className={button} type="button" disabled={busy} onClick={onRetry}>Try again</button>}
   {data&&<div className="max-h-[46vh] overflow-y-auto space-y-1" aria-label="Alert list">
    {!rows.length&&!levels.length&&!watched.length&&<p className="text-xs text-text-secondary py-2">No alerts yet.</p>}
    {rows.length>0&&account&&<Heading>Price</Heading>}
    {rows.map(a=>{
     const c=contractFor(data,a),s=sources.find(s=>s.id===a.source_id),selected=a.id===highlight,armed=a.status==='armed',linked=!!(a.attached_drawing_id||a.drawing_id);
     const monitoring=armed&&s?.monitoringEnabled&&s?.monitorState==='listening'&&s?.subscribedContracts?.includes(a.contract_id)&&data.devices>0&&data.liveEnabled&&data.schedulerStarted;
     const market=marketLabel(a,c),price=priceLabel(a,c),name=market+' @ '+price;
     const editable=data.liveEnabled&&!!c&&!busy;
     const armLabel=armed?'Disarm':a.status==='triggered'?'Rearm':'Arm';
     const kind=alertKind(a),canClose=closeTimeframe(a.timeframe);
     return <div key={a.id} ref={selected?highlightRef:undefined} tabIndex={-1} data-alert-row data-notification-id={a.id} data-highlighted={selected?'true':undefined} className={rowFocus+'rounded-md border px-2 py-1.5 '+(selected?'border-accent ring-1 ring-accent':'border-border')}>
      <div className="flex items-center gap-1 text-sm">
       <button type="button" className={icon+' '+(armed?(monitoring?'text-positive':'text-warning'):'text-text-secondary')} aria-pressed={armed} aria-label={armLabel+' '+name} title={armLabel+' alert'} disabled={busy||!armed&&!editable} onClick={()=>armed?onPause(a.id):onArm(a.id)}><Icon type={armed?'disarm':'arm'}/></button>
       <span className="font-medium min-w-0 truncate" title={a.contract_id}>{market} @ </span>
       {priceEdit?.id===a.id?<form className="flex min-w-0 flex-1 items-center gap-0.5" onSubmit={savePrice}>
        <input ref={priceRef} className="min-w-0 w-full rounded border border-border bg-bg-input px-1 py-1 tabular-nums" aria-label="Price level" required type="number" step="any" value={priceEdit.value} disabled={busy} onChange={e=>setPriceEdit(v=>({...v,value:e.target.value}))} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setPriceEdit(null);}}}/>
        <button className={icon} type="submit" disabled={busy} aria-label="Save price" title="Save price"><Icon type="check"/></button>
        <button className={icon} type="button" disabled={busy} aria-label="Cancel price edit" title="Cancel" onClick={()=>setPriceEdit(null)}><Icon type="cancel"/></button>
       </form>:linked?<span className="flex-1 min-w-0 truncate tabular-nums px-1" title="Linked to chart drawing. Move the drawing to change the price.">{price}</span>:<button type="button" className={cell+' flex-1 min-w-0 truncate text-left'} title="Edit price" aria-label={'Edit price '+name} disabled={!editable} onClick={()=>{setDraft(null);setPriceEdit({id:a.id,value:String(a.level)});}}>{price}</button>}
       {kind?<button type="button" className={cell+' shrink-0 text-xs text-text-secondary'} title="Change timeframe" aria-label={'Timeframe '+name} aria-haspopup="dialog" disabled={!editable} onClick={()=>setPicker({id:a.id})}>{a.timeframe||'—'}</button>:<span className="text-xs text-text-secondary" title="Existing directional alert">{a.timeframe||'—'}</span>}
       <button type="button" className={icon+' text-negative'} disabled={busy} aria-label={'Delete '+name} title="Delete alert only" onClick={()=>onRemove(a)}><Icon type="delete"/></button>
      </div>
      <div className="flex items-center justify-between gap-2 pl-8 text-[10px] text-text-secondary">
       <span>{kind&&!a.drawing_id?<select className="bg-transparent text-text-secondary text-[10px] rounded hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-50" aria-label={'Alert type '+name} title={canClose?'When the alert fires':'When the alert fires. '+CLOSE_TIMEFRAMES} value={kind} disabled={!editable} onChange={e=>onEdit(a.id,{kind:e.target.value})}>{ALERT_KINDS.map(([k,text])=><option key={k} value={k} disabled={k!=='touch'&&!canClose}>{text}</option>)}</select>:a.condition==='touch'?'Touch':a.direction==='below'?'Cross below (existing)':'Cross above (existing)'}{linked?' · Linked':''}{a.lastTrigger?' · '+shortDate(a.lastTrigger.at,formatDateTimeEST):''}</span>
       <span className={a.status==='triggered'?'text-positive':armed&&!monitoring?'text-warning':''}>{a.status==='triggered'?'Triggered':!armed?'Disarmed':monitoring?'Armed':['connecting','idle'].includes(s?.monitorState)&&data.devices>0?'Starting…':'Not watched'}</span>
      </div>
     </div>;
    })}
    {levels.length>0&&<Heading>Account</Heading>}
    {levels.map(({s,l,name,value})=>{const text=levelName(name,l);return <div key={s.id+':'+l.accountId+l.kind+l.amount} tabIndex={-1} data-alert-row data-account-alert className={rowFocus+'rounded-md border border-border px-2 py-1.5'}>
     <div className="flex items-center gap-1 text-sm"><span className="font-medium min-w-0 flex-1 break-words py-1 pl-1">{text}</span><button type="button" className={icon+' text-negative'} disabled={blocked} aria-label={'Delete '+text} title="Delete alert" onClick={()=>void account.save(s,{levels:s.levels.filter(x=>x!==l)})}><Icon type="delete"/></button></div>
     <div className="flex items-center justify-between gap-2 pl-1 text-[10px] text-text-secondary"><span>{valueText(value)}</span><span className="shrink-0">Once a day</span></div>
    </div>;})}
    {activity&&<InactivityRows activity={activity} blocked={busy}/>}
   </div>}
   {account?.error&&<p role="alert" className="text-xs text-warning">{account.error}</p>}
   {activity?.error&&<p role="alert" className="text-xs text-warning">{activity.error}</p>}
   {draft&&<form className="border border-border rounded-md p-3 space-y-2" onSubmit={submit}>
    <h4 className="text-sm font-semibold">New price alert</h4>
    {sources.filter(s=>s.enabled).length>1&&<label className={label}>Market source<select className={input} value={draft.sourceId} onChange={e=>{const s=sources.find(s=>s.id===e.target.value);change({sourceId:e.target.value,contractId:s?.contracts?.[0]?.contract_id||''});}}>{sources.filter(s=>s.enabled).map(s=><option key={s.id} value={s.id}>{s.label||s.provider||s.id}</option>)}</select></label>}
    <label className={label}>Market<select className={input} value={draft.contractId} onChange={e=>change({contractId:e.target.value})}>{contracts.map(c=><option key={c.contract_id} value={c.contract_id}>{marketOptionLabel(c)}</option>)}</select></label>
    <label className={label}>When<select className={input} value={draft.kind} onChange={e=>change({kind:e.target.value})}>{ALERT_KINDS.map(([k,text])=><option key={k} value={k}>{text}</option>)}</select></label>
    <div className="grid grid-cols-2 gap-2"><label className={label}>Price level<input className={input} required type="number" step="any" value={draft.level} onChange={e=>change({level:e.target.value})}/></label><div className={label}><span>Timeframe</span><button type="button" className={input+' text-left'} aria-label="Timeframe" aria-haspopup="dialog" disabled={busy} onClick={()=>setPicker({manual:true})}>{draft.timeframe}</button></div></div>
    {draft.kind!=='touch'&&!closeTimeframe(draft.timeframe)&&<p role="status" className="text-xs text-warning">{CLOSE_TIMEFRAMES}</p>}
    <div className="flex gap-2"><button type="submit" disabled={busy||!data?.liveEnabled||!draft.contractId||draft.kind!=='touch'&&!closeTimeframe(draft.timeframe)} className={button}>Add alert</button><button className={button} type="button" disabled={busy} onClick={closeForm}>Cancel</button></div>
   </form>}
   {adding==='account'&&account&&<AccountAlertForm account={account} onDone={closeForm}/>}
   {adding==='choose'&&<div className={'grid gap-2 '+(account&&activity?'grid-cols-3':'grid-cols-2')} role="group" aria-label="New alert"><button type="button" className={button+' min-h-[44px]'} disabled={busy||!canAddPrice} onClick={begin}>Price</button>{account&&<button type="button" className={button+' min-h-[44px]'} onClick={()=>setAdding('account')}>Account amount</button>}{activity&&<button type="button" className={button+' min-h-[44px]'} onClick={()=>setAdding('activity')}>Activity</button>}</div>}
   {adding==='activity'&&activity&&<InactivityForm activity={activity} onDone={closeForm}/>}
   {!adding&&<button type="button" data-add-alert className={button+' w-full min-h-[44px] focus:outline focus:outline-2 focus:outline-accent'} disabled={busy||!data||!account&&!activity&&!canAddPrice} onClick={()=>account||activity?setAdding('choose'):begin()}>+ Add alert</button>}
  </div>}
 </AppModal>
 {picker&&(picker.manual?draft:pickerRow)&&<TimeframeQuickPicker favorites={pickerClose?(context.favorites||[]).filter(closeTimeframe):context.favorites||[]} emptyMessage={pickerClose?'No favourite timeframe suits a close alert. '+CLOSE_TIMEFRAMES:undefined} value={picker.manual?draft.timeframe:pickerRow.timeframe} onCancel={()=>setPicker(null)} onSelect={chooseTf}/>}
 </>;
}
module.exports=ChartNotificationList;
