// Explicit, bounded subscription set. Exact contract identity owns every bar,
// quote and order-routing key; root labels are only used for discovery.
const LIVE_SYMBOLS=Object.freeze(['MNQ','MGC','ES','NQ','GC','MES']);
const LIVE_INTERVALS=Object.freeze(['1m','2m','3m','5m','10m','15m','30m','1h','2h','4h','1d']);
function subscriptionSymbols(primary,additional=[]){
 if(!LIVE_SYMBOLS.includes(primary)||!Array.isArray(additional)||additional.some(s=>!LIVE_SYMBOLS.includes(s)))throw Error('Unsupported live market.');
 return [primary,...new Set(additional.filter(s=>s!==primary))];
}
function resolveLiveContract(rows,symbol){
 if(!LIVE_SYMBOLS.includes(symbol)||!Array.isArray(rows))throw Error('Invalid contract search.');
 const namePattern=new RegExp('^'+symbol+'(?:[FGHJKMNQUVXZ][0-9]{1,4})?$','i');
 const candidates=rows.filter(c=>c?.activeContract===true&&typeof c.name==='string'&&namePattern.test(c.name));
 if(candidates.length!==1)throw Error('No unique active contract for '+symbol+'.');
 const c=candidates[0];
 if(typeof c.id!=='string'||!c.id||c.id.length>128||!Number.isFinite(c.tickSize)||c.tickSize<=0||!Number.isFinite(c.tickValue)||c.tickValue<=0)throw Error('Invalid active contract specification.');
 return {id:c.id,name:c.name,tickSize:c.tickSize,tickValue:c.tickValue};
}
function liveMarketSpec(contract){
 const tickSize=contract?.tickSize??.25,raw=String(tickSize).toLowerCase(),[mantissa,exponent='0']=raw.split('e');
 return {decimals:Math.max(0,(mantissa.split('.')[1]?.length||0)-Number(exponent)),tickSize,tickValue:contract?.tickValue??0,pointValue:contract?.tickValue/contract?.tickSize};
}
function liveMarketCatalogue(symbols,snapshots){
 return symbols.flatMap(symbol=>{
  const c=snapshots[symbol]?.contract;
  return c?[{key:c.id,instrument:symbol,sourceSymbol:c.name,displaySymbol:c.name,label:c.name,baseTimeframe:'1m',availableTimeframes:LIVE_INTERVALS}]:[];
 });
}
function liveChartSeries(markets,snapshots,active){
 return Object.fromEntries(markets.flatMap(m=>{
  const s=snapshots[m.instrument];
  return s?.contract.id===m.key?[[m.displaySymbol,{market:m,candles:s.bars,baseTimeframe:'1m',contract:s.contract,price:s.quote?.price??s.bars.at(-1)?.close,status:active?s.status:'Disconnected'}]]:[];
 }));
}
module.exports={LIVE_SYMBOLS,subscriptionSymbols,resolveLiveContract,liveMarketSpec,liveMarketCatalogue,liveChartSeries};
