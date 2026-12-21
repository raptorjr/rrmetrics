const React=require('react');
const InfoTooltip=require('../shared/InfoTooltip');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
function TopstepBackgroundFolder({watch,loading,busy,error,onEnable,onReview,onIgnore,onRetry}){
 const pending=watch?.pending??[],reviewable=pending.filter(p=>p.reviewable);
 return <div className="border-t border-border pt-3 space-y-2" aria-label="Background import folder">
  <div className="flex items-center gap-2">
   <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-accent" checked={watch?.enabled===true} disabled={loading||busy} onChange={e=>onEnable(e.target.checked)}/><span>Enable background imports</span></label>
   <InfoTooltip label="About background imports" text="RR monitors an account-specific folder accessible to its server even when the browser is closed. On a local installation this is on the PC; in Docker use the corresponding mounted folder. Complete files import automatically. Use only exports for this account; Trades does not identify its account. RR never changes the original files."/>
  </div>
  {watch&&<p className="text-xs text-text-secondary break-all" title={watch.folder}>Folder: {watch.folder}</p>}
  {loading&&<p role="status" className="text-xs text-text-secondary">Checking background imports…</p>}
  {watch?.error&&<p role="alert" className="text-xs text-warning">{watch.error}</p>}
  {error&&<p role="alert" className="text-xs text-warning">{error} <button type="button" className="underline" disabled={busy} onClick={onRetry}>Retry</button></p>}
  {pending.length>0&&<div className="space-y-2">
   <div className="flex items-center justify-between gap-2">
    <h4 className="text-sm font-medium">Pending files ({pending.length})</h4>
    {reviewable.length>1&&<button type="button" className={button+' text-xs !py-1.5'} disabled={busy} onClick={()=>onReview(reviewable.map(p=>p.digest))}>Review files</button>}
   </div>
   <div className="max-h-48 overflow-y-auto divide-y divide-border">
    {pending.map(p=><div key={p.digest} className="py-2 space-y-1 text-xs">
     <strong className="block break-all">{p.filename}</strong>
     <p className="text-text-secondary">{p.message||'Waiting for import'}</p>
     <div className="flex justify-end gap-2">
      {p.reviewable&&<button type="button" aria-label={'Review '+p.filename} className={button+' !py-1 !px-2 text-xs'} disabled={busy} onClick={()=>onReview([p.digest])}>Review</button>}
      <button type="button" aria-label={'Ignore '+p.filename} className={button+' !py-1 !px-2 text-xs'} disabled={busy} onClick={()=>onIgnore(p)}>Ignore</button>
     </div>
    </div>)}
   </div>
  </div>}
 </div>;
}
module.exports=TopstepBackgroundFolder;
