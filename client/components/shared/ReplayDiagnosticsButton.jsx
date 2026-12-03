const React=require('react');
const {useState,useRef}=React;
const {AppModal}=require('./AppModal');
// Clipboard API is not guaranteed on self-hosted HTTP. A user-selectable
// fallback also works in fullscreen and never resets the rolling trace.
function ReplayDiagnosticsButton({getReport}){
 const [copied,setCopied]=useState(false),[fallback,setFallback]=useState(null),field=useRef(null);
 const copy=async()=>{
  const text=JSON.stringify(getReport(),null,2);
  setCopied(false);
  try{
   if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');
   await navigator.clipboard.writeText(text);setCopied(true);return;
  }catch{}
  const area=document.createElement('textarea'),parent=document.fullscreenElement||document.body,previous=document.activeElement;
  area.value=text;area.readOnly=true;Object.assign(area.style,{position:'fixed',left:'0',top:'0',opacity:'0',width:'1px',height:'1px'});
  parent.appendChild(area);
  let ok=false;
  try{area.focus();area.select();ok=document.execCommand('copy');}catch{}finally{area.remove();if(previous?.isConnected)previous.focus?.();}
  if(ok)setCopied(true);else setFallback(text);
 };
 return <>
  <button type="button" onClick={copy} className="shrink-0 rounded-lg border border-border bg-bg-input px-2 py-1.5 text-xs whitespace-nowrap" title="Copy recent simulated chart actions and validation results. Stored only in this workspace's memory." aria-label="Copy debug log">{copied?'Debug copied':'Copy debug log'}</button>
  {fallback!==null&&<AppModal title="Copy replay debug log" wide onCancel={()=>setFallback(null)}>
   <p className="mb-2 text-sm text-text-secondary">Clipboard access was unavailable. Select and copy the report below, then paste it into the development chat. It contains simulated prices, orders and historical timestamps.</p>
   <textarea ref={field} readOnly value={fallback} className="w-full h-64 bg-bg-input border border-border rounded p-2 text-xs font-mono" aria-label="Replay debug report" onFocus={e=>e.target.select()}/>
   <div className="flex justify-end gap-2 mt-3"><button type="button" className="rounded border border-border px-3 py-2 text-sm" onClick={()=>{field.current?.focus();field.current?.select();}}>Select all</button><button type="button" className="rounded border border-border px-3 py-2 text-sm" onClick={()=>setFallback(null)}>Close</button></div>
  </AppModal>}
 </>;
}
module.exports=ReplayDiagnosticsButton;
