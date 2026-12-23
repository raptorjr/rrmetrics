const React=require('react');
const {Settings:SettingsIcon,FileSpreadsheet}=require('lucide-react');
const {createContext,useContext,useState,useRef,useEffect,useMemo,useId}=React;
const {MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES,readCsvFile,parseCsv,createStaging}=require('../../utils/csvImportSandbox');
const {adapters,analyze,discoverCostMarkets,resolveCostRates,reconcileTestPositions}=require('../../utils/topstepCsvAdapter');
const {formatDateEST,formatDateTimeEST}=require('../../utils/dateUtils');
const InfoTooltip=require('../shared/InfoTooltip');
const CsvTestJournalPanel=require('./CsvTestJournalPanel');
const TopstepFileHistory=require('./TopstepFileHistory');
const TopstepNewAccountWizard=require('./TopstepNewAccountWizard');
const {GenericCsvAccountGroup,GenericCsvWizard}=require('./GenericCsvWizard');
const {GENERIC}=require('./GenericCsvAccounts');
const ReportCsvWizard=require('./ReportCsvWizard');
const {CSV_PROVIDERS,csvProvider}=require('../../utils/csvProviders');
const {GenericCsvFormatManager}=require('./GenericCsvFormats');
const TopstepDropDestination=require('./TopstepDropDestination');
const TopstepBackgroundFolder=require('./TopstepBackgroundFolder');
const TopstepMonitoringSettings=require('./TopstepMonitoringSettings');
const {TopstepImportQuestions,importQuestions}=require('./TopstepImportQuestions');
const useTopstepBrowserImport=require('./useTopstepBrowserImport');
const {AppModal,useConfirm}=require('../shared/AppModal');
const {authFetch}=require('../../helper');
async function csvRequest(path,data){
 const response=await authFetch('/api/csv/'+path,{cache:'no-store',...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Could not reach the journal. Retry the import.');
 return result;
}
const journal=(path='',data)=>csvRequest('topstep'+path,data);
const Context=createContext(null);
// Visibility is independent of the staged import state. Sidebar consumers do
// not rerender on every folder scan or CSV review.
const AvailabilityContext=createContext(null);
const BrowserImportRevisionContext=createContext(0);
const useCsvImportRevision=()=>useContext(BrowserImportRevisionContext);
const useCsvImportAvailability=()=>useContext(AvailabilityContext);
const TOPSTEP_ICON='/assets/img/topstep.png';
function TopstepIcon(){return <img src={TOPSTEP_ICON} alt="" className="w-12 h-12 rounded-lg object-contain mx-auto" />;}
const initial=()=>({tradesAccount:'',feeMode:'unknown',costs:{}});
const empty={records:[],history:[],files:[]};
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-4 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
const technicalSummary='cursor-pointer text-sm font-medium text-text-primary focus-visible:outline focus-visible:outline-accent rounded-sm';
const money=v=>v==null?'Unknown':v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const fileDrag=e=>Array.from(e.dataTransfer?.types??[]).includes('Files')||!!e.dataTransfer?.files?.length;
const leftTarget=e=>!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget));
function tileDragOver(e,disabled,setOver){
 if(!fileDrag(e))return;
 e.preventDefault();e.dataTransfer.dropEffect=disabled?'none':'copy';setOver(!disabled);
}

