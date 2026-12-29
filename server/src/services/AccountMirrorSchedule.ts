// When the server reads the Topstep account REST snapshot (Account/search,
// Position/searchOpen, Order query, Trade/search).
//
// Unchanged safety rule: a managed account is "current" only while its last
// REST snapshot is at most ~15 s old (accountObservationFault). This module
// never lengthens the cadence while a browser is connected, so that rule
// keeps holding. It only:
//  1. pulls the next read forward when fresh state is needed now: a browser
//     asks for its first fast baseline (open, wake, reconnect), a browser
//     returns after the server went idle, the User Hub became ready, or the
//     stream model could not apply an event. A fresher read is never less
//     safe; spacing bounds the extra provider calls.
//  2. reads less often when no browser is connected (no mirror request and no
//     user relay stream for viewerGraceMs). Nobody trades then, and the first
//     returning browser triggers rule 1 for a fresh snapshot.
// Error, cooldown and provider rate-limit back-offs are never shortened.
export const MIRROR_VIEWER_GRACE_MS=30_000;
export const MIRROR_IDLE_POLL_MS=60_000;
export const MIRROR_TRIGGER_MIN_GAP_MS=1_000;
export const MIRROR_TRIGGER_SPACING_MS=5_000;
// At most this many triggered reads per minute per connection (each is 3-4
// provider calls), on top of the unchanged scheduled cadence.
export const MIRROR_TRIGGER_MAX_PER_MINUTE=6;
export type MirrorTrigger='baseline'|'viewer-returned'|'hub-ready'|'stream-unsafe'|'monitor-check'|'account-active'|'trading-changed';
type Viewer={streams:number;seenAt:number};
type Next={until:number;source:'local'|'provider';endpoint?:string;backoff?:boolean};
export class AccountMirrorSchedule{
 private viewers=new Map<string,Viewer>();
 private wanted=new Map<string,MirrorTrigger>();
 private lastStart=new Map<string,number>();
 private lastTrigger=new Map<string,number>();
 private recent=new Map<string,number[]>();
 readonly triggered=new Map<MirrorTrigger,number>();
 constructor(private readonly now:()=>number=Date.now,private readonly options:{viewerGraceMs?:number;idlePollMs?:number;minGapMs?:number;spacingMs?:number;maxPerMinute?:number}={}){}
 private get grace(){return this.options.viewerGraceMs??MIRROR_VIEWER_GRACE_MS;}
 present(id:string){const v=this.viewers.get(id);return !!v&&(v.streams>0||this.now()-v.seenAt<this.grace);}
 /** A browser request for this connection. True when it ends an idle period (not on first contact). */
 seen(id:string){const known=this.viewers.get(id),returning=!!known&&!this.present(id);const v=known??{streams:0,seenAt:0};v.seenAt=this.now();this.viewers.set(id,v);return returning;}
 streamOpened(id:string){const returning=this.seen(id);this.viewers.get(id)!.streams++;return returning;}
 streamClosed(id:string){const v=this.viewers.get(id);if(!v)return;v.streams=Math.max(0,v.streams-1);v.seenAt=this.now();}
 /** Scheduled interval after a successful read. Never longer while a browser is present. */
 cadence(id:string,minPollMs:number){return this.present(id)?minPollMs:Math.max(minPollMs,this.options.idlePollMs??MIRROR_IDLE_POLL_MS);}
 started(id:string){this.lastStart.set(id,this.now());}
 /**
  * Ask for a read as soon as allowed. Returns the new deadline for `next`, or
  * null when nothing changes (back-off in force, or spacing not yet passed —
  * the request stays pending and is applied when the running read finishes).
  */
 request(id:string,reason:MirrorTrigger,next:Next|undefined,running:boolean):number|null{
  const now=this.now(),key=id+'\n'+reason,lastTrigger=this.lastTrigger.get(key)??-Infinity;
  // A trader who enters a size and then turns trading on saves twice in a row;
  // the second one is the one that matters.
  if(reason!=='trading-changed'&&now-lastTrigger<(this.options.spacingMs??MIRROR_TRIGGER_SPACING_MS))return null;
  if(next?.backoff||next?.source==='provider')return null;
  const recent=(this.recent.get(id)??[]).filter(t=>now-t<60_000);
  if(recent.length>=(this.options.maxPerMinute??MIRROR_TRIGGER_MAX_PER_MINUTE)){this.recent.set(id,recent);return null;}
  recent.push(now);this.recent.set(id,recent);
  this.lastTrigger.set(key,now);this.triggered.set(reason,(this.triggered.get(reason)??0)+1);
  if(running){this.wanted.set(id,reason);return null;}
  const earliest=Math.max(now,(this.lastStart.get(id)??-Infinity)+(this.options.minGapMs??MIRROR_TRIGGER_MIN_GAP_MS));
  return next&&next.until<=earliest?null:earliest;
 }
 /** Deadline after a read finished; applies a request made while it ran. */
 finished(id:string,until:number,backoff:boolean){
  const reason=this.wanted.get(id);this.wanted.delete(id);
  if(!reason||backoff)return until;
  return Math.min(until,(this.lastStart.get(id)??this.now())+(this.options.minGapMs??MIRROR_TRIGGER_MIN_GAP_MS));
 }
 forget(id:string){this.viewers.delete(id);this.wanted.delete(id);this.lastStart.delete(id);this.recent.delete(id);for(const k of this.lastTrigger.keys())if(k.startsWith(id+'\n'))this.lastTrigger.delete(k);}
}
