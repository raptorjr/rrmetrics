const {normalizeOhlcvRows}=require('./backtestingReplay');

// The index contains timestamps/counts and a source identity, never future prices.
async function createReplayPageLoader(market,start,end,request,signal) {
  const scope={start:new Date(start).toISOString(),end:new Date(end).toISOString(),instrument:market.instrument,timeframe:market.baseTimeframe,sourceSymbol:market.sourceSymbol||'__none__'};
  const query=async params=>{
    const response=await request('/api/market-data/query?'+new URLSearchParams(params).toString(),signal?{signal}:undefined);
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Unable to load historical replay data.');
    return data;
  };
  const index=await query({...scope,replayIndex:'1'});
  let expected=0,previous=-Infinity;
  if(!/^[a-f0-9]{64}$/.test(index.replaySource||'')||!Number.isSafeInteger(index.totalBars)||index.totalBars<2||!Array.isArray(index.pages)||!index.pages.length)throw Error('Historical replay index is incomplete.');
  for(const page of index.pages){
    const a=Date.parse(page.startTime),b=Date.parse(page.endTime);
    if(!Number.isFinite(a)||!Number.isFinite(b)||a>b||a<=previous||a<Date.parse(scope.start)||b>Date.parse(scope.end)||page.firstIndex!==expected||!Number.isSafeInteger(page.count)||page.count<1||page.count>20000)throw Error('Invalid historical replay page index.');
    expected+=page.count;previous=b;
  }
  if(expected!==index.totalBars)throw Error('Historical replay index count mismatch.');
  let candles=[],pageIndex=0,inFlight=null;
  const readNext=async()=>{
    if(inFlight)return inFlight;
    if(pageIndex>=index.pages.length)return candles;
    const page=index.pages[pageIndex];
    const work=(async()=>{
      const data=await query({...scope,start:page.startTime,end:page.endTime,replayStart:scope.start,replayEnd:scope.end,replaySource:index.replaySource});
      const bars=normalizeOhlcvRows(data.bars);
      if(data.replaySource!==index.replaySource||bars.length!==page.count||bars[0]?.time!==Math.floor(Date.parse(page.startTime)/1000)||bars[bars.length-1]?.time!==Math.floor(Date.parse(page.endTime)/1000)||candles.length!==page.firstIndex|| (candles.length&&bars[0].time<=candles[candles.length-1].time))throw Error('Historical replay page does not match its index. Restore the original data and retry.');
      candles=candles.concat(bars);pageIndex++;
      return candles;
    })();
    inFlight=work;
    try{return await work;}finally{if(inFlight===work)inFlight=null;}
  };
  const readThrough=async target=>{
    if(!Number.isSafeInteger(target)||target<0||target>=index.totalBars)throw Error('Invalid replay index.');
    while(candles.length<=target)await readNext();
    return candles;
  };
  const readThroughTime=async time=>{
    if(!Number.isFinite(time))throw Error('Invalid replay timestamp.');
    // Load a first page even if the market has not opened; the chart's reveal
    // clock still prevents any future prices from being displayed.
    if(!candles.length)await readNext();
    while(pageIndex<index.pages.length && Date.parse(index.pages[pageIndex].startTime)/1000<=time)await readNext();
    return candles;
  };
  return {fingerprint:index.replaySource,totalBars:index.totalBars,firstTime:Math.floor(Date.parse(index.pages[0].startTime)/1000),lastTime:Math.floor(Date.parse(index.pages[index.pages.length-1].endTime)/1000),readNext,readThrough,readThroughTime,get nextPageStart(){return pageIndex<index.pages.length?Date.parse(index.pages[pageIndex].startTime)/1000:Infinity;},get candles(){return candles;}};
}
module.exports={createReplayPageLoader};
