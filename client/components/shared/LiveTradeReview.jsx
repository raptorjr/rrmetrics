const React=require('react');
const {useState,useEffect,useMemo}=React;
const {AppModal}=require('./AppModal');
const LiveReviewEditor=require('./LiveReviewEditor');
const {evaluateChecklist}=require('../../../server/src/shared/strategy-checklist');
const {ReviewChartView}=require('./ReplayReviewChart');
const {authFetch}=require('../../helper');
const {formatDateTimeEST}=require('../../utils/dateUtils');
const {formatMarketPrice}=require('../../utils/marketPriceFormat');
const {liveReviewDecisions,liveReviewWindow,readLiveReviewBars}=require('../../utils/liveTradeReview');
const control='rounded border border-border px-3 py-2 text-xs disabled:opacity-40';
const time=n=>formatDateTimeEST(n*1000);
const decisionTime=n=>time(n)+' ('+new Date(n*1000).toISOString().slice(11,23)+' UTC)';
function LiveTradeReview({trade,connectionId,accountId,onClose,onSaved}){
 const editorRef=React.useRef(null);
 const close=()=>editorRef.current?editorRef.current.close():onClose();
 const [evidence,setEvidence]=useState({status:'loading',data:null}),[evidenceRetry,setEvidenceRetry]=useState(0);
 const [stepId,setStepId]=useState(null),[chartRetry,setChartRetry]=useState(0),[chart,setChart]=useState(null),[timeframe,setTimeframe]=useState('1m');
 const session=useMemo(()=>({id:'live-review'}),[]);
 const source=useMemo(()=>({market:{instrument:trade.marketKey,displaySymbol:trade.instrument,decimals:trade.decimals},baseTimeframe:'1m',baseInterval:60}),[trade.marketKey,trade.instrument,trade.decimals]);
 useEffect(()=>{
  const controller=new AbortController();setEvidence({status:'loading',data:null});
  authFetch('/api/live/journal-drawing-evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,accountId,positionKey:trade.id,fingerprint:trade.reviewSummary?.fingerprint}),signal:controller.signal}).then(async res=>{
   const data=await res.json();if(!res.ok||data.positionKey!==trade.id||data.contractId!==trade.marketKey||data.fingerprint!==trade.reviewSummary?.fingerprint||!Array.isArray(data.observations)||!Array.isArray(data.strategyObservations)||!Array.isArray(data.managementObservations))throw Error('Evidence unavailable.');
   if(!controller.signal.aborted)setEvidence({status:'ready',data});
  }).catch(()=>{if(!controller.signal.aborted)setEvidence({status:'error',data:null});});
  return()=>controller.abort();
 },[connectionId,accountId,trade.id,trade.marketKey,trade.reviewSummary?.fingerprint,evidenceRetry]);
 const steps=useMemo(()=>liveReviewDecisions(trade,evidence.data),[trade,evidence.data]);
 const step=steps.find(s=>s.id===stepId)??steps[0];
 const stepIndex=steps.indexOf(step),moveStep=delta=>{const next=steps[stepIndex+delta];if(next)setStepId(next.id);};
 const window=useMemo(()=>liveReviewWindow(trade,step),[trade,step]);
 const key=step.id+'|'+step.time;
 useEffect(()=>{
  if(evidence.status==='loading')return;
  const controller=new AbortController();setChart(null);
  readLiveReviewBars(authFetch,connectionId,trade,window,controller.signal).then(result=>{
   if(!controller.signal.aborted)setChart({key,result});
  }).catch(()=>{if(!controller.signal.aborted)setChart({key,error:true});});
  return()=>controller.abort();
 },[connectionId,trade,window,key,chartRetry,evidence.status]);
 const current=evidence.status!=='loading'&&chart?.key===key?chart:null;
 const fill=step.submission||step.managementObservation?null:trade.fills[step.fillIndex];
 const original=step.strategyObservation,assessment=original?evaluateChecklist(original.definition,original.strategy.answers):null;
 const management=step.managementObservation;
 return <AppModal workspace title="Live trade review" onCancel={close}>
  <div className="flex flex-col flex-1 min-h-0 gap-3">
   <div className="flex justify-between items-center gap-2 text-xs"><span className="font-semibold">{trade.instrument} · {trade.direction.toUpperCase()}</span><span>{evidence.status==='loading'?'Loading original observations…':decisionTime(step.time)}</span><button type="button" className={control} onClick={close}>Close review</button></div>
   {evidence.status==='error'&&<p className="text-xs text-warning">Original trading evidence unavailable. Submission or management stages may be missing. <button type="button" className="underline" onClick={()=>{setChart(null);setEvidence({status:'loading',data:null});setEvidenceRetry(n=>n+1);}}>Retry</button></p>}
   <div className="flex flex-wrap gap-1 shrink-0 items-center" role="group" aria-label="Live review decision">
    <button type="button" aria-label="Previous decision" className={control} disabled={evidence.status==='loading'||stepIndex===0} onClick={()=>moveStep(-1)}>Previous</button>
    <label className="min-w-0 flex-1 text-xs"><select aria-label="Review decision" value={step.id} disabled={evidence.status==='loading'} onChange={e=>setStepId(e.target.value)} className="w-full rounded border border-border bg-bg-input px-2 py-2 text-xs">{steps.map((s,i)=><option key={s.id} value={s.id}>{i+1}. {s.label} · {decisionTime(s.time)}</option>)}</select></label>
    <span className="text-xs text-text-secondary tabular-nums">{stepIndex+1} / {steps.length}</span>
    <button type="button" aria-label="Next decision" className={control} disabled={evidence.status==='loading'||stepIndex===steps.length-1} onClick={()=>moveStep(1)}>Next</button>
   </div>
   <div className="flex flex-col lg:flex-row gap-3 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
    <div className="flex flex-col flex-1 min-w-0 min-h-[340px] rounded-lg border border-border p-2">
     <p className="text-xs text-text-secondary shrink-0 mb-2">Exact delivery · local archived 1m candles · completed bars only</p>
     {current?.result?.bars.length>0?<ReviewChartView key={key} source={source} session={session} result={current.result} timeframe={timeframe} onTimeframe={setTimeframe} drawingSnapshot={step.drawingSnapshot??null}/>:<div className="flex flex-1 items-center justify-center flex-col gap-2 text-sm text-text-secondary text-center p-3">
      {current?.error?<><p>Exact local archive unavailable. No provider request or substitute delivery was used.</p><button type="button" className={control} onClick={()=>setChartRetry(n=>n+1)}>Retry chart</button></>:current?<p>No completed archived candles in the selected window.</p>:<p>Loading decision context…</p>}
     </div>}
     <p className="text-xs text-text-secondary shrink-0 mt-2">Up to 24 hours of archived context; gaps and forming candles are not reconstructed. Drawings are original browser observations, not a recording of the full chart or provider-confirmed state.</p>
    </div>
    <aside className="lg:w-[330px] shrink-0 lg:overflow-y-auto border border-border rounded-lg p-3 space-y-3">
     <h4 className="font-semibold text-sm">{evidence.status==='loading'?'Decision':step.label}</h4>
     {evidence.status!=='loading'&&<>{management?<p className="text-xs text-text-secondary">Recorded while the exact reconstructed position was open. Later fills are hidden.</p>:step.submission?<p className="text-xs text-text-secondary">Captured when the order was submitted through RR. Later fills are hidden.</p>:fill&&<p className="text-sm">{fill.direction==='long'?'Buy':'Sell'} {fill.quantity} @ {formatMarketPrice(fill.price,trade.decimals)} · Order {fill.raw?.orderId}</p>}
      <p className="text-xs text-text-secondary">{step.drawingSnapshot?step.drawingSnapshot.drawings.length+' original drawing(s) saved for this submission.':'No original drawing observation for this decision.'}</p>
      {original&&assessment&&<section className="border border-border rounded p-2 space-y-2 text-xs"><h4 className="font-semibold">Original advisory checklist</h4><p>{original.definition.name} · v{original.strategy.version}</p><p className="text-text-secondary">Observed {time(original.observedAt/1000)} · order {original.orderId} · {assessment.eligible?'Requirements met':'Requirements unmet / unknown'} · not enforced</p>{assessment.checks.map(c=><div key={c.id} className="flex justify-between gap-2"><span className="break-words">{c.label}</span><span className={'shrink-0 '+(c.satisfied===null?'text-text-secondary':c.satisfied?'text-positive':'text-negative')}>{c.answer==='unknown'?'Unanswered':c.answer==='yes'?'Yes':'No'}</span></div>)}{!assessment.checks.length&&<p>No pre-entry conditions in this version.</p>}<p className="text-text-secondary">Trader observations at submission; not a provider-confirmed assessment or retrospective answer.</p></section>}
      {management&&<section className="border border-border rounded p-2 text-xs space-y-2"><h4 className="font-semibold">Original {management.section} observation</h4><p>{management.strategyName} · v{management.version}</p><p>{management.condition.label} · {management.condition.kind}</p><p className="font-medium">{management.answer==='yes'?'Yes':management.answer==='no'?'No':'Unanswered'}</p><p className="text-text-secondary">Saved {time(management.observedAt/1000)} · advisory only. This does not establish that an exit order was submitted or executed.</p></section>}
      {step.id==='full'&&<p className="text-sm">Net P/L: {trade.pnl.toLocaleString(undefined,{maximumFractionDigits:2})}</p>}
      {current?.result?.truncated&&<p className="text-xs text-warning">Earlier executions fall outside the 24-hour chart window.</p>}
     </>}
     <LiveReviewEditor ref={editorRef} trade={trade} connectionId={connectionId} accountId={accountId} onClose={onClose} onSaved={onSaved}/>
     <p className="text-xs text-text-secondary">Original execution records are unchanged. Retrospective answers never become original trading evidence.</p>
    </aside>
   </div>
  </div>
 </AppModal>;
}
module.exports=LiveTradeReview;
