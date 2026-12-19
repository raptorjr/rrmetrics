import {createRequire} from 'node:module';
import type {Server,IncomingMessage} from 'node:http';
import type {Duplex} from 'node:stream';
import {validLiveOrigin} from './live-access';
import {createUserRelayRequest,createMarketRelayRequest} from './user-relay-request';
const {WebSocketServer}=createRequire(import.meta.url)('ws');
export const USER_RELAY_PATH='/api/live/mirror-events-ws';
export const MARKET_RELAY_PATH='/api/live/market-events-ws';
const MAX=2_000_000;
// A 24 h continuity baseline for up to 12 contracts can exceed 2 MB (the
// browser allows 8 MB on SSE); ordinary market frames are small.
const MARKET_MAX=8_000_000;
type FetchRoute=(request:Request)=>Promise<Response>;
// Adapt the *same* authorized Hono relay locally. No network SSE hop, no
// duplicate upstream hub, no new provider identity or execution endpoint.
export async function forwardUserRelay(response:Response,signal:AbortSignal,write:(data:string)=>Promise<void>,max=MAX){
 if(!response.ok){
  const status=response.status;
  await write(JSON.stringify({relayError:[400,401,403,404,409,422,429].includes(status)?status:502,deviceAuthRequired:status===401&&response.headers.get('X-RR-Device-Auth')==='required'}));
  await response.body?.cancel();return;
 }
 if(!response.body||!response.headers.get('content-type')?.includes('text/event-stream')){await response.body?.cancel();throw Error('Invalid relay');}
 const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
 const abort=()=>{void reader.cancel().catch(()=>{});};
 signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{
  while(!signal.aborted){
   const {done,value}=await reader.read();if(done)break;
   buffer+=decoder.decode(value,{stream:true});if(buffer.length>max)throw Error('Relay limit');
   let match;
   while((match=/\r?\n\r?\n/.exec(buffer))){
    const raw=buffer.slice(0,match.index);buffer=buffer.slice(match.index+match[0].length);
    const data=raw.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');
    if(data&&!signal.aborted)await write(data);
   }
  }
  if(!signal.aborted&&buffer.trim())throw Error('Incomplete relay');
 }finally{signal.removeEventListener('abort',abort);abort();reader.releaseLock();}
}
// WebSocket clients can omit Fetch Metadata. Require exact Origin/Host,
// reject any explicit non-same-origin site, and retain the authenticated
// read-only Hono route gate. Never manufacture a missing browser header.
export function userRelayUpgradeRejection(req:Pick<IncomingMessage,'url'|'method'|'headers'>,path=USER_RELAY_PATH){
 if(req.url!==path||req.method!=='GET')return 'invalid-path-or-method';
 const {origin,host}=req.headers,site=req.headers['sec-fetch-site'];
 if(typeof origin!=='string'||typeof host!=='string'||!validLiveOrigin(origin,host))return 'invalid-origin';
 if(site!==undefined&&site!=='same-origin')return 'invalid-fetch-site';
 return null;
}
export function userRelayHeaders(req:Pick<IncomingMessage,'url'|'method'|'headers'>,path=USER_RELAY_PATH){
 if(userRelayUpgradeRejection(req,path)!==null)return null;
 const {origin,host,cookie}=req.headers,site=req.headers['sec-fetch-site'];
 if(typeof origin!=='string'||typeof host!=='string')return null;
 const headers=new Headers({Origin:origin,Host:host,'Content-Type':'application/json'});
 if(site==='same-origin')headers.set('Sec-Fetch-Site',site);
 if(typeof cookie==='string')headers.set('Cookie',cookie);
 return {origin,headers};
}
type RelayKind={path:string;capacity:number;max:number;maxPayload:number;label:string;
 // Validate the single subscription message; return the in-process request, or null to refuse.
 request:(auth:{origin:string;headers:Headers},signal:AbortSignal,body:any)=>Request|null};
const USER_RELAY:RelayKind={path:USER_RELAY_PATH,capacity:8,max:MAX,maxPayload:1024,label:'User',
 request:(auth,signal,body)=>!body||Object.keys(body).length!==1||typeof body.connectionId!=='string'||!body.connectionId||body.connectionId.length>128?null:createUserRelayRequest(auth,signal,body.connectionId)};
const MARKET_KEYS=new Set(['connectionId','contractIds','continuity','view','snapshotMinutes']);
const MARKET_RELAY:RelayKind={path:MARKET_RELAY_PATH,capacity:16,max:MARKET_MAX,maxPayload:4096,label:'Market',
 // Shape only; the market-events route performs the full validation.
 request:(auth,signal,body)=>!body||typeof body!=='object'||Array.isArray(body)||!Object.keys(body).every(k=>MARKET_KEYS.has(k))||typeof body.connectionId!=='string'||!body.connectionId||body.connectionId.length>128||!Array.isArray(body.contractIds)?null:createMarketRelayRequest(auth,signal,body)};
