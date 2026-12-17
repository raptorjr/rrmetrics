import type {UserHubTiming} from './ProjectXUserSessions';
// Per-reader bounded aggregate. No provider payload, identity or clock-based authority.
// Wall times permit cross-host estimates; monotonic measurements stay local.
export function createUserRelayTiming(wall=Date.now,mono=()=>performance.now()){
 let previousWriteMs:number|null=null;
 let sequence=0,first:number|null=null,last:number|null=null,observerMax=0,fanoutMax=0,count=0;
 function observe(t:UserHubTiming){
  if(!Number.isSafeInteger(t.hubReceivedAt)||t.hubReceivedAt<0||!Number.isFinite(t.observerMs)||t.observerMs<0||!Number.isFinite(t.fanoutMs)||t.fanoutMs<0)return;
  first=first===null?t.hubReceivedAt:Math.min(first,t.hubReceivedAt);
  last=last===null?t.hubReceivedAt:Math.max(last,t.hubReceivedAt);
  observerMax=Math.max(observerMax,t.observerMs);fanoutMax=Math.max(fanoutMax,t.fanoutMs);count++;
 }
 function frame(){
  const emittedAt=wall(),out={version:1,sequence:++sequence,emittedAt,eventCount:count,firstHubAt:first,lastHubAt:last,observerMaxMs:observerMax,fanoutMaxMs:fanoutMax,...(previousWriteMs===null?{}:{previousWriteMs})};
  first=last=null;observerMax=fanoutMax=count=0;return out;
 }
 async function write(send:(timing:ReturnType<typeof frame>)=>Promise<unknown>){
  const started=mono(),current=frame();await send(current);previousWriteMs=Math.max(0,mono()-started);
 }
 return {observe,frame,write};
}
