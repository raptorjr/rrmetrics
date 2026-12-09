// Keep bearer-bearing provider sockets server-side. ws exposes the failed HTTP
// upgrade status and Retry-After, unlike the browser-compatible Node WebSocket.
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const WS=require('ws');
class BoundedWebSocket extends WS{
 constructor(url:string){super(url,{handshakeTimeout:12000,maxPayload:2_000_000,perMessageDeflate:false,followRedirects:false});}
}
export type HubTerminal={code:'market-replaced'|'rate-limited'|'session-revoked';retryAfterMs?:number};
export function openProjectXServerHub(hub:'market'|'user',token:string,signal:AbortSignal,event:(target:string,args:unknown)=>void){
 return require('../../../client/utils/liveDiagnostics.js').openHub(hub,token,signal,event,BoundedWebSocket);
}
