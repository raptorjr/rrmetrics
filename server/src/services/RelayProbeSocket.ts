import {createRequire} from 'node:module';
import type {Server,IncomingMessage} from 'node:http';
import type {Duplex} from 'node:stream';
import {setTimeout as sleep} from 'node:timers/promises';
import {validLiveOrigin} from './live-access';
import {runRelayProbe} from './RelayProbe';
const {WebSocketServer}=createRequire(import.meta.url)('ws');
const PATH='/api/live/relay-probe-ws';
export function probeUpgradeHeaders(req:Pick<IncomingMessage,'url'|'headers'|'method'>){
 if(req.url!==PATH||req.method!=='GET')return null;
 const {origin,host,cookie}=req.headers,site=req.headers['sec-fetch-site'];
 if(typeof origin!=='string'||typeof host!=='string'||site!==undefined&&typeof site!=='string'||!validLiveOrigin(origin,host,site))return null;
 const headers=new Headers({Origin:origin,Host:host});
 if(typeof site==='string')headers.set('Sec-Fetch-Site',site);
 if(typeof cookie==='string')headers.set('Cookie',cookie);
 return {origin,headers};
}
// Only this exact diagnostic upgrade is supported. All authorization goes
// through the existing Hono device + Live gate; no new bearer or token.
export function installRelayProbeSocket(server:Server,authorize:(origin:string,headers:Headers)=>Promise<boolean>){
 const wss=new WebSocketServer({noServer:true,maxPayload:128,perMessageDeflate:false,clientTracking:false});
 let occupied=false;
 function reject(socket:Duplex,status:number){if(!socket.destroyed)socket.end('HTTP/1.1 '+status+' Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');}
 server.on('upgrade',(req:IncomingMessage,socket:Duplex,head:Buffer)=>{
  // The production account and market relays own their exact paths.
  if(req.url==='/api/live/mirror-events-ws'||req.url==='/api/live/market-events-ws')return;
  const auth=probeUpgradeHeaders(req);
  if(!auth){reject(socket,403);return;}
  if(occupied){reject(socket,429);return;}
  occupied=true;
  let upgraded=false,closed=false;
  const reset=()=>{if(!closed){closed=true;occupied=false;}};
  const pending=setTimeout(()=>{if(!upgraded){reset();socket.destroy();}},5000);
  socket.once('close',()=>{clearTimeout(pending);reset();});
  socket.once('error',()=>{clearTimeout(pending);reset();socket.destroy();});
  const allowed=async()=>!closed&&await authorize(auth.origin,auth.headers)&&!closed;
  void (async()=>{
   try{
    if(!await allowed()||socket.destroyed){clearTimeout(pending);reset();reject(socket,403);return;}
    wss.handleUpgrade(req,socket,head,(ws:any)=>{
     upgraded=true;clearTimeout(pending);
     let done=false,busy=false,next=1;
     const cutoff=setTimeout(()=>ws.terminate(),20000);
     ws.once('close',()=>{clearTimeout(cutoff);reset();});
     ws.on('error',()=>ws.terminate());
     const write=(f:Record<string,unknown>)=>new Promise<void>((resolve,rejectWrite)=>{
      if(closed||ws.readyState!==1||ws.bufferedAmount>262144){rejectWrite(Error('Probe closed'));return;}
      ws.send(JSON.stringify(f),(err?:Error)=>err?rejectWrite(err):resolve());
     });
     ws.on('message',(data:Buffer,binary:boolean)=>{
      if(binary||!done||busy||next>8||data.toString()!==JSON.stringify({ping:next})){ws.close(1008);return;}
      busy=true;const ping=next++,start=performance.now();
      void (async()=>{
       try{if(!await allowed()){ws.close(1008);return;}await write({pong:ping,serverMs:performance.now()-start});if(ping===8)ws.close(1000);}
       catch{ws.terminate();}finally{busy=false;}
      })();
     });
     void runRelayProbe({balanced:true,active:allowed,write:async f=>{if(f.kind==='complete')done=true;await write(f);},sleep:async ms=>{await sleep(ms);}}).then(ok=>{if(!ok)ws.close(1008);},()=>ws.terminate());
    });
   }catch{clearTimeout(pending);reset();reject(socket,403);}
  })();
 });
 return wss;
}
