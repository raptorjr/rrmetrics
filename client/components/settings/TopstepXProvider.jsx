const React=require('react');
const {useState,useRef,useEffect}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('../shared/AppModal');
const {useDeveloperTools}=require('../../utils/developerTools');
const {formatDateEST,formatTimeEST,formatDateTimeEST}=require('../../utils/dateUtils');
const {ACCOUNT_TYPES,importStatus,accountNote,resultText}=require('../../utils/topstepxTile');
const {TopstepCsvImportEntry}=require('./CsvSandbox');
const HistoryCollectionPanel=require('./HistoryCollectionPanel');
const StoredTradeCheck=require('./StoredTradeCheck');
const box='rounded-lg border border-border bg-bg-input',row='flex items-center gap-3 px-3 py-2 min-h-[52px] '+box,note='text-xs text-text-secondary';
const button='rounded-lg border border-border bg-bg-input px-3 min-h-[44px] text-sm disabled:opacity-40',main='w-full rounded-lg bg-accent text-accent-text px-4 min-h-[44px] text-sm font-semibold disabled:opacity-40';
const inner=button.replace('bg-bg-input','bg-bg-surface');
const field='block w-full mt-1 rounded-lg border border-border bg-bg-input px-3 min-h-[44px] text-base text-text-primary placeholder:text-text-muted';
// Today needs only the time.
const when=iso=>formatDateEST(iso)===formatDateEST(new Date().toISOString())?formatTimeEST(iso):formatDateTimeEST(iso);
const post=async(action,body)=>{
 const response=await authFetch('/api/projectx/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json().catch(()=>({}));if(!response.ok||data.error)throw Error(data.error||'TopstepX could not be reached. Try again.');return data;
};
function Switch({label,text,checked,disabled,onChange}){
 return <div className={row}><div className="flex-1 min-w-0"><span className="block text-sm">{label}</span>{text&&<span className={note}>{text}</span>}</div>
  <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={()=>onChange(!checked)} className={'relative shrink-0 w-11 h-6 rounded-full border border-border transition-colors disabled:opacity-50 '+(checked?'bg-accent':'bg-bg-page')}><span aria-hidden="true" className={'absolute top-[3px] left-[3px] w-4 h-4 rounded-full transition-transform '+(checked?'translate-x-5 bg-accent-text':'bg-text-secondary')}/></button></div>;
}
function AccountRow({account:a,configured,disabled,onTick,onType}){
 const text=accountNote(a,configured);
 return <div className={a.isNew?row.replace('border-border','border-accent'):row} data-journal-account={a.id}>
  <label className="flex flex-1 min-w-0 items-center gap-3 cursor-pointer"><input type="checkbox" className="h-5 w-5 shrink-0" checked={a.selected} disabled={disabled} onChange={e=>onTick(e.target.checked)}/>
   <span className="min-w-0"><span className="block text-sm break-words">{a.name}{a.isNew&&<span className="ml-2 text-xs text-accent">New</span>}</span>{text&&<span className={'block break-words '+note}>{text}</span>}</span></label>
  <select aria-label={'Type of '+a.name} className="shrink-0 max-w-[9rem] rounded-md border border-border bg-bg-surface px-2 py-1.5 text-xs text-text-primary" value={a.type} disabled={disabled} onChange={e=>onType(e.target.value)}>{ACCOUNT_TYPES.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
 </div>;
}
function ConnectForm({onConnected,onCancel}){
 const [username,setUsername]=useState(''),[apiKey,setApiKey]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const submit=async e=>{
  e.preventDefault();if(busy)return;setBusy(true);setError('');
  try{await post('connect',{username:username.trim(),apiKey:apiKey.trim()});setApiKey('');await onConnected();}catch(problem){setError(problem.message);}finally{setBusy(false);}
 };
 return <form className="space-y-3" autoComplete="off" onSubmit={submit}>
  <div><h4 className="text-sm font-semibold">Connect to TopstepX</h4><p className={note+' mt-1'}>Imports your trades automatically and lets you trade in Live. Needs Topstep's API subscription ($29 a month).</p></div>
  <label className="block text-xs text-text-secondary">Username<input className={field} required value={username} placeholder="Your TopstepX username" onChange={e=>setUsername(e.target.value)}/></label>
  <label className="block text-xs text-text-secondary">API key<input className={field} type="password" autoComplete="off" required value={apiKey} placeholder="Your TopstepX API key" onChange={e=>setApiKey(e.target.value)}/></label>
  {error&&<p role="alert" className="text-sm text-warning">{error}</p>}
  <div className="flex gap-2"><button type="submit" className={main} disabled={busy||!username.trim()||!apiKey.trim()}>{busy?'Connecting…':'Connect'}</button>{onCancel&&<button type="button" className={button} disabled={busy} onClick={onCancel}>Cancel</button>}</div>
  <a href="https://help.topstep.com/en/articles/11187768-topstepx-api-access" target="_blank" rel="noopener noreferrer" className="inline-block text-accent text-xs hover:underline">How to get your API key</a>
 </form>;
}
function Connection({conn,titled,refresh,onSyncComplete,onAnother}){
 const askConfirm=useConfirm(),developerTools=useDeveloperTools(),busyRef=useRef(false),mounted=useRef(true);
 // First time: the choice is only sent with the button. Later every tick counts.
 const [draft,setDraft]=useState({}),[busy,setBusy]=useState(''),[error,setError]=useState(''),[result,setResult]=useState(null),[more,setMore]=useState(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const configured=conn.setupCompleted,accounts=conn.accounts.map(a=>({...a,...draft[a.id]})),chosen=accounts.filter(a=>a.selected);
 const change=(id,patch)=>setDraft(d=>({...d,[id]:{...d[id],...patch}}));
 const run=async(what,fn)=>{
  if(busyRef.current)return;busyRef.current=true;setBusy(what);setError('');setResult(null);
  try{await fn();}catch(problem){if(mounted.current)setError(problem.message);}
  finally{busyRef.current=false;if(mounted.current){setDraft({});setBusy('');}}
 };
 const load=async fullHistory=>{const data=await post('sync',{connectionId:conn.connectionId,...(fullHistory?{fullHistory:true}:{})});if(mounted.current)setResult(data);await refresh();onSyncComplete?.();};
 const choose=list=>run('import',async()=>{
  await post('accounts',{connectionId:conn.connectionId,accounts:list.map(a=>({id:a.id,type:a.type}))});await refresh();if(mounted.current)setDraft({});await load(false);
 });
 const edit=(account,patch)=>{
  if(!configured){change(account.id,patch);return;}
  const next=accounts.map(a=>a.id===account.id?{...a,...patch}:a).filter(a=>a.selected);
  // The type of an account that is not imported is remembered when it is ticked.
  if(!next.length){setError('Keep at least one account. To stop imports, turn off "Import trades automatically".');return;}
  change(account.id,patch);if(patch.selected!==undefined||account.selected)void choose(next);
 };
 const everything=async()=>{if(await askConfirm({title:'Import everything again?',message:'RR reads the complete history of the ticked accounts from TopstepX. Trades already in your journal are updated, not added twice. This can take a few minutes.',confirmLabel:'Import again'}))void run('import',()=>load(true));};
 const disconnect=async()=>{
  if(!await askConfirm({title:'Disconnect TopstepX?',message:'Imports and Live stop for this connection. Trades already in your journal stay. If you connect again later, those trades are imported once more and would then appear twice.',confirmLabel:'Disconnect',danger:true}))return;
  void run('disconnect',async()=>{const response=await authFetch('/api/projectx/connections/'+conn.connectionId,{method:'DELETE'}),data=await response.json();if(!response.ok||data.error)throw Error(data.error||'Could not disconnect.');await refresh();});
 };
 const importing=busy==='import'&&configured,status=configured?importStatus(conn,importing,when):null;
 const warnings=result?.warnings??conn.autoSyncLastResult?.warnings??[];
 return <div className="space-y-4" data-topstepx-connection={conn.connectionId}>
  {titled&&<h4 className="text-sm font-semibold break-words">{(conn.label||'TopstepX').replace(/^TopstepX — /,'')}</h4>}
  {status&&<div role="status" className="text-sm"><p className={status.tone==='warning'?'text-warning':'text-text-secondary'}>{status.text}</p>{result&&!importing&&<p className="text-positive">{resultText(result)}</p>}</div>}
  {error&&<p role="alert" className="text-sm text-warning">{error}</p>}
  {configured&&warnings.length>0&&<details className="text-xs text-warning"><summary className="cursor-pointer">Some trades could not be put together safely ({warnings.length})</summary><ul className="mt-2 list-disc space-y-1 pl-4 max-h-72 overflow-y-auto">{warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
  {configured&&<div className="space-y-1.5">
   <Switch label="Import trades automatically" checked={conn.autoSyncEnabled} disabled={!!busy} onChange={enabled=>run('setting',async()=>{await post('auto-sync',{connectionId:conn.connectionId,enabled});await refresh();})}/>
   <Switch label="Use in Live" checked={conn.liveEnabled!==false} disabled={!!busy} onChange={enabled=>run('setting',async()=>{await post('live-settings',{connectionId:conn.connectionId,enabled});await refresh();})}/>
  </div>}
  <div className="space-y-1.5"><h4 className="text-sm font-semibold">Accounts in your journal</h4>
   {!configured&&<p className={note}>Tick the accounts to import.</p>}
   {!accounts.length&&<p className={note}>{conn.expired?'The accounts appear when TopstepX accepts the sign-in again.':'TopstepX shows no accounts for this sign-in yet.'}</p>}
   {accounts.map(a=><AccountRow key={a.id} account={a} configured={configured} disabled={!!busy||!!conn.autoSyncStartedAt} onTick={selected=>edit(a,{selected})} onType={type=>edit(a,{type})}/>)}
  </div>
  {!configured&&<button type="button" className={main} disabled={!!busy||!chosen.length} onClick={()=>choose(chosen)}>{busy?'Importing all trades…':chosen.length===1?'Import 1 account':'Import '+chosen.length+' accounts'}</button>}
  {configured&&<button type="button" className={button+' w-full'} disabled={!!busy||!!conn.autoSyncStartedAt} onClick={()=>run('import',()=>load(false))}>{importing?'Importing trades…':'Check for new trades now'}</button>}
  <div className={box}><button type="button" className="flex w-full items-center gap-3 px-3 min-h-[44px] text-sm text-left" aria-expanded={more} onClick={()=>setMore(v=>!v)}><span className="flex-1">More</span><svg className={'text-text-secondary '+(more?'rotate-180':'')} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
   {more&&<div className="space-y-4 border-t border-border p-3">
    <TopstepCsvImportEntry/>
    {conn.liveEnabled!==false&&conn.configured&&<HistoryCollectionPanel connectionId={conn.connectionId}/>}
    {configured&&developerTools&&<StoredTradeCheck connectionId={conn.connectionId}/>}
    <div className="flex flex-wrap gap-2">{configured&&<button type="button" className={inner} disabled={!!busy} onClick={everything}>Import everything again</button>}<button type="button" className={inner} disabled={!!busy} onClick={onAnother}>Connect another login</button><button type="button" className={inner+' text-negative'} disabled={!!busy} onClick={disconnect}>Disconnect</button></div>
   </div>}
  </div>
 </div>;
}
// `connections` is null until the first answer.
function TopstepXProvider({connections,refresh,onSyncComplete}){
 const [adding,setAdding]=useState(false);
 const list=connections??[],working=list.filter(c=>c.configured&&!c.expired).length;
 return <div className="mt-3 max-w-2xl rounded-xl border border-border bg-bg-surface p-5 space-y-5" data-topstepx-tile>
  <div className="flex items-center gap-3"><img src="/assets/img/topstep.png" alt="" className="w-10 h-10 rounded-lg object-contain"/><h3 className="flex-1 font-semibold">TopstepX</h3>
   {connections&&<span className={'text-xs '+(!list.length?'text-text-secondary':working===list.length?'text-positive':'text-warning')}>{!list.length?'Not connected':working===list.length?'Connected':'Sign-in problem'}</span>}</div>
  {!connections?<p role="status" className={note}>Loading…</p>:<>
   {list.map((conn,i)=><div key={conn.connectionId} className={i?'border-t border-border pt-5':''}><Connection conn={conn} titled={list.length>1} refresh={refresh} onSyncComplete={onSyncComplete} onAnother={()=>setAdding(true)}/></div>)}
   {(!list.length||adding)&&<div className={list.length?'border-t border-border pt-5':''}><ConnectForm onConnected={async()=>{setAdding(false);await refresh();}} onCancel={adding?()=>setAdding(false):undefined}/></div>}
   {!list.length&&<div className="border-t border-border pt-5 space-y-3" data-topstepx-csv><div><h4 className="text-sm font-semibold">Import CSV files</h4><p className={note+' mt-1'}>For journaling without the API subscription. Export the files from TopstepX and add them under Tools → CSV import.</p></div><TopstepCsvImportEntry/></div>}
  </>}
 </div>;
}
module.exports=TopstepXProvider;
