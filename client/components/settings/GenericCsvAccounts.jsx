const React=require('react');
const {useEffect,useRef,useState}=React;
const {FileSpreadsheet,Settings:SettingsIcon}=require('lucide-react');
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {authFetch}=require('../../helper');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-3 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const api='/api/csv/generic';
const fileDrag=e=>Array.from(e.dataTransfer?.types??[]).includes('Files')||!!e.dataTransfer?.files?.length;
async function genericRequest(path,body){
 const response=await authFetch(api+path,{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Generic CSV request failed.');
 return data;
}
function Tile({account,disabled,onFiles,onSettings}){
 const input=useRef(null),[over,setOver]=useState(false);
 const offer=files=>{if(!disabled&&files.length)onFiles(Array.from(files),account??null);};
 return <div data-csv-drop-tile={account?'generic-'+account.id:'generic-new'} className={'relative rounded-xl border p-3 flex flex-col items-center justify-center gap-2 text-center min-w-0 '+(!account?'border-dashed ':'')+(over?'border-accent bg-bg-input':'border-border')}
  onDragOver={e=>{if(!fileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect=disabled?'none':'copy';setOver(!disabled);}}
  onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}}
  onDrop={e=>{if(!fileDrag(e))return;e.preventDefault();e.stopPropagation();setOver(false);offer(e.dataTransfer.files);}}>
  {account&&<button type="button" aria-label={'Settings for '+account.name} title="Account settings" className="absolute top-2 right-2 p-1.5 rounded hover:bg-bg-input disabled:opacity-40" disabled={disabled} onClick={()=>onSettings(account)}><SettingsIcon size={16}/></button>}
  <FileSpreadsheet size={48} className="text-text-secondary mx-auto" aria-hidden="true"/>
  <h3 className="text-sm font-semibold break-all">{account?.name??'New CSV account'}</h3>
  {account&&<p className="text-xs text-text-secondary">{account.currency}{account.lastImport?' · Last import '+formatDateTimeEST(account.lastImport):' · No active files'}</p>}
  <button type="button" className={primary+' w-full text-xs !py-1.5'} disabled={disabled} title="Select or drop a CSV file" onClick={()=>input.current?.click()}>Select CSV file</button>
  <input ref={input} aria-label={account?'CSV file for '+account.name:'Generic CSV file'} type="file" accept=".csv,text/csv" hidden onChange={e=>{offer(e.target.files);e.target.value='';}}/>
 </div>;
}
function AccountHistory({account,onClose,onChanged}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[plan,setPlan]=useState(null);
 const active=useRef(false),working=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  let current=true;setData(null);setError('');
  genericRequest('/batches?accountId='+encodeURIComponent(account.id)).then(result=>{
   if(result.profile!==account.profile||result.accountId!==account.id||!Array.isArray(result.batches))throw Error('Account changed. Reopen settings.');
   if(current)setData(result.batches);
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;};
 },[account.id,account.profile,revision]);
 async function change(batch,action,confirm=false){
  if(working.current||!data)return;
  working.current=true;setBusy(true);setError('');
  try{
   const result=await genericRequest('/batches/'+encodeURIComponent(batch.id)+'/'+(confirm?'apply':'preview'),{profile:account.profile,accountId:account.id,action,...(confirm?{token:plan.token}:{})});
   if(result.profile!==account.profile||result.accountId!==account.id||result.batchId!==batch.id||result.action!==action||!result.token||confirm&&!result.saved)throw Error('Could not verify the file action.');
   if(!active.current)return;
   if(confirm){setPlan(null);setRevision(n=>n+1);onChanged?.();}
   else setPlan({...result,batch});
  }catch(e){if(active.current){setError(e.message);setPlan(null);}}
  finally{working.current=false;if(active.current)setBusy(false);}
 }
 return <AppModal title={'Generic CSV account · '+account.name} onCancel={onClose} busy={busy}>
  <div className="space-y-3 text-sm" onDrop={e=>{e.preventDefault();e.stopPropagation();}}>
   <p className="text-text-secondary">{account.currency} · Format revision {account.formatVersion}</p>
   <h3 className="font-semibold">Saved CSV files</h3>
   {!data&&!error&&<p role="status">Loading file history…</p>}
   {data?.length===0&&<p className="text-text-secondary">No saved files.</p>}
   {data&&<div className="max-h-72 overflow-auto divide-y divide-border">{data.map(b=><div key={b.id} className="py-2 flex items-center justify-between gap-2">
    <div className="min-w-0"><p className="font-medium break-all">{b.filename}</p><p className="text-xs text-text-secondary">{b.sourceRows} source rows · {formatDateTimeEST(b.importedAt)} · {b.status==='excluded'?'Removed':'Active'}</p></div>
    <button type="button" className={button} disabled={busy||!!plan} onClick={()=>void change(b,b.status==='excluded'?'restore':'exclude')}>{b.status==='excluded'?'Restore':'Remove'}</button>
   </div>)}</div>}
   {plan&&<section className="rounded-lg border border-border p-3 space-y-2" aria-label="File action preview">
    <p className="font-semibold break-all">{plan.action==='exclude'?'Remove':'Restore'} {plan.filename}?</p>
    <p>{plan.removedTrades} trades removed · {plan.restoredTrades} restored · {plan.retainedTrades} retained</p>
    <p className="text-xs text-text-secondary">Your original CSV file will remain untouched.</p>
    <div className="flex justify-end gap-2"><button className={button} type="button" disabled={busy} onClick={()=>setPlan(null)}>Cancel action</button><button className={primary} type="button" disabled={busy} onClick={()=>void change(plan.batch,plan.action,true)}>{plan.action==='exclude'?'Confirm removal':'Confirm restore'}</button></div>
   </section>}
   {error&&<p role="alert" className="text-warning break-words">{error} {!data&&<button type="button" className="underline" onClick={()=>setRevision(n=>n+1)}>Retry</button>}</p>}
   <div className="flex justify-end"><button className={button} type="button" disabled={busy} onClick={onClose}>Close</button></div>
  </div>
 </AppModal>;
}
function GenericCsvAccountGroup({disabled,onFiles,revision=0,onChanged}){
 const [accounts,setAccounts]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[history,setHistory]=useState(null);
 useEffect(()=>{
  let active=true;setError('');setAccounts(null);
  genericRequest('/accounts').then(result=>{
   if(typeof result.profile!=='string'||!Array.isArray(result.accounts))throw Error('Could not load Generic CSV accounts.');
   if(active)setAccounts(result.accounts.map(a=>({...a,profile:result.profile})));
  }).catch(e=>{if(active)setError(e.message);});
  return()=>{active=false;};
 },[revision,retry]);
 return <section aria-label="Generic CSV imports" className="rounded-xl border border-border bg-bg-surface p-4 sm:p-5 space-y-3">
  <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">Generic CSV</h2><InfoTooltip label="About generic CSV import" text="Select or drop a completed-trades CSV onto a new or existing account. Review the mapping and confirmed import before saving. Formats are reusable; existing accounts retain their saved revision."/></div>
  {error&&<p role="alert" className="text-warning text-sm">{error} <button className="underline" type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
  {!accounts&&!error&&<p role="status" className="text-xs text-text-secondary">Loading saved accounts…</p>}
  <div className="grid gap-3" style={{gridTemplateColumns:'repeat(auto-fill,minmax(min(100%,14rem),1fr))'}}>
   <Tile disabled={disabled||!!history} onFiles={onFiles}/>
   {accounts?.map(a=><Tile key={a.id} account={a} disabled={disabled||!!history} onFiles={onFiles} onSettings={setHistory}/>)}
  </div>
  {history&&<AccountHistory account={history} onClose={()=>setHistory(null)} onChanged={onChanged}/>}
 </section>;
}
module.exports={GenericCsvAccountGroup,genericRequest};
