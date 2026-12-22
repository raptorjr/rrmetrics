const React=require('react');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
function TopstepMonitoringSettings({watch,local,disabled,loading,error,onRetry,onMode,onChoose}){
 const enabled=watch?.mode==='browser',working=disabled||loading;
 return <div className="space-y-3" aria-label="Automatic browser import settings">
  <label className="flex items-center gap-2 text-sm">
   <input type="checkbox" className="accent-accent" checked={enabled} disabled={working} onChange={e=>onMode(e.target.checked?'browser':'manual')}/>
   <span>Enable automatic browser import</span>
  </label>
  {loading&&<p role="status" className="text-xs text-text-secondary">Loading import settings…</p>}
  {error&&<p role="alert" className="text-xs text-warning">{error} <button type="button" className="underline" disabled={working} onClick={onRetry}>Retry</button></p>}
  {enabled&&<div className="flex flex-wrap items-center gap-2">
   <button type="button" disabled={working} className={button} onClick={onChoose}>{local?.name?'Change folder':'Choose folder'}</button>
   {local?.name&&<span className="text-sm break-all">{local.name} · Read only</span>}
   {local?.error&&<p role="alert" className="w-full text-xs text-warning">{local.error}</p>}
  </div>}
 </div>;
}
module.exports=TopstepMonitoringSettings;
