// Bridge the existing second-based execution source to TradeCanvas's
// millisecond, absolute-cursor chart-history contract. Source identity stays
// stable for the lifetime of a replay loader (including historical context).
const {timeframeSeconds}=require('./historicalReplay');
const sources=new WeakMap();
function chartHistorySource(series){
  const identity=series?.loader||series?.candles;
  if(!identity||!series.baseTimeframe)return null;
  const baseTimeframe=series.baseTimeframe,interval=timeframeSeconds(baseTimeframe);
  const existing=sources.get(identity);
  if(existing?.baseTimeframe===baseTimeframe)return existing;
  const source={baseTimeframe,async visit(from,through,accept){
    const consume=(bars,offset)=>accept(bars.map(bar=>({...bar,time:bar.time*1000})),offset);
    if(series.loader)return series.loader.visitRevealed(from,through/1000,interval,consume);
    let next=from;
    const bars=series.candles;
    // Legacy context series are already validated and immutable. Chunk them
    // as well, so a chart rebuild does not allocate a second full raw prefix.
    while(next<bars.length&&bars[next].time+interval<=through/1000){
      const start=next;
      while(next<bars.length&&next-start<20000&&bars[next].time+interval<=through/1000)next++;
      if(consume(bars.slice(start,next),start)===false)break;
    }
    return next;
  }};
  sources.set(identity,source);
  return source;
}
module.exports={chartHistorySource};
