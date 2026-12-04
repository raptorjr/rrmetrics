import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { Env, AuthContext } from '../bindings';
import * as brokerDb from '../db/broker-connections';
import * as pxConnDb from '../db/projectx-connections';
import { decrypt } from '../utils/crypto';
import { ProjectXAPI } from '../services/ProjectXAPI';
import { MirrorError, readProjectXMirror, validMirrorTokenExpiry } from '../services/ProjectXAccountMirror';
import { connectUserMirror, createUserMirrorEvents, normalizeMonitorIds } from '../services/ProjectXUserMirror';
import type { Db } from '../db/connection';
import { readLiveAccessDigest, validLiveOrigin, verifyLiveAccess } from '../services/live-access';

const live = new Hono<{ Bindings: Env; Variables: AuthContext }>();
// Bound authorized issuance requests without blocking the journal importer.
const recent: number[] = [];
let issuing = false;
live.use('/api/live/*', async (c, next) => {
  c.header('Cache-Control', 'no-store, private, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const digest = readLiveAccessDigest();
  if (!digest) return c.json({ error: 'Stored Live access is disabled. Configure it from the server terminal.' }, 403);
  if (!validLiveOrigin(c.req.header('Origin'), c.req.header('Host'), c.req.header('Sec-Fetch-Site'))) {
    return c.json({ error: 'Same-origin HTTPS or localhost access required.' }, 403);
  }
  if (!verifyLiveAccess(c.req.header('X-RR-Live-Key'), digest)) return c.json({ error: 'Invalid RR Live access key.' }, 403);
  await next();
});

live.post('/api/live/connections', async c => {
  try {
    const db = c.get('db'), user = c.get('user');
    const connections = await brokerDb.findByOwnerAndBroker(db, user.id, 'projectx');
    const result = [];
    for (const connection of connections) {
      const px = await pxConnDb.findByBrokerConnectionId(db, connection.id);
      if (px?.username && px.api_key) result.push({ id: connection.id, label: connection.label || 'TopstepX' });
    }
    return c.json({ connections: result });
  } catch { return c.json({ error: 'Could not list configured Topstep connections.' }, 500); }
});

// Share the existing journal token inside Babylon only. Explicitly refuse
// expiry/rejection rather than calling Auth/loginKey or Auth/validate.
const mirrorActive=new Set<string>(),mirrorNext=new Map<string,number>();
const mirrorAccounts=new Map<string,{owner:string;ids:number[];monitored:number[];at:number}>();
const userStreams=new Set<string>();
function monitorIds(db:Db,id:string):number[]|null{
 const row=db.prepare('SELECT account_ids_json FROM projectx_monitor_settings WHERE broker_connection_id=?').get(id) as {account_ids_json:string}|undefined;
 if(!row)return null;
 const value=normalizeMonitorIds(JSON.parse(row.account_ids_json));
 if(value===undefined)throw Error('Invalid monitor preferences.');
 return value;
}
live.post('/api/live/mirror-settings',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a Topstep connection.'},400);
 const ids=normalizeMonitorIds(body?.accountIds);
 if(ids===undefined)return c.json({error:'Invalid monitored accounts.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx')return c.json({error:'Topstep connection not found.'},404);
 const known=mirrorAccounts.get(id);
 if(!known||known.owner!==user.id||Date.now()-known.at>120_000||(ids!==null&&ids.some(a=>!known.ids.includes(a))))return c.json({error:'Refresh the account list before changing monitoring.'},409);
 db.prepare('INSERT INTO projectx_monitor_settings(broker_connection_id,account_ids_json) VALUES(?,?) ON CONFLICT(broker_connection_id) DO UPDATE SET account_ids_json=excluded.account_ids_json').run(id,JSON.stringify(ids));
 return c.json({accountIds:ids});
});
live.post('/api/live/mirror-events',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a Topstep connection.'},400);
 const db=c.get('db'),user=c.get('user'),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx')return c.json({error:'Topstep connection not found.'},404);
 const known=mirrorAccounts.get(id);
 if(!known||known.owner!==user.id||Date.now()-known.at>120_000)return c.json({error:'Refresh the account list first.'},409);
 if(userStreams.has(id))return c.json({error:'A User stream is already open for this provider.'},429);
 const px=await pxConnDb.findByBrokerConnectionId(db,id);
 if(!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at))return c.json({error:'Stored journal session expired or unavailable.'},401);
 let token:string;
 try{token=await decrypt(px.access_token,c.env.ENCRYPTION_KEY);}catch{return c.json({error:'Stored journal session unavailable.'},401);}
 // Recheck after asynchronous reads, before reserving the sole stream.
 if(userStreams.has(id))return c.json({error:'A User stream is already open for this provider.'},429);
 if(!verifyLiveAccess(c.req.header('X-RR-Live-Key'),readLiveAccessDigest()))return c.json({error:'Live access revoked.'},403);
 userStreams.add(id);
 const accessKey=c.req.header('X-RR-Live-Key'),controller=new AbortController(),events=createUserMirrorEvents(known.monitored),expires=Date.parse(px.token_expires_at!)-60000;
 const signal=controller.signal;
 c.header('X-Accel-Buffering','no');
 return streamSSE(c,async stream=>{
  const abort=()=>controller.abort();
  stream.onAbort(abort);
  c.req.raw.signal.addEventListener('abort',abort,{once:true});
  if(c.req.raw.signal.aborted)abort();
  let hub:Awaited<ReturnType<typeof connectUserMirror>>|null=null;
  const send=(status:string,batch=events.drain())=>stream.writeSSE({data:JSON.stringify({status,...batch})});
  try{
   await send('connecting');
   const opening=connectUserMirror(token,known.monitored,signal,events.event);
   const handshake=setTimeout(abort,30_000);
   try{hub=await opening;}finally{clearTimeout(handshake);}
   token='';
   await send(events.revoked()?'revoked':'connected');
   const deadline=Math.min(expires,Date.now()+10*60_000);
   let lastSent=Date.now();
   while(!signal.aborted&&hub.isOpen()&&Date.now()<deadline&&!events.revoked()){
    await stream.sleep(250);
    if(signal.aborted)break;
    if(!verifyLiveAccess(accessKey,readLiveAccessDigest())){await send('revoked');break;}
    const batch=events.drain();
    if(batch.revoked||batch.dirty||Date.now()-lastSent>=5000){
     await send(batch.revoked?'revoked':'connected',batch);lastSent=Date.now();
    }
   }
   if(!signal.aborted)await send(events.revoked()||Date.now()>=expires?'revoked':'disconnected');
  }catch{if(!signal.aborted)await send(events.revoked()?'revoked':'disconnected').catch(()=>{});}
  finally{token='';controller.abort();hub?.close();userStreams.delete(id);c.req.raw.signal.removeEventListener('abort',abort);}
 });
});
live.post('/api/live/mirror',async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId;
 if(typeof id!=='string'||!id||id.length>128)return c.json({error:'Select a Topstep connection.'},400);
 const db=c.get('db'),user=c.get('user');
 const connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==user.id||connection.broker!=='projectx')return c.json({error:'Topstep connection not found.'},404);
 const now=Date.now();
 for(const [key,until] of mirrorNext)if(until<=now&&!mirrorActive.has(key))mirrorNext.delete(key);
 for(const [key,value] of mirrorAccounts)if(now-value.at>120_000&&!userStreams.has(key))mirrorAccounts.delete(key);
 if(mirrorActive.has(id)||(mirrorNext.get(id)??0)>now)return c.json({error:'Mirror refresh already running or rate limited.'},429);
 mirrorActive.add(id);
 let delay=10_000;
 try{
  const px=await pxConnDb.findByBrokerConnectionId(db,id);
  if(!px?.access_token||!validMirrorTokenExpiry(px.token_expires_at))return c.json({error:'Stored journal session expired or unavailable.'},401);
  const token=await decrypt(px.access_token,c.env.ENCRYPTION_KEY);
  const result=await readProjectXMirror(token,AbortSignal.any([c.req.raw.signal,AbortSignal.timeout(60_000)]),fetch,Date.now,monitorIds(db,id));
  delay=result.minPollMs;
  mirrorAccounts.set(id,{owner:user.id,ids:result.accounts.map(a=>a.id),monitored:result.accounts.filter(a=>a.monitored).map(a=>a.id),at:Date.now()});
  if(!verifyLiveAccess(c.req.header('X-RR-Live-Key'),readLiveAccessDigest()))return c.json({error:'Live access has been revoked.'},403);
  const accounts=result.accounts.map(a=>{
   const setting=px.account_settings?.[String(a.id)];
   return {...a,displayName:setting?.displayName?.trim()||a.name,configuredType:setting?.type??null,currencyCode:setting?.currencyCode??'USD',journalSelected:!!px.selected_accounts?.includes(a.id)};
  });
  return c.json({...result,accounts});
 }catch(e){
  if(e instanceof MirrorError){
   if(e.status===429){delay=60_000;return c.json({error:'Provider rate limit reached.'},429);}
   if(e.status===401)return c.json({error:'Stored journal session rejected.'},401);
  }
  delay=30_000;return c.json({error:'Could not read the Topstep account snapshot.'},502);
 }finally{mirrorActive.delete(id);mirrorNext.set(id,Date.now()+delay);}
});

