const React=require('react');
const {useEffect,useId,useRef,useState}=React;
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {TopstepImportQuestions}=require('./TopstepImportQuestions');
const {formatDateTimeEST}=require('../../utils/dateUtils');

const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
const money=value=>value==null?'—':'$'+value.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const actions={remove:'Remove position',restore:'Restore position',update:'Update costs', 'keep-api':'Keep API position'};
const feeLabels={inclusive:'Fees already include commissions',separate:'Fees and commissions are separate'};
const batchPath=(id,step)=>'/batches/'+encodeURIComponent(id)+'/'+step;

function Impact({result}){
 return <div className="space-y-3 text-sm">
  <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
   {[
    ['Positions removed',result.removed],['Positions restored',result.restored],
    ['Positions updated',result.updated],['API positions kept',result.keptApi],
    ['Existing positions retained',result.retained],
    ['Source records removed',result.sourceRecordsRemoved],['Source records restored',result.sourceRecordsAdded],
    ['Source records changed',result.sourceRecordsChanged],
   ].map(([label,n])=><div key={label} className="flex justify-between gap-2"><dt className="text-text-secondary">{label}</dt><dd className="font-medium">{n}</dd></div>)}
  </dl>
  {!result.effects.length&&<p className="text-text-secondary">No journal position changes.</p>}
  {!!result.effects.length&&<div className="max-h-64 overflow-auto border border-border rounded-lg">
   <table className="w-full text-left text-xs"><thead className="bg-bg-input"><tr>{['Position','Change','Net P/L','Fees','Commission'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
    <tbody>{result.effects.map(e=><tr key={e.id} className="border-t border-border">
     <td className="p-2"><strong>{e.ticker}</strong><div className="text-text-secondary">{formatDateTimeEST(e.enterTime)} – {formatDateTimeEST(e.exitTime)}</div></td>
     <td className="p-2">{actions[e.action]}</td>
     {[[e.beforeNet,e.afterNet],[e.beforeFees,e.afterFees],[e.beforeCommissions,e.afterCommissions]].map(([before,after],i)=><td key={i} className="p-2 whitespace-nowrap">{money(before)} → {money(after)}</td>)}
    </tr>)}</tbody>
   </table>
  </div>}
  {(result.issues.length>0||result.warnings.length>0)&&<div role="alert" className="space-y-1 text-warning">
   {result.issues.map((i,n)=><p key={n}>{i.contract} · {i.reason} ({i.count}) — {i.action}</p>)}
   {result.warnings.map((w,n)=><p key={n}>{w}</p>)}
  </div>}
 </div>;
}

function FileAction({request,journal,onClose,onChanged,onRefresh}){
 const [result,setResult]=useState(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 const [confirmed,setConfirmed]=useState(false),[applying,setApplying]=useState(false);
 const [draft,setDraft]=useState({feeMode:'unknown',costs:{}}),[submitted,setSubmitted]=useState(null);
 const [resolution,setResolution]=useState(null),[editing,setEditing]=useState(false),[checking,setChecking]=useState(true);
 const [retainCosts,setRetainCosts]=useState(true),[retention,setRetention]=useState(null);
 const working=useRef(false);
 const removing=request.action==='exclude',label=removing?'Remove':'Restore';
 const body={profile:request.profile,sourceAccount:request.account,action:request.action,retainCosts,...(submitted?{costs:submitted}:{})};
 useEffect(()=>{
  let current=true;
  setResult(null);setConfirmed(false);setError('');setChecking(true);
  journal(batchPath(request.batch.id,'preview'),body).then(value=>{
   if(!current)return;
   if(value.batch?.id!==request.batch.id||value.sourceAccount!==request.account||value.action!==request.action||
     (value.blocked?typeof value.blocked.message!=='string'||value.token!==null:typeof value.token!=='string'||!value.token||value.confirmation&&!feeLabels[value.confirmation]))
    throw Error('Unexpected file history preview. Nothing was changed.');
   setResult(value);setRetention(value.retention?.positions>0?value.retention:null);
   if(value.blocked?.report){setResolution(value.blocked);setEditing(true);}
   else setEditing(false);
  }).catch(e=>{if(current){setError(e.message||'Could not preview this file.');if(submitted)setEditing(true);}}).finally(()=>{if(current)setChecking(false);});
  return ()=>{current=false;};
 },[request,attempt]);
 const refreshPreview=()=>{setSubmitted(null);setResult(null);setEditing(false);setChecking(true);setError('');setAttempt(n=>n+1);};
 const changeRetention=checked=>{setRetainCosts(checked);setDraft({feeMode:'unknown',costs:{}});refreshPreview();};
 const unchanged=!!result?.token&&result.retention?.enabled&&!result.effects.length;
 const quiet=unchanged&&!result.issues.length&&!result.warnings.length;
 const apply=async()=>{
  if(!result?.token||result.blocked||editing||checking||working.current||result.confirmation&&!confirmed)return;
  working.current=true;setApplying(true);setError('');
  try{
   const value=await journal(batchPath(request.batch.id,'apply'),{...body,token:result.token,
    ...(result.confirmation?{confirmedFeeMode:result.confirmation}:{})});
   if(!value.applied||value.batch?.id!==request.batch.id||value.sourceAccount!==request.account||value.action!==request.action||
     value.batch.status!==(removing?'excluded':'active'))throw Error('Could not confirm the file history change. Review the saved file list.');
   onChanged(request);
  }catch(e){
   // A stale preview or uncertain request must never be automatically retried.
   setResult(null);setConfirmed(false);setError(e.message||'Could not confirm the change. Review the saved file list.');
   onRefresh();
  }finally{working.current=false;setApplying(false);}
 };
 return <AppModal title={label+' saved CSV file'} busy={applying} wide onCancel={onClose} initialFocusSelector="[data-history-cancel]">
  <div className="space-y-3">
   <div className="text-sm break-words"><strong>{request.batch.filename}</strong><p className="text-text-secondary">{request.account} · {request.batch.format}</p></div>
   <p className="text-sm text-text-secondary">{removing?'Remove only this file’s contribution to the journal. Independently supported positions are retained; the original CSV on your computer is not deleted.':'Restore this saved file’s retained evidence. The journal will be rechecked before applying any changes.'}</p>
   {unchanged&&<p className="text-sm">All affected trades are independently supported. This file can be removed without changing the journal.</p>}
   {retention&&<div className="rounded-lg border border-border p-3 space-y-1 text-sm">
    <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={retainCosts} disabled={checking||applying} onChange={e=>changeRetention(e.target.checked)}/>Retain existing trading costs</label>
    <p className="text-xs text-text-secondary ml-5">{retainCosts?unchanged?'Your journal’s P/L will remain unchanged.':('Keep the actual fees and commissions for '+retention.positions+' '+(retention.positions===1?'trade':'trades')+', without changing rates for other trades.'):'RR will use the remaining cost evidence or ask for missing rates.'}</p>
   </div>}
   {checking&&<p role="status" className="text-sm">Checking journal impact…</p>}
   {result?.blocked&&!editing&&<div role="alert" className="space-y-1 text-sm text-warning">
    {result.blocked.position&&<p><strong>{result.blocked.position.contract}</strong> · {formatDateTimeEST(result.blocked.position.enterTime)} – {formatDateTimeEST(result.blocked.position.exitTime)}</p>}
    <p>{result.blocked.message}</p>
   </div>}
   {editing&&resolution&&!checking&&<>
    <p className="text-sm text-text-secondary">{resolution.message}</p>
    <TopstepImportQuestions account={request.account} report={resolution.report} records={[]} files={[]} draft={draft} setDraft={setDraft} busy={checking||applying}
     error={error} continueLabel={removing?'Review removal':'Review restoration'} onContinue={next=>{setSubmitted(next.costs);setResult(null);setChecking(true);setEditing(false);setAttempt(n=>n+1);}}/>
    {error&&<button type="button" className={button} onClick={refreshPreview}>Check current history</button>}
   </>}
   {error&&!editing&&<div role="alert" className="space-y-2 text-sm text-warning"><p>{error}</p><button type="button" className={button} onClick={refreshPreview}>Retry preview</button></div>}
   {result?.token&&!editing&&!checking&&<>
    {submitted&&<div className="flex flex-wrap items-center justify-between gap-2 text-sm"><p className="text-text-secondary">The entered rates will be saved when you confirm.</p><button type="button" className={button} disabled={applying} onClick={()=>{setEditing(true);setConfirmed(false);}}>Edit trading costs</button></div>}
    {!quiet&&<Impact result={result}/>}
    {result.confirmation&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={applying} onChange={e=>setConfirmed(e.target.checked)}/>I confirm the remembered Trades fee interpretation: {feeLabels[result.confirmation]}.</label>}
   </>}
   <div className="flex flex-wrap justify-end gap-2">
    <button type="button" data-history-cancel className={button} disabled={applying} onClick={onClose}>{result?.blocked&&!editing?'Close':'Cancel'}</button>
    {!editing&&!result?.blocked&&<button type="button" className={button+(removing?' text-negative':'')} disabled={!result?.token||editing||checking||applying||!!result.confirmation&&!confirmed} onClick={apply}>{applying?'Applying…':label+' file'}</button>}
   </div>
  </div>
 </AppModal>;
}

/** Metadata only; all effects and action tokens come from the scoped server preview. */
function TopstepFileHistory({prefs,preferredAccount,lockedAccount,revision,journal,onChanged,disabled}){
 const [choice,setChoice]=useState(null),[list,setList]=useState(null),[attempt,setAttempt]=useState(0);
 const [request,setRequest]=useState(null),[notice,setNotice]=useState(null),[expandedScope,setExpandedScope]=useState(null);
 const olderId=useId();
 const names=[...new Set(prefs.accounts.map(a=>a.name))].sort();
 const account=lockedAccount?(names.includes(lockedAccount)?lockedAccount:''):names.includes(choice)?choice:choice===''?'':names.includes(preferredAccount)?preferredAccount:names.length===1?names[0]:'';
 const scopeKey=JSON.stringify([prefs.profile,account]);
 const key=JSON.stringify([scopeKey,revision,attempt]);
 const refresh=()=>setAttempt(n=>n+1);
 const expanded=expandedScope===scopeKey;
 useEffect(()=>{
  if(!account)return;
  let current=true;
  journal('/batches?sourceAccount='+encodeURIComponent(account)).then(value=>{
   if(!Array.isArray(value.batches))throw Error('Could not read saved files.');
   if(current)setList({scopeKey,key,batches:[...value.batches].reverse()});
  }).catch(e=>{
   if(current)setList(previous=>({scopeKey,key,batches:previous?.scopeKey===scopeKey?previous.batches:[],error:e.message||'Could not read saved files.'}));
  });
  return ()=>{current=false;};
 },[key]);
 // Keep the latest row and disclosure mounted while refreshing. Never display
 // another account's cached metadata or act on an unconfirmed refreshed list.
 const current=list?.scopeKey===scopeKey?list:null;
 const pending=!!account&&current?.key!==key;
 const error=!pending&&current?.error;
 const batches=current?.batches??[];
 const toggleOlder=()=>{
  if(expanded)setExpandedScope(null);
  else{setExpandedScope(scopeKey);refresh();}
 };
 const row=batch=><div key={batch.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
  <div className="min-w-0 flex-1 break-words"><strong>{batch.filename}</strong><p className="text-xs text-text-secondary">{batch.format} · {batch.sourceRows} source rows · Imported {formatDateTimeEST(batch.importedAt)}</p>
   {batch.status==='excluded'?<p className="text-xs text-text-secondary">Removed {formatDateTimeEST(batch.excludedAt)}</p>:<span className="text-xs text-positive">Active</span>}
  </div>
  <button type="button" className={button} disabled={disabled||!!request||pending||!!error} aria-label={(batch.status==='active'?'Remove ':'Restore ')+batch.filename} onClick={()=>setRequest({batch,account,profile:prefs.profile,action:batch.status==='active'?'exclude':'restore'})}>{batch.status==='active'?'Remove':'Restore'}</button>
 </div>;
 const changed=action=>{
  setRequest(null);refresh();
  setNotice({account:action.account,text:action.action==='exclude'?'File removed from the journal. Its original CSV is unchanged. Clear the staged preview if it still contains this file.':'Saved file restored.'});
  onChanged?.();
 };
 return <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-3">
  <div className="flex items-center gap-2"><h3 className="font-semibold">Saved CSV files</h3><InfoTooltip label="About saved CSV files" text="The latest tracked file is shown first. Expand older files to refresh the history. Saved file history is separate from this browser’s staged import. Older CSV history without file tracking remains protected."/></div>
  {!lockedAccount&&names.length>0&&<label className="block text-sm">Saved files account<select className={field} value={account} disabled={!!request||disabled} onChange={e=>{setChoice(e.target.value);setNotice(null);setExpandedScope(null);}}>
   <option value="">Select account</option>{names.map(name=><option key={name} value={name}>{name}</option>)}
  </select></label>}
  {!names.length?<p className="text-sm text-text-secondary">No saved CSV accounts yet.</p>:!account?<p className="text-sm text-text-secondary">Select the account to see its files.</p>:<>
   {pending&&<p role="status" className="text-xs text-text-secondary">{current?'Updating saved files…':'Loading saved files…'}</p>}
   {error&&<div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-warning"><span>{current.error}</span><button type="button" className={button} disabled={!!request||disabled} onClick={refresh}>Retry</button></div>}
   {!pending&&!error&&!batches.length&&<p className="text-sm text-text-secondary">No tracked files for this account.</p>}
   {!!batches.length&&<>
    {row(batches[0])}
    {(batches.length>1||expanded)&&<div className="border-t border-border pt-2 space-y-2">
     <button type="button" className="w-full text-left text-sm text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-accent rounded-sm" aria-expanded={expanded} aria-controls={olderId} disabled={!!request||disabled} onClick={toggleOlder}>
      <span aria-hidden="true">{expanded?'▾':'▸'}</span> Older files ({batches.length-1})
     </button>
     <div id={olderId} hidden={!expanded} role="region" aria-label="Older saved CSV files" tabIndex={expanded?0:undefined} className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-border pr-1 focus-visible:outline focus-visible:outline-accent rounded-sm">
      {expanded&&batches.slice(1).map(row)}
      {expanded&&batches.length===1&&!pending&&!error&&<p className="text-xs text-text-secondary py-2">No older files.</p>}
     </div>
    </div>}
   </>}
  </>}
  {notice?.account===account&&<p role="status" className="text-sm text-positive">{notice.text}</p>}
  {request&&<FileAction request={request} journal={journal} onClose={()=>setRequest(null)} onChanged={changed} onRefresh={refresh}/>}
 </section>;
}
module.exports=TopstepFileHistory;
