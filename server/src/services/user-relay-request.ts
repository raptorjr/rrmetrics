import type {DeviceSite} from './device-auth-store';
import {validLiveOrigin} from './live-access';

// Only the server-owned account WebSocket adapter creates these exact
// in-process requests. No network-visible flag, no synthesized Fetch Metadata.
// Keep identity for repeated Live authorization checks during streaming.
const relayRequests=new WeakSet<Request>();
const authorizePath='/api/live/relay-probe-authorize';
const mirrorPath='/api/live/mirror-events';
const marketPath='/api/live/market-events';
export function createUserRelayRequest(auth:{origin:string;headers:Headers},signal:AbortSignal,connectionId?:string):Request{
 const origin=auth.origin,host=auth.headers.get('Host'),site=auth.headers.get('Sec-Fetch-Site');
 if(auth.headers.get('Origin')!==origin||!validLiveOrigin(origin,host??undefined)||site!==null&&site!=='same-origin')throw Error('Invalid relay origin');
 if(connectionId!==undefined&&(typeof connectionId!=='string'||!connectionId||connectionId.length>128))throw Error('Invalid relay scope');
 const request=new Request(origin+(connectionId===undefined?authorizePath:mirrorPath),{
  method:'POST',headers:auth.headers,signal,
  ...(connectionId===undefined?{}:{body:JSON.stringify({connectionId,transport:'websocket'})})
 });
 relayRequests.add(request);return request;
}
// Market relay twin: the browser's market-events subscription body, replayed
// in-process against the same authorized read-only SSE route.
export function createMarketRelayRequest(auth:{origin:string;headers:Headers},signal:AbortSignal,body:Record<string,unknown>):Request{
 const origin=auth.origin,host=auth.headers.get('Host'),site=auth.headers.get('Sec-Fetch-Site');
 if(auth.headers.get('Origin')!==origin||!validLiveOrigin(origin,host??undefined)||site!==null&&site!=='same-origin')throw Error('Invalid relay origin');
 const request=new Request(origin+marketPath,{method:'POST',headers:auth.headers,signal,body:JSON.stringify({...body,transport:'websocket'})});
 relayRequests.add(request);return request;
}
// This is only an origin compatibility predicate, not authentication.
// Cookie/session checks, Live kill switch and scope are still mandatory.
export function matchesInternalUserRelayOrigin(request:Request,site:DeviceSite):boolean{
 return relayRequests.has(request)&&!request.signal.aborted&&request.method==='POST'&&
  (request.url===site.origin+authorizePath||request.url===site.origin+mirrorPath||request.url===site.origin+marketPath)&&
  request.headers.get('Origin')===site.origin&&request.headers.get('Host')===new URL(site.origin).host&&
  (request.headers.get('Sec-Fetch-Site')===null||request.headers.get('Sec-Fetch-Site')==='same-origin');
}