live.post('/api/live/session', async c => {
  const body = await c.req.json().catch(() => null);
  const id = body?.connectionId;
  if (typeof id !== 'string' || !id || id.length > 128) return c.json({ error: 'Select a Topstep connection.' }, 400);
  const now = Date.now();
  while (recent.length && recent[0] <= now - 60_000) recent.shift();
  if (issuing || recent.length >= 5) return c.json({ error: 'Too many session requests. Retry in a minute.' }, 429);
  issuing = true;
  recent.push(now);
  try {
    const db = c.get('db'), user = c.get('user');
    const connection = await brokerDb.findById(db, id);
    if (!connection || connection.owner !== user.id || connection.broker !== 'projectx') return c.json({ error: 'Topstep connection not found.' }, 404);
    const px = await pxConnDb.findByBrokerConnectionId(db, id);
    if (!px?.username || !px.api_key) return c.json({ error: 'Stored Topstep credentials unavailable.' }, 400);
    // Issue a separate token, not the journal's stored bearer token.
    // No database update, no order endpoint, no raw provider errors.
    const key = await decrypt(px.api_key, c.env.ENCRYPTION_KEY);
    const token = await new ProjectXAPI().authenticate(px.username, key, AbortSignal.timeout(12_000));
    if (typeof token !== 'string' || !token) return c.json({ error: 'Topstep authentication returned no token.' }, 502);
    // Re-check the admin key after asynchronous authentication in case it
    // was rotated/disabled while this request was running.
    if (!verifyLiveAccess(c.req.header('X-RR-Live-Key'), readLiveAccessDigest())) return c.json({ error: 'Live access has been revoked.' }, 403);
    return c.json({ token, expiresAt: now + 24 * 60 * 60 * 1000 });
  } catch { return c.json({ error: 'Could not authenticate the stored Topstep connection.' }, 502); }
  finally { issuing = false; }
});

export default live;