function FileResults({files,saved=false,compact=false}){
 if(!files?.length)return null;
 const count=files.filter(f=>f.status==='new').length;
 return <div className="space-y-1 text-sm">
  {compact?(files.length>1&&<p className="text-xs text-text-secondary">{[count>0?count+(count===1?' new file':' new files')+(saved?' saved':''):'',files.length>count?(files.length-count)+' already saved':''].filter(Boolean).join(' · ')}</p>):<p><strong>{count}</strong> {saved?'new files saved':'new files'} · <strong>{files.length-count}</strong> already saved</p>}
  <div className="max-h-40 overflow-auto divide-y divide-border">
   {files.map((f,i)=><div key={i} className="flex flex-wrap justify-between gap-1 py-1"><span className="break-all">{f.filename}{!compact&&' · '+f.sourceRows+' rows'}</span><span className={f.status==='new'?'text-positive':'text-text-secondary'}>{f.status==='new'?(saved?'Saved':'New file'):'Already saved'}</span></div>)}
  </div>
 </div>;
}
// Keep the account selection, settings, and file picker as separate native
// buttons. The gear does not bubble into the account selection action.
function CsvAccountTile({account,summary,selected,disabled,status,onSelect,onSettings,onFiles,onReview}){
 const input=useRef(null),[over,setOver]=useState(false);
 const name=account.name;
 const add=files=>{const list=Array.from(files);if(!disabled&&list.length)onFiles(list);};
 return <article className={'relative flex flex-col rounded-xl border min-w-0 '+(selected||over?'border-accent bg-bg-input':'border-border hover:bg-bg-input/50')}
  aria-label={'CSV account '+name} data-csv-drop-tile="account"
  onDragOver={e=>tileDragOver(e,disabled,setOver)}
  onDragLeave={e=>{if(leftTarget(e))setOver(false);}}
  onDrop={e=>{if(!fileDrag(e))return;e.preventDefault();e.stopPropagation();setOver(false);add(e.dataTransfer.files);}}>
  <button type="button" aria-pressed={selected} aria-label={'Open CSV account '+name} disabled={disabled}
   className="text-center flex-1 min-w-0 px-3 pt-4 pb-2 space-y-2 rounded-lg focus-visible:outline focus-visible:outline-accent" onClick={onSelect}>
   <TopstepIcon/>
   <strong className="block break-words text-sm leading-snug">{name}</strong>
   <p className="text-xs text-text-secondary break-words">{summary?.lastImport?'Last file import: '+formatDateTimeEST(summary.lastImport):summary?'No tracked file imports':'Import date unavailable'}</p>
  </button>
  <button type="button" aria-label={'CSV settings for '+name} title="Account settings and file history" aria-haspopup="dialog"
   disabled={disabled} onClick={onSettings} className="absolute top-2 right-2 w-8 h-8 flex items-center justify-center rounded-md text-text-secondary hover:bg-bg-surface hover:text-text-primary disabled:opacity-40 focus-visible:outline focus-visible:outline-accent"><SettingsIcon size={18} aria-hidden="true"/></button>
  <div className="px-3 pb-3 space-y-2 text-center">
   {status&&(status.review?<button type="button" disabled={disabled} aria-label={'Review CSV import for '+name} aria-haspopup="dialog" className={button+' w-full text-xs !py-1.5 '+(status.warning?'text-warning':'text-accent')} onClick={onReview}>{status.text}</button>:<p role="status" className={'text-xs break-words '+(status.warning?'text-warning':'text-text-secondary')}>{status.text}</p>)}
   <button type="button" disabled={disabled} aria-label={'Select CSV files for '+name} title="Select CSV files or drop them on this tile" className={button+' w-full text-xs !py-1.5'} onClick={()=>input.current?.click()}>Select CSV files</button>
   <input ref={input} aria-label={'CSV files for '+name} type="file" accept=".csv,text/csv" multiple hidden onChange={e=>{add(e.target.files);e.target.value='';}}/>
  </div>
 </article>;
}
// Keep each authenticated preference and request/error state independent so a
// disabled or unavailable provider cannot gate another provider's workspace.
function useProviderCsvAvailability(provider,blocked,blockedRef){
 const [data,setData]=useState(null),[error,setError]=useState(''),[saving,setSaving]=useState(false),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 const inFlight=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  let active=true;setLoading(true);
  csvRequest(provider+'/availability').then(result=>{
   if(!active)return;
   if(typeof result.profile!=='string'||typeof result.enabled!=='boolean')throw Error('Invalid CSV import setting.');
   setData(result);setError('');
  }).catch(()=>{if(active)setError('Could not load CSV import setting.');})
    .finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[provider,revision]);
 const change=async next=>{
  if(!data||loading||blocked||blockedRef?.current||inFlight.current)return;
  inFlight.current=true;setSaving(true);setError('');
  try{
   const result=await csvRequest(provider+'/availability',{profile:data.profile,enabled:next});
   if(result.profile!==data.profile||result.enabled!==next)throw Error('Invalid CSV import setting.');
   if(mounted.current)setData(result);
  }catch{if(mounted.current)setError('Could not save CSV import setting. Retry to confirm the saved value.');}
  finally{inFlight.current=false;if(mounted.current)setSaving(false);}
 };
 return useMemo(()=>({data,enabled:data?.enabled===true,loaded:data!==null,error,busy:saving||loading||blocked,saving,change,retry:()=>setRevision(n=>n+1)}),[data,error,saving,loading,blocked]);
}
// Providers that share a report format still have independent settings. One
// request loads them all; saving one never touches another.
function useNamedCsvProviders(){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0),[state,setState]=useState({key:null,saving:false,error:''});
 const inFlight=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  let active=true;setLoading(true);
  csvRequest('providers').then(result=>{
   if(typeof result.profile!=='string'||!result.providers||typeof result.providers!=='object')throw Error('Invalid CSV import setting.');
   if(active){setData(result);setState({key:null,saving:false,error:''});}
  }).catch(()=>{if(active)setState({key:null,saving:false,error:'Could not load CSV import setting.'});}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[revision]);
 const change=async(key,enabled)=>{
  if(!data||loading||inFlight.current)return;
  inFlight.current=true;setState({key,saving:true,error:''});
  try{
   const result=await csvRequest('providers',{profile:data.profile,provider:key,enabled});
   if(result.profile!==data.profile||result.providers?.[key]!==enabled)throw Error('Invalid CSV import setting.');
   if(mounted.current){setData(result);setState({key:null,saving:false,error:''});}
  }catch{if(mounted.current)setState({key,saving:false,error:'Could not save CSV import setting. Retry to confirm the saved value.'});}
  finally{inFlight.current=false;}
 };
 return useMemo(()=>({profile:data?.profile,enabled:CSV_PROVIDERS.filter(p=>data?.providers[p.key]===true),byKey:Object.fromEntries(CSV_PROVIDERS.map(p=>[p.key,{
  enabled:data?.providers[p.key]===true,loaded:data!==null,busy:loading||state.saving,saving:state.saving&&state.key===p.key,
  error:state.key===null||state.key===p.key?state.error:'',change:next=>change(p.key,next),retry:()=>setRevision(n=>n+1)}]))}),[data,loading,state]);
}
function CsvSandboxProvider({children}){
 const [requested,setRequested]=useState(false);
 const [prefs,setPrefs]=useState(null),[prefsError,setPrefsError]=useState('');
 const store=useRef(null);if(!store.current)store.current=createStaging();
 const [snapshot,setSnapshot]=useState(empty),[config,setConfig]=useState(initial),configRef=useRef(config);
 const [fileError,setFileError]=useState(''),[busy,setBusy]=useState(false);
 const [browserRevision,setBrowserRevision]=useState(0);
 const manualWaiting=useRef(new Map());
 const manualBusy=useRef(false),alive=useRef(true),epoch=useRef(0),stageRevision=useRef(0);
 const topstep=useProviderCsvAvailability('topstep',busy,manualBusy);
 const generic=useProviderCsvAvailability('generic',false);
 const named=useNamedCsvProviders();
 // One folder monitor serves every completed-trade account; the server checks
 // each account's own provider setting.
 const mappedData=useMemo(()=>{const profile=generic.data?.profile??named.profile;return profile?{profile,enabled:generic.enabled||named.enabled.length>0}:null;},[generic.data,generic.enabled,named]);
 const genericBrowser=useTopstepBrowserImport(mappedData,(path,body)=>csvRequest('generic'+path,body),()=>setBrowserRevision(n=>n+1),'generic');
 const browser=useTopstepBrowserImport(topstep.data,journal,()=>{
  setBrowserRevision(n=>n+1);
  // Refresh saved totals without clearing or touching any manual preview.
  void refreshPreferences();
 });
 const publish=()=>{stageRevision.current++;if(alive.current)setSnapshot(store.current.snapshot());};
 const accept=(name,raw,error)=>{
  if(!alive.current)return;
  const result=error?store.current.reject(name,error):store.current.import(raw.text,name,adapters,configRef.current,raw);publish();return result;
 };
 const configure=changes=>{
  const previous=configRef.current,next={...previous,...changes};
  if(store.current.snapshot().records.some(r=>r.format==='TopstepX Trades')&&next.tradesAccount!==previous.tradesAccount)return;
  configRef.current=next;setConfig(next);
  // Only a committed account mapping retries files awaiting that setting.
   if(next.tradesAccount?.trim()&&next.tradesAccount!==previous.tradesAccount){void retryManual();}
 };
 useEffect(()=>{
  alive.current=true;let active=true;
  if(requested)journal().then(data=>{
   if(!active)return;
   setPrefs(data);
   // Even a single saved account is not proof of an account-less Trades
   // export's ownership. A fresh workspace still requires explicit selection.
   configure({costs:Object.assign({},...data.accounts.map(a=>a.costs))});
  }).catch(()=>{if(active)setPrefsError('Could not load Topstep preferences. Reload before importing.');});
  return()=>{active=false;alive.current=false;epoch.current++;};
 },[requested]);
 const refreshPreferences=async()=>{
  try{const data=await journal();if(alive.current){setPrefs(data);setPrefsError('');}return true;}
  catch{if(alive.current)setPrefsError('Could not refresh saved account totals. Retry refresh.');return false;}
 };
 const retryManual=()=>{
  if(configRef.current.tradesAccount&&manualWaiting.current.size)return add(manualWaiting.current.values());
 };
 const add=async files=>{
  if(manualBusy.current)return;manualBusy.current=true;setBusy(true);setFileError('');
  const current=epoch.current;
  try{
   for(const file of Array.from(files)){
    if(current!==epoch.current||!alive.current)return;
    manualWaiting.current.delete(file.name);
    if(!file.name.toLowerCase().endsWith('.csv')){setFileError('Only CSV files are supported.');continue;}
    if(file.size>MAX_BYTES){setFileError(file.name+': File exceeds 8 MB.');continue;}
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
    catch{if(alive.current)setFileError('Could not read '+file.name);}
   }
  }finally{
   manualBusy.current=false;
   if(alive.current){setBusy(false);void retryManual();}
  }
 };
 // Supplemental Trades must pass the exact combined server preview before
 // being added to the live browser staging. Watcher activity can invalidate a
 // candidate while it is being checked; never overwrite a newer snapshot.
 const supplement=async(files,expected,draft)=>{
  if(manualBusy.current||!expected||configRef.current.tradesAccount!==expected.sourceAccount||prefs?.profile!==expected.profile)throw Error('The import changed. Review the latest files and try again.');
  const account=expected.sourceAccount,original=store.current,revision=stageRevision.current,before=configRef.current;
  const originalFiles=original.snapshot().files,scoped=originalFiles.filter(f=>f.accounts.includes(account));
  if(scoped.length!==expected.files.length||scoped.some((f,i)=>f.name!==expected.files[i].name||f.base64!==expected.files[i].base64))throw Error('The import changed. Review the latest files and try again.');
  manualBusy.current=true;setBusy(true);
  const valid=()=>alive.current&&store.current===original&&stageRevision.current===revision&&configRef.current===before;
  try{
   const byteCount=b64=>b64.length/4*3-(b64.endsWith('==')?2:b64.endsWith('=')?1:0);
   if(originalFiles.length+files.length>MAX_STAGED_FILES||originalFiles.reduce((n,f)=>n+byteCount(f.base64),0)+files.reduce((n,f)=>n+f.size,0)>MAX_STAGED_BYTES)
    throw Error('Choose a smaller combined CSV batch (maximum 100 files and 16 MB total).');
   const candidate=original.fork(),known=new Set(originalFiles.map(f=>f.base64));
   const nextConfig={tradesAccount:account,feeMode:draft.feeMode,costs:draft.costs};
   let added=0;
   for(const file of files){
    try{
     if(!file.name.toLowerCase().endsWith('.csv')||file.size>MAX_BYTES)throw Error('Choose a CSV file of at most 8 MB.');
     const raw=await readCsvFile(file);
     if(!valid())throw Error('The import changed. Review the latest files and try again.');
     const {header}=parseCsv(raw.text),matches=adapters.filter(a=>a.detect(header));
     if(matches.length!==1)throw Error('Unrecognized or ambiguous TopstepX CSV format.');
     if(matches[0].id!=='TopstepX Trades')throw Error('Select a TopstepX Trades export, not Orders. Your current files are unchanged.');
     if(known.has(raw.base64))continue;
     const entry=candidate.import(raw.text,file.name,adapters,nextConfig,raw);
     if(entry.status!=='Imported')throw Error(entry.error);
     known.add(raw.base64);added++;
    }catch(e){throw Error(file.name+': '+e.message);}
   }
   if(!valid())throw Error('The import changed. Review the latest files and try again.');
   if(!added)return false;
   const combined={...expected,feeMode:draft.feeMode,costs:draft.costs,files:candidate.snapshot().files.filter(f=>f.accounts.includes(account)).map(({name,base64})=>({name,base64}))};
   await journal('/preview',combined);
   if(!valid())throw Error('New staging or settings arrived during review. Your original files are unchanged; try adding the Trades export again.');
   // Do not adopt inferred settings from the preview as a manual override.
   // The normal scoped preview rechecks the accepted candidate before saving.
   configure({feeMode:draft.feeMode,costs:draft.costs});store.current=candidate;publish();
   return true;
  }finally{manualBusy.current=false;if(alive.current){setBusy(false);void retryManual();}}
 };
 const clear=()=>{setFileError('');manualWaiting.current.clear();epoch.current++;store.current.clear();publish();};
 const accounts=useMemo(()=>[...new Set(snapshot.records.filter(r=>r.format==='TopstepX Orders').map(r=>r.account))].sort(),[snapshot]);
 const results=useMemo(()=>analyze(snapshot.records,config),[snapshot,config]);
 const access=useMemo(()=>({...named.byKey,enabled:topstep.enabled||generic.enabled||named.enabled.length>0,named:named.enabled,topstep,generic}),[topstep,generic,named]);
 return <BrowserImportRevisionContext.Provider value={browserRevision}><AvailabilityContext.Provider value={access}><Context.Provider value={{setRequested,prefs,prefsError,setPrefs,refreshPreferences,snapshot,config,configure,browser,genericBrowser,fileError,busy,add,supplement,clear,accounts,results}}>{children}</Context.Provider></AvailabilityContext.Provider></BrowserImportRevisionContext.Provider>;
}
function CsvSandboxPanel({triggerReload,genericEnabled=false,providers=[],genericFiles,setGenericFiles,genericRevision,onGenericChanged,genericBrowser}){
 const s=useContext(Context),input=useRef(null),[drag,setDrag]=useState(false),[manualAccount,setManualAccount]=useState(false),[manualDraft,setManualDraft]=useState('');
 useEffect(()=>{s?.setRequested(true);},[]);
 if(!s)return null;
 const {snapshot,config,configure,results,prefs,prefsError,setPrefs}=s;
 const [help,setHelp]=useState(false),[helpError,setHelpError]=useState('');
 const [choice,setChoice]=useState(''),[preview,setPreview]=useState(null),[error,setError]=useState(''),[saved,setSaved]=useState(null),[saving,setSaving]=useState(false);
 const [savedInput,setSavedInput]=useState(null),[switchTo,setSwitchTo]=useState(null);
 const [questionDraft,setQuestionDraft]=useState(null),[supplementError,setSupplementError]=useState(''),[supplementNotice,setSupplementNotice]=useState('');
 const [historyRevision,setHistoryRevision]=useState(0),[dialog,setDialog]=useState(null);
 const newFileInput=useRef(null),[newFiles,setNewFiles]=useState(null),[newAccountSaved,setNewAccountSaved]=useState(null),[testWorkspace,setTestWorkspace]=useState(false);
 const [workspaceOver,setWorkspaceOver]=useState(false),[newOver,setNewOver]=useState(false),[routeFiles,setRouteFiles]=useState(null);
 const [linkedExpanded,setLinkedExpanded]=useState(false),linkedRegionId=useId();
 const confirmBackgroundAction=useConfirm();
 const {watches:folderWatches,loading:folderLoading,error:folderError,adopt:adoptFolders,refresh:refreshFolders}=s.browser;
 const [folderActionError,setFolderActionError]=useState(''),[folderBusy,setFolderBusy]=useState(false);
 const mounted=useRef(true),folderMutating=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const changeFolderMode=async(name,mode)=>{
  if(folderMutating.current||!prefs?.profile)return;
  folderMutating.current=true;setFolderBusy(true);setFolderActionError('');
  try{await s.browser.setMode(name,mode);}
  catch(e){if(mounted.current)setFolderActionError(e.message);}
  finally{folderMutating.current=false;if(mounted.current)setFolderBusy(false);}
 };
 const chooseFolder=async name=>{
  if(folderMutating.current)return;
  folderMutating.current=true;setFolderBusy(true);
  try{await s.browser.choose(name);}
  finally{folderMutating.current=false;if(mounted.current)setFolderBusy(false);}
 };
 const ignorePending=async(name,pending)=>{
  if(folderMutating.current||!prefs?.profile)return;
  folderMutating.current=true;setFolderBusy(true);setFolderActionError('');
  try{
   if(!await confirmBackgroundAction({title:'Ignore pending CSV file?',message:'RR will skip these exact file bytes for automatic imports into this account. Your original file and saved journal are unchanged. You can still import the file manually.',confirmLabel:'Ignore'}))return;
   if(!mounted.current)return;
   adoptFolders(await journal('/folders/ignore',{profile:prefs.profile,sourceAccount:name,digest:pending.digest}));
  }catch(e){if(mounted.current)setFolderActionError(e.message);}
  finally{folderMutating.current=false;if(mounted.current){setFolderBusy(false);void refreshFolders();}}
 };
 const names=useMemo(()=>[...new Set(snapshot.records.map(r=>r.account))],[snapshot.records]);
 const source=config.tradesAccount?(names.includes(config.tradesAccount)?config.tradesAccount:''):names.length===1?names[0]:names.includes(choice)?choice:'';
 const options=[...new Set([...s.accounts,...(prefs?.providerAccounts||[]),...(prefs?.accounts||[]).map(a=>a.name)])];
 const confirmAccount=tradesAccount=>{
  const remembered=prefs.accounts.find(a=>a.name===tradesAccount);
  configure({tradesAccount,feeMode:remembered?.feeMode??'unknown',costs:{...config.costs,...remembered?.costs}});
 };
 const clearStaged=()=>{
  setSaved(null);setSavedInput(null);setPreview(null);setError('');setChoice('');setQuestionDraft(null);setSupplementError('');setSupplementNotice('');s.clear();
 };
 const finishIntent=intent=>{
  if(intent.dialog)setDialog(intent.dialog);
  if(intent.files?.length)void s.add(intent.files);
 };
 const completeSwitch=(name,intent={})=>{
  clearStaged();setSaved(null);setManualAccount(false);setManualDraft('');confirmAccount(name);setSwitchTo(null);
  setDialog(intent.dialog??null);
  if(intent.files?.length)void s.add(intent.files);
 };
 const selectWorkspace=(name,intent={})=>{
  if(s.busy||saving)return;
  if(name===config.tradesAccount&&(name||!snapshot.history.length)){finishIntent(intent);return;}
  if(config.tradesAccount||name===''){
   if((snapshot.history.length||snapshot.files.length)&&!(alreadySaved&&names.length===1&&snapshot.history.every(h=>h.status==='Imported'))){setSwitchTo({name,intent});return;}
   completeSwitch(name,intent);return;
  }
  // A tile action must not silently reuse an unassigned test preview.
  if(intent.dialog&&(snapshot.history.length||snapshot.files.length)){setSwitchTo({name,intent});return;}
  // First mapping may resolve Trades files which are already waiting.
  setManualAccount(false);setManualDraft('');confirmAccount(name);finishIntent(intent);
 };
 const reviewBackground=async(name,digests)=>{
  if(folderMutating.current||s.busy||saving||!prefs?.profile)return;
  if(!digests.length){selectWorkspace(name,{dialog:'settings'});return;}
  folderMutating.current=true;setFolderBusy(true);setFolderActionError('');
  try{
   const data=await journal('/folders/pending',{profile:prefs.profile,sourceAccount:name,digests});
   if(data.profile!==prefs.profile||data.account!==name||!Array.isArray(data.files))throw Error('Pending files changed. Refresh and try again.');
   if(!mounted.current)return;
   const files=data.files.map(f=>{
    if(!digests.includes(f.digest)||typeof f.name!=='string'||typeof f.base64!=='string'||f.base64.length>4*Math.ceil(MAX_BYTES/3))throw Error('Invalid pending file.');
    return new File([Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0))],f.name,{type:'text/csv'});
   });
   if(files.length)selectWorkspace(name,{dialog:'import',files});
   else selectWorkspace(name,{dialog:'settings'});
  }catch(e){if(mounted.current){setFolderActionError(e.message);selectWorkspace(name,{dialog:'settings'});}}
  finally{folderMutating.current=false;if(mounted.current){setFolderBusy(false);void refreshFolders();}}
 };
 const batch=useMemo(()=>source&&prefs?{sourceAccount:source,files:snapshot.files.filter(f=>f.accounts.includes(source)).map(({name,base64})=>({name,base64})),
  profile:prefs.profile,feeMode:config.tradesAccount===source?config.feeMode:'unknown',costs:config.costs}:null,[source,prefs,snapshot.files,config]);
 const alreadySaved=!!(batch&&savedInput&&batch.sourceAccount===savedInput.sourceAccount&&batch.profile===savedInput.profile&&
  batch.feeMode===savedInput.feeMode&&JSON.stringify(batch.costs)===JSON.stringify(savedInput.costs)&&
  batch.files.length===savedInput.files.length&&batch.files.every((f,i)=>f.name===savedInput.files[i].name&&f.base64===savedInput.files[i].base64));
 useEffect(()=>{
  let current=true;
  setError('');setPreview(null);
  if(!batch||alreadySaved)return;
  const timer=setTimeout(()=>journal('/preview',batch).then(result=>{
   if(!current)return;
   if(result.settings.feeMode!=='unknown'&&batch.feeMode==='unknown'&&source===config.tradesAccount&&!prefs.accounts.some(a=>a.name===source)){
    configure({feeMode:result.settings.feeMode});return;
   }
   setPreview({batch,result});
  }).catch(e=>{if(current)setError(e.message);}),250);
  return ()=>{current=false;clearTimeout(timer);};
 },[batch,alreadySaved]);
 const report=preview?.batch===batch?preview.result:null;
 const questions=importQuestions(report),needsQuestions=questions.fee||questions.costs.length>0;
 const applyAnswers=draft=>{setSupplementError('');setSupplementNotice('');setQuestionDraft(null);configure({feeMode:draft.feeMode,costs:draft.costs});};
 const addSupplement=async(files,draft)=>{
  setSupplementError('');setSupplementNotice('');
  try{
   if(await s.supplement(files,batch,draft))setQuestionDraft(null);
   else setSupplementNotice('These Trades files are already included.');
  }catch(e){setSupplementError(e.message);}
 };
 const save=async()=>{
  if(!report||saving||s.busy||alreadySaved||needsQuestions)return;
  setSaving(true);setError('');
  try{
   const result=await journal('/import',{...batch,token:report.token});
   setSaved(result);
   // The successfully committed settings, not preview-inferred mode, are
   // reusable for the next import. Match the saved-input guard to that state.
   const committedCosts={...config.costs,...result.settings.costs};
   setSavedInput({...batch,feeMode:result.settings.feeMode,costs:committedCosts});setPreview(null);
   configure({feeMode:result.settings.feeMode,costs:committedCosts});setQuestionDraft(null);setSupplementError('');setSupplementNotice('');
   setPrefs(old=>({...old,accounts:[...old.accounts.filter(a=>a.name!==source),{name:source,...result.settings}]}));
   setHistoryRevision(n=>n+1);
   triggerReload?.();
   await s.refreshPreferences();
  }catch(e){setError(e.message);setPreview(null);}finally{setSaving(false);}
 };
 const dismiss=async()=>{
  if(!prefs.acknowledged){
   try{await journal('/help',{});setPrefs(old=>({...old,acknowledged:true}));}
   catch{setHelpError('Could not remember this choice. Reload and try again.');return;}
  }
  setHelp(false);
 };
 if(!prefs){
  const loading=<section aria-label="TopstepX CSV imports" className="rounded-xl border border-border bg-bg-surface p-4 space-y-2"><h2 className="text-lg font-semibold">TopstepX</h2><p role="status">{prefsError?<>{prefsError} <button className={button} onClick={s.refreshPreferences}>Retry</button></>:'Loading Topstep settings…'}</p></section>;
  return providers.length?<GenericCsvWorkspace providers={providers} files={genericFiles} onFiles={setGenericFiles} before={loading} browser={genericBrowser} revision={genericRevision} onChanged={onGenericChanged}/>:<div className="space-y-4"><CsvWorkspaceHeading topstep/>{loading}</div>;
 }
 const effectiveConfig=config.feeMode==='unknown'&&report?.settings.feeMode!=='unknown'&&report?.settings.feeMode
  ?{...config,feeMode:report.settings.feeMode}:config;
 const combined=reconcileTestPositions(snapshot.records,effectiveConfig);
 const reported=combined.positions.filter(p=>p.costSource==='reported').length;
 const totalNet=combined.positions.reduce((n,p)=>n+p.net,0);
 const latestFiles=[...new Map([...snapshot.history].reverse().map(h=>[h.name,h])).values()];
 const fileProblems=latestFiles.filter(h=>h.status!=='Imported');
 const markets=discoverCostMarkets(snapshot.records),rates=resolveCostRates(snapshot.records,effectiveConfig);
 const accountLocked=snapshot.records.some(r=>r.format==='TopstepX Trades');
 const useManual=manualAccount||(!options.includes(config.tradesAccount)&&!!config.tradesAccount);
 const selectedAccount=useManual?'manual':config.tradesAccount?'known:'+config.tradesAccount:'';
 const activeAccount=config.tradesAccount||source;
 const storedAccount=prefs.accounts.some(a=>a.name===activeAccount);
 const newAccountComplete=result=>{
  setNewFiles(null);setNewAccountSaved(result);
  setPrefs(old=>({...old,accounts:[...old.accounts.filter(a=>a.name!==result.name),{name:result.name,...result.settings}]}));
  // Keep a previously selected workspace (and its folder/preview) untouched.
  if(!activeAccount&&!snapshot.history.length)configure({tradesAccount:result.name,feeMode:result.settings.feeMode,costs:{...config.costs,...result.settings.costs}});
  setHistoryRevision(n=>n+1);triggerReload?.();void s.refreshPreferences();
 };
 const dropBlocked=saving||s.busy||folderBusy||!!dialog||!!newFiles||!!switchTo||help||!!routeFiles||!!genericFiles;
 const startGeneric=(files,account=null,provider=null)=>{if(files.length){setRouteFiles(null);setWorkspaceOver(false);setGenericFiles(files,account,provider);}};
 const startNew=(files,account=null)=>{
  if(!files.length)return;
  setNewAccountSaved(null);setNewFiles({files,account});
 };
 const routeDrop=(account,files)=>{
  if(saving||s.busy)return;
  setRouteFiles(null);
  if(account!==null&&prefs.accounts.some(a=>a.name===account))selectWorkspace(account,{dialog:'import',files});
  else startNew(files,account);
 };
 const workspaceDragOver=e=>{
  if(!fileDrag(e))return;
  e.preventDefault();
  if(!e.currentTarget.contains(e.target)||dropBlocked){e.dataTransfer.dropEffect='none';setWorkspaceOver(false);return;}
  if(e.target.closest?.('[data-csv-drop-tile]')){setWorkspaceOver(false);return;}
  e.dataTransfer.dropEffect='copy';setWorkspaceOver(true);
 };
 const workspaceDrop=e=>{
  if(!fileDrag(e))return;
  e.preventDefault();setWorkspaceOver(false);setNewOver(false);
  if(dropBlocked||!e.currentTarget.contains(e.target)||e.target.closest?.('[data-csv-drop-tile]'))return;
  const files=Array.from(e.dataTransfer.files);if(files.length)setRouteFiles(files);
 };
 const folderByAccount=new Map(folderWatches.map(w=>[w.account,w]));
 const summaries=new Map((prefs.summaries??[]).map(a=>{
  const lastImport=folderByAccount.get(a.name)?.lastImport;
  return [a.name,lastImport&&Date.parse(lastImport)>Date.parse(a.lastImport??'1970-01-01T00:00:00Z')?{...a,lastImport}:a];
 }));
 const costAction=storedAccount?needsQuestions:(report?.issues??combined.issues).some(i=>/cost|fee/i.test(i.reason));
 const feeNeeded=config.feeMode==='unknown'&&(report?.issues??combined.issues).some(i=>/fee interpretation/i.test(i.reason));
 const feeControl=<label className="block text-sm">Trades fee interpretation<select className={field} value={config.feeMode} onChange={e=>{setQuestionDraft(null);configure({feeMode:e.target.value});}}><option value="unknown">Not verified — show gross P/L only</option><option value="inclusive">Fees already include commissions</option><option value="separate">Fees and commissions are separate</option></select></label>;
 const statusFor=name=>{
  if(name===activeAccount){
   if(s.busy)return {text:'Reading files…'};
   if(s.fileError||error||fileProblems.length||(!alreadySaved&&(costAction||report?.issues.length||report?.warnings.length||names.some(n=>n!==config.tradesAccount))))return {text:'Review needed',warning:true,review:true};
   if(!alreadySaved&&batch&&batch.files.length)return {text:'Import review pending',review:true};
  }
  const watch=folderByAccount.get(name);
  if(watch?.pending.length)return {text:'Review pending files ('+watch.pending.length+')',warning:true,review:true,background:true};
  if(watch?.mode==='browser'&&s.browser.local[name]?.error)return {text:'Folder needs attention',warning:true,review:true,background:true};
  return null;
 };
 // A saved API binding is not a claim that the provider is online or that
 // API history is complete. Group only server-proved linked accounts; keep
 // every CSV action and automatic folder import available.
 const orderedAccounts=[...prefs.accounts].sort((a,b)=>a.name.localeCompare(b.name));
 const linkedAccounts=orderedAccounts.filter(a=>summaries.get(a.name)?.linked===true);
 const ordinaryAccounts=orderedAccounts.filter(a=>summaries.get(a.name)?.linked!==true);
 const linkedReviewCount=linkedAccounts.filter(a=>statusFor(a.name)?.review).length;
 const tileGrid={gridTemplateColumns:'repeat(auto-fill,minmax(min(100%,14rem),1fr))'};
 const accountTile=a=><CsvAccountTile key={a.name} account={a} summary={summaries.get(a.name)} selected={activeAccount===a.name}
  disabled={dropBlocked} status={statusFor(a.name)} onSelect={()=>selectWorkspace(a.name)} onSettings={()=>selectWorkspace(a.name,{dialog:'settings'})} onReview={()=>statusFor(a.name)?.background?reviewBackground(a.name,(folderByAccount.get(a.name)?.pending??[]).filter(p=>p.reviewable).map(p=>p.digest)):selectWorkspace(a.name,{dialog:'import'})}
  onFiles={files=>{setWorkspaceOver(false);selectWorkspace(a.name,{dialog:'import',files});}}/>;
 const sectionHelp=(title,text)=><div className="flex items-center gap-2"><h3 className="font-semibold">{title}</h3><InfoTooltip label={'About '+title.toLowerCase()} text={text}/></div>;
 const renderFolderSettings=()=>(
  <section className="rounded-xl border border-border p-3 sm:p-4 space-y-2">
   {sectionHelp('Automatic import','RR reads only CSV files from your chosen folder while RR is open. Recognized trading exports are imported automatically when all information is known; other imports wait for review. Use a dedicated folder for this account; Trades exports do not identify their account. Original files are never changed. Chrome may restrict some folders. Uncheck to pause; your selected folder is remembered on this device. You can always select or drop files on the account tile.')}
   {storedAccount?<TopstepMonitoringSettings key={prefs.profile+':'+activeAccount} watch={folderByAccount.get(activeAccount)} local={s.browser.local[activeAccount]}
    disabled={folderBusy||saving||s.busy} loading={folderLoading} error={folderActionError||folderError}
    onRetry={()=>{setFolderActionError('');void refreshFolders();}} onMode={mode=>changeFolderMode(activeAccount,mode)}
    onChoose={()=>chooseFolder(activeAccount)}/>:
    <p className="text-xs text-text-secondary">Select an existing CSV account to enable automatic browser import.</p>}
   <TopstepBackgroundFolder watch={folderByAccount.get(activeAccount)} busy={folderBusy||saving||s.busy}
    onReview={digests=>reviewBackground(activeAccount,digests)} onIgnore={pending=>ignorePending(activeAccount,pending)}/>
  </section>
 );
 const renderStagedTotals=()=>(
  <>
   {(snapshot.records.length>0||fileProblems.length>0)&&<p className="text-sm text-text-secondary">{snapshot.records.length} source records · {combined.positions.length} journal-ready positions{combined.positions.length>0?' · Net P/L $'+money(totalNet):''}</p>}
   {combined.positions.length>0&&<p className="text-xs text-text-secondary">{reported} with reported costs · {combined.positions.length-reported} with estimated costs. Staged totals exclude saved history not present in this tab.</p>}
  </>
 );
 const renderImportReview=(quiet=false)=>(
  <section className="rounded-xl border border-border p-3 sm:p-4 space-y-3">
  <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Import review</h3><button type="button" className={button} disabled={saving||s.busy||!(snapshot.history.length||s.fileError)} onClick={clearStaged}>Clear preview</button></div>
  {s.fileError&&<p role="alert" className="text-sm text-warning">{s.fileError}</p>}
  {s.busy&&<p role="status" className="text-sm">Reading files…</p>}
  {!s.busy&&!s.fileError&&!snapshot.files.length&&!fileProblems.length&&<p className="text-sm text-text-secondary">No new files staged. Select files from the account tile to start.</p>}
  {!alreadySaved&&batch&&!report&&!error&&<p role="status" className="text-sm">Checking new files against saved history…</p>}
  {config.tradesAccount&&names.some(n=>n!==config.tradesAccount)&&<p role="alert" className="text-sm text-warning">Files also contain Orders for {names.filter(n=>n!==config.tradesAccount).join(', ')}. Only {config.tradesAccount} can be imported in this workspace; switch accounts before importing the others.</p>}
  {!quiet&&!alreadySaved&&renderStagedTotals()}
  {!batch&&combined.issues.length>0&&<div role="alert" className="space-y-2">{combined.issues.map((i,n)=><div key={n} className="text-sm text-warning"><strong>{i.account} · {i.contract}: {i.reason} ({i.count})</strong><p className="text-xs text-text-secondary">{i.action}</p></div>)}</div>}
  {fileProblems.length>0&&<div role="alert" className="space-y-1">{fileProblems.map(h=><p key={h.name} className="text-xs text-warning break-words">{h.name}: {h.error} {h.status==='Awaiting account'?'Choose the Trades account above.':'Check the original export, then rescan or select the corrected file.'}</p>)}</div>}
  {!config.tradesAccount&&names.length>1&&<label>Journal source<select className={field} value={source} onChange={e=>setChoice(e.target.value)}><option value="">Choose account</option>{names.map(n=><option key={n}>{n}</option>)}</select></label>}
  {error&&<p role="alert" className="text-sm text-warning">{error} <button className={button} onClick={()=>configure({})}>Retry preview</button></p>}
  {saved&&saved.name===activeAccount&&<div role="status" className="rounded-lg border border-border p-3 text-sm space-y-1"><p className="text-positive font-semibold">{alreadySaved?'Saved':'Last import — saved'}{(!quiet||saved.display!==activeAccount)&&' '+saved.display} · {saved.added} new positions{(!quiet||saved.matched>0)&&' · '+saved.matched+' matched with API'}</p><p>{saved.positions} CSV-supported positions after import · Net P/L ${money(saved.net)}</p><FileResults files={saved.fileResults} compact={quiet} saved/>{alreadySaved&&<p className="text-text-secondary">These staged files are already saved. Add more files when ready.</p>}{saved.issues?.map((i,n)=><p key={n} className="text-warning">{i.contract} · {i.reason} — {i.action}</p>)}{saved.warnings?.map(w=><p key={w} className="text-warning">{w}</p>)}</div>}
  {report&&<div className="space-y-2 text-sm">
   {quiet?<>
    {report.display!==activeAccount&&<p>Destination: <strong>{report.display}</strong></p>}
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><p className="text-base font-semibold">{report.added===0?'No new positions':report.added+(report.added===1?' new position':' new positions')}</p>{report.matched>0&&<span className="text-xs text-text-secondary">{report.matched} matched with API</span>}</div>
    <FileResults files={report.fileResults} compact/>
    <p className="text-sm text-text-secondary">After import: {report.positions} CSV-supported {report.positions===1?'position':'positions'} · Net P/L ${money(report.net)}</p>
    {report.estimated>0&&<p className="text-xs text-text-secondary">Includes estimated trading costs for {report.estimated} {report.estimated===1?'position':'positions'}.</p>}
    {report.scale!==1&&<p className="text-sm text-text-secondary">Account scale ×{report.scale}</p>}
    {!report.positions&&<p role="alert" className="text-sm text-warning">No complete positions can be saved. Check the export or add complete history.</p>}
   </>:<>
    <p><strong>{report.display}</strong> · {report.accountId?'Topstep #'+report.accountId:'CSV journal · links to the identical Topstep account name on future sync'}{report.scale!==1?' · ×'+report.scale:''}</p>
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{[['New positions',report.added],['Matched with API',report.matched],['CSV-supported total',report.positions]].map(([label,count])=><div key={label} className="rounded-lg bg-bg-input p-3"><p className="text-lg font-semibold">{count}</p><p className="text-xs text-text-secondary">{label}</p></div>)}</div>
    <FileResults files={report.fileResults}/><p className="text-xs text-text-secondary">{report.reported} reported / {report.estimated} estimated costs · Net P/L including saved CSV history ${money(report.net)}</p>
   </>}
   {!!(report.issues.length||report.warnings.length)&&<div role="alert" className="text-warning">
    {report.issues.map((issue,i)=><p key={i}>{issue.contract} · {issue.reason} ({issue.count}) — {issue.action}</p>)}
    {report.warnings.map(w=><p key={w}>{w}</p>)}
   </div>}
   {storedAccount&&<button type="button" className={primary} disabled={saving||!report.positions||s.busy||alreadySaved||needsQuestions} onClick={save}>{saving?'Saving…':'Import to journal'}</button>}
  </div>}
  </section>
 );
 const renderCostSettings=(scoped=false,showAction=true,heading=true)=>{
  const visibleMarkets=scoped?markets.filter(m=>m.account===activeAccount):markets;
  return <section className="rounded-xl border border-border p-3 sm:p-4 space-y-2">
   {sectionHelp(heading?'Trading cost settings':'Market rates and fee interpretation','Trades exports report costs. Orders-only rates use USD per contract per side, inferred from consistent Trades rows when available. Edit to override; enter 0 for an explicitly zero cost. Reported Trades costs are unchanged. Rates are scoped to the account and market. Changes are applied with the next confirmed import.')}
   {showAction&&feeNeeded&&<p className="text-sm font-semibold text-warning">Action needed · choose the fee interpretation</p>}
   {feeControl}
  <div className="space-y-2">
   {visibleMarkets.length>0&&<h4 className="text-sm font-medium">Trading costs by detected market</h4>}
   {visibleMarkets.map(m=>{
    const rate=config.costs[m.key]??{},resolved=rates.get(m.key),fee=resolved.fee.value,commission=resolved.commission.value;
    const update=(field,value)=>{setQuestionDraft(null);configure({costs:{...config.costs,[m.key]:{...rate,[field]:value}}});};
    const reset=()=>{setQuestionDraft(null);configure({costs:{...config.costs,[m.key]:{}}});};
    const hint=field=>resolved[field].source==='inferred'?'Estimated from Trades':resolved[field].source==='manual'?'Manual override':'Unknown';
    return <div key={m.key} className="rounded-lg border border-border p-3 space-y-2">
     <div className="flex flex-wrap items-baseline gap-x-2"><strong className="text-sm">{m.market}</strong><span className="text-xs text-text-secondary break-all">{!scoped&&m.account+' · '}{m.contracts.join(', ')}</span></div>
     {m.hasOrders?<div className="grid grid-cols-2 gap-2 items-end">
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
  </div>
  </section>;
 };
 const diagnosticResults=effectiveConfig===config?results:analyze(snapshot.records,effectiveConfig);
 const renderDiagnostics=()=>(
  <details className="space-y-2"><summary className={technicalSummary}>Execution diagnostics ({diagnosticResults.length} contract scopes)</summary>
  {!diagnosticResults.length&&<p className="text-sm text-text-secondary">No accepted records.</p>}
  {diagnosticResults.map(r=><div key={JSON.stringify([r.account,r.contract])} className="rounded-lg border border-border p-3 space-y-2">
   <h4 className="font-medium break-words">{r.account} · {r.contract}</h4>
   {r.match&&<p className={'text-xs '+(r.match.exact?'text-positive':'text-text-secondary')}>{r.match.exact?'Exact execution group match':'Different execution coverage'} · {r.match.matched}/{r.match.trades} Trades · {r.match.orders} Orders groups</p>}
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{[['Trades',r.trades],['Orders',r.orders]].map(([label,v])=>v&&<div key={label} className="rounded-lg bg-bg-input p-3 space-y-1 text-sm"><strong>{label}</strong><div className="flex justify-between"><span>Source rows</span><span>{v.rows}{v.filled!==null?' ('+v.filled+' filled)':''}</span></div><div className="flex justify-between"><span>Complete positions</span><span>{v.completed.length}</span></div><div className="flex justify-between"><span>Gross P/L</span><strong>{money(v.gross)}</strong></div><div className="flex justify-between"><span>Costs {label==='Orders'?'(estimated)':''}</span><span>{money(v.cost)}</span></div>{label==='Orders'&&<><div className="flex justify-between"><span>Fees (estimated)</span><span>{money(v.fees)}</span></div><div className="flex justify-between"><span>Commission (estimated)</span><span>{money(v.commissions)}</span></div></>}<div className="flex justify-between"><span>Net P/L</span><strong>{money(v.net)}</strong></div>{label==='Trades'&&<p className="text-xs text-text-secondary">Reported fees: {money(v.reportedFees)} · commissions: {money(v.reportedCommissions)}</p>}{v.leadingGap?.recovered&&<p className="text-xs text-warning">Missing opening history before {formatDateTimeEST(v.leadingGap.time)}. Later complete positions are included.</p>}{v.warning&&<p role="alert" className="text-xs text-warning">{v.warning}{v.warningAt!==null?' at '+formatDateTimeEST(v.warningAt):''}. Remaining history not reconstructed.</p>}{v.open&&<p className="text-xs text-warning">Unclosed execution sequence.</p>}
   <details className="text-xs"><summary className="cursor-pointer">Reconstructed positions</summary><div className="max-h-64 overflow-auto"><table className="w-full text-left"><thead><tr>{['Exit','Side','Qty','Gross','Net'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{v.completed.map((p,i)=><tr key={i} className="border-t border-border"><td>{formatDateTimeEST(p.exitTime)}</td><td>{p.direction===1?'Long':'Short'}</td><td>{p.size}</td><td>{money(p.gross)}</td><td>{money(p.net)}</td></tr>)}</tbody></table></div></details></div>)}</div>
  </div>)}</details>
 );
 const renderTestWorkspace=()=>(
 <section className="rounded-xl border border-border bg-bg-surface p-3 sm:p-4 space-y-3">
  {!storedAccount&&<h3 className="font-semibold">Test journal staging</h3>}
  {storedAccount&&newAccountSaved?.name===activeAccount&&<div role="status" className="text-sm space-y-1"><p className="font-semibold text-positive">Created {newAccountSaved.display} · {newAccountSaved.added} new positions · {newAccountSaved.matched} matched with API</p><FileResults files={newAccountSaved.fileResults} saved/></div>}
  {(!storedAccount||!config.tradesAccount)&&<div className="space-y-2">
  <label className="block text-sm">Trades export account<select className={field} value={selectedAccount} disabled={accountLocked||saving||s.busy} onChange={e=>{const value=e.target.value;setManualAccount(value==='manual');setManualDraft('');if(value.startsWith('known:'))selectWorkspace(value.slice(6));else if(value==='')selectWorkspace('');}}><option value="">Select account</option>{options.map(a=><option key={a} value={'known:'+a}>{a}</option>)}<option value="manual">Enter account manually…</option></select></label>
  {useManual&&<div className="flex flex-wrap items-end gap-2"><label className="block text-sm flex-1">Account name<input className={field} value={accountLocked?config.tradesAccount:manualDraft||config.tradesAccount} disabled={accountLocked||saving||s.busy} onChange={e=>setManualDraft(e.target.value)} placeholder="Exact account name"/></label>{!accountLocked&&<button type="button" className={button} disabled={!manualDraft.trim()||manualDraft.trim().length>250} onClick={()=>selectWorkspace(manualDraft.trim())}>Use account</button>}</div>}
  <p className="text-xs text-text-secondary">Trades files do not contain an account name. Select or enter the exact Topstep account name; Orders files can identify the account automatically.</p>
  </div>}
  {renderFolderSettings()}
  <div className={'rounded-xl border border-dashed p-5 text-center space-y-2 '+(drag?'border-accent':'border-border')} data-csv-drop-tile="test" onDragOver={e=>tileDragOver(e,dropBlocked,setDrag)} onDragLeave={()=>setDrag(false)} onDrop={e=>{if(!fileDrag(e))return;e.preventDefault();e.stopPropagation();setDrag(false);if(!dropBlocked)void s.add(e.dataTransfer.files);}}>
   <p className="font-medium">Drop TopstepX CSV files here</p><button type="button" disabled={s.busy||saving} className={primary} onClick={()=>input.current?.click()}>Select CSV files</button>
   <input ref={input} type="file" accept=".csv,text/csv" multiple hidden onChange={e=>{void s.add(e.target.files);e.target.value='';}}/>
  </div>
  {renderCostSettings()}
  {renderImportReview()}
  {renderDiagnostics()}
 </section>
 );
 const renderStagedHistory=(compact=false)=>{
  const details=<details className="space-y-2"><summary className={compact?technicalSummary:'cursor-pointer font-semibold'}>Staged file history ({snapshot.history.length})</summary>
  {!snapshot.history.length&&<p className="text-sm text-text-secondary">No files processed.</p>}
  {snapshot.history.map((h,i)=><div key={i} className="border-t border-border py-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong className="break-all">{h.name}</strong><span className={h.status==='Imported'?'text-positive':'text-warning'}>{h.status}</span></div><p className="text-xs text-text-secondary">{formatDateTimeEST(h.at)} · {h.format||'Not imported'} · {h.added} new · {h.duplicates} duplicate</p>{h.error&&<p className="text-xs text-warning">{h.error}</p>}</div>)}
  </details>;
  return compact?details:<section className="rounded-xl border border-border bg-bg-surface p-3 sm:p-4 space-y-2">{details}</section>;
 };
 const renderAdvancedDetails=()=>{
  const outcome=report??(saved?.name===activeAccount?saved:null);
  const showCosts=report&&!alreadySaved&&!needsQuestions&&markets.some(m=>m.account===activeAccount);
  const showDiagnostics=!needsQuestions&&diagnosticResults.length>0;
  if(!snapshot.history.length&&!showCosts&&!showDiagnostics&&!outcome)return null;
  return <details className="space-y-3" aria-label="Advanced import details">
   <summary className="cursor-pointer text-xs text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-accent rounded-sm">Advanced details</summary>
   <div className="space-y-3 pl-2 border-l border-border">
    {!needsQuestions&&(snapshot.records.length>0||outcome)&&<section className="space-y-1 text-xs text-text-secondary">
     <h4 className="font-medium text-sm text-text-primary">Import details</h4>
     {renderStagedTotals()}
     {outcome&&<>
      <p>{outcome.accountId?'Topstep #'+outcome.accountId:'CSV journal · links to the identical Topstep account name on future sync'}{outcome.scale!==1?' · ×'+outcome.scale:''}</p>
      <p>{outcome.reported} reported / {outcome.estimated} estimated costs</p>
      {outcome.fileResults?.map((f,i)=><p key={i} className="break-words">{f.filename} · {f.sourceRows} {f.sourceRows===1?'row':'rows'}</p>)}
     </>}
    </section>}
    {showCosts&&<details className="space-y-2"><summary className={technicalSummary}>Trading cost settings</summary>{renderCostSettings(true,false,false)}</details>}
    {showDiagnostics&&renderDiagnostics()}
    {snapshot.history.length>0&&renderStagedHistory(true)}
   </div>
  </details>;
 };
 return <div aria-label="CSV import workspace" className={'relative space-y-4 min-h-[calc(100dvh-4rem)] '+(workspaceOver?'outline outline-2 outline-dashed outline-accent outline-offset-4 rounded-lg':'')}
  onDragOver={workspaceDragOver} onDragLeave={e=>{if(leftTarget(e))setWorkspaceOver(false);}} onDrop={workspaceDrop}>
 <CsvWorkspaceHeading topstep generic={genericEnabled}/>
 {workspaceOver&&<div role="status" className="fixed right-6 top-6 z-40 pointer-events-none rounded-lg bg-bg-surface border border-accent px-4 py-2 text-sm text-accent shadow-lg">Drop CSV files to import</div>}
 <section aria-label="TopstepX CSV imports" className="rounded-xl border border-border bg-bg-surface p-4 sm:p-5 space-y-3">
  <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">TopstepX</h2>
   {/* Match the shared InfoTooltip trigger; the existing modal has room for
       the comparison and retains the guide's saved acknowledgement. */}
   <button className="dashboard-tile-icon-button shrink-0" type="button" aria-label="TopstepX import guide" aria-haspopup="dialog" title="Import guide" onClick={()=>setHelp(true)}>?</button>
  </div>
  <div className="grid gap-3" style={tileGrid} aria-label="CSV accounts">
   <div data-csv-drop-tile="new" className={'rounded-xl border border-dashed p-3 flex flex-col items-center justify-center gap-2 text-center '+(newOver?'border-accent bg-bg-input':'border-border')}
    onDragOver={e=>tileDragOver(e,dropBlocked,setNewOver)}
    onDragLeave={e=>{if(leftTarget(e))setNewOver(false);}}
    onDrop={e=>{if(!fileDrag(e))return;e.preventDefault();e.stopPropagation();setWorkspaceOver(false);setNewOver(false);if(!dropBlocked)startNew(Array.from(e.dataTransfer.files));}}>
    <TopstepIcon/>
    <h3 className="text-sm font-semibold">New CSV account</h3>
    <button type="button" className={primary+' w-full text-xs !py-1.5'} disabled={dropBlocked} title="Select CSV files or drop them on this tile" onClick={()=>newFileInput.current?.click()}>Select CSV file</button>
    <input ref={newFileInput} type="file" accept=".csv,text/csv" multiple hidden onChange={e=>{const files=Array.from(e.target.files);e.target.value='';if(!dropBlocked)startNew(files);}}/>
   </div>
   {ordinaryAccounts.map(accountTile)}
  </div>
  {!!linkedAccounts.length&&<div className="border-t border-border pt-3 space-y-3">
   <button type="button" aria-expanded={linkedExpanded} aria-controls={linkedRegionId} className="w-full flex flex-wrap items-center gap-x-2 gap-y-1 text-left text-sm text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-accent rounded-sm" onClick={()=>setLinkedExpanded(v=>!v)}>
    <span aria-hidden="true">{linkedExpanded?'▾':'▸'}</span><span>API-linked accounts ({linkedAccounts.length})</span>
    {linkedReviewCount>0&&<span className="text-xs text-warning">· {linkedReviewCount} {linkedReviewCount===1?'account needs review':'accounts need review'}</span>}
   </button>
   <div id={linkedRegionId} role="region" aria-label="API-linked CSV accounts" hidden={!linkedExpanded}>
    {linkedExpanded&&<div className="grid gap-3" style={tileGrid}>{linkedAccounts.map(accountTile)}</div>}
   </div>
  </div>}
  {newAccountSaved&&!dialog&&<p role="status" className="text-sm text-positive">Created {newAccountSaved.display} · {newAccountSaved.added} new positions · {newAccountSaved.matched} matched with API</p>}
  {routeFiles&&!genericFiles&&<TopstepDropDestination onReport={files=>{setRouteFiles(null);setGenericFiles(files,null,null,true);}} files={routeFiles} prefs={prefs} busy={saving||s.busy} onCancel={()=>setRouteFiles(null)} onRoute={routeDrop} onGeneric={genericEnabled?startGeneric:undefined}/>}
  {newFiles&&<TopstepNewAccountWizard files={newFiles.files} initialAccount={newFiles.account} prefs={prefs} journal={journal} onCancel={()=>setNewFiles(null)} onSaved={newAccountComplete}/>}
  {prefsError&&<p role="alert" className="text-sm text-warning">{prefsError} <button className={button} onClick={s.refreshPreferences}>Refresh accounts</button></p>}
  {switchTo&&<AppModal title="Switch CSV account?" onCancel={()=>setSwitchTo(null)}>
   <p className="text-sm text-text-secondary">Switching clears the current browser preview. Saved journal data and original files are unchanged.</p>
   <div className="flex justify-end gap-2 mt-4"><button className={button} onClick={()=>setSwitchTo(null)}>Cancel</button><button className={primary} onClick={()=>completeSwitch(switchTo.name,switchTo.intent)}>Switch account</button></div>
  </AppModal>}
  {help&&<AppModal title="Import TopstepX history" dismissOnBackdrop onCancel={dismiss} initialFocusSelector="[data-csv-guide-close]">
   <div className="space-y-3 text-sm">
    <p><strong>Prefer Trades</strong> for routine journal imports: it includes reported P/L and trading costs. For the most complete history, import both exports for the same account and dates.</p>
    <div className="rounded-lg border border-border overflow-hidden">
     <table aria-label="Orders and Trades CSV comparison" className="w-full table-fixed text-xs text-left">
      <thead className="bg-bg-input"><tr><th scope="col" className="w-[38%] p-2 font-medium">Feature</th><th scope="col" className="p-2 font-semibold">Orders</th><th scope="col" className="p-2 font-semibold">Trades</th></tr></thead>
      <tbody className="divide-y divide-border">
       {[
        ['Account name','Included','Not included'],
        ['Completed trades','Reconstructed','Reported'],
        ['Gross P/L','Calculated','Reported'],
        ['Fees & commissions','Need rates or matching evidence','Reported'],
        ['Order history','Included','Not included'],
       ].map(([label,orders,trades])=><tr key={label}><th scope="row" className="p-2 font-medium text-text-secondary break-words">{label}</th><td className="p-2 align-top break-words">{orders}</td><td className="p-2 align-top break-words">{trades}</td></tr>)}
      </tbody>
     </table>
    </div>
    <p className="text-xs text-text-secondary">Trades requires the correct account and may require confirmation of whether fees include commissions. Orders includes filled, cancelled and rejected orders; RR can reconstruct positions and use matching Trades or known cost rates to calculate costs. Overlapping imports reuse existing positions.</p>
    <p className="text-xs text-text-secondary">Download normally and select or drop exports on the account tile, or enable automatic browser import in account settings.</p>
    {helpError&&<p role="alert" className="text-warning">{helpError}</p>}
    <div className="sticky bottom-0 flex justify-end bg-bg-surface pt-2"><button data-csv-guide-close type="button" className={button} onClick={dismiss}>Close</button></div>
   </div>
  </AppModal>}
 </section>
 {providers.length>0&&<GenericCsvAccountGroup providers={providers} disabled={dropBlocked} onFiles={startGeneric} browser={genericBrowser} revision={genericRevision} onChanged={onGenericChanged}/>}
 {storedAccount&&dialog==='settings'&&<AppModal title={'CSV settings · '+activeAccount} wide dismissOnBackdrop busy={saving||s.busy||folderBusy} onCancel={()=>setDialog(null)} initialFocusSelector="[data-csv-settings-close]">
  <div className="space-y-3">
   <section className="rounded-xl border border-border p-3 sm:p-4 space-y-2">
    {sectionHelp('Account details','Counts describe saved CSV-supported positions and tracked files; source dates cover retained records.')}
    {summaries.has(activeAccount)?(()=>{const summary=summaries.get(activeAccount);return <>
     <dl className="grid grid-cols-2 gap-2 text-sm">
      <div><dt className="text-xs text-text-secondary">CSV positions</dt><dd className="font-semibold">{summary.positions}</dd></div>
      <div><dt className="text-xs text-text-secondary">Active files</dt><dd className="font-semibold">{summary.activeFiles}</dd></div>
      {summary.removedFiles>0&&<div><dt className="text-xs text-text-secondary">Removed files</dt><dd className="font-semibold">{summary.removedFiles}</dd></div>}
     </dl>
     <p className="text-xs text-text-secondary">{summary.start!=null?'Source dates: '+formatDateEST(summary.start)+' – '+formatDateEST(summary.end):'No retained CSV records'}</p>
    </>;})():<p className="text-xs text-text-secondary">Saved account · totals unavailable</p>}
   </section>
   {renderFolderSettings()}
   {renderCostSettings(true,false)}
   <TopstepFileHistory key={prefs.profile+':'+activeAccount} prefs={prefs} lockedAccount={activeAccount} revision={historyRevision} journal={journal} disabled={saving}
  onChanged={()=>{setPreview(null);setSaved(null);setSavedInput(null);configure({});void s.refreshPreferences();triggerReload?.();}}/>
   <div className="sticky bottom-0 flex justify-end bg-bg-surface pt-2"><button data-csv-settings-close type="button" className={button} disabled={saving||s.busy||folderBusy} onClick={()=>setDialog(null)}>Close</button></div>
  </div>
 </AppModal>}
 {storedAccount&&dialog==='import'&&<AppModal title={'Import CSV · '+activeAccount} wide dismissOnBackdrop busy={saving||s.busy} onCancel={()=>setDialog(null)} initialFocusSelector="[data-csv-import-close]">
  <div className="space-y-3">
   {needsQuestions&&!alreadySaved?<><TopstepImportQuestions account={activeAccount} report={report} records={snapshot.records} files={snapshot.files}
    draft={questionDraft??{feeMode:config.feeMode,costs:config.costs}} setDraft={setQuestionDraft} busy={saving||s.busy}
    onContinue={applyAnswers} onSupplement={addSupplement} error={supplementError} notice={supplementNotice}/>
    {s.fileError&&<p role="alert" className="text-sm text-warning">{s.fileError}</p>}
    {fileProblems.map(h=><p role="alert" key={h.name} className="text-xs text-warning break-words">{h.name}: {h.error}</p>)}
    {names.some(n=>n!==activeAccount)&&<p role="alert" className="text-sm text-warning">Orders for {names.filter(n=>n!==activeAccount).join(', ')} are not included in this import.</p>}
    <button type="button" className={button} disabled={s.busy||saving} onClick={clearStaged}>Clear preview</button>
   </>:renderImportReview(true)}
   {renderAdvancedDetails()}
   <div className="sticky bottom-0 flex justify-end bg-bg-surface pt-2"><button data-csv-import-close type="button" className={button} disabled={saving||s.busy} onClick={()=>setDialog(null)}>Close</button></div>
  </div>
 </AppModal>}
 <details onToggle={e=>setTestWorkspace(e.currentTarget.open)}><summary className="cursor-pointer text-sm">Isolated test accounts</summary><CsvTestJournalPanel snapshot={snapshot} config={config} configure={configure} triggerReload={triggerReload}/></details>
 {testWorkspace&&!dialog&&<>{renderTestWorkspace()}{renderStagedHistory()}</>}

 </div>;
}
function CsvWorkspaceHeading({topstep=false,generic=false}){
 const text=topstep?"Drop CSV files on an existing account tile to import into that account, or on New CSV account to create one.\n\nDrop files elsewhere in the CSV import view and RR identifies the account when possible, or asks you to choose. The import wizard asks for any missing information."+ (generic?" For an unrecognized completed-trade CSV, you can choose generic mapping.":""):!generic?"Drop a CSV on New CSV account for its provider the first time, then on the account tile. Drop it elsewhere in this view and RR asks which provider it belongs to.\n\nRR adds only new trades. Nothing is saved until you confirm the import.":"Drop one completed-trades CSV onto the New CSV account tile or anywhere in this view to map its columns and preview the trades. The wizard asks for any missing information.";
 return <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">CSV import</h1><InfoTooltip label="About CSV drag and drop" text={text}/></div>;
}
function GenericCsvWorkspace({providers,files,onFiles,before,revision,onChanged,browser}){
 const [over,setOver]=useState(false);
 const start=(next,account=null,provider=null)=>{setOver(false);if(!files&&next.length)onFiles(next,account,provider);};
 return <div aria-label="CSV import workspace" className={'relative space-y-4 min-h-[calc(100dvh-4rem)] '+(over?'outline outline-2 outline-dashed outline-accent outline-offset-4 rounded-lg':'')}
  onDragOver={e=>{
   if(!fileDrag(e))return;e.preventDefault();
   if(files||!e.currentTarget.contains(e.target)||e.target.closest?.('[data-csv-drop-tile]')){setOver(false);return;}
   e.dataTransfer.dropEffect='copy';setOver(true);
  }} onDragLeave={e=>{if(leftTarget(e))setOver(false);}} onDrop={e=>{
   if(!fileDrag(e))return;e.preventDefault();setOver(false);
   if(!files&&e.currentTarget.contains(e.target)&&!e.target.closest?.('[data-csv-drop-tile]'))start(Array.from(e.dataTransfer.files));
  }}>
  <CsvWorkspaceHeading generic={providers.some(p=>p.key==='generic')}/>
  {over&&<div role="status" className="fixed right-6 top-6 z-40 pointer-events-none rounded-lg bg-bg-surface border border-accent px-4 py-2 text-sm text-accent shadow-lg">Drop CSV files to import</div>}
  {before}
  <GenericCsvAccountGroup providers={providers} disabled={!!files} onFiles={start} browser={browser} revision={revision} onChanged={onChanged}/>
 </div>;
}
function CsvProviderImportEntry({provider}){
 const access=useCsvImportAvailability()?.[provider];
 if(!access)return null;
 return <div className="space-y-1">
  <div className="flex items-center gap-2">
   <label className="flex items-center gap-2 text-sm">
    <input type="checkbox" className="accent-accent" checked={access.enabled} disabled={!access.loaded||access.busy} onChange={e=>void access.change(e.target.checked)}/>
    <span>Enable CSV import</span>
   </label>
   <InfoTooltip label="About CSV import" text={provider==='topstep'?"Shows the TopstepX group under Tools → CSV import for your RR profile. Turning it off pauses automatic browser imports without removing saved accounts, pending files or journal positions. Other devices use the saved setting when reopened.":"Shows the "+(csvProvider(provider)?.label??'Generic CSV')+" group under Tools → CSV import for your RR profile. Turning it off pauses automatic browser import and hides this importer without removing saved trades. Other devices use the saved setting when reopened."}/>
  </div>
  {access.error?<p role="alert" className="text-xs text-warning">{access.error} <button type="button" className="underline" onClick={access.retry}>Retry</button></p>:!access.loaded?<p role="status" className="text-xs text-text-secondary">Loading CSV import setting…</p>:null}
  {access.saving&&<p role="status" className="text-xs text-text-secondary">Updating CSV import setting…</p>}
 </div>;
}
function NamedCsvImportEntry({provider}){return csvProvider(provider)?<CsvProviderImportEntry provider={provider}/>:null;}
function TopstepCsvImportEntry(){return <CsvProviderImportEntry provider="topstep"/>;}
function GenericCsvProviderSettings(){
 const enabled=useCsvImportAvailability()?.generic?.enabled;
 return <div className="mt-3 bg-bg-surface border border-border rounded-xl overflow-hidden">
  <div className="flex items-center gap-3 p-5">
   <div className="w-10 h-10 rounded-lg bg-bg-page border border-border flex items-center justify-center text-text-secondary"><FileSpreadsheet size={23} aria-hidden="true"/></div>
   <div><h3 className="text-text-primary font-semibold text-sm">Generic CSV</h3><p className="text-text-tertiary text-xs">Map completed-trade CSV exports</p></div>
  </div>
  <div className="px-5 pb-5 border-t border-border pt-4 space-y-4"><CsvProviderImportEntry provider="generic"/>{enabled&&<GenericCsvFormatManager/>}</div>
 </div>;
}
function CsvImportPage({triggerReload}){
 const access=useCsvImportAvailability(),{genericBrowser}=useContext(Context),browserRevision=useCsvImportRevision();
 const [genericFiles,setGenericFilesState]=useState(null),[genericRevision,setGenericRevision]=useState(0);
 const setGenericFiles=(files,account=null,provider=null,recognized=false)=>setGenericFilesState(files?{files,account,provider,recognized}:null);
 const genericChanged=()=>{setGenericRevision(n=>n+1);triggerReload?.();};
 const genericSaved=()=>{setGenericFilesState(null);genericChanged();};
 const topstep=access?.topstep?.enabled&&!access.topstep.saving;
 const generic=access?.generic?.enabled&&!access.generic.saving;
 const named=access?.named??[],providers=[...named,...(generic?[GENERIC]:[])];
 // An open import closes only when its own provider is turned off.
 const openKey=genericFiles?.account?.provider??genericFiles?.provider;
 useEffect(()=>{if(genericFiles&&(openKey&&access&&!access[openKey]?.enabled||!providers.length&&!topstep))setGenericFiles(null);},[access,openKey]);
 const report=genericFiles&&(csvProvider(openKey)||!openKey&&(!generic||genericFiles.recognized));
 return <>
  {topstep?<CsvSandboxPanel triggerReload={triggerReload} genericEnabled={generic} providers={providers} genericFiles={genericFiles} setGenericFiles={setGenericFiles} genericRevision={genericRevision+browserRevision} onGenericChanged={genericChanged} genericBrowser={genericBrowser}/>:providers.length?<GenericCsvWorkspace providers={providers} files={genericFiles} onFiles={setGenericFiles} browser={genericBrowser} revision={genericRevision+browserRevision} onChanged={genericChanged}/>:<div className="space-y-4">
   <h1 className="text-2xl font-semibold">CSV import</h1>
   {access?.topstep?.saving||access?.generic?.saving?<p role="status" className="text-sm text-text-secondary">Updating CSV import setting…</p>:<p className="text-sm text-text-secondary">Enable CSV import in provider settings to get started.</p>}
  </div>}
  {report&&<ReportCsvWizard files={genericFiles.files} account={genericFiles.account} provider={genericFiles.provider} enabledProviders={named} genericAvailable={!!generic} onSaved={genericSaved} onCancel={()=>setGenericFiles(null)}/>}
  {generic&&genericFiles&&!report&&<GenericCsvWizard onReport={files=>setGenericFilesState({files,account:null,provider:null,recognized:true})} files={genericFiles.files} account={genericFiles.account} onSaved={genericSaved} onCancel={()=>setGenericFiles(null)} topstepAvailable={!!topstep}/>}
 </>;
}
module.exports={CsvSandboxProvider,CsvSandboxPanel,TopstepCsvImportEntry,NamedCsvImportEntry,GenericCsvProviderSettings,CsvImportPage,useCsvImportAvailability,useCsvImportRevision};
