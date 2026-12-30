// Event-driven pacing for the market event relay. A provider notice wakes the
// loop at once; frames are coalesced to at most one per minFrameMs, an idle
// stream still re-checks authorization every checkMs and sends a heartbeat
// every heartbeatMs. Replaces a fixed 200 ms polling sleep, which delayed
// every tick by 0-200 ms. No change to what a frame contains.
export const MARKET_RELAY_MIN_FRAME_MS=50;
export const MARKET_RELAY_CHECK_MS=250;
export const MARKET_RELAY_HEARTBEAT_MS=10000;
type Loop={
 wait:(ms:number)=>Promise<void>;
 sleep:(ms:number)=>Promise<void>;
 active:()=>boolean;
 // Drains pending notices. `due`: a heartbeat is written in any case. A
 // changed price-feed state is written at once, without waiting for one.
 next:(due:boolean)=>{events:unknown[];feed?:unknown};
 write:(batch:{events:unknown[];feed?:unknown})=>Promise<void>;
 now?:()=>number;
 minFrameMs?:number;checkMs?:number;heartbeatMs?:number;
};
export async function runMarketRelayLoop({wait,sleep,active,next,write,now=()=>performance.now(),minFrameMs=MARKET_RELAY_MIN_FRAME_MS,checkMs=MARKET_RELAY_CHECK_MS,heartbeatMs=MARKET_RELAY_HEARTBEAT_MS}:Loop){
 let lastWrite=now();
 // The connected baseline frame was just written: space the first event frame from it too.
 while(active()){
  await wait(checkMs);
  const spacing=minFrameMs-(now()-lastWrite);
  if(spacing>0)await sleep(spacing);
  if(!active())break;
  const due=now()-lastWrite>=heartbeatMs,batch=next(due);
  if(batch.events.length||batch.feed||due){await write(batch);lastWrite=now();}
 }
}
