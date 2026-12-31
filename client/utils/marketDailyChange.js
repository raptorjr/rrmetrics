const {regularDailySession,regularSessionTiming}=require('./liveTradingCalendar');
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
function retainSessionQuote(previous,incoming,receivedAt){
 // A reference is session metadata, but a future-dated quote must not
 // displace an already usable reference. Use the actual receipt clock.
 if(!incoming||!Number.isFinite(incoming.ms)||!valid(incoming.previousClose)||Number.isFinite(receivedAt)&&incoming.ms>receivedAt+1000)return previous??null;
 return !previous||incoming.ms>=previous.ms?incoming:previous;
}
// Keep the last actual market observation independent of candle reloading.
// Older/replayed events must not refresh its age or replace a newer price.
function retainMarketObservation(previous,quote,trade,receivedAt){
 const newest=quote&&(!trade||quote.ms>=trade.ms)?quote:trade;
 if(!newest||!Number.isFinite(newest.ms)||!valid(newest.price)||!Number.isFinite(receivedAt)||previous&&newest.ms<previous.ms)return previous??null;
 return {ms:newest.ms,price:newest.price,receivedAt};
}
function restoreMarketDailyState(prior,contractId){
 const same=prior?.market?.key===contractId;
 return {sessionQuote:same?prior.sessionQuote??null:null,dailyChangeObservation:same?prior.dailyChangeObservation??null:null};
}
// A provider previous close is session data, not a streaming price. Keep it
// for the observed regular session only. Unknown schedules retain the short
// freshness window rather than assuming a session boundary.
function providerBaseline(root,quote,nowMs){
 if(!quote||!Number.isFinite(quote.ms)||quote.ms>nowMs+1000||!valid(quote.previousClose))return null;
 const session=regularDailySession(root,nowMs);
 if(session)return quote.ms>=session.start*1000&&quote.ms<session.end*1000?quote.previousClose:null;
 return nowMs-quote.ms<=15000?quote.previousClose:null;
}
// While the exchange is closed, a reading counts only when it was taken in the
// session that just ended: that one stays up until the next opening. Own
// trading hours and holidays follow the same calendar as the status bar.
function inEndedSession(root,ms,nowMs){
 if(!Number.isFinite(ms)||ms>nowMs)return false;
 const then=regularSessionTiming(root,ms);
 if(!then?.marketOpen||then.exchangeNextAt>nowMs)return false;
 return regularSessionTiming(root,then.exchangeNextAt).exchangeNextAt>nowMs;
}
// The provider's reference from this page or from the server, with the newest
// price of that session: seen here, saved by the server, or the last candle.
function closedDailyChange(market,series,nowMs){
 const root=market.instrument,saved=series.savedDayChange,seen=series.dailyChangeObservation,bar=series.candles?.at(-1);
 const newest=list=>list.filter(r=>valid(r.value)&&inEndedSession(root,r.ms,nowMs)).sort((a,b)=>b.ms-a.ms)[0]?.value;
 const baseline=newest([{ms:series.sessionQuote?.ms,value:series.sessionQuote?.previousClose},{ms:saved?.referenceMs,value:saved?.previousClose}]);
 const current=newest([{ms:seen?.ms,value:seen?.price},{ms:saved?.priceMs,value:saved?.price},{ms:bar?bar.time*1000+59999:NaN,value:bar?.close}]);
 if(!valid(baseline)||!valid(current))return null;
 const points=current-baseline;
 return {current,baseline,points,percent:points/baseline*100,source:'Change at the last close, against the provider previous close'};
}
function marketDailyChange({market,series,live,at,nowMs=at*1000}){
 if(!market||!series||!Number.isSafeInteger(at)||at<=0)return null;
 const bars=series.candles??[],step=timeframeSeconds(series.baseTimeframe);
 let current,baseline,source,stale=false;
 // Without a saved change, prices that do arrive still count below: the
 // calendar can miss a special session.
 const ended=live&&regularSessionTiming(market.instrument,nowMs)?.marketOpen===false?closedDailyChange(market,series,nowMs):null;
 if(ended)return ended;
 if(live){
  const quote=series.sessionQuote;
  const fresh=series.status==='Connected'||/^REST candles$|initial volume provisional|first candle partial|initial candle unverified/i.test(series.status??'');
  // Brief quiet periods keep the last observed price visibly stale; a
  // disconnected feed or an expired observation remains unavailable.
  const observation=Object.hasOwn(series,'dailyChangeObservation')?series.dailyChangeObservation:null;
  // Only an existing, timestamped stream observation may bridge a
  // subscription restart; a REST seed cannot masquerade as a new tick.
  const receivedAt=Object.hasOwn(series,'dailyChangeObservation')?observation?.receivedAt:series.receivedAt;
  stale=series.status==='WebSocket · waiting for market data'||!!observation&&(series.status==='Connecting WebSocket market stream'||series.dailyChangeRecovering===true);
  if((!fresh&&!stale)||!Number.isFinite(receivedAt)||nowMs-receivedAt>60000||receivedAt>nowMs+1000)return null;
  if(observation&&nowMs-receivedAt>15000)stale=true;
  // The display may retain a recent verified percentage, never an execution
  // price. Clear it at the session boundary or when observation age expires.
  current=Object.hasOwn(series,'dailyChangeObservation')?observation?.price:series.price;
  baseline=providerBaseline(market.instrument,quote,nowMs);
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
  const session=replayDailySession(market,at);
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
// Virtual has no provider settlement field. Use the same exact regular
// closing-candle reference as the legacy array path, on the frozen raw source.
// Only one small reference per loader/session is retained, not a price prefix.
const replayBaselines=new WeakMap();
function replayDailySession(market,at){
 if(!Number.isSafeInteger(at)||at<=0)return null;
 const session=regularDailySession(market?.instrument,at*1000);
 if(session)return session;
 // At the instant the last candle completes, the exchange is already
 // closed. Its final daily change still belongs to the ending session.
 const ending=regularDailySession(market?.instrument,at*1000-1000);
 return ending?.end===at?ending:null;
}
async function pagedReplayDailyChange({market,series,at,masked=false}){
 const loader=series?.loader,step=timeframeSeconds(series?.baseTimeframe);
 const session=replayDailySession(market,at);
 if(!loader||typeof loader.readBarAtOrBefore!=='function'||!session||!step||step>3600)return null;
 const end=previousRegularClose(market.instrument,session);
 if(!end||end>at)return null;
 const key=market.key+'|'+market.instrument+'|'+step+'|'+session.label;
 let cached=replayBaselines.get(loader);
 if(cached?.key!==key){
  const promise=loader.readBarAtOrBefore(end-step).then(bar=>bar&&bar.time+step===end&&valid(bar.close)?bar.close:null);
  cached={key,promise};replayBaselines.set(loader,cached);
  promise.catch(()=>{if(replayBaselines.get(loader)===cached)replayBaselines.delete(loader);});
 }
 const baseline=await cached.promise;
 if(!valid(baseline))return null;
 const current=await loader.readBarAtOrBefore(at-step);
 if(!current||current.time<session.start||current.time+step>at||!valid(current.close))return null;
 const points=current.close-baseline,percent=points/baseline*100;
 return Number.isFinite(percent)?{current:current.close,baseline,points,percent,source:masked?'Prior regular session close · shifted practice prices':'Prior regular session closing candle'}:null;
}
function replayDailyChangeContext(market,series,at){
 const session=replayDailySession(market,at);
 return series?.loader&&session?{loader:series.loader,key:market.key,root:market.instrument,base:series.baseTimeframe,session:session.label,at}:null;
}
function sameReplayDailyContext(a,b){
 return !!a&&!!b&&a.loader===b.loader&&a.key===b.key&&a.root===b.root&&a.base===b.base&&a.session===b.session;
}
function selectReplayDailyChange(record,target){
 return sameReplayDailyContext(record?.context,target)&&record.context.at<=target.at?record.change:null;
}
// UI-only memory: retain the last verified same-contract/session percentage
// during a temporary missing observation or reference. Never extend the
// original observation age, never use this record for execution.
function stableLiveDailyDisplay(previous,{market,series,change,at,nowMs=at*1000}){
 const session=regularDailySession(market?.instrument,nowMs);
 const key=market?.key,scope=key&&session?key+'|'+session.label:null;
 const receivedAt=series?.dailyChangeObservation?.receivedAt??series?.receivedAt;
 if(change){return {change,record:scope&&Number.isFinite(receivedAt)?{scope,receivedAt,change}:null};}
 const status=series?.status??'';
 const recovering=!series||status==='Connected'||status==='REST candles'||status==='WebSocket · waiting for market data'||status==='Connecting WebSocket market stream'||series?.dailyChangeRecovering===true||/initial volume provisional|first candle partial|initial candle unverified/i.test(status);
 if(!scope||previous?.scope!==scope||!recovering||/revoked|reconnect manually|authentication|unauthorized|overflow/i.test(status)||nowMs-previous.receivedAt>60000||previous.receivedAt>nowMs+1000)return {change:null,record:null};
 return {change:{...previous.change,stale:true},record:previous};
}
module.exports={stableLiveDailyDisplay,marketDailyChange,retainSessionQuote,retainMarketObservation,restoreMarketDailyState,pagedReplayDailyChange,replayDailyChangeContext,sameReplayDailyContext,selectReplayDailyChange};
