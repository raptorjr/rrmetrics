const React=require('react');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
function TopstepBackgroundFolder({watch,busy,onReview,onIgnore}){
 const pending=watch?.pending??[],reviewable=pending.filter(p=>p.reviewable);
 if(!pending.length)return null;
 return <div className="border-t border-border pt-3 space-y-2" aria-label="Pending background import files">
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
