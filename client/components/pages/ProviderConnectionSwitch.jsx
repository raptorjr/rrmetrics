const React=require('react');
// Checked means a requested connection, not confirmed market freshness.
function ProviderConnectionSwitch({label,active,status,onToggle}){
 const pending=React.useRef(false);
 const [busy,setBusy]=React.useState(false),[error,setError]=React.useState(false);
 const mounted=React.useRef(true);
 React.useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 async function toggle(){
  if(pending.current)return;
  pending.current=true;setBusy(true);setError(false);
  try{await onToggle(!active);}
  catch{if(mounted.current)setError(true);}
  finally{pending.current=false;if(mounted.current)setBusy(false);}
 }
 return <div>
  <div className="flex items-center justify-between gap-3">
   <div className="min-w-0">
    <strong className="block text-sm truncate" title={label}>{label}</strong>
    <span className={'block text-xs '+(status==='Connected'?'text-positive':active?'text-warning':'text-text-secondary')}>{status}</span>
   </div>
   <button type="button" role="switch" aria-label={'Connect '+label} aria-checked={active} disabled={busy} onClick={toggle}
    title={active?'Disconnect '+label:'Connect '+label}
    className={'relative shrink-0 w-11 h-6 rounded-full border border-border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 '+(active?'bg-accent':'bg-bg-input')}>
    <span aria-hidden="true" className={'absolute top-[3px] left-[3px] w-4 h-4 rounded-full transition-transform '+(active?'translate-x-5 bg-accent-text':'bg-text-secondary')}/>
   </button>
  </div>
  {error&&<p role="alert" className="text-xs text-warning">Could not change connection. Retry.</p>}
 </div>;
}
module.exports=ProviderConnectionSwitch;
