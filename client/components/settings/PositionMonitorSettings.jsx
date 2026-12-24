const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {watchLabel,toggleAccount,CLOSE_MINUTES,LEVEL_KINDS,levelText,parseLevel,addLevel,valueText}=require('../../utils/positionMonitorView');
const request=async(action,body={})=>{
 const r=await authFetch('/api/position-monitor/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Position monitor unavailable.');return data;
};
function Choice({title,text,checked,disabled,onChange,children}){
 return <div className="space-y-1"><label className="flex items-start gap-3 min-h-[44px] py-1"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/><span><strong className="block text-sm text-text-primary">{title}</strong><span className="block text-xs text-text-secondary">{text}</span></span></label>{children}</div>;
}
function AccountLevels({account,levels,value,busy,onSave}){
 const [kind,setKind]=useState('day-loss'),[amount,setAmount]=useState(''),next=parseLevel(account.id,kind,amount),own=levels.filter(l=>l.accountId===account.id);
 const field='rounded border border-border bg-bg-input px-2 py-2 text-base text-text-primary min-h-[44px]';
 return <div className="space-y-2 rounded border border-border p-2">
  <div><strong className="block text-sm break-all">{account.name}</strong><span className="block text-xs text-text-secondary">{valueText(value)}</span></div>
  {own.map(l=><div key={l.kind+l.amount} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1">{levelText(l)}</span><button type="button" aria-label={'Remove '+levelText(l)} className="min-h-[44px] min-w-[44px] rounded border border-border" disabled={busy} onClick={()=>onSave(levels.filter(x=>x!==l))}>×</button></div>)}
  <form className="flex flex-wrap gap-2" onSubmit={async e=>{e.preventDefault();if(next&&await onSave(addLevel(levels,next)))setAmount('');}}>
   <select aria-label={'Level for '+account.name} className={field+' w-full'} value={kind} onChange={e=>setKind(e.target.value)}>{LEVEL_KINDS.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select>
   <input aria-label={'Amount for '+account.name} type="number" step="any" placeholder={kind==='day-loss'?'-1800':'Amount'} className={field+' min-w-0 flex-1'} value={amount} onChange={e=>setAmount(e.target.value)}/>
   <button type="submit" className={field+' px-4 font-semibold disabled:opacity-40'} disabled={busy||!next}>Add</button>
  </form>
 </div>;
}
// Settings for the Position & Order Monitor on Babylon. It only sends
// messages; there is no trading function behind any of these controls.
function PositionMonitorSettings(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),busyRef=useRef(false);
 useEffect(()=>{
  let alive=true;
  const load=()=>request('status').then(d=>{if(alive&&!busyRef.current){setData(d);setError('');}}).catch(e=>{if(alive)setError(e.message);});
  void load();const timer=setInterval(()=>{if(document.visibilityState==='visible')void load();},5000);
  return()=>{alive=false;clearInterval(timer);};
 },[]);
 const run=async(action,body)=>{
  if(busyRef.current)return false;busyRef.current=true;setBusy(true);setError('');
  try{setData(await request(action,body));return true;}catch(e){setError(e.message);return false;}finally{busyRef.current=false;setBusy(false);}
 };
 const save=(s,change)=>run('save',{sourceId:s.id,accounts:s.accounts,options:s.options,levels:s.levels,...change});
 return <section className="space-y-3 min-w-0">
  <h4 className="font-semibold text-sm">Position & order monitor</h4>
  <p className="text-sm text-text-secondary">Babylon watches your positions and orders and sends a message to your phone, also when RR is closed. It never places, moves or cancels an order.</p>
  {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
  {!data&&!error&&<p role="status" className="text-xs text-text-secondary">Loading…</p>}
  {data&&!data.sources.length&&<p className="text-sm text-text-secondary">No Topstep connection is enabled for Live.</p>}
  {data?.sources.map(s=><div key={s.id} className="rounded-lg border border-border p-3 space-y-3">
   <Choice title={'Watch '+(s.label||'TopstepX')} text={watchLabel(s,data.devices)} checked={s.enabled} disabled={busy||!s.enabled&&!data.devices} onChange={on=>on?save(s,{}):run('disable',{sourceId:s.id})}/>
   {s.enabled&&<>
    <div className="space-y-1"><p className="text-xs font-semibold text-text-secondary">Always sent</p>
     <ul className="list-disc pl-5 text-xs text-text-secondary space-y-1"><li>An order is still working after its position is closed</li><li>Separate SL or TP orders cover more contracts than you hold</li><li>Babylon cannot see your account while you have a position, and when it can again</li></ul></div>
    <div className="space-y-1"><p className="text-xs font-semibold text-text-secondary">Extra messages</p>
     <Choice title="SL or TP hit" text="What was filled, and how many contracts are left." checked={s.options.exits} disabled={busy} onChange={exits=>save(s,{options:{...s.options,exits}})}/>
     <Choice title="Before the close" text="You still hold a position shortly before Topstep's closing time." checked={s.options.beforeClose} disabled={busy} onChange={beforeClose=>save(s,{options:{...s.options,beforeClose}})}>
      {s.options.beforeClose&&<label className="flex items-center gap-2 pl-8 text-xs text-text-secondary">Minutes before<select className="rounded border border-border bg-bg-input px-2 py-2 text-base text-text-primary" value={s.options.closeMinutes} disabled={busy} onChange={e=>save(s,{options:{...s.options,closeMinutes:Number(e.target.value)}})}>{CLOSE_MINUTES.map(n=><option key={n} value={n}>{n}</option>)}</select></label>}
     </Choice>
     <Choice title="No SL" text="A position has had contracts without an SL for about a minute." checked={s.options.noStop} disabled={busy} onChange={noStop=>save(s,{options:{...s.options,noStop}})}/></div>
    <div className="space-y-2"><p className="text-xs font-semibold text-text-secondary">Your own levels</p>
     <p className="text-xs text-text-secondary">Get a message at any amount you choose. Open positions and fees are included. One message a day for each level.</p>
     {s.available.filter(a=>s.accounts===null||s.accounts.includes(a.id)).map(a=><AccountLevels key={a.id} account={a} levels={s.levels} value={s.values.find(v=>v.accountId===a.id)} busy={busy} onSave={levels=>save(s,{levels})}/>)}</div>
    {s.available.length>1&&<fieldset className="space-y-1" disabled={busy}><legend className="text-xs font-semibold text-text-secondary">Accounts</legend>
     {s.available.map(a=>{const next=toggleAccount(s,a.id);return <label key={a.id} className="flex items-center gap-3 min-h-[44px] text-sm"><input type="checkbox" className="h-5 w-5 shrink-0" checked={s.accounts===null||s.accounts.includes(a.id)} disabled={next===undefined} onChange={()=>save(s,{accounts:next})}/><span className="break-all">{a.name}</span></label>;})}</fieldset>}
   </>}
  </div>)}
  {data?.messages.length>0&&<details><summary className="cursor-pointer text-sm">Latest messages</summary><ul className="mt-2 space-y-2">{data.messages.map(m=><li key={m.id} className="rounded border border-border p-2 text-xs"><div className="flex flex-wrap gap-x-2"><strong className="text-text-primary">{m.title}</strong><span className="ml-auto text-text-secondary">{new Date(m.createdAt).toLocaleString()}</span></div><p className="text-text-secondary">{m.body}</p>{!/accepted/.test(m.delivery??'')&&<p className="text-warning">{/pending/.test(m.delivery??'')?'Sending…':'Not delivered to a phone.'}</p>}</li>)}</ul></details>}
 </section>;
}
module.exports=PositionMonitorSettings;