export function installUserRelaySocket(server:Server,fetchRoute:FetchRoute,observe:(reason:string)=>void=reason=>console.warn('[Live User relay] Upgrade unavailable:',reason)){return installRelaySocket(server,fetchRoute,USER_RELAY,observe);}
// Market events over WebSocket: same upgrade gate, same in-process SSE route,
// separate capacity. The browser falls back to SSE when this is unavailable.
export function installMarketRelaySocket(server:Server,fetchRoute:FetchRoute,observe:(reason:string)=>void=reason=>console.warn('[Live Market relay] Upgrade unavailable:',reason)){return installRelaySocket(server,fetchRoute,MARKET_RELAY,observe);}
function installRelaySocket(server:Server,fetchRoute:FetchRoute,kind:RelayKind,observe:(reason:string)=>void){
 const lastReport=new Map<string,number>();
 const report=(reason:string)=>{const now=Date.now(),last=lastReport.get(reason);if(last!==undefined&&now-last<30000)return;lastReport.set(reason,now);try{observe(reason);}catch{}};
 const wss=new WebSocketServer({noServer:true,maxPayload:kind.maxPayload,perMessageDeflate:false,clientTracking:false});
 let active=0;
 function reject(socket:Duplex,status:number){if(!socket.destroyed)socket.end('HTTP/1.1 '+status+' Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');}
 server.on('upgrade',(req:IncomingMessage,socket:Duplex,head:Buffer)=>{
  if(req.url!==kind.path)return;
  const auth=userRelayHeaders(req,kind.path);if(!auth){report(userRelayUpgradeRejection(req,kind.path)??'invalid-upgrade');reject(socket,403);return;}
  if(active>=kind.capacity){report('socket-capacity');reject(socket,429);return;}active++;
  const controller=new AbortController();let released=false,subscribed=false;
  const release=()=>{if(released)return;released=true;controller.abort();active--;};
  const pending=setTimeout(()=>{report('upgrade-deadline');release();socket.destroy();},5000);
  socket.once('close',()=>{clearTimeout(pending);release();});
  socket.once('error',()=>{clearTimeout(pending);release();socket.destroy();});
  void (async()=>{
   try{
    const gate=await fetchRoute(createUserRelayRequest(auth,controller.signal));
    if(gate.status!==204||controller.signal.aborted||socket.destroyed){if(gate.status!==204)report('authorization-denied');clearTimeout(pending);release();reject(socket,403);return;}
    wss.handleUpgrade(req,socket,head,(ws:any)=>{
     clearTimeout(pending);let alive=true;
     const first=setTimeout(()=>ws.terminate(),5000);
     const heartbeat=setInterval(()=>{if(!alive){ws.terminate();return;}alive=false;try{ws.ping();}catch{ws.terminate();}},15000);
     ws.on('pong',()=>{alive=true;});
     ws.once('close',()=>{clearTimeout(first);clearInterval(heartbeat);release();});
     ws.on('error',()=>ws.terminate());
     const write=(data:string)=>new Promise<void>((resolve,rejectWrite)=>{
      if(controller.signal.aborted||ws.readyState!==1||ws.bufferedAmount>kind.max||Buffer.byteLength(data)>kind.max){rejectWrite(Error('Relay unavailable'));return;}
      const timer=setTimeout(()=>{rejectWrite(Error('Relay write timeout'));ws.terminate();},5000);
      ws.send(data,(error?:Error)=>{clearTimeout(timer);error?rejectWrite(error):resolve();});
     });
     ws.on('message',(data:Buffer,binary:boolean)=>{
      if(binary||subscribed){ws.terminate();return;}
      subscribed=true;clearTimeout(first);
      let body:any;try{body=JSON.parse(data.toString());}catch{ws.close(1008);return;}
      let relayRequest:Request|null;try{relayRequest=kind.request(auth,controller.signal,body);}catch{relayRequest=null;}
      if(!relayRequest){ws.close(1008);return;}
      void (async()=>{
       try{
        const response=await fetchRoute(relayRequest);
        if(controller.signal.aborted){await response.body?.cancel();return;}
        await forwardUserRelay(response,controller.signal,write,kind.max);
        if(!controller.signal.aborted)ws.close(1000);
       }catch{ws.terminate();}
      })();
     });
    });
   }catch{report('upgrade-error');clearTimeout(pending);release();reject(socket,403);}
  })();
 });
 return wss;
}
