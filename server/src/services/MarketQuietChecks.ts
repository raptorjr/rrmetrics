// Tells a slow market from broken prices. A silent price stream alone proves
// neither: the line can be dead, or open while prices have stopped. While a
// chart is watched and its stream is silent, the newest minute candle is read
// from the provider and compared with what the stream delivered.
//  live      the stream delivered something within QUIET_AFTER_MS
//  checking  silent, not (or no longer) confirmed
//  quiet     the provider shows no trade the stream missed
//  stopped   the provider kept showing trades the stream did not deliver
// Only trades can be compared this way, not bid/ask changes.
export const QUIET_AFTER_MS=10_000;
export const CONFIRM_AFTER_MS=4_000;
export const RECHECK_MS=20_000;
export const VERDICT_MAX_AGE_MS=30_000;
export const RESTART_EVERY_MS=5*60_000;
const FAILED_RETRY_MS=5_000,MINUTE=60_000;
export type FeedState='live'|'checking'|'quiet'|'stopped';
export type MinuteTail={time:number;close:number;volume:number};
export type FeedActivity={
 receivedAt:number|null;     // last quote or trade, this process' clock
 observedSinceMs:number;     // start of the unbroken stream
 lastTrade:{ms:number;price:number}|null;
 lastPrice:number|null;      // newest of quote and trade
 lineOk:boolean;
 heardVolume:(minuteMs:number)=>number;
};
type Entry={stamp:string;state:FeedState;bar:MinuteTail|null;compared:boolean;missed:number;verdictAt:number;nextAt:number;pending:boolean;usedAt:number};
const minute=(ms:number)=>Math.floor(ms/MINUTE)*MINUTE;
export class MarketQuietChecks{
 private entries=new Map<string,Entry>();
 private restarts=new Map<string,number>();
 constructor(private readonly now=Date.now){}
 /** Call often while someone watches the market. `read` runs only when due. */
 state(key:string,activity:FeedActivity,read:()=>Promise<MinuteTail|null>):FeedState{
  const at=this.now(),stamp=activity.receivedAt+'|'+activity.observedSinceMs;
  let e=this.entries.get(key);
  // Any delivered quote or trade ends the silence and every conclusion on it.
  if(!e||e.stamp!==stamp){
   e={stamp,state:'live',bar:null,compared:false,missed:0,verdictAt:0,nextAt:0,pending:false,usedAt:at};
   this.entries.set(key,e);this.prune(at);
  }
  e.usedAt=at;
  if(at-(activity.receivedAt??activity.observedSinceMs)<QUIET_AFTER_MS)return e.state='live';
  if(e.state==='live')e.state='checking';
  if(!e.pending&&at>=e.nextAt){
   const entry=e;entry.pending=true;
   void Promise.resolve().then(read).then(bar=>this.compare(entry,bar,activity),()=>{entry.nextAt=this.now()+FAILED_RETRY_MS;}).finally(()=>{entry.pending=false;});
  }
  if(e.state==='quiet'&&(!activity.lineOk||at-e.verdictAt>VERDICT_MAX_AGE_MS))return 'checking';
  return e.state;
 }
 private compare(e:Entry,bar:MinuteTail|null,a:FeedActivity){
  const at=this.now(),first=!e.compared,prior=e.bar;
  e.compared=true;e.bar=bar;e.verdictAt=at;
  // Everything in this candle was delivered, or came before the stream.
  const barMs=bar?bar.time*1000:0,heardTo=a.lastTrade?minute(a.lastTrade.ms):minute(a.observedSinceMs)-MINUTE;
  const heard=!bar||barMs<heardTo||barMs===heardTo&&(!a.lastTrade||bar.volume<=a.heardVolume(barMs));
  const newer=!!bar&&(first?barMs>(a.lastTrade?heardTo:minute(a.observedSinceMs)):!prior||bar.time>prior.time||bar.volume>prior.volume);
  if(!heard&&newer)e.missed++;
  // One trade can be missing from the stream without a fault. A second one
  // in the same silence means that prices have stopped arriving.
  if(e.missed>=2||e.state==='stopped'){e.state='stopped';e.nextAt=at+RECHECK_MS;return;}
  // On a first look, more volume than the stream reported may only be a
  // difference in counting. Then see whether it keeps growing.
  const settled=heard||!first&&!newer;
  // After a missed trade the last price must still be the right one.
  const priceHolds=!e.missed||!!bar&&bar.close===a.lastPrice;
  e.state=settled&&priceHolds?'quiet':'checking';
  e.nextAt=at+(settled?RECHECK_MS:CONFIRM_AFTER_MS);
 }
 /** At most one stream restart per provider connection in five minutes. */
 mayRestart(connection:string){
  const at=this.now(),last=this.restarts.get(connection);
  if(last!==undefined&&at-last<RESTART_EVERY_MS)return false;
  for(const [key,value] of this.restarts)if(at-value>=RESTART_EVERY_MS)this.restarts.delete(key);
  this.restarts.set(connection,at);return true;
 }
 private prune(at:number){if(this.entries.size>256)for(const [key,e] of this.entries)if(at-e.usedAt>MINUTE)this.entries.delete(key);}
}
