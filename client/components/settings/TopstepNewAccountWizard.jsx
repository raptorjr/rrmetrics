const React=require('react');
const {useEffect,useRef,useState,useMemo}=React;
const {AppModal}=require('../shared/AppModal');
const {MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES,readCsvFile,parseCsv,recognize,createStaging}=require('../../utils/csvImportSandbox');
const {adapters,discoverCostMarkets,resolveCostRates,configuredRate}=require('../../utils/topstepCsvAdapter');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-4 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
const money=v=>v==null?'Unknown':v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});

// Read only this wizard's files. Do not copy them into the selected account's
// staging/folder or write a journal until the exact server preview is confirmed.
async function inspectFiles(files){
 if(!files.length||files.length>MAX_STAGED_FILES||files.reduce((n,f)=>n+f.size,0)>MAX_STAGED_BYTES)throw Error('Choose a smaller CSV batch (maximum 100 files and 16 MB total).');
 const result=[];
 for(const file of files){
  try{
   if(!file.name.toLowerCase().endsWith('.csv')||file.size>MAX_BYTES)throw Error('Choose a CSV file of at most 8 MB.');
   const raw=await readCsvFile(file),{header}=parseCsv(raw.text);
   const matches=adapters.filter(a=>a.detect(header));
   if(matches.length!==1)throw Error('Unrecognized or ambiguous TopstepX CSV format.');
   const format=matches[0].id;
   // Trades never proves an account. Orders contain an authoritative name.
   const accounts=format==='TopstepX Orders'?[...new Set(recognize(raw.text,adapters).records.map(r=>r.account))]:[];
   result.push({name:file.name,raw,format,accounts});
  }catch(e){throw Error(file.name+': '+e.message);}
 }
 return result;
}

function prepareFiles(files,account,profile,feeMode,costs){
 const store=createStaging(),omitted=[];
 for(const f of files){
  if(f.accounts.length&&!f.accounts.includes(account)){omitted.push(f.name);continue;}
  const entry=store.import(f.raw.text,f.name,adapters,{tradesAccount:account,feeMode,costs},f.raw);
  if(entry.status!=='Imported')throw Error(f.name+': '+entry.error);
 }
 const snapshot=store.snapshot(),records=snapshot.records.filter(r=>r.account===account);
 if(!records.length)throw Error('No records for this account. Choose a different file.');
 return {records,omitted,batch:{sourceAccount:account,profile,feeMode,costs,files:snapshot.files.filter(f=>f.accounts.includes(account)).map(({name,base64})=>({name,base64}))}};
}

