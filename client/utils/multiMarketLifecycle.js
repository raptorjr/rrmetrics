// Lifecycle host for persistent multi-market replay. Only a verified
// merged cursor may decide the last executable candle of each market.
const {multiMarketTotals,cancelMarketReplayOrder,closeMarketReplayPosition}=require('./multiMarketReplay');
const {advanceRiskManagedMarketFrame,submitRiskManagedMarketOrder,closeRiskManagedMarketPosition,syncMarketRisk}=require('./multiMarketRisk');
const {workingOrders}=require('./replayOrderQueue');
const {replayPerformance:perf}=require('./replayPerformance');
const CAPITAL_EXIT='Account capital exhausted';
function capitalFailed(state,session){
 return state.capitalFailureClock!=null||multiMarketTotals(state,session.startingBalance).equity<=0;
}
function capitalExhausted(state,session){
 return !state.books.some(b=>b.position)&&capitalFailed(state,session);
}
// Account capital is independent of the optional personal risk profile.
// A failure is irreversible, even if delayed liquidation improves equity.
// Only a fresh verified mark can be an execution price.
function enforceCapital(result,context,failureClock=null){
 if(!result.state||result.error)return result;
 let state=result.state;
 if(failureClock==null&&!capitalFailed(state,context.session))return {...result,depleted:false};
 state={...state,capitalFailureClock:state.capitalFailureClock??failureClock??state.clock};
 for(const b of state.books)for(const order of workingOrders(b))state=cancelMarketReplayOrder(state,b.key,order.id).state;
 const outcomes=[...(result.outcomes??[])];
 for(const book of state.books){
  if(!book.position||book.lastBar.time+book.intervalSeconds!==state.clock)continue;
  const closed=closeMarketReplayPosition(state,book.key,book.position.id,CAPITAL_EXIT);
  if(closed.error)throw Error(closed.error);
  state=closed.state;
  outcomes.push({marketKey:book.key,reason:CAPITAL_EXIT,price:book.lastBar.close,trade:closed.trade});
 }
 const synced=syncMarketRisk(state,{...context,events:result.risk?.events??context.events});
 return {...result,...synced,outcomes,depleted:!synced.state.books.some(b=>b.position)};
}
// Read and settle atomically: a failed look-ahead does not advance either
// the cursor or the execution state. Existing preview still uses raw frames.
// Optional normal-playback budget is checked against the SAME verified frame
// used for execution. Other callers retain the ordinary one-frame API.
async function advanceLifecycleFrame(merged,state,cursor,context,playback=null){
 if(capitalExhausted(state,context.session))return {error:'Account capital exhausted.'};
 let timing=perf.begin();
 const frame=await merged.nextFrame(cursor);
 perf.end(timing,'executionFrameLookup');
 if(!frame)return {error:'Historical period completed.'};
 const cost=playback?Math.min(60,frame.clock-state.clock):0;
 if(playback&&(cost>playback.budget||!playback.canAdvance()))return {waiting:true};
 timing=perf.begin();
 const ended=await merged.endedMarkets(frame.checkpoint);
 perf.end(timing,'terminalMarketLookup');
 const ending=frame.events.map(e=>e.marketKey).filter(key=>ended.includes(key));
 if(state.books.some(b=>ended.includes(b.key)&&!ending.includes(b.key)&&(b.position||workingOrders(b).length)))return {error:'A finished market contains unsettled exposure.'};
 timing=perf.begin();
 let failureClock=state.capitalFailureClock??(capitalFailed(state,context.session)?state.clock:null);
 const allowExposure=s=>{
  if(failureClock==null&&capitalFailed(s,context.session))failureClock=s.clock;
  return failureClock==null;
 };
 // Existing failures must not execute a working order on the next candle.
 if(failureClock!=null&&state.capitalFailureClock==null){
  const normalized=enforceCapital({state},context,failureClock);
  state=normalized.state;context={...context,events:normalized.risk.events};
 }
 const result=advanceRiskManagedMarketFrame(state,frame.clock,frame.events,{...context,allowExposure},ending);
 if(result.error){perf.end(timing,'riskAndExecution');return result;}
 const settled={...enforceCapital(result,context,failureClock),cursor:frame.checkpoint,endedMarkets:ended,finished:frame.clock===merged.endClock};
 perf.end(timing,'riskAndExecution');return playback?{...settled,cost}:settled;
}
async function submitLifecycleOrder(merged,state,cursor,key,draft,context){
 if(capitalFailed(state,context.session))return {error:'Account capital exhausted.'};
 if(state.clock!==cursor.clock)return {error:'Execution cursor changed.'};
 if((await merged.endedMarkets(cursor)).includes(key))return {error:'This market has reached its final eligible candle.'};
 return enforceCapital(submitRiskManagedMarketOrder(state,key,draft,context),context);
}
function closeLifecyclePosition(state,key,positionId,context){
 if(capitalFailed(state,context.session))return {error:'Account capital exhausted.'};
 return enforceCapital(closeRiskManagedMarketPosition(state,key,positionId,context),context);
}
// An SL or TP gesture can close contracts at market, so risk limits and the
// account capital are looked at again, as after any close.
function applyLifecycleLine(state,action,context){
 if(capitalFailed(state,context.session))return {error:'Account capital exhausted.'};
 const result=action(state);
 return result.error?result:enforceCapital({...result,...syncMarketRisk(result.state,context)},context);
}
module.exports={applyLifecycleLine,capitalFailed,capitalExhausted,enforceCapital,advanceLifecycleFrame,submitLifecycleOrder,closeLifecyclePosition};
