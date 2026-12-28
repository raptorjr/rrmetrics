const {marketSymbol}=require('./marketSymbols');
// Exact provider tick metadata wins. The fallback catalogue describes only
// known instrument roots; never infer precision from an unfamiliar ticker.
const ticks=Object.freeze({NQ:.25,MNQ:.25,ES:.25,MES:.25,GC:.1,MGC:.1});
function tickDecimals(tick){
 if(typeof tick!=='number'||!Number.isFinite(tick)||tick<=0)return null;
 const [mantissa,exponent='0']=String(tick).toLowerCase().split('e');
 const decimals=Math.max(0,(mantissa.split('.')[1]?.length??0)-Number(exponent));
 return Number.isInteger(decimals)&&decimals<=12?decimals:null;
}
function marketRoot(symbol){
 if(typeof symbol!=='string')return null;
 const s=symbol.trim().toUpperCase();
 if(Object.hasOwn(ticks,s))return s;
 const contract=/^CON\.[^.]+\.[^.]+\.([A-Z0-9]+)\.[FGHJKMNQUVXZ]\d{1,4}$/.exec(s);
 if(contract)return marketSymbol(contract[1]);
 const root=/^(?:DEMO |RR-DEMO:)?([A-Z0-9]+?)(?:[FGHJKMNQUVXZ]\d{1,4}|::.*| \[.*\]| · [FGHJKMNQUVXZ]\d{1,4}|1!)$/.exec(s)?.[1];
 return root??(s.startsWith('DEMO ')?s.slice(5):s.startsWith('RR-DEMO:')?s.slice(8):null);
}
function marketDecimals(symbol,metadata){
 const explicit=tickDecimals(metadata?.tickSize);
 if(explicit!==null)return explicit;
 if(Number.isInteger(metadata?.decimals)&&metadata.decimals>=0&&metadata.decimals<=12)return metadata.decimals;
 return tickDecimals(ticks[marketRoot(symbol)]);
}
// The smallest price step, or null when it is not known.
function marketTick(symbol,metadata){
 return tickDecimals(metadata?.tickSize)!==null?metadata.tickSize:ticks[marketRoot(symbol)]??null;
}
function formatMarketPrice(value,decimals,locale){
 if(!Number.isFinite(value))return '—';
 const fixed=Number.isInteger(decimals)&&decimals>=0&&decimals<=12;
 return value.toLocaleString(locale,fixed?{minimumFractionDigits:decimals,maximumFractionDigits:decimals}:{maximumFractionDigits:12});
}
function tradePriceDecimals(trade,session,fallback){
 for(const symbol of [trade?.marketKey,trade?.instrument,trade?.ticker,fallback,session?.checkpoint?.marketKey,session?.priorSetup?.marketKey]){
  const decimals=marketDecimals(symbol,trade);
  if(decimals!==null)return decimals;
 }
 return null;
}
// Use the native precision API so axes, OHLC, tooltips, crosshair, and order
// labels agree. Preserve all existing market/session configuration and avoid
// repeated expensive native updates during streaming.
function applyChartMarketPrecision(chart,decimals){
 if(!Number.isInteger(decimals)||decimals<0||decimals>12)return;
 const market=chart.getMarket();
 if(market?.pricePrecision===decimals)return;
 chart.setMarket({...market,type:market?.type??'futures',pricePrecision:decimals});
}
module.exports={tickDecimals,marketRoot,marketDecimals,marketTick,formatMarketPrice,tradePriceDecimals,applyChartMarketPrecision};
