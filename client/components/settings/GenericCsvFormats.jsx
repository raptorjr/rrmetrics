const React=require('react');
const {useState,useEffect,useRef}=React;
const {Settings:SettingsIcon}=require('lucide-react');
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {authFetch}=require('../../helper');
const {FIELD_DEFS}=require('../../utils/genericCsvPreview');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-3 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
async function request(body){
 const response=await authFetch('/api/csv/generic/formats',{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Could not reach saved formats.');
 return data;
}
function useGenericFormats(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[revision,setRevision]=useState(0);
 const active=useRef(false),working=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  let current=true;setLoading(true);setError('');
  request().then(result=>{
   if(!current)return;
   if(typeof result.profile!=='string'||!Array.isArray(result.formats))throw Error('Could not read saved formats.');
   setData(result);
  }).catch(e=>{if(current)setError(e.message||'Could not load saved formats.');}).finally(()=>{if(current)setLoading(false);});
  return()=>{current=false;};
 },[revision]);
 const change=async body=>{
  if(!data||loading||working.current)throw Error('Wait for saved formats to load.');
  working.current=true;setSaving(true);setError('');
  try{
   const result=await request({...body,profile:data.profile});
   if(result.profile!==data.profile||!result.format?.id)throw Error('Could not verify the saved format. Refresh and retry.');
   if(active.current)setData(old=>({...old,formats:[...old.formats.filter(t=>t.id!==result.format.id),result.format].sort((a,b)=>a.name.localeCompare(b.name))}));
   return result.format;
  }catch(e){if(active.current)setError(e.message);throw e;}
  finally{working.current=false;if(active.current)setSaving(false);}
 };
 return {data,error,loading,saving,change,retry:()=>setRevision(n=>n+1)};
}
function FormatDetails({format,store,onClose}){
 const [name,setName]=useState(format.name),[error,setError]=useState('');
 const current=store.data?.formats.find(t=>t.id===format.id)??format;
 const change=async action=>{
  setError('');
  try{await store.change({action,id:current.id,version:current.version,name});onClose();}
  catch(e){setError(e.message);}
 };
 const c=current.definition.conventions;
 return <AppModal title={'CSV format · '+current.name} onCancel={onClose} busy={store.saving}>
  <div className="space-y-3 text-sm">
   <label className="block">Format name<input className={field} maxLength={100} value={name} disabled={current.archived||store.saving} onChange={e=>setName(e.target.value)}/></label>
   <section className="rounded-lg border border-border p-3 space-y-2">
    <div className="flex items-center gap-2"><h3 className="font-semibold">Column mapping</h3><InfoTooltip label="About saved mapping" text="To change mappings, select a CSV using this format, adjust the mapping and save a new version after review. Existing imported trades will never be changed by a format update. Accounts can adopt a new saved revision through their gear."/></div>
    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 text-xs">
     {FIELD_DEFS.filter(f=>current.definition.mapping[f.key]?.mode!=='none').map(f=>{
      const m=current.definition.mapping[f.key];
      return <React.Fragment key={f.key}><dt className="text-text-secondary">{f.label}</dt><dd className="break-words">{m.mode==='column'?m.column:m.mode==='fixed'?'Ask for value':m.mode==='market'?'Market rate':f.calculate}</dd></React.Fragment>;
     })}
    </dl>
   </section>
   <details><summary className="cursor-pointer text-text-secondary">Source format details</summary>
    <dl className="grid grid-cols-[1fr_1fr] gap-2 p-2 text-xs">
     <dt>Number format</dt><dd>{c.decimal==='auto'?'Automatic':c.decimal==='dot'?'Decimal point':'Decimal comma'}</dd>
     <dt>Date order</dt><dd>{c.dateFormat==='auto'?'Automatic':c.dateFormat==='dmy'?'Day / month / year':'Month / day / year'}</dd>
     <dt>Cost sign</dt><dd>{c.costSign==='auto'?'Automatic':c.costSign==='positive'?'Positive charges':'Negative charges'}</dd>
     <dt>Source time zone</dt><dd>{c.zone||'Ask when needed'}</dd>
     <dt>Version</dt><dd>{current.version}</dd>
    </dl>
   </details>
   {error&&<p role="alert" className="text-warning">{error}</p>}
   <div className="flex flex-wrap justify-between gap-2 sticky bottom-0 bg-bg-surface pt-2">
    <button className={button} disabled={store.saving} type="button" onClick={()=>void change(current.archived?'restore':'archive')}>{current.archived?'Restore format':'Archive format'}</button>
    <div className="flex gap-2"><button className={button} disabled={store.saving} type="button" onClick={onClose}>Close</button>
     {!current.archived&&name.trim()!==current.name&&<button className={primary} disabled={store.saving||!name.trim()} type="button" onClick={()=>void change('rename')}>Save name</button>}
    </div>
   </div>
  </div>
 </AppModal>;
}
function GenericCsvFormatManager(){
 const store=useGenericFormats(),[selected,setSelected]=useState(null);
 const formats=store.data?.formats??[],live=formats.filter(t=>!t.archived),archived=formats.filter(t=>t.archived);
 const row=t=><div key={t.id} className="flex items-center gap-3 py-2">
  <span className="flex-1 text-sm break-words min-w-0">{t.name}</span>
  <button type="button" aria-label={'Settings for '+t.name} title="Format settings" className="dashboard-tile-icon-button shrink-0" onClick={()=>setSelected(t)}><SettingsIcon size={17} aria-hidden="true"/></button>
 </div>;
 return <section className="border-t border-border pt-4 space-y-2" aria-label="Saved CSV formats">
  <div className="flex items-center gap-2"><h3 className="font-semibold text-sm">Saved formats</h3><InfoTooltip label="About saved formats" text="Save a format after reviewing a mapped CSV. RR reuses the mapping for matching files; account-specific values must be supplied separately. Archive a format to stop recognizing it, or restore it later."/></div>
  {store.loading?<p role="status" className="text-xs text-text-secondary">Loading saved formats…</p>:store.error?<p role="alert" className="text-xs text-warning">{store.error} <button className="underline" onClick={store.retry}>Retry</button></p>:<>
   {live.length?<div className="divide-y divide-border max-h-64 overflow-auto">{live.map(row)}</div>:<p className="text-sm text-text-secondary">No saved formats yet.</p>}
   {!!archived.length&&<details><summary className="cursor-pointer text-xs text-text-secondary">Archived formats ({archived.length})</summary><div className="max-h-48 overflow-auto divide-y divide-border">{archived.map(row)}</div></details>}
  </>}
  {selected&&<FormatDetails format={selected} store={store} onClose={()=>setSelected(null)}/>}
 </section>;
}
module.exports={useGenericFormats,GenericCsvFormatManager};
