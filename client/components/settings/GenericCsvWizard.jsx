const React=require('react');
const {useEffect,useRef,useState,useMemo}=React;
const {FileSpreadsheet}=require('lucide-react');
const {AppModal}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const {formatDateTimeEST,formatDisplayDate}=require('../../utils/dateUtils');
const {FIELD_DEFS,initialMapping,inspectGenericFile,columnHints,sourceFormats,previewGeneric}=require('../../utils/genericCsvPreview');
const {useGenericFormats}=require('./GenericCsvFormats');
const {matchingFormats,createDefinition,templateMapping,templateDifferences}=require('../../utils/genericCsvFormats');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-4 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
const fileDrag=e=>Array.from(e.dataTransfer?.types??[]).includes('Files')||!!e.dataTransfer?.files?.length;

function GenericCsvAccountGroup({disabled,onFiles}){
 const input=useRef(null),[over,setOver]=useState(false);
 const offer=files=>{if(!disabled&&files.length)onFiles(Array.from(files));};
 return <section aria-label="Generic CSV imports" className="rounded-xl border border-border bg-bg-surface p-4 sm:p-5 space-y-3">
  <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">Generic CSV</h2>
   <InfoTooltip label="About generic CSV import" text="For files not recognized by a dedicated provider importer. Choose or drop a completed-trades CSV, match its columns to trade fields and review the result. Save a reusable format after review. Accounts and trades are not saved in this preview version."/>
   <span className="text-xs text-text-secondary">Preview only</span>
  </div>
  <div className="grid gap-3" style={{gridTemplateColumns:'repeat(auto-fill,minmax(min(100%,14rem),1fr))'}}>
   <div data-csv-drop-tile="generic-new" className={'rounded-xl border border-dashed p-3 flex flex-col items-center justify-center gap-2 text-center '+(over?'border-accent bg-bg-input':'border-border')}
    onDragOver={e=>{if(!fileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect=disabled?'none':'copy';setOver(!disabled);}}
    onDragLeave={e=>{if(!(e.relatedTarget instanceof Node&&e.currentTarget.contains(e.relatedTarget)))setOver(false);}}
    onDrop={e=>{if(!fileDrag(e))return;e.preventDefault();e.stopPropagation();setOver(false);offer(e.dataTransfer.files);}}>
    <FileSpreadsheet size={48} className="text-text-secondary mx-auto" aria-hidden="true"/>
    <h3 className="text-sm font-semibold">New CSV account</h3>
    <button type="button" className={primary+' w-full text-xs !py-1.5'} disabled={disabled} title="Select or drop a CSV file" onClick={()=>input.current?.click()}>Select CSV file</button>
    <input ref={input} aria-label="Generic CSV file" type="file" accept=".csv,text/csv" hidden onChange={e=>{offer(e.target.files);e.target.value='';}}/>
   </div>
  </div>
 </section>;
}
function MappingField({def,table,mapping,onChange}){
 const m=mapping[def.key]??{mode:def.required?'unset':'none'};
 const selected=m.mode==='column'?'column:'+m.column:m.mode;
 const sample=m.mode==='column'?table.rows[0]?.[m.column]:null;
 return <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] gap-1 sm:gap-3 items-start">
  <label className="text-sm sm:pt-2" htmlFor={'generic-map-'+def.key}>{def.label}</label>
  <div className="space-y-1 min-w-0">
   <select id={'generic-map-'+def.key} className={field} value={selected} onChange={e=>{
    const next=e.target.value;
    onChange(def.key,next.startsWith('column:')?{mode:'column',column:next.slice(7)}:next==='fixed'?{mode:'fixed',value:''}:{mode:next});
   }}>
    {def.required?<option value="unset">Choose source</option>:<option value="none">Not available</option>}
    <optgroup label="CSV columns">{table.headers.map(h=><option key={h} value={'column:'+h}>{h}</option>)}</optgroup>
    <optgroup label="Other sources"><option value="fixed">Fixed value</option>{def.calculate&&<option value="calc">{def.calculate}</option>}</optgroup>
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
function GenericCsvWizard({files,onCancel,topstepAvailable=true}){
 const [selected,setSelected]=useState(files),[table,setTable]=useState(null),[step,setStep]=useState('account'),[mapping,setMapping]=useState({});
 const [settings,setSettings]=useState({account:'',currency:'',zone:'',dateFormat:'auto',decimal:'auto',costSign:'auto'});
 const [error,setError]=useState(''),[report,setReport]=useState(null),picker=useRef(null);
 const store=useGenericFormats(),initialized=useRef(null);
 const [chosen,setChosen]=useState(null),[formatChoice,setFormatChoice]=useState(''),[formatName,setFormatName]=useState(''),[savedNotice,setSavedNotice]=useState('');
 const matches=useMemo(()=>table&&store.data?matchingFormats(table,store.data.formats):[],[table,store.data]);
 const chooseFormat=(format,choice)=>{
  setChosen(format);setFormatChoice(choice);setSavedNotice('');setError('');setReport(null);
  setMapping(format?templateMapping(format.definition):initialMapping(table.headers));
  setSettings(old=>({...old,zone:'',dateFormat:'auto',decimal:'auto',costSign:'auto',...format?.definition.conventions}));
  setFormatName(format?.name??String(selected[0]?.name??'CSV format').replace(/\.csv$/i,'').slice(0,100));
 };
 useEffect(()=>{
  if(!table||!store.data||store.loading||initialized.current===table)return;
  initialized.current=table;
  if(matches.length===1)chooseFormat(matches[0],matches[0].id);
  else chooseFormat(null,matches.length?'':'new');
 },[table,store.data,store.loading,matches]);
 useEffect(()=>{
  let active=true;initialized.current=null;setTable(null);setStep('account');setReport(null);setError('');setChosen(null);setFormatChoice('');setSavedNotice('');
  setSettings({account:'',currency:'',zone:'',dateFormat:'auto',decimal:'auto',costSign:'auto'});
  if(selected.length!==1){setError('Choose one completed-trades CSV file for this preview.');return()=>{active=false;};}
  inspectGenericFile(selected[0]).then(parsed=>{
   if(!active)return;
   const hints=columnHints(parsed);
   setTable(parsed);setMapping(initialMapping(parsed.headers));setSettings(old=>({...old,account:hints.account,currency:/^[A-Z]{3}$/.test(hints.currency)?hints.currency:''}));
  }).catch(e=>{if(active)setError(!topstepAvailable&&e.message?.includes('recognized TopstepX export')?'This is a recognized TopstepX export. Enable CSV import for Topstep in provider settings to import it.':e.message||'Could not read this CSV file.');});
  return()=>{active=false;};
 },[selected]);
 const hints=useMemo(()=>table&&columnHints(table),[table]);
 const update=(key,value)=>{setSettings(old=>({...old,[key]:value}));setError('');setReport(null);};
 const changeMapping=(key,value)=>{setMapping(old=>({...old,[key]:value}));setError('');setReport(null);};
 const accountValid=!!settings.account.trim()&&!hints?.multipleAccounts&&!hints?.multipleCurrencies;
 const differences=useMemo(()=>table&&chosen?templateDifferences(table,mapping,settings,chosen.definition):[],[table,mapping,settings,chosen]);
 const definition=useMemo(()=>{
  if(step!=='review'||!report||report.errorCount||!report.validCount)return null;
  try{return createDefinition(table,mapping,settings);}catch{return null;}
 },[step,report,table,mapping,settings]);
 const changed=!!definition&&(!chosen||JSON.stringify(definition)!==JSON.stringify(chosen.definition)||formatName.trim()!==chosen.name);
 const saveFormat=async()=>{
  if(!changed||!formatName.trim()||store.saving)return;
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
 const renderField=def=><MappingField key={def.key} def={def} table={table} mapping={mapping} onChange={changeMapping}/>;
 const advance=()=>{
  setError('');
  if(step==='account'){
   if(!table||!accountValid||!store.data||store.loading||!formatChoice)return;
   if(chosen&&!differences.length){
    try{const candidate=previewGeneric(table,mapping,settings);if(!candidate.errorCount&&candidate.validCount){setReport(candidate);setStep('review');return;}}catch{/* missing values stay in the mapping wizard */}
   }
   setStep('mapping');return;
  }
  if(step==='mapping'&&table){
   try{setReport(previewGeneric(table,mapping,settings));setStep('review');}
   catch(e){setError(e.message);}
  }
 };
 const back=()=>{setError('');setReport(null);setStep(step==='review'?'mapping':'account');};
 return <AppModal title="New generic CSV account" wide onCancel={onCancel} busy={store.saving}>
  <div className="space-y-4 text-sm">
   <nav aria-label="Import steps" className="flex flex-wrap gap-2 text-xs text-text-secondary">
    {['account','mapping','review'].map((s,i)=><span key={s} aria-current={step===s?'step':undefined} className={'rounded px-2 py-1 '+(step===s?'bg-bg-input text-text-primary font-semibold':'')}>{['Account','Map columns','Review'][i]}</span>)}
   </nav>
   <p className="text-xs text-text-secondary">Preview only — you can save the format, but accounts and trades will not be saved yet.</p>
   {step==='account'&&<>
    <section className="rounded-lg border border-border p-3 space-y-2">
     <strong>Selected file</strong>
     {selected.map((f,i)=><p className="break-all" key={i}>{f.name}</p>)}
     {table?<p className="text-text-secondary">{table.rows.length} source rows · {table.headers.length} columns</p>:!error&&<p role="status">Reading CSV file…</p>}
     <button className={button} type="button" onClick={()=>picker.current?.click()}>Choose different file</button>
     <input ref={picker} type="file" accept=".csv,text/csv" aria-label="Choose different generic CSV file" hidden onChange={e=>{const next=Array.from(e.target.files);e.target.value='';if(next.length)setSelected(next);}}/>
    </section>
    {table&&<>
     {store.loading?<p role="status" className="text-xs text-text-secondary">Checking saved formats…</p>:store.error&&!store.data?<p role="alert" className="text-warning">{store.error} <button type="button" className="underline" onClick={store.retry}>Retry</button></p>:matches.length>0&&<label className="block">CSV format<select aria-label="CSV format" className={field} value={formatChoice} onChange={e=>{const choice=e.target.value;chooseFormat(matches.find(t=>t.id===choice)??null,choice);}}>
      {matches.length>1&&<option value="">Choose matching format</option>}
      {matches.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
      <option value="new">Map a new format</option>
     </select></label>}
     <label className="block">Account name<input className={field} value={settings.account} maxLength={250} placeholder="Enter account name" onChange={e=>update('account',e.target.value)}/></label>
     <label className="block">P/L and cost currency (if known)<input className={field} value={settings.currency} maxLength={3} placeholder="e.g. USD" onChange={e=>update('currency',e.target.value.toUpperCase())}/></label>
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
    <details className="space-y-2"><summary className="cursor-pointer text-text-secondary">Optional trade details</summary>{FIELD_DEFS.filter(f=>['tradeId','notes'].includes(f.key)).map(renderField)}</details>
    {formats&&(formats.number.status!=='resolved'||formats.date.status!=='resolved'||formats.date.zoneExample||formats.costs.status==='ambiguous')&&<section className="rounded-xl border border-border p-3 space-y-3">
     <h3 className="font-semibold">Information needed</h3>
     {formats?.number.status==='conflict'&&<p role="alert" className="text-warning break-words">Mapped numbers use incompatible formats: {formatExample(formats.number.examples[0])} and {formatExample(formats.number.examples[1])}. Correct the file or mappings.</p>}
     {formats?.number.status==='ambiguous'&&<label className="block">How should RR interpret <strong>{formatExample(formats.number.example.source)}</strong>?
      <select aria-label="Number interpretation" className={field} value={settings.decimal==='auto'?'':settings.decimal} onChange={e=>update('decimal',e.target.value||'auto')}>
       <option value="">Choose interpretation</option>
       <option value="dot">{String(formats.number.example.dot)} ({formats.number.example.source.includes(',')?'comma separates thousands':'point is decimal'})</option>
       <option value="comma">{String(formats.number.example.comma)} ({formats.number.example.source.includes(',')?'comma is decimal':'point separates thousands'})</option>
      </select>
     </label>}
     {formats?.date.status==='conflict'&&<p role="alert" className="text-warning break-words">Mapped dates use incompatible formats: {formatExample(formats.date.examples[0])} and {formatExample(formats.date.examples[1])}. Correct the file or mappings.</p>}
     {formats?.date.status==='ambiguous'&&<label className="block">Which date does <strong>{formatExample(formats.date.example.source)}</strong> represent?
      <select aria-label="Date interpretation" className={field} value={settings.dateFormat==='auto'?'':settings.dateFormat} onChange={e=>update('dateFormat',e.target.value||'auto')}>
       <option value="">Choose interpretation</option>
       <option value="dmy">{sourceDateLabel(formats.date.example.dmy)} (day / month / year)</option>
       <option value="mdy">{sourceDateLabel(formats.date.example.mdy)} (month / day / year)</option>
      </select>
     </label>}
     {formats?.date.zoneExample&&<label className="block">What time zone does <strong>{formatExample(formats.date.zoneExample)}</strong> use?
      <input aria-label="Source time zone" className={field} list="generic-source-time-zones" placeholder="Choose time zone" value={settings.zone} onChange={e=>update('zone',e.target.value)}/><datalist id="generic-source-time-zones">{['UTC','America/New_York','America/Chicago','America/Los_Angeles','Europe/Oslo','Europe/London','Europe/Stockholm','Asia/Tokyo','Australia/Sydney'].map(z=><option key={z} value={z}/>)}</datalist>
     </label>}
     {formats?.costs.status==='ambiguous'&&<div className="space-y-1">
      <label className="block">Which values represent trading costs?
       <select aria-label="Trading cost interpretation" className={field} value={settings.costSign==='auto'?'':settings.costSign} onChange={e=>update('costSign',e.target.value||'auto')}>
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
    {definition&&<section className="rounded-lg border border-border p-3 space-y-2">
     <div className="flex items-center gap-2"><h3 className="font-semibold">CSV format</h3><InfoTooltip label="About saving CSV formats" text="Save the column mapping and source conventions for reuse across accounts. Fixed values, account name, currency and files are not stored in the format. Saving changes creates a new version."/></div>
     {(!chosen||changed)&&<label className="block">Format name<input className={field} maxLength={100} value={formatName} disabled={store.saving} onChange={e=>{setFormatName(e.target.value);setSavedNotice('');}} placeholder="Broker or prop firm"/></label>}
     {chosen&&!changed&&!savedNotice&&<p className="text-xs text-text-secondary">Saved format is already up to date.</p>}
     {savedNotice&&<p role="status" className="text-positive">{savedNotice}</p>}
     {changed&&<button type="button" className={primary} disabled={store.saving||!formatName.trim()} onClick={()=>void saveFormat()}>{store.saving?'Saving…':chosen?'Save new format version':'Save format'}</button>}
    </section>}
    {!definition&&!report.errorCount&&<p className="text-xs text-warning">This file's format cannot be saved. Check the column headers.</p>}
   </>}
   {error&&<p role="alert" className="text-warning break-words">{error}</p>}
   <div className="sticky bottom-0 flex justify-end gap-2 bg-bg-surface pt-2">
    {step!=='account'&&<button className={button} type="button" disabled={store.saving} onClick={back}>Back</button>}
    <button className={button} type="button" disabled={store.saving} onClick={onCancel}>{step==='review'?'Close':'Cancel'}</button>
    {step!=='review'&&<button className={primary} type="button" disabled={!table||(step==='account'&&(!accountValid||store.loading||!store.data||!formatChoice))} onClick={advance}>{step==='account'?'Continue':'Review'}</button>}
   </div>
  </div>
 </AppModal>;
}
module.exports={GenericCsvAccountGroup,GenericCsvWizard};
