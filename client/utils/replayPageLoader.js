const {normalizeOhlcvRows}=require('./backtestingReplay');
const {replayPerformance:perf}=require('./replayPerformance');
const DEFAULT_CACHE_PAGES=3;

// Page descriptors are immutable; index positions are absolute, never offsets in
// the transient price cache. The same source fingerprint is used by paged-v1.
async function createReplayPageLoader(market,start,end,request,signal,cachePages=DEFAULT_CACHE_PAGES,transformBar=null) {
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
  const pages=index.pages.map(page=>{
    const a=Date.parse(page.startTime),b=Date.parse(page.endTime);
    if(!Number.isFinite(a)||!Number.isFinite(b)||a>b||a<=previous||a<Date.parse(scope.start)||b>Date.parse(scope.end)||page.firstIndex!==expected||!Number.isSafeInteger(page.count)||page.count<1||page.count>20000)throw Error('Invalid historical replay page index.');
    expected+=page.count;previous=b;
    return Object.freeze({...page,firstTime:Math.floor(a/1000),lastTime:Math.floor(b/1000)});
  });
  if(expected!==index.totalBars)throw Error('Historical replay index count mismatch.');
  const cache=new Map(),requests=new Map();
  let cacheGeneration=0;
  // Inactive context markets retain source identity/index, not raw prices.
  const clearCache=()=>{cacheGeneration++;cache.clear();};
  let maxPages=DEFAULT_CACHE_PAGES;
  const resizeCache=n=>{
    if(!Number.isInteger(n)||n<1||n>12)throw Error('Invalid replay cache size.');
    maxPages=n;
    while(cache.size>maxPages)cache.delete(cache.keys().next().value);
  };
  resizeCache(cachePages);
  const pageNumberAt=absolute=>{
    if(!Number.isSafeInteger(absolute)||absolute<0||absolute>=index.totalBars)throw Error('Invalid replay index.');
    let lo=0,hi=pages.length;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(pages[mid].firstIndex+pages[mid].count<=absolute)lo=mid+1;else hi=mid;}
    return lo;
  };
  const readPage=async n=>{
    if(!Number.isInteger(n)||n<0||n>=pages.length)throw Error('Invalid replay page.');
    if(cache.has(n)){perf.count('rawPageCacheHits');const result=cache.get(n);cache.delete(n);cache.set(n,result);return result;}
    if(requests.has(n)){perf.count('rawPageSharedRequests');return requests.get(n);}
    const page=pages[n],generation=cacheGeneration;
    const work=(async()=>{
      const timing=perf.begin();
      try{
      const data=await query({...scope,start:page.startTime,end:page.endTime,replayStart:scope.start,replayEnd:scope.end,replaySource:index.replaySource});
      const bars=normalizeOhlcvRows(data.bars);
      if(data.replaySource!==index.replaySource||bars.length!==page.count||bars[0]?.time!==page.firstTime||bars[bars.length-1]?.time!==page.lastTime)throw Error('Historical replay page does not match its index. Restore the original data and retry.');
      const result={number:n,firstIndex:page.firstIndex,bars:transformBar?bars.map(transformBar):bars};
      if(generation===cacheGeneration){cache.set(n,result);resizeCache(maxPages);}
      return result;
      }finally{perf.end(timing,'rawPageFetchAndDecode');}
    })();
    requests.set(n,work);
    try{return await work;}finally{if(requests.get(n)===work)requests.delete(n);}
  };
  const readPageAt=absolute=>readPage(pageNumberAt(absolute));
  // Two-price readouts (daily change) can locate a completed source candle
  // directly, including across a page boundary, without building a prefix.
  const readBarAtOrBefore=async time=>{
    if(!Number.isFinite(time))throw Error('Invalid replay timestamp.');
    let lo=0,hi=pages.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(pages[mid].firstTime<=time)lo=mid+1;else hi=mid;}
    if(!lo)return null;
    const page=await readPage(lo-1);
    let a=0,b=page.bars.length;
    while(a<b){const mid=(a+b)>>1;if(page.bars[mid].time<=time)a=mid+1;else b=mid;}
    return a?page.bars[a-1]:null;
  };
  const peekPageAt=absolute=>cache.get(pageNumberAt(absolute))||null;
  // Binary-search immutable page timestamps before touching raw prices.
  // The monotonic predicate is evaluated on timestamps, not on candle data.
  // At most one page is required for the exact within-page boundary.
  const firstMatchingIndex=async(predicate,from=0,to=index.totalBars)=>{
    if(typeof predicate!=='function'||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<from||to>index.totalBars)throw Error('Invalid indexed replay search.');
    if(from===to)return to;
    let lo=pageNumberAt(from),hi=pageNumberAt(to-1)+1;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(predicate(pages[mid].lastTime))hi=mid;else lo=mid+1;}
    if(lo>=pages.length||pages[lo].firstIndex>=to)return to;
    const descriptor=pages[lo],first=Math.max(from,descriptor.firstIndex),end=Math.min(to,descriptor.firstIndex+descriptor.count);
    if(predicate(descriptor.firstTime))return first;
    const page=await readPage(lo);
    let a=first,b=end;
    while(a<b){const mid=Math.floor((a+b)/2);if(predicate(page.bars[mid-page.firstIndex].time))b=mid;else a=mid+1;}
    return a;
  };
  // A consumer can stream a revealed prefix without keeping all source prices.
  // It owns any aggregated result, and must not reveal an incomplete base bar.
  const visitRevealed=async (from,replayTime,interval,visit)=>{
    if(!Number.isSafeInteger(from)||from<0||from>index.totalBars||!Number.isFinite(replayTime)||!(interval>0))throw Error('Invalid revealed range.');
    let next=from;
    while(next<index.totalBars){
      const n=pageNumberAt(next), descriptor=pages[n];
      if(descriptor.firstTime+interval>replayTime)break;
      const page=await readPage(n);
      const offset=next-page.firstIndex;
      let end=offset;
      while(end<page.bars.length&&page.bars[end].time+interval<=replayTime)end++;
      if(end>offset){const keepGoing=await visit(page.bars.slice(offset,end),next);next+=end-offset;if(keepGoing===false)break;}
      if(end<page.bars.length)break;
    }
    return next;
  };
  // Start a read-only review at the first page overlapping its context
  // window instead of replaying every earlier page in the session.
  const firstIndexAtOrAfterTime=time=>{
    if(!Number.isFinite(time))throw Error('Invalid review timestamp.');
    let lo=0,hi=pages.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(pages[mid].lastTime<time)lo=mid+1;else hi=mid;}
    return lo===pages.length?index.totalBars:pages[lo].firstIndex;
  };
  // Legacy prefix API remains for existing consumers; bounded consumers use
  // readPageAt/visitRevealed instead. No price prefix is built by those calls.
  let candles=[],pageIndex=0,inFlight=null;
  const readNext=async()=>{
    if(inFlight)return inFlight;
    if(pageIndex>=pages.length)return candles;
    const work=(async()=>{
      const page=await readPage(pageIndex),bars=page.bars;
      if(candles.length!==page.firstIndex||(candles.length&&bars[0].time<=candles[candles.length-1].time))throw Error('Historical replay page does not match its index. Restore the original data and retry.');
      candles=candles.concat(bars);pageIndex++;return candles;
    })();
    inFlight=work;
    try{return await work;}finally{if(inFlight===work)inFlight=null;}
  };
  const readThrough=async target=>{
    pageNumberAt(target);
    while(candles.length<=target)await readNext();
    return candles;
  };
  const readThroughTime=async time=>{
    if(!Number.isFinite(time))throw Error('Invalid replay timestamp.');
    if(!candles.length)await readNext();
    while(pageIndex<pages.length&&pages[pageIndex].firstTime<=time)await readNext();
    return candles;
  };
  return {fingerprint:index.replaySource,totalBars:index.totalBars,firstTime:pages[0].firstTime,lastTime:pages[pages.length-1].lastTime,
    readPageAt,readBarAtOrBefore,peekPageAt,pageNumberAt,pageFirstIndexAt:absolute=>pages[pageNumberAt(absolute)].firstIndex,firstIndexAtOrAfterTime,firstMatchingIndex,visitRevealed,resizeCache,clearCache,get cacheSize(){return cache.size;},
    readNext,readThrough,readThroughTime,get nextPageStart(){return pageIndex<pages.length?pages[pageIndex].firstTime:Infinity;},get candles(){return candles;}};
}
module.exports={createReplayPageLoader,DEFAULT_CACHE_PAGES};
