const React=require('react');
// Close all in the corner of the order ticket: the first press arms it for a
// few seconds, the second closes everything.
function CloseAllButton({onCloseAll,disabled=false}){
 const [armed,setArmed]=React.useState(false),[busy,setBusy]=React.useState(false),mounted=React.useRef(true);
 React.useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 React.useEffect(()=>{if(!armed)return;const t=setTimeout(()=>setArmed(false),4000);return()=>clearTimeout(t);},[armed]);
 const press=async()=>{
  if(!armed){setArmed(true);return;}
  setArmed(false);setBusy(true);
  try{await onCloseAll();}finally{if(mounted.current)setBusy(false);}
 };
 return <button type="button" className={'shrink-0 text-[11px] '+(armed?'text-warning font-semibold':'text-text-secondary hover:text-text-primary')+' disabled:opacity-40'} disabled={disabled||busy} onClick={()=>void press()}>{busy?'Closing all…':armed?'Tap again to close all':'Close all'}</button>;
}
module.exports=CloseAllButton;
