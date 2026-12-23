const React=require('react');
function AccessResult({label,result}){
 const reached=result?.state==='reachable';
 const missing=result?.state==='not-configured'||result?.state==='unsupported';
 const warning=reached&&(result.csvCount===0||result.excluded>0||result.samples.some(s=>!s.readable));
 return <div className="min-w-0 space-y-1">
  <p className="text-sm font-medium">{label}</p>
  {!result?<p className="text-xs text-text-secondary">Checking…</p>:reached?<>
   <p className={'text-xs '+(warning?'text-warning':'text-positive')}>Folder reachable · {result.csvCount===0?'No CSV files found':result.csvCount+' CSV '+(result.csvCount===1?'file found':'files found')}</p>
   {result.samples.length>0&&<ul className="text-xs space-y-1" aria-label={label+' sample files'}>
    {result.samples.map(s=><li key={s.name} className="flex justify-between gap-2"><span className="break-all">{s.name}</span><span className={s.readable?'shrink-0 text-positive':'shrink-0 text-warning'}>{s.readable?'Readable':'Could not read'}</span></li>)}
   </ul>}
   {result.excluded>0&&<p className="text-xs text-warning">{result.excluded} {result.excluded===1?'file is':'files are'} unavailable, empty or unsuitable for import.</p>}
   {result.csvCount===0&&<p className="text-xs text-text-secondary">Check that your exports are in this folder.</p>}
  </>:<p className={'text-xs '+(missing?'text-text-secondary':'text-warning')}>{result.message}</p>}
 </div>;
}
module.exports=AccessResult;
