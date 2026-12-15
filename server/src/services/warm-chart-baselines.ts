// A bounded process-owned, exact-delivery REST prefix. A current observed
// source can extend it only with contiguous evidence, never guessed bars.
// This cache is display-only; the archived native provider data remains separate.
import type {ObservedMinuteSnapshot} from './observed-minute-cache';
type Bar=ObservedMinuteSnapshot['bars'][number];
type Scope={owner:string;sourceId:string;contractId:string;version:string};
type Baseline={version:string;through:number;bars:Bar[];archiveStatus:string};
const MINUTE=60000,MAX_BARS=5000,MAX_MARKETS=32;
export class WarmChartBaselines{
 private entries=new Map<string,Baseline>();
 private key(s:Scope){return JSON.stringify([s.owner,s.sourceId,s.contractId]);}
 remember(scope:Scope,result:{contractId:string;requestedEndAt:number;receivedAt:number;bars:Bar[]},archiveStatus:string,initial:boolean,completedMinute?:number){
  if(result.contractId!==scope.contractId||!Number.isSafeInteger(result.requestedEndAt)||result.requestedEndAt<0||!Number.isFinite(result.receivedAt))return;
  const key=this.key(scope),previous=this.entries.get(key),through=Math.floor(result.requestedEndAt/MINUTE)*MINUTE;
  const completed=result.bars.filter(b=>b.time*1000<through);
  let bars=completed;
  if(!initial){
   if(!previous||previous.version!==scope.version||previous.through>through)return;
   const start=completedMinute??Math.ceil((result.requestedEndAt-10*MINUTE)/MINUTE)*MINUTE;
   if(previous.through<start)return;
   const map=new Map(previous.bars.map(b=>[b.time,b]));
   for(const b of completed)map.set(b.time,b);
   bars=[...map.values()].sort((a,b)=>a.time-b.time);
  }
  if(!bars.length)return;
  this.entries.delete(key);
  this.entries.set(key,{version:scope.version,through,bars:bars.slice(-MAX_BARS),archiveStatus});
  while(this.entries.size>MAX_MARKETS)this.entries.delete(this.entries.keys().next().value!);
 }
 read(scope:Scope,s:ObservedMinuteSnapshot|null){
  const key=this.key(scope),p=this.entries.get(key);
  if(!p||p.version!==scope.version||!s||s.invalid||s.candidateFromMs>p.through||s.capturedAtMs<p.through)return null;
  const bars=[...p.bars.filter(b=>b.time*1000<p.through),...s.bars.filter(b=>b.time*1000>=p.through)].slice(-MAX_BARS);
  if(!bars.length)return null;
  return {contractId:scope.contractId,bars,requestedEndAt:s.capturedAtMs,receivedAt:s.capturedAtMs,observedEpoch:s.epoch,observedFromMs:p.through,archiveStatus:p.archiveStatus};
 }
}
