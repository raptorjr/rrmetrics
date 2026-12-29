const {replayTradingDay}=require('./replayDailyStats');
const {riskRows}=require('./personalRisk');
const {setAnswer}=require('../../server/src/shared/strategy-checklist');
const emptySelection=()=>({strategy:null,answers:[],policy:'fixed'});
const emptyAdvisory=()=>({profile:null,selection:emptySelection()});
// All inputs are current provider reports, not a reconstruction of round trips.
// No starting cash, net mark, or inferred history across missing windows.
function liveAdvisoryMetrics(account,history,at,maxAgeMs){
 const day=replayTradingDay(at/1000);
 const unknown={baseline:null,dailyLoss:null,dailyProfit:null,trades:null,wins:null,losses:null,streak:null};
 const fail=reason=>({day,metrics:unknown,net:null,reason});
 if(!day||!account||account.currencyCode!=='USD')return fail('USD account and trading-day evidence required.');
 if(!history||history.accountId!==account.id||history.error||history.truncated||!Array.isArray(history.trades)||!Number.isFinite(history.startAt)||!Number.isFinite(history.endAt)||!Number.isFinite(history.receivedAt))return fail('Complete execution window unavailable.');
 if(history.receivedAt>at+maxAgeMs||at-history.receivedAt>maxAgeMs||replayTradingDay(history.endAt/1000)!==day||replayTradingDay(history.startAt/1000)===day)return fail('History does not cover the current trading day or is stale.');
 const seen=new Set();let net=0;
 for(const t of history.trades){
  const ms=Date.parse(t.creationTimestamp);
  if(!Number.isFinite(ms)||ms<history.startAt||ms>history.endAt||t.accountId!==account.id||!Number.isSafeInteger(t.id)||seen.has(t.id))return fail('Execution identity or timestamp is invalid.');
  seen.add(t.id);
  if(replayTradingDay(ms/1000)!==day)continue;
  // Voided legs can have broker reconciliation exceptions. Never silently
  // count or discard them for a real-account warning.
  if(t.voided!==false||!Number.isFinite(t.fees)||!Number.isFinite(t.commissions)||(t.profitAndLoss!==null&&!Number.isFinite(t.profitAndLoss)))return fail('Voided executions or missing cost evidence require reconciliation.');
  net+=Math.round(((t.profitAndLoss??0)-t.fees-t.commissions)*100);
 }
 net/=100;
 return {day,metrics:{...unknown,dailyLoss:Math.max(0,-net),dailyProfit:Math.max(0,net)},net,reason:null};
}
// Accounts take turns in the 24-hour execution read.
const historyMaxAgeMs=snapshot=>Math.max(30000,(snapshot?.nextPollMs??10000)*(snapshot?.accounts?.length??1)*2+15000);
function liveAdvisoryRisk(profile,account,history,at,maxAgeMs){
 const result=liveAdvisoryMetrics(account,history,at,maxAgeMs);
 // Reuse thresholds, but never claim enforcement, overrides, or risk permission.
 const rows=riskRows(profile,result.metrics,[],result.day).map(r=>({...r,locked:false,triggered:r.reached,overridden:false}));
 return {...result,rows};
}
function updateAdvisory(current,action){
 const state=current??emptyAdvisory();
 switch(action.kind){
  case 'profile':return {...state,profile:action.profile};
  case 'strategy':return {...state,selection:{strategy:action.strategy??null,answers:[],policy:'fixed'}};
  case 'answer':return {...state,selection:{...state.selection,answers:setAnswer(state.selection.answers,action.id,action.answer)}};
  case 'clear':return {...state,selection:{...state.selection,answers:[]}};
  case 'entry-recorded':return state.selection===action.selection?{...state,selection:{...state.selection,answers:[]}}:state;
  default:return state;
 }
}
module.exports={historyMaxAgeMs,emptyAdvisory,liveAdvisoryMetrics,liveAdvisoryRisk,updateAdvisory};
