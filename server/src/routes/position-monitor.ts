import {Hono} from 'hono';
import {getCookie} from 'hono/cookie';
import type {Env,AuthContext} from '../bindings';
import {configuredDeviceSite,DEVICE_COOKIE,readDeviceSession} from '../middleware/device-auth';
import {matchesDeviceOrigin} from '../services/device-passkeys';
import type {DeviceSite} from '../services/device-auth-store';
import {monitorAccounts,monitorNeeded,monitorOptions,positionMonitor} from '../services/position-monitor';
import {validLevels} from '../services/position-monitor-levels';
export function createPositionMonitorRoutes(siteFor:()=>DeviceSite|null=configuredDeviceSite,monitorFor=positionMonitor){
 const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
 app.post('/api/position-monitor/:action',async c=>{
  const site=siteFor(),db=c.get('db'),owner=c.get('user').id,token=getCookie(c,DEVICE_COOKIE);
  if(!site||!matchesDeviceOrigin(site,c.req.header('Origin'),c.req.header('Host'),c.req.header('Sec-Fetch-Site')))return c.json({error:'Use the configured trusted HTTPS address.'},403);
  const session=readDeviceSession(db,owner,token,c.req.header('Host'),site);
  if(!session)return c.json({error:'Enroll and unlock with a passkey in Settings → Security first.'},403);
  if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'JSON required.'},400);
  const raw=await c.req.text();if(raw.length>12000)return c.json({error:'Request too large.'},400);
  let body;try{body=JSON.parse(raw);}catch{return c.json({error:'Invalid request.'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return c.json({error:'Invalid request.'},400);
  try{
   const monitor=monitorFor(db,c.env?.ENCRYPTION_KEY),action=c.req.param('action'),status=()=>c.json(monitor.status(owner,site.origin));
   if(action==='status')return status();
   if(typeof body.sourceId!=='string'||!body.sourceId||body.sourceId.length>128)return c.json({error:'Select a TopstepX connection.'},400);
   if(action==='watching'){
    const accounts=body.accounts;
    if(typeof body.view!=='string'||!/^[a-f0-9-]{36}$/.test(body.view)||!Array.isArray(accounts)||accounts.length>50||!accounts.every((n:unknown)=>Number.isSafeInteger(n)&&(n as number)>0))return c.json({error:'Invalid request.'},400);
    return c.json({needed:monitor.watching(owner,site.origin,body.sourceId,body.endpoint,body.view,accounts)});
   }
   if(action==='disable'){monitor.disable(owner,body.sourceId);return status();}
   if(action==='save'){
    const accounts=monitorAccounts(body.accounts),options=monitorOptions(body.options),levels=validLevels(body.levels);
    if(accounts===undefined||!options)return c.json({error:'Choose at least one account.'},400);
    if(!levels)return c.json({error:'Check your level: use a number, and each level only once.'},400);
    // Turning the last message off must work without a device.
    if(monitorNeeded({options,levels})&&!monitor.push.list(owner,site.origin).devices.some(d=>d.enabled))return c.json({error:'Enable notifications on a device first.'},409);
    return monitor.enable(owner,body.sourceId,session.credentialId,site.origin,accounts,options,levels)?status():c.json({error:'TopstepX connection unavailable.'},404);
   }
   return c.json({error:'Unknown monitor action.'},404);
  }catch{return c.json({error:'Position monitor unavailable.'},500);}
 });
 return app;
}
export default createPositionMonitorRoutes();
