const React=require('react');
const {useState}=React;
const {inactivityChoices,inactivityStatusText,inactivityUrgent,watchedAccounts,inactivityRule,parseInactivity}=require('../../utils/inactivityView');
const {providerLabel}=require('../../utils/providerLabel');
const {BROKER_CONFIGS}=require('../../hooks/useBrokerConnection');
// A CSV account without a named provider is just a CSV import.
const provider=p=>['generic','generic-csv'].includes(p)?'CSV import':providerLabel(p,BROKER_CONFIGS);
const InfoTooltip=require('./InfoTooltip');
const button='rounded-md border border-border bg-bg-input px-3 py-1.5 text-sm disabled:opacity-40';
const icon='shrink-0 p-1.5 rounded hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-40';
const input='block w-full rounded-md border border-border bg-bg-input p-2 text-sm text-text-primary';
const label='block space-y-1 text-xs text-text-secondary';
const rowFocus='focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-accent ';
const HELP='Prop firms close funded accounts that go too long without a trade (Topstep: 30 days for an XFA). The clock starts at the newest trade RR has for the account, so keep the journal synced. Warnings come as notifications: once when the warning time starts and again on the last day. XFAs are watched automatically.';
function DaysFields({limit,warn,setLimit,setWarn}){
 return <div className="grid grid-cols-2 gap-2">
  <label className={label}>Trade at least every (days)<input className={input} required type="number" min="1" max="365" step="1" value={limit} onChange={e=>setLimit(e.target.value)}/></label>
  <label className={label}>Warn before (days)<input className={input} required type="number" min="1" max="60" step="1" value={warn} onChange={e=>setWarn(e.target.value)}/></label>
 </div>;
}
// Edit one watched account in place.
function EditRow({a,activity,onDone}){
 const [limit,setLimit]=useState(String(a.limitDays)),[warn,setWarn]=useState(String(a.warnDays)),next=parseInactivity(limit,warn);
 const submit=async e=>{e.preventDefault();if(next&&await activity.save({key:a.key,enabled:true,...next}))onDone();};
 return <form className="space-y-2 pt-1" onSubmit={submit}>
  <DaysFields limit={limit} warn={warn} setLimit={setLimit} setWarn={setWarn}/>
  {!next&&<p role="status" className="text-xs text-warning">Use whole days, with the warning shorter than the limit.</p>}
  <div className="flex gap-2"><button type="submit" className={button} disabled={activity.busy||!next}>Save</button><button type="button" className={button} disabled={activity.busy} onClick={onDone}>Cancel</button></div>
 </form>;
}
function InactivityRows({activity,blocked}){
 const [editing,setEditing]=useState(null);
 const rows=watchedAccounts(activity?.data);
 if(!rows.length)return null;
 return <>
  <div className="flex items-center gap-1"><h4 className="text-xs font-semibold text-text-secondary">Activity</h4><InfoTooltip text={HELP}/></div>
  {rows.map(a=>{const status=inactivityStatusText(a),title=a.name+' inactivity';return <div key={a.key} tabIndex={-1} data-alert-row data-inactivity-alert={a.key} className={rowFocus+'rounded-md border border-border px-2 py-1.5'}>
   <div className="flex items-center gap-1 text-sm">
    <button type="button" className="font-medium min-w-0 flex-1 truncate text-left rounded px-1 py-1 hover:bg-bg-input focus-visible:outline focus-visible:outline-1 disabled:opacity-50" aria-label={'Edit '+title} title="Edit" disabled={blocked||activity.busy} onClick={()=>setEditing(editing===a.key?null:a.key)}>{a.name}</button>
    {status&&<span className={'shrink-0 text-xs tabular-nums '+(inactivityUrgent(a)?'text-warning font-semibold':'text-text-secondary')} data-inactivity-status>{status}</span>}
    <button type="button" className={icon+' text-negative'} disabled={blocked||activity.busy} aria-label={'Turn off '+title} title="Turn off this alert" onClick={()=>void activity.save({key:a.key,enabled:false,limitDays:a.limitDays,warnDays:a.warnDays})}>
     <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3"/></svg>
    </button>
   </div>
   <div className="pl-1 text-[10px] text-text-secondary">{provider(a.provider)} · {inactivityRule(a)}</div>
   {editing===a.key&&<EditRow a={a} activity={activity} onDone={()=>setEditing(null)}/>}
  </div>;})}
 </>;
}
// Watch another account, for instance a funded account at another firm.
function InactivityForm({activity,onDone}){
 const groups=inactivityChoices(activity?.data,provider),choices=groups.flatMap(g=>g.accounts);
 const [chosen,setChosen]=useState(''),[limit,setLimit]=useState('30'),[warn,setWarn]=useState('7');
 const choice=choices.find(c=>c.key===chosen)??choices[0],next=parseInactivity(limit,warn);
 const submit=async e=>{e.preventDefault();if(choice&&next&&await activity.save({key:choice.key,enabled:true,...next}))onDone();};
 return <form className="border border-border rounded-md p-3 space-y-2" onSubmit={submit}>
  <h4 className="text-sm font-semibold">New activity alert</h4>
  {!activity?.data?<p role="status" className="text-xs text-text-secondary">Loading accounts…</p>:!choices.length?<p className="text-xs text-text-secondary">Every account with trades is already watched.</p>:<>
   <label className={label}>Account<select className={input} value={choice.key} onChange={e=>setChosen(e.target.value)}>{groups.length>1?groups.map(g=><optgroup key={g.provider} label={g.provider}>{g.accounts.map(c=><option key={c.key} value={c.key}>{c.name}</option>)}</optgroup>):choices.map(c=><option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
   <DaysFields limit={limit} warn={warn} setLimit={setLimit} setWarn={setWarn}/>
   <p className="text-xs text-text-secondary">Warns before the account goes too long without a trade.</p>
   {!next&&<p role="status" className="text-xs text-warning">Use whole days, with the warning shorter than the limit.</p>}</>}
  <div className="flex gap-2"><button type="submit" disabled={activity.busy||!choice||!next} className={button}>Add alert</button><button className={button} type="button" disabled={activity.busy} onClick={onDone}>Cancel</button></div>
 </form>;
}
module.exports={InactivityRows,InactivityForm};
