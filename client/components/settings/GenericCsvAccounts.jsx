const React=require('react');
const {useEffect,useRef,useState}=React;
const {FileSpreadsheet,Settings:SettingsIcon}=require('lucide-react');
const {AppModal,useConfirm}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const TopstepMonitoringSettings=require('./TopstepMonitoringSettings');
const {FIELD_DEFS,marketRateKeys}=require('../../utils/genericCsvPreview');
const {GenericCsvMarketRates,setMarketRate}=require('./GenericCsvMarketRates');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {authFetch}=require('../../helper');
const TimeZoneInput=require('./CsvTimeZoneInput');
const {REPORTS,csvProvider,reportOf}=require('../../utils/csvProviders');
const {rememberCsvFolder}=require('../../utils/csvFolderPermission');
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
function Tile({provider,account,disabled,onFiles,onSettings,watch,local}){
 const input=useRef(null),[over,setOver]=useState(false);
 const offer=files=>{if(!disabled&&files.length)onFiles(Array.from(files),account??null);};
 return <div data-csv-drop-tile={account?'generic-'+account.id:provider.key+'-new'} className={'relative rounded-xl border p-3 flex flex-col items-center justify-center gap-2 text-center min-w-0 '+(!account?'border-dashed ':'')+(over?'border-accent bg-bg-input':'border-border')}
  onDragOver={e=>{if(!fileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect=disabled?'none':'copy';setOver(!disabled);}}
  onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}}
  onDrop={e=>{if(!fileDrag(e))return;e.preventDefault();e.stopPropagation();setOver(false);offer(e.dataTransfer.files);}}>
  {account&&<button type="button" aria-label={'Settings for '+account.name} title="Account settings" className="absolute top-2 right-2 w-8 h-8 flex items-center justify-center rounded-md text-text-secondary hover:bg-bg-surface hover:text-text-primary disabled:opacity-40 focus-visible:outline focus-visible:outline-accent" disabled={disabled} onClick={()=>onSettings(account)}><SettingsIcon size={18} aria-hidden="true"/></button>}
  {provider.icon?<img src={provider.icon} alt="" className="w-12 h-12 rounded-lg object-contain mx-auto"/>:<FileSpreadsheet size={48} className="text-text-secondary mx-auto" aria-hidden="true"/>}
  <h3 className="text-sm font-semibold break-all">{account?.name??'New CSV account'}</h3>
  {account&&<p className="text-xs text-text-secondary">{account.currency}{account.lastImport?' · Last import '+formatDateTimeEST(account.lastImport):' · No active files'}</p>}
  {account&&watch?.mode==='browser'&&<p className={'text-xs '+(local?.error||watch.pending?.length?'text-warning':'text-text-secondary')}>{watch.pending?.length?watch.pending.length+' files need review':local?.error?'Folder needs attention':watch.enabled?'Automatic import active':local?.name?'Waiting for folder monitor':'Choose folder in settings'}</p>}
  <button type="button" className={primary+' w-full text-xs !py-1.5'} disabled={disabled} title="Select or drop a CSV file" onClick={()=>input.current?.click()}>Select CSV file</button>
  <input ref={input} aria-label={account?'CSV file for '+account.name:provider.key==='generic'?'Generic CSV file':provider.label+' CSV file'} type="file" accept=".csv,text/csv" hidden onChange={e=>{offer(e.target.files);e.target.value='';}}/>
 </div>;
}
function FixedValuesSettings({account,disabled,busy,onBusy}){
 const [detail,setDetail]=useState(null),[draft,setDraft]=useState({}),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const alive=useRef(false),working=useRef(false);
 useEffect(()=>{
  alive.current=true;let current=true;setError('');setNotice('');setDetail(null);
  genericRequest('/accounts/'+encodeURIComponent(account.id)).then(r=>{
   if(r.profile!==account.profile||r.account?.id!==account.id||!r.account.format)throw Error('Account changed. Reopen settings.');
   if(current){setDetail(r.account);setDraft(r.account.fixedValues??{});}
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;alive.current=false;};
 },[account.id,account.profile,retry]);
 const fields=FIELD_DEFS.filter(f=>detail?.format.definition.mapping[f.key]?.mode==='fixed');
 const saved=detail?.fixedValues??{};
 const changed=fields.some(f=>(draft[f.key]??'').trim()!==(saved[f.key]??''));
 const save=async()=>{
  if(!detail||!changed||working.current||disabled)return;
  working.current=true;onBusy(true);setError('');setNotice('');
  try{
   const result=await genericRequest('/accounts/'+encodeURIComponent(account.id)+'/fixed-values',{profile:account.profile,formatId:detail.format.id,formatVersion:detail.format.version,expectedFixedValues:saved,fixedValues:Object.fromEntries(fields.map(f=>[f.key,draft[f.key]??'']))});
   if(result.profile!==account.profile||result.account?.id!==account.id||!result.account.fixedValues)throw Error('Could not verify saved account values. Reopen settings.');
   if(alive.current){setDetail(result.account);setDraft(result.account.fixedValues);setNotice('Fixed values saved.');}
  }catch(e){if(alive.current)setError(e.message);}
  finally{working.current=false;if(alive.current)onBusy(false);}
 };
 if(detail&&!fields.length)return null;
 return <section className="rounded-xl border border-border p-3 sm:p-4 space-y-3" aria-label="Fixed values">
  <div className="flex items-center gap-2"><h3 className="font-semibold">Fixed values</h3><InfoTooltip label="About fixed values" text="Account-specific defaults for fields your CSV format maps to a fixed value. Use ungrouped numbers; costs are positive charges. Blank values require review. Changes affect future imports only; overlapping ID-less exports with changed defaults require manual review."/></div>
  {!detail&&!error&&<p role="status" className="text-xs text-text-secondary">Loading fixed values…</p>}
  {fields.length>0&&<>
   <div className="grid gap-2 sm:grid-cols-2">{fields.map(f=><label className="block" key={f.key}>{f.label}<input aria-label={f.label+' saved fixed value'} maxLength={10000} disabled={disabled||busy} className="block w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm" value={draft[f.key]??''} placeholder="Requires review" onChange={e=>{setDraft(old=>({...old,[f.key]:e.target.value}));setNotice('');}}/></label>)}</div>
   <div className="flex flex-wrap justify-end gap-2"><button className={button} type="button" disabled={disabled||busy} onClick={()=>{setDraft({});setNotice('');}}>Clear values</button><button className={primary} type="button" disabled={disabled||busy||!changed} onClick={()=>void save()}>{busy?'Saving…':'Save fixed values'}</button></div>
   {notice&&<p role="status" className="text-positive">{notice}</p>}
  </>}
  {error&&<p role="alert" className="text-warning break-words">{error} <button className="underline" type="button" disabled={busy} onClick={()=>setRetry(n=>n+1)}>Reload</button></p>}
 </section>;
}
function MarketRatesSettings({account,disabled,busy,onBusy}){
 const [detail,setDetail]=useState(null),[draft,setDraft]=useState({}),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const alive=useRef(false),working=useRef(false);
 useEffect(()=>{
  alive.current=true;let current=true;setError('');setNotice('');setDetail(null);
  genericRequest('/accounts/'+encodeURIComponent(account.id)).then(r=>{
   if(r.profile!==account.profile||r.account?.id!==account.id||!r.account.format)throw Error('Account changed. Reopen settings.');
   if(current){setDetail(r.account);setDraft(r.account.marketRates??{});}
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;alive.current=false;};
 },[account.id,account.profile,retry]);
 const changed=JSON.stringify(draft)!==JSON.stringify(detail?.marketRates??{});
 const save=async()=>{
  if(!detail||!changed||working.current||disabled)return;
  working.current=true;onBusy(true);setError('');setNotice('');
  try{
   const result=await genericRequest('/accounts/'+encodeURIComponent(account.id)+'/market-rates',{profile:account.profile,formatId:detail.format.id,formatVersion:detail.format.version,expectedMarketRates:detail.marketRates,marketRates:draft});
   if(result.profile!==account.profile||result.account?.id!==account.id||!result.account.marketRates)throw Error('Could not verify saved market rates. Reopen settings.');
   if(alive.current){setDetail(result.account);setDraft(result.account.marketRates);setNotice('Market rates saved.');}
  }catch(e){if(alive.current)setError(e.message);}
  finally{working.current=false;if(alive.current)onBusy(false);}
 };
 if(detail&&!marketRateKeys(detail.format.definition.mapping).length)return null;
 return <div className="space-y-2">
  {detail?<><GenericCsvMarketRates mapping={detail.format.definition.mapping} markets={detail.markets??[]} rates={draft} onChange={(market,key,value)=>{setDraft(old=>setMarketRate(old,market,key,value));setNotice('');}} currency={detail.currency} disabled={disabled||busy}/>
   <div className="flex justify-end gap-2"><button className={button} type="button" disabled={disabled||busy} onClick={()=>{setDraft({});setNotice('');}}>Clear rates</button><button className={primary} type="button" disabled={disabled||busy||!changed} onClick={()=>void save()}>{busy?'Saving…':'Save market rates'}</button></div>
  </>:!error&&<p role="status" className="text-xs text-text-secondary">Loading market rates…</p>}
  {notice&&<p role="status" className="text-positive">{notice}</p>}
  {error&&<p role="alert" className="text-warning break-words">{error} <button type="button" className="underline" disabled={busy} onClick={()=>setRetry(n=>n+1)}>Reload</button></p>}
 </div>;
}
function FormatRevisionSettings({account,disabled,busy,onBusy,onUpdated}){
 const [detail,setDetail]=useState(null),[plan,setPlan]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const alive=useRef(false),working=useRef(false);
 useEffect(()=>{
  alive.current=true;let current=true;setError('');setDetail(null);setPlan(null);
  genericRequest('/accounts/'+encodeURIComponent(account.id)).then(r=>{
   if(r.profile!==account.profile||r.account?.id!==account.id||!r.account.format||!r.account.latestFormat)throw Error('Account changed. Reopen settings.');
   if(current)setDetail(r.account);
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;alive.current=false;};
 },[account.id,account.profile,account.formatVersion,retry]);
 const update=async(apply=false)=>{
  if(!detail||working.current||disabled||apply&&!plan)return;
  working.current=true;onBusy(true);setError('');setNotice('');
  try{
   const result=await genericRequest('/accounts/'+encodeURIComponent(account.id)+'/revision/'+(apply?'apply':'preview'),{
    profile:account.profile,formatId:detail.format.id,expectedVersion:detail.format.version,targetVersion:detail.latestFormat.version,...(apply?{token:plan.token}:{})});
   if(result.profile!==account.profile||result.accountId!==account.id||!result.token||result.fromVersion!==detail.format.version||result.toVersion!==detail.latestFormat.version||apply&&(!result.saved||result.account?.format?.version!==result.toVersion))throw Error('Could not verify the format revision. Reload settings.');
   if(alive.current){
    if(apply){setPlan(null);setDetail(result.account);setNotice(result.pauseAutomatic?'Format updated. Automatic import paused; review a matching file before enabling it again.':'Format updated. Saved trades and files are unchanged.');onUpdated?.();}
    else setPlan(result);
   }
  }catch(e){if(alive.current){setError(e.message);setPlan(null);}}
  finally{working.current=false;if(alive.current)onBusy(false);}
 };
 const previous=detail?.format,latest=detail?.latestFormat;
 const available=latest&&!latest.archived&&latest.version>previous.version;
 const label=key=>FIELD_DEFS.find(f=>f.key===key)?.label??key;
 const mappingText=m=>m?.mode==='column'?m.column:m?.mode==='fixed'?'Fixed value':m?.mode==='market'?'Market rate':m?.mode==='calc'?'Calculated':'Not available';
 const conventionLabel={decimal:'Number format',dateFormat:'Date order',costSign:'Cost sign',zone:'Source time zone'};
 return <div className="space-y-2 border-t border-border pt-2">
  {detail?<div className="flex flex-wrap items-center justify-between gap-2">
   <div className="min-w-0"><p className="font-medium break-words">{previous.name}</p><p className="text-xs text-text-secondary">{available?'Version '+latest.version+' available':latest.archived?'Latest revision is archived':'Using latest revision'}</p></div>
   {available&&!plan&&<button className={button} disabled={disabled||busy} type="button" onClick={()=>void update()}>Review format update</button>}
  </div>:!error&&<p className="text-xs text-text-secondary" role="status">Checking format revisions…</p>}
  {plan&&<div className="rounded-lg border border-border p-3 space-y-2" aria-label="Format revision preview">
   <p className="font-semibold">Use version {plan.toVersion} instead of {plan.fromVersion}?</p>
   {plan.fromName!==plan.toName&&<p className="text-xs">Format name: {plan.fromName} → {plan.toName}</p>}
   {plan.headersChanged&&<p className="text-xs">CSV headers or delimiter changed.</p>}
   {plan.changedFields.length>0&&<dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-2 text-xs">{plan.changedFields.map(key=><React.Fragment key={key}><dt className="text-text-secondary">{label(key)}</dt><dd className="break-words">{mappingText(previous.definition.mapping[key])} → {mappingText(latest.definition.mapping[key])}</dd></React.Fragment>)}</dl>}
   {plan.changedConventions.length>0&&<p className="text-xs">Source conventions changed: {plan.changedConventions.map(k=>conventionLabel[k]??k).join(', ')}.</p>}
   {!plan.definitionChanged&&<p className="text-xs text-text-secondary">The column mapping and source conventions are unchanged.</p>}
   {!!plan.removedFixedValues.length&&<p className="text-xs text-warning">Fixed values to clear: {plan.removedFixedValues.map(label).join(', ')}.</p>}
   {plan.removedRateCount>0&&<p className="text-xs text-warning">{plan.removedRateCount} incompatible market rate entries will be cleared.</p>}
   {plan.pauseAutomatic&&<p className="text-xs text-warning">Automatic import will switch to Manual. Review a matching file before enabling monitoring again.</p>}
   <p className="text-xs text-text-secondary">Only future imports use the new revision. Saved trades, annotations and file evidence remain unchanged. Compatible account settings are kept.</p>
   <div className="flex flex-wrap gap-2 justify-end"><button className={button} disabled={busy} type="button" onClick={()=>setPlan(null)}>Cancel update</button><button className={primary} disabled={disabled||busy} type="button" onClick={()=>void update(true)}>Use latest revision</button></div>
  </div>}
  {notice&&<p role="status" className="text-positive text-xs">{notice}</p>}
  {error&&<p role="alert" className="text-warning break-words">{error} <button className="underline" type="button" disabled={busy} onClick={()=>setRetry(n=>n+1)}>Reload</button></p>}
 </div>;
}
function ManageAccount({account,disabled,busy,onBusy,onSaved}){
 const [name,setName]=useState(account.name),[plan,setPlan]=useState(null),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false);
 const working=useRef(false),active=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{setName(account.name);setPlan(null);setConfirmed(false);setError('');},[account.id,account.name]);
 const update=async(action,apply=false)=>{
  if(working.current||disabled||apply&&(!plan||action==='remove'&&!confirmed))return;
  working.current=true;onBusy(true);setError('');
  try{
   const result=await genericRequest('/accounts/'+encodeURIComponent(account.id)+'/manage/'+(apply?'apply':'preview'),{
    profile:account.profile,action,...(action==='rename'?{name:apply?plan.name:name.trim()}:{}),...(apply?{token:plan.token}:{})});
   if(result.profile!==account.profile||result.accountId!==account.id||result.action!==action||!result.token||apply&&!result.saved)throw Error('Could not verify the account action. Reload accounts.');
   if(!active.current)return;
   if(apply){
    // Forget only this device's Generic CSV handle; never touch the disk file
    // or another account's permission. The server has already revoked the lease.
    if(action==='remove')void rememberCsvFolder(null,account.profile,account.id,'generic').catch(()=>{});
    if(active.current){onBusy(false);onSaved?.();}
   }else{setPlan(result);setConfirmed(false);}
  }catch(e){if(active.current){setPlan(null);setConfirmed(false);setError(e.message);}}
  finally{working.current=false;if(active.current)onBusy(false);}
 };
 return <section className="rounded-xl border border-border p-3 sm:p-4 space-y-3" aria-label="Account management">
  <div className="flex items-center gap-2"><h3 className="font-semibold">Account management</h3><InfoTooltip label="About account management" text="Rename changes only the RR display name and verified journal account labels. The CSV source account name and stable ID are kept. Removing an account permanently deletes its verified import history, automatic monitoring and unprotected imported trades. RR blocks removal of annotated or independently supported trades. Original CSV files and saved formats remain."/></div>
  <label className="block">RR account name<input className="block w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm" value={name} maxLength={250} disabled={busy||disabled||!!plan} onChange={e=>{setName(e.target.value);setError('');}}/></label>
  <p className="text-xs text-text-secondary break-words">CSV source account: {account.sourceAccountName??account.name}</p>
  {!plan&&<div className="flex flex-wrap justify-between gap-2"><button className={button+' text-warning'} type="button" disabled={busy||disabled} onClick={()=>void update('remove')}>Review account removal</button><button className={primary} type="button" disabled={busy||disabled||!name.trim()||name.trim()===account.name} onClick={()=>void update('rename')}>Review rename</button></div>}
  {plan&&<div className="rounded-lg border border-border p-3 space-y-2" aria-label="Account action preview">
   {plan.action==='rename'?<><p className="font-semibold break-words">Rename {plan.oldName} to {plan.name}?</p><p>{plan.tradeCount} journal trades will use the new display name. The CSV source account, tags, notes, saved files and automatic import stay unchanged.</p></>:<>
    <p className="font-semibold text-warning break-words">Permanently remove {plan.oldName}?</p>
    <dl className="grid grid-cols-[1fr_auto] gap-1 text-sm"><dt>Journal trades</dt><dd>{plan.tradeCount}</dd><dt>Active saved files</dt><dd>{plan.activeFiles}</dd><dt>Previously removed files</dt><dd>{plan.removedFiles}</dd><dt>Pending files</dt><dd>{plan.pendingFiles}</dd><dt>Ignored files</dt><dd>{plan.ignoredFiles}</dd></dl>
    <p className="text-warning text-xs">This removes the account, its import evidence and monitoring configuration from RR. It cannot be restored through file history. Original CSV files, shared saved formats and other accounts remain untouched.</p>
    <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I understand this account removal is permanent.</label>
   </>}
   <div className="flex flex-wrap justify-end gap-2"><button className={button} type="button" disabled={busy} onClick={()=>{setPlan(null);setConfirmed(false);}}>Cancel action</button><button className={plan.action==='rename'?primary:button+' text-warning'} type="button" disabled={disabled||busy||plan.action==='remove'&&!confirmed} onClick={()=>void update(plan.action,true)}>{plan.action==='rename'?'Confirm rename':'Permanently remove account'}</button></div>
  </div>}
  {error&&<p role="alert" className="text-warning break-words">{error}</p>}
 </section>;
}
// Also finds copies that appeared later, such as a broker connection added after
// the file. Shown only when this account shares trades with another one.
function SharedAccounts({account,disabled,busy,onBusy,onChanged,revision}){
 const [overlaps,setOverlaps]=useState([]),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const alive=useRef(false),working=useRef(false),askConfirm=useConfirm(),path='/accounts/'+encodeURIComponent(account.id)+'/overlaps';
 useEffect(()=>{
  alive.current=true;let current=true;setError('');
  genericRequest(path).then(r=>{
   if(r.profile!==account.profile||r.accountId!==account.id||!Array.isArray(r.overlaps))throw Error('Account changed. Reopen settings.');
   if(current)setOverlaps(r.overlaps);
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;alive.current=false;};
 },[account.id,account.profile,revision]);
 const change=async(o,choice)=>{
  if(working.current||disabled)return;
  const n=choice==='skip'?o.present:o.missing;
  if(!(await askConfirm(choice==='skip'?{title:'Remove the copies from '+account.name+'?',message:n+(n===1?' trade stays':' trades stay')+' in '+o.name+' and '+(n===1?'its copy is':'the copies are')+' removed here. Copies with your notes, tags or edits are kept. Later files leave shared trades out too.',confirmLabel:'Remove copies'}
   :{title:'Add the trades to '+account.name+'?',message:n+(n===1?' trade':' trades')+' will then count in both accounts. Later files add shared trades too.',confirmLabel:'Add trades'})))return;
  working.current=true;onBusy(true);setError('');setNotice('');
  try{
   const r=await genericRequest(path,{profile:account.profile,key:o.key,choice,present:o.present,missing:o.missing});
   if(r.profile!==account.profile||r.accountId!==account.id||!r.saved)throw Error('Could not verify the change. Reopen settings.');
   if(alive.current){setOverlaps(r.overlaps);setNotice(r.changed+(r.changed===1?' trade ':' trades ')+(choice==='skip'?'removed.':'added.')+(r.kept?' '+r.kept+' kept because of your notes, tags or edits.':''));onChanged?.();}
  }catch(e){if(alive.current)setError(e.message);}
  finally{working.current=false;if(alive.current)onBusy(false);}
 };
 if(!overlaps.length&&!error&&!notice)return null;
 return <section className="rounded-xl border border-border p-3 sm:p-4 space-y-3" aria-label="Trades in other accounts">
  <div className="flex items-center gap-2"><h3 className="font-semibold">Also in other accounts</h3><InfoTooltip label="About shared trades" text="Trades with the same market, size, prices and times in another account. That is normal for copy trading. If they are the same trades, keep them in one account so they are not counted twice."/></div>
  <ul className="divide-y divide-border">{overlaps.map(o=><li key={o.key} className="py-2 flex flex-wrap items-center justify-between gap-2">
   <div><p className="font-medium break-words">{o.name}</p><p className="text-xs text-text-secondary">{[o.present&&o.present+(o.present===1?' trade in both':' trades in both')+(o.choice==='separate'?', kept as separate trades':''),o.missing&&o.missing+' only counted there'].filter(Boolean).join(' · ')}</p></div>
   <div className="flex flex-wrap gap-2">{o.present>0&&<button className={button} type="button" disabled={disabled||busy} onClick={()=>void change(o,'skip')}>Remove copies here</button>}{o.missing>0&&<button className={button} type="button" disabled={disabled||busy} onClick={()=>void change(o,'separate')}>Add here too</button>}</div>
  </li>)}</ul>
  {notice&&<p role="status" className="text-positive">{notice}</p>}{error&&<p role="alert" className="text-warning break-words">{error}</p>}
 </section>;
}
function ReportTimeZone({account,disabled,busy,onBusy,onSaved}){
 const [saved,setSaved]=useState(null),[zone,setZone]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const alive=useRef(false),working=useRef(false); const [zoneHelp,setZoneHelp]=useState('');
 useEffect(()=>{
  alive.current=true;
  genericRequest('/accounts/'+encodeURIComponent(account.id)).then(r=>{
   if(r.profile!==account.profile||r.account?.id!==account.id)throw Error('Account changed. Reopen settings.');
   if(alive.current){setSaved(r.account.format.definition.conventions.zone);setZone(r.account.format.definition.conventions.zone);setZoneHelp(REPORTS[reportOf(r.account.format.definition)]?.zone??'');}
  }).catch(e=>{if(alive.current)setError(e.message);});
  return()=>{alive.current=false;};
 },[account.id,account.profile]);
 const save=async()=>{
  if(working.current||disabled)return;
  working.current=true;onBusy(true);setError('');setNotice('');
  try{
   const r=await genericRequest('/accounts/'+encodeURIComponent(account.id)+'/time-zone',{profile:account.profile,expectedZone:saved,zone:zone.trim()});
   if(r.profile!==account.profile||r.account?.id!==account.id)throw Error('Could not verify the time zone. Reopen settings.');
   if(alive.current){setSaved(r.account.format.definition.conventions.zone);setNotice('Time zone saved for the next import. To correct saved trades, remove their file below and import it again.');onSaved?.();}
  }catch(e){if(alive.current)setError(e.message);}
  finally{working.current=false;if(alive.current)onBusy(false);}
 };
 if(saved===null)return error?<p role="alert" className="text-warning">{error}</p>:null;
 return <div className="space-y-2">
  <TimeZoneInput value={zone} disabled={disabled||busy} onChange={v=>{setZone(v);setNotice('');setError('');}} help={zoneHelp+' Saved trades keep their times until you import their file again.'}/>
  {zone.trim()!==saved&&<div className="flex justify-end"><button className={primary} type="button" disabled={disabled||busy||!zone.trim()} onClick={()=>void save()}>{busy?'Saving…':'Save time zone'}</button></div>}
  {notice&&<p role="status" className="text-positive">{notice}</p>}{error&&<p role="alert" className="text-warning">{error}</p>}
 </div>;
}
function AccountHistory({account,onClose,onChanged,browser,onReview,externalRevision}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[plan,setPlan]=useState(null);
 const active=useRef(false),working=useRef(false),confirmIgnore=useConfirm();
 const [fixedBusy,setFixedBusy]=useState(false),[marketBusy,setMarketBusy]=useState(false),[formatBusy,setFormatBusy]=useState(false),[manageBusy,setManageBusy]=useState(false);
 const [folderError,setFolderError]=useState(''),[folderBusy,setFolderBusy]=useState(false);
 const watch=browser?.watches.find(w=>w.account===account.id),local=browser?.local[account.id];
 const pending=watch?.pending??[];
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 useEffect(()=>{
  let current=true;setData(null);setError('');
  genericRequest('/batches?accountId='+encodeURIComponent(account.id)).then(result=>{
   if(result.profile!==account.profile||result.accountId!==account.id||!Array.isArray(result.batches))throw Error('Account changed. Reopen settings.');
   if(current)setData(result.batches);
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;};
 },[account.id,account.profile,revision,externalRevision]);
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
 async function folderAction(fn){
  if(working.current)return;
  working.current=true;setFolderBusy(true);setFolderError('');
  try{await fn();}catch(e){if(active.current)setFolderError(e.message);}
  finally{working.current=false;if(active.current)setFolderBusy(false);}
 }
 async function reviewPending(p){
  const r=await genericRequest('/folders/pending',{profile:account.profile,sourceAccount:account.id,digest:p.digest});
  if(r.profile!==account.profile||r.account!==account.id||!r.file?.base64)throw Error('Pending file changed. Refresh and retry.');
  const bytes=Uint8Array.from(atob(r.file.base64),c=>c.charCodeAt(0));
  if(active.current)onReview(new File([bytes],r.file.name,{type:'text/csv'}));
 }
 return <AppModal title={(csvProvider(account.provider)?.label??'Generic CSV')+' account · '+account.name} wide dismissOnBackdrop onCancel={onClose} busy={busy||folderBusy||fixedBusy||marketBusy||formatBusy||manageBusy} initialFocusSelector="[data-generic-settings-close]">
  <div className="space-y-3 text-sm" onDrop={e=>{e.preventDefault();e.stopPropagation();}}>
   <section className="rounded-xl border border-border p-3 sm:p-4 space-y-2">
    <div className="flex items-center gap-2"><h3 className="font-semibold">Account details</h3><InfoTooltip label="About account details" text="Trades and active or removed files are scoped to this account only."/></div>
    <dl className="grid grid-cols-2 gap-2"><div><dt className="text-xs text-text-secondary">Currency</dt><dd className="font-semibold">{account.currency}</dd></div>{!csvProvider(account.provider)&&<div><dt className="text-xs text-text-secondary">Format revision</dt><dd className="font-semibold">{account.formatVersion}</dd></div>}
    <div><dt className="text-xs text-text-secondary">CSV trades</dt><dd className="font-semibold">{account.tradeCount??'—'}</dd></div>
    <div><dt className="text-xs text-text-secondary">Active files</dt><dd className="font-semibold">{data?data.filter(b=>b.status==='active').length:'—'}</dd></div>
    {data?.some(b=>b.status==='excluded')&&<div><dt className="text-xs text-text-secondary">Removed files</dt><dd className="font-semibold">{data.filter(b=>b.status==='excluded').length}</dd></div>}</dl>
    {account.lastImport&&<p className="text-xs text-text-secondary">Last import: {formatDateTimeEST(account.lastImport)}</p>}
    {csvProvider(account.provider)?<ReportTimeZone account={account} disabled={busy||folderBusy||fixedBusy||marketBusy||manageBusy||!!plan} busy={formatBusy} onBusy={setFormatBusy} onSaved={()=>onChanged?.()}/>:<FormatRevisionSettings account={account} disabled={busy||folderBusy||fixedBusy||marketBusy||manageBusy||!!plan} busy={formatBusy} onBusy={setFormatBusy} onUpdated={()=>{browser?.refresh();onChanged?.();}}/>}
   </section>
   <FixedValuesSettings key={account.formatVersion} account={account} disabled={busy||folderBusy||marketBusy||formatBusy||manageBusy||!!plan} busy={fixedBusy} onBusy={setFixedBusy}/>
   <MarketRatesSettings key={account.formatVersion} account={account} disabled={busy||folderBusy||fixedBusy||formatBusy||manageBusy||!!plan} busy={marketBusy} onBusy={setMarketBusy}/>
   <section className="rounded-xl border border-border p-3 sm:p-4 space-y-3">
    <div className="flex items-center gap-2"><h3 className="font-semibold">Automatic import</h3><InfoTooltip label="About automatic import" text="Choose a dedicated read-only folder for this account. RR scans while a supported browser is open. Only files matching the pinned format and fully known costs are saved automatically. Missing fixed values, different source account names, ambiguous or changed files require review. Original files are never changed."/></div>
    {browser&&<TopstepMonitoringSettings watch={watch} local={local} loading={browser.loading} disabled={busy||folderBusy||fixedBusy||marketBusy||formatBusy||manageBusy||!!plan} error={folderError||browser.error} onRetry={()=>{setFolderError('');browser.refresh();}} onMode={mode=>void folderAction(()=>browser.setMode(account.id,mode))} onChoose={()=>void folderAction(()=>browser.choose(account.id))}/>}
    {watch?.mode==='browser'&&<p className="text-xs text-text-secondary">{watch.enabled?'Monitoring active':'Monitoring inactive · open RR on the device with folder access'}</p>}
    {watch?.lastScan&&<p className="text-xs text-text-secondary">Last scan: {formatDateTimeEST(watch.lastScan)}</p>}
    {pending.length>0&&<div className="space-y-1"><h4 className="font-medium">Files requiring review ({pending.length})</h4>
     {pending.map(p=><div className="border-t border-border py-2 space-y-1" key={p.digest}><p className="font-medium break-all">{p.filename}</p><p className="text-xs text-warning break-words">{p.message}</p><div className="flex gap-2">
      <button type="button" className={button} disabled={busy||folderBusy||fixedBusy||marketBusy||formatBusy||manageBusy||!!plan} onClick={()=>void folderAction(()=>reviewPending(p))}>Review</button>
      <button type="button" className={button} disabled={busy||folderBusy||fixedBusy||marketBusy||formatBusy||manageBusy||!!plan} onClick={()=>void folderAction(async()=>{if(!await confirmIgnore({title:'Ignore pending CSV file?',message:'RR will skip these exact bytes for automatic imports into this account. Your original file and saved journal are unchanged. You can still import the file manually.',confirmLabel:'Ignore'})||!active.current)return;browser.adopt(await genericRequest('/folders/ignore',{profile:account.profile,sourceAccount:account.id,digest:p.digest}));})}>Ignore</button>
     </div></div>)}
    </div>}
   </section>
   <section className="rounded-xl border border-border p-3 sm:p-4 space-y-2">
   <div className="flex items-center gap-2"><h3 className="font-semibold">Saved CSV files</h3><InfoTooltip label="About saved CSV files" text="Removing a file excludes only trades no longer supported by another active file. Restore uses the original saved evidence, not the current folder or mapping."/></div>
   {!data&&!error&&<p role="status">Loading file history…</p>}
   {data?.length===0&&<p className="text-text-secondary">No saved files.</p>}
   {data&&<div className="max-h-72 overflow-auto divide-y divide-border">{data.map(b=><div key={b.id} className="py-2 flex items-center justify-between gap-2">
    <div className="min-w-0"><p className="font-medium break-all">{b.filename}</p><p className="text-xs text-text-secondary">{b.sourceRows} source rows · {formatDateTimeEST(b.importedAt)} · {b.status==='excluded'?'Removed':'Active'}</p></div>
    <button type="button" className={button} disabled={busy||folderBusy||fixedBusy||marketBusy||formatBusy||manageBusy||!!plan} onClick={()=>void change(b,b.status==='excluded'?'restore':'exclude')}>{b.status==='excluded'?'Restore':'Remove'}</button>
   </div>)}</div>}
   {plan&&<section className="rounded-lg border border-border p-3 space-y-2" aria-label="File action preview">
    <p className="font-semibold break-all">{plan.action==='exclude'?'Remove':'Restore'} {plan.filename}?</p>
    <p>{plan.removedTrades} trades removed · {plan.restoredTrades} restored{plan.updatedTrades>0&&' · '+plan.updatedTrades+' changed to values from another file'} · {plan.retainedTrades} retained</p>
    <p className="text-xs text-text-secondary">Your original CSV file will remain untouched.</p>
    <div className="flex justify-end gap-2"><button className={button} type="button" disabled={busy} onClick={()=>setPlan(null)}>Cancel action</button><button className={primary} type="button" disabled={busy} onClick={()=>void change(plan.batch,plan.action,true)}>{plan.action==='exclude'?'Confirm removal':'Confirm restore'}</button></div>
   </section>}
   {error&&<p role="alert" className="text-warning break-words">{error} {!data&&<button type="button" className="underline" onClick={()=>setRevision(n=>n+1)}>Retry</button>}</p>}
   </section>
   <SharedAccounts account={account} revision={revision} disabled={busy||folderBusy||fixedBusy||marketBusy||formatBusy||!!plan} busy={manageBusy} onBusy={setManageBusy} onChanged={()=>onChanged?.()}/>
   <ManageAccount account={account} disabled={busy||folderBusy||fixedBusy||marketBusy||formatBusy||!!plan} busy={manageBusy} onBusy={setManageBusy} onSaved={()=>{browser?.refresh();onChanged?.();onClose();}}/>
   <div className="sticky bottom-0 flex justify-end bg-bg-surface pt-2"><button data-generic-settings-close className={button} type="button" disabled={busy||folderBusy||fixedBusy||marketBusy||formatBusy||manageBusy} onClick={onClose}>Close</button></div>
  </div>
 </AppModal>;
}
// Each provider is presented as its own importer, even when the file format and
// everything behind it are shared.
const GENERIC={key:'generic',label:'Generic CSV',icon:null};
function ProviderHelp({provider}){
 if(!provider.reports)return <InfoTooltip label="About generic CSV import" text="Select or drop a completed-trades CSV onto a new or existing account. Review the mapping and confirmed import before saving. Formats are reusable; existing accounts retain their saved revision."/>;
 const steps=provider.reports.map(key=>REPORTS[key].steps);
 return <InfoTooltip label={'About '+provider.label+' CSV import'} text={(steps.length>1?'Export from the platform you trade with.\n\n':'')+steps.join('\n\n')+'\n\nExport one account at a time. Drop the file on New CSV account the first time, then on the account tile. RR adds only new trades.'+(steps.length>1?' Keep using the same kind of export for an account.':'')}/>;
}
function GenericCsvAccountGroup({disabled,onFiles,revision=0,onChanged,browser,providers=[GENERIC]}){
 const [accounts,setAccounts]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[history,setHistory]=useState(null);
 useEffect(()=>{
  let active=true;setError('');setAccounts(null);
  genericRequest('/accounts').then(result=>{
   if(typeof result.profile!=='string'||!Array.isArray(result.accounts))throw Error('Could not load CSV accounts.');
   if(active)setAccounts(result.accounts.map(a=>({...a,provider:a.provider??'generic',profile:result.profile})));
  }).catch(e=>{if(active)setError(e.message);});
  return()=>{active=false;};
 },[revision,retry]);
 return <>{providers.map(p=><section key={p.key} aria-label={p.label+(p.key==='generic'?' imports':' CSV imports')} className="rounded-xl border border-border bg-bg-surface p-4 sm:p-5 space-y-3">
  <div className="flex items-center gap-2">{p.icon&&<img src={p.icon} alt="" className="w-7 h-7 rounded-md object-contain"/>}<h2 className="text-lg font-semibold">{p.label}</h2><ProviderHelp provider={p}/></div>
  {error&&<p role="alert" className="text-warning text-sm">{error} <button className="underline" type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
  {!accounts&&!error&&<p role="status" className="text-xs text-text-secondary">Loading saved accounts…</p>}
  <div className="grid gap-3" style={{gridTemplateColumns:'repeat(auto-fill,minmax(min(100%,14rem),1fr))'}}>
   <Tile provider={p} disabled={disabled||!!history} onFiles={files=>onFiles(files,null,p.key)}/>
   {accounts?.filter(a=>a.provider===p.key).map(a=><Tile key={a.id} provider={p} account={a} disabled={disabled||!!history} onFiles={onFiles} onSettings={setHistory} watch={browser?.watches.find(w=>w.account===a.id)} local={browser?.local[a.id]}/>)}
  </div>
 </section>)}
 {history&&<AccountHistory account={accounts?.find(a=>a.id===history.id)??history} browser={browser} externalRevision={revision} onClose={()=>setHistory(null)} onChanged={onChanged} onReview={file=>{setHistory(null);onFiles([file],history);}}/>}
 </>;
}
module.exports={GENERIC,GenericCsvAccountGroup,genericRequest};
