// Execution readiness is independent of initial candle-volume reconciliation.
// No REST fallback, old cycle, heartbeat or empty relay batch is a live price.
const {regularSession}=require('./liveTradingCalendar');
const MAX_AGE=15000,MAX_FUTURE_SKEW=2000;
function livePriceReadiness(series,contractId,now=Date.now()){
 if(!series||!contractId||series.contract?.id!==contractId)return {ready:false,reason:'Waiting for the selected contract'};
 const observation=series.livePriceObservation;
 if(!observation||observation.contractId!==contractId)return {ready:false,reason:'Waiting for a fresh WebSocket quote or trade'};
 const {price,observedAt,receivedAt}=observation;
 if(!Number.isFinite(price)||price<=0||price!==series.price)return {ready:false,reason:'Current live price unavailable'};
 if(!Number.isFinite(receivedAt)||!Number.isFinite(observedAt)||receivedAt>now||observedAt>now+MAX_FUTURE_SKEW)return {ready:false,reason:'Market timestamp unavailable or clock mismatch'};
 const age=Math.max(now-receivedAt,now-observedAt);
 if(age>=MAX_AGE)return {ready:false,reason:'Live market price is '+Math.floor(age/1000)+'s old'};
 return {ready:true,reason:null};
}
function practiceMarketReadiness(accountReady,series,instrument,contractId,now=Date.now()){
 if(!accountReady)return {ready:false,reason:'Waiting for synchronized account data'};
 const schedule=regularSession(instrument,now);
 if(!schedule)return {ready:false,reason:'Trading schedule unavailable'};
 if(!schedule.tradingOpen||schedule.label)return {ready:false,reason:schedule.label||'Trading closed'};
 return livePriceReadiness(series,contractId,now);
}
module.exports={livePriceReadiness,practiceMarketReadiness};
