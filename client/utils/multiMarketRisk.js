// Account-wide risk orchestration for the future multi-market workspace.
// Risk is optional, uses the existing profile/evidence model, and does not
// impose broker liquidation or new position-sizing rules.
const {evaluateMarketRisk,increasesExposure,RULES}=require('./personalRisk');
const {replayTradingDay}=require('./replayDailyStats');
const {advanceMarketFrame,submitMarketReplayOrder,marketBook,cancelMarketReplayOrder,closeMarketReplayPosition}=require('./multiMarketReplay');
const {workingOrders}=require('./replayOrderQueue');
const active=profile=>!!profile&&RULES.some(([id])=>profile.rules[id].mode!=='off');
const locked=result=>result.rows.some(r=>r.locked);
const riskTime=state=>state.clock-1;
function evaluate(state,context){
 return evaluateMarketRisk(context.profile,context.session,state.trades,state.books,riskTime(state),context.events);
}
function cancelExposure(state,risk){
 if(!locked(risk))return state;
 for(const book of state.books){
  for(const order of workingOrders(book)){
   if(Array.isArray(book.pendingOrders)?order.intent==='entry':increasesExposure(book.position,order.direction))
    state=cancelMarketReplayOrder(state,book.key,order.id).state;
  }
 }
 return state;
}
function syncMarketRisk(state,context){
 const risk=evaluate(state,context);
 return {state:cancelExposure(state,risk),risk};
}
// Candle starts remain the recorded fill times. The last instant of the
// completed frame selects the trading day, including bars ending at 18:00
// NY. Risk-enabled frames spanning that day boundary are rejected rather
// than assigning a fill to a different day from its recorded timestamp.
function advanceRiskManagedMarketFrame(state,clock,events,context,endingMarkets=[]){
 if(context.overridePending)return {error:'Save the personal risk override before advancing playback.'};
 if(!Number.isSafeInteger(clock)||!Array.isArray(events))return {error:'Invalid replay frame.'};
 if(active(context.profile)&&events.some(e=>replayTradingDay(e?.bar?.time)!==replayTradingDay(clock-1)))return {error:'A risk-enabled execution candle crosses the trading-day boundary.'};
 let risk;
 const result=advanceMarketFrame(state,clock,events,next=>{risk=evaluate(next,context);return !locked(risk)&&(!context.allowExposure||context.allowExposure(next));},endingMarkets);
 if(result.error)return result;
 return {...result,risk};
}
function submitRiskManagedMarketOrder(state,key,draft,context){
 const book=marketBook(state,key);
 if(!book||book.lastBar?.time+book.intervalSeconds!==state.clock)return {error:'No current completed candle for this market.'};
 if(active(context.profile)&&replayTradingDay(book.lastBar.time)!==replayTradingDay(riskTime(state)))return {error:'A risk-enabled execution candle crosses the trading-day boundary.'};
 const before=syncMarketRisk(state,context);
 const adding=increasesExposure(book.position,draft?.direction);
 if(adding&&(locked(before.risk)||context.overridePending))return {...before,error:'Personal risk lockout: new or increased exposure is disabled.'};
 const submitted=submitMarketReplayOrder(before.state,key,draft);
 if(submitted.error)return {...before,error:submitted.error};
 const after=syncMarketRisk(submitted.state,{...context,events:before.risk.events});
 return {...submitted,...after};
}
// The Open positions list / chart close action uses the exact position ID
// and also evaluates the new account totals immediately, not next frame.
function closeRiskManagedMarketPosition(state,key,positionId,context){
 const book=marketBook(state,key);
 if(!book||book.lastBar?.time+book.intervalSeconds!==state.clock)return {error:'No current completed candle for this market.'};
 if(active(context.profile)&&replayTradingDay(book.lastBar.time)!==replayTradingDay(riskTime(state)))return {error:'A risk-enabled execution candle crosses the trading-day boundary.'};
 const before=syncMarketRisk(state,context);
 const closed=closeMarketReplayPosition(before.state,key,positionId);
 if(closed.error)return {...before,error:closed.error};
 const after=syncMarketRisk(closed.state,{...context,events:before.risk.events});
 return {...closed,...after};
}
module.exports={syncMarketRisk,advanceRiskManagedMarketFrame,submitRiskManagedMarketOrder,closeRiskManagedMarketPosition};
