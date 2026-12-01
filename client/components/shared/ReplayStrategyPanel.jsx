const ReviewAnswer=require('./ReviewAnswer');
const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {AppModal}=require('./AppModal');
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
function ReplayStrategyPanel({selection,unavailable,canChange,canEdit,pending,armed,onArm,onSelect,onAnswer,onClear,onPause,position,managementObservations=[],onManagementAnswer,canObserve}){
 const {strategy,answers}=selection;
 const [expanded,setExpanded]=useState(true),[choosing,setChoosing]=useState(false),[choices,setChoices]=useState([]),[choice,setChoice]=useState('none'),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 const [view,setView]=useState('entry');
 const positionId=position?.id??null;
 const original=position?.fills?.find(f=>f.kind==='entry')?.strategyEvidence;
 const canManage=!!original&&original.strategyId===strategy?.id&&original.version===strategy?.version;
 useEffect(()=>{setView(canManage?'management':'entry');},[positionId,canManage]);
 const management=strategy?.definition.conditions.filter(c=>c.section==='management')??[];
 const managementView=canManage&&view==='management';
 useEffect(()=>{
  if(!choosing)return;
  let alive=true;setLoading(true);setError('');setChoices([]);setChoice(key(strategy));
  request('/api/strategies/published').then(data=>{if(alive)setChoices(data.strategies);}).catch(e=>{if(alive)setError(e.message);}).finally(()=>{if(alive)setLoading(false);});
  return()=>{alive=false;};
 },[choosing]);
 const apply=async()=>{
  if(lock.current||!canChange)return;
  lock.current=true;setBusy(true);setError('');
  try{
   if(choice===key(strategy)&&!unavailable){setChoosing(false);return;}
   if(choice==='none')onSelect(null);
   else{
    const selected=choices.find(s=>key(s)===choice);
    if(!selected)throw Error('Choose a published strategy version.');
    const {strategy:version}=await request('/api/strategies/'+encodeURIComponent(selected.id)+'/versions/'+selected.version);
    if(version.archived)throw Error('This strategy was archived. Choose another version.');
    onSelect(version);
   }
   setExpanded(true);setChoosing(false);
  }catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 const evaluation=strategy?evaluateChecklist(strategy.definition,pending?.strategyEvidence?.answers??answers):null;
 const mode=strategy?.definition.enforcement;
 const locked=mode==='lock'&&!evaluation?.eligible;
 const entries=choices.filter(s=>!strategy||key(s)!==key(strategy));
 return <section className="shrink-0 rounded-lg border border-border bg-bg-surface p-3 space-y-2">
  <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-1"><h3 className="text-sm font-semibold">Strategy</h3><InfoTooltip text="Select a published strategy if you want to use a checklist. Yes and No describe whether a condition is present; a prohibited condition is satisfied by No. Unanswered is unknown, not a failed assessment. Optional confirmation uses all optional pre-entry conditions as the denominator. Each new entry or scale-in records its own answers at order submission. Answers clear after submission, not after a pending order fills. Reductions and protective exits never require a checklist."/></div><button type="button" className="text-xs text-accent underline disabled:opacity-40" disabled={!canChange} onClick={()=>{onPause();setChoosing(true);}}>{strategy||unavailable?'Change':'Choose'}</button></div>
  {unavailable?<p role="alert" className="text-xs text-negative">Saved strategy unavailable. Choose a strategy or No strategy while flat.</p>:!strategy?<p className="text-xs text-text-secondary">No strategy selected · unrestricted by checklist</p>:<>
   <div className="flex items-start gap-2"><div className="flex-1 min-w-0"><p className="text-sm font-medium break-words">{strategy.definition.name} · v{strategy.version}</p><p className="text-xs text-text-secondary">{modeLabel[mode]}{strategy.archived?' · Archived version':''}</p></div><button type="button" className="text-xs text-text-secondary" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Hide':'Show'} checklist</button></div>
   {canManage&&<div role="group" aria-label="Strategy view" className="flex bg-bg-input rounded p-0.5 gap-0.5">{[['entry','Entry checklist'],['management','Trade management']].map(([id,label])=><button key={id} type="button" aria-pressed={view===id} className={'flex-1 min-w-0 h-8 rounded text-[10px] '+(view===id?'bg-bg-surface text-text-primary':'text-text-secondary')} onClick={()=>{setView(id);setExpanded(true);}}>{label}</button>)}</div>}
   {managementView?<><p className="text-xs text-text-secondary">Optional observations · no order restrictions</p>{expanded&&<>{!management.length&&<p className="text-xs text-text-secondary">No trade management conditions in this version.</p>}{management.map(c=>{const latest=managementObservations.filter(e=>e.tradeId===positionId&&e.conditionId===c.id).at(-1);return <ReviewAnswer key={c.id} condition={c} answer={latest?.answer} disabled={!canObserve} onChange={a=>onManagementAnswer(c.id,a)}/>;})}<p className="text-[10px] text-text-secondary">Changes are recorded at the current simulated time. You can complete or revise your assessment after closing.</p></>}</>:<>
   {pending?<p className="text-xs text-text-secondary">{pending.strategyEvidence?'Working order · original assessment preserved':'Working order · checklist paused'}</p>:<div role="status" className={'text-xs min-h-[2rem] flex items-center '+(evaluation.eligible?'text-positive':mode==='lock'&&!armed?'text-negative':'text-warning')}>{evaluation.eligible?'Entry requirements met':mode==='lock'&&!armed?'Entry / add restricted':mode==='warn'?'Entry warning if submitted':mode==='off'?'Recording only · requirements not met':'One override armed'}</div>}
   {expanded&&<>
    {['context','entry'].map(section=>{
     const items=evaluation.checks.filter(c=>c.section===section);
     if(!items.length)return null;
     return <div key={section} className="space-y-2"><h4 className="text-[11px] font-semibold text-text-secondary">{section==='context'?'Market context':'Entry conditions'}</h4>
      {items.map(c=><div key={c.id} className="space-y-1">
       <div className="flex items-start justify-between gap-1"><span className="text-xs break-words min-w-0">{c.label}</span><span className={'text-[10px] shrink-0 '+(c.kind==='prohibited'?'text-negative':'text-text-secondary')}>{c.kind==='required'?'Required':c.kind==='optional'?'Optional':'Prohibited'}</span></div>
       {c.notes&&<p className="text-[10px] text-text-secondary whitespace-pre-wrap break-words">{c.notes}</p>}
       <div role="group" aria-label={c.label} className="flex rounded bg-bg-input p-0.5 gap-0.5">
        {['unknown','yes','no'].map(a=><button key={a} type="button" disabled={!canEdit} aria-pressed={a===c.answer} onClick={()=>onAnswer(c.id,a)} className={'flex-1 min-w-0 h-8 rounded border px-1 text-[10px] leading-none whitespace-nowrap disabled:opacity-50 '+(a===c.answer?(a==='unknown'?'bg-bg-surface text-text-primary border-border':c.satisfied?'bg-positive/10 text-positive border-transparent':c.kind==='optional'?'bg-bg-surface text-text-secondary border-border':'bg-negative/10 text-negative border-transparent'):'border-transparent text-text-secondary hover:text-text-primary')}>{a==='unknown'?'Unanswered':a==='yes'?'Yes':'No'}</button>)}
       </div>
      </div>)}
     </div>;
    })}
    {!evaluation.checks.length&&<p className="text-xs text-text-secondary">No pre-entry conditions in this version. Management and exit conditions are for later review.</p>}
    {!!evaluation.optionalCount&&<div className="space-y-1"><div className="flex justify-between gap-1 text-[11px] text-text-secondary"><span>Optional confirmation</span><strong className="shrink-0 tabular-nums whitespace-nowrap">{Math.floor(evaluation.optionalPercent*10)/10}% / {strategy.definition.minimumOptionalPercent}%</strong></div><div className="h-1 rounded bg-bg-input overflow-hidden"><div className={'h-full rounded '+(evaluation.optionalPercent>=strategy.definition.minimumOptionalPercent?'bg-accent':'bg-warning')} style={{width:evaluation.optionalPercent+'%'}}/></div></div>}
    <div className="flex justify-between items-center gap-2 text-[10px] text-text-secondary"><span>{evaluation.unanswered} unanswered · {evaluation.notMet} mandatory unmet/unknown</span><button type="button" className="text-accent underline disabled:opacity-40" disabled={!canEdit||!answers.length} onClick={onClear}>Clear</button></div>
   </>}
   {mode==='lock'&&!pending&&<div className={'space-y-1 '+(!locked?'invisible':'')} aria-hidden={!locked}><button type="button" className={secondary+' w-full'} disabled={!canEdit||!locked} onClick={onArm}>{armed?'Cancel next-order override':'Allow one deliberate override'}</button><p className={'text-[10px] text-warning '+(!armed?'invisible':'')}>The next entry still requires explicit confirmation. Personal risk limits remain in force.</p></div>}
  </>}</>}
  {choosing&&<AppModal title="Choose strategy" busy={busy} onCancel={()=>{if(!lock.current)setChoosing(false);}}>
   <div className="space-y-3"><p className="text-sm text-text-secondary">Only published versions can be selected. Choose No strategy to trade without checklist assistance. Publishing a new version never changes an existing selection.</p>
    <select aria-label="Published strategy version" className="w-full rounded-lg border border-border bg-bg-input p-2 text-sm text-text-primary" value={choice} disabled={busy||loading} onChange={e=>setChoice(e.target.value)}>
     <option value="none">No strategy</option>
     {strategy&&<option value={key(strategy)}>{strategy.definition.name} · v{strategy.version} (current)</option>}
     {entries.map(s=><option key={key(s)} value={key(s)}>{s.name} · v{s.version}</option>)}
    </select>
    {loading&&<p className="text-xs text-text-secondary">Loading published strategies…</p>}
    {!loading&&!choices.length&&!error&&<p className="text-xs text-text-secondary">Create and publish a strategy on the Strategy page to use it here.</p>}
    {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
    <div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setChoosing(false)}>Cancel</button><button type="button" className={primary} disabled={busy||!canChange||(loading&&choice!=='none')} onClick={apply}>{busy?'Loading…':'Apply'}</button></div>
   </div>
  </AppModal>}
 </section>;
}
module.exports=ReplayStrategyPanel;
