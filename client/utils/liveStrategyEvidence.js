// Advisory evidence cannot change the provider command.
const {liveEntryObservationScope}=require('./liveDrawingEvidence');
const {validAnswers}=require('../../server/src/shared/strategy-checklist');
function captureLiveEntryStrategy(options){
 try{
  const scope=liveEntryObservationScope(options),selection=options.selection,strategy=selection?.strategy;
  if(!scope||!strategy||typeof strategy.id!=='string'||!strategy.id||strategy.id.length>128||!Number.isSafeInteger(strategy.version)||strategy.version<1||!validAnswers(strategy.definition,selection.answers))return null;
  const value={...scope,strategy:{strategyId:strategy.id,version:strategy.version,answers:selection.answers.map(a=>({id:a.id,answer:a.answer}))}};
  return new TextEncoder().encode(JSON.stringify(value)).length<=16000?value:null;
 }catch{return null;}
}
async function saveLiveEntryStrategy(observation,ack,request=fetch){
 if(!observation||ack?.acknowledged!==true||!Number.isSafeInteger(ack.orderId)||ack.orderId<=0)return false;
 try{
  const res=await request('/api/live/entry-strategy-evidence',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({...observation,orderId:ack.orderId}),signal:AbortSignal.timeout(5000)});
  return res.ok;
 }catch{return false;}
}
module.exports={captureLiveEntryStrategy,saveLiveEntryStrategy};
