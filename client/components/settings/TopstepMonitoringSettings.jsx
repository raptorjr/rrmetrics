const React=require('react');
const {useState,useEffect,useRef}=React;
const InfoTooltip=require('../shared/InfoTooltip');
const AccessResult=require('./TopstepFolderAccess');
const {testDeviceCsvFolder}=require('../../utils/csvFolderAccess');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
function TopstepMonitoringSettings({profile,account,watch,directory,localEnabled,localStatus,disabled,loading,error,onRetry,onMode,onChoose,onStart,onPause,onDisconnect,onConnect,loadChoices,testServer}){
 const mode=watch?.mode??'manual',active=watch?.enabled===true,folder=mode==='browser'?directory?.name:watch?.folder;
 const [result,setResult]=useState(null),[testing,setTesting]=useState(false),generation=useRef(0);
 const [editing,setEditing]=useState(false),[choices,setChoices]=useState(null),[choice,setChoice]=useState(''),[name,setName]=useState('');
 const choiceRequest=useRef(0);
 useEffect(()=>{
  generation.current++;setResult(null);setTesting(false);setEditing(false);
  return()=>{generation.current++;};
 },[profile,account,mode,directory,watch?.folderKey,active]);
 useEffect(()=>{
  if(mode!=='background'||active||(watch?.folder&&!editing))return;
  const req=++choiceRequest.current;setChoices(null);
  loadChoices().then(data=>{
   if(req!==choiceRequest.current)return;
   if(data?.profile!==profile||data?.account!==account||!Array.isArray(data.folders))throw Error('Folder choices changed.');
   if(data.error){setChoices({folders:[],error:data.error});return;}
   setChoices(data);setChoice(data.folders.length?'existing:'+data.folders[0].key:'create');setName(data.suggested??'');
  }).catch(()=>{if(req===choiceRequest.current)setChoices({folders:[],error:'Could not list folders. Check the RR backend and reopen settings.'});});
  return()=>{choiceRequest.current++;};
 },[profile,account,mode,active,watch?.folder,editing]);
 const test=async()=>{
  const req=++generation.current;setTesting(true);setResult(null);
  try{
   const value=mode==='browser'?await testDeviceCsvFolder(directory,typeof window.showDirectoryPicker==='function'):await testServer();
   if(mode==='background'&&(value?.profile!==profile||value.account!==account))throw Error('Folder changed.');
   if(!value||!['reachable','not-configured','unsupported','unavailable'].includes(value.state)||value.state==='reachable'&&(!Number.isInteger(value.csvCount)||!Number.isInteger(value.excluded)||!Array.isArray(value.samples)))throw Error('Invalid access result.');
   if(req===generation.current)setResult(value);
  }catch{if(req===generation.current)setResult({state:'unavailable',message:'Could not check folder access. Check the connection and retry.'});}
  finally{if(req===generation.current)setTesting(false);}
 };
 const working=disabled||loading||testing;
 const connect=async()=>{
  const create=choice==='create',key=create?name.trim():choice.slice('existing:'.length);
  if(!key)return;
  if(await onConnect(key,create)){setEditing(false);setResult(null);}
 };
 return <div className="space-y-3" aria-label="Folder monitoring settings">
  <label className="block text-sm">Monitoring method
   <select className={field} value={mode} disabled={working||active} onChange={e=>onMode(e.target.value)}>
    <option value="manual">Manual imports only</option>
    <option value="browser">Browser monitoring</option>
    <option value="background">Background monitoring</option>
   </select>
  </label>
  {loading&&<p role="status" className="text-xs text-text-secondary">Checking monitoring settings…</p>}
  {error&&<p role="alert" className="text-xs text-warning">{error} <button type="button" className="underline" disabled={working} onClick={onRetry}>Retry</button></p>}
  {mode==='manual'?<p className="text-xs text-text-secondary">Download normally, then select or drop the CSV on the account tile. No folder is monitored.</p>:<>
   <div className="flex items-center justify-between gap-2">
    <strong className="text-sm">{mode==='browser'?'Folder on this device':'Folder on RR backend'}</strong>
    <InfoTooltip label="About selected import folder" text={mode==='browser'?'Choose a dedicated folder for this account. Your browser grants the site read access to the selected folder; RR only reads direct CSV exports and sends their data to its own journal for review. The browser must remain open. Your original files are never changed. Disconnect forgets RR’s saved handle; browser site settings control permissions.':'Choose or create a dedicated subfolder of the administrator-approved import area. The path is on the machine running RR (or its mapped Docker storage), not necessarily your PC. RR reads direct CSV exports for this account only, automatically importing complete records and retaining unresolved files for review. No originals are changed. Trades exports do not identify their account.'}/>
   </div>
   {mode==='browser'?<>
    {directory?<p className="text-sm break-all">{directory.name} · Read only</p>:<p className="text-xs text-text-secondary">Choose a dedicated CSV folder. Selection does not start monitoring.</p>}
    {!active&&<button type="button" disabled={working} className={button} onClick={onChoose}>{directory?'Change browser folder':'Choose browser folder'}</button>}
    {localStatus&&typeof localStatus==='string'&&!localStatus.startsWith('Preview cleared.')&&<p className="text-xs text-text-secondary">{localStatus}</p>}
   </>:<>
    {watch?.folder&&<p className="text-sm break-all" title={watch.folder}>Folder: {watch.folder}</p>}
    {watch?.lastScan&&<p className="text-xs text-text-secondary">Last backend check · {formatDateTimeEST(watch.lastScan)}</p>}
    {watch?.error&&<p role="alert" className="text-xs text-warning">{watch.error}</p>}
    {!active&&watch?.folder&&!editing&&<button type="button" className={button} disabled={working} onClick={()=>setEditing(true)}>Change backend folder</button>}
    {!active&&(!watch?.folder||editing)&&<div className="space-y-2">
     {!choices?<p className="text-xs text-text-secondary">Finding approved folders…</p>:choices.error?<p role="alert" className="text-xs text-warning">{choices.error}</p>:<>
      <p className="text-xs text-text-secondary break-all">Approved folder area: {choices.baseFolder}</p>
      <label className="block text-sm">Backend folder
       <select className={field} value={choice} disabled={working} onChange={e=>setChoice(e.target.value)}>
        {choices.folders.map(f=><option key={f.key} value={'existing:'+f.key}>{f.key}</option>)}
        <option value="create">Create a new folder</option>
       </select>
      </label>
      {choice==='create'&&<label className="block text-sm">Folder name<input className={field} value={name} disabled={working} onChange={e=>setName(e.target.value)} maxLength={100}/></label>}
      <div className="flex gap-2 flex-wrap">
       <button type="button" className={button} disabled={working||(choice==='create'?!/^[a-zA-Z0-9_-]{1,100}$/.test(name.trim()):!choice)} onClick={()=>void connect()}>{choice==='create'?'Create folder':'Connect folder'}</button>
       {editing&&watch?.folder&&<button type="button" className={button} disabled={working} onClick={()=>setEditing(false)}>Cancel</button>}
      </div>
     </>}
    </div>}
   </>}
   {active?<p role="status" className="text-xs text-positive">{mode==='background'?'Monitoring on RR backend (browser can be closed)':localEnabled?'Monitoring in this browser':'Browser monitoring active on another tab or device'}</p>:
    <p className="text-xs text-text-secondary">Not monitoring{folder?' — test access before starting.':'.'}</p>}
   <div className="flex flex-wrap items-center gap-2">
    {folder&&!editing&&<button type="button" className={button} disabled={working} onClick={()=>void test()}>{testing?'Testing folder access…':'Test folder access'}</button>}
    {active?<button type="button" className={button} disabled={working} onClick={onPause}>Pause monitoring</button>:
     folder&&!editing&&<button type="button" className="px-3 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40" disabled={working||result?.state!=='reachable'} onClick={()=>onStart(mode)}>Start monitoring</button>}
    {folder&&!editing&&<button type="button" className={button} disabled={working} onClick={onDisconnect}>Disconnect folder</button>}
   </div>
   {(testing||result)&&<div role="status" aria-label="Folder access results" className="rounded-lg bg-bg-input p-3">
    <AccessResult label={mode==='browser'?'This browser':'RR backend'} result={result}/>
   </div>}
  </>}
 </div>;
}
module.exports=TopstepMonitoringSettings;
