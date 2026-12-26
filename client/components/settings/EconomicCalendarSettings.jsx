const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {OPTIONS}=require('../../../shared/economicCalendar');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {FolderIcon}=require('../shared/EconomicCalendarNews');
const labels={impacts:'Expected impact',currencies:'Currencies',categories:'Event types'};
const names={'high':'High','medium':'Medium','low':'Low','non-economic':'Non-economic','GLOBAL':'Global'};
function EventStats({stats}){
 return <p className="text-sm">{(stats?.count??0).toLocaleString()} stored events{stats?.earliest!=null?' · '+formatDateTimeEST(stats.earliest)+' – '+formatDateTimeEST(stats.latest):''}</p>;
}
function EconomicCalendarSettings(){
 const [value,setValue]=useState(null),[file,setFile]=useState(null),[busy,setBusy]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[importError,setImportError]=useState(''),[importMessage,setImportMessage]=useState('');
 const dirty=useRef(false),archiveInput=useRef(null);
 const importing=busy==='import';
 useEffect(()=>{
  const c=new AbortController();
  const load=async()=>{try{const r=await authFetch('/api/economic-calendar/settings',{signal:c.signal}),data=await r.json();if(!r.ok)throw Error(data.error);if(!c.signal.aborted){setValue(old=>dirty.current&&old?{...old,status:data.status}:data);}}catch(e){if(!c.signal.aborted)setError(e.message||'Could not load settings');}};
  void load();const timer=setInterval(load,15000);return()=>{c.abort();clearInterval(timer);};
 },[]);
 const change=(key,list)=>{dirty.current=true;setValue(old=>({...old,filters:{...old.filters,[key]:list}}));};
 const save=async()=>{if(busy)return;setBusy('save');setError('');setMessage('');try{
  const r=await authFetch('/api/economic-calendar/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({filters:value.filters,feedEnabled:value.feedEnabled})});
  const data=await r.json();if(!r.ok)throw Error(data.error);dirty.current=false;setValue(data);setMessage('Preferences saved.');
 }catch(e){setError(e.message||'Save failed');}finally{setBusy(null);}};
 const importArchive=async()=>{if(busy||!file)return;setBusy('import');setImportError('');setImportMessage('');try{
  const r=await authFetch('/api/economic-calendar/archive',{method:'POST',headers:{'Content-Type':'text/csv','X-RR-Calendar-Filename':encodeURIComponent(file.name)},body:file});
  const data=await r.json();if(!r.ok)throw Error(data.error);setValue(old=>({...old,status:data.status}));setImportMessage(data.imported.toLocaleString()+' rows processed. Repeated events are merged.');setFile(null);if(archiveInput.current)archiveInput.current.value='';
 }catch(e){setImportError(e.message||'Import failed');}finally{setBusy(null);}};
 return <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-5">
  <div><h3 className="font-semibold">Economic Calendar</h3><p className="text-sm text-text-secondary">Shared filters for calendar and future chart indicators. Collection retains all available events, independent of these filters.</p></div>
  {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
  {!value?<p className="text-sm text-text-secondary">Loading calendar settings…</p>:<>
   <div className="grid gap-4 md:grid-cols-2">
    {Object.entries(OPTIONS).map(([key,options])=><fieldset key={key} className="rounded-lg border border-border p-3" disabled={busy}>
     <legend className="px-1 text-sm font-medium">{labels[key]}</legend>
     <div className="flex gap-3 mb-2 text-xs"><button type="button" className="text-accent" onClick={()=>change(key,[...options])}>All</button><button type="button" className="text-accent" onClick={()=>change(key,[])}>None</button></div>
     <div className="grid grid-cols-2 gap-2">{options.map(option=><label className="flex gap-2 items-center text-sm" key={option}><input type="checkbox" checked={value.filters[key].includes(option)} onChange={e=>change(key,e.target.checked?[...value.filters[key],option]:value.filters[key].filter(x=>x!==option))}/>{key==='impacts'&&<FolderIcon impact={option}/>}<span>{names[option]||option}</span></label>)}</div>
    </fieldset>)}
   </div>
   <div className="rounded-lg border border-border p-4 space-y-3" data-rr-calendar-source="weekly">
    <h4 className="font-medium text-sm">Forex Factory weekly feed</h4>
    <p className="text-xs text-text-secondary">The server checks once per hour and keeps saved history locally. No browser or broker connection is needed. Data is not bundled with RR Metrics. Enable collection only if you are permitted to retain the source data. <a className="underline" href="https://www.forexfactory.com/notices" target="_blank" rel="noreferrer">Source terms</a></p>
    <label className="flex gap-2 items-center text-sm"><input type="checkbox" disabled={busy} checked={value.feedEnabled} onChange={e=>{dirty.current=true;setValue(v=>({...v,feedEnabled:e.target.checked}));}}/>Collect and retain weekly events</label>
    <p className="text-xs text-text-secondary">Last successful download: {value.status.lastSuccess==null?'Not yet collected':formatDateTimeEST(value.status.lastSuccess)}</p>
    <EventStats stats={value.status.sources?.find(s=>s.source==='weekly')}/>
    <p className="text-xs text-text-secondary">Next scheduled download: {!value.feedEnabled?'Collection disabled':value.status.nextAttempt> Date.now()?formatDateTimeEST(value.status.nextAttempt):'Next background check'}</p>
    {value.status.error&&<p className="text-xs text-warning">{value.status.error}</p>}
    <button type="button" className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm disabled:opacity-50" disabled={busy} onClick={()=>void save()}>Save preferences</button>
   </div>
   <div className="rounded-lg border border-border p-4 space-y-3" data-rr-calendar-source="archive">
    <h4 className="font-medium text-sm">Historical archive</h4>
    <p className="text-xs text-text-secondary">Import the unzipped chronological UTC CSV from the <a className="underline" href="https://www.forexfactory.com/thread/549773-plot-news-downloader-version-400" target="_blank" rel="noreferrer">Hanover archive</a>. Select the file ending in UTC.csv; RR Metrics detects its time zone from the filename and validates the contents. Import only data you are permitted to use.</p>
    <p className="text-xs text-text-secondary">Last successful import: {value.status.lastImport!=null?formatDateTimeEST(value.status.lastImport):value.status.sources?.find(s=>s.source==='archive')?.count?'Import time not recorded':'Not yet imported'}</p>
    <EventStats stats={value.status.sources?.find(s=>s.source==='archive')}/>
    <p className="text-xs text-text-muted">Observed date range, not proof of complete coverage. Historical events are available in the regular Dashboard calendar.</p>
    {importError&&<p role="alert" className="text-xs text-negative">{importError}</p>}
    {importMessage&&<p role="status" className="text-xs text-positive">{importMessage}</p>}
    <input ref={archiveInput} disabled={!!busy} aria-label="Historical UTC CSV" type="file" accept=".csv,text/csv" onChange={e=>setFile(e.target.files?.[0]||null)} className="block w-full text-xs"/>
    {file&&!/\bUTC(?: \(\d+\))?\.csv$/i.test(file.name)&&<p role="alert" className="text-xs text-warning">Select the UTC version of the archive. The NYC version cannot be imported as UTC.</p>}
    <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-border bg-bg-input px-3 py-2 text-xs disabled:opacity-50" disabled={!!busy||!file||!/\bUTC(?: \(\d+\))?\.csv$/i.test(file.name)||file.size>32*1024*1024} aria-busy={importing} onClick={()=>void importArchive()}>
     {importing&&<span aria-hidden="true" data-rr-import-spinner className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin"/>}
     {importing?'Importing historical CSV…':'Import historical CSV'}
    </button>
    {importing&&<p role="status" className="text-xs text-text-secondary">Uploading, validating and saving events. Large archives may take a while.</p>}
    {file?.size>32*1024*1024&&<p className="text-xs text-warning">File exceeds 32 MB. Import smaller CSV periods.</p>}
   </div>
   <div className="rounded-lg border border-border p-4 space-y-1" data-rr-calendar-source="combined"><h4 className="font-medium text-sm">Combined database</h4><EventStats stats={value.status}/><p className="text-xs text-text-muted">Unique normalized events. Matches between the two sources are counted once; observed dates do not guarantee complete coverage.</p></div>
   {message&&<p role="status" className="text-sm text-positive">{message}</p>}
  </>}
 </section>;
}
module.exports=EconomicCalendarSettings;