// Entirely synthetic, browser-local market source for workspace development.
// No credentials, fetch, WebSocket, provider API or journal import.
// Explicit DEMO contract IDs can never match a provider contract.
const {INSTRUMENT_SPECS,createDemoCandles,snapReplayPrice}=require('./backtestingReplay');
const {createMinuteSeries}=require('./liveMarketData');
const {subscriptionSymbols}=require('./liveMarketCatalogue');
function createDemoMarket(symbol,initialTime,random=Math.random){
 if(!Object.hasOwn(INSTRUMENT_SPECS,symbol)||!Number.isFinite(initialTime))throw Error('Unsupported demo instrument.');
 const spec=INSTRUMENT_SPECS[symbol],cutoff=Math.floor(initialTime/60000)*60000;
 const contract={id:'RR-DEMO:'+symbol,name:'DEMO '+symbol,tickSize:spec.tickSize,tickValue:spec.tickSize*spec.pointValue};
 const history=createDemoCandles(symbol,1440).map((b,i)=>{
  const open=snapReplayPrice(b.open,spec),close=snapReplayPrice(b.close,spec);
  return {...b,time:cutoff/1000-(1440-i)*60,open,close,high:Math.max(open,close,snapReplayPrice(b.high,spec)),low:Math.min(open,close,snapReplayPrice(b.low,spec))};
 });
 const series=createMinuteSeries(history,cutoff);
 let price=history.at(-1).close,count=0,quote=null,lastReceived=0;
 function step(ms,moveTicks){
  if(!Number.isFinite(ms)||ms<cutoff||ms<lastReceived)return null;
  const move=Number.isSafeInteger(moveTicks)&&Math.abs(moveTicks)<=100?moveTicks:Math.floor(random()*7)-3;
  price=snapReplayPrice(Math.max(spec.tickSize,price+move*spec.tickSize),spec);
  const tick={contractId:contract.id,ms,receivedAt:ms,price,volume:1+Math.floor(random()*5)};
  if(!series.add(tick))return null;
  count++;lastReceived=ms;quote={ms,price};
  return tick;
 }
 function snapshot(){
  return {source:'demo',bars:series.snapshot(),quote,lastReceived,lastTradeReceived:lastReceived,tradeCount:count,quoteCount:count,tradeBatches:0,quoteBatches:0,sparseQuotes:0,invalidQuotes:0,invalidTrades:0,beforeCutoff:0,invalidTradeReasons:{shape:0,timestamp:0,price:0,volume:0},invalidQuoteReasons:{shape:0,timestamp:0,price:0},cutoff,contract};
 }
 return {step,snapshot};
}
function startDemoSession({symbol,additionalSymbols=[],signal,onStatus,onData,onTrade,now=Date.now,random=Math.random,intervalMs=250}){
 if(signal?.aborted)throw Error('Cancelled');
 const start=now(),markets=subscriptionSymbols(symbol,additionalSymbols).map(root=>({root,demo:createDemoMarket(root,start,random)}));
 let timer=null,closed=false,manual=false;const moves=new Map();
 const close=()=>{if(closed)return;closed=true;clearInterval(timer);signal?.removeEventListener('abort',close);};
 const tick=()=>{
  if(closed||signal?.aborted)return;
  const at=now();
  for(const {root,demo} of markets){
   if(closed||signal?.aborted)return;
   const move=moves.get(root);moves.delete(root);
   const t=demo.step(at,move??(manual?0:undefined));
   if(t){onTrade?.(t,root);if(!closed)onData({...demo.snapshot(),symbol:root,status:'Connected'});}
  }
 };
 signal?.addEventListener('abort',close,{once:true});
 try{
  onStatus('Connected');
  tick();
  if(!closed)timer=setInterval(tick,intervalMs);
  return {close,setManual(value){if(!closed)manual=!!value;},move(root,ticks){if(closed||!markets.some(m=>m.root===root)||!Number.isSafeInteger(ticks)||Math.abs(ticks)>100||ticks===0)return false;moves.set(root,Math.max(-100,Math.min(100,(moves.get(root)??0)+ticks)));return true;}};
 }catch(e){close();throw e;}
}
module.exports={createDemoMarket,startDemoSession};
