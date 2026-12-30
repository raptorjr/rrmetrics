const React=require('react');
const {useState,useEffect,useRef}=React;
const {AppModal}=require('./AppModal');
const InfoTooltip=require('./InfoTooltip');
const {RiskProfileSelect,riskRequest}=require('./RiskProfileManager');
const {profileKey}=require('../../utils/personalRisk');
const secondary='rounded-lg bg-bg-input border border-border px-3 py-2 text-xs text-text-primary disabled:opacity-40';
const primary='rounded-lg bg-accent text-accent-text px-3 py-2 text-sm font-semibold disabled:opacity-40';
const money=n=>'$'+n.toLocaleString(undefined,{maximumFractionDigits:2});
function ReplayRiskPanel({profile,rows,pendingSave,ready,canAssign,displayReady=ready,displayCanAssign=canAssign,onAssign,onOverride,onPause,liveMode=false,monitorOnly=false,monitorReason=null,phone=false}){
 const [mode,setMode]=useState(null),[profiles,setProfiles]=useState([]),[choice,setChoice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reason,setReason]=useState('');
 const lock=useRef(false);
 useEffect(()=>{
  if(mode!=='assign')return;
  let alive=true;setProfiles([]);setError('');setChoice(profile?profileKey(profile):'');
  riskRequest().then(d=>{if(alive)setProfiles(d.profiles);}).catch(e=>{if(alive)setError(e.message);});
  return()=>{alive=false;};
 },[mode]);
 const blocked=monitorOnly?[]:rows.filter(r=>r.locked),warned=rows.filter(r=>monitorOnly?r.reached:r.mode==='warn'&&r.triggered);
 const open=next=>{onPause();setReason('');setError('');setMode(next);};
 const act=async()=>{
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{
   if(mode==='assign'){const selected=profiles.find(p=>profileKey(p)===choice);if(!selected)throw Error('Select an available profile.');await onAssign(selected);}
   else await onOverride(reason);
   setMode(null);
  }catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 return <section className="shrink-0 rounded-lg border border-border bg-bg-surface p-3 space-y-2">
  <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-1"><h3 className="text-sm font-semibold">Personal risk</h3><InfoTooltip text={monitorOnly?'Read-only personal risk monitoring. Daily money thresholds use reported net execution legs in the current 18:00 New York trading day, including reported fees and commissions. Unknown costs, voids, stale or incomplete history withhold evaluation. Starting cash and completed round-trip counts are not inferred. No rule can block orders in TopstepX.':(liveMode?'Demo personal rules reset at 18:00 New York. The feed continues while dialogs are open. ':'Optional personal rules reset at the simulated futures trading day (18:00 New York). ')+'Daily money limits use realized P/L, including partial exits; percentage limits use starting daily cash. Counts are completed round trips. Breakeven resets a losing streak. Enforced rules block new or increased exposure, never exits. Overrides apply for this day and are recorded.'}/></div><button type="button" className={"rr-heading-link text-xs text-accent underline "+(!displayCanAssign?"opacity-40":"")} disabled={!canAssign} onClick={()=>open('assign')} title={!canAssign?(liveMode?'Flatten all markets and cancel working orders to change profiles.':'Pause at a ready, flat session without pending orders to change profiles.'):undefined}>{monitorOnly&&!profile?'Choose':'Change'}</button></div>
  <div className="flex flex-wrap justify-between gap-1 text-xs"><span className="font-medium text-text-primary">{profile?.name||(monitorOnly?'No profile selected':'Unrestricted')}{profile&&!profile.builtIn?' · v'+profile.version:''}</span>{!(phone&&monitorOnly&&!rows.length)&&<span className={blocked.length?'text-negative':warned.length?'text-warning':'text-text-secondary'}>{monitorOnly?(!displayReady?'Waiting for account':warned.length?'Reported limit reached':rows.some(r=>r.value==null||r.limit==null)?'Partial evaluation':rows.length?'Monitoring only':'No active rules'):!displayReady?(liveMode?'Waiting for account':'Waiting for replay'):blocked.length?'Trading locked':warned.length?'Limit reached':rows.length?'Trading allowed':'No personal restrictions'}</span>}</div>
  {phone&&monitorOnly?!!rows.length&&monitorReason&&<p className="text-[10px] text-text-secondary">{monitorReason}</p>:monitorOnly&&<p className="text-[10px] text-text-secondary">Advisory only · cannot restrict TopstepX orders.{monitorReason?' '+monitorReason:''}</p>}
  {rows.map(r=>{const fmt=n=>n==null?'—':r.unit==='count'?String(n):money(n);return <div key={r.id} className="space-y-1"><div className="flex items-center justify-between gap-2 text-xs"><span className="text-text-secondary">{r.label}{r.overridden?' · Overridden':r.locked?' · Locked':r.triggered?' · Reached':''}</span><span className={'tabular-nums '+(r.locked?'text-negative':r.triggered?'text-warning':'text-text-primary')}>{fmt(r.value)} / {fmt(r.limit)}</span></div><div className="h-1 rounded bg-bg-input overflow-hidden"><div className={'h-full rounded '+(r.locked?'bg-negative':r.triggered?'bg-warning':'bg-accent')} style={{width:((r.value!=null&&r.limit>0)?Math.min(100,100*r.value/r.limit):0)+'%'}}/></div>{(r.value==null||r.limit==null)&&<p className="text-[10px] text-warning">{monitorOnly?'Required evidence unavailable; limit not evaluated.':'P/L evidence unavailable; limit not evaluated.'}</p>}</div>;})}
  {pendingSave&&<p role="status" className="text-xs text-warning">Saving your override. New exposure remains disabled until confirmed.</p>}
  {blocked.length>0&&<div role="status" className="text-xs text-negative space-y-2"><p>New positions and added exposure disabled for this trading day. Closing and reducing remain available.</p><button type="button" className={secondary.replace('disabled:opacity-40',!displayReady?'opacity-40':'')} disabled={!ready} onClick={()=>open('override')}>Override personal lockout</button></div>}
  {mode&&<AppModal title={mode==='assign'?'Choose personal risk profile':'Override personal lockout?'} busy={busy} onCancel={()=>{if(!lock.current)setMode(null);}}><div className="space-y-3">
    {mode==='assign'?<><p className="text-xs text-text-secondary">{monitorOnly?'Applies to this account for the current monitoring session. No broker rules are changed. Manage reusable profiles on the Risk Management page.':'Changes apply from this point forward and are recorded. Your current day results still count. Manage reusable profiles on the Risk Management page.'}</p>{profiles.length?<RiskProfileSelect profiles={profiles} current={profile} value={choice} onChange={setChoice} disabled={busy}/>:<p className="text-xs text-text-secondary">Loading profiles…</p>}</>:<><p className="text-sm text-text-secondary">Continue trading despite the currently reached personal limits? This overrides those limits for the remainder of this {liveMode?'Demo':'simulated'} trading day. Your decision is recorded.</p><p className="text-xs text-text-secondary">{blocked.map(r=>r.label).join(', ')}</p><label className="block text-sm">Reason (optional)<textarea value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} rows={2} className="mt-1 w-full bg-bg-input border border-border rounded-lg px-2 py-2 text-sm"/></label></>}
    {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
    <div className="flex justify-end gap-2"><button type="button" disabled={busy} className={secondary} onClick={()=>setMode(null)}>Cancel</button><button type="button" className={primary} disabled={busy||(mode==='assign'&&(!profiles.some(p=>profileKey(p)===choice)||!canAssign))||(mode==='override'&&!blocked.length)} onClick={act}>{busy?'Saving…':mode==='assign'?'Apply profile':'Override for today'}</button></div>
  </div></AppModal>}
 </section>;
}
module.exports=ReplayRiskPanel;
