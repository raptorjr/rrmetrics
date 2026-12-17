// Fixed, small, read-only synthetic stream; no provider or account access.
import {createRequire} from 'node:module';
const {balancedSample}=createRequire(import.meta.url)('../../../client/utils/relayProbePlan.js');
export const PROBE_FRAMES=80;
export async function runRelayProbe({active,write,sleep,wall=Date.now,mono=()=>performance.now(),balanced=false}:{
 active:()=>boolean|Promise<boolean>;write:(frame:Record<string,unknown>)=>Promise<void>;sleep:(ms:number)=>Promise<void>;wall?:()=>number;mono?:()=>number;balanced?:boolean;
}){
 const start=mono();let previousWriteMs:number|null=null;
 for(let sequence=1;sequence<=PROBE_FRAMES+1;sequence++){
  if(!await active()||mono()-start>18000)return false;
  const sample=balanced?balancedSample(sequence):null;
  const due=sample?.due??(sequence===PROBE_FRAMES+1?PROBE_FRAMES/2*250:Math.floor((sequence-1)/2)*250+(sequence%2===0?25:0));
  const delay=due-(mono()-start);if(delay>0)await sleep(delay);
  if(!await active()||mono()-start>18000)return false;
  const preparedMono=mono(),preparedAt=wall();
  await write({version:balanced?2:1,sequence,kind:sequence>PROBE_FRAMES?'complete':'sample',preparedAt,elapsedMs:preparedMono-start,scheduleLateMs:Math.max(0,preparedMono-start-due),previousWriteMs,padding:'x'.repeat(sample?.padding??(sequence<=PROBE_FRAMES&&sequence%2===0?2048:0))});
  previousWriteMs=Math.max(0,mono()-preparedMono);
 }
 return true;
}
