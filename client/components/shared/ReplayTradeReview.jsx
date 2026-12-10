const React=require('react');
const {useState,useEffect,useRef,useCallback}=React;
const {authFetch}=require('../../helper');
const {AppModal,useConfirm}=require('./AppModal');
const ReviewAnswer=require('./ReviewAnswer');
const InfoTooltip=require('./InfoTooltip');
const ReplayReviewChart=require('./ReplayReviewChart');
const {ReviewTradeProgress}=require('./ReviewTradeProgress');
const {selectReviewProgress,retainReviewProgress}=require('../../utils/reviewTradeProgress');
const {setAnswer}=require('../../../server/src/shared/strategy-checklist');
const {practiceTimeLabel}=require('../../utils/replayPracticeMask');
const {timeframeSeconds}=require('../../utils/historicalReplay');
const {selectReviewDrawingSnapshot}=require('../../utils/reviewDrawingSnapshots');
const {reviewCheckpoint,reviewDecisions,reviewReveal,reviewQueue}=require('../../utils/replayReviewChart');
const secondary='rounded-lg border border-border bg-bg-input px-3 py-2 text-sm disabled:opacity-40';
const primary='rounded-lg bg-accent text-accent-text px-4 py-2 text-sm font-semibold disabled:opacity-40';
const versionKey=e=>e.strategyId+':'+e.version;
const display=a=>a==='yes'?'Yes':a==='no'?'No':'Unanswered';
const empty=()=>({revision:0,notes:'',completed:false,answers:[],entryReviews:[]});
async function request(path,method='GET',body){
 const res=await authFetch(path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 const data=await res.json();if(!res.ok)throw Error(data.error||'Review request failed.');return data;
}

// One review workspace for immediate review and saved trade history. The queue
// is a snapshot of the caller's current list, so completing a review does not
// shift the navigation target while that workspace is open.
const {formatMarketPrice,tradePriceDecimals}=require('../../utils/marketPriceFormat');
function ReplayTradeReview({trade,session,queue,observations,onClose}){
 const [items]=useState(()=>reviewQueue(trade,queue??session.trades??[]));
 const [index,setIndex]=useState(()=>items.findIndex(t=>t.id===trade.id));
 const [savedSession,setSavedSession]=useState(null),[sourceError,setSourceError]=useState(''),[sourceRetry,setSourceRetry]=useState(0);
 useEffect(()=>{
  let alive=true;setSourceError('');setSavedSession(null);
  // Immediate reviews open after the workspace's explicit checkpoint save.
  // Fetch its current stored identity rather than using the opening snapshot.
  request('/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)).then(data=>{
   if(alive)setSavedSession(data.session);
  }).catch(()=>{if(alive)setSourceError('Could not load the saved replay session.');});
  return()=>{alive=false;};
 },[session.id,sourceRetry]);
 const current=items[index]??trade;
 const recorded=savedSession?.trades?.find(t=>t.id===current.id);
 return <TradeReviewBody key={current.id} trade={recorded??current} session={session}
  chartSession={recorded?savedSession:null}
  chartError={sourceError||(savedSession&&!recorded?'Trade is not available in the saved session.':'')}
  retryChart={()=>setSourceRetry(v=>v+1)}
  observations={savedSession?.checkpoint?.managementObservations??observations??session.checkpoint?.managementObservations??[]}
  index={index} total={items.length} onNavigate={setIndex} onClose={onClose}/>;
}
function TradeReviewBody({trade,session,chartSession,chartError,retryChart,observations,index,total,onNavigate,onClose}){
 const [draft,setDraft]=useState(null),[versions,setVersions]=useState({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState(null);
 const initial=useRef(null),lock=useRef(false),askConfirm=useConfirm();
 const [drawingEvidence,setDrawingEvidence]=useState({status:'loading',snapshots:[]}),[drawingRetry,setDrawingRetry]=useState(0);
 const evidenceLoading=drawingEvidence.status==='loading';
 const entries=trade.fills.filter(f=>f.kind==='entry'&&f.strategyEvidence);
 const first=trade.fills.find(f=>f.kind==='entry')?.strategyEvidence;
 const steps=reviewDecisions(trade,drawingEvidence.snapshots);
 const [stepId,setStepId]=useState(()=>steps[0]?.id??'full'),[managementTime,setManagementTime]=useState(trade.entryTime),[after,setAfter]=useState(false);
 const decision=steps.find(s=>s.id===stepId)??steps[0];
 const url='/api/backtesting/replay-sessions/'+encodeURIComponent(session.id)+'/reviews';
 const labelTime=time=>practiceTimeLabel(time,session);
 useEffect(()=>{
  let alive=true;setDrawingEvidence({status:'loading',snapshots:[]});
  request(url+'/'+encodeURIComponent(trade.id)+'/drawings').then(data=>{if(alive)setDrawingEvidence({status:'ready',snapshots:data.snapshots});}).catch(()=>{if(alive)setDrawingEvidence({status:'error',snapshots:[]});});
  return()=>{alive=false;};
 },[url,trade.id,drawingRetry]);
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
 const leave=async action=>{
  if(lock.current)return;
  if(draft&&JSON.stringify(draft)!==initial.current&&!(await askConfirm({title:'Discard unsaved review changes?',message:'Your previous saved review and original trading evidence remain unchanged.',confirmLabel:'Discard changes',danger:true})))return;
  action();
 };
 const close=()=>leave(onClose);
 const changeEntry=(orderId,id,answer)=>setDraft(d=>{
  const prior=d.entryReviews.find(r=>r.orderId===orderId),answers=setAnswer(prior?.answers??[],id,answer);
  return {...d,entryReviews:[...d.entryReviews.filter(r=>r.orderId!==orderId),...(answers.length?[{orderId,answers}]:[])]};
 });
 const save=async(completed,next=false)=>{
  if(lock.current||!draft)return;
  lock.current=true;setBusy(true);setError('');
  try{
   const data=await request(url+'/'+encodeURIComponent(trade.id),'PUT',{...draft,completed});
   initial.current=JSON.stringify({...draft,revision:data.review.revision,completed});
   if(next&&index+1<total)onNavigate(index+1);else onClose();
  }catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}
 };
 const definition=first?versions[versionKey(first)]?.definition:null;
 const selectStep=id=>{setStepId(id);setAfter(false);};
 const moveStep=delta=>{const target=steps[steps.indexOf(decision)+delta];if(target)selectStep(target.id);};
 let sourceCheckpoint=null;
 try{sourceCheckpoint=reviewCheckpoint(chartSession?.checkpoint??session.checkpoint,trade);}catch{/* Missing source remains reviewable. */}
 const interval=timeframeSeconds(sourceCheckpoint?.timeframe)||60;
 const goManagement=time=>{const t=Math.max(trade.entryTime,Math.min(trade.exitTime,time));setManagementTime(t);};
 let reveal=null;
 try{if(chartSession?.checkpoint&&drawingEvidence.status!=='loading')reveal=reviewReveal(trade,decision,chartSession.checkpoint,{managementTime,after});}catch{/* Missing source must not prevent review. */}
 const decisionKey=reveal?decision.id+'|'+reveal.through+'|'+reveal.fills.length:null;
 const matchingProgress=selectReviewProgress(progress,{decisionKey,stageKey:decision.id,session:chartSession,trade,reveal});
 const onProgress=useCallback(update=>setProgress(previous=>retainReviewProgress(previous,update)),[]);
 const decisionTime=decision.stage==='management'?managementTime:decision.time;
 const drawingSnapshot=selectReviewDrawingSnapshot(drawingEvidence.snapshots,trade,decision,decisionTime);
 const fill=Number.isInteger(decision.fillIndex)?trade.fills[decision.fillIndex]:null;
 const evidence=decision.stage==='entry'?fill?.strategyEvidence:null;
 const entryDefinition=evidence?versions[versionKey(evidence)]?.definition:null;
 const entryAnswers=evidence?draft?.entryReviews.find(r=>r.orderId===evidence.orderId)?.answers??[]:[];
 const visibleFill=!evidenceLoading&&fill&&fill.time<=decisionTime?fill:null;
 const reviewedCount=draft?draft.answers.length+draft.entryReviews.reduce((sum,r)=>sum+r.answers.length,0):0;
 return <AppModal title="Trade review" workspace busy={busy} onCancel={close}>
  <div className="flex flex-col flex-1 min-h-0 gap-3">
   <div className="flex flex-wrap justify-between items-center gap-2 shrink-0 text-xs text-text-secondary">
    <div className="flex gap-2 items-center"><span className="font-semibold text-text-primary">{trade.instrument?trade.instrument+' · ':''}{trade.direction.toUpperCase()}</span><span>{evidenceLoading?'Loading decision…':labelTime(decisionTime)}</span>{draft?.completed&&<span className="text-positive">Reviewed</span>}</div>
    <div className="flex items-center gap-2"><button type="button" className={secondary} disabled={busy||index===0} onClick={()=>leave(()=>onNavigate(index-1))}>← Previous trade</button><span>Trade {index+1} of {total}</span><button type="button" className={secondary} disabled={busy||index+1>=total} onClick={()=>leave(()=>onNavigate(index+1))}>Next trade →</button></div>
   </div>
   <div className="flex flex-wrap items-center gap-2 shrink-0">
    <div className="flex items-center gap-1 flex-wrap p-1 rounded-lg bg-bg-input flex-1" role="group" aria-label="Review stage">
     {steps.map(s=><button type="button" key={s.id} aria-pressed={s.id===decision.id} disabled={busy||evidenceLoading} className={'px-3 py-2 rounded-md text-xs font-medium '+(s.id===decision.id?'bg-bg-surface text-accent':'text-text-secondary hover:text-text-primary')} onClick={()=>selectStep(s.id)}>{s.label}</button>)}
    </div>
    <button type="button" aria-label="Previous decision" className={secondary} disabled={busy||evidenceLoading||decision===steps[0]} onClick={()=>moveStep(-1)}>‹</button><button type="button" aria-label="Next decision" className={secondary} disabled={busy||evidenceLoading||decision===steps.at(-1)} onClick={()=>moveStep(1)}>›</button>
   </div>
   {decision.stage==='management'&&<div className="flex flex-wrap gap-2 items-center shrink-0 text-xs">
    <button type="button" className={secondary} disabled={managementTime<=trade.entryTime} onClick={()=>goManagement(managementTime-interval)}>−1 bar</button>
    <input aria-label="Management review time" type="range" min={trade.entryTime} max={trade.exitTime} step={interval} value={managementTime} disabled={trade.entryTime===trade.exitTime} onChange={e=>goManagement(Number(e.target.value))} className="flex-1 min-w-[100px] accent-accent"/>
    <span className="tabular-nums text-text-secondary">{labelTime(managementTime)}</span>
    <button type="button" className={secondary} disabled={managementTime>=trade.exitTime} onClick={()=>goManagement(managementTime+interval)}>+1 bar</button>
   </div>}
   {decision.stage==='full'&&<label className="flex items-center gap-2 text-xs text-text-secondary shrink-0"><input type="checkbox" checked={after} disabled={!chartSession?.checkpoint||!sourceCheckpoint||sourceCheckpoint.time<=trade.exitTime} onChange={e=>setAfter(e.target.checked)}/>Show up to 30 minutes after exit (already replayed)</label>}
   <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-y-auto lg:overflow-hidden gap-3">
    <div className="flex flex-col flex-1 min-w-0 min-h-[340px] lg:min-h-0 rounded-lg border border-border bg-bg-page p-2">
     {reveal?<ReplayReviewChart session={chartSession} trade={trade} reveal={reveal} stageKey={decision.id} drawingSnapshot={drawingSnapshot} drawingStatus={drawingEvidence.status} onProgress={onProgress} decisionKey={decisionKey}/>:<div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-sm text-text-secondary text-center">{chartError?'Saved historical chart unavailable. You can still review the trade.':evidenceLoading?'Loading original review evidence…':chartSession?'Saved historical chart unavailable. You can still review the trade.':'Loading saved historical source…'}{chartError&&<button type="button" className={secondary} onClick={retryChart}>Retry source</button>}</div>}
    </div>
    <aside className="lg:w-[360px] xl:w-[420px] shrink-0 lg:overflow-y-auto min-w-0 space-y-3"><section className="space-y-4 rounded-lg border border-border p-3">
     <div className="flex items-center gap-2"><h4 className="text-sm font-semibold">{decision.label} review</h4><InfoTooltip text="Move freely between decisions. Original assessments are read-only; unanswered means unknown. Future candles and fills are limited to the selected decision, but prior knowledge of the outcome and the list of trade stages can influence your review. Review answers and notes are stored separately from trading evidence."/></div>
     {drawingEvidence.status==='error'&&<p role="status" className="text-xs text-warning">Original drawing evidence could not be loaded. Submission timing may be incomplete. <button type="button" className="underline" onClick={()=>{setDrawingEvidence({status:'loading',snapshots:[]});setDrawingRetry(v=>v+1);}}>Retry evidence</button></p>}
     {!evidenceLoading&&decision.stage==='entry'&&<p className="text-xs text-text-secondary">{decision.isExecution?(evidence?'Original execution bar. Strategy answers refer to the same submitted order.':'Original execution bar.'):decision.hasSubmission?'Original order submission bar. A later fill is not shown until revealed.':'Original order submission was not recorded; using the execution bar.'}</p>}
     {visibleFill&&<p className="text-xs text-text-secondary">{visibleFill.direction==='long'?'Buy':'Sell'} {visibleFill.quantity} @ {formatMarketPrice(visibleFill.price,tradePriceDecimals(trade,chartSession??session))}{visibleFill.reason?' · '+visibleFill.reason:''}</p>}
     {!draft?<p className="text-sm text-text-secondary">{error?'Review could not be loaded.':'Loading review…'}</p>:<>
      {decision.stage==='entry'&&<section className="space-y-3">
       {evidence?<><p className="text-xs text-text-secondary">{entryDefinition?.name} · v{evidence.version}</p>{entryDefinition?.conditions.filter(c=>c.section==='context'||c.section==='entry').map(c=><div key={c.id} className="space-y-1"><p className="text-[11px] text-text-secondary">Original: {display(evidence.answers.find(a=>a.id===c.id)?.answer)}</p><ReviewAnswer condition={c} answer={entryAnswers.find(a=>a.id===c.id)?.answer} disabled={busy} onChange={a=>changeEntry(evidence.orderId,c.id,a)}/></div>)}{!entryDefinition?.conditions.some(c=>c.section==='context'||c.section==='entry')&&<p className="text-xs text-text-secondary">No entry conditions in this version.</p>}</>:<p className="text-xs text-text-secondary">No original strategy evidence for this execution. You can still add review notes.</p>}
      </section>}
      {['management','exit'].includes(decision.stage)&&<section className="space-y-3">
       <p className="text-xs text-text-secondary">{decision.stage==='management'?'Navigate through the trade and record your overall management assessment.':'These exit answers apply to the complete trade, including any reductions.'}</p>
       {!definition?.conditions.some(c=>c.section===decision.stage)&&<p className="text-xs text-text-secondary">No recorded strategy conditions for this section.</p>}
       {definition?.conditions.filter(c=>c.section===decision.stage).map(c=>{
        const observed=decision.stage==='management'?observations.filter(e=>e.tradeId===trade.id&&e.conditionId===c.id&&e.time<=managementTime+(sourceCheckpoint?.multiMarket?interval-1:0)):[];
        return <div key={c.id} className="space-y-1">{decision.stage==='management'&&<details className="text-xs text-text-secondary"><summary>Original observations: {observed.length?display(observed.at(-1).answer)+' · '+observed.length+' recorded':'Unanswered'}</summary>{observed.map((e,i)=><p key={i}>{labelTime(e.time)} · {display(e.answer)}</p>)}</details>}<ReviewAnswer condition={c} answer={draft.answers.find(a=>a.id===c.id)?.answer} disabled={busy} onChange={a=>setDraft(old=>({...old,answers:setAnswer(old.answers,c.id,a)}))}/></div>;
       })}
      </section>}
      {decision.stage==='full'&&<section className="space-y-2 text-sm"><p className="text-text-secondary">{labelTime(trade.entryTime)} – {labelTime(trade.exitTime)}</p><p>{trade.fills.length} executions · {reviewedCount} review answers recorded</p><p className="text-xs text-text-secondary">Review the complete trade and reflect on the decisions, not only the result.</p></section>}
      <label className="block text-sm border-t border-border pt-3">Review notes<textarea rows={5} maxLength={12000} value={draft.notes} disabled={busy} onChange={e=>setDraft(d=>({...d,notes:e.target.value}))} className="block w-full mt-1 rounded-lg border border-border bg-bg-input px-3 py-2 text-sm" placeholder="What went well? What could I improve?"/></label>
      <p className="text-xs text-text-secondary">{draft.completed?'Previously marked reviewed.':'Save a draft to return later, or mark reviewed even if some answers remain unknown.'}</p>
     </>}
     </section>
     <ReviewTradeProgress trade={trade} result={matchingProgress?.result??null} reveal={matchingProgress?.reveal??null} source={matchingProgress?.source??null}/>
    </aside>
   </div>
   {error&&<p role="alert" className="text-sm text-negative shrink-0">{error}</p>}
   <div className="flex flex-wrap justify-end gap-2 shrink-0"><button type="button" className={secondary} disabled={busy} onClick={close}>Close</button><button type="button" className={secondary} disabled={!draft||busy} onClick={()=>save(false)}>Save draft</button><button type="button" className={index+1<total?secondary:primary} disabled={!draft||busy} onClick={()=>save(true)}>{busy?'Saving…':'Mark reviewed'}</button>{index+1<total&&<button type="button" className={primary} disabled={!draft||busy} onClick={()=>save(true,true)}>Mark reviewed &amp; next</button>}</div>
  </div>
 </AppModal>;
}
module.exports=ReplayTradeReview;
