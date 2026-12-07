// Shared process-wide History/retrieveBars admission. Conservatively share
// quota across Live connections, rather than multiplying it per connection.
export const LIVE_HISTORY_WINDOW_MS=30000;
export const LIVE_HISTORY_LIMIT=40;
export const LIVE_HISTORY_BURST_WINDOW_MS=1000;
export const LIVE_HISTORY_BURST_LIMIT=5;

export function createLiveChartRequestBudget(now:()=>number=()=>performance.now()){
 const starts:number[]=[];
 let blockedUntil=0;
 function reserve(){
  const at=now();
  while(starts.length&&starts[0]<=at-LIVE_HISTORY_WINDOW_MS)starts.shift();
  const recent=starts.filter(t=>t>at-LIVE_HISTORY_BURST_WINDOW_MS);
  const providerWait=Math.max(0,blockedUntil-at);
  const rollingWait=starts.length>=LIVE_HISTORY_LIMIT?starts[0]+LIVE_HISTORY_WINDOW_MS-at:0;
  const burstWait=recent.length>=LIVE_HISTORY_BURST_LIMIT?recent[0]+LIVE_HISTORY_BURST_WINDOW_MS-at:0;
  const retryAfterMs=Math.ceil(Math.max(providerWait,rollingWait,burstWait));
  if(retryAfterMs>0)return {allowed:false,retryAfterMs,providerBackoff:providerWait>0};
  // Record attempted calls, not only successes. No await between check and reserve.
  starts.push(at);
  return {allowed:true,retryAfterMs:0,providerBackoff:false};
 }
 function backoff(ms:number){blockedUntil=Math.max(blockedUntil,now()+Math.max(60000,Number.isFinite(ms)?ms:60000));}
 return {reserve,backoff};
}
