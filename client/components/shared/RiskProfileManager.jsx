const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {AppModal}=require('./AppModal');
const {RULES,profileKey}=require('../../utils/personalRisk');
const InfoTooltip=require('./InfoTooltip');
const url='/api/risk-profiles';
const input='w-full rounded-lg bg-bg-input border border-border px-2 py-2 text-sm text-text-primary';
const primary='rounded-lg bg-accent text-accent-text px-3 py-2 text-sm font-semibold disabled:opacity-40';
const secondary='rounded-lg bg-bg-input border border-border px-3 py-2 text-sm text-text-primary disabled:opacity-40';
async function riskRequest(path=url,method='GET',body){
 const res=await authFetch(path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const data=await res.json();if(!res.ok)throw Error(data.error||'Risk profile request failed.');return data;
}
const ruleDescription=r=>r.unit==='usd'?'$'+r.value:r.unit==='percent'?r.value+'%':String(r.value);
function RiskProfileSelect({profiles,value,onChange,disabled=false,current}){
 const options=current&&!profiles.some(p=>profileKey(p)===profileKey(current))?[...profiles,current]:profiles;
 return <select aria-label="Personal risk profile" className={input} value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}>
  {options.map(p=><option key={profileKey(p)} value={profileKey(p)}>{p.name}{!p.builtIn?' · v'+p.version:''}{current&&profileKey(current)===profileKey(p)&&!profiles.some(x=>profileKey(x)===profileKey(p))?' (assigned version)':''}</option>)}
 </select>;
}
function RiskProfileManager(){
 const [profiles,setProfiles]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[draft,setDraft]=useState(null),[deleting,setDeleting]=useState(null),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 useEffect(()=>{let alive=true;riskRequest().then(d=>{if(alive)setProfiles(d.profiles);}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[]);
 const changeRule=(id,change)=>setDraft(d=>({...d,rules:{...d.rules,[id]:{...d.rules[id],...change}}}));
 const edit=(profile,copy=false)=>{setError('');setDeleting(null);setDraft({id:copy?null:profile.id,name:copy?profile.name+' copy':profile.name,version:profile.version,pauseOnRisk:profile.pauseOnRisk!==false,rules:Object.fromEntries(Object.entries(profile.rules).map(([k,r])=>[k,{...r,value:String(r.value)}]))});};
 const save=async e=>{
  e.preventDefault();if(lock.current||!draft)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const body={name:draft.name,version:draft.version,pauseOnRisk:draft.pauseOnRisk,rules:Object.fromEntries(Object.entries(draft.rules).map(([k,r])=>[k,{...r,value:Number(r.value)}]))};
   const {profile}=await riskRequest(draft.id?url+'/'+encodeURIComponent(draft.id):url,draft.id?'PUT':'POST',body);
   setProfiles(old=>[...old.filter(p=>p.id!==profile.id),profile]);setDraft(null);
  }catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 const remove=async()=>{
  if(lock.current||!deleting)return;lock.current=true;setBusy(true);setError('');
  try{await riskRequest(url+'/'+encodeURIComponent(deleting.id),'DELETE',{version:deleting.version});setProfiles(old=>old.filter(p=>p.id!==deleting.id));setDeleting(null);}
  catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 const close=()=>{if(!lock.current){setDraft(null);setDeleting(null);setError('');}};
 const blank=profiles.find(p=>p.id==='unrestricted');
 return <>
  <section className="space-y-4 rounded-xl border border-border bg-bg-surface p-4 sm:p-5">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <div><h2 className="text-lg font-semibold text-text-primary">Risk profiles</h2><p className="text-sm text-text-secondary">Reusable personal limits, independent of account type.</p></div>
    <button type="button" className={primary} disabled={!blank||busy} onClick={()=>{edit(blank,true);setDraft(d=>({...d,name:'My risk profile'}));}}>+ Create profile</button>
   </div>
   <p className="text-sm text-text-secondary">Choose how much guidance you want. Built-in templates are protected; duplicate one to customize it. Nothing is enforced unless you choose it.</p>
   {loading?<p className="text-sm text-text-secondary">Loading risk profiles…</p>:<div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
   {profiles.map(p=><div key={p.id} className="border border-border rounded-lg p-4 flex flex-col gap-3">
    <div><strong className="text-sm break-words">{p.name}</strong><span className="ml-2 text-xs text-text-secondary">{p.builtIn?'Built-in':'Version '+p.version}</span></div>
    <div className="flex flex-wrap gap-1.5 flex-1 items-start">{RULES.filter(([id])=>p.rules[id].mode!=='off').map(([id,label])=><span key={id} className="rounded border border-border px-2 py-1 text-xs text-text-secondary">{label}: {ruleDescription(p.rules[id])} · {p.rules[id].mode==='lock'?'Enforced':'Warning'}</span>)}{RULES.every(([id])=>p.rules[id].mode==='off')&&<span className="text-xs text-text-secondary">No personal limits</span>}</div>
    <div className="flex flex-wrap gap-1"><button type="button" className={secondary} disabled={busy} onClick={()=>edit(p,true)}>Duplicate</button>{!p.builtIn&&<><button type="button" className={secondary} disabled={busy} onClick={()=>edit(p)}>Edit</button><button type="button" className="px-2 py-2 text-sm text-negative" disabled={busy} onClick={()=>{setDeleting(p);setError('');}}>Delete</button></>}</div>
   </div>)}
   </div>}
   {error&&!draft&&!deleting&&<p role="alert" className="text-sm text-negative">{error}</p>}
  </section>
  {(draft||deleting)&&<AppModal title={draft?(draft.id?'Edit risk profile':'Create risk profile'):'Delete risk profile?'} wide={!!draft} busy={busy} onCancel={close}>
  {draft?<form onSubmit={save} className="space-y-3">
   <label className="block text-sm">Profile name<input className={input+' mt-1'} maxLength={80} required value={draft.name} onChange={e=>setDraft(d=>({...d,name:e.target.value}))}/></label>
   <div className="flex items-center gap-2 text-sm font-medium">Daily rules <InfoTooltip text="All personal rules are optional. Warnings never block orders. A lockout prevents new exposure but permits reductions and protective exits. You can explicitly override your own lockout. Money limits use realized P/L, including partial exits; percentages use opening daily cash, not nominal prop-firm capital."/></div>
   {RULES.map(([id,label])=>{const r=draft.rules[id];return <div key={id} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 rounded-lg border border-border p-2">
    <label htmlFor={'risk-mode-'+id} className="text-sm">{label}</label>
    <div className="flex gap-1"><input aria-label={label+' limit'} className={input+' min-w-0'} disabled={r.mode==='off'} type="number" step={r.unit==='count'?1:.01} min={r.unit==='count'?1:.01} max={r.unit==='percent'?100:r.unit==='count'?10000:1e9} required value={r.value} onChange={e=>changeRule(id,{value:e.target.value})}/>
    {r.unit!=='count'&&<select aria-label={label+' unit'} className="rounded border border-border bg-bg-input text-sm px-1" value={r.unit} disabled={r.mode==='off'} onChange={e=>changeRule(id,{unit:e.target.value})}><option value="usd">$</option><option value="percent">%</option></select>}</div>
    <select id={'risk-mode-'+id} className={input} value={r.mode} onChange={e=>changeRule(id,{mode:e.target.value})}><option value="off">Disabled</option><option value="warn">Warning</option><option value="lock">Enforced</option></select>
   </div>;})}
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={draft.pauseOnRisk} onChange={e=>setDraft(d=>({...d,pauseOnRisk:e.target.checked}))}/><span>Pause playback on risk warnings and lockouts <InfoTooltip text="Enabled by default. When disabled, new warnings and lockouts are still shown, but playback continues. Acknowledging a lockout does not override it."/></span></label>
   <p className="text-xs text-text-secondary">{draft.id?'Saving creates a new version. Existing assigned accounts keep their selected version.':'Suggested values are editable starting points, not required trading rules.'}</p>
   {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
   <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>{setDraft(null);setError('');}}>Cancel</button><button type="submit" className={primary} disabled={busy}>{busy?'Saving…':'Save profile'}</button></div>
  </form>:deleting?<div className="space-y-3"><p className="text-sm">Remove <strong>{deleting.name}</strong> from your profile list? Historical versions and risk records will remain.</p>{error&&<p role="alert" className="text-sm text-negative">{error}</p>}<div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>{setDeleting(null);setError('');}}>Cancel</button><button type="button" disabled={busy} className="bg-negative text-white px-3 py-2 rounded-lg text-sm" onClick={remove}>Delete profile</button></div></div>:null}
 </AppModal>}
 </>;
}
module.exports={RiskProfileManager,RiskProfileSelect,riskRequest};
