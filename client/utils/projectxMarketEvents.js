// Gateway messages can contain one object or an array of objects.
// Never treat cumulative quote volume as individual trade volume.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const stamp=value=>typeof value==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)?Date.parse(value):NaN;
function tradeEvent(data){
 const ms=stamp(data?.timestamp);
 return object(data)&&finite(ms)&&finite(data.price)&&finite(data.volume)&&data.volume>0?{ms,price:data.price,volume:data.volume}:null;
}
function quoteEvent(data){
 const ms=stamp(data?.timestamp??data?.lastUpdated);
 if(!object(data)||!finite(ms)||!finite(data.lastPrice))return null;
 // GatewayQuote.change is the price difference since previous close.
 // Derive the baseline from the same quote, never combine partial fields.
 const previousClose=finite(data.change)?data.lastPrice-data.change:null;
 // Both sides must come from this single documented GatewayQuote.
 const book=finite(data.bestBid)&&finite(data.bestAsk)&&data.bestBid>0&&data.bestAsk>=data.bestBid?{bid:data.bestBid,ask:data.bestAsk}:{};
 return {ms,price:data.lastPrice,...(finite(previousClose)&&previousClose>0?{previousClose}:{}),...book};
}
function decodeMarketEvent(target,args,contractId){
 const result={quotes:[],trades:[],sparseQuotes:0,invalidQuotes:0,invalidTrades:0,tradeBatches:0,quoteBatches:0,invalidTradeReasons:{shape:0,timestamp:0,price:0,volume:0},invalidQuoteReasons:{shape:0,timestamp:0,price:0}};
 if(!Array.isArray(args)||args[0]!==contractId||!['GatewayQuote','GatewayTrade'].includes(target))return result;
 const isTrade=target==='GatewayTrade',payload=args[1],batch=Array.isArray(payload);
 if(batch)result[isTrade?'tradeBatches':'quoteBatches']++;
 for(const item of batch?payload:[payload]){
  if(isTrade){
   const trade=tradeEvent(item);
   if(trade){result.trades.push(trade);continue;}
   result.invalidTrades++;
   const reason=!object(item)?'shape':!finite(stamp(item.timestamp))?'timestamp':!finite(item.price)?'price':'volume';
   result.invalidTradeReasons[reason]++;
  }else{
   if(object(item)&&item.lastPrice==null){result.sparseQuotes++;continue;}
   const quote=quoteEvent(item);
   if(quote){result.quotes.push(quote);continue;}
   result.invalidQuotes++;
   const reason=!object(item)?'shape':!finite(stamp(item.timestamp??item.lastUpdated))?'timestamp':'price';
   result.invalidQuoteReasons[reason]++;
  }
 }
 return result;
}
module.exports={tradeEvent,quoteEvent,decodeMarketEvent};