function TopstepNewAccountWizard({files:initialFiles,prefs,journal,onCancel,onSaved}){
 const [selected,setSelected]=useState(initialFiles),[files,setFiles]=useState(null),[step,setStep]=useState('account');
 const [account,setAccount]=useState(''),[feeMode,setFeeMode]=useState('unknown'),[costs,setCosts]=useState({});
 const [prepared,setPrepared]=useState(null),[report,setReport]=useState(null),[questions,setQuestions]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const alive=useRef(true),picker=useRef(null),tradesPicker=useRef(null),inFlight=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  let current=true;
  setFiles(null);setError('');setNotice('');setAccount('');setStep('account');setPrepared(null);setReport(null);setQuestions(null);setFeeMode('unknown');setCosts({});
  inspectFiles(selected).then(result=>{
   if(!current)return;
   setFiles(result);
   const names=[...new Set(result.flatMap(f=>f.accounts))];
   if(names.length===1)setAccount(names[0]);
  }).catch(e=>{if(current)setError(e.message);});
  return()=>{current=false;};
 },[selected]);
 const detected=useMemo(()=>[...new Set((files??[]).flatMap(f=>f.accounts))].sort(),[files]);
 const hasTrades=files?.some(f=>f.format==='TopstepX Trades');
 const savedAccount=prefs.accounts.some(a=>a.name===account.trim());
 const validName=!!account.trim()&&account.trim().length<=250&&!/[\x00-\x1f]/.test(account.trim());
 const check=async(mode=feeMode,rates=costs,additional=null)=>{
  if(inFlight.current||!files||!validName||savedAccount)return;
  inFlight.current=true;setBusy(true);setError('');setNotice('');
  try{
   let nextFiles=files;
   if(additional){
    // Keep the original account, files and valid answers. Bound the entire
    // combined batch before reading, and accept only Trades from this picker.
    if(files.length+additional.length>MAX_STAGED_FILES||files.reduce((n,f)=>n+f.raw.byteCount,0)+additional.reduce((n,f)=>n+f.size,0)>MAX_STAGED_BYTES)
     throw Error('Choose a smaller combined CSV batch (maximum 100 files and 16 MB total).');
    const supplements=await inspectFiles(additional);
    if(!alive.current)return;
    const other=supplements.find(f=>f.format!=='TopstepX Trades');
    if(other)throw Error(other.name+': Select a TopstepX Trades export, not Orders. Your current files are unchanged.');
    nextFiles=[...files];
    for(const f of supplements){
     if(!nextFiles.some(existing=>existing.raw.base64===f.raw.base64))nextFiles.push(f);
    }
    if(nextFiles.length===files.length){setNotice('These Trades files are already included.');return;}
   }
   const next=prepareFiles(nextFiles,account.trim(),prefs.profile,mode,rates);
   const result=await journal('/preview',next.batch);
   if(!alive.current)return;
   // A supplemental file becomes part of this wizard only after a successful
   // read-only combined preview. A rejected file or failed request leaves the
   // previously accepted batch and questions intact.
   if(additional)setFiles(nextFiles);
   setPrepared(next);
   const response={batch:next.batch,result};
   setReport(response);
   // The existing server already knows whether complete API evidence can
   // answer these questions. Never ask for a rate merely because it is absent
   // in an Orders export.
   const feeQuestion=result.issues.some(i=>/fee interpretation|fee breakdown/i.test(i.reason));
   const costQuestion=result.issues.some(i=>/missing orders costs|orders trading costs unavailable/i.test(i.reason));
   // Keep an inferred interpretation as preview evidence, not an explicit
   // answer. Additional files must allow the server to infer it afresh.
   if(feeQuestion||costQuestion)setQuestions(response);
   else if(additional)setQuestions(null);
   setStep(feeQuestion||costQuestion?'costs':'review');
  }catch(e){if(alive.current)setError(e.message);}
  finally{inFlight.current=false;if(alive.current)setBusy(false);}
 };
 const save=async()=>{
  if(inFlight.current||!report||!report.result.positions||step!=='review'||savedAccount)return;
  inFlight.current=true;setBusy(true);setError('');
  try{
   const result=await journal('/import',{...report.batch,token:report.result.token});
   if(alive.current)onSaved(result);
  }catch(e){if(alive.current){setError(e.message);setReport(null);}}
  finally{inFlight.current=false;if(alive.current)setBusy(false);}
 };
 const result=report?.result;
 const feeQuestion=!!result?.issues.some(i=>/fee interpretation|fee breakdown/i.test(i.reason));
 const costIssues=result?.issues.filter(i=>/missing orders costs|orders trading costs unavailable/i.test(i.reason))??[];
 const markets=useMemo(()=>discoverCostMarkets(prepared?.records??[]),[prepared]);
 const effectiveFeeMode=feeMode==='unknown'?(result?.settings.feeMode??'unknown'):feeMode;
 const rates=useMemo(()=>resolveCostRates(prepared?.records??[],{feeMode:effectiveFeeMode,costs}),[prepared,effectiveFeeMode,costs]);
 const costMarkets=markets.filter(m=>m.hasOrders&&costIssues.some(i=>m.contracts.includes(i.contract)));
 const missingRate=costMarkets.some(m=>['fee','commission'].some(k=>rates.get(m.key)[k].value===null));
 const invalidRate=Object.values(costs).some(r=>Object.values(r).some(v=>configuredRate(v)===null));
 const otherNames=detected.filter(n=>n!==account.trim());
 const changeAccount=value=>{
  if(value.trim()!==account.trim()){setFeeMode('unknown');setCosts({});}
  setAccount(value);setError('');setNotice('');
 };
 const back=()=>{setError('');setNotice('');if(step==='review'&&questions){setReport(questions);setStep('costs');return;}setStep('account');setReport(null);setPrepared(null);setQuestions(null);};
 // An unanswered (cleared) field is not a manual override. This allows newly
 // supplied Trades evidence to answer it while retaining every valid rate.
 const updateCost=(key,k,v)=>setCosts(old=>{
  const rate={...old[key]};
  if(v==='')delete rate[k];else rate[k]=v;
  const next={...old};
  if(Object.keys(rate).length)next[key]=rate;else delete next[key];
  return next;
 });
 return <AppModal title="New CSV account" wide busy={busy} onCancel={onCancel}>
  <div className="space-y-4 text-sm">
   <nav aria-label="Import steps" className="flex flex-wrap gap-2 text-xs text-text-secondary">
    {['account','costs','review'].map((s,i)=><span key={s} aria-current={step===s?'step':undefined} className={'rounded px-2 py-1 '+(step===s?'bg-bg-input text-text-primary font-semibold':'')}>{['Account','Trading costs','Review'][i]}</span>)}
   </nav>
   {step==='account'&&<>
    <div className="rounded-lg border border-border p-3 space-y-1">
     <strong>Selected files</strong>
     {(files??selected).map((f,i)=><div className="flex flex-wrap justify-between gap-1" key={i}><span className="break-all">{f.name}</span>{f.format&&<span className="text-text-secondary">{f.format}</span>}</div>)}
     {!files&&!error&&<p role="status">Reading CSV files…</p>}
     <button type="button" className={button} disabled={busy} onClick={()=>picker.current?.click()}>Choose different files</button>
     <input ref={picker} type="file" accept=".csv,text/csv" multiple hidden onChange={e=>{const next=Array.from(e.target.files);e.target.value='';if(next.length)setSelected(next);}}/>
    </div>
    {files&&<>
     <h4 className="font-semibold">Which account do these files belong to?</h4>
     {detected.length>0?<label className="block">Topstep account<select className={field} value={account} disabled={busy} onChange={e=>changeAccount(e.target.value)}>
      <option value="">Choose account</option>{detected.map(n=><option key={n}>{n}</option>)}</select></label>
     :<label className="block">Topstep account name<input className={field} list="csv-wizard-account-names" value={account} maxLength={250} disabled={busy} placeholder="Exact Topstep account name" onChange={e=>changeAccount(e.target.value)}/><datalist id="csv-wizard-account-names">{prefs.providerAccounts.map(n=><option key={n} value={n}/>)}</datalist></label>}
     {hasTrades?<p className="text-text-secondary">Trades files do not include an account name. Confirm that the selected account is the original Topstep account.</p>:<p className="text-text-secondary">Account name found in the Orders export.</p>}
     {otherNames.length>0&&account&&<p role="alert" className="text-warning">Only Orders for {account} will be imported. Orders for {otherNames.join(', ')} are not included.</p>}
     {savedAccount&&<p role="alert" className="text-warning">{account.trim()} already has a CSV account. Cancel and use its account tile to add files.</p>}
    </>}
   </>}
   {step==='costs'&&<>
    <p className="font-semibold">We need a little more information to calculate trading costs.</p>
    <div className="rounded-lg border border-border p-3 space-y-1" aria-label="Files in this import">
     {files?.map((f,i)=><div className="flex flex-wrap justify-between gap-1" key={i}><span className="break-all">{f.name}</span><span className="text-xs text-text-secondary">{f.format}</span></div>)}
    </div>
    {costIssues.length>0&&<div className="rounded-lg border border-border p-3 space-y-2">
     <p>Have a matching Trades export? Add it here to use reported costs and infer missing rates.</p>
     <p className="text-xs text-text-secondary">Select only Trades exports from <strong>{account.trim()}</strong>. Trades files do not identify the account.</p>
     <button type="button" className={button} disabled={busy||invalidRate} onClick={()=>tradesPicker.current?.click()}>Add Trades CSV</button>
     <input ref={tradesPicker} aria-label="Add Trades CSV" type="file" accept=".csv,text/csv" multiple hidden onChange={e=>{const additions=Array.from(e.target.files);e.target.value='';if(additions.length)void check(feeMode,costs,additions);}}/>
     {invalidRate&&<p className="text-xs text-warning">Correct or clear invalid rates before continuing.</p>}
    </div>}
    {feeQuestion&&<div className="space-y-2"><label className="block">Trades fee interpretation<select className={field} value={feeMode} disabled={busy} onChange={e=>setFeeMode(e.target.value)}>
     <option value="unknown">Choose how fees are reported</option><option value="inclusive">Fees already include commissions</option><option value="separate">Fees and commissions are separate</option></select></label>
     <p className="text-xs text-text-secondary">Compare the Fees and Commissions columns with the total charged on your Topstep statement. RR needs to know whether adding them would count commissions twice.</p></div>}
    {!feeQuestion&&costMarkets.length>0&&<div className="space-y-3"><p className="text-text-secondary">Or enter the missing historical cost rates per contract, per side (USD). Use 0 only when the real cost was zero.</p>
     {costMarkets.map(m=>{
      const r=rates.get(m.key),manual=costs[m.key]??{};
      const update=(k,v)=>updateCost(m.key,k,v);
      return <div key={m.key} className="rounded-lg border border-border p-3 space-y-2"><strong>{m.market}</strong><span className="ml-2 text-xs text-text-secondary">{m.contracts.join(', ')}</span>
       <div className="grid grid-cols-2 gap-2">
        <label>Fees / side<input type="number" min="0" step="0.01" className={field} disabled={busy} value={manual.fee??r.fee.value??''} placeholder="Unknown" onChange={e=>update('fee',e.target.value)}/></label>
        <label>Commission / side<input type="number" min="0" step="0.01" className={field} disabled={busy} value={manual.commission??r.commission.value??''} placeholder="Unknown" onChange={e=>update('commission',e.target.value)}/></label>
       </div></div>;
     })}
    </div>}
    {result?.issues.filter(i=>/fee breakdown|missing orders costs|orders trading costs unavailable/i.test(i.reason)).map((i,n)=><p key={n} className="text-xs text-warning">{i.contract}: {i.reason}</p>)}
   </>}
   {step==='review'&&result&&<>
    <h4 className="font-semibold">Review import into {result.display}</h4>
    <p className="text-text-secondary">{result.accountId?'Linked Topstep account #'+result.accountId:'CSV-only journal'}</p>
    <div className="grid grid-cols-2 gap-2">
     <div className="rounded-lg bg-bg-input p-3"><p className="text-lg font-semibold">{result.added}</p><p className="text-xs text-text-secondary">New positions</p></div>
     <div className="rounded-lg bg-bg-input p-3"><p className="text-lg font-semibold">{result.matched}</p><p className="text-xs text-text-secondary">Matched with API</p></div>
    </div>
    <p>{result.positions} CSV-supported positions · Net P/L ${money(result.net)}</p>
    <p className="text-xs text-text-secondary">{result.reported} with reported costs · {result.estimated} with estimated costs</p>
    {result.settings.feeMode!=='unknown'&&<p className="text-xs text-text-secondary">{result.settings.feeMode==='inclusive'?'Reported fees include commissions.':'Reported fees and commissions are separate.'}</p>}
    <div className="rounded-lg border border-border p-3 space-y-1">{result.fileResults?.map((f,i)=><div key={i} className="flex flex-wrap justify-between gap-1"><span className="break-all">{f.filename}</span><span>{f.sourceRows} rows · {f.status==='new'?'New file':'Already saved'}</span></div>)}</div>
    {prepared?.omitted.length>0&&<p className="text-warning">Not included: {prepared.omitted.join(', ')}</p>}
    {!!(result.issues.length||result.warnings.length)&&<div role="alert" className="text-warning space-y-1">{result.issues.map((i,n)=><p key={n}>{i.contract}: {i.reason} ({i.count}) — {i.action}</p>)}{result.warnings.map((w,n)=><p key={n}>{w}</p>)}</div>}
    {!result.positions&&<p role="alert" className="text-warning">No complete positions can be saved. Choose a corrected or more complete export.</p>}
   </>}
   {error&&<p role="alert" className="text-warning">{error}</p>}
   {notice&&<p role="status" className="text-text-secondary">{notice}</p>}
   {busy&&<p role="status">Checking or saving the import…</p>}
   <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-border">
    <button type="button" className={button} onClick={onCancel} disabled={busy}>Cancel</button>
    <div className="flex gap-2">
     {step!=='account'&&<button type="button" className={button} disabled={busy} onClick={back}>Back</button>}
     {step==='account'&&<button type="button" className={primary} disabled={busy||!files||!validName||savedAccount} onClick={()=>check()}>Continue</button>}
     {step==='costs'&&<button type="button" className={primary} disabled={busy||(feeQuestion?feeMode==='unknown':missingRate||invalidRate)} onClick={()=>check()}>Continue</button>}
     {step==='review'&&(result?<button type="button" className={primary} disabled={busy||!result.positions||savedAccount} onClick={save}>Create account &amp; import</button>:<button type="button" className={primary} disabled={busy||savedAccount} onClick={()=>check()}>Retry preview</button>)}
    </div>
   </div>
  </div>
 </AppModal>;
}
module.exports=TopstepNewAccountWizard;
