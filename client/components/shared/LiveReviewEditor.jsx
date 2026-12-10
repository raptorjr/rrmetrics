const React=require('react');
const {useEffect,useState,useRef,useImperativeHandle,forwardRef}=React;
const {authFetch}=require('../../helper');
const {useConfirm}=require('./AppModal');
const ReviewAnswer=require('./ReviewAnswer');
const {setAnswer}=require('../../../server/src/shared/strategy-checklist');
const secondary='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
const primary='rounded bg-accent text-accent-text px-3 py-2 text-xs font-semibold disabled:opacity-40';
const refKey=ref=>ref?JSON.stringify([ref.id,ref.version]):'';
const draftOf=r=>({fingerprint:r.fingerprint,revision:r.revision,notes:r.notes,completed:r.completed,strategyRef:r.strategyRef,answers:r.answers});
async function json(url,options){
 const res=await authFetch(url,options),data=await res.json();if(!res.ok)throw Error(data.error||'Review request failed.');return data;
}
const LiveReviewEditor=forwardRef(function LiveReviewEditor({trade,connectionId,accountId,onClose,onSaved},ref){
 const [draft,setDraft]=useState(null),[previous,setPrevious]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [choices,setChoices]=useState([]),[choiceError,setChoiceError]=useState(''),[definition,setDefinition]=useState(null),[definitionError,setDefinitionError]=useState('');
 const saved=useRef(null),lock=useRef(false),alive=useRef(true),askConfirm=useConfirm();
 const fingerprint=trade.reviewSummary?.fingerprint;
 const request=(action,review,signal)=>json('/api/live/journal-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,accountId,positionKey:trade.id,fingerprint,action,...(review?{review}:{})}),signal});
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  const controller=new AbortController();setDraft(null);setPrevious(null);setError('');saved.current=null;
  request('read',null,controller.signal).then(data=>{
   if(controller.signal.aborted)return;
   if(data.positionKey!==trade.id||data.review?.fingerprint!==fingerprint)throw Error('Trade identity changed. Refresh history.');
   const next=draftOf(data.review);saved.current=JSON.stringify(next);setDraft(next);setPrevious(data.previousReview??null);
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
  return()=>controller.abort();
 },[connectionId,accountId,trade.id,fingerprint,reload]);
 useEffect(()=>{
  const controller=new AbortController();setChoiceError('');
  json('/api/strategies/published',{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setChoices(data.strategies??[]);}).catch(()=>{if(!controller.signal.aborted)setChoiceError('Strategy catalogue unavailable. Notes can still be saved.');});
  return()=>controller.abort();
 },[reload]);
 const selectedRef=draft?.strategyRef,selectedKey=refKey(selectedRef);
 useEffect(()=>{
  const controller=new AbortController();setDefinition(null);setDefinitionError('');
  if(selectedRef)json('/api/strategies/'+encodeURIComponent(selectedRef.id)+'/versions/'+selectedRef.version,{signal:controller.signal}).then(data=>{
   if(!controller.signal.aborted&&refKey(data.strategy)===selectedKey)setDefinition(data.strategy);
  }).catch(()=>{if(!controller.signal.aborted)setDefinitionError('Strategy version unavailable. Existing answers are retained.');});
  return()=>controller.abort();
 },[selectedKey,reload]);
 const dirty=!!draft&&JSON.stringify(draft)!==saved.current;
 const discard=async()=>!dirty||await askConfirm({title:'Discard unsaved Live review changes?',message:'Saved reviews and original trading evidence remain unchanged.',confirmLabel:'Discard changes',danger:true});
 const close=async()=>{if(!lock.current&&await discard())onClose();};
 useImperativeHandle(ref,()=>({close}));
 const changeStrategy=async key=>{
  if(!draft||lock.current||key===selectedKey)return;
  if(draft.answers.length&&!(await askConfirm({title:'Change retrospective strategy?',message:'Changing the strategy version clears the current retrospective answers, but keeps your notes.',confirmLabel:'Change strategy',danger:true})))return;
  const choice=choices.find(s=>refKey(s)===key);
  if(key&&!choice)return;
  setDraft(d=>({...d,strategyRef:choice?{id:choice.id,version:choice.version}:null,answers:[],completed:false}));
 };
 const save=async completed=>{
  if(lock.current||!draft)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const data=await request('save',{...draft,completed});
   if(data.positionKey!==trade.id||data.review?.fingerprint!==fingerprint)throw Error('Saved review identity did not match.');
   if(!alive.current)return;
   const next=draftOf(data.review);saved.current=JSON.stringify(next);setDraft(next);onSaved?.(data.review);
  }catch(e){if(alive.current)setError(e.message);}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 };
 const reloadDraft=async()=>{if(!lock.current&&await discard())setReload(n=>n+1);};
 const options=selectedRef&&!choices.some(s=>refKey(s)===selectedKey)?[...choices,{...selectedRef,name:definition?.definition?.name??'Saved strategy'}]:choices;
 const sections=['context','entry','management','exit'];
 const currentDefinition=definition&&refKey(definition)===selectedKey?definition.definition:null;
 return <section className="space-y-3 border-t border-border pt-3">
  <div className="flex items-center justify-between gap-2"><h4 className="font-semibold text-sm">Retrospective review</h4>{draft&&<span className="text-xs text-text-secondary">{dirty?'Unsaved changes':draft.completed?'Reviewed':draft.revision?'Draft saved':'Not reviewed'}</span>}</div>
  {error&&<p role="alert" className="text-xs text-negative">{error} <button type="button" disabled={busy} className="underline" onClick={reloadDraft}>Reload saved review</button></p>}
  {previous&&<details className="rounded border border-border p-2 text-xs space-y-2"><summary className="text-warning">Previous execution version — review retained</summary><p>These notes and answers belong to the earlier execution set. They are not applied to the corrected trade.</p><p className="whitespace-pre-wrap break-words">{previous.notes||'No notes.'}</p>{previous.strategyRef&&<p>Strategy version {previous.strategyRef.version} · {previous.answers.length} saved answer(s)</p>}</details>}
  {!draft?!error&&<p className="text-xs text-text-secondary">Loading saved review…</p>:<>
   <label className="block text-xs space-y-1"><span>Notes</span><textarea aria-label="Live review notes" rows={5} maxLength={12000} disabled={busy} value={draft.notes} onChange={e=>setDraft(d=>({...d,notes:e.target.value,completed:false}))} className="w-full rounded border border-border bg-bg-input p-2 text-sm"/></label>
   <label className="block text-xs space-y-1"><span>Strategy for retrospective assessment</span><select aria-label="Retrospective strategy version" disabled={busy} value={selectedKey} onChange={e=>void changeStrategy(e.target.value)} className="w-full rounded border border-border bg-bg-input p-2">
    <option value="">No strategy</option>{options.map(s=><option key={refKey(s)} value={refKey(s)}>{s.name} · v{s.version}</option>)}
   </select></label>
   <p className="text-[11px] text-text-secondary">Select the version you wish to assess against. These answers describe your assessment now, not a pre-order checklist. Entry answers apply to the overall round trip.</p>
   {(choiceError||definitionError)&&<p role="status" className="text-xs text-warning">{definitionError||choiceError}</p>}
   {selectedRef&&currentDefinition&&sections.map(section=>{
    const conditions=currentDefinition.conditions.filter(c=>c.section===section);
    return conditions.length>0&&<details key={section} open={section==='entry'} className="border border-border rounded p-2 space-y-2"><summary className="text-xs capitalize">{section}</summary>{conditions.map(c=><ReviewAnswer key={c.id} condition={c} answer={draft.answers.find(a=>a.id===c.id)?.answer} disabled={busy} onChange={a=>setDraft(d=>({...d,completed:false,answers:setAnswer(d.answers,c.id,a)}))}/>)}</details>;
   })}
   <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>save(false)}>Save draft</button><button type="button" className={primary} disabled={busy} onClick={()=>save(true)}>{busy?'Saving…':'Mark reviewed'}</button></div>
  </>}
 </section>;
});
module.exports=LiveReviewEditor;
