const React=require('react');
const {useRef}=React;
const {resolveCostRates,configuredRate,costKey,rootFor}=require('../../utils/topstepCsvAdapter');
const InfoTooltip=require('../shared/InfoTooltip');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-4 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';

function importQuestions(report){
 const issues=report?.issues??[];
 return {fee:issues.some(i=>/fee interpretation|fee breakdown/i.test(i.reason)),
  costs:issues.filter(i=>/missing orders costs|orders trading costs unavailable/i.test(i.reason))};
}

// Only the server knows which historical positions lack costs after merging
// saved CSV and matching API evidence. Local markets explain the questions,
// including contracts present only in saved history, but never invent them.
function TopstepImportQuestions({account,report,records,files,draft,setDraft,busy,onContinue,onSupplement,error,notice}){
 const picker=useRef(null);
 const questions=importQuestions(report),effectiveMode=draft.feeMode==='unknown'?report.settings.feeMode:draft.feeMode;
 const scopedRecords=records.filter(r=>r.account===account);
 const rates=resolveCostRates(scopedRecords,{feeMode:effectiveMode,costs:draft.costs});
 const markets=new Map();
 for(const issue of questions.costs){
  const market=rootFor(issue.contract)??issue.contract,key=costKey(account,market);
  const m=markets.get(key)??{key,market,contracts:new Set()};
  m.contracts.add(issue.contract);markets.set(key,m);
 }
 const value=(m,k)=>draft.costs[m.key]?.[k]??rates.get(m.key)?.[k]?.value??report.settings.costs?.[m.key]?.[k]??'';
 const invalid=[...markets.values()].some(m=>['fee','commission'].some(k=>Object.hasOwn(draft.costs[m.key]??{},k)&&configuredRate(draft.costs[m.key][k])===null));
 const missing=[...markets.values()].some(m=>['fee','commission'].some(k=>configuredRate(value(m,k))===null));
 const change=(key,k,v)=>{
  const rate={...draft.costs[key]},costs={...draft.costs};
  // Clearing a draft rate allows reported evidence to fill it. Do not send
  // an explicit unknown override in the supplemental preview.
  if(v==='')delete rate[k];else rate[k]=v;
  if(Object.keys(rate).length)costs[key]=rate;else delete costs[key];
  setDraft({...draft,costs});
 };
 const otherIssues=report.issues.filter(i=>!questions.costs.includes(i)&&!/fee interpretation|fee breakdown/i.test(i.reason));
 return <section className="rounded-xl border border-border p-3 sm:p-4 space-y-3 text-sm">
  <div className="flex items-center gap-2"><h3 className="font-semibold">Trading costs needed</h3><InfoTooltip label="About trading costs" text="RR uses matching API costs, reported Trades costs and consistent historical rates when available. Orders-only rates are USD per contract per side. Enter 0 only when the actual cost was zero; reported Trades costs are not overwritten."/></div>
  {!!files.length&&<div className="rounded-lg border border-border p-3 space-y-1" aria-label="Files in this import">
   {files.filter(f=>f.accounts.includes(account)).map((f,i)=><div key={i} className="flex flex-wrap justify-between gap-1"><span className="break-all">{f.name}</span><span className="text-xs text-text-secondary">{f.format}</span></div>)}
  </div>}
  {questions.costs.length>0&&onSupplement&&<div className="space-y-2">
   <p>Add a matching Trades export from this account, or enter the missing rates below.</p>
   <button type="button" className={button} disabled={busy||invalid} onClick={()=>picker.current?.click()}>Add Trades CSV</button>
   <input ref={picker} type="file" aria-label="Add Trades CSV" hidden accept=".csv,text/csv" multiple onChange={e=>{const additions=Array.from(e.target.files);e.target.value='';if(additions.length&&!invalid)void onSupplement(additions,draft);}}/>
   <p className="text-xs text-text-secondary">Trades exports do not identify the account. Use only exports from this account.</p>
  </div>}
  {questions.costs.length>0&&!onSupplement&&<p>Enter the historical rates in USD per contract per side. Enter 0 only if that component was actually free.</p>}
  {questions.fee&&<div className="space-y-2">
   <div className="flex items-center gap-2"><label htmlFor="existing-import-fee-mode">Trades fee interpretation</label><InfoTooltip label="About Trades fee interpretation" text="Compare Fees and Commissions with the actual total charged on your Topstep statement. If fees already include commissions, adding them again would double-count commissions."/></div>
   <select id="existing-import-fee-mode" className={field} value={draft.feeMode} disabled={busy} onChange={e=>setDraft({...draft,feeMode:e.target.value})}><option value="unknown">Choose how fees are reported</option><option value="inclusive">Fees already include commissions</option><option value="separate">Fees and commissions are separate</option></select>
  </div>}
  {!questions.fee&&[...markets.values()].map(m=><div key={m.key} className="rounded-lg border border-border p-3 space-y-2">
   <div><strong>{m.market}</strong><span className="ml-2 text-xs text-text-secondary">{[...m.contracts].join(', ')}</span></div>
   <div className="grid grid-cols-2 gap-2">
    <label>Fees / side<input type="number" min="0" step="0.01" placeholder="Unknown" className={field} disabled={busy} value={value(m,'fee')} onChange={e=>change(m.key,'fee',e.target.value)}/></label>
    <label>Commission / side<input type="number" min="0" step="0.01" placeholder="Unknown" className={field} disabled={busy} value={value(m,'commission')} onChange={e=>change(m.key,'commission',e.target.value)}/></label>
   </div>
  </div>)}
  {report.issues.filter(i=>questions.costs.includes(i)||/fee breakdown/i.test(i.reason)).map((i,n)=><p key={n} className="text-xs text-warning">{i.contract}: {i.reason}</p>)}
  {otherIssues.length+report.warnings.length>0&&<div role="alert" className="space-y-1 text-warning">{otherIssues.map((i,n)=><p key={n}>{i.contract}: {i.reason} — {i.action}</p>)}{report.warnings.map((w,n)=><p key={n}>{w}</p>)}</div>}
  {error&&<p role="alert" className="text-warning">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {busy&&<p role="status">{onSupplement?'Checking or adding Trades files…':'Checking journal impact…'}</p>}
  <div className="flex justify-end"><button type="button" className={primary} disabled={busy||invalid||(questions.fee?draft.feeMode==='unknown':missing)} onClick={()=>onContinue(draft)}>{onSupplement?'Continue':'Review removal'}</button></div>
 </section>;
}
module.exports={TopstepImportQuestions,importQuestions};
