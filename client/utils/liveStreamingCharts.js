// REST supplies completed history and a provisional forming candle. The
// initial seed and overlapping ticks never have their volumes summed.
const {createRestChartSource}=require('./liveRestCharts');
const {createMinuteSeries}=require('./liveMarketData');
const {STOPPED}=require('./marketFault');
const {streamReason}=require('./liveMirrorEvents');
const {regularSession,allScheduledClosed}=require('./liveTradingCalendar');
const {retainSessionQuote,retainMarketObservation,restoreMarketDailyState}=require('./marketDailyChange');
const {livePriceReadiness,marketFeedState,CHECK_GRACE}=require('./practiceMarketReadiness');
const MINUTE=60000,MAX_BUFFER=50000;
// A brief transport failure can recover; a second replacement in a short
// period indicates a competing API client. Never fight it indefinitely.
function createMarketReconnectPolicy(now=Date.now){
 let replacementAt=null,failures=0,blockedUntil=0,paused=null;
 return {
  next(kind,retryAfterMs){
   const at=now();
   if(paused)return null;
   if(kind==='replaced'){
    if(replacementAt!==null&&at-replacementAt<120000){paused='replaced';return null;}
    replacementAt=at;
   }else failures=Math.min(4,failures+1);
   const delay=kind==='rate-limited'?Math.max(60000,Math.min(86400000,Number.isFinite(retryAfterMs)?retryAfterMs:60000)):kind==='replaced'?2000:[2000,5000,15000,60000][failures-1];
   blockedUntil=Math.max(blockedUntil,at+delay);
   return blockedUntil-at;
  },
  remaining:()=>Math.max(0,blockedUntil-now()),
  paused:()=>paused!==null,
  stable:()=>{failures=0;},
  resume:()=>{if(paused!=='replaced'){paused=null;failures=0;}},
  manual:()=>{paused=null;replacementAt=null;failures=0;}
 };
}
// Layout changes still debounce; a foreground recovery has already been
// coalesced by observeLiveResume. Never shorten a provider retry deadline.
function marketReconnectDelay(remaining,foreground=false){return Math.max(foreground?0:750,remaining);}
function latestStreamPrice(quote,trade,fallback){
 return quote&&(!trade||quote.ms>=trade.ms)?quote.price:trade?.price??fallback;
}
function initializeStreamSeries(item,buffer,fallbackCutoff){
 const requestedEndAt=Number.isFinite(item.requestedEndAt)?item.requestedEndAt:fallbackCutoff;
 const cutoff=Math.floor(requestedEndAt/MINUTE)*MINUTE;
 const completed=item.candles.filter(b=>b.time*1000<cutoff);
 if(!completed.length)throw Error('No completed history');
 const seed=item.partialBar?.time*1000===cutoff?item.partialBar:null;
 const series=createMinuteSeries(completed,cutoff,seed,requestedEndAt);
 for(const t of buffer)series.add(t);
 return {series,cutoff,seeded:!!seed};
}
// A local snapshot may replace only the overlapping stream-owned portion of
// a previous exact-contract chart. Preserve REST-confirmed history, never
// bridge a different epoch or a gap outside retention. The snapshot's
// forming candle is provisional stream evidence, not a fresh order price.
function recoverObservedSeries(prior,snapshot){
 const p=prior?.continuity;
 if(!p?.corrected||!snapshot||snapshot.invalid||p.epoch!==snapshot.epoch||snapshot.sequence<p.sequence)return null;
 const boundary=Math.max(p.fromMs,snapshot.candidateFromMs);
 const last=prior.candles?.at(-1)?.time*1000;
 if(!Number.isSafeInteger(boundary)||boundary%MINUTE||!Number.isSafeInteger(last)||last<boundary)return null;
 const completed=prior.candles.filter(b=>b.time*1000<boundary);
 if(!completed.length)return null;
 const series=createMinuteSeries(completed,boundary);
 for(const b of snapshot.bars)if(b.time*1000>=boundary&&!series.reconcile(b))return null;
 return {series,cutoff:boundary,sequence:snapshot.sequence,epoch:snapshot.epoch};
}
// A brand-new reader can use a REST-confirmed prefix (or a warm server
// baseline from the same epoch) plus the current server-owned minute suffix.
// No old browser state is required; no cached tick authorizes an order.
function recoverObservedBaseline(item,snapshot){
 if(!item||!snapshot||snapshot.invalid||!Number.isFinite(item.requestedEndAt)||!Number.isFinite(snapshot.capturedAtMs)||snapshot.capturedAtMs<item.requestedEndAt||item.observedEpoch&&item.observedEpoch!==snapshot.epoch)return null;
 const cutoff=Math.floor(item.requestedEndAt/MINUTE)*MINUTE;
 if(!Number.isSafeInteger(snapshot.candidateFromMs)||snapshot.candidateFromMs>cutoff)return null;
 // The server identifies where its observed suffix starts. Preserve native
 // prefix provenance and accept late minute patches throughout that suffix.
 const from=item.observedEpoch&&Number.isSafeInteger(item.observedFromMs)&&item.observedFromMs%MINUTE===0&&item.observedFromMs>=0&&item.observedFromMs<=cutoff?item.observedFromMs:cutoff;
 const boundary=Math.max(from,snapshot.candidateFromMs);
 const completed=item.candles?.filter(b=>b.time*1000<boundary);
 if(!completed?.length)return null;
 const series=createMinuteSeries(completed,boundary);
 for(const b of snapshot.bars)if(b.time*1000>=boundary&&!series.reconcile(b))return null;
 return {series,cutoff:boundary,sequence:snapshot.sequence,epoch:snapshot.epoch};
}
function applyObservedUpdate(channel,update,trades){
 if(!update||update.invalid||update.epoch!==channel.epoch||!trades.length)return false;
 let sequence=channel.sequence;
 for(const t of trades)if(t.epoch!==channel.epoch||t.sequence!==++sequence)return false;
 if(update.sequence!==sequence)return false;
 for(const b of update.bars)if(b.time*1000>=channel.cutoff&&!channel.series.reconcile(b))return false;
 channel.sequence=sequence;return true;
}
// A versioned initial frame contains the new reader's actual notices,
// not cached ticks: ProjectXNoticeBuffer.initial drains notices received
// since attach, alongside the snapshot watermark. The overlapping trades
// must NOT be applied to OHLCV twice. They can independently supply the
// latest price only if observed in this connection's time window and
// validated against the exact recovered epoch/sequence. Reference quotes,
// prior browser observations and snapshot closes are never candidates.
function initialRecoveredPriceEvent(event,channel,startedAt,receivedAt){
 const fresh=value=>Number.isFinite(startedAt)&&Number.isFinite(value?.ms)&&value.ms>=startedAt&&livePriceReadiness({contract:{id:event.contractId},price:value.price,livePriceObservation:{contractId:event.contractId,price:value.price,observedAt:value.ms,receivedAt}},event.contractId,receivedAt).ready;
 const quote=fresh(event.quote)?event.quote:null;
 const trades=event.trades.filter(t=>channel.epoch&&t.epoch===channel.epoch&&Number.isSafeInteger(t.sequence)&&t.sequence>0&&t.sequence<=channel.sequence&&fresh(t));
 return {...event,quote,trades};
}
// The server's newest live quote when this reader joined its running stream.
// Accepted only from the same unbroken stream as the snapshot (epoch) and
// only while the ordinary freshness rule accepts it, so a phone that wakes
// does not wait for the next price change.
function initialLatestPriceEvent(entry,channel,receivedAt){
 const q=entry?.quote;
 if(!q||!channel?.epoch||entry.epoch!==channel.epoch||!Number.isFinite(q.ms)||!Number.isFinite(q.price))return null;
 if(!livePriceReadiness({contract:{id:entry.contractId},price:q.price,livePriceObservation:{contractId:entry.contractId,price:q.price,observedAt:q.ms,receivedAt}},entry.contractId,receivedAt).ready)return null;
 return {contractId:entry.contractId,trades:[],quote:q,latest:true};
}
// A phone that sleeps cannot notice a lost server; a timer gap is not silence.
const RELAY_SILENCE_MS=15000,TIMER_GAP_MS=3000;
const tracePrice=fields=>{try{require('./tradingDiagnostics').record('market-price',fields);}catch{/* diagnostics never block prices */}};
const traceFeed=fields=>{try{require('./tradingDiagnostics').record('market-feed',fields);}catch{/* diagnostics never block prices */}};
function createStreamingChartSource({request,readEvents,releaseView,signal,onChange,onStatus,onRevoked,now=Date.now,diagnostics=null}){
 const viewId=typeof globalThis.crypto?.randomUUID==='function'?globalThis.crypto.randomUUID():null;let revision=0;
 const nextView=()=>viewId?{id:viewId,revision:++revision}:undefined;
 const release=()=>{if(viewId&&revision>0)void releaseView?.(nextView());};
 let markets=[],history={},streamed={},archives={},visible=[],started=false,stopped=false,cycle=null,restartTimer=null,closureTimer=null,revoked=false,startupTimer=null,starting=false,startupFailures=0,startupLayout=null;
 const recovery=createMarketReconnectPolicy(now);
 const alive=()=>!stopped&&!signal.aborted;
 // The last session's daily change per contract, saved by the server. Asked
 // for only while the exchange is closed, when no price stream is open.
 let dayChanges=new Map(),dayRead=null;
 const withDay=items=>Object.fromEntries(Object.entries(items).map(([symbol,item])=>{const saved=dayChanges.get(item.market?.key);return [symbol,saved&&item.savedDayChange!==saved?{...item,savedDayChange:saved}:item];}));
 function readDayChanges(){
  dayRead??=Promise.resolve().then(()=>request('market-day-changes',{},signal)).then(data=>{
   if(!alive()||!Array.isArray(data?.changes))return false;
   dayChanges=new Map(data.changes.filter(c=>typeof c?.contractId==='string').map(c=>[c.contractId,c]));
   history=withDay(history);streamed=withDay(streamed);publish();return true;
  }).catch(()=>false).finally(()=>{dayRead=null;});
  return dayRead;
 }
 const publish=()=>{if(alive())onChange({markets,series:{...history,...streamed},archives});};
 const rest=createRestChartSource({request,signal,now,polling:false,diagnostics,onChange:data=>{markets=data.markets;history=withDay(data.series);archives=data.archives??{};publish();},onStatus});
 const current=c=>alive()&&cycle===c&&!c.controller.signal.aborted;
 const selectedMarkets=()=>markets.filter(m=>visible.includes(m.displaySymbol));
 const closed=()=>allScheduledClosed(selectedMarkets(),now());
 function halt(){if(cycle){cycle.controller.abort();clearInterval(cycle.timer);cycle=null;}}
 function mark(status,recovering=false){streamed=Object.fromEntries(Object.entries({...history,...streamed}).map(([symbol,item])=>[symbol,{...item,status,feed:null,dailyChangeRecovering:recovering,livePriceObservation:null,liveQuoteObservation:null}]));publish();onStatus(status);}
 function stop(){if(stopped)return;stopped=true;clearTimeout(restartTimer);clearTimeout(closureTimer);clearTimeout(startupTimer);halt();release();rest.stop();signal.removeEventListener('abort',stop);}
 signal.addEventListener('abort',stop,{once:true});
 function fail(c,status){if(!current(c))return;mark(status);halt();}
 function waitForOpen(){
  // Keep an already authorized source lease through the daily break. A
  // closed or revoked upstream session is never reopened by a detached lease.
  halt();clearTimeout(closureTimer);mark('Market closed · waiting for scheduled reopening');
  let dayKnown=false;
  const readDay=()=>{void readDayChanges().then(ok=>{dayKnown=ok;});};
  readDay();
  const check=()=>{if(!alive())return;if(closed()){if(!dayKnown)readDay();closureTimer=setTimeout(check,15000);}else void connect();};
  closureTimer=setTimeout(check,15000);
 }
 function retryStream(c,kind,status,retryAfterMs){
  if(!current(c))return;
  halt();clearTimeout(restartTimer);clearTimeout(closureTimer);
  const delay=recovery.next(kind,retryAfterMs);
  if(delay===null){mark(status+' · reconnect manually');return;}
  if(closed()&&kind!=='rate-limited'){waitForOpen();return;}
  mark(status+' · retrying in '+Math.ceil(delay/1000)+'s',true);
  restartTimer=setTimeout(()=>void connect(),delay);
 }
 function interrupted(c,status){if(!current(c))return;if(closed())waitForOpen();else retryStream(c,'network',status);}
 function revoke(c,error){if(!current(c))return;revoked=true;clearTimeout(restartTimer);clearTimeout(closureTimer);fail(c,error?.deviceAuthRequired?'Browser verification required':'Provider session revoked — authenticate before reconnecting');onRevoked?.(error);}
 async function reconcile(c,symbol,ch){
  if(!current(c)||ch.correcting||ch.corrected||ch.attempts>=3||now()<ch.retryAt)return;
  ch.correcting=true;ch.attempts++;
  try{
   const bar=await rest.readCompletedMinute(symbol,ch.cutoff);
   if(!current(c))return;
   if(bar){if(!ch.series.reconcile(bar))throw Error('Completed candle could not be applied.');ch.corrected=true;ch.barsDirty=true;}
   else if(!ch.series.snapshot().some(b=>b.time*1000===ch.cutoff)&&ch.attempts===3)ch.corrected=true;
  }catch(e){
   if(!current(c))return;
   if(e.status===401||e.status===403){revoke(c,e);return;}
   if(e.status===404){ch.attempts=3;}else ch.retryAt=now()+Math.max(10000,e.retryAfterMs??0);
  }finally{if(current(c)){ch.correcting=false;ch.retryAt=Math.max(ch.retryAt,now()+10000);ch.dirty=true;update(c);}}
 }
 function update(c){
  if(!current(c))return;
  const at=now();let changed=false;
  for(const [symbol,channel] of c.channels){
   if(!channel.series)continue;
   const prior=streamed[symbol],feed=marketFeedState(channel,at),fresh=feed!=='stopped'&&(channel.receivedAt>0&&at-channel.receivedAt<(channel.feed?CHECK_GRACE:15000)||feed==='quiet');
   if(!channel.corrected&&at>=channel.cutoff+MINUTE+5000)void reconcile(c,symbol,channel);
   const schedule=regularSession(history[symbol]?.market?.instrument,at);
   const status=!fresh&&schedule?.marketOpen===false?schedule.label:feed==='stopped'?STOPPED:!fresh?'WebSocket · waiting for market data':!channel.corrected?(channel.attempts>=3&&!channel.correcting?'WebSocket · initial candle unverified':(channel.seeded?'WebSocket · initial volume provisional':'WebSocket · first candle partial')):'Connected';
   if(!channel.dirty&&prior?.status===status)continue;
   const bars=channel.barsDirty?channel.series.snapshot():prior?.candles??channel.series.snapshot();
   const price=latestStreamPrice(channel.quote,channel.lastTrade,bars.at(-1)?.close);
   const observation=c.relayConnected?channel.livePriceObservation:null;
   streamed={...streamed,[symbol]:{...history[symbol],candles:bars,price,feed:channel.feed,sessionQuote:channel.sessionQuote,dailyChangeObservation:channel.dailyChangeObservation,status,livePriceObservation:observation,liveQuoteObservation:c.relayConnected?channel.liveQuoteObservation:null,receivedAt:channel.receivedAt||history[symbol]?.receivedAt,continuity:channel.epoch?{epoch:channel.epoch,sequence:channel.sequence,fromMs:channel.recovered?channel.cutoff:channel.cutoff+MINUTE,corrected:channel.corrected}:null}};
   channel.dirty=false;channel.barsDirty=false;changed=true;
  }
  if(at-c.connectedAt>=60000&&[...c.channels.values()].every(ch=>ch.series&&(ch.receivedAt>0&&at-ch.receivedAt<15000||marketFeedState(ch,at)==='quiet')))recovery.stable();
  if(changed)publish();
 }
 async function initialize(c){
  if(c.initializing)return;c.initializing=true;
  try{
   const cutoff=Math.floor(now()/MINUTE)*MINUTE;
   let localCount=0;
   await Promise.all([...c.channels].map(async([symbol,ch])=>{
    const recovered=recoverObservedSeries(streamed[symbol],ch.baseline)??recoverObservedBaseline(history[symbol],ch.baseline);
    if(recovered){Object.assign(ch,recovered,{recovered:true,corrected:true,dirty:true,barsDirty:true});localCount++;return;}
    const item=await rest.load(symbol,true,!!history[symbol]?.observedEpoch);
    if(!current(c))return;
    const initialized=initializeStreamSeries(item,ch.buffer,cutoff);
    ch.cutoff=initialized.cutoff;ch.retryAt=ch.cutoff+MINUTE+5000;ch.series=initialized.series;ch.seeded=initialized.seeded;
    ch.buffer=[];ch.dirty=true;ch.barsDirty=true;
   }));
   if(!current(c))return;
   require('./recovery').record('chart-series');
   onStatus(localCount===c.channels.size?'WebSocket market stream · local candle recovery':'WebSocket market stream · REST history');
   update(c);
  }catch(error){
   if(!current(c))return;
   if(error.status===401||error.status===403){revoke(c,error);return;}
   if(error.status===404){fail(c,'WebSocket disconnected — history unavailable');return;}
   retryStream(c,error.status===429?'rate-limited':'network','WebSocket disconnected — history unavailable',error.retryAfterMs);
  }
 }
 // The server says why the prices are silent. For a confirmed slow market it
 // also repeats the last price, so a phone that just connected can use it.
 function acceptFeed(c,feed){
  const at=now();c.feedSeen=true;
  for(const f of feed.contracts){
   const ch=c.byContract.get(f.contractId);if(!ch)continue;
   const last=Math.max(f.quote?.ms??-Infinity,f.trade?.ms??-Infinity),prior=ch.feed?.state;
   ch.feed={state:f.state,receivedAt:at,lastMs:Number.isFinite(last)?last:null};
   if(prior!==f.state){
    traceFeed({feed:f.state,ageMs:ch.receivedAt?at-ch.receivedAt:0,...(feed.line?{lineAnswers:feed.line.answers,lineSilentMs:feed.line.silentMs,...(feed.line.pingMs===null?{}:{linePingMs:feed.line.pingMs})}:{})});
   }
   if(prior!==f.state||f.state!=='live')ch.dirty=true;
   if(f.state!=='quiet')continue;
   if(f.quote&&(!ch.quote||f.quote.ms>ch.quote.ms))ch.quote=f.quote;
   if(f.trade&&(!ch.lastTrade||f.trade.ms>ch.lastTrade.ms))ch.lastTrade=f.trade;
   const latest=ch.quote&&(!ch.lastTrade||ch.quote.ms>=ch.lastTrade.ms)?ch.quote:ch.lastTrade;
   if(latest&&latest.price>0&&!(ch.livePriceObservation?.observedAt>=latest.ms))ch.livePriceObservation={contractId:f.contractId,price:latest.price,observedAt:latest.ms,receivedAt:at};
  }
  const stopped=[...c.channels.values()].some(ch=>ch.feed?.state==='stopped');
  if(stopped!==c.stopped){c.stopped=stopped;onStatus(stopped?STOPPED:'WebSocket market stream');}
 }
 function accept(c,batch){
  if(!current(c))return;
  c.lastRelayAt=now();require('./recovery').markLiveFrame();
  if(batch.revoked||batch.status==='revoked'){revoke(c);return;}
  if(batch.replaced||batch.status==='replaced'){retryStream(c,'replaced','Market data replaced by another API session');return;}
  if(batch.status==='rate-limited'){retryStream(c,'rate-limited','Market Hub connection limit reached',batch.retryAfterMs);return;}
  if(batch.overflow){interrupted(c,'WebSocket disconnected — '+streamReason(batch.reason));return;}
  if(batch.status==='disconnected'){interrupted(c,'WebSocket disconnected — '+streamReason(batch.reason));return;}
  const initial=batch.status==='connected'&&!c.relayConnected;
  if(initial){
   c.relayConnected=true;
   for(const entry of batch.snapshots??[]){const ch=c.byContract.get(entry.contractId);if(ch){ch.baseline=entry.snapshot;if(entry.snapshot&&!entry.snapshot.invalid){ch.epoch=entry.snapshot.epoch;ch.sequence=entry.snapshot.sequence;}}}
   void initialize(c);
  }
  const latest=[];
  if(initial)for(const [contractId,ch] of c.byContract){
   const entry=(batch.latest??[]).find(l=>l?.contractId===contractId),at=now(),event=initialLatestPriceEvent(entry,ch,at);
   tracePrice({source:'server-latest',fresh:!!event,...(Number.isFinite(entry?.quote?.ms)?{ageMs:at-entry.quote.ms}:{}),sinceConnectMs:at-c.connectedAt});
   if(event){latest.push(event);ch.priceTraced=true;}
  }
  for(const notice of [...latest,...batch.events]){
   const ch=c.byContract.get(notice.contractId);if(!ch)continue;
   const receivedAt=now();
   // A recovered initial frame overlaps the snapshot for candle volume,
   // not necessarily for live-price provenance. Filter its observations
   // more strictly than continuation events; do not refresh an old quote.
   const event=notice.latest?notice:ch.recovered&&initial?initialRecoveredPriceEvent(notice,ch,c.connectedAt,receivedAt):notice;
   if(ch.recovered&&initial&&!event.quote&&!event.trades.length){if(event.referenceQuote)ch.sessionQuote=retainSessionQuote(ch.sessionQuote,event.referenceQuote,receivedAt);ch.dirty=true;continue;}
   ch.receivedAt=receivedAt;ch.dirty=true;
   if(event.referenceQuote)ch.sessionQuote=retainSessionQuote(ch.sessionQuote,event.referenceQuote,ch.receivedAt);
   if(event.quote){
    ch.sessionQuote=retainSessionQuote(ch.sessionQuote,event.quote,ch.receivedAt);
    if(!ch.quote||event.quote.ms>=ch.quote.ms){
     ch.quote=event.quote;
     const {bid,ask,ms}=event.quote;
     // Never refresh a prior quote with a trade, heartbeat or incomplete
     // newer quote; preserve the provider and local receipt timestamps.
     ch.liveQuoteObservation=Number.isFinite(bid)&&Number.isFinite(ask)&&bid>0&&ask>=bid&&Number.isFinite(ms)?{contractId:event.contractId,bid,ask,observedAt:ms,receivedAt:ch.receivedAt}:null;
    }
   }
   if(ch.recovered&&!initial&&event.trades.length){
    const update=batch.updates?.find(u=>u.contractId===event.contractId)?.update;
    if(!applyObservedUpdate(ch,update,event.trades)){ch.epoch=null;streamed={...streamed,[ch.symbol]:{...streamed[ch.symbol],continuity:null}};retryStream(c,'network','WebSocket candle continuity lost');return;}
    ch.barsDirty=true;
   }else if(!ch.recovered&&!initial&&ch.epoch&&event.trades.length){
    const update=batch.updates?.find(u=>u.contractId===event.contractId)?.update;
    let seq=ch.sequence;
    if(!update||update.invalid||update.epoch!==ch.epoch||!event.trades.every(t=>t.epoch===ch.epoch&&t.sequence===++seq)||update.sequence!==seq)ch.epoch=null;
    else ch.sequence=seq;
   }
   let newestTrade=null;
   for(const t of event.trades){
    if(!newestTrade||t.ms>=newestTrade.ms)newestTrade=t;
    if(!ch.lastTrade||t.ms>=ch.lastTrade.ms)ch.lastTrade=t;
    if(ch.recovered)continue; // server patches own recovered OHLCV
    if(ch.series){if(ch.series.add(t))ch.barsDirty=true;}
    else if(ch.buffer.length<MAX_BUFFER)ch.buffer.push(t);
    else{fail(c,'WebSocket disconnected — stream buffer overflow');return;}
   }
   // Only actual quote/trade observations from the current relay cycle can
   // authorize a price. Provider time and browser receipt are both checked.
   const latest=ch.quote&&(!ch.lastTrade||ch.quote.ms>=ch.lastTrade.ms)?ch.quote:ch.lastTrade;
   if(latest&&(latest===event.quote||latest===newestTrade)&&Number.isFinite(latest.ms)&&Number.isFinite(latest.price)&&latest.price>0){
    ch.livePriceObservation={contractId:event.contractId,price:latest.price,observedAt:latest.ms,receivedAt:ch.receivedAt};
    if(!ch.priceTraced){ch.priceTraced=true;tracePrice({source:'stream-first',fresh:true,ageMs:ch.receivedAt-latest.ms,sinceConnectMs:ch.receivedAt-c.connectedAt});}
   }
   ch.dailyChangeObservation=retainMarketObservation(ch.dailyChangeObservation,event.quote,newestTrade,ch.receivedAt);
  }
  if(batch.feed)acceptFeed(c,batch.feed);
  update(c);
 }
 async function connect(retry=false){
  if(!alive()||!started||revoked||recovery.paused())return;
  const remaining=recovery.remaining();if(remaining>0){clearTimeout(restartTimer);restartTimer=setTimeout(()=>void connect(),remaining);return;}
  halt();clearTimeout(closureTimer);
  if(closed()){waitForOpen();return;}
  const symbols=visible.filter(symbol=>markets.some(m=>m.displaySymbol===symbol)).slice(0,12);
  if(!symbols.length)return;
  const controller=new AbortController(),channels=new Map(),byContract=new Map();
  for(const symbol of symbols){const m=markets.find(m=>m.displaySymbol===symbol),ch={symbol,series:null,cutoff:0,buffer:[],baseline:null,epoch:null,sequence:0,recovered:false,quote:null,...restoreMarketDailyState(streamed[symbol],m.key),lastTrade:null,feed:null,livePriceObservation:null,liveQuoteObservation:null,receivedAt:0,dirty:true,barsDirty:true,corrected:false,correcting:false,attempts:0,retryAt:0};channels.set(symbol,ch);byContract.set(m.key,ch);}
  const c={controller,channels,byContract,initializing:false,timer:null,connectedAt:now(),lastRelayAt:now(),timerAt:now(),relayConnected:false,stopped:false};cycle=c;
  mark('Connecting WebSocket market stream',true);
  c.timer=setInterval(()=>{
   const tickAt=now();if(tickAt-c.timerAt>TIMER_GAP_MS||tickAt<c.timerAt)c.lastRelayAt=Math.max(c.lastRelayAt,tickAt);c.timerAt=tickAt;
   if(closed()&&[...c.channels.values()].every(ch=>!ch.correcting&&now()-ch.receivedAt>15000)){waitForOpen();return;}
   // The server sends a heartbeat even for quiet markets. A silent SSE
   // transport is a connection problem, not evidence of zero trades.
   if(now()-c.lastRelayAt>(c.feedSeen?RELAY_SILENCE_MS:c.relayConnected?35000:120000)){interrupted(c,'WebSocket disconnected — relay heartbeat timed out');return;}
   update(c);
  },250);
  try{
   await readEvents([...byContract.keys()],controller.signal,b=>accept(c,b),nextView());
   if(current(c))interrupted(c,'WebSocket disconnected — event relay ended');
  }catch(error){
   if(!current(c))return;
   if(error.status===409&&!retry){halt();mark('Connecting WebSocket market stream',true);restartTimer=setTimeout(()=>void connect(true),Math.max(1500,recovery.remaining()));return;}
   if(error.status===401||error.status===403){revoke(c,error);return;}
   if(error.status===429){retryStream(c,'rate-limited','Market Hub connection limit reached',error.retryAfterMs);return;}
   if(error.status===404){fail(c,'WebSocket disconnected — stored session unavailable');return;}
   interrupted(c,'WebSocket disconnected — '+(Number.isFinite(error.status)?'':'server unreachable · ')+streamReason(error.message));
  }
 }
 function schedule(manual=false,foreground=false){
  clearTimeout(restartTimer);clearTimeout(closureTimer);if(!started||!alive()||revoked)return;
  if(manual)recovery.manual();
  halt();if(recovery.paused())return;
  const delay=marketReconnectDelay(recovery.remaining(),foreground);mark(recovery.remaining()>0?'Market stream waiting for retry':'Connecting WebSocket market stream',true);
  restartTimer=setTimeout(()=>void connect(),delay);
 }
 function setVisible(symbols){
  const next=[...new Set(symbols)].sort();
  if(next.join('\x00')===visible.join('\x00'))return;
  visible=next;rest.setVisible(next);if(closed()||!next.length)release();schedule();
 }
 async function start(initialLayout=startupLayout){
  if(!alive()||revoked||starting||started)return;
  clearTimeout(startupTimer);starting=true;startupLayout=initialLayout;
  try{
   const result=await rest.start(initialLayout);if(!alive())return;
   if([401,403,404].includes(result?.error?.status)){revoked=true;onRevoked?.(result.error);return;}
   if(!markets.length){
    const delay=Math.max([2000,5000,15000,30000][Math.min(startupFailures++,3)],result?.error?.retryAfterMs??0);
    startupTimer=setTimeout(()=>void start(),delay);return;
   }
   started=true;
   if(!visible.length){const primary=Object.keys(history)[0]??require('./liveWorkspaceLayout').selectLiveStartupMarket(markets,await Promise.resolve(initialLayout).catch(()=>null))?.displaySymbol;if(primary)visible=[primary];}
   if(!alive())return;
   rest.setVisible(visible);schedule();
  }finally{starting=false;}
 }
 function resume(){if(!started){void start();return;}recovery.resume();schedule(false,true);}
 function load(symbol){return Promise.resolve(streamed[symbol]??history[symbol]??rest.load(symbol));}
 return {start,load,setVisible,stop,resume,reconnect:()=>{if(!started){void start();return;}schedule(true);},readHistoricalPage:rest.readHistoricalPage,readRepresentativeArchive:rest.readRepresentativeArchive};
}
module.exports={createStreamingChartSource,latestStreamPrice,initializeStreamSeries,createMarketReconnectPolicy,recoverObservedSeries,recoverObservedBaseline,applyObservedUpdate,initialRecoveredPriceEvent,initialLatestPriceEvent,marketReconnectDelay};
