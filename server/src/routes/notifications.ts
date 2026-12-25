import {Hono} from 'hono';
import {getCookie} from 'hono/cookie';
import type {Env,AuthContext} from '../bindings';
import {configuredDeviceSite,DEVICE_COOKIE,readDeviceSession} from '../middleware/device-auth';
import {matchesDeviceOrigin} from '../services/device-passkeys';
import {PushStore} from '../services/web-push';
const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
app.post('/api/notifications/:action',async c=>{
 const site=configuredDeviceSite(),db=c.get('db'),owner=c.get('user').id,token=getCookie(c,DEVICE_COOKIE);
 if(!site||!matchesDeviceOrigin(site,c.req.header('Origin'),c.req.header('Host'),c.req.header('Sec-Fetch-Site')))return c.json({error:'Use the configured trusted HTTPS address.'},403);
 const current=()=>readDeviceSession(db,owner,token,c.req.header('Host'),site);
 const session=current();
 if(!session)return c.json({error:'Enroll and unlock with a passkey in Settings → Security first.'},403);
 if(!c.req.header('Content-Type')?.toLowerCase().startsWith('application/json'))return c.json({error:'JSON required.'},400);
 const raw=await c.req.text();if(raw.length>12000)return c.json({error:'Request too large.'},400);
 let body;try{body=JSON.parse(raw);}catch{return c.json({error:'Invalid request.'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return c.json({error:'Invalid request.'},400);
 const store=new PushStore(db,c.env.ENCRYPTION_KEY),authorized=()=>current()?.credentialId===session.credentialId;
 try{
  const action=c.req.param('action');
  if(action==='status'){const keys=await store.keys(owner);if(!authorized())return c.json({error:'Session ended.'},403);return c.json({publicKey:keys.publicKey,...store.list(owner,site.origin,body.endpoint)});}
  if(action==='register'){const id=await store.register(owner,session.credentialId,site.origin,body.name,body.subscription,authorized);return id?c.json({id}):c.json({error:'Invalid or unsupported subscription, or device limit reached.'},400);}
  if(typeof body.id!=='string'||! /^[a-f0-9-]{36}$/.test(body.id)||!authorized())return c.json({error:'Invalid device.'},400);
  if(action==='remove')return c.json({removed:store.remove(owner,site.origin,body.id)});
  if(action==='rename')return c.json({updated:store.rename(owner,site.origin,body.id,body.name)});
  if(action==='enable'&&typeof body.enabled==='boolean')return c.json({updated:store.setEnabled(owner,site.origin,body.id,body.enabled)});
  if(action==='test')return c.json({status:await store.test(owner,site.origin,body.id,authorized)});
  return c.json({error:'Unknown notification action.'},404);
 }catch{return c.json({error:'Notification service unavailable.'},500);}
});
export default app;
