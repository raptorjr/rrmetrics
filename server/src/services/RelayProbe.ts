// Fixed, small, read-only synthetic stream; no provider or account access.
export const PROBE_FRAMES=80;
export async function runRelayProbe({active,write,sleep,wall=Date.now,mono=()=>performance.now()}:{
 active:()=>boolean;write:(frame:Record<string,unknown>)=>Promise<void>;sleep:(ms:number)=>Promise<void>;wall?:()=>number;mono?:()=>number;
}){
 const start=mono();let previousWriteMs:number|null=null;
 for(let sequence=1;sequence<=PROBE_FRAMES+1;sequence++){
  if(!active()||mono()-start>18000)return false;
  const due=sequence===PROBE_FRAMES+1?PROBE_FRAMES/2*250:Math.floor((sequence-1)/2)*250+(sequence%2===0?25:0);
  const delay=due-(mono()-start);if(delay>0)await sleep(delay);
  if(!active()||mono()-start>18000)return false;
  const preparedMono=mono(),preparedAt=wall();
  await write({version:1,sequence,kind:sequence>PROBE_FRAMES?'complete':'sample',preparedAt,elapsedMs:preparedMono-start,scheduleLateMs:Math.max(0,preparedMono-start-due),previousWriteMs,padding:sequence<=PROBE_FRAMES&&sequence%2===0?'x'.repeat(2048):''});
  previousWriteMs=Math.max(0,mono()-preparedMono);
 }
 return true;
}
