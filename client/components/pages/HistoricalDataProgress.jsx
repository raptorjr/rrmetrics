const {familySymbol}=require('../../utils/marketSymbols');
const React=require('react');
const {archiveDiscoveryLabel,archiveCollectionLabel,archiveSearchPercent,archiveDate}=require('../../utils/liveArchiveProgress');
function Progress({label,value,description}){
 return <div className="space-y-1"><div className="flex items-baseline justify-between gap-2"><span>{label}</span><span className="text-text-secondary tabular-nums text-right">{description}</span></div>{value!==null&&<div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-1.5 bg-bg-input rounded-full overflow-hidden"><div className="h-full bg-positive rounded-full transition-[width]" style={{width:value+'%'}}/></div>}</div>;
}
function HistoricalDataProgress({progress,error,busy,onToggle,onPreview}){
 const markets=progress?.markets??[],finished=markets.filter(m=>m.discovery.stage==='complete').length;
 return <details className="text-xs text-text-secondary border-t border-border pt-2">
 <summary className="cursor-pointer text-text-primary font-medium">History collection{progress?.marketCount>0?' · '+finished+'/'+progress.marketCount+' searches finished':''}</summary>
 <div className="mt-2 space-y-2">
 {!progress?<p>{error||'Reading collection progress…'}</p>:<>
 <div className="flex items-center justify-between gap-2"><span className="font-medium text-text-primary">{progress.collectionEnabled?'Background collection enabled':'Background collection paused'}</span><button type="button" className="underline disabled:opacity-40" disabled={busy} onClick={()=>onToggle(!progress.collectionEnabled)}>{progress.collectionEnabled?'Pause collection':'Resume collection'}</button></div>
 <p>Selected markets are collected on the server, even when the browser is closed. An authorized provider session is required.</p>
 {!markets.length&&<p>No markets enrolled yet. Open a market chart to start collection.</p>}
 {markets.map(m=><div key={m.marketKey} className="rounded-md border border-border px-2.5 py-2 space-y-2">
 <div className="flex justify-between items-baseline gap-2"><strong className="text-sm text-text-primary">{familySymbol(m.marketKey)}</strong><span>{m.name||m.contractId}</span></div>
 <Progress label="Contract discovery" value={m.discovery.stage==='complete'?100:m.discovery.stage==='queued'?null:Math.round(100*m.discovery.checked/m.discovery.total)} description={archiveDiscoveryLabel(m.discovery,progress.collectionEnabled)}/>
 <Progress label="Minute history" value={m.minute.done?null:archiveSearchPercent(m.minute)} description={m.minute.done?'Search finished':Math.floor(m.minute.searchedMs/86400000)+' days searched'}/>
 <Progress label="Hourly history" value={m.hourly.stage==='searching'?archiveSearchPercent(m.hourly):null} description={m.hourly.stage==='complete'?'Search finished':m.hourly.stage==='not-available'?'No search planned':m.hourly.stage==='searching'?archiveSearchPercent(m.hourly)+'% searched':m.discovery.stage==='complete'?'Queued':'After discovery'}/>
 {m.previousMinutes&&<Progress label="Previous delivery minutes" value={m.previousMinutes.stage==='searching'?archiveSearchPercent(m.previousMinutes):null} description={m.previousMinutes.stage==='complete'?'Search finished':m.previousMinutes.stage==='not-available'?'No additional search planned':m.previousMinutes.stage==='searching'?Math.floor(m.previousMinutes.searchedMs/86400000)+' days searched':m.discovery.stage==='complete'?'Queued':'After discovery'}/>}
 {m.discovery.stage==='complete'&&m.discovery.candidateSegments>0&&<button type="button" className="underline text-text-primary" onClick={()=>onPreview(m)}>Preview continuous history</button>}
 <div className="border-t border-border pt-1.5 space-y-0.5"><p className="text-text-primary">{archiveCollectionLabel(m,progress.collectionEnabled)}</p>{m.collection.forwardUntil>0&&<p>Collected through (attempted): {archiveDate(m.collection.forwardUntil)}</p>}</div>
 </div>)}
 {progress.truncated&&<p>Showing the first 100 selected markets.</p>}
 <p>Search progress is not guaranteed data coverage. Completed discovery does not mean rollover prices are verified.</p>
 <p>{error?'Status refresh failed — showing last known progress.':'Updated '+archiveDate(progress.asOf)+' · refreshes automatically'}</p>
 </>}
 </div></details>;
}
module.exports=HistoricalDataProgress;
