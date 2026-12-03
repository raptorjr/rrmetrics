const React=require('react');
function ReviewAnswer({condition,answer='unknown',onChange,disabled=false,displayDisabled=disabled}){
 const satisfied=answer==='unknown'?null:condition.kind==='prohibited'?answer==='no':answer==='yes';
 return <div className="space-y-1">
  <div className="flex items-start justify-between gap-2"><span className="text-xs break-words min-w-0">{condition.label}</span><span className="text-[10px] capitalize text-text-secondary shrink-0">{condition.kind}</span></div>
  {condition.notes&&<p className="text-[10px] text-text-secondary whitespace-pre-wrap break-words">{condition.notes}</p>}
  <div role="group" aria-label={condition.label} className="flex rounded bg-bg-input p-0.5 gap-0.5">{['unknown','yes','no'].map(a=><button key={a} type="button" disabled={disabled} aria-pressed={a===answer} onClick={()=>onChange(a)} className={'flex-1 min-w-0 h-8 rounded border px-1 text-[10px] leading-none whitespace-nowrap '+(displayDisabled?'opacity-50 ':'')+(a!==answer?'border-transparent text-text-secondary':a==='unknown'?'border-border bg-bg-surface text-text-primary':satisfied?'border-transparent bg-positive/10 text-positive':condition.kind==='optional'?'border-border bg-bg-surface text-text-secondary':'border-transparent bg-negative/10 text-negative')}>{a==='unknown'?'Unanswered':a==='yes'?'Yes':'No'}</button>)}</div>
 </div>;
}
module.exports=ReviewAnswer;
