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
function marketDailyChange({market,series,live,at}){
 if(!market||!series||!Number.isSafeInteger(at)||at<=0)return null;
 const bars=series.candles??[],step=timeframeSeconds(series.baseTimeframe);
 let current,baseline,source;
 if(live){
  const quote=series.sessionQuote;
  const fresh=series.status==='Connected'||/^REST candles$|initial volume provisional|first candle partial|initial candle unverified/i.test(series.status??'');
  if(!fresh||!Number.isFinite(series.receivedAt)||at*1000-series.receivedAt>60000||series.receivedAt>at*1000+1000)return null;
  current=series.price;
  if(quote&&Number.isFinite(quote.ms)&&quote.ms<=at*1000+1000&&at*1000-quote.ms<=15000&&valid(quote.previousClose)){
   baseline=quote.previousClose;source='Provider previous close';
  }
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
  // Require an observed current-session bar as well (not an old quote).
  const currentBar=atOrBefore(bars,live?at:at-step);
  if(!currentBar||currentBar.time<session.start)return null;
  baseline=bar.close;source='Prior regular session closing candle';
 }
 const points=current-baseline,percent=points/baseline*100;
 return Number.isFinite(percent)?{current,baseline,points,percent,source}:null;
}
module.exports={marketDailyChange};
