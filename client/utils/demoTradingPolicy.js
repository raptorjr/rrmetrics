// Demo-only account-wide policy. Reuses Virtual risk and checklist rules;
// never authorizes or submits an actual provider order.
const {evaluateMarketRisk,overrideRisk,increasesExposure,RULES}=require('./personalRisk');
const {replayTradingDay}=require('./replayDailyStats');
const {evaluateChecklist,setAnswer,makeEvidence}=require('../../server/src/shared/strategy-checklist');
function createDemoTradingPolicy({now,books,startingBalance,cancelEntries}){
 let profile=null,risk={rows:[],events:[],day:null},selection={strategy:null,answers:[],policy:'fixed'},armed=false,revision=0,management=[];
 const sec=()=>Math.floor(now()/1000);
 const flat=()=>books().every(b=>!b.position&&!b.pendingOrders.length);
 function sync(force=false){
  if(!force&&risk.day===replayTradingDay(sec()))return false;
  const previous=risk;
  const current=books();
  const closed=current.flatMap(b=>b.trades).sort((a,b)=>a.exitTime-b.exitTime);
  risk=evaluateMarketRisk(profile,{startingBalance:startingBalance()},closed,current.map(b=>({...b,key:b.contractId,instrument:b.contractId.slice(8)})),sec(),risk.events);
  const cancelled=risk.rows.some(r=>r.locked)?cancelEntries():false;
  return cancelled||previous.day!==risk.day||JSON.stringify(previous.rows)!==JSON.stringify(risk.rows);
 }
 function reset(){risk={rows:[],events:[],day:null};selection={...selection,answers:[]};armed=false;management=[];revision++;sync(true);}
 function view(){return {profile,risk,selection,armed,revision,management,flat:flat()};}
 function action(a){
  const fail=error=>({error});
  switch(a.kind){
   case 'assignRisk':
    if(!flat())return fail('Flatten all markets and cancel working orders first.');
    if(a.profile&&(!a.profile.id||!RULES.every(([id])=>{const r=a.profile.rules?.[id];return r&&['off','warn','lock'].includes(r.mode)&&Number.isFinite(r.value)&&r.value>=0&&['usd','percent','count'].includes(r.unit);})))return fail('Invalid risk profile.');
    profile=a.profile??null;sync(true);break;
   case 'chooseStrategy':
    if(!flat())return fail('Flatten all markets and cancel working orders first.');
    if(a.strategy&&(!a.strategy.id||!Number.isSafeInteger(a.strategy.version)||a.strategy.archived||!Array.isArray(a.strategy.definition?.conditions)||!['off','warn','lock'].includes(a.strategy.definition.enforcement)))return fail('Invalid strategy version.');
    selection={strategy:a.strategy??null,answers:[],policy:a.policy??'fixed'};armed=false;break;
   case 'answer':
    if(!selection.strategy?.definition.conditions.some(c=>c.id===a.id&&['context','entry'].includes(c.section))||!['yes','no','unknown'].includes(a.answer))return fail('Invalid checklist answer.');
    selection={...selection,answers:setAnswer(selection.answers,a.id,a.answer)};armed=false;break;
   case 'clearAnswers':selection={...selection,answers:[]};armed=false;break;
   case 'arm':
    if(selection.strategy?.definition.enforcement!=='lock'||evaluateChecklist(selection.strategy.definition,selection.answers).eligible)return fail('No checklist override is required.');
    armed=!armed;break;
   case 'overrideRisk':
    sync(true);
    if(!risk.rows.some(r=>r.locked))return fail('No personal lockout to override.');
    risk={...risk,events:overrideRisk(profile,risk,sec(),String(a.reason??''))};sync(true);break;
   case 'observe':{
    const p=books().find(b=>b.contractId===a.contractId)?.position;
    const original=p?.fills?.find(f=>f.kind==='entry')?.strategyEvidence;
    if(!p||p.id!==a.positionId||original?.strategyId!==selection.strategy?.id||original?.version!==selection.strategy?.version||!selection.strategy?.definition.conditions.some(c=>c.id===a.id&&c.section==='management')||!['yes','no','unknown'].includes(a.answer)||management.length>=20000)return fail('Management observation is unavailable.');
    management=[...management,{tradeId:p.id,conditionId:a.id,answer:a.answer,time:sec()}];break;
   }
   default:return fail('Unsupported Demo policy action.');
  }
  revision++;return {ok:true};
 }
 function prepare(position,draft,orderId,confirmation){
  sync();
  if(!increasesExposure(position,draft.direction))return {evidence:null,adds:false};
  if(risk.rows.some(r=>r.locked))return {error:'Personal risk lockout: new or increased exposure is disabled.'};
  const strategy=selection.strategy;
  if(!strategy)return {evidence:null,adds:true};
  const assessment=evaluateChecklist(strategy.definition,selection.answers),mode=strategy.definition.enforcement;
  const requires=!assessment.eligible&&mode!=='off';
  if(requires&&mode==='lock'&&!armed)return {error:'Complete the strategy checklist or arm a deliberate override.'};
  const confirmed=confirmation?.revision===revision&&confirmation?.positionId===(position?.id??null)&&confirmation?.quantity===(position?.quantity??0)&&confirmation?.acknowledged===true;
  if(requires&&!confirmed)return {error:'Explicit strategy confirmation required.'};
  return {adds:true,evidence:makeEvidence(strategy,selection.answers,orderId,sec(),requires&&confirmed)};
 }
 function accepted(prepared){
  if(prepared.adds){selection={...selection,answers:[]};armed=false;revision++;}
 }
 return {sync,reset,view,action,prepare,accepted};
}
module.exports={createDemoTradingPolicy};
