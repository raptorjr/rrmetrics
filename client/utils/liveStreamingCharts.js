// REST supplies completed history; provider trade ticks alone build streaming
// candles. Do not mix the provider's overlapping forming REST bar with ticks.
const {createRestChartSource}=require('./liveRestCharts');
const {createMinuteSeries}=require('./liveMarketData');
const {streamReason}=require('./liveMirrorEvents');
const MINUTE=60000,MAX_BUFFER=50000;
function latestStreamPrice(quote,trade,fallback){
 return quote&&(!trade||quote.ms>=trade.ms)?quote.price:trade?.price??fallback;
}
function createStreamingChartSource({request,readEvents,signal,onChange,onStatus,onRevoked,now=Date.now}){
 let markets=[],history={},streamed={},visible=[],started=false,stopped=false,cycle=null,restartTimer=null;
 const alive=()=>!stopped&&!signal.aborted;
 const publish=()=>{if(alive())onChange({markets,series:{...history,...streamed}});};
 const rest=createRestChartSource({request,signal,now,polling:false,onChange:data=>{markets=data.markets;history=data.series;publish();},onStatus});
 const current=c=>alive()&&cycle===c&&!c.controller.signal.aborted;
 function halt(){if(cycle){cycle.controller.abort();clearInterval(cycle.timer);cycle=null;}}
 function mark(status){streamed=Object.fromEntries(Object.entries({...history,...streamed}).map(([symbol,item])=>[symbol,{...item,status}]));publish();onStatus(status);}
 function stop(){if(stopped)return;stopped=true;clearTimeout(restartTimer);halt();rest.stop();signal.removeEventListener('abort',stop);}
 signal.addEventListener('abort',stop,{once:true});
 function fail(c,status){if(!current(c))return;mark(status);halt();}
 function update(c){
  if(!current(c))return;
  const at=now();let changed=false;
  for(const [symbol,channel] of c.channels){
   if(!channel.series)continue;
   const prior=streamed[symbol],fresh=channel.receivedAt>0&&at-channel.receivedAt<15000;
   const status=!fresh?'WebSocket · waiting for market data':!(channel.lastTrade?.ms>=channel.cutoff+MINUTE)?'WebSocket · first candle partial':'Connected';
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
    ch.cutoff=cutoff;
    const item=await rest.load(symbol,true);
    if(!current(c))return;
    const completed=item.candles.filter(b=>b.time*1000<cutoff);
    if(!completed.length)throw Error('No completed history for '+symbol);
    ch.series=createMinuteSeries(completed,cutoff);
    for(const t of ch.buffer)ch.series.add(t);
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
  if(batch.overflow||batch.status==='disconnected'){fail(c,'WebSocket disconnected — '+streamReason(batch.reason));return;}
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
  halt();
  const symbols=visible.filter(symbol=>markets.some(m=>m.displaySymbol===symbol)).slice(0,12);
  if(!symbols.length)return;
  const controller=new AbortController(),channels=new Map(),byContract=new Map();
  for(const symbol of symbols){const m=markets.find(m=>m.displaySymbol===symbol),ch={series:null,cutoff:0,buffer:[],quote:null,lastTrade:null,receivedAt:0,dirty:true,barsDirty:true};channels.set(symbol,ch);byContract.set(m.key,ch);}
  const c={controller,channels,byContract,initializing:false,timer:null};cycle=c;
  mark('Connecting WebSocket market stream');
  c.timer=setInterval(()=>update(c),250);
  try{
   await readEvents([...byContract.keys()],controller.signal,b=>accept(c,b));
   if(current(c))fail(c,'WebSocket disconnected — event relay ended');
  }catch(error){
   if(!current(c))return;
   if(error.status===409&&!retry){halt();restartTimer=setTimeout(()=>void connect(true),1500);return;}
   if(error.status===403){fail(c,'WebSocket access revoked');onRevoked?.();return;}
   fail(c,'WebSocket disconnected — '+streamReason(error.message));
  }
 }
 function schedule(){
  clearTimeout(restartTimer);if(!started||!alive())return;
  halt();mark('Connecting WebSocket market stream');
  restartTimer=setTimeout(()=>void connect(),750);
 }
 function setVisible(symbols){
  const next=[...new Set(symbols)].sort();
  if(next.join('\x00')===visible.join('\x00'))return;
  visible=next;rest.setVisible(next);schedule();
 }
 async function start(){
  await rest.start();if(!alive())return;
  started=true;
  if(!visible.length){const primary=Object.keys(history)[0];if(primary)visible=[primary];}
  rest.setVisible(visible);schedule();
 }
 function load(symbol){return Promise.resolve(streamed[symbol]??history[symbol]??rest.load(symbol));}
 return {start,load,setVisible,stop,reconnect:schedule};
}
module.exports={createStreamingChartSource,latestStreamPrice};
