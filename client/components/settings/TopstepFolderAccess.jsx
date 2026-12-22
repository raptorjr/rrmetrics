const React=require('react');
const {useEffect,useRef,useState}=React;
const InfoTooltip=require('../shared/InfoTooltip');
const {testDeviceCsvFolder}=require('../../utils/csvFolderAccess');
const button='px-3 py-2 rounded-lg border border-border bg-bg-input text-text-primary text-sm disabled:opacity-40';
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
// A check is transient and belongs to this account and these exact handles.
// No folder tests at page load and no use of a previous account's result.
function TopstepFolderAccess({profile,account,directory,serverFolder,disabled,testServer}){
 const [results,setResults]=useState(null),[busy,setBusy]=useState(false),generation=useRef(0);
 useEffect(()=>{
  generation.current++;setResults(null);setBusy(false);
  return()=>{generation.current++;};
 },[profile,account,directory,serverFolder]);
 const run=async()=>{
  const request=++generation.current;setBusy(true);setResults({browser:null,server:null});
  const publish=(side,result)=>{if(request===generation.current)setResults(old=>({...old,[side]:result}));};
  await Promise.all([
   testDeviceCsvFolder(directory,typeof window.showDirectoryPicker==='function').then(result=>publish('browser',result)),
   testServer().then(result=>{
    if(result?.profile!==profile||result.account!==account||!['reachable','not-configured','unavailable'].includes(result.state)||
       (result.state==='reachable'&&(!Number.isInteger(result.csvCount)||!Number.isInteger(result.excluded)||!Array.isArray(result.samples))))
     throw Error('Folder check changed. Try again.');
    publish('server',result);
   }).catch(()=>publish('server',{state:'unavailable',message:'Could not check the RR backend folder. Check the connection and retry.'}))
  ]);
  if(request===generation.current)setBusy(false);
 };
 return <div className="border-t border-border pt-3 space-y-2">
  <div className="flex items-center gap-2">
   <button type="button" className={button} disabled={disabled||busy} onClick={()=>void run()}>{busy?'Testing folder access…':'Test folder access'}</button>
   <InfoTooltip label="About folder access test" text="Checks the browser and RR backend independently without importing or changing files. Lists up to three recent CSV files and tests reading one byte from each. If you expect both to use the same folder, check that an export you recognize appears in both results. Folder access and matching names alone cannot prove the same physical location or that an export is valid."/>
  </div>
  {results&&<div className="rounded-lg bg-bg-input p-3 space-y-3" role="status" aria-label="Folder access results">
   <AccessResult label="This browser" result={results.browser}/>
   <div className="border-t border-border pt-3"><AccessResult label="RR backend" result={results.server}/></div>
  </div>}
 </div>;
}
module.exports=TopstepFolderAccess;
