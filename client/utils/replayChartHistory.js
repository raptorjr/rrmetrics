// Accumulate only the requested chart timeframe from fully revealed source bars.
// The bucket function is supplied by TradeCanvas so calendar/week/DST semantics
// agree with the chart engine. No execution state is stored in this consumer.
function aggregateReplayPatch(previous,sourceBars,timeframe,baseTimeframe,bucketStart,zone,dates=false){
  let last=previous?{...previous}:null;
  const patches=[];
  for(const source of sourceBars){
    const raw={time:source.time*1000,open:source.open,high:source.high,low:source.low,close:source.close,volume:Number(source.volume||0)};
    const time=timeframe===baseTimeframe?raw.time:bucketStart(raw.time,timeframe,{weekStartsOn:1,timeZone:zone||undefined,dates});
    if(!Number.isFinite(time)||(last&&time<last.time))throw Error('Chart history buckets are not chronological.');
    if(last&&last.time===time){
      last={...last,high:Math.max(last.high,raw.high),low:Math.min(last.low,raw.low),close:raw.close,volume:last.volume+raw.volume};
      if(patches.length&&patches[patches.length-1].time===time)patches[patches.length-1]=last;else patches.push(last);
    }else{last={...raw,time};patches.push(last);}
  }
  return {last,patches};
}
function mergeReplayPatches(target,patches){
  for(const bar of patches){
    if(target.length&&target[target.length-1].time===bar.time)target[target.length-1]=bar;
    else target.push(bar);
  }
  return target;
}
// Stream source pages, including a page-spanning partial aggregate, without
// retaining a raw prefix. A failed read does not mutate the previous state.
async function readChartHistory(source,previous,replayTime,interval,timeframe,baseTimeframe,bucketStart,zone){
  const rebuild=!previous||replayTime<previous.through;
  let next=rebuild?0:previous.next,last=rebuild?null:previous.last;
  const patches=[];
  next=await source.visitRevealed(next,replayTime,interval,async bars=>{
    const result=aggregateReplayPatch(last,bars,timeframe,baseTimeframe,bucketStart,zone,interval>=86400);
    last=result.last;mergeReplayPatches(patches,result.patches);
  });
  return {next,last,through:replayTime,patches,rebuild};
}
function arrayHistorySource(candles){
  return {async visitRevealed(from,replayTime,interval,visit){
    let end=from;
    while(end<candles.length&&candles[end].time+interval<=replayTime)end++;
    if(end>from)await visit(candles.slice(from,end),from);
    return end;
  }};
}
module.exports={aggregateReplayPatch,mergeReplayPatches,readChartHistory,arrayHistorySource};
