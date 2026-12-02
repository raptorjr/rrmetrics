const {formatDateEST,formatDateTimeEST}=require('../../utils/dateUtils');
const {examples,disclaimer,copyExample}=require('../../utils/strategyExamples');
const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {AppModal,useConfirm}=require('../shared/AppModal');
const InfoTooltip=require('../shared/InfoTooltip');
const Icons=require('../shared/Icons');
const url='/api/strategies';
const primary='rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40';
const secondary='rounded-lg bg-bg-input border border-border px-3 py-2 text-sm text-text-primary disabled:opacity-40';
const input='w-full rounded-lg border border-border bg-bg-input px-3 py-2 text-sm text-text-primary disabled:opacity-50';
const sections=[['context','Market context'],['entry','Entry conditions'],['management','Trade management'],['exit','Exit conditions']];
const labels={required:'Required',optional:'Optional',prohibited:'Prohibited'};
const fresh=()=>({name:'',description:'',notes:'',changeNote:'',conditions:[],minimumOptionalPercent:0,enforcement:'off'});
const isOptional=c=>c.kind==='optional'&&['context','entry'].includes(c.section);
const copy=d=>JSON.parse(JSON.stringify(d));
const conditionId=()=> 'condition-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
async function request(path=url,method='GET',body){
 const res=await authFetch(path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const data=await res.json();if(!res.ok)throw Error(data.error||'Strategy request failed.');return data;
}
function DefinitionEditor({value,onChange,disabled}){
 const change=patch=>onChange({...value,...patch});
 const conditions=next=>change({conditions:next,minimumOptionalPercent:next.some(isOptional)?value.minimumOptionalPercent:0});
 const patchCondition=(id,patch)=>conditions(value.conditions.map(c=>c.id===id?{...c,...patch}:c));
 const move=(id,delta)=>{
  const at=value.conditions.findIndex(c=>c.id===id),same=value.conditions.map((c,i)=>c.section===value.conditions[at].section?i:-1).filter(i=>i>=0);
  const target=same[same.indexOf(at)+delta];if(target===undefined)return;
  const next=value.conditions.slice();[next[at],next[target]]=[next[target],next[at]];conditions(next);
 };
 return <fieldset disabled={disabled} className="space-y-4 min-w-0">
  <label className="block text-sm">Strategy name<input className={input+' mt-1'} autoFocus required maxLength={120} value={value.name} onChange={e=>change({name:e.target.value})}/></label>
  <label className="block text-sm">Description<textarea className={input+' mt-1'} rows={2} maxLength={4000} value={value.description} onChange={e=>change({description:e.target.value})} placeholder="What is the idea behind this strategy?"/></label>
  {sections.map(([key,title])=>{
   const list=value.conditions.filter(c=>c.section===key);
   return <section key={key} className="rounded-lg border border-border p-3 space-y-3">
    <div className="flex items-center justify-between flex-wrap gap-2"><h4 className="text-sm font-semibold">{title}</h4><button type="button" className="text-xs text-accent underline disabled:opacity-40" disabled={value.conditions.length>=100} onClick={()=>conditions([...value.conditions,{id:conditionId(),section:key,kind:'required',label:'',notes:''}])}>+ Add condition</button></div>
    {!list.length&&<p className="text-xs text-text-secondary">No conditions.</p>}
    {list.map((c,i)=><div key={c.id} className="space-y-2 border border-border rounded-lg p-2">
     <div className="flex flex-wrap gap-2 items-start"><input aria-label={title+' condition '+(i+1)} className={input+' flex-1 min-w-[160px]'} required maxLength={500} placeholder="Describe the condition" value={c.label} onChange={e=>patchCondition(c.id,{label:e.target.value})}/><select aria-label={'Condition '+(i+1)+' classification'} className="rounded-lg border border-border bg-bg-input text-sm px-2 py-2" value={c.kind} onChange={e=>patchCondition(c.id,{kind:e.target.value})}>{Object.entries(labels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></div>
     <textarea aria-label={'Condition '+(i+1)+' notes'} rows={1} maxLength={2000} className={input} placeholder="Clarification (optional)" value={c.notes} onChange={e=>patchCondition(c.id,{notes:e.target.value})}/>
     <div className="flex justify-end gap-3 text-xs"><button type="button" aria-label="Move condition up" disabled={i===0} className="text-text-secondary disabled:opacity-30" onClick={()=>move(c.id,-1)}>↑ Up</button><button type="button" aria-label="Move condition down" disabled={i===list.length-1} className="text-text-secondary disabled:opacity-30" onClick={()=>move(c.id,1)}>↓ Down</button><button type="button" className="text-negative" onClick={()=>conditions(value.conditions.filter(x=>x.id!==c.id))}>Remove</button></div>
    </div>)}
   </section>;
  })}
  <section className="space-y-3 rounded-lg border border-border p-3">
   <div className="flex items-center gap-2"><h4 className="text-sm font-semibold">Pre-trade checklist preferences</h4><InfoTooltip text="These settings describe your intended future checklist. Required conditions must be present, prohibited conditions must be absent, and the optional threshold only counts market context and entry conditions. Trade management and exit conditions are for later review. The replay workspace applies the selected published version's assistance settings."/></div>
   <label className="block text-sm">Minimum optional confirmation (%)<input type="number" step="1" min="0" max="100" required disabled={!value.conditions.some(isOptional)} className={input+' mt-1'} value={value.minimumOptionalPercent} onChange={e=>change({minimumOptionalPercent:e.target.value===''?'':Number(e.target.value)})}/></label>
   <label className="block text-sm">Assistance<select className={input+' mt-1'} value={value.enforcement} onChange={e=>change({enforcement:e.target.value})}><option value="off">Record only</option><option value="warn">Warning</option><option value="lock">Enforced</option></select></label>
   <p className="text-xs text-text-secondary">Publishing a version does not automatically make it preferred.</p>
  </section>
  <label className="block text-sm">Strategy notes<textarea className={input+' mt-1'} rows={4} maxLength={12000} value={value.notes} onChange={e=>change({notes:e.target.value})}/></label>
  <label className="block text-sm">Version change note<textarea className={input+' mt-1'} rows={2} maxLength={2000} value={value.changeNote} onChange={e=>change({changeNote:e.target.value})} placeholder="What changed and why?"/></label>
 </fieldset>;
}
function DefinitionView({definition:d}){
 return <div className="space-y-3 text-sm">
  {d.description&&<p className="text-text-secondary whitespace-pre-wrap break-words">{d.description}</p>}
  {sections.map(([id,label])=><section key={id} className="space-y-2"><h4 className="font-semibold">{label}</h4>{d.conditions.filter(c=>c.section===id).length===0?<p className="text-xs text-text-secondary">No conditions.</p>:d.conditions.filter(c=>c.section===id).map(c=><div key={c.id} className="rounded-lg border border-border p-2"><div className="flex justify-between gap-2"><span className="break-words min-w-0">{c.label}</span><span className={'text-xs shrink-0 '+(c.kind==='prohibited'?'text-negative':c.kind==='required'?'text-accent':'text-text-secondary')}>{labels[c.kind]}</span></div>{c.notes&&<p className="text-xs text-text-secondary whitespace-pre-wrap break-words mt-1">{c.notes}</p>}</div>)}</section>)}
  <p className="text-text-secondary text-xs">Optional confirmation: {d.minimumOptionalPercent}% · Assistance: {{off:'Record only',warn:'Warning',lock:'Enforced'}[d.enforcement]} </p>
  {d.notes&&<div><h4 className="font-semibold">Notes</h4><p className="whitespace-pre-wrap break-words text-text-secondary">{d.notes}</p></div>}
  {d.changeNote&&<div><h4 className="font-semibold">Version change</h4><p className="whitespace-pre-wrap break-words text-text-secondary">{d.changeNote}</p></div>}
 </div>;
}
function VersionTree({versions,preferred,onSelect,busy}){
 const children=new Map();
 for(const v of [...versions].sort((a,b)=>a.version-b.version)){const parent=v.sourceVersion??null;children.set(parent,[...(children.get(parent)||[]),v]);}
 const render=(parent,depth=0)=>(children.get(parent)||[]).map(v=><div key={v.version} className={depth>0&&depth<=5?'border-l border-border pl-2 sm:pl-3':''}><button type="button" className="rounded-lg border border-border p-3 text-left w-full space-y-1 hover:border-accent" disabled={busy} onClick={()=>onSelect(v)}><div className="flex flex-wrap justify-between gap-2 text-sm"><strong>Version {v.version} · {v.definition.name}</strong>{v.version===preferred&&<span className="text-xs text-accent">Preferred</span>}</div><p className="text-xs text-text-secondary">{v.sourceVersion?'Based on v'+v.sourceVersion:'Original version'} · {formatDateEST(v.publishedAt)}</p><p className="text-xs text-text-secondary break-words whitespace-pre-wrap">{v.definition.changeNote||'No change note'}</p></button><div className="mt-2 space-y-2">{render(v.version,depth+1)}</div></div>);
 return <div className="space-y-2">{render(null)}</div>;
}
function StrategyCatalogue(){
 const [list,setList]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[detail,setDetail]=useState(null),[draft,setDraft]=useState(null),[showVersion,setShowVersion]=useState(null),[showArchived,setShowArchived]=useState(false),[busy,setBusy]=useState(false),[dialogError,setDialogError]=useState('');
 const lock=useRef(false),alive=useRef(false),askConfirm=useConfirm();
 const load=async()=>{setLoading(true);setError('');try{const data=await request();if(alive.current)setList(data.strategies);}catch(e){if(alive.current)setError(e.message);}finally{if(alive.current)setLoading(false);}};
 useEffect(()=>{alive.current=true;void load();return()=>{alive.current=false;};},[]);
 const task=async(fn,dialog=false)=>{
  if(lock.current)return false;lock.current=true;setBusy(true);setError('');setDialogError('');
  try{await fn();return true;}catch(e){if(alive.current)(dialog?setDialogError:setError)(e.message);return false;}finally{lock.current=false;if(alive.current)setBusy(false);}
 };
 const open=entry=>task(async()=>{const {strategy}=await request(url+'/'+encodeURIComponent(entry.id));if(alive.current){setDetail(strategy);setShowVersion(null);}});
 const mutate=async(action,extras={})=>task(async()=>{
  const {strategy}=await request(url+'/'+encodeURIComponent(detail.id),'PUT',{action,revision:detail.revision,...extras});
  if(alive.current){setDetail(strategy);setDraft(null);setShowVersion(null);await load();}
 },true);
 const save=async e=>{
  e.preventDefault();if(!draft)return;
  if(detail)await mutate('saveDraft',{definition:draft});
  else await task(async()=>{const {strategy}=await request(url,'POST',draft);if(alive.current){setDraft(null);setDetail(strategy);await load();}},true);
 };
 const discard=async()=>{
  if(await askConfirm({title:'Discard draft?',message:'Discard the saved unpublished draft? Published versions remain unchanged.',danger:true,confirmLabel:'Discard draft'}))await mutate('discardDraft');
 };
 const publish=async()=>{
  if(await askConfirm({title:'Publish strategy version?',message:'The saved draft becomes an immutable version. You can create another draft later without changing this version.',confirmLabel:'Publish version'}))await mutate('publish');
 };
 const close=async()=>{
  if(lock.current)return;
  if(draft){
   const initial=detail?.draft??fresh();
   if(JSON.stringify(draft)!==JSON.stringify(initial)&&!(await askConfirm({title:'Discard unsaved changes?',message:'Your last saved draft will remain. Unsaved changes in this editor will be lost.',confirmLabel:'Discard changes',danger:true})))return;
   setDraft(null);
  }else if(showVersion)setShowVersion(null);
  else setDetail(null);
  setDialogError('');
 };
 const [examplesOpen,setExamplesOpen]=useState(false),[examplePreview,setExamplePreview]=useState(null);
 const startExample=id=>{setExamplePreview(null);setDetail(null);setShowVersion(null);setDialogError('');setDraft(copyExample(id));};
 const visible=list.filter(s=>showArchived||!s.archived);
 return <section className="space-y-4">
  <div className="flex flex-wrap justify-between items-center gap-2">
   <div><h2 className="text-lg font-semibold text-text-primary">Strategies</h2><p className="text-sm text-text-secondary">Develop your setups, save drafts and publish versions for future trading.</p></div>
   <button type="button" className={primary} disabled={loading||busy||!!error} onClick={()=>{setDetail(null);setShowVersion(null);setDialogError('');setDraft(fresh());}}>+ Create strategy</button>
  </div>
  <label className="flex items-center gap-2 text-sm text-text-secondary"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/>Show archived strategies</label>
  {error&&<div role="alert" className="text-sm text-negative space-y-2"><p>{error}</p><button className={secondary} disabled={busy} onClick={load}>Reload catalogue</button></div>}
  {loading?<p className="text-sm text-text-secondary">Loading strategies…</p>:!visible.length?<div className="rounded-xl border border-border bg-bg-surface p-6 text-sm text-text-secondary">No strategies yet. Create your first draft when you are ready.</div>:<div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
   {visible.map(s=><button type="button" key={s.id} disabled={busy} onClick={()=>open(s)} className="text-left rounded-xl border border-border bg-bg-surface p-4 space-y-3 hover:border-accent disabled:opacity-50">
    <div className="flex items-center gap-2"><Icons.Target className="w-5 h-5 text-accent shrink-0"/><strong className="text-sm break-words min-w-0">{s.name}</strong><span className="ml-auto shrink-0 text-xs text-text-secondary">{s.archived?'Archived':s.hasDraft?'Draft':'Published'}</span></div>
    <p className="text-sm text-text-secondary line-clamp-3 break-words">{s.description||'No description'}</p>
    <p className="text-xs text-text-secondary">{s.latestVersion?'Version '+s.latestVersion:'Unpublished'}{s.latestVersion&&s.hasDraft?' · New draft':''} · {s.conditionCount} conditions</p>
   </button>)}
  </div>}
  <section className="rounded-xl border border-border bg-bg-surface p-4 space-y-3">
   <button type="button" aria-expanded={examplesOpen} className="w-full text-left flex justify-between gap-2 items-center" onClick={()=>setExamplesOpen(v=>!v)}><span className="font-semibold text-sm">Educational strategy examples</span><span className="text-xs text-text-secondary">{examplesOpen?'Hide':'Show'} · {examples.length} examples</span></button>
   <p className="text-xs text-text-secondary">{disclaimer}</p>
   {examplesOpen&&<div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">{examples.map(e=><div key={e.id} className="rounded-lg border border-border p-3 space-y-2"><div className="flex items-center justify-between gap-2"><strong className="text-sm">{e.definition.name}</strong><span className="text-[10px] text-text-secondary">Example</span></div><p className="text-xs text-text-secondary">{e.definition.description}</p><p className="text-xs text-text-secondary">{e.definition.conditions.length} conditions · Read only</p><div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setExamplePreview(e)}>View example</button><button type="button" className={primary} disabled={busy||loading||!!error} onClick={()=>startExample(e.id)}>Create draft</button></div></div>)}</div>}
  </section>
  {examplePreview&&<AppModal title={examplePreview.definition.name+' · Example'} wide onCancel={()=>setExamplePreview(null)}><div className="space-y-3"><p className="rounded-lg border border-border p-3 text-sm text-text-secondary">{disclaimer}</p><DefinitionView definition={examplePreview.definition}/><div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={()=>setExamplePreview(null)}>Close</button><button type="button" className={primary} disabled={busy||loading||!!error} onClick={()=>startExample(examplePreview.id)}>Create from example</button></div></div></AppModal>}
  {(detail||draft)&&<AppModal title={draft?(detail?'Edit strategy draft':'Create strategy'):showVersion?(showVersion.version?'Published version '+showVersion.version:'Saved draft'):detail.draft?.name??detail.versions[0]?.definition.name??'Strategy'} wide busy={busy} onCancel={close}>
   {draft?<form className="space-y-4" onSubmit={save}><DefinitionEditor value={draft} onChange={setDraft} disabled={busy}/>{dialogError&&<p role="alert" className="text-sm text-negative">{dialogError}</p>}<div className="flex justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={close}>Cancel</button><button className={primary} disabled={busy||!draft.name.trim()||draft.conditions.some(c=>!c.label.trim())}>Save draft</button></div></form>:
    showVersion?<div className="space-y-3"><p className="text-xs text-text-secondary">{showVersion.version?'Read-only · Published '+formatDateTimeEST(showVersion.publishedAt):'Saved draft · Not published'}{showVersion.sourceVersion?' · Based on v'+showVersion.sourceVersion:''}{showVersion.version===detail.preferredVersion?' · Preferred':''}</p><DefinitionView definition={showVersion.definition}/>{dialogError&&<p role="alert" className="text-sm text-negative">{dialogError}</p>}<div className="flex justify-end flex-wrap gap-2"><button type="button" className={secondary} disabled={busy} onClick={close}>Back</button>{showVersion.version&&!detail.archived&&showVersion.version!==detail.preferredVersion&&<button type="button" className={secondary} disabled={busy} onClick={()=>mutate('setPreferred',{version:showVersion.version})}>Set as preferred</button>}{showVersion.version&&!detail.archived&&!detail.draft&&<button type="button" className={primary} disabled={busy} onClick={()=>mutate('startDraft',{sourceVersion:showVersion.version})}>Create draft from this version</button>}</div></div>:
    <div className="space-y-4">
     {detail.archived&&<p className="text-sm text-text-secondary">Archived — preserved for historical reference.</p>}
     {detail.draft&&<section className="rounded-lg border border-border p-3 space-y-2"><h4 className="font-semibold text-sm">Saved draft{detail.draftSourceVersion?' · Based on v'+detail.draftSourceVersion:''}</h4><p className="text-xs text-text-secondary">{detail.draft.conditions.length} conditions · Not published</p><p className="text-sm text-text-secondary break-words whitespace-pre-wrap">{detail.draft.description}</p>{detail.archived&&<button type="button" className={secondary} disabled={busy} onClick={()=>setShowVersion({definition:detail.draft,sourceVersion:detail.draftSourceVersion})}>View saved draft</button>}{!detail.archived&&<div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setDraft(copy(detail.draft))}>Edit draft</button><button type="button" className={primary} disabled={busy} onClick={publish}>Publish version</button>{detail.versions.length>0&&<button type="button" className="text-negative text-xs" disabled={busy} onClick={discard}>Discard draft</button>}</div>}</section>}
     <section className="space-y-2"><h4 className="text-sm font-semibold">Version history</h4>{!detail.versions.length&&<p className="text-xs text-text-secondary">No published versions yet.</p>}<VersionTree versions={detail.versions} preferred={detail.preferredVersion} onSelect={setShowVersion} busy={busy}/></section>
     {dialogError&&<p role="alert" className="text-sm text-negative">{dialogError}</p>}
     <div className="flex flex-wrap justify-between gap-2"><button type="button" className={secondary} disabled={busy} onClick={async()=>{if(detail.archived)await mutate('restore');else if(await askConfirm({title:'Archive strategy?',message:'The draft and all published versions will be preserved. You can restore the strategy later.',confirmLabel:'Archive'}))await mutate('archive');}}>{detail.archived?'Restore strategy':'Archive strategy'}</button><div className="flex gap-2 flex-wrap">{!detail.archived&&!detail.draft&&detail.versions.length>0&&<button type="button" className={primary} disabled={busy} onClick={()=>mutate('startDraft',{sourceVersion:detail.preferredVersion??detail.versions[0].version})}>New draft</button>}<button type="button" className={secondary} disabled={busy} onClick={close}>Close</button></div></div>
    </div>}
  </AppModal>}
 </section>;
}
module.exports=StrategyCatalogue;
module.exports.DefinitionView=DefinitionView;
