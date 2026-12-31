const React=require('react');
const {useState}=React;
const {AppModal}=require('./AppModal');
const {sessionIndicatorDetails}=require('../../utils/liveSessionIndicators');
const colors={open:'text-positive',warning:'text-warning',closed:'text-negative'};
function SessionIcon({kind,state}){
 return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={'shrink-0 '+colors[state]}>
  {kind==='exchange'?<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>:<><path d="M4 7h16l-4-4M20 17H4l4 4"/><path d="m20 7-4 4M4 17l4-4"/></>}
 </svg>;
}
function LiveSessionIndicators({rows,mobile=false,hideDates=false}){
 const [selected,setSelected]=useState(null),detail=rows.find(row=>row.kind===selected);
 return <>
  <span data-rr-session-indicators className="inline-flex items-center gap-2 shrink-0 whitespace-nowrap">
   {rows.map(row=><button key={row.kind} type="button" data-rr-session={row.kind} data-state={row.state} aria-label={sessionIndicatorDetails(row,hideDates)} title={mobile?undefined:sessionIndicatorDetails(row,hideDates)} aria-haspopup="dialog" onClick={()=>setSelected(row.kind)} className="inline-flex items-center gap-1 text-xs tabular-nums whitespace-nowrap focus-visible:outline focus-visible:outline-1">
    <SessionIcon kind={row.kind} state={row.state}/><span>{row.countdown}</span>
   </button>)}
  </span>
  {detail&&<AppModal title={detail.kind==='exchange'?'Exchange session':'Provider trading session'} onCancel={()=>setSelected(null)} dismissOnBackdrop>
   <p className="text-sm text-text-secondary">{sessionIndicatorDetails(detail,hideDates)}.</p>
   <p className="mt-2 text-xs text-text-secondary">Regular session schedule only; holidays, special sessions and account restrictions may differ. This is not execution authorization.</p>
   <div className="flex justify-end mt-4"><button type="button" autoFocus className="rounded-lg border border-border bg-bg-input px-4 py-2 text-sm text-text-primary" onClick={()=>setSelected(null)}>Close</button></div>
  </AppModal>}
 </>;
}
module.exports=LiveSessionIndicators;
