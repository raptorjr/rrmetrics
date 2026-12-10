const React=require('react');
const {useState,useRef,useEffect}=React;
const ReviewAnswer=require('./ReviewAnswer');
const {authFetch}=require('../../helper');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {selectManagementAnchor,recordManagementObservation}=require('../../utils/liveManagementEvidence');
function LiveManagementPanel({connectionId,accountId,position,strategy,anchors,now,ready}){
 const [answers,setAnswers]=useState({}),[status,setStatus]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const anchor=ready?selectManagementAnchor(anchors,accountId,position,now):null;
 const conditions=strategy?.definition.conditions.filter(c=>['management','exit'].includes(c.section))??[];
 if(!position||!strategy||!conditions.length)return null;
 const record=async(condition,answer)=>{
  if(lock.current||!anchor)return;
  lock.current=true;setBusy(true);setError('');setStatus('');
  try{
   const observation=await recordManagementObservation(authFetch,connectionId,accountId,anchor,strategy,condition.id,answer);
   if(alive.current){setAnswers(old=>({...old,[condition.id]:observation}));setStatus('Observation saved · '+formatDateTimeEST(observation.observedAt));}
  }catch(e){if(alive.current)setError(e.message);}
  finally{lock.current=false;if(alive.current)setBusy(false);}
 };
 return <section className="shrink-0 rounded-lg border border-border bg-bg-surface p-3 space-y-2">
  <h3 className="text-sm font-semibold">Trade management &amp; exit observations</h3>
  <p className="text-xs text-text-secondary">{position.label??position.marketKey} · {strategy.definition.name} · v{strategy.version}</p>
  <p className="text-[11px] text-text-secondary">Record conditions as you observe them. This never sends or restricts an order. Exit observations describe your assessment while open, not a verified exit execution.</p>
  {!anchor&&<p role="status" className="text-xs text-warning">Waiting for a fresh matching Practice position and execution-history snapshot. Observations are unavailable until the position can be identified safely.</p>}
  {['management','exit'].map(section=>{
   const items=conditions.filter(c=>c.section===section);
   return items.length>0&&<details key={section} open={section==='management'} className="border border-border rounded p-2 space-y-2"><summary className="text-xs capitalize">{section} conditions</summary>{items.map(c=><div key={c.id} className="space-y-1"><ReviewAnswer condition={c} answer={answers[c.id]?.answer} disabled={!anchor||busy||strategy.archived} onChange={answer=>void record(c,answer)}/>{answers[c.id]&&<p className="text-[10px] text-text-secondary">Last recorded: {formatDateTimeEST(answers[c.id].observedAt)}</p>}</div>)}</details>;
  })}
  {error&&<p role="alert" className="text-xs text-negative">{error}</p>}
  {status&&<p role="status" className="text-xs text-text-secondary">{status}</p>}
  <p className="text-[10px] text-text-secondary">Each saved observation is preserved; review association requires the exact imported execution prefix to remain valid. The latest answers displayed here are from this open panel.</p>
 </section>;
}
module.exports=LiveManagementPanel;
