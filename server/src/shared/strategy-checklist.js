// Pure shared client/server checklist policy. No market predictions.
const entryConditions=definition=>definition.conditions.filter(c=>c.section==='context'||c.section==='entry');
function evaluateChecklist(definition,answers){
 const checks=entryConditions(definition).map(c=>{
  const answer=answers.find(a=>a.id===c.id)?.answer??'unknown';
  const satisfied=answer==='unknown'?null:c.kind==='prohibited'?answer==='no':answer==='yes';
  return {...c,answer,satisfied};
 });
 const mandatory=checks.filter(c=>c.kind!=='optional'),optional=checks.filter(c=>c.kind==='optional');
 const confirmed=optional.filter(c=>c.satisfied===true).length;
 const optionalPercent=optional.length?confirmed*100/optional.length:null;
 const eligible=mandatory.every(c=>c.satisfied===true)&&(optionalPercent??0)>=definition.minimumOptionalPercent;
 return {checks,eligible,optionalPercent,confirmed,optionalCount:optional.length,unanswered:checks.filter(c=>c.answer==='unknown').length,notMet:mandatory.filter(c=>c.satisfied!==true).length};
}
function validAnswers(definition,answers){
 if(!Array.isArray(answers)||answers.length>100)return false;
 const ids=new Set(entryConditions(definition).map(c=>c.id)),seen=new Set();
 return answers.every(a=>{
  if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).length!==2||!ids.has(a.id)||seen.has(a.id)||!['yes','no'].includes(a.answer))return false;
  seen.add(a.id);return true;
 });
}
function setAnswer(answers,id,answer){
 const next=answers.filter(a=>a.id!==id);
 if(answer==='yes'||answer==='no')next.push({id,answer});
 return next;
}
function makeEvidence(strategy,answers,orderId,submittedAt,acknowledged){
 if(!strategy)return null;
 return {strategyId:strategy.id,version:strategy.version,answers:answers.map(a=>({...a})),orderId,submittedAt,acknowledged:!!acknowledged};
}
module.exports={entryConditions,evaluateChecklist,validAnswers,setAnswer,makeEvidence};
