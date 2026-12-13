// In-memory synthetic market fixture. No provider, API, storage or timer.
const {INSTRUMENT_SPECS,createDemoCandles,snapReplayPrice,applyReplayFill}=require('./backtestingReplay');
const {createMultiMarketReplay,advanceMarketFrame,marketBook,submitMarketReplayOrder,changeMarketProtection,moveMarketBracketOrder}=require('./multiMarketReplay');
const {applyQueuedFill,reconcileWorkingOrders}=require('./replayOrderQueue');
const {chartBracketOrders}=require('./replayDynamicBrackets');
const STARTING_BALANCE=50000;
const scenarios=[['flat','Flat account'],['long','Long with SL/TP'],['short','Short with SL/TP'],['pending','Working entry orders'],['split','Three contracts · split exits']];
function createFrozenDemo(scenario='flat'){
 if(!scenarios.some(([id])=>id===scenario))throw Error('Unknown demo scenario');
 const markets=['MNQ','MGC','MES'].map(instrument=>({key:'RR-DEMO:'+instrument,instrument,displaySymbol:instrument+' DEMO',label:instrument+' · Demo',baseTimeframe:'1m',availableTimeframes:['1m','5m','15m','30m','1h'],intervalSeconds:60}));
 const sources=markets.map(m=>({...m,bars:createDemoCandles(m.instrument,360).map(bar=>{
  const spec=INSTRUMENT_SPECS[m.instrument],snap=n=>snapReplayPrice(n,spec);
  return {...bar,open:snap(bar.open),high:snap(bar.high),low:snap(bar.low),close:snap(bar.close)};
 })}));
 const series=Object.fromEntries(sources.map(m=>[m.displaySymbol,{candles:m.bars,baseTimeframe:'1m'}]));
 let state=createMultiMarketReplay(markets,{multipleOrders:true});
 const set=r=>{if(r.error)throw Error(r.error);state=r.state;};
 const frame=i=>set(advanceMarketFrame(state,sources[0].bars[i].time+60,sources.map(m=>({marketKey:m.key,bar:m.bars[i]}))));
 const key=markets[0].key,spec=INSTRUMENT_SPECS.MNQ;
 // Seed a prior completed round trip for meaningful history/statistics.
 frame(350);set(submitMarketReplayOrder(state,key,{type:'market',direction:'long',quantity:1}));
 frame(353);set(submitMarketReplayOrder(state,key,{type:'market',direction:'short',quantity:1}));
 frame(359);
 const mark=marketBook(state,key).lastBar.close;
 if(['long','short','split'].includes(scenario)){
  const direction=scenario==='short'?'short':'long',sign=direction==='long'?1:-1;
  set(submitMarketReplayOrder(state,key,{type:'market',direction,quantity:scenario==='split'?3:1}));
  const p=marketBook(state,key).position;
  set(changeMarketProtection(state,key,p.id,{stopPrice:mark-sign*40*spec.tickSize,targetPrice:mark+sign*60*spec.tickSize}));
  if(scenario==='split'){
   const target=chartBracketOrders(marketBook(state,key).position,spec).find(o=>o.label==='TP');
   set(moveMarketBracketOrder(state,key,{orderId:target.id,quantity:target.quantity,previousPrice:target.price,newPrice:mark+30*spec.tickSize,moveQuantity:1}));
  }
 }else if(scenario==='pending'){
  set(submitMarketReplayOrder(state,key,{type:'limit',direction:'long',quantity:1,price:mark-20*spec.tickSize}));
  set(submitMarketReplayOrder(state,key,{type:'stop_market',direction:'long',quantity:1,price:mark+20*spec.tickSize}));
 }
 return {state,markets,sources,series};
}
// Explicit manual fill at the working order's reviewed trigger price. Keep
// the frozen candle/clock unchanged and reconcile remaining queued orders.
function fillDemoOrder(state,key,id){
 const book=marketBook(state,key),order=book?.pendingOrders?.find(o=>o.id===id);
 if(!order||!['limit','stop_market'].includes(order.type))return {error:'Demo order unavailable.'};
 const result=applyQueuedFill(book.position,order,order.triggerPrice,book.lastBar.time,INSTRUMENT_SPECS[book.instrument],'Manual demo fill');
 if(result.error)return result;
 const pending=book.pendingOrders.filter(o=>o.id!==id),kept=result.trade?[]:reconcileWorkingOrders(result.position,pending).kept;
 const next={...state,books:state.books.map(b=>b.key===key?{...b,position:result.position,pendingOrders:kept}:b)};
 return {state:result.trade?{...next,trades:[...state.trades,{...result.trade,marketKey:key,instrument:book.instrument,revealedAt:state.clock}]}:next};
}
function submitDemoBracket(state,key,draft,stopTicks,targetTicks){
 if(!Number.isSafeInteger(stopTicks)||stopTicks<1||!Number.isSafeInteger(targetTicks)||targetTicks<1)return {error:'Enter positive whole tick distances.'};
 const book=marketBook(state,key);if(!book||book.position||book.pendingOrders.length)return {error:'Start a bracket from a flat market with no working orders.'};
 const result=submitMarketReplayOrder(state,key,{...draft,type:'market'});
 if(result.error)return result;
 const p=marketBook(result.state,key).position,spec=INSTRUMENT_SPECS[book.instrument],sign=p.direction==='long'?1:-1;
 return changeMarketProtection(result.state,key,p.id,{stopPrice:p.entryPrice-sign*stopTicks*spec.tickSize,targetPrice:p.entryPrice+sign*targetTicks*spec.tickSize});
}
module.exports={createFrozenDemo,fillDemoOrder,submitDemoBracket,scenarios,STARTING_BALANCE};
