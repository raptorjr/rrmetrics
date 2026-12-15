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
// Optional tighter executable-quote preference for a close. A quote is
// not the last trade, and its age is not refreshed by unrelated events.
const CLOSE_QUOTE_MAX_AGE=2000;
function freshExecutableQuote(observation,contractId,now=Date.now()){
 if(!observation||!contractId||observation.contractId!==contractId||!Number.isFinite(now))return null;
 const {bid,ask,observedAt,receivedAt}=observation;
 if(!Number.isFinite(bid)||!Number.isFinite(ask)||bid<=0||ask<bid||!Number.isFinite(observedAt)||!Number.isFinite(receivedAt)||receivedAt>now||observedAt>now+MAX_FUTURE_SKEW)return null;
 const ageMs=Math.max(now-receivedAt,now-observedAt);
 if(ageMs>=CLOSE_QUOTE_MAX_AGE)return null;
 return {bid,ask,ageMs};
}
module.exports={livePriceReadiness,practiceMarketReadiness,freshExecutableQuote};
