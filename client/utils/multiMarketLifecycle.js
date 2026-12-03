// Lifecycle host for persistent multi-market replay. Only a verified
// merged cursor may decide the last executable candle of each market.
const {multiMarketTotals,marketBook,cancelMarketReplayOrder}=require('./multiMarketReplay');
const {advanceRiskManagedMarketFrame,submitRiskManagedMarketOrder,closeRiskManagedMarketPosition}=require('./multiMarketRisk');
const {workingOrders}=require('./replayOrderQueue');
const {replayPerformance:perf}=require('./replayPerformance');
function capitalExhausted(state,session){
 return !state.books.some(b=>b.position)&&Math.round(multiMarketTotals(state,session.startingBalance).balance*100)<=0;
}
function stopIfDepleted(result,session){
 if(!result.state)return result;
 const depleted=capitalExhausted(result.state,session);
 if(!depleted)return {...result,depleted:false};
 let state=result.state;
 for(const b of state.books)for(const order of workingOrders(b))state=cancelMarketReplayOrder(state,b.key,order.id).state;
 return {...result,state,depleted:true};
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
 const result=advanceRiskManagedMarketFrame(state,frame.clock,frame.events,{...context,allowExposure:s=>!capitalExhausted(s,context.session)},ending);
 if(result.error){perf.end(timing,'riskAndExecution');return result;}
 const settled={...stopIfDepleted(result,context.session),cursor:frame.checkpoint,endedMarkets:ended,finished:frame.clock===merged.endClock};
 perf.end(timing,'riskAndExecution');return playback?{...settled,cost}:settled;
}
async function submitLifecycleOrder(merged,state,cursor,key,draft,context){
 if(capitalExhausted(state,context.session))return {error:'Account capital exhausted.'};
 if(state.clock!==cursor.clock)return {error:'Execution cursor changed.'};
 if((await merged.endedMarkets(cursor)).includes(key))return {error:'This market has reached its final eligible candle.'};
 return stopIfDepleted(submitRiskManagedMarketOrder(state,key,draft,context),context.session);
}
function closeLifecyclePosition(state,key,positionId,context){
 return stopIfDepleted(closeRiskManagedMarketPosition(state,key,positionId,context),context.session);
}
module.exports={capitalExhausted,advanceLifecycleFrame,submitLifecycleOrder,closeLifecyclePosition};
