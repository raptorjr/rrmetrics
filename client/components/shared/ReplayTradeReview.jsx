const React=require('react');
const {useState,useEffect,useRef}=React;
const {authFetch}=require('../../helper');
const {AppModal,useConfirm}=require('./AppModal');
const ReviewAnswer=require('./ReviewAnswer');
const {setAnswer}=require('../../../server/src/shared/strategy-checklist');
const {practiceTimeLabel}=require('../../utils/replayPracticeMask');
const secondary='rounded-lg border border-border bg-bg-input px-3 py-2 text-sm disabled:opacity-40';
const primary='rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40';
const versionKey=e=>e.strategyId+':'+e.version;
const display=a=>a==='yes'?'Yes':a==='no'?'No':'Unanswered';
const empty=()=>({revision:0,notes:'',completed:false,answers:[],entryReviews:[]});
async function request(path,method='GET',body){
 const res=await authFetch(path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const data=await res.json();if(!res.ok)throw Error(data.error||'Review request failed.');return data;
}
function ReplayTradeReview({trade,session,observations=session.checkpoint?.managementObservations??[],onClose}){
 const [draft,setDraft]=useState(null),[versions,setVersions]=useState({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showResult,setShowResult]=useState(false);
 const initial=useRef(null),lock=useRef(false),askConfirm=useConfirm();
 const entries=trade.fills.filter(f=>f.kind==='entry'&&f.strategyEvidence);
 const first=trade.fills.find(f=>f.kind==='entry')?.strategyEvidence;
 const url='/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)+'/reviews';
 useEffect(()=>{
  let alive=true;
  const load=async()=>{
   try{
    const refs=[...new Map(entries.map(f=>[versionKey(f.strategyEvidence),f.strategyEvidence])).values()];
    const [data,...definitions]=await Promise.all([request(url),...refs.map(e=>request('/api/strategies/'+encodeURIComponent(e.strategyId)+'/versions/'+e.version))]);
    if(!alive)return;
    const saved=data.reviews.find(r=>r.tradeId===trade.id);
    const next=saved?{revision:saved.revision,notes:saved.notes,completed:saved.completed,answers:saved.answers,entryReviews:saved.entryReviews}:empty();
    initial.current=JSON.stringify(next);setVersions(Object.fromEntries(definitions.map(d=>[d.strategy.id+':'+d.strategy.version,d.strategy])));setDraft(next);
   }catch(e){if(alive)setError(e.message);}
  };void load();return()=>{alive=false;};
 },[session.id,trade.id]);
 const close=async()=>{
  if(lock.current)return;
  if(draft&&JSON.stringify(draft)!==initial.current&&!(await askConfirm({title:'Discard unsaved review changes?',message:'Your previous saved review and original trading evidence remain unchanged.',confirmLabel:'Discard changes',danger:true})))return;
  onClose();
 };
 const changeEntry=(orderId,id,answer)=>setDraft(d=>{
  const prior=d.entryReviews.find(r=>r.orderId===orderId),answers=setAnswer(prior?.answers??[],id,answer);
  return {...d,entryReviews:[...d.entryReviews.filter(r=>r.orderId!==orderId),...(answers.length?[{orderId,answers}]:[])]};
 });
 const save=async completed=>{
  if(lock.current||!draft)return;
  lock.current=true;setBusy(true);setError('');
  try{const data=await request(url+'/'+encodeURIComponent(trade.id),'PUT',{...draft,completed});initial.current=JSON.stringify({...draft,revision:data.review.revision,completed});onClose();}
  catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 const definition=first?versions[versionKey(first)]?.definition:null;
 return <AppModal title="Trade review" wide busy={busy} onCancel={close}>
  <div className="space-y-4">
   <div className="flex flex-wrap justify-between gap-2 text-xs text-text-secondary"><span>{trade.direction.toUpperCase()} · {practiceTimeLabel(trade.entryTime,session)} – {practiceTimeLabel(trade.exitTime,session)}</span><button type="button" className="text-accent underline" onClick={()=>setShowResult(v=>!v)}>{showResult?'Hide P/L':'Show P/L'}</button></div>
   {showResult&&<p className={'text-sm font-semibold '+(trade.pnl<0?'text-negative':'text-positive')}>{trade.pnl.toLocaleString(undefined,{style:'currency',currency:'USD'})}</p>}
   <p className="text-xs text-text-secondary">Review at your own pace. Original observations are read-only; unanswered means unknown. This version does not provide a historical chart or blind review of the original outcome.</p>
   {!draft?<p className="text-sm text-text-secondary">{error?'Review could not be loaded.':'Loading review…'}</p>:<>
    <section className="space-y-3"><h4 className="text-sm font-semibold">Entry decisions</h4>
    {!entries.length&&<p className="text-xs text-text-secondary">No original strategy evidence. You can still add review notes.</p>}
    {entries.map((f,i)=>{
     const e=f.strategyEvidence,d=versions[versionKey(e)]?.definition,answers=draft.entryReviews.find(r=>r.orderId===e.orderId)?.answers??[];
     return <details key={e.orderId} open={i===0?true:undefined} className="border border-border rounded-lg p-3 space-y-3"><summary className="cursor-pointer text-sm">{i===0?'Entry':'Scale-in '+i} · {d?.name} · v{e.version} · {practiceTimeLabel(e.submittedAt,session)}</summary>
      {d?.conditions.filter(c=>c.section==='context'||c.section==='entry').map(c=><div key={c.id} className="space-y-1"><p className="text-[11px] text-text-secondary">Original: {display(e.answers.find(a=>a.id===c.id)?.answer)}</p><ReviewAnswer condition={c} answer={answers.find(a=>a.id===c.id)?.answer} disabled={busy} onChange={a=>changeEntry(e.orderId,c.id,a)}/></div>)}
     </details>;
    })}</section>
    {['management','exit'].map(section=><section key={section} className="space-y-3 border-t border-border pt-3"><h4 className="text-sm font-semibold">{section==='management'?'Trade management':'Exit conditions'}</h4>
     {!definition?.conditions.some(c=>c.section===section)&&<p className="text-xs text-text-secondary">No recorded strategy conditions for this section.</p>}
     {definition?.conditions.filter(c=>c.section===section).map(c=>{
      const observed=section==='management'?observations.filter(e=>e.tradeId===trade.id&&e.conditionId===c.id):[];
      return <div key={c.id} className="space-y-1">{section==='management'&&<details className="text-xs text-text-secondary"><summary>Original observations: {observed.length?display(observed.at(-1).answer)+' · '+observed.length+' recorded':'Unanswered'}</summary>{observed.map((e,i)=><p key={i}>{practiceTimeLabel(e.time,session)} · {display(e.answer)}</p>)}</details>}<ReviewAnswer condition={c} answer={draft.answers.find(a=>a.id===c.id)?.answer} disabled={busy} onChange={a=>setDraft(old=>({...old,answers:setAnswer(old.answers,c.id,a)}))}/></div>;
     })}
    </section>)}
    <label className="block text-sm">Review notes<textarea rows={4} maxLength={12000} value={draft.notes} disabled={busy} onChange={e=>setDraft(d=>({...d,notes:e.target.value}))} className="block w-full mt-1 rounded-lg border border-border bg-bg-input px-3 py-2 text-sm" placeholder="What went well? What could I improve?"/></label>
    <p className="text-xs text-text-secondary">{draft.completed?'Previously marked reviewed.':'Save a draft to return later, or mark reviewed even if some answers remain unknown.'}</p>
   </>}
   {error&&<p role="alert" className="text-sm text-negative">{error}</p>}
   <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={close}>Close</button><button type="button" className={secondary} disabled={!draft||busy} onClick={()=>save(false)}>Save draft</button><button type="button" className={primary} disabled={!draft||busy} onClick={()=>save(true)}>{busy?'Saving…':'Mark reviewed'}</button></div>
  </div>
 </AppModal>;
}
module.exports=ReplayTradeReview;
