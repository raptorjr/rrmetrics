// Read-only chart data, using the existing journal token. No authentication,
// websocket, order API, or synthetic data is used.
import {MirrorError,providerRetryDelay} from './ProjectXAccountMirror';
type Route='Contract/available'|'History/retrieveBars';
type Row=Record<string,unknown>;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const invalid=()=>new MirrorError(502,'Invalid market data response.');
async function read(token:string,route:Route,body:Row,field:string,signal:AbortSignal,fetcher:typeof fetch){
 if(!token)throw new MirrorError(401,'Stored journal session unavailable.');
 const response=await fetcher('https://api.topstepx.com/api/'+route,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',accept:'text/plain'},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),redirect:'error'});
 if(response.status===401||response.status===403)throw new MirrorError(401,'Stored journal session rejected.');
 if(response.status===429)throw new MirrorError(429,'Provider rate limit reached.',route,providerRetryDelay(response.headers.get('Retry-After')));
 if(!response.ok)throw invalid();
 const data:unknown=await response.json();
 if(!object(data)||data.success!==true||data.errorCode!==0||!Array.isArray(data[field])||!(data[field] as unknown[]).every(object))throw invalid();
 return data[field] as Row[];
}
export type ChartContract={id:string;name:string;description:string;tickSize:number;tickValue:number;activeContract:boolean;symbolId:string|null};
export async function readChartContracts(token:string,signal:AbortSignal,fetcher:typeof fetch=fetch){
 const rows=await read(token,'Contract/available',{live:false},'contracts',signal,fetcher);
 if(rows.length>1000)throw invalid();
 const seen=new Set<string>(),contracts:ChartContract[]=[];
 for(const r of rows){
  if(!text(r.id,128)||!text(r.name,80)||!finite(r.tickSize)||r.tickSize<=0||!finite(r.tickValue)||r.tickValue<=0||typeof r.activeContract!=='boolean'||seen.has(r.id))throw invalid();
  seen.add(r.id);contracts.push({id:r.id,name:r.name,description:text(r.description,300)?r.description:r.name,tickSize:r.tickSize,tickValue:r.tickValue,activeContract:r.activeContract,symbolId:text(r.symbolId,128)?r.symbolId:null});
 }
 return contracts.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
export async function readChartBars(token:string,contractId:string,initial:boolean,signal:AbortSignal,fetcher:typeof fetch=fetch,now=Date.now,completedMinute?:number){
 if(!text(contractId,128)||typeof initial!=='boolean')throw invalid();
 const at=now();
 if(completedMinute!==undefined&&(!Number.isSafeInteger(completedMinute)||completedMinute%60000!==0||completedMinute<at-86400000||completedMinute+60000>at))throw invalid();
 const endAt=completedMinute===undefined?at:completedMinute+60000,startAt=completedMinute??(endAt-(initial?7*86400000:10*60000)),limit=completedMinute===undefined?(initial?5000:12):2;
 const rows=await read(token,'History/retrieveBars',{contractId,live:false,startTime:new Date(startAt).toISOString(),endTime:new Date(endAt).toISOString(),unit:2,unitNumber:1,limit,includePartialBar:completedMinute===undefined},'bars',signal,fetcher);
 if(rows.length>limit)throw invalid();
 const map=new Map<number,{time:number;open:number;high:number;low:number;close:number;volume:number}>();
 for(const r of rows){
  const t=typeof r.t==='string'?Date.parse(r.t):NaN;
  if(!finite(t)||t%60000!==0||t>endAt||t<Math.floor(startAt/60000)*60000||!finite(r.o)||!finite(r.h)||!finite(r.l)||!finite(r.c)||!finite(r.v)||r.v<0||r.h<Math.max(r.o,r.c,r.l)||r.l>Math.min(r.o,r.c,r.h))throw invalid();
  map.set(t,{time:t/1000,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.v});
 }
 return {contractId,requestedEndAt:endAt,receivedAt:now(),bars:[...map.values()].filter(b=>completedMinute===undefined||b.time*1000===completedMinute).sort((a,b)=>a.time-b.time)};
}
