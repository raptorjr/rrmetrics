const React=require('react');
const {createContext,useContext,useState,useRef,useEffect,useMemo}=React;
const {MAX_BYTES,readCsvFile,createStaging,createFolderScanner}=require('../../utils/csvImportSandbox');
const {adapters,analyze,discoverCostMarkets,resolveCostRates,reconcileTestPositions}=require('../../utils/topstepCsvAdapter');
const {formatDateTimeEST,formatTimeEST}=require('../../utils/dateUtils');
const InfoTooltip=require('../shared/InfoTooltip');
const CsvTestJournalPanel=require('./CsvTestJournalPanel');
const TopstepFileHistory=require('./TopstepFileHistory');
const {restoreCsvFolder,rememberCsvFolder}=require('../../utils/csvFolderPermission');
const {AppModal}=require('../shared/AppModal');
const {authFetch}=require('../../helper');
async function journal(path='',data){
 const response=await authFetch('/api/csv/topstep'+path,{cache:'no-store',...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Could not reach the journal. Retry the import.');
 return result;
}
const Context=createContext(null);
const initial=()=>({tradesAccount:'',feeMode:'unknown',costs:{}});
const empty={records:[],history:[],files:[]};
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
const money=v=>v==null?'Unknown':v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
function CsvSandboxProvider({children}){
 const [requested,setRequested]=useState(false);
 const [prefs,setPrefs]=useState(null),[prefsError,setPrefsError]=useState('');
 const store=useRef(null);if(!store.current)store.current=createStaging();
 const [snapshot,setSnapshot]=useState(empty),[config,setConfig]=useState(initial),configRef=useRef(config);
 const [directory,setDirectory]=useState(null),[enabled,setEnabled]=useState(false),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 const manualWaiting=useRef(new Map());
 const manualBusy=useRef(false),alive=useRef(true),epoch=useRef(0),folderEpoch=useRef(0);
 const publish=()=>{if(alive.current)setSnapshot(store.current.snapshot());};
 const accept=(name,raw,error)=>{
  if(!alive.current)return;
  const result=error?store.current.reject(name,error):store.current.import(raw.text,name,adapters,configRef.current,raw);publish();return result;
 };
 const scanner=useRef(null);if(!scanner.current)scanner.current=createFolderScanner({read:readCsvFile,accept});
 const configure=changes=>{
  const previous=configRef.current,next={...previous,...changes};
  if(store.current.snapshot().records.some(r=>r.format==='TopstepX Trades')&&next.tradesAccount!==previous.tradesAccount)return;
  configRef.current=next;setConfig(next);
  // Only a committed account mapping retries files awaiting that setting.
  if(next.tradesAccount?.trim()&&next.tradesAccount!==previous.tradesAccount){scanner.current.retryWaiting('account-required');void scan();void retryManual();}
 };
 const scan=async()=>{
  if(!directory||!enabled)return;
  const current=folderEpoch.current;
  try{
   if(directory.queryPermission&&await directory.queryPermission({mode:'read'})!=='granted')throw Error('Folder permission is no longer granted. Select the folder again.');
   if(current!==folderEpoch.current||!alive.current)return;
   await scanner.current.scan(directory);
   if(alive.current&&current===folderEpoch.current)setStatus({kind:'monitoring',at:Date.now()});
  }catch(e){if(alive.current&&current===folderEpoch.current){setStatus(e.message||'Folder could not be read.');setEnabled(false);}}
 };
 useEffect(()=>{
  if(!enabled||!directory)return;
  void scan();
  const timer=setInterval(()=>void scan(),5000),focus=()=>void scan();
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);
  return()=>{clearInterval(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);folderEpoch.current++;scanner.current.reset();};
 },[enabled,directory]);
 useEffect(()=>{
  alive.current=true;let active=true;
  if(requested)journal().then(data=>{
   if(!active)return;
   setPrefs(data);
   configure({costs:Object.assign({},...data.accounts.map(a=>a.costs))});
   return restoreCsvFolder(data.profile).then(handle=>{if(active&&alive.current&&!directory&&handle){setDirectory(handle);setStatus('Remembered folder. Configure the Trades account if needed, then resume monitoring.');}}).catch(()=>{});
  }).catch(()=>{if(active)setPrefsError('Could not load Topstep preferences. Reload before importing.');});
  return()=>{active=false;alive.current=false;epoch.current++;folderEpoch.current++;scanner.current.reset();};
 },[requested]);
 const choose=async()=>{
  if(typeof window.showDirectoryPicker!=='function'){setStatus('Folder selection requires a supported browser such as Chrome or Edge on HTTPS or localhost. Use manual upload instead.');return;}
  try{
   const handle=await window.showDirectoryPicker({mode:'read',id:'rr-csv-sandbox'});
   if(!alive.current)return;
   scanner.current.reset();folderEpoch.current++;setDirectory(handle);setEnabled(true);setStatus('Waiting for stable files…');
   if(prefs)rememberCsvFolder(handle,prefs.profile).catch(()=>{});
  }catch(e){if(e.name!=='AbortError')setStatus('Folder access was not granted. Manual upload is available.');}
 };
 const retryManual=()=>{
  if(configRef.current.tradesAccount&&manualWaiting.current.size)return add(manualWaiting.current.values());
 };
 const add=async files=>{
  if(manualBusy.current)return;manualBusy.current=true;setBusy(true);
  const current=epoch.current;
  try{
   for(const file of Array.from(files)){
    if(current!==epoch.current||!alive.current)return;
    manualWaiting.current.delete(file.name);
    if(!file.name.toLowerCase().endsWith('.csv')){setStatus('Only CSV files are supported.');continue;}
    if(file.size>MAX_BYTES){setStatus(file.name+': File exceeds 8 MB.');continue;}
    try{
     const raw=await readCsvFile(file);
     if(current!==epoch.current||!alive.current)return;
     const result=accept(file.name,raw);
     if(result?.code==='account-required'){
      const waiting=manualWaiting.current;
      waiting.set(file.name,file);
      // Keep the same bounded history as the staging panel.
      if(waiting.size>100)waiting.delete(waiting.keys().next().value);
     }
    }
    catch{if(alive.current)setStatus('Could not read '+file.name);}
   }
  }finally{
   manualBusy.current=false;
   if(alive.current){setBusy(false);void retryManual();}
  }
 };
 const clear=()=>{manualWaiting.current.clear();epoch.current++;folderEpoch.current++;setEnabled(false);scanner.current.reset();store.current.clear();const next={...configRef.current,tradesAccount:'',feeMode:'unknown'};configRef.current=next;setConfig(next);publish();setStatus('Preview cleared. Monitoring paused; choose an account before resuming. Saved journals are unchanged.');};
 const resume=async()=>{
  if(!directory)return;
  try{
   if(directory.requestPermission&&await directory.requestPermission({mode:'read'})!=='granted'){setStatus('Folder access was not granted. Select the folder again.');return;}
   if(!alive.current)return;scanner.current.reset();setEnabled(true);
  }catch{setStatus('Folder access could not be restored. Select the folder again.');}
 };
 const accounts=useMemo(()=>[...new Set(snapshot.records.filter(r=>r.format==='TopstepX Orders').map(r=>r.account))].sort(),[snapshot]);
 const results=useMemo(()=>analyze(snapshot.records,config),[snapshot,config]);
 return <Context.Provider value={{setRequested,prefs,prefsError,setPrefs,snapshot,config,configure,directory,enabled,status,busy,choose,add,clear,accounts,results,pause:()=>{folderEpoch.current++;scanner.current.reset();setEnabled(false);setStatus('Monitoring paused.');},resume,retry:()=>{scanner.current.reset();setStatus('Retrying on next scan…');}}}>{children}</Context.Provider>;
}
function CsvSandboxPanel({triggerReload}){
 const s=useContext(Context),input=useRef(null),[drag,setDrag]=useState(false),[manualAccount,setManualAccount]=useState(false),[manualDraft,setManualDraft]=useState('');
 useEffect(()=>{s?.setRequested(true);},[]);
 if(!s)return null;
 const {snapshot,config,configure,results,prefs,prefsError,setPrefs}=s;
 const [help,setHelp]=useState(false),[helpError,setHelpError]=useState('');
 const [choice,setChoice]=useState(''),[preview,setPreview]=useState(null),[error,setError]=useState(''),[saved,setSaved]=useState(null),[saving,setSaving]=useState(false);
 const [historyRevision,setHistoryRevision]=useState(0);
 const names=useMemo(()=>[...new Set(snapshot.records.map(r=>r.account))],[snapshot.records]);
 const source=names.length===1?names[0]:names.includes(choice)?choice:'';
 const options=[...new Set([...s.accounts,...(prefs?.providerAccounts||[]),...(prefs?.accounts||[]).map(a=>a.name)])];
 const confirmAccount=tradesAccount=>{
  const remembered=prefs.accounts.find(a=>a.name===tradesAccount);
  configure({tradesAccount,feeMode:remembered?.feeMode??'unknown'});
 };
 const batch=useMemo(()=>source&&prefs?{sourceAccount:source,files:snapshot.files.filter(f=>f.accounts.includes(source)).map(({name,base64})=>({name,base64})),
  profile:prefs.profile,feeMode:config.tradesAccount===source?config.feeMode:'unknown',costs:config.costs}:null,[source,prefs,snapshot.files,config]);
 useEffect(()=>{
  let current=true;
  setError('');setPreview(null);
  if(!batch)return;
  const timer=setTimeout(()=>journal('/preview',batch).then(result=>{
   if(!current)return;
   if(result.settings.feeMode!=='unknown'&&batch.feeMode==='unknown'&&source===config.tradesAccount){
    configure({feeMode:result.settings.feeMode});return;
   }
   setPreview({batch,result});
  }).catch(e=>{if(current)setError(e.message);}),250);
  return ()=>{current=false;clearTimeout(timer);};
 },[batch]);
 const report=preview?.batch===batch?preview.result:null;
 const save=async()=>{
  if(!report||saving)return;
  setSaving(true);setError('');
  try{
   const result=await journal('/import',{...batch,token:report.token});
   setSaved(result);
   setPrefs(old=>({...old,accounts:[...old.accounts.filter(a=>a.name!==source),{name:source,...result.settings}]}));
   setHistoryRevision(n=>n+1);
   triggerReload?.();
  }catch(e){setError(e.message);setPreview(null);}finally{setSaving(false);}
 };
 const dismiss=async()=>{
  if(!prefs.acknowledged){
   try{await journal('/help',{});setPrefs(old=>({...old,acknowledged:true}));}
   catch{setHelpError('Could not remember this choice. Reload and try again.');return;}
  }
  setHelp(false);
 };
 if(!prefs)return <p role="status">{prefsError||'Loading Topstep settings…'}</p>;
 const combined=reconcileTestPositions(snapshot.records,config);
 const reported=combined.positions.filter(p=>p.costSource==='reported').length;
 const totalNet=combined.positions.reduce((n,p)=>n+p.net,0);
 const latestFiles=[...new Map([...snapshot.history].reverse().map(h=>[h.name,h])).values()];
 const fileProblems=latestFiles.filter(h=>h.status!=='Imported');
 const markets=discoverCostMarkets(snapshot.records),rates=resolveCostRates(snapshot.records,config);
 const accountLocked=snapshot.records.some(r=>r.format==='TopstepX Trades');
 const useManual=manualAccount||(!options.includes(config.tradesAccount)&&!!config.tradesAccount);
 const selectedAccount=useManual?'manual':config.tradesAccount?'known:'+config.tradesAccount:'';
 return <div className="space-y-4">
 <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-3">
  <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-semibold">TopstepX CSV</h2>
   <button className={button} type="button" onClick={()=>setHelp(true)}>Import guide</button>
  </div>
  {(help||!prefs.acknowledged)&&<AppModal title="Import TopstepX history" onCancel={dismiss}>
   <div className="space-y-3 text-sm">
    <p><strong>Start with Trades</strong> for completed trades, gross P/L, fees and commissions. It has no account name or detailed order history. Confirm the exact Topstep account name before importing.</p>
    <p><strong>Orders</strong> identifies the account and includes filled, cancelled and rejected orders. RR reconstructs positions from fills and estimates trading costs for net P/L.</p>
    <p>For the first import, use both exports for the same account and dates if available. RR checks matching fills and learns consistent rates from Trades. Either file works alone. Overlapping imports reuse existing positions.</p>
    <p>Use one account per folder. Folder access stays on this device. Resume monitoring after reopening and review the destination before saving.</p>
    {helpError&&<p role="alert">{helpError}</p>}
    <button type="button" className={button} onClick={dismiss}>Got it</button>
   </div>
  </AppModal>}
  <div className="flex flex-wrap items-center gap-2"><button type="button" className={button} onClick={s.choose}>Choose import folder</button>{s.directory&&<><span className="text-sm">{s.directory.name} · Read only</span><button type="button" className={button} onClick={s.enabled?s.pause:s.resume}>{s.enabled?'Pause monitoring':'Resume monitoring'}</button>{s.enabled&&<button type="button" className={button} onClick={s.retry}>Rescan folder</button>}</>}</div>
  <p role="status" className="text-xs text-text-secondary">{s.status?.kind==='monitoring'?'Monitoring · '+formatTimeEST(s.status.at):s.status||'Choose a folder or drop CSV files below. Monitoring continues while navigating RR.'}</p>
  <div className={'rounded-xl border border-dashed p-5 text-center space-y-2 '+(drag?'border-accent':'border-border')} onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);void s.add(e.dataTransfer.files);}}>
   <p className="font-medium">Drop TopstepX CSV files here</p><button type="button" disabled={s.busy} className={button} onClick={()=>input.current?.click()}>Select CSV files</button>
   <input ref={input} type="file" accept=".csv,text/csv" multiple hidden onChange={e=>{void s.add(e.target.files);e.target.value='';}}/>
  </div>
 </section>
 <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-3">
  <h3 className="font-semibold">Account and costs</h3>
  <label className="block text-sm">Trades export account<select className={field} value={selectedAccount} disabled={accountLocked} onChange={e=>{const value=e.target.value;setManualAccount(value==='manual');setManualDraft('');confirmAccount(value.startsWith('known:')?value.slice(6):'');}}><option value="">Select account</option>{options.map(a=><option key={a} value={'known:'+a}>{a}</option>)}<option value="manual">Enter account manually…</option></select></label>
  {useManual&&<div className="flex flex-wrap items-end gap-2"><label className="block text-sm flex-1">Account name<input className={field} value={accountLocked?config.tradesAccount:manualDraft||config.tradesAccount} disabled={accountLocked} onChange={e=>setManualDraft(e.target.value)} placeholder="Exact account name"/></label>{!accountLocked&&<button type="button" className={button} disabled={!manualDraft.trim()||manualDraft.trim().length>250} onClick={()=>confirmAccount(manualDraft.trim())}>Use account</button>}</div>}
  <p className="text-xs text-text-secondary">Trades has no account name. Confirm the exact Topstep name to retry waiting files. Clear the preview to change accounts.</p>
  <details className="space-y-3"><summary className="cursor-pointer text-sm font-medium">Trading cost settings{(report?.issues??combined.issues).some(i=>/cost|fee/i.test(i.reason))?' · action needed':''}</summary>
  <label className="block text-sm">Trades fee interpretation<select className={field} value={config.feeMode} onChange={e=>configure({feeMode:e.target.value})}><option value="unknown">Not verified — show gross P/L only</option><option value="inclusive">Fees already include commissions</option><option value="separate">Fees and commissions are separate</option></select></label>
  <div className="space-y-2">
   <h4 className="text-sm font-medium">Trading costs by detected market</h4>
   <p className="text-xs text-text-secondary">For Orders exports only. Rates in USD per contract per side are filled from consistent Trades rows when available; edit to override. Enter 0 for an explicitly zero cost. Reported Trades costs are not changed. Rates are isolated to the selected account and market.</p>
   {!markets.length&&<p className="text-sm text-text-secondary">Import a file to discover its markets.</p>}
   {markets.map(m=>{
    const rate=config.costs[m.key]??{},resolved=rates.get(m.key),fee=resolved.fee.value,commission=resolved.commission.value;
    const update=(field,value)=>configure({costs:{...config.costs,[m.key]:{...rate,[field]:value}}});
    const reset=()=>configure({costs:{...config.costs,[m.key]:{}}});
    const hint=field=>resolved[field].source==='inferred'?'Estimated from Trades':resolved[field].source==='manual'?'Manual override':'Unknown';
    return <div key={m.key} className="rounded-lg border border-border p-3 space-y-2">
     <div className="flex flex-wrap items-baseline gap-x-2"><strong className="text-sm">{m.market}</strong><span className="text-xs text-text-secondary break-all">{m.account} · {m.contracts.join(', ')}</span></div>
     {m.hasOrders?<div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
      <label className="text-xs">Fees / side<input type="number" min="0" step="0.01" placeholder="Unknown" className={field} value={Object.hasOwn(rate,'fee')?(rate.fee??''):(fee??'')} onChange={e=>update('fee',e.target.value)}/><span className="text-xs text-text-secondary">{hint('fee')}</span></label>
      <label className="text-xs">Commission / side<input type="number" min="0" step="0.01" placeholder="Unknown" className={field} value={Object.hasOwn(rate,'commission')?(rate.commission??''):(commission??'')} onChange={e=>update('commission',e.target.value)}/><span className="text-xs text-text-secondary">{hint('commission')}</span></label>
      <div className="text-xs text-text-secondary">Total / side<div className="py-2 text-sm font-medium text-text-primary">{money(fee===null||commission===null?null:fee+commission)}</div></div>
      <div className="text-xs text-text-secondary">Round-trip / contract<div className="py-2 text-sm font-medium text-text-primary">{money(fee===null||commission===null?null:2*(fee+commission))}</div></div>
     </div>:<p className="text-xs text-text-secondary">Trades export reports costs; no estimated rates needed.</p>}
     {m.hasOrders&&resolved.evidence&&(resolved.evidence.variableFee||resolved.evidence.variableCommission)&&<p className="text-xs text-text-secondary">Reported rates vary. Matching Trades retain actual costs. Orders-only positions can use consistent same-day UTC evidence; other dates need an appropriate rate.</p>}
     {m.hasOrders&&resolved.evidence&&config.feeMode==='unknown'&&<p className="text-xs text-text-secondary">Select the Trades fee interpretation to infer the fee rate.</p>}
     {m.hasOrders&&Object.keys(rate).length>0&&<button type="button" className={button} onClick={reset}>Use automatic rates</button>}
    </div>;
   })}
  </div></details>
 </section>
 <section className="rounded-xl border border-border bg-bg-surface p-4 space-y-3">
  <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Staged import</h3><button type="button" className={button} onClick={()=>{setManualAccount(false);setManualDraft('');setSaved(null);setChoice('');s.clear();}}>Clear preview</button></div>
  <p className="text-sm text-text-primary">{snapshot.records.length} source records · {combined.positions.length} journal-ready positions{combined.positions.length>0?' · Net P/L $'+money(totalNet):''}</p>
  {combined.positions.length>0&&<p className="text-xs text-text-secondary">{reported} with reported costs · {combined.positions.length-reported} with estimated costs. Staged totals exclude saved history not present in this tab.</p>}
  {!batch&&combined.issues.length>0&&<div role="alert" className="space-y-2">{combined.issues.map((i,n)=><div key={n} className="text-sm text-warning"><strong>{i.account} · {i.contract}: {i.reason} ({i.count})</strong><p className="text-xs text-text-secondary">{i.action}</p></div>)}</div>}
  {fileProblems.length>0&&<div role="alert" className="space-y-1">{fileProblems.map(h=><p key={h.name} className="text-xs text-warning break-words">{h.name}: {h.error} {h.status==='Awaiting account'?'Choose the Trades account above.':'Check the original export, then rescan or select the corrected file.'}</p>)}</div>}
  {names.length>1&&<label>Journal source<select className={field} value={source} onChange={e=>setChoice(e.target.value)}><option value="">Choose account</option>{names.map(n=><option key={n}>{n}</option>)}</select></label>}
  {error&&<p role="alert" className="text-sm text-warning">{error} <button className={button} onClick={()=>configure({})}>Retry preview</button></p>}
  {saved&&saved.name===source&&<p role="status" className="text-sm text-positive">Saved {saved.display} · {saved.added} new positions · {saved.matched} matched with API</p>}
  {report&&<div className="space-y-2 text-sm">
   <p><strong>{report.display}</strong> · {report.accountId?'Topstep #'+report.accountId:'CSV journal · links to the identical Topstep account name on future sync'}{report.scale!==1?' · ×'+report.scale:''}</p>
   <p>Including saved history · {report.added} new · {report.matched} matched with API · {report.reported} reported / {report.estimated} estimated costs · Net P/L ${money(report.net)}</p>
   {!!(report.issues.length||report.warnings.length)&&<div role="alert" className="text-warning">
    {report.issues.map((issue,i)=><p key={i}>{issue.contract} · {issue.reason} ({issue.count}) — {issue.action}</p>)}
    {report.warnings.map(w=><p key={w}>{w}</p>)}
   </div>}
   <button type="button" className={button} disabled={saving||!report.positions||s.busy} onClick={save}>{saving?'Saving…':'Import to journal'}</button>
  </div>}
  <details className="space-y-2"><summary className="cursor-pointer text-sm font-medium">Execution diagnostics ({results.length} contract scopes)</summary>
  {!results.length&&<p className="text-sm text-text-secondary">No accepted records.</p>}
  {results.map(r=><div key={JSON.stringify([r.account,r.contract])} className="rounded-lg border border-border p-3 space-y-2">
   <h4 className="font-medium break-words">{r.account} · {r.contract}</h4>
   {r.match&&<p className={'text-xs '+(r.match.exact?'text-positive':'text-text-secondary')}>{r.match.exact?'Exact execution group match':'Different execution coverage'} · {r.match.matched}/{r.match.trades} Trades · {r.match.orders} Orders groups</p>}
   <div className="grid md:grid-cols-2 gap-3">{[['Trades',r.trades],['Orders',r.orders]].map(([label,v])=>v&&<div key={label} className="rounded-lg bg-bg-input p-3 space-y-1 text-sm"><strong>{label}</strong><div className="flex justify-between"><span>Source rows</span><span>{v.rows}{v.filled!==null?' ('+v.filled+' filled)':''}</span></div><div className="flex justify-between"><span>Complete positions</span><span>{v.completed.length}</span></div><div className="flex justify-between"><span>Gross P/L</span><strong>{money(v.gross)}</strong></div><div className="flex justify-between"><span>Costs {label==='Orders'?'(estimated)':''}</span><span>{money(v.cost)}</span></div>{label==='Orders'&&<><div className="flex justify-between"><span>Fees (estimated)</span><span>{money(v.fees)}</span></div><div className="flex justify-between"><span>Commission (estimated)</span><span>{money(v.commissions)}</span></div></>}<div className="flex justify-between"><span>Net P/L</span><strong>{money(v.net)}</strong></div>{label==='Trades'&&<p className="text-xs text-text-secondary">Reported fees: {money(v.reportedFees)} · commissions: {money(v.reportedCommissions)}</p>}{v.leadingGap?.recovered&&<p className="text-xs text-warning">Missing opening history before {formatDateTimeEST(v.leadingGap.time)}. Later complete positions are included.</p>}{v.warning&&<p role="alert" className="text-xs text-warning">{v.warning}{v.warningAt!==null?' at '+formatDateTimeEST(v.warningAt):''}. Remaining history not reconstructed.</p>}{v.open&&<p className="text-xs text-warning">Unclosed execution sequence.</p>}
   <details className="text-xs"><summary className="cursor-pointer">Reconstructed positions</summary><div className="max-h-64 overflow-auto"><table className="w-full text-left"><thead><tr>{['Exit','Side','Qty','Gross','Net'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{v.completed.map((p,i)=><tr key={i} className="border-t border-border"><td>{formatDateTimeEST(p.exitTime)}</td><td>{p.direction===1?'Long':'Short'}</td><td>{p.size}</td><td>{money(p.gross)}</td><td>{money(p.net)}</td></tr>)}</tbody></table></div></details></div>)}</div>
  </div>)}</details>
 </section>
 <TopstepFileHistory key={prefs.profile} prefs={prefs} preferredAccount={source} revision={historyRevision} journal={journal} disabled={saving}
  onChanged={()=>{setPreview(null);setSaved(null);configure({});triggerReload?.();}}/>
 <details><summary className="cursor-pointer text-sm">Isolated test accounts</summary><CsvTestJournalPanel snapshot={snapshot} config={config} configure={configure} triggerReload={triggerReload}/></details>
 <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-2">
  <details className="space-y-2"><summary className="cursor-pointer font-semibold">Staged file history ({snapshot.history.length})</summary>
  {!snapshot.history.length&&<p className="text-sm text-text-secondary">No files processed.</p>}
  {snapshot.history.map((h,i)=><div key={i} className="border-t border-border py-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong className="break-all">{h.name}</strong><span className={h.status==='Imported'?'text-positive':'text-warning'}>{h.status}</span></div><p className="text-xs text-text-secondary">{formatDateTimeEST(h.at)} · {h.format||'Not imported'} · {h.added} new · {h.duplicates} duplicate</p>{h.error&&<p className="text-xs text-warning">{h.error}</p>}</div>)}
 </details></section>
 </div>;
}
function TopstepCsvImportEntry({onOpen,open}){
 const guidance='Use Trades for completed positions and reported costs. Confirm which account it came from. Orders identifies the account and shows execution history. Import both for the same account and overlapping dates to cross-check positions and infer consistent costs. You can use either export on its own.';
 return <div className="flex flex-wrap items-center gap-2">
  <button type="button" className={button} aria-expanded={!!open} onClick={onOpen}>{open?'Close CSV import':'Open CSV import'}</button>
  <InfoTooltip label="Which Topstep CSV export should I use?" text={guidance}/>
 </div>;
}
module.exports={CsvSandboxProvider,CsvSandboxPanel,TopstepCsvImportEntry};
