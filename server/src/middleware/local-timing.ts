import {createMiddleware} from 'hono/factory';
import type {Env,AuthContext} from '../bindings';
const measured=new Set(['/api/live/practice-reservation','/api/live/trading-authorization']);
type AppEnv={Bindings:Env;Variables:AuthContext};
// Same-origin diagnostic durations, no identity, timestamps or payloads.
// Outer timer includes auth middleware; inner timer covers route work.
export function localTiming(header:'X-RR-Server-Ms'|'X-RR-Handler-Ms',now=()=>performance.now()){
 return createMiddleware<AppEnv>(async(c,next)=>{
  if(c.req.method!=='POST'||!measured.has(c.req.path))return next();
  const started=now();await next();
  const elapsed=now()-started;
  if(Number.isFinite(elapsed)&&elapsed>=0&&elapsed<=86400000)c.res.headers.set(header,elapsed.toFixed(3));
 });
}
