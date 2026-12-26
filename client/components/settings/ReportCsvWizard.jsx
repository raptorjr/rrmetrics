const React=require('react');
const {useEffect,useMemo,useRef,useState}=React;
const {genericRequest}=require('./GenericCsvAccounts');
const {Review,JournalConfirmation,decisionsComplete,importDecisions}=require('./GenericCsvWizard');
const {GenericCsvMarketRates,setMarketRate}=require('./GenericCsvMarketRates');
const {AppModal}=require('../shared/AppModal');
const TimeZoneInput=require('./CsvTimeZoneInput');
const {readCsvFile}=require('../../utils/csvImportSandbox');
const {formatDisplayDate}=require('../../utils/dateUtils');
const {inspectGenericFile,columnHints,sourceFormats,previewGeneric,discoverMarkets,marketRateKeys,suggestedMapping}=require('../../utils/genericCsvPreview');
const {createDefinition,matchingFormats}=require('../../utils/genericCsvFormats');
const {CSV_PROVIDERS,REPORTS,csvProvider,expectedFiles,contractRates}=require('../../utils/csvProviders');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-4 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';

// Import for a named provider whose report format RR knows. No column mapping:
// account name, time zone and costs, then the same server-checked confirmation.
function ReportCsvWizard({files,account=null,provider:initial=null,enabledProviders=[],genericAvailable=false,onCancel,onSaved}){
 const [selected,setSelected]=useState(files),[table,setTable]=useState(null),[key,setKey]=useState(account?.provider??initial),[error,setError]=useState('');
 const [name,setName]=useState(account?.name??''),[zone,setZone]=useState(''),[dateFormat,setDateFormat]=useState('auto'),[rates,setRates]=useState({}),[remember,setRemember]=useState(true);
 const [pinned,setPinned]=useState(null),[profile,setProfile]=useState(account?.profile??null),[retry,setRetry]=useState(0);
 const [report,setReport]=useState(null),[review,setReview]=useState(null),[request,setRequest]=useState(null),[saving,setSaving]=useState(false);
 const [changeChoice,setChangeChoice]=useState(''),[identical,setIdentical]=useState(false),[overlap,setOverlap]=useState(false),[shared,setShared]=useState({});
 const picker=useRef(null),newId=useRef(null),working=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  let active=true;
  genericRequest(account?'/accounts/'+encodeURIComponent(account.id):'/accounts').then(result=>{
   if(typeof result.profile!=='string'||account&&(result.profile!==account.profile||result.account?.id!==account.id))throw Error('Account changed. Reopen the import.');
   if(!active)return;
   setProfile(result.profile);setPinned(result.account??null);
   if(result.account)setZone(result.account.format.definition.conventions.zone);
  }).catch(e=>{if(active)setError(e.message);});
  return()=>{active=false;};
 },[retry]);
 useEffect(()=>{
  let active=true;setTable(null);setError('');setReport(null);setReview(null);setRequest(null);
  if(selected.length!==1){setError('Choose one CSV file at a time.');return()=>{active=false;};}
  inspectGenericFile(selected[0]).then(parsed=>{
   if(!active)return;
   const target=csvProvider(account?.provider??initial);
   if(target?!target.reports.includes(parsed.report):!parsed.report){
    setError(target?'This is not a '+expectedFiles(target)+'. The ? next to '+target.label+' explains how to export one.':'RR does not recognize this file.'+(genericAvailable?'':' Turn on Generic CSV in Settings to map it yourself.'));return;
   }
   setTable(parsed);
   if(!account)setName(old=>old||columnHints(parsed).account);
  }).catch(e=>{if(active)setError(e.message||'Could not read this CSV file.');});
  return()=>{active=false;};
 },[selected]);
 const choices=table?enabledProviders.filter(p=>p.reports.includes(table.report)):[];
 useEffect(()=>{if(!key&&choices.length===1)setKey(choices[0].key);},[key,choices.length]);
 const provider=csvProvider(key),known=table&&REPORTS[table.report];
 const hints=useMemo(()=>table&&columnHints(table),[table]);
 const mapping=useMemo(()=>table&&suggestedMapping(table),[table]);
 const rateKeys=mapping?marketRateKeys(mapping):[];
 const markets=useMemo(()=>table&&marketRateKeys(mapping).length?discoverMarkets(table,mapping):[],[table,mapping]);
 useEffect(()=>{if(table)setRates(old=>contractRates({...pinned?.marketRates,...old},markets));},[table,pinned]);
 const currency=pinned?.currency??(hints?.currency||known?.currency||'USD');
 const settings=pinned?{...pinned.format.definition.conventions}:{decimal:known?.decimal??'auto',dateFormat,costSign:'auto',zone:zone.trim()};
 const formats=table?sourceFormats(table,mapping,settings):null;
 const usedRates=Object.fromEntries(Object.entries(rates).map(([market,values])=>[market,Object.fromEntries(Object.entries(values).filter(([,v])=>String(v).trim()))]).filter(([,values])=>Object.keys(values).length));
 const missing=markets.some(m=>rateKeys.some(k=>!usedRates[m]?.[k]));
 const ready=!!table&&!!provider&&!!profile&&(!account||!!pinned)&&!!name.trim()&&!!zone.trim()&&!missing&&formats?.dateFormat&&!hints.multipleAccounts&&!hints.multipleCurrencies;
 const edit=fn=>value=>{setError('');setReport(null);fn(value);};
 const check=async()=>{
  if(!ready||working.current)return;
  working.current=true;setSaving(true);setError('');setReport(null);
  try{
   if(pinned&&!matchingFormats(table,[{...pinned.format,archived:false}]).length)throw Error('This account was created from a different kind of export. Use the same kind, so trades are not counted twice.');
   const local=previewGeneric(table,mapping,{...settings,account:name,currency,marketRates:usedRates});
   if(local.errorCount){setReport(local);return;}
   const {base64}=await readCsvFile(selected[0]);
   if(!account&&!newId.current)newId.current=crypto.randomUUID();
   const body={profile,file:{name:selected[0].name,base64},marketRates:usedRates,rememberMarketRates:remember&&rateKeys.length>0,
    ...(account?{accountId:account.id}:{newAccount:{id:newId.current,name:name.trim(),currency,provider:provider.key},format:{definition:createDefinition(table,mapping,settings)}})};
   const result=await genericRequest('/preview',body);
   if(result.profile!==profile||result.account?.id!==(account?.id??newId.current)||!result.token||!Array.isArray(result.results))throw Error('Could not verify import preview.');
   if(mounted.current){setReport(local);setRequest(body);setReview(result);setChangeChoice('');setIdentical(false);setOverlap(false);setShared({});}
  }catch(e){if(mounted.current)setError(e.message);}
  finally{working.current=false;if(mounted.current)setSaving(false);}
 };
 const decided=decisionsComplete(review,{changeChoice,identical,overlap,shared});
 const save=async()=>{
  if(!decided||working.current)return;
  working.current=true;setSaving(true);setError('');
  try{
   const result=await genericRequest('/import',{...request,token:review.token,...importDecisions(review,changeChoice,shared)});
   if(result.profile!==request.profile||result.account?.id!==review.account.id||result.saved!==true)throw Error('Could not verify the saved import. Reload accounts before retrying.');
   if(mounted.current)onSaved?.();
  }catch(e){if(mounted.current){setError(e.message);setReview(null);setRequest(null);}}
  finally{working.current=false;if(mounted.current)setSaving(false);}
 };
 const title=account?'Import '+(provider?.label??'')+' CSV · '+account.name:provider?'New '+provider.label+' account':'Import CSV';
 const example=formats?.date.example;
 return <AppModal title={title} wide onCancel={onCancel} busy={saving}>
  <div className="space-y-4 text-sm">
   {!review&&<>
    <section className="rounded-lg border border-border p-3 space-y-2">
     <strong>Selected file</strong>
     {selected.map((f,i)=><p className="break-all" key={i}>{f.name}</p>)}
     {table?<p className="text-text-secondary">{known.name} report · {table.rows.length} {table.rows.length===1?'trade':'trades'}</p>:!error&&<p role="status">Reading CSV file…</p>}
     <button className={button} type="button" disabled={saving} onClick={()=>picker.current?.click()}>Choose different file</button>
     <input ref={picker} type="file" accept=".csv,text/csv" aria-label="Choose different CSV file" hidden onChange={e=>{const next=Array.from(e.target.files);e.target.value='';if(next.length)setSelected(next);}}/>
    </section>
    {table&&!provider&&(choices.length?<section className="space-y-2" aria-label="Choose provider">
     <p className="font-semibold">Which provider is this account with?</p>
     <div className="flex flex-wrap gap-2">{choices.map(p=><button key={p.key} type="button" className={button+' flex items-center gap-2'} onClick={()=>setKey(p.key)}><img src={p.icon} alt="" className="w-5 h-5 rounded object-contain"/>{p.label}</button>)}</div>
    </section>:<p role="alert" className="text-warning">This is a {known.name} report. Turn on CSV import for your provider in Settings first: {CSV_PROVIDERS.filter(p=>p.reports.includes(table.report)).map(p=>p.label).join(', ')}.</p>)}
    {table&&provider&&<>
     <label className="block">Account name<input className={field} value={name} disabled={!!account||saving} maxLength={250} placeholder="Enter account name" onChange={e=>edit(setName)(e.target.value)}/></label>
     {account&&hints.account&&pinned&&hints.account!==pinned.sourceAccountName&&<p className="text-warning">The file is from account {hints.account}. Confirm that it belongs to {account.name}.</p>}
     {hints.multipleAccounts&&<p role="alert" className="text-warning">This file contains multiple accounts. Export one account at a time.</p>}
     {hints.multipleCurrencies&&<p role="alert" className="text-warning">This file contains multiple currencies. Export one currency at a time.</p>}
     <TimeZoneInput value={zone} disabled={!!account||saving} onChange={edit(setZone)} help={known.zone+(account?' Change it in the account settings.':'')}/>
     {!pinned&&formats.date.status==='ambiguous'&&<label className="block">Which date is <strong>{example.source}</strong>?
      <select aria-label="Date interpretation" className={field} value={dateFormat==='auto'?'':dateFormat} disabled={saving} onChange={e=>edit(setDateFormat)(e.target.value||'auto')}>
       <option value="">Choose date</option>
       <option value="mdy">{formatDisplayDate(example.mdy+'T12:00:00Z','UTC')}</option><option value="dmy">{formatDisplayDate(example.dmy+'T12:00:00Z','UTC')}</option>
      </select></label>}
     {pinned&&!formats.dateFormat&&<p role="alert" className="text-warning">RR cannot tell the day from the month in this file. Export a longer period that includes a date after the 12th.</p>}
     {table.notes?.map(note=><p key={note} className="text-xs text-text-secondary">{note}</p>)}
     {rateKeys.length>0&&<><p className="text-xs text-text-secondary">{known.name} reports do not include fees. If you only know the total, enter it in one column and 0 in the other.</p>
     <GenericCsvMarketRates mapping={mapping} markets={markets} rates={rates} disabled={saving} currency={currency} onChange={(market,k,value)=>edit(setRates)(old=>setMarketRate(old,market,k,value))}/>
     <label className="flex items-start gap-2"><input type="checkbox" className="accent-accent mt-1" checked={remember} disabled={saving} onChange={e=>setRemember(e.target.checked)}/> Remember these costs for this account</label></>}
     {!account&&<p className="text-xs text-text-secondary">If RR already has some of these trades in another account, it asks before adding them again.</p>}
     {report?.errorCount>0&&<Review report={report}/>}
    </>}
   </>}
   {review&&<>
    <dl className="grid grid-cols-3 gap-2">{[['gross','Gross P/L'],['totalCost','Trading costs'],['net','Net P/L']].map(([k,label])=><div className="rounded-lg bg-bg-input p-3" key={k}><dt className="text-xs text-text-secondary">{label}</dt><dd className="font-semibold tabular-nums break-words">{report.totals[k]?.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})} {currency}</dd></div>)}</dl>
    <p className="text-xs text-text-secondary">Totals for the whole file. Compare {rateKeys.length?'Gross P/L':'Net P/L'} with {known.name}. A position filled in parts can appear as several trades.</p>
    <JournalConfirmation review={review} request={request} saving={saving} changeChoice={changeChoice} onChangeChoice={setChangeChoice} identical={identical} onIdentical={setIdentical} overlap={overlap} onOverlap={setOverlap} shared={shared} onShared={setShared}/>
   </>}
   {error&&<p role="alert" className="text-warning break-words">{error}{!profile&&<> <button type="button" className="underline" onClick={()=>{setError('');setRetry(n=>n+1);}}>Retry</button></>}</p>}
   <div className="sticky bottom-0 flex justify-end gap-2 bg-bg-surface pt-2">
    {review&&<button className={button} type="button" disabled={saving} onClick={()=>{setReview(null);setRequest(null);setError('');}}>Back</button>}
    <button className={button} type="button" disabled={saving} onClick={onCancel}>Cancel</button>
    {review?<button className={primary} type="button" disabled={saving||!decided} onClick={()=>void save()}>{saving?'Saving…':'Import to journal'}</button>:<button className={primary} type="button" disabled={!ready||saving} onClick={()=>void check()}>{saving?'Checking…':'Review import'}</button>}
   </div>
  </div>
 </AppModal>;
}
module.exports=ReportCsvWizard;
