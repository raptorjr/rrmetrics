// Account-wide reveal cursor over bounded replay page loaders.
// No price prefix or global array of frames is retained. The immutable
// cursor is advanced by the host only after its execution frame succeeds.
const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const {nextScheduledTime}=require('./replayGoTo');
const fail=message=>{throw Error(message);};
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const fingerprint=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const validBar=b=>b&&whole(b.time)&&[b.open,b.high,b.low,b.close].every(n=>Number.isFinite(n)&&n>0)
 &&b.high>=Math.max(b.open,b.low,b.close)&&b.low<=Math.min(b.open,b.high,b.close);
function createMergedReplayCursor(sources){
 if(!Array.isArray(sources)||sources.length<1||sources.length>6)fail('Invalid merged replay source count.');
 const keys=new Set(),roots=new Set();
 const descriptors=sources.map(({key,instrument,intervalSeconds,loader})=>{
  if(typeof key!=='string'||!key||keys.has(key)||roots.has(instrument)||!Object.hasOwn(INSTRUMENT_SPECS,instrument)
   ||!whole(intervalSeconds)||intervalSeconds<1||!loader||!fingerprint(loader.fingerprint)
   ||!whole(loader.totalBars)||loader.totalBars<2||!whole(loader.firstTime)||!whole(loader.lastTime)||loader.lastTime<=loader.firstTime
   ||!whole(loader.firstTime+intervalSeconds)||!whole(loader.lastTime+intervalSeconds)
   ||typeof loader.readPageAt!=='function')fail('Invalid or ambiguous merged replay source.');
  keys.add(key);roots.add(instrument);
  return Object.freeze({key,instrument,intervalSeconds,fingerprint:loader.fingerprint,barCount:loader.totalBars,firstTime:loader.firstTime,lastTime:loader.lastTime});
 });
 // Use the accepted preview's common completed-bar overlap. The eventual
 // account host must explicitly settle positions at its execution boundary.
 const firstClock=Math.max(...descriptors.map(d=>d.firstTime+d.intervalSeconds));
 const endClock=Math.min(...descriptors.map(d=>d.lastTime+d.intervalSeconds));
 if(firstClock>=endClock)fail('No usable common replay period.');
 const initial=()=>({version:1,clock:null,sources:descriptors.map(d=>({...d,nextIndex:0,lastTimeRevealed:null}))});
 const read=async(i,index)=>{
  const d=descriptors[i],loader=sources[i].loader;
  if(loader.fingerprint!==d.fingerprint||loader.totalBars!==d.barCount)fail('Historical source changed.');
  if(!whole(index)||index>=d.barCount)fail('Invalid merged replay source index.');
  const page=loader.peekPageAt?.(index)||await loader.readPageAt(index);
  const b=page?.bars?.[index-page.firstIndex];
  if(!validBar(b)||b.time<d.firstTime||b.time>d.lastTime
   ||(index===0&&b.time!==d.firstTime)||(index===d.barCount-1&&b.time!==d.lastTime)
   ||!whole(b.time+d.intervalSeconds))fail('Historical source returned an invalid candle.');
  return {...b};
 };
 // Production loaders can search page timestamp descriptors first.
 // Small test/legacy loaders retain the validated binary-search fallback.
 const firstMatching=async(i,predicate,lo=0,hi=descriptors[i].barCount)=>{
  const loader=sources[i].loader;
  if(loader.fingerprint!==descriptors[i].fingerprint||loader.totalBars!==descriptors[i].barCount)fail('Historical source changed.');
  if(typeof loader.firstMatchingIndex==='function'){
   const at=await loader.firstMatchingIndex(predicate,lo,hi);
   if(!whole(at)||at<lo||at>hi)fail('Invalid indexed historical search.');
   return at;
  }
  while(lo<hi){const mid=Math.floor((lo+hi)/2);if(predicate((await read(i,mid)).time))hi=mid;else lo=mid+1;}
  return lo;
 };
 // Validate shape, source identities and basic cursor invariants at every
 // call; restore additionally checks the actual preceding and next bars.
 const validate=cp=>{
  if(!cp||cp.version!==1||!Array.isArray(cp.sources)||cp.sources.length!==descriptors.length
   ||(cp.clock!==null&&(!whole(cp.clock)||cp.clock>endClock)))fail('Invalid merged replay checkpoint.');
  let latest=null;
  cp.sources.forEach((s,i)=>{
   const d=descriptors[i];
   if(!s||Object.keys(d).some(k=>s[k]!==d[k]))fail('Historical source identity or fingerprint changed.');
   if(!whole(s.nextIndex)||s.nextIndex>d.barCount)fail('Invalid source cursor index.');
   if(s.nextIndex===0){
    if(s.lastTimeRevealed!==null||(cp.clock!==null&&d.firstTime+d.intervalSeconds<=cp.clock))fail('Missing revealed market data.');
   }else{
    if(!whole(s.lastTimeRevealed)||s.lastTimeRevealed<d.firstTime||s.lastTimeRevealed>d.lastTime
     ||(s.nextIndex===1&&s.lastTimeRevealed!==d.firstTime)
     ||(s.nextIndex===d.barCount&&s.lastTimeRevealed!==d.lastTime))fail('Invalid last revealed market time.');
    const time=s.lastTimeRevealed+d.intervalSeconds;
    if(cp.clock===null||time>cp.clock)fail('Checkpoint contains unrevealed data.');
    latest=latest===null?time:Math.max(latest,time);
   }
  });
  if(latest!==cp.clock)fail('Checkpoint clock is not the latest completed frame.');
 };
 // Terminal status is derived from the exact next absolute index, not a
 // guess from timeframe spacing. Only identities leave this look-ahead.
 const endedMarkets=async cp=>{
  validate(cp);
  const ended=await Promise.all(cp.sources.map(async(s,i)=>{
   if(!s.nextIndex)return null;
   if(s.nextIndex===s.barCount)return s.key;
   const next=await read(i,s.nextIndex);
   if(next.time<=s.lastTimeRevealed||next.time+s.intervalSeconds<=cp.clock)fail('Invalid next market boundary.');
   return next.time+s.intervalSeconds>endClock?s.key:null;
  }));
  return ended.filter(Boolean);
 };
 const nextFrame=async cp=>{
  validate(cp);
  if(cp.clock===endClock)return null;
  // No cursor mutation until every stream has supplied its next candle.
  // A page failure cannot commit part of a simultaneous reveal frame.
  const next=await Promise.all(cp.sources.map((s,i)=>s.nextIndex===s.barCount?null:read(i,s.nextIndex)));
  let clock=Infinity;
  next.forEach((b,i)=>{
   if(!b)return;
   const s=cp.sources[i],time=b.time+s.intervalSeconds;
   if((s.lastTimeRevealed!==null&&b.time<=s.lastTimeRevealed)||(cp.clock!==null&&time<=cp.clock))fail('Historical source cursor is not chronological.');
   clock=Math.min(clock,time);
  });
  if(!Number.isFinite(clock)||clock>endClock)fail('Historical replay ended before the common boundary.');
  const events=[];
  const progressed=cp.sources.map((s,i)=>{
   const bar=next[i];
   if(!bar||bar.time+s.intervalSeconds!==clock)return {...s};
   events.push({marketKey:s.key,bar});
   return {...s,nextIndex:s.nextIndex+1,lastTimeRevealed:bar.time};
  });
  return {clock,events,checkpoint:{version:1,clock,sources:progressed}};
 };
 // Verify the exact persisted cut in each stream, not just its hash/count.
 // Read at most the two neighbouring bars per source, never replay its prefix
 // or apply any old order fills. The returned marks seed restored books.
 const restore=async cp=>{
  validate(cp);
  const marks=await Promise.all(cp.sources.map(async(s,i)=>{
   const previous=s.nextIndex>0?await read(i,s.nextIndex-1):null;
   const next=s.nextIndex<s.barCount?await read(i,s.nextIndex):null;
   if(previous?.time!==(s.lastTimeRevealed??undefined)
    ||(previous&&previous.time+s.intervalSeconds>cp.clock)
    ||(next&&cp.clock!==null&&next.time+s.intervalSeconds<=cp.clock)
    ||(previous&&next&&previous.time>=next.time))fail('Saved cursor does not match the revealed source boundary.');
   return {marketKey:s.key,bar:previous};
  }));
  return {checkpoint:{version:1,clock:cp.clock,sources:cp.sources.map(s=>({...s}))},marks};
 };
 // Locate a cut using bounded indexed reads, never replay the skipped
 // candles or retain their price prefix. Snap down to an actual common
 // reveal frame; restore verifies both neighbours in every source.
 const seek=async target=>{
  if(!whole(target)||target<firstClock||target>endClock)fail('Replay seek is outside the common period.');
  const cuts=await Promise.all(descriptors.map(async(d,i)=>{
   const lo=await firstMatching(i,time=>time+d.intervalSeconds>target);
   if(lo<1)fail('Replay seek precedes market overlap.');
   const bar=await read(i,lo-1);
   return {...d,nextIndex:lo,lastTimeRevealed:bar.time};
  }));
  const clock=Math.max(...cuts.map(s=>s.lastTimeRevealed+s.intervalSeconds));
  if(clock<firstClock)fail('Replay seek precedes market overlap.');
  return restore({version:1,clock,sources:cuts});
 };
 // Find the next scheduled opening on the selected execution source.
 // Search timestamps without exposing future prices to the workspace.
 const nextScheduledClock=async(cp,key,option)=>{
  validate(cp);
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(option?.time))fail('Invalid Go to schedule.');
  const i=descriptors.findIndex(d=>d.key===key);
  if(i<0)fail('Unknown execution market.');
  const d=descriptors[i],s=cp.sources[i],last=Math.min(d.lastTime,endClock-d.intervalSeconds);
  let reference=Math.max(s.lastTimeRevealed+1,cp.clock-d.intervalSeconds+1)*1000;
  while(reference<=last*1000){
   const target=nextScheduledTime(option,reference);
   if(target===null||target>last*1000)return null;
   const lo=await firstMatching(i,time=>time*1000>=target,s.nextIndex);
   if(lo>=d.barCount)return null;
   const bar=await read(i,lo);
   if(bar.time>last)return null;
   if(bar.time*1000-target<=7200000)return bar.time+d.intervalSeconds;
   reference=target+1000;
  }
  return null;
 };
 // A displayed candle may contain many source bars. Locate its actual
 // bucket boundaries, not an arbitrary number of execution-clock ticks.
 // The host supplies the exact same bucket function used by chart history.
 const displayedStepClock=async(cp,key,direction,bucket)=>{
  validate(cp);
  const i=descriptors.findIndex(d=>d.key===key);
  if(i<0||!['previous','next'].includes(direction)||typeof bucket!=='function'||cp.clock===null)fail('Invalid chart step.');
  const d=descriptors[i],s=cp.sources[i];
  if(!s.nextIndex)fail('No revealed candle for the selected chart.');
  const current=bucket(s.lastTimeRevealed);
  if(!Number.isFinite(current))fail('Invalid chart candle boundary.');
  if(direction==='previous'){
   const lo=await firstMatching(i,time=>bucket(time)>=current,0,s.nextIndex);
   if(lo===0)return cp.clock;
   // Stop on the selected market's actual previous candle completion,
   // not the last global frame before the current bucket. A different
   // market can trade during a gap or have a finer execution interval.
   const previous=await read(i,lo-1),target=previous.time+d.intervalSeconds;
   // The earlier candle is outside the common replay overlap.
   return target<firstClock?cp.clock:target;
  }
  const lo=await firstMatching(i,time=>bucket(time)>current,s.nextIndex);
  // No later displayed candle before the account boundary: process the
  // remaining execution frames and settle normally.
  if(lo>=d.barCount)return endClock;
  return Math.min(endClock,(await read(i,lo)).time+d.intervalSeconds);
 };
 // Find a genuinely tradeable selected-market completion close to the
 // requested clock. Never auto-jump over long gaps or onto the final
 // eligible candle (where the lifecycle settles and forbids new orders).
 // Return only a timestamp; future price data never leaves this lookup.
 const nearbyTradeableClock=async(key,target,{forwardOnly=false}={})=>{
  const i=descriptors.findIndex(d=>d.key===key);
  if(i<0||!whole(target)||target<firstClock||target>endClock)fail('Invalid tradeable candle search.');
  const d=descriptors[i],interval=d.intervalSeconds;
  const at=await firstMatching(i,time=>time+interval>=target);
  const candidates=forwardOnly?[at]:[at,at-1];
  let best=null;
  for(const index of candidates){
   if(index<0||index>=d.barCount-1)continue;
   const clock=(await read(i,index)).time+interval;
   if(clock<firstClock||clock>=endClock||Math.abs(clock-target)>Math.min(interval,300)||forwardOnly&&clock<target)continue;
   const following=await read(i,index+1);
   if(following.time+interval>endClock)continue;
   if(best===null||Math.abs(clock-target)<Math.abs(best-target))best=clock;
  }
  return best;
 };
 return {initial,nextFrame,restore,endedMarkets,seek,nextScheduledClock,displayedStepClock,nearbyTradeableClock,firstClock,endClock};
}
module.exports={createMergedReplayCursor};
