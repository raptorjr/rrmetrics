const React=require('react');
const {useState,useEffect}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('../shared/AppModal');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';
async function request(url,options){
 const response=await authFetch(url,{cache:'no-store',...options});
 const body=await response.json();
 if(!response.ok)throw Error(body.error||'CSV test journal request failed.');
 return body;
}
function CsvTestJournalPanel({snapshot,config,configure,triggerReload}){
 const [accounts,setAccounts]=useState([]),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[report,setReport]=useState(null);
 const askConfirm=useConfirm();
 const sourceAccounts=[...new Set(snapshot.records.map(r=>r.account))].sort();
 const target=sourceAccounts.length===1?sourceAccounts[0]:sourceAccounts.includes(selected)?selected:'';
 const load=async()=>{const body=await request('/api/csv-test/accounts');setAccounts(body.accounts||[]);};
 useEffect(()=>{load().catch(e=>setError(e.message));},[]);
 const save=async()=>{
  if(!target||busy)return;
  const saved=accounts.find(a=>a.sourceAccount===target);
  if(!await askConfirm({title:'Save CSV test journal?',message:'Save the staged records for '+target+' into its separate CSV TEST account. This rebuilds only that account; existing broker imports are not changed. Test trades are excluded from the default All Accounts scope.',confirmLabel:'Save test account'}))return;
  setBusy(true);setNotice('');setError('');setReport(null);
  try{
   const body=await request('/api/csv-test/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sourceAccount:target,feeMode:config.feeMode==='unknown'&&saved?saved.feeMode:config.feeMode,costs:config.costs,records:snapshot.records.filter(r=>r.account===target)})});
   setReport(body);setNotice(body.name+' · '+body.tradeCount+' journal positions · '+body.added+' new source records · '+body.duplicates+' duplicates.');
   triggerReload?.();await load();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const remove=async a=>{
  if(busy||!await askConfirm({title:'Delete CSV test account?',message:'Delete '+a.name+' and its saved CSV records and journal trades? Source CSV files and regular accounts remain unchanged.',danger:true,confirmLabel:'Delete test account'}))return;
  setBusy(true);setError('');setNotice('');setReport(null);
  try{await request('/api/csv-test/accounts/'+encodeURIComponent(a.id),{method:'DELETE'});triggerReload?.();await load();setNotice('Test account deleted. Browser staging is unchanged.');}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const audit=async a=>{
  if(busy)return;
  setBusy(true);setError('');
  try{
   const data=await request('/api/csv-test/accounts/'+encodeURIComponent(a.id)+'/audit');
   const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
   const link=document.createElement('a');link.href=url;link.download='rr-csv-test-audit-'+a.id+'.json';link.click();URL.revokeObjectURL(url);
  }catch(e){setError(e.message);}finally{setBusy(false);}
 };
 return <section className="rounded-xl border border-border bg-bg-surface p-5 space-y-3">
  <h3 className="font-semibold">Persistent CSV test accounts</h3>
  <p className="text-xs text-text-secondary">Save staged records explicitly to a separate test account in the journal. New and overlapping exports are reconciled against previously saved source records. Select CSV Test Accounts in the sidebar (deselect regular accounts to test separately). Default All Accounts excludes these test accounts. Review missing costs and conflicting history before relying on totals.</p>
  <div className="flex flex-wrap items-end gap-2"><label className="block text-sm flex-1">Source account<select className={field} value={target} onChange={e=>setSelected(e.target.value)} disabled={sourceAccounts.length<=1||busy}><option value="">Select staged account</option>{sourceAccounts.map(a=><option key={a} value={a}>{a}</option>)}</select></label><button type="button" className={button} disabled={busy||!target} onClick={save}>Save to test journal</button></div>
  {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
  {notice&&<p role="status" className="text-sm text-positive">{notice}</p>}
  {report?.issues?.length>0&&<div className="rounded-lg border border-warning/40 p-3 space-y-1"><h4 className="text-sm font-medium text-warning">Import review required</h4>{report.issues.map((issue,i)=><p key={i} className="text-xs text-warning">{issue.contract} · {issue.reason} ({issue.count}){issue.action?' — '+issue.action:''}</p>)}</div>}
  {!accounts.length&&<p className="text-xs text-text-secondary">No persistent test accounts yet.</p>}
  {accounts.map(a=><div key={a.id} className="rounded-lg border border-border p-3 space-y-2">
   <div className="flex flex-wrap justify-between gap-2"><strong className="text-sm break-all">{a.name}</strong><span className="text-xs text-text-secondary">{a.tradeCount} positions · {a.sourceRecords} source rows</span></div>
   <p className="text-xs text-text-secondary">Last saved: {formatDateTimeEST(a.updatedAt)}</p>
   <div className="flex flex-wrap gap-2">
    <button type="button" className={button} disabled={busy} onClick={()=>{configure({costs:{...config.costs,...a.costs},feeMode:a.feeMode});setNotice('Loaded saved fee settings for '+a.name+'.');}}>Load saved cost settings</button>
    <button type="button" className={button} disabled={busy} onClick={()=>audit(a)}>Export audit data</button>
    <button type="button" className={button+' text-negative'} disabled={busy} onClick={()=>remove(a)}>Delete test account</button>
   </div>
  </div>)}
 </section>;
}
module.exports=CsvTestJournalPanel;
