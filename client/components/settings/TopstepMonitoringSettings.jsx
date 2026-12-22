const React=require('react');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
function TopstepMonitoringSettings({watch,local,disabled,loading,error,onRetry,onMode,onChoose}){
 const mode=watch?.mode==='browser'?'browser':'manual',working=disabled||loading;
 return <div className="space-y-3" aria-label="Import method settings">
  <div role="radiogroup" aria-label="Import method" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
   {[['manual','Manual import','Select or drop CSV files on the account tile.'],['browser','Browser import','Automatically import from a folder when RR is open.']].map(([value,label,description])=>
    <label key={value} className={'flex items-start gap-2 p-3 rounded-lg border cursor-pointer '+(mode===value?'border-accent bg-bg-input':'border-border')+(working?' opacity-60':'')}>
     <input type="radio" name="csv-import-method" value={value} checked={mode===value} disabled={working} onChange={()=>onMode(value)} className="accent-accent mt-1" aria-label={label}/>
     <span className="min-w-0"><strong className="block text-sm">{label}</strong><span className="block text-xs text-text-secondary mt-1">{description}</span></span>
    </label>)}
  </div>
  {loading&&<p role="status" className="text-xs text-text-secondary">Loading import settings…</p>}
  {error&&<p role="alert" className="text-xs text-warning">{error} <button type="button" className="underline" disabled={working} onClick={onRetry}>Retry</button></p>}
  {mode==='browser'&&<div className="flex flex-wrap items-center gap-2">
   <button type="button" disabled={working} className={button} onClick={onChoose}>{local?.name?'Change folder':'Choose folder'}</button>
   {local?.name&&<span className="text-sm break-all">{local.name} · Read only</span>}
   {local?.error&&<p role="alert" className="w-full text-xs text-warning">{local.error}</p>}
  </div>}
 </div>;
}
module.exports=TopstepMonitoringSettings;
