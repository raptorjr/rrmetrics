const {regularDailySession}=require('./liveTradingCalendar');
const {timeframeSeconds}=require('./historicalReplay');
const DAY=86400;
const valid=v=>Number.isFinite(v)&&v>0;
function previousRegularClose(root,session){
 let label=session.label-DAY;
 while([0,6].includes(new Date(label*1000).getUTCDay()))label-=DAY;
 return regularDailySession(root,(label+12*3600)*1000)?.end??null;
}
// Binary search sorted bars, using only completed source candles in replay.
function atOrBefore(bars,time){
 let lo=0,hi=bars.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(bars[mid].time<=time)lo=mid+1;else hi=mid;}
 return lo?bars[lo-1]:null;
}
// A sparse price quote must not erase the last complete reference quote.
function retainSessionQuote(previous,incoming){
 if(!incoming||!Number.isFinite(incoming.ms)||!valid(incoming.previousClose))return previous??null;
 return !previous||incoming.ms>=previous.ms?incoming:previous;
}
// A provider previous close is session data, not a streaming price. Keep it
// for the observed regular session only. Unknown schedules retain the short
// freshness window rather than assuming a session boundary.
function providerBaseline(root,quote,at){
 if(!quote||!Number.isFinite(quote.ms)||quote.ms>at*1000+1000||!valid(quote.previousClose))return null;
 const session=regularDailySession(root,at*1000);
 if(session)return quote.ms>=session.start*1000&&quote.ms<session.end*1000?quote.previousClose:null;
 return at*1000-quote.ms<=15000?quote.previousClose:null;
}
function marketDailyChange({market,series,live,at}){
 if(!market||!series||!Number.isSafeInteger(at)||at<=0)return null;
 const bars=series.candles??[],step=timeframeSeconds(series.baseTimeframe);
 let current,baseline,source,stale=false;
 if(live){
  const quote=series.sessionQuote;
  const fresh=series.status==='Connected'||/^REST candles$|initial volume provisional|first candle partial|initial candle unverified/i.test(series.status??'');
  // Brief quiet periods keep the last observed price visibly stale; a
  // disconnected feed or an expired observation remains unavailable.
  stale=series.status==='WebSocket · waiting for market data';
  if((!fresh&&!stale)||!Number.isFinite(series.receivedAt)||at*1000-series.receivedAt>60000||series.receivedAt>at*1000+1000)return null;
  current=series.price;
  baseline=providerBaseline(market.instrument,quote,at);
  // Live must match the provider's daily-change reference. A regular
  // session closing candle is not necessarily the provider's previous
  // settlement/close. Never publish a provisional percentage during
  // REST bootstrap, sparse streaming updates or a session rollover.
  if(!valid(baseline))return null;
  source='Provider previous close';
 }else if(step){
  current=atOrBefore(bars,at-step)?.close;
 }
 if(!valid(current))return null;
 if(!valid(baseline)){
  // Only the already verified regular schedule roots. No guessing holiday
  // close times, no using the last available bar when the close is absent.
  const session=regularDailySession(market.instrument,at*1000);
  if(!session||!step||step>3600)return null;
  const end=previousRegularClose(market.instrument,session);
  if(!end||end>at)return null;
  const bar=atOrBefore(bars,end-step);
  if(!bar||bar.time+step!==end||!valid(bar.close))return null;
  // Replay uses completed, revealed candles only.
  const currentBar=atOrBefore(bars,at-step);
  if(!currentBar||currentBar.time<session.start)return null;
  baseline=bar.close;source='Prior regular session closing candle';
 }
 const points=current-baseline,percent=points/baseline*100;
 return Number.isFinite(percent)?{current,baseline,points,percent,source,...(stale?{stale:true}:{})}:null;
}
module.exports={marketDailyChange,retainSessionQuote};
