const React=require('react');
const {useEffect,useMemo,useState}=React;
const {authFetch}=require('../../helper');
const {evaluateChecklist}=require('../../../server/src/shared/strategy-checklist');
const {practiceTimeLabel}=require('../../utils/replayPracticeMask');
const key=e=>e.strategyId+':'+e.version;
const names={required:'Required',optional:'Optional',prohibited:'Prohibited'};
function ReplayStrategyEvidence({fills,session}){
 const entries=useMemo(()=>fills.map((fill,index)=>({fill,index})).filter(x=>x.fill.kind==='entry'),[fills]);
 const refs=useMemo(()=>[...new Map(entries.filter(x=>x.fill.strategyEvidence).map(x=>[key(x.fill.strategyEvidence),x.fill.strategyEvidence])).values()],[entries]);
 const [versions,setVersions]=useState({});
 useEffect(()=>{
  let alive=true;
  setVersions({});
  for(const e of refs){
   authFetch('/api/strategies/'+encodeURIComponent(e.strategyId)+'/versions/'+e.version)
    .then(async r=>{const data=await r.json();if(!r.ok||!data.strategy)throw Error(data.error||'Version unavailable.');return data.strategy;})
    .then(version=>{if(alive)setVersions(old=>({...old,[key(e)]:{version}}));})
    .catch(()=>{if(alive)setVersions(old=>({...old,[key(e)]:{error:true}}));});
  }
  return()=>{alive=false;};
 },[refs]);
 return <section className="space-y-2 border-t border-border pt-3 mt-3">
  <h4 className="text-sm font-semibold">Original entry assessments</h4>
  <p className="text-xs text-text-secondary">Answers recorded at order submission, before the fill. These are the trader's observations, not a retrospective review.</p>
  {!entries.some(x=>x.fill.strategyEvidence)&&<p className="text-xs text-text-secondary">No strategy checklist evidence recorded. This does not indicate a rule violation.</p>}
  {entries.some(x=>x.fill.strategyEvidence)&&entries.map(({fill,index})=>{
   const e=fill.strategyEvidence,loaded=e?versions[key(e)]:null,version=loaded?.version;
   if(!e)return <p key={index} className="text-xs text-text-secondary">Execution {index+1} · No original checklist evidence</p>;
   const a=version?evaluateChecklist(version.definition,e.answers):null;
   const mode=version?.definition.enforcement;
   return <details key={index} className="border border-border rounded-lg p-2 text-xs">
    <summary className="cursor-pointer text-text-primary">
     Execution {index+1} · {version?version.definition.name:'Strategy'} · v{e.version} · {a?(a.eligible?'Entry requirements met':e.acknowledged?(mode==='lock'?'Override recorded':'Warning acknowledged'):'Requirements not met'):'Recorded assessment'}
    </summary>
    <div className="mt-2 space-y-2">
     <p className="text-text-secondary">Submitted: {practiceTimeLabel(e.submittedAt,session)} · Filled: {practiceTimeLabel(fill.time,session)}</p>
     {loaded?.error?<p role="alert" className="text-warning">Published definition unavailable. Saved answers are still retained.</p>:!a?<p className="text-text-secondary">Loading published definition…</p>:<>
      {a.checks.map(c=><div key={c.id} className="flex items-start justify-between gap-2 border-t border-border pt-1"><span className="break-words">{c.label} <span className="text-text-secondary">· {names[c.kind]}</span></span><span className={'shrink-0 '+(c.satisfied==null?'text-text-secondary':c.satisfied?'text-positive':'text-negative')}>{c.answer==='unknown'?'Unanswered':c.answer==='yes'?'Yes':'No'}</span></div>)}
      {!a.checks.length&&<p className="text-text-secondary">No pre-entry conditions in this version.</p>}
      {a.optionalCount>0&&<p className="text-text-secondary">Optional confirmation: {a.confirmed}/{a.optionalCount} ({Math.floor(a.optionalPercent*10)/10}%) · Threshold {version.definition.minimumOptionalPercent}%</p>}
      <p className="text-text-secondary">{a.unanswered} unanswered · {mode==='off'?'Record only':mode==='warn'?'Warning':'Enforced'}{e.acknowledged?' · Explicit continuation recorded':''}</p>
     </>}
    </div>
   </details>;
  })}
 </section>;
}
module.exports=ReplayStrategyEvidence;
