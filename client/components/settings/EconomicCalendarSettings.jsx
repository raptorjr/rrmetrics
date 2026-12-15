const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {OPTIONS}=require('../../../shared/economicCalendar');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {FolderIcon}=require('../shared/EconomicCalendarNews');
const labels={impacts:'Expected impact',currencies:'Currencies',categories:'Event types'};
const names={'high':'High','medium':'Medium','low':'Low','non-economic':'Non-economic','GLOBAL':'Global'};
function EconomicCalendarSettings(){
 const [value,setValue]=useState(null),[permission,setPermission]=useState(false),[archivePermission,setArchivePermission]=useState(false),[utc,setUtc]=useState(false),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const dirty=useRef(false),enabled=useRef(false);
 useEffect(()=>{
  const c=new AbortController();
  const load=async()=>{try{const r=await authFetch('/api/economic-calendar/settings',{signal:c.signal}),data=await r.json();if(!r.ok)throw Error(data.error);if(!c.signal.aborted){enabled.current=data.feedEnabled;setValue(old=>dirty.current&&old?{...old,status:data.status}:data);}}catch(e){if(!c.signal.aborted)setError(e.message||'Could not load settings');}};
  void load();const timer=setInterval(load,15000);return()=>{c.abort();clearInterval(timer);};
 },[]);
 const change=(key,list)=>{dirty.current=true;setValue(old=>({...old,filters:{...old.filters,[key]:list}}));};
 const save=async()=>{setBusy(true);setError('');setMessage('');try{
  const r=await authFetch('/api/economic-calendar/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({filters:value.filters,feedEnabled:value.feedEnabled,permissionConfirmed:permission})});
  const data=await r.json();if(!r.ok)throw Error(data.error);dirty.current=false;enabled.current=data.feedEnabled;setValue(data);setMessage('Preferences saved.');setPermission(false);
 }catch(e){setError(e.message||'Save failed');}finally{setBusy(false);}};
 const importArchive=async()=>{setBusy(true);setError('');setMessage('');try{
  const r=await authFetch('/api/economic-calendar/archive',{method:'POST',headers:{'Content-Type':'text/csv','X-RR-Calendar-UTC':'yes','X-RR-Calendar-Permission':'yes'},body:file});
  const data=await r.json();if(!r.ok)throw Error(data.error);setValue(old=>({...old,status:data.status}));setMessage(data.imported.toLocaleString()+' rows processed. Repeated events are merged.');setFile(null);
 }catch(e){setError(e.message||'Import failed');}finally{setBusy(false);}};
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
   <div className="rounded-lg border border-border p-4 space-y-3">
    <h4 className="font-medium text-sm">Forex Factory weekly feed</h4>
    <p className="text-xs text-text-secondary">Babylon checks once per hour and keeps saved history locally. No browser or broker connection is needed. Data is not bundled with RR Metrics. <a className="underline" href="https://www.forexfactory.com/notices" target="_blank" rel="noreferrer">Source terms</a></p>
    <label className="flex gap-2 items-center text-sm"><input type="checkbox" disabled={busy} checked={value.feedEnabled} onChange={e=>{dirty.current=true;setValue(v=>({...v,feedEnabled:e.target.checked}));}}/>Collect and retain weekly events</label>
    {value.feedEnabled&&!enabled.current&&<label className="flex gap-2 text-xs text-text-secondary"><input type="checkbox" checked={permission} onChange={e=>setPermission(e.target.checked)}/>I have permission to download and retain this source data.</label>}
    <p className="text-xs text-text-secondary">Last successful download: {value.status.lastSuccess==null?'Not yet collected':formatDateTimeEST(value.status.lastSuccess)}</p>
    {value.status.error&&<p className="text-xs text-warning">{value.status.error}</p>}
    <button type="button" className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm disabled:opacity-50" disabled={busy||value.feedEnabled&&!enabled.current&&!permission} onClick={()=>void save()}>Save preferences</button>
   </div>
   <div className="rounded-lg border border-border p-4 space-y-3">
    <h4 className="font-medium text-sm">Historical archive</h4>
    <p className="text-xs text-text-secondary">Import the unzipped chronological UTC CSV from the <a className="underline" href="https://www.forexfactory.com/thread/549773-plot-news-downloader-version-400" target="_blank" rel="noreferrer">Hanover archive</a>. Import only data you have permission to retain.</p>
    <p className="text-sm">{value.status.count.toLocaleString()} stored events{value.status.earliest!=null?' · '+formatDateTimeEST(value.status.earliest)+' – '+formatDateTimeEST(value.status.latest):''}</p>
    <p className="text-xs text-text-muted">Observed date range, not proof of complete coverage.</p>
    <input aria-label="Historical UTC CSV" type="file" accept=".csv,text/csv" onChange={e=>setFile(e.target.files?.[0]||null)} className="block w-full text-xs"/>
    <label className="flex gap-2 text-xs"><input type="checkbox" checked={utc} onChange={e=>setUtc(e.target.checked)}/>This CSV uses UTC timestamps.</label>
    <label className="flex gap-2 text-xs"><input type="checkbox" checked={archivePermission} onChange={e=>setArchivePermission(e.target.checked)}/>I have permission to retain the archive.</label>
    <button type="button" className="rounded-lg border border-border bg-bg-input px-3 py-2 text-xs disabled:opacity-50" disabled={busy||!file||!utc||!archivePermission||file.size>32*1024*1024} onClick={()=>void importArchive()}>Import historical CSV</button>
    {file?.size>32*1024*1024&&<p className="text-xs text-warning">File exceeds 32 MB. Import smaller CSV periods.</p>}
   </div>
   {message&&<p role="status" className="text-sm text-positive">{message}</p>}
  </>}
 </section>;
}
module.exports=EconomicCalendarSettings;