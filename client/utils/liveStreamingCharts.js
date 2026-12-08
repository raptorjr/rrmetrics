// REST supplies completed history and a provisional forming candle. The
// initial seed and overlapping ticks never have their volumes summed.
const {createRestChartSource}=require('./liveRestCharts');
const {createMinuteSeries}=require('./liveMarketData');
const {streamReason}=require('./liveMirrorEvents');
const {regularSession,allScheduledClosed}=require('./liveTradingCalendar');
const MINUTE=60000,MAX_BUFFER=50000;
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
function createStreamingChartSource({request,readEvents,signal,onChange,onStatus,onRevoked,now=Date.now,diagnostics=null}){
 let markets=[],history={},streamed={},archives={},visible=[],started=false,stopped=false,cycle=null,restartTimer=null,closureTimer=null;
 const alive=()=>!stopped&&!signal.aborted;
 const publish=()=>{if(alive())onChange({markets,series:{...history,...streamed},archives});};
 const rest=createRestChartSource({request,signal,now,polling:false,diagnostics,onChange:data=>{markets=data.markets;history=data.series;archives=data.archives??{};publish();},onStatus});
 const current=c=>alive()&&cycle===c&&!c.controller.signal.aborted;
 const selectedMarkets=()=>markets.filter(m=>visible.includes(m.displaySymbol));
 const closed=()=>allScheduledClosed(selectedMarkets(),now());
 function halt(){if(cycle){cycle.controller.abort();clearInterval(cycle.timer);cycle=null;}}
 function mark(status){streamed=Object.fromEntries(Object.entries({...history,...streamed}).map(([symbol,item])=>[symbol,{...item,status}]));publish();onStatus(status);}
 function stop(){if(stopped)return;stopped=true;clearTimeout(restartTimer);clearTimeout(closureTimer);halt();rest.stop();signal.removeEventListener('abort',stop);}
 signal.addEventListener('abort',stop,{once:true});
 function fail(c,status){if(!current(c))return;mark(status);halt();}
 function waitForOpen(){
  halt();clearTimeout(closureTimer);mark('Market closed · waiting for scheduled reopening');
  const check=()=>{if(!alive())return;if(closed())closureTimer=setTimeout(check,15000);else void connect();};
  closureTimer=setTimeout(check,15000);
 }
 function interrupted(c,status){if(!current(c))return;if(closed())waitForOpen();else fail(c,status);}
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
   if([401,403,404].includes(e.status)){ch.attempts=3;}else ch.retryAt=now()+Math.max(10000,e.retryAfterMs??0);
  }finally{if(current(c)){ch.correcting=false;ch.retryAt=Math.max(ch.retryAt,now()+10000);ch.dirty=true;update(c);}}
 }
 function update(c){
  if(!current(c))return;
  const at=now();let changed=false;
  for(const [symbol,channel] of c.channels){
   if(!channel.series)continue;
   const prior=streamed[symbol],fresh=channel.receivedAt>0&&at-channel.receivedAt<15000;
   if(!channel.corrected&&at>=channel.cutoff+MINUTE+5000)void reconcile(c,symbol,channel);
   const schedule=regularSession(history[symbol]?.market?.instrument,at);
   const status=!fresh&&schedule?.marketOpen===false?schedule.label:!fresh?'WebSocket · waiting for market data':!channel.corrected?(channel.attempts>=3&&!channel.correcting?'WebSocket · initial candle unverified':(channel.seeded?'WebSocket · initial volume provisional':'WebSocket · first candle partial')):'Connected';
   if(!channel.dirty&&prior?.status===status)continue;
   const bars=channel.barsDirty?channel.series.snapshot():prior?.candles??channel.series.snapshot();
   const price=latestStreamPrice(channel.quote,channel.lastTrade,bars.at(-1)?.close);
   streamed={...streamed,[symbol]:{...history[symbol],candles:bars,price,status,receivedAt:channel.receivedAt||history[symbol]?.receivedAt}};
   channel.dirty=false;channel.barsDirty=false;changed=true;
  }
  if(changed)publish();
 }
 async function initialize(c){
  if(c.initializing)return;c.initializing=true;
  try{
   const cutoff=Math.floor(now()/MINUTE)*MINUTE;
   await Promise.all([...c.channels].map(async([symbol,ch])=>{
    const item=await rest.load(symbol,true);
    if(!current(c))return;
    const initialized=initializeStreamSeries(item,ch.buffer,cutoff);
    ch.cutoff=initialized.cutoff;ch.retryAt=ch.cutoff+MINUTE+5000;ch.series=initialized.series;ch.seeded=initialized.seeded;
    ch.buffer=[];ch.dirty=true;ch.barsDirty=true;
   }));
   if(!current(c))return;
   onStatus('WebSocket market stream · REST history');
   update(c);
  }catch(error){if(current(c))fail(c,'WebSocket disconnected — history unavailable');}
 }
 function accept(c,batch){
  if(!current(c))return;
  if(batch.revoked||batch.status==='revoked'){fail(c,'WebSocket access revoked');onRevoked?.();return;}
  if(batch.overflow){fail(c,'WebSocket disconnected — '+streamReason(batch.reason));return;}
  if(batch.status==='disconnected'){interrupted(c,'WebSocket disconnected — '+streamReason(batch.reason));return;}
  if(batch.status==='connected')void initialize(c);
  for(const event of batch.events){
   const ch=c.byContract.get(event.contractId);if(!ch)continue;
   ch.receivedAt=now();ch.dirty=true;
   if(event.quote&&(!ch.quote||event.quote.ms>=ch.quote.ms))ch.quote=event.quote;
   for(const t of event.trades){
    if(!ch.lastTrade||t.ms>=ch.lastTrade.ms)ch.lastTrade=t;
    if(ch.series){if(ch.series.add(t))ch.barsDirty=true;}
    else if(ch.buffer.length<MAX_BUFFER)ch.buffer.push(t);
    else{fail(c,'WebSocket disconnected — stream buffer overflow');return;}
   }
  }
  update(c);
 }
 async function connect(retry=false){
  if(!alive()||!started)return;
  halt();clearTimeout(closureTimer);
  if(closed()){waitForOpen();return;}
  const symbols=visible.filter(symbol=>markets.some(m=>m.displaySymbol===symbol)).slice(0,12);
  if(!symbols.length)return;
  const controller=new AbortController(),channels=new Map(),byContract=new Map();
  for(const symbol of symbols){const m=markets.find(m=>m.displaySymbol===symbol),ch={series:null,cutoff:0,buffer:[],quote:null,lastTrade:null,receivedAt:0,dirty:true,barsDirty:true,corrected:false,correcting:false,attempts:0,retryAt:0};channels.set(symbol,ch);byContract.set(m.key,ch);}
  const c={controller,channels,byContract,initializing:false,timer:null};cycle=c;
  mark('Connecting WebSocket market stream');
  c.timer=setInterval(()=>{if(closed()&&[...c.channels.values()].every(ch=>!ch.correcting&&now()-ch.receivedAt>15000)){waitForOpen();return;}update(c);},250);
  try{
   await readEvents([...byContract.keys()],controller.signal,b=>accept(c,b));
   if(current(c))interrupted(c,'WebSocket disconnected — event relay ended');
  }catch(error){
   if(!current(c))return;
   if(error.status===409&&!retry){halt();restartTimer=setTimeout(()=>void connect(true),1500);return;}
   if(error.status===403){fail(c,'WebSocket access revoked');onRevoked?.();return;}
   if([401,404].includes(error.status)){fail(c,'WebSocket disconnected — stored session unavailable');return;}
   interrupted(c,'WebSocket disconnected — '+streamReason(error.message));
  }
 }
 function schedule(){
  clearTimeout(restartTimer);clearTimeout(closureTimer);if(!started||!alive())return;
  halt();mark('Connecting WebSocket market stream');
  restartTimer=setTimeout(()=>void connect(),750);
 }
 function setVisible(symbols){
  const next=[...new Set(symbols)].sort();
  if(next.join('\x00')===visible.join('\x00'))return;
  visible=next;rest.setVisible(next);schedule();
 }
 async function start(initialLayout=null){
  await rest.start(initialLayout);if(!alive())return;
  started=true;
  if(!visible.length){const primary=Object.keys(history)[0];if(primary)visible=[primary];}
  rest.setVisible(visible);schedule();
 }
 function load(symbol){return Promise.resolve(streamed[symbol]??history[symbol]??rest.load(symbol));}
 return {start,load,setVisible,stop,reconnect:schedule,readHistoricalPage:rest.readHistoricalPage,readRepresentativeArchive:rest.readRepresentativeArchive};
}
module.exports={createStreamingChartSource,latestStreamPrice,initializeStreamSeries};
