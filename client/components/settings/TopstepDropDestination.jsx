const React=require('react');
const {useEffect,useMemo,useRef,useState}=React;
const {AppModal}=require('../shared/AppModal');
const {inspectGenericFile}=require('../../utils/genericCsvPreview');
const {inspectTopstepFiles,dropDestinations,filesForDropDestination}=require('../../utils/topstepCsvFileInspection');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
const primary='px-4 py-2 rounded-lg bg-accent text-accent-text font-semibold text-sm disabled:opacity-40';
const field='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary';

// The workspace drop has no implied destination. Read-only inspection runs
// before touching any selected account, staging, folder or server preview.
function TopstepDropDestination({files,prefs,busy,onCancel,onRoute,onGeneric,onReport}){
 const [inspection,setInspection]=useState(null),[error,setError]=useState(''),[choice,setChoice]=useState(''),[genericCandidate,setGenericCandidate]=useState(false);
 const routed=useRef(false);
 useEffect(()=>{
  let active=true;
  inspectTopstepFiles(files).then(result=>{
   if(!active)return;
   // Only keep routing metadata here, not a second copy of file bytes.
   setInspection(result.map(({name,format,accounts})=>({name,format,accounts})));
  }).catch(async e=>{
   if(!active)return;
   // Only offer explicit mapping for one structurally valid non-Topstep CSV.
   // Never repurpose a malformed recognized Topstep export or mixed batch.
   if(files.length===1){
    try{
     const table=await inspectGenericFile(files[0]);
     if(active&&table.report){onReport(files);return;}
     if(onGeneric){if(active)setGenericCandidate(true);return;}
    }catch{/* preserve Topstep routing error */}
   }
   if(active)setError(e.message||'Could not read these CSV files.');
  });
  return()=>{active=false;};
 },[files]);
 const plan=useMemo(()=>inspection?dropDestinations(inspection,prefs.accounts.map(a=>a.name)):null,[inspection,prefs.accounts]);
 const selected=plan?.options.find(a=>a.key===choice)??(plan?.detected.length===1?plan.options[0]:null);
 const route=target=>{
  if(!target||routed.current||busy)return;
  routed.current=true;
  try{onRoute(target.name,filesForDropDestination(files,inspection,target.name));}
  catch(e){setError(e.message||'Could not route these files.');}
 };
 useEffect(()=>{if(plan?.automatic&&!busy)route(plan.automatic);},[plan,busy,onRoute]);
 return <AppModal title="Import dropped CSV files" wide onCancel={onCancel}>
  <div className="space-y-3 text-sm">
   {!inspection&&!error&&!genericCandidate&&<p role="status">Identifying CSV files…</p>}
   {genericCandidate&&<p>This file is not a recognized TopstepX export. Map its columns to preview completed trades as a generic CSV.</p>}
   {error&&<p role="alert" className="text-warning">{error} Your current account and preview are unchanged.</p>}
   {plan&&!plan.automatic&&<>
    <div className="text-text-secondary max-h-32 overflow-auto space-y-1">
     {inspection.map((f,i)=><div key={i} className="flex flex-wrap gap-x-3 justify-between"><span className="break-all">{f.name}</span><span>{f.format}</span></div>)}
    </div>
    <label className="block">Destination account<select className={field} value={selected?.key??''} disabled={busy} onChange={e=>setChoice(e.target.value)}>
     <option value="">Choose account</option>
     {plan.options.map(a=><option key={a.key} value={a.key}>{a.name===null?'New CSV account':a.name+(a.saved?'':' (new CSV account)')}</option>)}
    </select></label>
    {plan.hasTrades&&<p role="alert" className="text-warning">Trades exports do not identify the account. Continue only if every dropped Trades file belongs to the selected account.</p>}
    {plan.detected.length>1&&<p className="text-text-secondary">Orders contain multiple accounts. Only the selected account will be imported. Drop remaining accounts separately.</p>}
   </>}
   {plan?.automatic&&<p role="status">Opening the import…</p>}
   <div className="flex justify-end gap-2">
    <button type="button" className={button} onClick={onCancel}>Cancel</button>
    {plan&&!plan.automatic&&<button type="button" className={primary} disabled={!selected||busy||!!error} onClick={()=>route(selected)}>Continue</button>}
    {genericCandidate&&<button type="button" className={primary} disabled={busy} onClick={()=>onGeneric(files)}>Map generic CSV</button>}
   </div>
  </div>
 </AppModal>;
}
module.exports=TopstepDropDestination;
