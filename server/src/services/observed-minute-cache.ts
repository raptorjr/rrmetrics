// Observed stream evidence, not certified exchange history: provider event
// IDs and source sequences are not available.
const MINUTE=60000;
export const RETAIN_MINUTES=1440;
type Trade=Readonly<{ms:number;price:number;volume:number;epoch:string;sequence:number}>;
type Bar={time:number;open:number;high:number;low:number;close:number;volume:number};
type Bucket={bar:Bar;firstMs:number;lastMs:number};
const minute=(ms:number)=>Math.floor(ms/MINUTE)*MINUTE;
export class ObservedMinuteCache{
 private buckets=new Map<number,Bucket>();
 private sequence=0;
 private lastTradeMs:number|null=null;
 private retainedFromMs:number;
 private invalid=false;
 constructor(readonly epoch:string,readonly observedSinceMs:number){
  this.retainedFromMs=minute(observedSinceMs);
 }
 private prune(now:number){
  const next=Math.max(this.retainedFromMs,minute(now)-(RETAIN_MINUTES-1)*MINUTE);
  if(next===this.retainedFromMs)return;
  this.retainedFromMs=next;
  for(const ms of this.buckets.keys())if(ms<this.retainedFromMs)this.buckets.delete(ms);
 }
 add(trades:readonly Trade[],now:number){
  this.prune(now);
  for(const t of trades){
   if(t.epoch!==this.epoch){this.invalid=true;continue;}
   if(t.sequence<=this.sequence)continue;
   if(t.sequence!==this.sequence+1)this.invalid=true;
   this.sequence=t.sequence;
   if(t.ms<this.observedSinceMs||t.ms<this.retainedFromMs)continue;
   // Do not claim coverage from future-dated observations.
   if(t.ms>now){this.invalid=true;continue;}
   const ms=minute(t.ms),old=this.buckets.get(ms);
   if(!old){
    this.buckets.set(ms,{bar:{time:ms/1000,open:t.price,high:t.price,low:t.price,close:t.price,volume:t.volume},firstMs:t.ms,lastMs:t.ms});
   }else{
    const b=old.bar;
    b.high=Math.max(b.high,t.price);b.low=Math.min(b.low,t.price);b.volume+=t.volume;
    if(!Number.isFinite(b.volume))this.invalid=true;
    if(t.ms<old.firstMs){old.firstMs=t.ms;b.open=t.price;}
    // Arrival sequence breaks equal-timestamp ties consistently.
    if(t.ms>=old.lastMs){old.lastMs=t.ms;b.close=t.price;}
   }
   this.lastTradeMs=Math.max(this.lastTradeMs??t.ms,t.ms);
  }
 }
 snapshot(now:number,windowMinutes=RETAIN_MINUTES,selectedMinutes?:ReadonlySet<number>){
  this.prune(now);
  const retainedFromMs=Math.max(this.retainedFromMs,minute(now)-(Math.max(1,Math.min(RETAIN_MINUTES,windowMinutes))-1)*MINUTE);
  const entries=selectedMinutes?[...selectedMinutes].map(ms=>[ms,this.buckets.get(ms)] as const).filter(([,v])=>!!v):[...this.buckets.entries()];
  return {epoch:this.epoch,sequence:this.sequence,observedSinceMs:this.observedSinceMs,
   retainedFromMs,
   // Subscription boundary minute remains provisional.
   candidateFromMs:Math.max(retainedFromMs,minute(this.observedSinceMs)+MINUTE),
   capturedAtMs:now,lastTradeMs:this.lastTradeMs,invalid:this.invalid,
   bars:entries.filter(([ms])=>ms>=retainedFromMs).sort(([a],[b])=>a-b).map(([,v])=>({...v!.bar}))};
 }
}
export type ObservedMinuteSnapshot=ReturnType<ObservedMinuteCache['snapshot']>;
