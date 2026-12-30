const ReviewAnswer=require('./ReviewAnswer');
const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {AppModal}=require('./AppModal');
const {DefinitionView}=require('../pages/StrategyCatalogue');
const InfoTooltip=require('./InfoTooltip');
const {evaluateChecklist}=require('../../../server/src/shared/strategy-checklist');
const primary='rounded-lg bg-accent text-accent-text px-3 py-2 text-sm font-semibold disabled:opacity-40';
const secondary='rounded-lg border border-border bg-bg-input px-3 py-2 text-xs text-text-primary disabled:opacity-40';
const modeLabel={off:'Record only',warn:'Warning',lock:'Enforced'};
const key=s=>s?s.id+':'+s.version:'none';
async function request(path){
 const response=await authFetch(path),data=await response.json();
 if(!response.ok)throw Error(data.error||'Could not load strategies.');
 return data;
}
function ReplayStrategyPanel({versionChange,selection,unavailable,canChange,canEdit,pending,armed,onArm,onSelect,onAnswer,onClear,onPause,position,managementObservations=[],onManagementAnswer,canObserve,workingEntryCount=0,displayCanChange=canChange,displayCanEdit=canEdit,displayCanObserve=canObserve,liveMode=false,monitorOnly=false,recordPracticeEntries=false,phone=false}){
 const {strategy,answers}=selection;
 const [policy,setPolicy]=useState('preferred'),[details,setDetails]=useState(null),[detailsLoading,setDetailsLoading]=useState(false),[versionNumber,setVersionNumber]=useState(null),[dismissedChange,setDismissedChange]=useState(false);
 const [expanded,setExpanded]=useState(true),[choosing,setChoosing]=useState(false),[choices,setChoices]=useState([]),[choice,setChoice]=useState('none'),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 const [view,setView]=useState('entry');
 const positionId=position?.id??null;
 const original=position?.fills?.find(f=>f.kind==='entry')?.strategyEvidence;
 const canManage=!!original&&original.strategyId===strategy?.id&&original.version===strategy?.version;
 useEffect(()=>{setView(canManage?'management':'entry');if(canManage)setExpanded(true);},[positionId,canManage]);
 const management=strategy?.definition.conditions.filter(c=>c.section==='management')??[];
 const managementView=canManage&&view==='management';
 useEffect(()=>{
  if(!choosing)return;
  let alive=true;setLoading(true);setError('');setChoices([]);setChoice(strategy?.id??'none');setPolicy(strategy?selection.policy??'fixed':'preferred');setVersionNumber(strategy?.version??null);setDetails(null);
  request('/api/strategies/published').then(data=>{if(alive)setChoices(data.strategies);}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;};
 },[choosing]);
 useEffect(()=>{
  if(!choosing||choice==='none'){setDetails(null);setDetailsLoading(false);return;}
  let alive=true;setDetailsLoading(true);setDetails(null);setError('');
  request('/api/strategies/'+encodeURIComponent(choice)).then(data=>{if(alive){setDetails(data.strategy);setVersionNumber(n=>data.strategy.versions.some(v=>v.version===n)?n:data.strategy.preferredVersion??data.strategy.versions[0]?.version);}}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setDetailsLoading(false);});
  return()=>{alive=false;};
 },[choosing,choice]);
 const resolvedVersion=details?.versions.find(v=>v.version===(policy==='preferred'?details.preferredVersion:policy==='latest'?details.versions[0]?.version:versionNumber));
 const apply=async()=>{
  if(lock.current||!canChange)return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(choice==='none')await onSelect(null,'fixed');
   else{
    if(!resolvedVersion||details?.id!==choice)throw Error('Choose a published strategy version.');
    if(choice===strategy?.id&&resolvedVersion.version===strategy.version&&policy===(selection.policy??'fixed')&&!unavailable){setChoosing(false);return;}
    const {strategy:version}=await request('/api/strategies/'+encodeURIComponent(choice)+'/versions/'+resolvedVersion.version);
    if(version.archived)throw Error('This strategy was archived. Choose another strategy.');
    await onSelect(version,policy);
   }
   setExpanded(true);setChoosing(false);
  }catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 const evaluation=strategy?evaluateChecklist(strategy.definition,pending?.strategyEvidence?.answers??answers):null;
 const mode=strategy?.definition.enforcement;
 const locked=mode==='lock'&&!evaluation?.eligible;
 const entries=[...new Map(choices.map(s=>[s.id,s])).values()];
 return <section className="shrink-0 rounded-lg border border-border bg-bg-surface p-3 space-y-2">
  <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-1"><h3 className="text-sm font-semibold">Strategy</h3><InfoTooltip text={monitorOnly?(recordPracticeEntries?'Advisory checklist for RR Practice entries. Original answers are saved after acknowledged submission when possible; an unchanged draft clears after a successful save. External orders have no automatic evidence. No order restrictions.':'Manual pre-entry checklist for the selected account. Answers are a session-local draft, not evidence attached to an external trade. No order restrictions or automatic reset. Clear the checklist for a new plan.'):'Select a published strategy if you want to use a checklist. Yes and No describe whether a condition is present; a prohibited condition is satisfied by No. Unanswered is unknown, not a failed assessment. Optional confirmation uses all optional pre-entry conditions as the denominator. Each new entry or scale-in records its own answers at order submission. Answers clear after submission, not after a pending order fills. Reductions and protective exits never require a checklist.'}/></div><button type="button" className={"rr-heading-link text-xs text-accent underline "+(!displayCanChange?"opacity-40":"")} disabled={!canChange} onClick={()=>{onPause();setChoosing(true);}}>{strategy||unavailable?'Change':'Choose'}</button></div>
  {versionChange&&!dismissedChange&&<div role="status" className="rounded border border-border p-2 text-xs text-text-secondary"><div className="flex items-center justify-between gap-2"><strong>Strategy updated: v{versionChange.from} → v{versionChange.to}</strong><button type="button" className="text-accent" onClick={()=>setDismissedChange(true)}>Dismiss</button></div>{strategy?.definition.changeNote&&<p className="mt-1 whitespace-pre-wrap break-words">{strategy.definition.changeNote}</p>}</div>}
  {unavailable?<p role="alert" className="text-xs text-negative">Saved strategy unavailable. Choose a strategy or No strategy while flat.</p>:!strategy?<p className={'text-xs '+(phone?'font-medium text-text-primary':'text-text-secondary')}>{phone?'No strategy selected':monitorOnly?'No strategy selected · manual checklist available':'No strategy selected · unrestricted by checklist'}</p>:<>
   <div className="flex items-start gap-2"><div className="flex-1 min-w-0"><p className="text-sm font-medium break-words">{strategy.definition.name} · v{strategy.version}</p><p className="text-xs text-text-secondary">{phone&&monitorOnly?'':(monitorOnly?'Advisory only':modeLabel[mode])+' · '}{{fixed:'Specific version',preferred:'Preferred version',latest:'Latest version'}[selection.policy??'fixed']}{strategy.archived?' · Archived version':''}</p></div><button type="button" className="text-xs text-text-secondary" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Hide':'Show'} checklist</button></div>
   {canManage&&<div role="group" aria-label="Strategy view" className="flex bg-bg-input rounded p-0.5 gap-0.5">{[['entry','Entry checklist'],['management','Trade management']].map(([id,label])=><button key={id} type="button" aria-pressed={view===id} className={'flex-1 min-w-0 h-8 rounded text-[10px] '+(view===id?'bg-bg-surface text-text-primary':'text-text-secondary')} onClick={()=>{setView(id);setExpanded(true);}}>{label}</button>)}</div>}
   {managementView?<><p className="text-xs text-text-secondary">Optional observations · no order restrictions</p>{expanded&&<>{!management.length&&<p className="text-xs text-text-secondary">No trade management conditions in this version.</p>}{management.map(c=>{const latest=managementObservations.filter(e=>e.tradeId===positionId&&e.conditionId===c.id).at(-1);return <ReviewAnswer key={c.id} condition={c} answer={latest?.answer} disabled={!canObserve} displayDisabled={!displayCanObserve} onChange={a=>onManagementAnswer(c.id,a)}/>;})}<p className="text-[10px] text-text-secondary">Changes are recorded at the current {liveMode?'Demo transaction session':'simulated'} time.{!liveMode?' You can complete or revise your assessment after closing.':''}</p></>}</>:<>
   {pending?<p className="text-xs text-text-secondary">{pending.strategyEvidence?'Working order · original assessment preserved':'Working order · checklist paused'}</p>:<div role="status" className={'text-xs min-h-[2rem] flex items-center '+(evaluation.eligible?'text-positive':mode==='lock'&&!armed&&!monitorOnly?'text-negative':'text-warning')}>{monitorOnly?(evaluation.eligible?'Checklist requirements met':'Checklist requirements not met / unknown'):evaluation.eligible?'Entry requirements met':mode==='lock'&&!armed?'Entry / add restricted':mode==='warn'?'Entry warning if submitted':mode==='off'?'Recording only · requirements not met':'One override armed'}</div>}
   {!!workingEntryCount&&!pending&&<p className="text-[10px] text-text-secondary">{workingEntryCount} working {workingEntryCount===1?'entry':'entries'} · original assessments preserved</p>}
   {expanded&&<>
    {['context','entry'].map(section=>{
     const items=evaluation.checks.filter(c=>c.section===section);
     if(!items.length)return null;
     return <div key={section} className="space-y-2"><h4 className="text-[11px] font-semibold text-text-secondary">{section==='context'?'Market context':'Entry conditions'}</h4>
      {items.map(c=><ReviewAnswer key={c.id} condition={c} answer={c.answer} disabled={!canEdit} displayDisabled={!displayCanEdit} onChange={a=>onAnswer(c.id,a)}/>)} 
     </div>;
    })}
    {!evaluation.checks.length&&<p className="text-xs text-text-secondary">No pre-entry conditions in this version. Management and exit conditions are for later review.</p>}
    {!!evaluation.optionalCount&&<div className="space-y-1"><div className="flex justify-between gap-1 text-[11px] text-text-secondary"><span>Optional confirmation</span><strong className="shrink-0 tabular-nums whitespace-nowrap">{Math.floor(evaluation.optionalPercent*10)/10}% / {strategy.definition.minimumOptionalPercent}%</strong></div><div className="h-1 rounded bg-bg-input overflow-hidden"><div className={'h-full rounded '+(evaluation.optionalPercent>=strategy.definition.minimumOptionalPercent?'bg-accent':'bg-warning')} style={{width:evaluation.optionalPercent+'%'}}/></div></div>}
    <div className="flex justify-between items-center gap-2 text-[10px] text-text-secondary"><span>{evaluation.unanswered} unanswered · {evaluation.notMet} mandatory unmet/unknown</span><button type="button" className={"text-accent underline "+(!displayCanEdit||!answers.length?"opacity-40":"")} disabled={!canEdit||!answers.length} onClick={onClear}>Clear</button></div>
   </>}
   {monitorOnly&&!phone&&<p className="text-[10px] text-text-secondary">{recordPracticeEntries?'RR Practice entries record original answers after acknowledgment. External orders are not recorded.':'Manual draft · no automatic execution association. Clear before a new setup.'}</p>}
   {!monitorOnly&&mode==='lock'&&!pending&&<div className={'space-y-1 '+(!locked?'invisible':'')} aria-hidden={!locked}><button type="button" className={secondary.replace('disabled:opacity-40',!displayCanEdit||!locked?'opacity-40':'')+' w-full'} disabled={!canEdit||!locked} onClick={onArm}>{armed?'Cancel next-order override':'Allow one deliberate override'}</button><p className={'text-[10px] text-warning '+(!armed?'invisible':'')}>The next entry still requires explicit confirmation. Personal risk limits remain in force.</p></div>}
  </>}</>}
  {choosing&&<AppModal title="Choose strategy" busy={busy} onCancel={()=>{if(!lock.current)setChoosing(false);}}>
   <div className="space-y-3"><p className="text-sm text-text-secondary">Choose a strategy and how its version is selected. {monitorOnly?(recordPracticeEntries?'The selected published version stays fixed until changed. RR Practice entry assessments are advisory only.':'The selected published version stays fixed for this monitoring session; no evidence is attached to external orders.'):liveMode?'The selected published version stays fixed for this temporary Demo session.':'Automatic policies resolve when opening a session while flat, without working orders.'}</p>
    <select aria-label="Published strategy" className="w-full rounded-lg border border-border bg-bg-input p-2 text-sm text-text-primary" value={choice} disabled={busy||loading} onChange={e=>{setChoice(e.target.value);setVersionNumber(null);setPolicy('preferred');}}>
     <option value="none">No strategy</option>
     {strategy&&!entries.some(s=>s.id===strategy.id)&&<option value={strategy.id}>{strategy.definition.name} (current)</option>}
     {entries.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
    {choice!=='none'&&<fieldset disabled={busy||detailsLoading} className="space-y-2"><legend className="text-sm font-medium mb-1">Version preference</legend>
     {[['preferred','Preferred version','Follow the version you designate on the Strategy page.'],['latest','Latest published version','Follow the newest published version.'],['fixed','Specific version','Keep this version until you manually change it.']].map(([id,label,description])=><label key={id} className="flex gap-2 items-start text-sm"><input type="radio" name="strategy-version-policy" checked={policy===id} onChange={()=>setPolicy(id)}/><span>{label}{policy===id&&<span className="block text-xs text-text-secondary">{description}</span>}</span></label>)}
     {policy==='fixed'&&<select aria-label="Specific strategy version" className="w-full rounded-lg border border-border bg-bg-input p-2 text-sm" value={versionNumber??''} onChange={e=>setVersionNumber(Number(e.target.value))}>{details?.versions.map(v=><option key={v.version} value={v.version}>v{v.version} — {v.definition.name}{v.version===details.preferredVersion?' (preferred)':''}</option>)}</select>}
     {detailsLoading&&<p className="text-xs text-text-secondary">Loading versions…</p>}
     {resolvedVersion&&details?.id===choice&&<div className="rounded-lg border border-border p-3 space-y-2"><h4 className="text-sm font-semibold">Version {resolvedVersion.version} · {resolvedVersion.definition.name}{resolvedVersion.version===details.preferredVersion?' · Preferred':''}</h4><p className="text-xs text-text-secondary">{resolvedVersion.sourceVersion?'Based on v'+resolvedVersion.sourceVersion:'Original version'}</p><p className="text-sm whitespace-pre-wrap break-words">{resolvedVersion.definition.changeNote||'No change note'}</p><details className="text-sm"><summary className="cursor-pointer text-accent">View full strategy</summary><div className="mt-2"><DefinitionView definition={resolvedVersion.definition}/></div></details></div>}
    </fieldset>}
    {loading&&<p className="text-xs text-text-secondary">Loading published strategies…</p>}
    {!loading&&!choices.length&&!error&&<p className="text-xs text-text-secondary">Create and publish a strategy on the Strategy page to use it here.</p>}
    {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
    <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setChoosing(false)}>Cancel</button><button type="button" className={primary} disabled={busy||!canChange||(choice!=='none'&&(loading||detailsLoading||!resolvedVersion||details?.id!==choice))} onClick={apply}>{busy?'Loading…':'Apply'}</button></div>
   </div>
  </AppModal>}
 </section>;
}
module.exports=ReplayStrategyPanel;
