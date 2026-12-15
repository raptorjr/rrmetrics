// Exact-delivery native prefix plus current server-owned observed suffix.
// Durable prefix has no token or epoch; current authorization is checked by routes.
import type {ObservedMinuteSnapshot} from './observed-minute-cache';
import type {NativeArchiveBatch} from '../db/projectx-candle-archive';
import {RECENT_HISTORY_MS,RECENT_MAX_BARS,type RecentLiveHistory,type RecentScope,type RecentPrefix} from './recent-live-history';
type Bar=ObservedMinuteSnapshot['bars'][number];
type Scope={owner:string;sourceId:string;contractId:string;version:string;identity?:string};
type Baseline=RecentPrefix&{version:string;identity?:string};
const MINUTE=60000,MAX_CHART_BARS=5000,MAX_MARKETS=32,MAX_REPAIR_MINUTES=4320;
const floor=(t:number)=>Math.floor(t/MINUTE)*MINUTE;
const durable=(s:Scope):RecentScope|null=>s.identity?{owner:s.owner,sourceId:s.sourceId,contractId:s.contractId,identity:s.identity}:null;
export class WarmChartBaselines{
 private entries=new Map<string,Baseline>();
 constructor(private storage?:()=>RecentLiveHistory,private now=Date.now){}
 private key(s:Scope){return JSON.stringify([s.owner,s.sourceId,s.contractId]);}
 private get(scope:Scope,now=this.now()):Baseline|null{
  const p=this.entries.get(this.key(scope));
  if(p?.version===scope.version&&p.identity===scope.identity&&p.through>now-RECENT_HISTORY_MS&&p.through<=floor(now)){
   const bars=p.bars.filter(b=>b.time*1000>=floor(now-RECENT_HISTORY_MS));return bars.length?{...p,bars}:null;
  }
  const s=durable(scope);
  if(s&&this.storage)try{
   const saved=this.storage().readPrefix(s,now);
   if(saved){const value={...saved,version:scope.version,identity:scope.identity};this.put(scope,value,false,now);return value;}
  }catch{/* local storage is optional for live delivery */}
  return null;
 }
 private put(scope:Scope,p:Baseline,persist=true,now=this.now()){
  const key=this.key(scope),bars=p.bars.filter(b=>b.time*1000>=floor(now-RECENT_HISTORY_MS)).slice(-RECENT_MAX_BARS);
  if(!bars.length)return;
  const value={...p,bars};this.entries.delete(key);this.entries.set(key,value);
  while(this.entries.size>MAX_MARKETS)this.entries.delete(this.entries.keys().next().value!);
  const s=durable(scope);if(persist&&s&&this.storage)try{this.storage().savePrefix(s,value,now);}catch{/* archive write failure never blocks trading UI */}
 }
 remember(scope:Scope,result:{contractId:string;requestedEndAt:number;receivedAt:number;bars:Bar[]},archiveStatus:string,initial:boolean,completedMinute?:number){
  if(result.contractId!==scope.contractId||!Number.isSafeInteger(result.requestedEndAt)||result.requestedEndAt<0||!Number.isFinite(result.receivedAt))return;
  const now=result.receivedAt,previous=this.get(scope,now),through=floor(result.requestedEndAt);
  if(previous&&previous.through>through)return;
  const completed=result.bars.filter(b=>b.time*1000<through);
  let bars=completed;
  if(!initial){
   if(!previous)return;
   const start=completedMinute??Math.ceil((result.requestedEndAt-10*MINUTE)/MINUTE)*MINUTE;
   if(previous.through<start)return;
   const map=new Map(previous.bars.map(b=>[b.time,b]));
   for(const b of completed)map.set(b.time,b);
   bars=[...map.values()].sort((a,b)=>a.time-b.time);
  }else if(previous&&completed.length&&completed[0].time*1000<=previous.through){
   // Keep older verified rows when the new bounded initial page overlaps.
   bars=[...previous.bars.filter(b=>b.time<completed[0].time),...completed];
  }
  if(!bars.length)return;
  this.put(scope,{version:scope.version,identity:scope.identity,through,bars,archiveStatus},true,now);
 }
 read(scope:Scope,s:ObservedMinuteSnapshot|null){
  if(!s||s.invalid)return null;
  const p=this.get(scope,s.capturedAtMs);
  if(!p||s.candidateFromMs>p.through||s.capturedAtMs<p.through)return null;
  const bars=[...p.bars.filter(b=>b.time*1000<p.through),...s.bars.filter(b=>b.time*1000>=p.through)].slice(-MAX_CHART_BARS);
  if(!bars.length)return null;
  return {contractId:scope.contractId,bars,requestedEndAt:s.capturedAtMs,receivedAt:s.capturedAtMs,observedEpoch:s.epoch,observedFromMs:p.through,archiveStatus:p.archiveStatus};
 }
 // A current completed prefix is useful before the new relay attaches.
 // This response has no current price authorization or stream epoch.
 readCompleted(scope:Scope,now:number){
  const p=this.get(scope,now);if(!p||p.through!==floor(now))return null;
  return {contractId:scope.contractId,bars:p.bars.slice(-MAX_CHART_BARS),requestedEndAt:p.through,receivedAt:now,archiveStatus:p.archiveStatus};
 }
 planRepair(scope:Scope,s:ObservedMinuteSnapshot|null,now:number,background=false){
  const p=this.get(scope,now);if(!p)return null;
  const target=floor(Math.max(0,now-5000));
  // During a healthy epoch, no provider read merely because a device
  // attaches. Periodically seal native coverage before the 24h cache prunes.
  if(background&&s&&!s.invalid&&s.candidateFromMs<=p.through&&target-p.through<12*3600000)return null;
  if(p.through>=target)return null;
  const end=Math.min(target,p.through+MAX_REPAIR_MINUTES*MINUTE);
  // Foreground requests too old for one bounded exact repair use the
  // established full initialization fallback rather than blocking for pages.
  if(!background&&end!==target)return null;
  return {start:p.through,end};
 }
 commitRepair(scope:Scope,plan:{start:number;end:number},batch:NativeArchiveBatch,now:number){
  const p=this.get(scope,now);
  if(!p||p.through!==plan.start||batch.contractId!==scope.contractId||batch.timeframe!=='1m'||batch.requestedFrom!==plan.start||batch.requestedUntil!==plan.end||batch.sourceLimitReached||batch.receivedAt<plan.end||plan.end>floor(now)||plan.end<=plan.start||batch.bars.some((b,i)=>!Number.isSafeInteger(b.time)||b.time%60!==0||b.time*1000<plan.start||b.time*1000>=plan.end||i>0&&batch.bars[i-1].time>=b.time||![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high)))return false;
  // Empty provider-confirmed windows advance coverage without inventing candles.
  this.put(scope,{...p,through:plan.end,bars:[...p.bars,...batch.bars]},true,now);return true;
 }
}
