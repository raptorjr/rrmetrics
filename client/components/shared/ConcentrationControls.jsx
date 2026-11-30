const React=require('react');
const {useEffect,useRef,useState}=React;
const {authFetch}=require('../../helper');
const {AppModal}=require('./AppModal');
const InfoTooltip=require('./InfoTooltip');
const {DEFAULT_SETTINGS,RANGES,validateSettings,fresh,restoreTimer,tick,recommendedBreak,beginBreak,resume,snooze,reminderDue,clock,MINUTE}=require('../../utils/concentrationTimer');
const URL='/api/backtesting/concentration-settings';
const storageKey=profile=>'rrmetrics_concentration_tab_v1:'+profile;
function readState(profile,now){
 try{return restoreTimer(JSON.parse(sessionStorage.getItem(storageKey(profile))||'null'),now);}
 catch{return fresh(now);}
}
function writeState(profile,state){
 if(!profile)return;
 try{sessionStorage.setItem(storageKey(profile),JSON.stringify(state));}catch{/* Timer still works without tab storage. */}
}
const visible=()=>document.visibilityState==='visible'&&document.hasFocus();
const labels={focusMinutes:'Concentration interval (minutes)',breakMinutes:'Short break (minutes)',longBreakMinutes:'Long break (minutes)',longEvery:'Long break after this many intervals',idleMinutes:'Pause timer after inactivity (minutes)',snoozeMinutes:'Remind again after (active minutes)'};
function ConcentrationControls({ready,playing,unsafe,onPause,controllerRef}){
 const [settings,setSettings]=useState(null),[state,setState]=useState(()=>fresh(Date.now()));
 const [error,setError]=useState(''),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[draft,setDraft]=useState(null);
 const settingsRef=useRef(null),stateRef=useRef(state),profileRef=useRef(null),lastPersist=useRef(0),lastPointer=useRef(0),mounted=useRef(false),loadVersion=useRef(0);
 const live=useRef({ready,playing});live.current={ready,playing};
 const update=(next,persist=false)=>{
  stateRef.current=next;setState(next);
  if(persist||next.lastTick-lastPersist.current>=5000){writeState(profileRef.current,next);lastPersist.current=next.lastTick;}
  return next;
 };
 const advance=(input=false,forcePlaying)=>{
  const config=settingsRef.current;if(!config)return stateRef.current;
  const next=tick(stateRef.current,config,{now:Date.now(),eligible:live.current.ready&&visible(),playing:forcePlaying??live.current.playing,input:input&&visible()});
  return update(next);
 };
 const load=async()=>{
  const version=++loadVersion.current;
  setLoading(true);setError('');
  try{
   const response=await authFetch(URL);if(!response.ok)throw Error('Could not load concentration settings.');
   const data=await response.json(),config=validateSettings(data.settings);
   if(!mounted.current||version!==loadVersion.current)return;
   if(!config||typeof data.profileKey!=='string')throw Error('Invalid concentration settings.');
   profileRef.current=data.profileKey;settingsRef.current=config;setSettings(config);
   update(config.enabled?readState(data.profileKey,Date.now()):fresh(Date.now()),true);
  }catch(e){if(mounted.current&&version===loadVersion.current)setError(e.message||'Could not load concentration settings.');}
  finally{if(mounted.current&&version===loadVersion.current)setLoading(false);}
 };
 useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;loadVersion.current++;};},[]);
 useEffect(()=>{
  if(!settings?.enabled)return;
  const handle=event=>{
   if(!event.isTrusted||!visible())return;
   const now=Date.now();
   if(event.type==='pointermove'&&now-lastPointer.current<1000)return;
   lastPointer.current=now;
   // No input contents or coordinates are retained.
   advance(true);
  };
  const events=['pointerdown','pointermove','keydown','wheel','touchstart'];
  events.forEach(name=>window.addEventListener(name,handle,{capture:true,passive:true}));
  const sync=()=>advance();
  document.addEventListener('visibilitychange',sync);window.addEventListener('focus',sync);window.addEventListener('blur',sync);
  const interval=setInterval(sync,1000);
  sync();
  return()=>{
   clearInterval(interval);events.forEach(name=>window.removeEventListener(name,handle,true));
   document.removeEventListener('visibilitychange',sync);window.removeEventListener('focus',sync);window.removeEventListener('blur',sync);
   writeState(profileRef.current,stateRef.current);
  };
 },[settings?.enabled]);
 useEffect(()=>{if(settings?.enabled)advance();},[ready,playing,settings]);
 const resumeNow=()=>{
  const config=settingsRef.current;
  if(config&&stateRef.current.breakStartedAt!==null)update(resume(stateRef.current,config,Date.now()),true);
 };
 controllerRef.current={
  resume:resumeNow,
  observe:(tradeId,phase)=>{
   const config=settingsRef.current;
   if(!config?.enabled||!live.current.ready||!visible())return null;
   const s=advance();
   if(!s.wasActive||s.breakStartedAt!==null)return null;
   return {tradeId,phase,activeMs:Math.round(s.activeMs),observedAt:Date.now(),cycles:s.cycles};
  }
 };
 useEffect(()=>()=>{controllerRef.current=null;},[controllerRef]);
 const start=()=>{
  if(unsafe||!settingsRef.current?.enabled||!onPause())return;
  const s=advance(false,false);
  update(beginBreak(s,settingsRef.current,Date.now()),true);
 };
 const delay=()=>{const config=settingsRef.current;if(config)update(snooze(advance(),config),true);};
 const save=async()=>{
  const config=validateSettings(draft);if(!config){setError('Enter valid intervals. The long break must be at least as long as the short break.');return;}
  setSaving(true);setError('');
  try{
   const response=await authFetch(URL,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(config)});
   if(!response.ok)throw Error('Could not save concentration settings.');
   const data=await response.json(),saved=validateSettings(data.settings);
   if(!mounted.current)return;
   if(!saved)throw Error('Invalid saved settings.');
   settingsRef.current=saved;setSettings(saved);
   if(!saved.enabled||!settings?.enabled)update(fresh(Date.now()),true);
   setDraft(null);
  }catch(e){if(mounted.current)setError(e.message||'Could not save concentration settings.');}
  finally{if(mounted.current)setSaving(false);}
 };
 const enabled=settings?.enabled===true,resting=enabled&&state.breakStartedAt!==null,due=enabled&&reminderDue(state,settings);
 const remaining=resting?Math.max(0,state.breakTargetMs-(Date.now()-state.breakStartedAt)):0;
 const control='rounded-md border border-border bg-bg-input px-2 py-1 text-[11px] font-medium hover:border-accent disabled:opacity-40';
 return <div className="min-w-0 flex flex-col gap-1 text-xs text-text-secondary" aria-label="Concentration timer">
  <div className="flex flex-wrap items-center gap-1.5">
   <button type="button" className={control+' tabular-nums '+(due?'text-warning':'text-text-primary')} title="Concentration and break settings" onClick={()=>{setError('');if(settings)setDraft({...settings});else void load();}}>
    <span aria-hidden="true">◷ </span>{loading?'Loading timer…':enabled?resting?'Break '+clock(remaining):clock(state.activeMs)+' / '+settings.focusMinutes+'m':'Concentration'}
   </button>
   {enabled&&!resting&&!due&&<button type="button" className={control} disabled={unsafe||!ready} onClick={start}>Take a break</button>}
   {resting&&<button type="button" className={control+' text-accent'} onClick={resumeNow}>End break</button>}
   {due&&!unsafe&&ready&&<><button type="button" className={control+' text-warning'} onClick={start}>Take a break</button><button type="button" className={control} onClick={delay}>Remind in {settings.snoozeMinutes}m</button></>}
  </div>
  {loading?null:error&&!draft?<span role="alert" className="text-warning">{error} <button type="button" className="underline" onClick={()=>void load()}>Retry</button></span>:resting?<span role="status">{remaining===0?'Break complete · resume when ready':'Playback paused · end break whenever ready'}</span>:due?<span role="status" className="text-warning">{unsafe?'Break due · finish managing your position/order':ready?'Break suggested · '+Math.round(recommendedBreak(state,settings)/MINUTE)+' min':'Break due · waiting for replay'}</span>:enabled?<span>{state.wasActive?'Active concentration':'Timer suspended'}</span>:null}
  {draft&&<AppModal title="Concentration and breaks" busy={saving} onCancel={()=>{setDraft(null);setError('');}}>
   <div className="space-y-3">
    <div className="flex items-center gap-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} disabled={saving} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>Enable concentration reminders</label><InfoTooltip text="Counts real time while replay is visible and focused. Playback counts even without input; paused analysis counts until the inactivity threshold. Breaks are optional. Entry and exit concentration observations are stored with saved replay sessions while enabled."/></div>
    <div className="grid grid-cols-2 gap-3">
     {Object.entries(labels).map(([key,label])=><label key={key} className="text-xs text-text-secondary">{label}<input className="block mt-1 w-full rounded-md border border-border bg-bg-input px-2 py-2 text-sm text-text-primary" type="number" step="1" min={RANGES[key][0]} max={RANGES[key][1]} disabled={saving||!draft.enabled} value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value===''?'':Number(e.target.value)})}/></label>)}
    </div>
    <p className="text-xs text-text-secondary">The timer follows this browser tab across replay accounts. A qualifying absence resets the concentration interval. Settings apply to all devices. Disabling stops new observations, not existing history.</p>
    {error&&<p role="alert" className="text-xs text-negative">{error}</p>}
    <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-border">
     <button type="button" disabled={saving} className="text-sm text-text-secondary" onClick={()=>setDraft({...DEFAULT_SETTINGS})}>Reset defaults</button>
     <div className="flex items-center gap-2"><button type="button" disabled={saving} className="text-sm" onClick={()=>{setDraft(null);setError('');}}>Cancel</button><button type="button" disabled={saving} className="rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40" onClick={()=>void save()}>{saving?'Saving…':'Save'}</button></div>
    </div>
   </div>
  </AppModal>}
 </div>;
}
module.exports=ConcentrationControls;
