// Execution readiness is independent of initial candle-volume reconciliation.
// No REST fallback, old cycle, heartbeat or empty relay batch is a live price.
const {regularSession}=require('./liveTradingCalendar');
const {marketFaultText,STOPPED}=require('./marketFault');
const MAX_AGE=15000,MAX_FUTURE_SKEW=2000;
// The server's word on a silent price stream (MarketQuietChecks), repeated
// every 5 s. Without a recent one nothing is known about the silence.
const FEED_MAX_AGE=12000,CHECK_GRACE=30000;
function marketFeedState(series,now=Date.now()){
 const feed=series?.feed;
 return feed&&Number.isFinite(feed.receivedAt)&&now>=feed.receivedAt&&now-feed.receivedAt<FEED_MAX_AGE?feed.state:null;
}
const duration=ms=>{
 const s=Math.round(ms/1000);if(s<120)return s+' seconds';
 const m=Math.round(s/60);return m<120?m+' minutes':Math.round(m/60)+' hours';
};
const unavailable=(reason,code)=>({ready:false,reason,code});
function livePriceReadiness(series,contractId,now=Date.now()){
 if(!series||!contractId||series.contract?.id!==contractId)return unavailable('Waiting for the selected contract','market-contract');
 const observation=series.livePriceObservation;
 if(!observation||observation.contractId!==contractId)return unavailable(marketFaultText(series.status)??'Waiting for a fresh WebSocket quote or trade','market-no-observation');
 const {price,observedAt,receivedAt}=observation;
 if(!Number.isFinite(price)||price<=0||price!==series.price)return unavailable('Current live price unavailable','market-price-mismatch');
 if(!Number.isFinite(receivedAt)||!Number.isFinite(observedAt))return unavailable('The price has no valid time','market-clock');
 if(receivedAt>now)return unavailable('This device\'s clock was changed. Waiting for the next price','market-clock');
 // A price cannot arrive before it happened, so this device's clock is behind.
 // Compare with the receipt, not with now: otherwise the price becomes usable
 // for a moment whenever the market is quiet. Never correct the price time
 // here instead: order verification searches the provider up to this clock.
 const behind=observedAt-receivedAt;
 if(behind>MAX_FUTURE_SKEW)return unavailable('This device\'s clock is about '+duration(behind)+' behind. Sync it in the device\'s date and time settings','market-clock');
 const age=Math.max(now-receivedAt,now-observedAt),feed=marketFeedState(series,now);
 if(age>=MAX_AGE&&feed==='stopped')return unavailable(STOPPED,'market-stopped');
 // A confirmed slow market: the server has nothing newer than this price and
 // TopstepX shows no trade since. The last price is then the current one.
 if(age>=MAX_AGE&&feed==='quiet'&&Number.isFinite(series.feed.lastMs)&&observedAt>=series.feed.lastMs)return {ready:true,reason:null};
 // Just received, yet old: late delivery or a clock ahead. RR cannot tell which.
 if(age>=MAX_AGE&&now-receivedAt<MAX_AGE&&receivedAt-observedAt>=MAX_AGE)return unavailable('Prices arrive '+duration(receivedAt-observedAt)+' late, or this device\'s clock is ahead','market-stale');
 // The answer is on its way: no text yet, but no trading on it either.
 if(age>=MAX_AGE&&series.feed&&age<CHECK_GRACE)return unavailable('Checking the price','market-checking');
 if(age>=MAX_AGE)return unavailable('Live market price is '+Math.floor(age/1000)+'s old','market-stale');
 return {ready:true,reason:null};
}
function practiceMarketReadiness(accountReady,series,instrument,contractId,now=Date.now()){
 if(!accountReady)return unavailable('Waiting for synchronized account data','market-account');
 // A product Topstep added later is not in RR's list: its general hours apply,
 // a fresh price is still needed and TopstepX itself refuses when closed.
 const schedule=instrument?regularSession(instrument,now)??regularSession('ES',now):null;
 if(!schedule)return unavailable('Trading schedule unavailable','market-schedule');
 if(!schedule.tradingOpen||schedule.label)return unavailable(schedule.label||'Trading closed','market-closed');
 return livePriceReadiness(series,contractId,now);
}
// Optional tighter executable-quote preference for a close. A quote is
// not the last trade, and its age is not refreshed by unrelated events.
const CLOSE_QUOTE_MAX_AGE=2000;
function freshExecutableQuote(observation,contractId,now=Date.now()){
 if(!observation||!contractId||observation.contractId!==contractId||!Number.isFinite(now))return null;
 const {bid,ask,observedAt,receivedAt}=observation;
 if(!Number.isFinite(bid)||!Number.isFinite(ask)||bid<=0||ask<bid||!Number.isFinite(observedAt)||!Number.isFinite(receivedAt)||receivedAt>now||observedAt>receivedAt+MAX_FUTURE_SKEW)return null;
 const ageMs=Math.max(now-receivedAt,now-observedAt);
 if(ageMs>=CLOSE_QUOTE_MAX_AGE)return null;
 return {bid,ask,ageMs};
}
// Text for the overlay on the order ticket while trading is closed. None
// during the flattening window: positions must stay manageable then.
function closedTicketText(readiness){
 if(readiness?.code!=='market-closed')return null;
 const reason=readiness.reason;
 if(reason==='Topstep flattening window')return null;
 if(reason==='Market closed · scheduled break')return 'Market closed';
 if(reason==='Topstep trading closed · market open')return 'Topstep trading closed';
 return reason||'Trading closed';
}
module.exports={marketFeedState,CHECK_GRACE,livePriceReadiness,practiceMarketReadiness,freshExecutableQuote,closedTicketText};
