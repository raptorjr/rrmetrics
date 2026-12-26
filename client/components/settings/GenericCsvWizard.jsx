const React=require('react');
const {useEffect,useRef,useState,useMemo}=React;
const {GenericCsvAccountGroup,genericRequest}=require('./GenericCsvAccounts');
const {GenericCsvMarketRates,setMarketRate}=require('./GenericCsvMarketRates');
const {readCsvFile}=require('../../utils/csvImportSandbox');
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {formatDateTimeEST,formatDisplayDate}=require('../../utils/dateUtils');
const {FIELD_DEFS,suggestedMapping,inspectGenericFile,columnHints,sourceFormats,previewGeneric,marketRateKeys,discoverMarkets}=require('../../utils/genericCsvPreview');
const {useGenericFormats}=require('./GenericCsvFormats');
const {matchingFormats,createDefinition,templateMapping,templateDifferences}=require('../../utils/genericCsvFormats');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-4 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
function MappingField({def,table,mapping,onChange,locked=false}){
 const m=mapping[def.key]??{mode:def.required?'unset':'none'};
 const selected=m.mode==='column'?'column:'+m.column:m.mode;
 const sample=m.mode==='column'?table.rows[0]?.[m.column]:null;
 return <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] gap-1 sm:gap-3 items-start">
  <label className="text-sm sm:pt-2" htmlFor={'generic-map-'+def.key}>{def.label}</label>
  <div className="space-y-1 min-w-0">
   <select id={'generic-map-'+def.key} className={field} value={selected} disabled={locked} onChange={e=>{
    const next=e.target.value;
    onChange(def.key,next.startsWith('column:')?{mode:'column',column:next.slice(7)}:next==='fixed'?{mode:'fixed',value:''}:{mode:next});
   }}>
    {def.required?<option value="unset">Choose source</option>:<option value="none">Not available</option>}
    <optgroup label="CSV columns">{table.headers.map(h=><option key={h} value={'column:'+h}>{h}</option>)}</optgroup>
    <optgroup label="Other sources"><option value="fixed">Fixed value</option>{def.calculate&&<option value="calc">{def.calculate}</option>}{['fees','commissions'].includes(def.key)&&<option value="market">Market rate</option>}</optgroup>
   </select>
   {m.mode==='fixed'&&<input className={field} aria-label={def.label+' fixed value'} value={m.value??''} onChange={e=>onChange(def.key,{mode:'fixed',value:e.target.value})} placeholder="Enter value"/>}
   {sample!=null&&sample!==''&&<p className="text-xs text-text-secondary break-all max-h-10 overflow-hidden">Example: {String(sample).slice(0,150)}</p>}
  </div>
 </div>;
}
const amount=(v,currency)=>v==null?'Unknown':v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})+(currency?' '+currency:'');
function Review({report}){
 return <section className="space-y-3">
  <h3 className="font-semibold">Review import into {report.account}</h3>
  <p className="text-text-secondary">{report.sourceRows} source rows · {report.validCount} valid completed trades{!report.currency&&' · Currency unknown'}</p>
  {report.errorCount>0&&<div className="rounded-lg border border-border p-3 text-warning space-y-1" role="alert">
   <p className="font-semibold">{report.errorCount} {report.errorCount===1?'row needs':'rows need'} correction. No rows have been imported.</p>
   {report.errors.map(e=><p key={e.row} className="text-xs break-words">Row {e.row}: {e.message}</p>)}
   {report.errorCount>report.errors.length&&<p className="text-xs">Showing first {report.errors.length} row errors.</p>}
  </div>}
  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
   {[['gross','Gross P/L'],['totalCost','Trading costs'],['net','Net P/L']].map(([key,label])=><div className="rounded-lg bg-bg-input p-3" key={key}>
    <p className="font-semibold tabular-nums break-words">{amount(report.totals[key],report.currency)}</p>
    <p className="text-xs text-text-secondary">{label}{report.totals[key]==null&&report.known[key]>0?' · '+report.known[key]+' known':''}</p>
   </div>)}
  </div>
  {report.results.length>0&&<div className="rounded-lg border border-border overflow-auto max-h-72">
   <table aria-label="Mapped trade preview" className="w-full text-xs text-left whitespace-nowrap">
    <thead className="bg-bg-input sticky top-0"><tr>{['Instrument','Direction','Quantity','Entry','Exit','Gross P/L','Costs','Net P/L'].map(h=><th scope="col" key={h} className="p-2 font-medium">{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-border">{report.results.map(t=><tr key={t.row}>
     <td className="p-2 font-medium">{t.instrument}</td><td className="p-2">{t.direction}</td><td className="p-2">{t.quantity}</td>
     <td className="p-2"><div>{formatDateTimeEST(t.entryTime)}</div><div className="text-text-secondary">{t.entryPrice}</div></td>
     <td className="p-2"><div>{formatDateTimeEST(t.exitTime)}</div><div className="text-text-secondary">{t.exitPrice}</div></td>
     <td className="p-2">{amount(t.gross,report.currency)}</td><td className="p-2">{amount(t.totalCost,report.currency)}</td><td className="p-2">{amount(t.net,report.currency)}</td>
    </tr>)}</tbody>
   </table>
  </div>}
  {report.validCount>report.results.length&&<p className="text-xs text-text-secondary">Showing the first {report.results.length} valid trades.</p>}
  <p className="text-xs text-text-secondary">Unknown values have not been replaced with zero. Totals require all rows to be valid and the relevant values to be known.</p>
 </section>;
}
const CHANGED_FIELDS=[['quantity','Quantity'],['entryPrice','Entry price'],['exitPrice','Exit price'],['gross','Gross P/L'],['fees','Fees'],['commissions','Commissions'],['net','Net P/L']];
function ChangedTrades({review,choice,onChoice,disabled}){
 const count=review.changedTrades;
 return <fieldset className="rounded-lg border border-border p-3 space-y-2" disabled={disabled}>
  <legend className="px-1 font-semibold text-warning">{count} saved {count===1?'trade has':'trades have'} different values in this file</legend>
  <ul aria-label="Changed trades" className="max-h-56 overflow-auto divide-y divide-border">{review.changes.map((c,i)=><li key={i} className="py-2 text-xs">
   <p className="font-medium">{c.instrument} · {formatDateTimeEST(c.entryTime)}{c.edited&&<span className="text-warning"> · edited in the journal</span>}</p>
   <p className="text-text-secondary">{CHANGED_FIELDS.filter(([key])=>c.before[key]!==c.after[key]).map(([key,label])=>label+': '+(c.before[key]??'none')+' → '+(c.after[key]??'none')).join(' · ')||'Trade details differ'}</p>
  </li>)}</ul>
  {count>review.changes.length&&<p className="text-xs text-text-secondary">Showing the first {review.changes.length} changed trades.</p>}
  <label className="flex items-start gap-2"><input type="radio" name="generic-changed-trades" className="accent-accent mt-1" checked={choice==='update'} onChange={()=>onChoice('update')}/> <span>Update them to the values in this file. Notes and tags are kept.{review.editedChanges>0&&' This replaces your journal edits on '+review.editedChanges+(review.editedChanges===1?' trade.':' trades.')}</span></label>
  <label className="flex items-start gap-2"><input type="radio" name="generic-changed-trades" className="accent-accent mt-1" checked={choice==='keep'} onChange={()=>onChoice('keep')}/> <span>Keep the current journal values.</span></label>
 </fieldset>;
}
// Copied trades and doubled trades look the same, so the owner answers once for
// each other account. RR uses the answer for later files of this account too.
function SharedTrades({review,choices,onChoices,disabled}){
 return (review.overlaps??[]).filter(o=>!o.choice).map(o=><fieldset key={o.key} className="rounded-lg border border-border p-3 space-y-2" disabled={disabled}>
  <legend className="px-1 font-semibold text-warning">{o.trades} {o.trades===1?'trade is':'trades are'} already in {o.name}</legend>
  <p className="text-xs text-text-secondary">Same market, size, prices and times. RR remembers your answer for these two accounts.</p>
  {[['skip','They are the same trades. Don’t add them again.'],['separate','They are separate trades, for example from copy trading. Add them.']].map(([value,text])=>
   <label key={value} className="flex items-start gap-2"><input type="radio" name={'shared-'+o.key} className="accent-accent mt-1" checked={choices[o.key]===value} onChange={()=>onChoices(old=>({...old,[o.key]:value}))}/> <span>{text}</span></label>)}
  {o.key.startsWith('tradezella::')&&<p className="text-xs text-text-secondary">To continue your TradeZella history in this account, add them now. Then use Move to provider in Settings → Account Management.</p>}
 </fieldset>);
}
// Shared by every completed-trade import, whatever provider it is shown under.
function JournalConfirmation({review,request,saving,changeChoice,onChangeChoice,identical,onIdentical,overlap,onOverlap,shared,onShared}){
 return <section className="space-y-3" aria-label="Journal import confirmation">
    <h3 className="font-semibold">Import into {review.account.name}</h3>
    {review.account.sourceAccountName&&review.account.sourceAccountName!==review.account.name&&<p className="text-xs text-text-secondary">CSV source account: {review.account.sourceAccountName}</p>}
    <p>{review.sourceRows} source rows · {review.distinctTrades} distinct trades · <strong>{review.newTrades} new</strong> · {review.alreadySaved} already saved</p>
    {request?.rememberFixedValues&&<p className="text-xs text-text-secondary">The confirmed fixed values will also be saved for this account's future imports.</p>}
    {request?.rememberMarketRates&&<p className="text-xs text-text-secondary">The confirmed market rates will also be saved for this account's future imports.</p>}
    {review.replacesRemovedFile&&<p className="text-xs text-text-secondary">You removed this file earlier. Importing replaces its old saved values with the ones shown here.</p>}
    {review.deletedTrades>0&&<p className="text-xs text-text-secondary">{review.deletedTrades} {review.deletedTrades===1?'trade':'trades'} you deleted or left out earlier will stay out.</p>}
    {review.skippedTrades>0&&<p className="text-xs text-text-secondary">{review.skippedTrades} new {review.skippedTrades===1?'trade is':'trades are'} left to another account, as you chose before.</p>}
    <SharedTrades review={review} choices={shared} onChoices={onShared} disabled={saving}/>
    {review.changedTrades>0&&<ChangedTrades review={review} choice={changeChoice} onChoice={onChangeChoice} disabled={saving}/>}
    {review.identicalTrades>0&&<label className="flex items-start gap-2 text-warning"><input type="checkbox" className="accent-accent mt-1" checked={identical} onChange={e=>onIdentical(e.target.checked)} disabled={saving}/> <span>{review.identicalTrades} {review.identicalTrades===1?'row is':'rows are'} identical to another trade and {review.identicalTrades===1?'has':'have'} no trade ID. Import them as separate trades.</span></label>}
    {review.revisionOverlapReview&&<label className="flex items-start gap-2 text-warning"><input type="checkbox" className="accent-accent mt-1" checked={overlap} onChange={e=>onOverlap(e.target.checked)} disabled={saving}/> <span>The format revision reads trade details differently from earlier imports, so RR may not recognize trades that are already saved. I have checked for overlapping trades.</span></label>}
    {review.fileStatus==='already-saved'&&<p className="text-text-secondary">This exact file is already saved. No duplicate trades will be created.</p>}
    <div className="overflow-auto rounded-lg border border-border max-h-72"><table aria-label="Server-checked trades" className="w-full text-xs whitespace-nowrap text-left"><thead><tr>{['Instrument','Entry','Exit','Gross P/L','Fees','Commissions','Net P/L'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody className="divide-y divide-border">{review.results.map(t=><tr key={t.row}><td className="p-2">{t.instrument}</td><td className="p-2">{formatDateTimeEST(t.entryTime)}</td><td className="p-2">{formatDateTimeEST(t.exitTime)}</td>{['gross','fees','commissions','net'].map(key=><td key={key} className="p-2">{amount(t[key],review.account.currency)}</td>)}</tr>)}</tbody></table></div>
    <p className="text-xs text-text-secondary">The server checked every row. {review.distinctTrades>review.results.length&&'Showing the first '+review.results.length+' trades. '}Confirm to save file evidence and new journal trades together.</p>
   </section>;
}
const decisionsComplete=(review,{changeChoice,identical,overlap,shared})=>!!review&&(review.overlaps??[]).every(o=>o.choice||shared[o.key])&&(!review.revisionOverlapReview||overlap)&&(!review.changedTrades||!!changeChoice)&&(!review.identicalTrades||identical);
const importDecisions=(review,changeChoice,shared)=>({...(review.overlaps?.some(o=>!o.choice)?{overlapChoices:shared}:{}),...(review.changedTrades?{changedTrades:changeChoice}:{}),...(review.identicalTrades?{confirmIdentical:true}:{})});
function GenericCsvWizard({files,account=null,onCancel,onSaved,onReport,topstepAvailable=true}){
 const [selected,setSelected]=useState(files),[table,setTable]=useState(null),[step,setStep]=useState('account'),[mapping,setMapping]=useState({});
 const [settings,setSettings]=useState({account:'',currency:'',zone:'',dateFormat:'auto',decimal:'auto',costSign:'auto'});
 const [error,setError]=useState(''),[report,setReport]=useState(null),picker=useRef(null);
 const store=useGenericFormats(),initialized=useRef(null),newId=useRef(null),working=useRef(false),mounted=useRef(false);
 const [pinned,setPinned]=useState(null),[pinnedError,setPinnedError]=useState(''),[pinRetry,setPinRetry]=useState(0);
 const [remember,setRemember]=useState(!account);
 const [marketRates,setMarketRates]=useState({}),[rememberRates,setRememberRates]=useState(true),[ackMarketOverlap,setAckMarketOverlap]=useState(false);
 const [changeChoice,setChangeChoice]=useState(''),[ackIdentical,setAckIdentical]=useState(false),[shared,setShared]=useState({});
 const [saving,setSaving]=useState(false),[serverReview,setServerReview]=useState(null),[requestBody,setRequestBody]=useState(null);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  if(!account)return;
  let current=true;setPinned(null);setPinnedError('');
  genericRequest('/accounts/'+encodeURIComponent(account.id)).then(result=>{
   if(result.profile!==account.profile||result.account?.id!==account.id||!result.account.format)throw Error('Account changed. Reopen the import.');
   if(current)setPinned(result.account);
  }).catch(e=>{if(current)setPinnedError(e.message);});
  return()=>{current=false;};
 },[account?.id,account?.profile,pinRetry]);
 const [chosen,setChosen]=useState(null),[formatChoice,setFormatChoice]=useState(''),[formatName,setFormatName]=useState(''),[savedNotice,setSavedNotice]=useState('');
 const matches=useMemo(()=>table&&store.data?matchingFormats(table,store.data.formats):[],[table,store.data]);
 const chooseFormat=(format,choice,fixedValues={},rates={})=>{
  setMarketRates(rates);
  setChosen(format);setFormatChoice(choice);setSavedNotice('');setError('');setReport(null);
  setMapping(format?Object.fromEntries(Object.entries(templateMapping(format.definition)).map(([key,m])=>[key,m.mode==='fixed'?{...m,value:fixedValues[key]??''}:m])):suggestedMapping(table));
  setSettings(old=>({...old,zone:'',dateFormat:'auto',decimal:'auto',costSign:'auto',...format?.definition.conventions}));
  setFormatName(format?.name??String(selected[0]?.name??'CSV format').replace(/\.csv$/i,'').slice(0,100));
 };
 useEffect(()=>{
  if(!table||!store.data||store.loading||initialized.current===table||account&&!pinned)return;
  initialized.current=table;
  if(account){
   if(store.data.profile!==account.profile){setError('Profile changed. Reopen the import.');return;}
   if(!matchingFormats(table,[{...pinned.format,archived:false}]).length){setError('This file does not match the account’s saved format revision. Choose a matching file.');return;}
   chooseFormat(pinned.format,pinned.format.id,pinned.fixedValues??{},pinned.marketRates??{});setSettings(old=>({...old,account:pinned.name,currency:pinned.currency}));return;
  }
  if(matches.length===1)chooseFormat(matches[0],matches[0].id);
  else chooseFormat(null,matches.length?'':'new');
 },[table,store.data,store.loading,matches,pinned,account]);
 useEffect(()=>{
  let active=true;initialized.current=null;setTable(null);setStep('account');setReport(null);setError('');setChosen(null);setFormatChoice('');setSavedNotice('');setServerReview(null);setRequestBody(null);setRemember(!account);setMarketRates({});setRememberRates(true);setAckMarketOverlap(false);
  setSettings({account:'',currency:'',zone:'',dateFormat:'auto',decimal:'auto',costSign:'auto'});
  if(selected.length!==1){setError('Choose one completed-trades CSV file for this preview.');return()=>{active=false;};}
  inspectGenericFile(selected[0]).then(parsed=>{
   if(!active)return;
   // A named provider's report has its own short import, not a column mapping.
   if(parsed.report&&!account&&onReport){onReport(selected);return;}
   const hints=columnHints(parsed);
   setTable(parsed);setMapping(suggestedMapping(parsed));setSettings(old=>({...old,account:account?.name??hints.account,currency:account?.currency??(/^[A-Z]{3}$/.test(hints.currency)?hints.currency:'')}));
  }).catch(e=>{if(active)setError(!topstepAvailable&&e.message?.includes('recognized TopstepX export')?'This is a recognized TopstepX export. Enable CSV import for Topstep in provider settings to import it.':e.message||'Could not read this CSV file.');});
  return()=>{active=false;};
 },[selected]);
 const hints=useMemo(()=>table&&columnHints(table),[table]);
 const marketKeys=marketRateKeys(mapping);
 const effectiveRates=Object.fromEntries(Object.entries(marketRates).map(([market,rates])=>[market,Object.fromEntries(Object.entries(rates).filter(([key])=>marketKeys.includes(key)))]).filter(([,rates])=>Object.keys(rates).length));
 const markets=useMemo(()=>table?discoverMarkets(table,mapping):[],[table,mapping]);
 const previewSettings={...settings,marketRates:effectiveRates};
 const updateRate=(market,key,value)=>{setMarketRates(old=>setMarketRate(old,market,key,value));setError('');setReport(null);};
 const update=(key,value)=>{setSettings(old=>({...old,[key]:value}));setError('');setReport(null);};
 const changeMapping=(key,value)=>{setMapping(old=>({...old,[key]:value}));setError('');setReport(null);};
 const accountValid=!!settings.account.trim()&&(!account||!!pinned&&!!chosen)&&!hints?.multipleAccounts&&!hints?.multipleCurrencies;
 const differences=useMemo(()=>table&&chosen?templateDifferences(table,mapping,settings,chosen.definition):[],[table,mapping,settings,chosen]);
 const definition=useMemo(()=>{
  if(!['review','journal'].includes(step)||!report||report.errorCount||!report.validCount)return null;
  try{return createDefinition(table,mapping,settings);}catch{return null;}
 },[step,report,table,mapping,settings]);
 const changed=!!definition&&(!chosen||JSON.stringify(definition)!==JSON.stringify(chosen.definition)||formatName.trim()!==chosen.name);
 const saveFormat=async()=>{
  if(account||!changed||!formatName.trim()||store.saving||saving)return;
  setError('');setSavedNotice('');
  try{
   const saved=await store.change({action:chosen?'revise':'create',...(chosen?{id:chosen.id,version:chosen.version}:{}),name:formatName,definition});
   setChosen(saved);setFormatChoice(saved.id);setFormatName(saved.name);setSavedNotice('Format saved. You can reuse it for another account.');
  }catch(e){setError(e.message);}
 };
 // Questions are recomputed from the mapped values, not file names, locale or
 // the first row alone. Explicit answers apply only to unresolved conventions.
 const formats=useMemo(()=>table&&step==='mapping'?sourceFormats(table,mapping,settings):null,[table,step,mapping,settings.decimal,settings.dateFormat,settings.costSign]);
 const sourceDateLabel=iso=>formatDisplayDate(iso+'T12:00:00Z','UTC');
 const formatExample=value=>String(value??'').slice(0,100);
 const renderField=def=><MappingField key={def.key} def={def} table={table} mapping={mapping} onChange={changeMapping} locked={!!account}/>;
 const advance=()=>{
  setError('');
  if(step==='account'){
   if(!table||!accountValid||!store.data||store.loading||!formatChoice)return;
   if(chosen&&!differences.length){
    try{const candidate=previewGeneric(table,mapping,previewSettings);if(!candidate.errorCount&&candidate.validCount){setReport(candidate);setStep('review');return;}}catch{/* missing values stay in the mapping wizard */}
   }
   setStep('mapping');return;
  }
  if(step==='mapping'&&table){
   try{setReport(previewGeneric(table,mapping,previewSettings));setStep('review');}
   catch(e){setError(e.message);}
  }
 };
 const canReviewJournal=!!definition&&!!store.data&&!store.loading&&/^[A-Z]{3}$/.test(settings.currency.trim().toUpperCase())&&!!formatName.trim()&&(!chosen||!!account||!changed);
 const reviewJournal=async()=>{
  if(!canReviewJournal||working.current||store.saving)return;
  working.current=true;setSaving(true);setError('');
  try{
   const effective=account?chosen.definition:definition;
   // The exact original bytes and fixed values reviewed here are retained for apply.
   const {base64}=await readCsvFile(selected[0]);
   const profile=store.data.profile;
   if(account&&profile!==account.profile)throw Error('Profile changed. Reopen the import.');
   if(!account&&!newId.current)newId.current=crypto.randomUUID();
   const body={profile,file:{name:selected[0].name,base64},marketRates:effectiveRates,rememberMarketRates:rememberRates&&marketKeys.length>0,rememberFixedValues:remember&&Object.values(effective.mapping).some(m=>m.mode==='fixed'),fixedValues:Object.fromEntries(Object.entries(effective.mapping).filter(([,m])=>m.mode==='fixed').map(([key])=>[key,mapping[key]?.value??''])),
    ...(account?{accountId:account.id,format:{id:chosen.id,version:chosen.version}}:{newAccount:{id:newId.current,name:settings.account.trim(),currency:settings.currency.trim().toUpperCase()},format:chosen?{id:chosen.id,version:chosen.version}:{name:formatName.trim(),definition}})};
   const result=await genericRequest('/preview',body);
   if(result.profile!==profile||result.account?.id!==(account?.id??newId.current)||!result.token||!Number.isInteger(result.newTrades)||!Array.isArray(result.results))throw Error('Could not verify import preview.');
   if(mounted.current){setRequestBody(body);setServerReview(result);setAckMarketOverlap(false);setChangeChoice('');setAckIdentical(false);setShared({});setStep('journal');}
  }catch(e){if(mounted.current)setError(e.message);}
  finally{working.current=false;if(mounted.current)setSaving(false);}
 };
 const decided=decisionsComplete(serverReview,{changeChoice,identical:ackIdentical,overlap:ackMarketOverlap,shared});
 const saveJournal=async()=>{
  if(!serverReview||!requestBody||working.current||!decided)return;
  working.current=true;setSaving(true);setError('');
  try{
   const result=await genericRequest('/import',{...requestBody,token:serverReview.token,...importDecisions(serverReview,changeChoice,shared)});
   if(result.profile!==requestBody.profile||result.account?.id!==serverReview.account.id||result.saved!==true)throw Error('Could not verify the saved import. Reload accounts before retrying.');
   if(mounted.current)onSaved?.();
  }catch(e){if(mounted.current){setError(e.message);setServerReview(null);setRequestBody(null);setStep('review');}}
  finally{working.current=false;if(mounted.current)setSaving(false);}
 };
 const back=()=>{setError('');if(step==='journal'){setServerReview(null);setRequestBody(null);setStep('review');return;}setReport(null);setStep(step==='review'?'mapping':'account');};
 return <AppModal title={account?'Import generic CSV · '+account.name:'New generic CSV account'} wide onCancel={onCancel} busy={store.saving||saving}>
  <div className="space-y-4 text-sm">
   <nav aria-label="Import steps" className="flex flex-wrap gap-2 text-xs text-text-secondary">
    {['account','mapping','review','journal'].map((s,i)=><span key={s} aria-current={step===s?'step':undefined} className={'rounded px-2 py-1 '+(step===s?'bg-bg-input text-text-primary font-semibold':'')}>{['Account','Map columns','Review','Confirm'][i]}</span>)}
   </nav>
   <p className="text-xs text-text-secondary">No account or trades are saved until you confirm the server-checked import.</p>
   {step==='account'&&<>
    <section className="rounded-lg border border-border p-3 space-y-2">
     <strong>Selected file</strong>
     {selected.map((f,i)=><p className="break-all" key={i}>{f.name}</p>)}
     {table?<p className="text-text-secondary">{table.rows.length} source rows · {table.headers.length} columns</p>:!error&&<p role="status">Reading CSV file…</p>}
     <button className={button} type="button" onClick={()=>picker.current?.click()}>Choose different file</button>
     <input ref={picker} type="file" accept=".csv,text/csv" aria-label="Choose different generic CSV file" hidden onChange={e=>{const next=Array.from(e.target.files);e.target.value='';if(next.length)setSelected(next);}}/>
    </section>
    {table&&<>
     {account&&pinnedError&&<p role="alert" className="text-warning">{pinnedError} <button type="button" className="underline" onClick={()=>setPinRetry(n=>n+1)}>Retry</button></p>}
     {account&&!pinned&&!pinnedError&&<p role="status">Loading account format…</p>}
     {account&&pinned&&<p className="text-text-secondary">Saved format: {pinned.format.name} · revision {pinned.format.version}</p>}
     {account&&hints.account&&hints.account!==(pinned?.sourceAccountName??account.sourceAccountName??account.name)&&<p className="text-warning">Source account: {hints.account}. Confirm this file belongs to {account.name} before continuing.</p>}
     {store.loading?<p role="status" className="text-xs text-text-secondary">Checking saved formats…</p>:store.error&&!store.data?<p role="alert" className="text-warning">{store.error} <button type="button" className="underline" onClick={store.retry}>Retry</button></p>:!account&&matches.length>0&&<label className="block">CSV format<select aria-label="CSV format" className={field} value={formatChoice} onChange={e=>{const choice=e.target.value;chooseFormat(matches.find(t=>t.id===choice)??null,choice);}}>
      {matches.length>1&&<option value="">Choose matching format</option>}
      {matches.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
      <option value="new">Map a new format</option>
     </select></label>}
     <label className="block">Account name<input className={field} value={settings.account} disabled={!!account} maxLength={250} placeholder="Enter account name" onChange={e=>update('account',e.target.value)}/></label>
     {!account&&hints.account&&<p className="text-xs text-text-secondary">CSV source account: {hints.account}</p>}
     <label className="block">P/L and cost currency (if known)<input className={field} value={settings.currency} disabled={!!account} maxLength={3} placeholder="e.g. USD" onChange={e=>update('currency',e.target.value.toUpperCase())}/></label>
     {hints.multipleAccounts&&<p className="text-warning" role="alert">This file contains multiple source accounts. Export one account at a time.</p>}
     {hints.multipleCurrencies&&<p className="text-warning" role="alert">This file contains multiple currencies. Export a single currency at a time.</p>}
    </>}
   </>}
   {step==='mapping'&&table&&<>
    {chosen&&<p className="text-sm text-text-secondary">Using saved format: <strong>{chosen.name}</strong></p>}
    {differences.length>0&&<p role="alert" className="text-warning">This file differs from the saved format: {differences.join(', ')}. Review the mapping and detected conventions before continuing.</p>}

    <section className="rounded-xl border border-border p-3 space-y-3">
     <div className="flex items-center gap-2"><h3 className="font-semibold">Trade fields</h3><InfoTooltip label="About trade fields" text="RR suggests columns with recognizable names. Check the examples and choose a column or fixed value for each required field. Use signed quantity for direction only when negative quantities represent short positions. Fixed numbers use a decimal point or comma without thousands separators. This preview supports one row per completed trade."/></div>
     {FIELD_DEFS.filter(f=>f.required).map(renderField)}
    </section>
    <section className="rounded-xl border border-border p-3 space-y-3">
     <div className="flex items-center gap-2"><h3 className="font-semibold">Trading costs and P/L</h3><InfoTooltip label="About generic trading costs" text="Only map gross or net P/L when you know which the file reports. Total costs may include commissions; do not map inclusive fees as separate fees again. If both components are known RR can add them. Enter fixed costs as positive charges. Missing costs stay unknown, not zero. To calculate gross P/L from prices, provide the money value of one price point per unit."/></div>
     {FIELD_DEFS.filter(f=>['gross','net','fees','commissions','totalCost'].includes(f.key)).map(renderField)}
     {mapping.gross?.mode==='calc'&&renderField(FIELD_DEFS.find(f=>f.key==='pointValue'))}
    </section>
    <GenericCsvMarketRates mapping={mapping} markets={markets} rates={effectiveRates} onChange={updateRate} currency={settings.currency}/>
    <details className="space-y-2"><summary className="cursor-pointer text-text-secondary">Optional trade details</summary>{FIELD_DEFS.filter(f=>['tradeId','notes'].includes(f.key)).map(renderField)}</details>
    {formats&&(formats.number.status!=='resolved'||formats.date.status!=='resolved'||formats.date.zoneExample||formats.costs.status==='ambiguous')&&<section className="rounded-xl border border-border p-3 space-y-3">
     <h3 className="font-semibold">Information needed</h3>
     {formats?.number.status==='conflict'&&<p role="alert" className="text-warning break-words">Mapped numbers use incompatible formats: {formatExample(formats.number.examples[0])} and {formatExample(formats.number.examples[1])}. Correct the file or mappings.</p>}
     {formats?.number.status==='ambiguous'&&<label className="block">How should RR interpret <strong>{formatExample(formats.number.example.source)}</strong>?
      <select aria-label="Number interpretation" className={field} disabled={!!account} value={settings.decimal==='auto'?'':settings.decimal} onChange={e=>update('decimal',e.target.value||'auto')}>
       <option value="">Choose interpretation</option>
       <option value="dot">{String(formats.number.example.dot)} ({formats.number.example.source.includes(',')?'comma separates thousands':'point is decimal'})</option>
       <option value="comma">{String(formats.number.example.comma)} ({formats.number.example.source.includes(',')?'comma is decimal':'point separates thousands'})</option>
      </select>
     </label>}
     {formats?.date.status==='conflict'&&<p role="alert" className="text-warning break-words">Mapped dates use incompatible formats: {formatExample(formats.date.examples[0])} and {formatExample(formats.date.examples[1])}. Correct the file or mappings.</p>}
     {formats?.date.status==='ambiguous'&&<label className="block">Which date does <strong>{formatExample(formats.date.example.source)}</strong> represent?
      <select aria-label="Date interpretation" className={field} disabled={!!account} value={settings.dateFormat==='auto'?'':settings.dateFormat} onChange={e=>update('dateFormat',e.target.value||'auto')}>
       <option value="">Choose interpretation</option>
       <option value="dmy">{sourceDateLabel(formats.date.example.dmy)} (day / month / year)</option>
       <option value="mdy">{sourceDateLabel(formats.date.example.mdy)} (month / day / year)</option>
      </select>
     </label>}
     {formats?.date.zoneExample&&<label className="block">What time zone does <strong>{formatExample(formats.date.zoneExample)}</strong> use?
      <input aria-label="Source time zone" className={field} disabled={!!account} list="generic-source-time-zones" placeholder="Choose time zone" value={settings.zone} onChange={e=>update('zone',e.target.value)}/><datalist id="generic-source-time-zones">{['UTC','America/New_York','America/Chicago','America/Los_Angeles','Europe/Oslo','Europe/London','Europe/Stockholm','Asia/Tokyo','Australia/Sydney'].map(z=><option key={z} value={z}/>)}</datalist>
     </label>}
     {formats?.costs.status==='ambiguous'&&<div className="space-y-1">
      <label className="block">Which values represent trading costs?
       <select aria-label="Trading cost interpretation" className={field} disabled={!!account} value={settings.costSign==='auto'?'':settings.costSign} onChange={e=>update('costSign',e.target.value||'auto')}>
        <option value="">Choose interpretation</option>
        <option value="positive">Positive amounts, e.g. {formatExample(formats.costs.example.positive)}</option>
        <option value="negative">Negative amounts, e.g. {formatExample(formats.costs.example.negative)}</option>
       </select>
      </label>
      <p className="text-xs text-warning">The file contains both signs. Values of the other sign may be rebates or corrections and will need review rather than being treated as charges.</p>
     </div>}
    </section>}
   </>}
   {step==='review'&&report&&<>
    {chosen&&<p className="text-sm text-text-secondary">Format: <strong>{chosen.name}</strong>{chosen.definition.conventions.zone&&' · Source time zone: '+settings.zone}</p>}
    <Review report={report}/>
    {definition&&!account&&<section className="rounded-lg border border-border p-3 space-y-2">
     <div className="flex items-center gap-2"><h3 className="font-semibold">CSV format</h3><InfoTooltip label="About saving CSV formats" text="Save the column mapping and source conventions for reuse across accounts. Fixed values, account name, currency and files are not stored in the format. Saving changes creates a new version."/></div>
     {(!chosen||changed)&&<label className="block">Format name<input className={field} maxLength={100} value={formatName} disabled={store.saving||saving} onChange={e=>{setFormatName(e.target.value);setSavedNotice('');}} placeholder="Broker or prop firm"/></label>}
     {chosen&&!changed&&!savedNotice&&<p className="text-xs text-text-secondary">Saved format is already up to date.</p>}
     {savedNotice&&<p role="status" className="text-positive">{savedNotice}</p>}
     {changed&&<button type="button" className={primary} disabled={store.saving||!formatName.trim()} onClick={()=>void saveFormat()}>{store.saving?'Saving…':chosen?'Save new format version':'Save format'}</button>}
    </section>}
    {account&&<p className="text-xs text-text-secondary">This account uses its pinned format revision. To adopt a newer saved revision, use the account gear.</p>}
    {!definition&&!report.errorCount&&<p className="text-xs text-warning">This file's format cannot be saved. Check the column headers.</p>}
   </>}
   {step==='review'&&report&&!report.errorCount&&definition&&<>
    {!/^[A-Z]{3}$/.test(settings.currency.trim().toUpperCase())&&<p className="text-warning">A three-letter P/L currency is required to import. Go back to Account.</p>}
    {!account&&chosen&&changed&&<p className="text-xs text-text-secondary">Save the revised format before reviewing the journal import.</p>}
    {Object.values((account?chosen?.definition:definition)?.mapping??{}).some(m=>m.mode==='fixed')&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" className="accent-accent mt-1" checked={remember} disabled={saving||store.saving} onChange={e=>setRemember(e.target.checked)}/> <span>Remember these fixed values for future imports into this account <InfoTooltip label="About remembered fixed values" text="Values are saved only when you confirm Import to journal. They apply to future files, not previous trades or other accounts. Leave unchecked to use the values only for this file."/></span></label>}
   </>}
   {step==='review'&&report&&!report.errorCount&&definition&&marketKeys.length>0&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" className="accent-accent mt-1" checked={rememberRates} disabled={saving||store.saving} onChange={e=>setRememberRates(e.target.checked)}/> Remember these market rates for future imports into this account</label>}
   {step==='journal'&&serverReview&&<JournalConfirmation review={serverReview} request={requestBody} saving={saving} changeChoice={changeChoice} onChangeChoice={setChangeChoice} identical={ackIdentical} onIdentical={setAckIdentical} overlap={ackMarketOverlap} onOverlap={setAckMarketOverlap} shared={shared} onShared={setShared}/>}
   {error&&<p role="alert" className="text-warning break-words">{error}</p>}
   <div className="sticky bottom-0 flex justify-end gap-2 bg-bg-surface pt-2">
    {step!=='account'&&<button className={button} type="button" disabled={store.saving||saving} onClick={back}>Back</button>}
    <button className={button} type="button" disabled={store.saving||saving} onClick={onCancel}>{step==='review'?'Close':'Cancel'}</button>
    {step==='review'&&<button className={primary} type="button" disabled={!canReviewJournal||saving||store.saving} onClick={()=>void reviewJournal()}>{saving?'Checking…':'Review journal import'}</button>}
    {step==='journal'&&<button className={primary} type="button" disabled={saving||!decided} onClick={()=>void saveJournal()}>{saving?'Saving…':'Import to journal'}</button>}
    {!['review','journal'].includes(step)&&<button className={primary} type="button" disabled={saving||!table||(step==='account'&&(!accountValid||store.loading||!store.data||!formatChoice))} onClick={advance}>{step==='account'?'Continue':'Review'}</button>}
   </div>
  </div>
 </AppModal>;
}
module.exports={GenericCsvAccountGroup,GenericCsvWizard,Review,JournalConfirmation,decisionsComplete,importDecisions};
