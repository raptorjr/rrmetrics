import {createHash,createECDH,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import type {Db} from '../db/connection';
import {encrypt,decrypt} from '../utils/crypto';
type Keys={publicKey:string;privateKey:string};
export type Subscription={endpoint:string;keys:{p256dh:string;auth:string}};
const library=createRequire(process.cwd()+'/package.json')('web-push') as {
 generateVAPIDKeys():Keys;
 generateRequestDetails(s:Subscription,payload:string,options:object):{endpoint:string;headers:Record<string,string>;body:Buffer;method:string};
};
// VAPID subject is a public operator/project contact, not the web app
// origin. Apple's push service rejects some private-domain subjects.
export const PUSH_CONTACT='https://github.com/raptorjr/rrmetrics';
const TEST_COOLDOWN_MS=15000;
// Test notifications open the same Live workspace on phone and desktop;
// the receiving browser chooses its own responsive presentation.
export function testPushPayload(origin:string){
 return {web_push:8030,notification:{title:'RR Metrics',body:'Test notification — your device can receive RR alerts.',navigate:new URL('/trades?tab=live',origin).href}};
}
type LevelPushEvent={name:string;contract_id:string;direction:'above'|'below';level:number;price:number;condition?:'cross'|'touch';close_timeframe?:string|null};
export function levelPushPayload(origin:string,event:LevelPushEvent){
 const what=event.close_timeframe?(event.direction==='above'?'Closed above ':'Closed below ')+event.level+' on '+event.close_timeframe+' · Close '+event.price
  :(event.condition==='touch'?'Touched or crossed ':event.direction==='above'?'Reached or crossed above ':'Reached or crossed below ')+event.level+' · Trade '+event.price;
 return {web_push:8030,notification:{title:('RR Metrics · '+event.name).slice(0,120),body:(event.contract_id+' · '+what).slice(0,300),navigate:new URL('/trades?tab=live',origin).href}};
}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const decode=(value:unknown,len:number):Buffer|null=>{
 if(typeof value!=='string'||! /^[A-Za-z0-9_-]+$/.test(value)||value.length>100)return null;
 const b=Buffer.from(value,'base64url');return b.length===len&&b.toString('base64url')===value?b:null;
};
export function pushEndpoint(value:unknown):string|null{
 if(typeof value!=='string'||value.length>4096)return null;
 try{
  const u=new URL(value),h=u.hostname;
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||u.href!==value||u.pathname==='/')return null;
  // Browser subscription URLs are untrusted input: do not allow arbitrary
  // server-side HTTP requests, local addresses, alternate ports or redirects.
  if(!(h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h.endsWith('.push.apple.com')||h.endsWith('.notify.windows.com')))return null;
  return u.href;
 }catch{return null;}
}
export function normalizeSubscription(value:unknown):Subscription|null{
 if(!value||typeof value!=='object')return null;
 const s=value as Subscription,endpoint=pushEndpoint(s.endpoint);
 const point=decode(s.keys?.p256dh,65),auth=decode(s.keys?.auth,16);
 if(!endpoint||!point||point[0]!==4||!auth)return null;
 try{const ecdh=createECDH('prime256v1');ecdh.generateKeys();ecdh.computeSecret(point);}catch{return null;}
 return {endpoint,keys:{p256dh:point.toString('base64url'),auth:auth.toString('base64url')}};
}
const knownReasons=new Set(['BadJwtToken','BadAuthorization','BadTtl','BadWebPushTopic','BadWebPushSubscription','BadWebPushRequest','BadContentEncoding','BadVapidPublicKey','BadPayload','PayloadTooLarge','MissingTtl','MissingAuthorization','Forbidden','Unregistered','TooManyRequests','ServiceUnavailable','BadDeviceToken','ExpiredToken','BadTopic']);
async function pushReason(response:Response):Promise<string|null>{
 // Only recognized protocol error codes are retained, never arbitrary
 // response bodies, endpoints, keys, JWTs or other provider text.
 const reader=response.body?.getReader();if(!reader)return null;
 try{
  const chunks:Uint8Array[]=[];let length=0;
  for(;;){const {done,value}=await reader.read();if(done)break;
   length+=value.byteLength;if(length>4096)return null;chunks.push(value);}
  const reason=JSON.parse(Buffer.concat(chunks).toString('utf8'))?.reason;
  return typeof reason==='string'&&knownReasons.has(reason)?reason:null;
 }catch{return null;}finally{await reader.cancel().catch(()=>{});}
}
function retryDelay(response:Response,now:number){
 const header=response.headers.get('Retry-After');const seconds=header&&/^\d+$/.test(header)?Number(header)*1000:header?Date.parse(header)-now:0;
 return Math.max(60000,Math.min(86400000,Number.isFinite(seconds)?seconds:0));
}
function networkDetail(error:unknown){
 const e=error as {name?:string;code?:string;cause?:{code?:string}}|null;
 const code=e?.cause?.code??e?.code;
 if(e?.name==='TimeoutError'||e?.name==='AbortError')return 'Connection timed out';
 if(typeof code==='string'&&['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENETUNREACH','EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN','ERR_TLS_CERT_ALTNAME_INVALID'].includes(code))return 'Network error: '+code;
 return 'Connection to push service failed';
}
type DeviceRow={id:string;owner:string;credential_id:string;origin:string;endpoint_hash:string;secret:string;name:string;enabled:number;created_at:number;last_attempt:number|null;last_status:string|null;last_detail:string|null;retry_at:number|null};
type PublicDevice={id:string;name:string;enabled:boolean;createdAt:number;lastAttempt:number|null;lastStatus:string|null;lastDetail:string|null;retryAt:number|null};
const publicRow=(r:DeviceRow):PublicDevice=>({id:r.id,name:r.name,enabled:!!r.enabled,createdAt:r.created_at,lastAttempt:r.last_attempt,lastStatus:r.last_status,lastDetail:r.last_detail,retryAt:r.retry_at??(r.last_attempt===null?null:r.last_attempt+TEST_COOLDOWN_MS)});
export class PushStore{
 constructor(private db:Db,private encryptionKey:string){
  db.exec(`CREATE TABLE IF NOT EXISTS rr_push_keys (
    owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    public_key TEXT NOT NULL, private_secret TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS rr_push_devices (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL REFERENCES device_auth_credentials(id) ON DELETE CASCADE,
    origin TEXT NOT NULL, endpoint_hash TEXT NOT NULL UNIQUE, secret TEXT NOT NULL,
    name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL,
    last_attempt INTEGER, last_status TEXT, last_detail TEXT, retry_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS rr_push_devices_owner ON rr_push_devices(owner);`);
  const columns=new Set((db.prepare('PRAGMA table_info(rr_push_devices)').all() as {name:string}[]).map(r=>r.name));
  if(!columns.has('last_detail'))db.exec('ALTER TABLE rr_push_devices ADD COLUMN last_detail TEXT');
  if(!columns.has('retry_at'))db.exec('ALTER TABLE rr_push_devices ADD COLUMN retry_at INTEGER');
 }
 async keys(owner:string):Promise<Keys>{
  const read=()=>this.db.prepare('SELECT public_key,private_secret FROM rr_push_keys WHERE owner=?').get(owner) as {public_key:string;private_secret:string}|undefined;
  let r=read();
  if(!r){const k=library.generateVAPIDKeys(),secret=await encrypt(k.privateKey,this.encryptionKey);
   this.db.prepare('INSERT OR IGNORE INTO rr_push_keys VALUES (?,?,?)').run(owner,k.publicKey,secret);r=read();}
  if(!r)throw Error('Notification keys unavailable');
  return {publicKey:r.public_key,privateKey:await decrypt(r.private_secret,this.encryptionKey)};
 }
 private rows(owner:string,origin:string):DeviceRow[]{
  return this.db.prepare('SELECT d.* FROM rr_push_devices d JOIN device_auth_credentials c ON c.id=d.credential_id AND c.owner=d.owner AND c.origin=d.origin WHERE d.owner=? AND d.origin=? ORDER BY d.created_at').all(owner,origin) as DeviceRow[];
 }
 list(owner:string,origin:string,endpoint?:unknown){
  const rows=this.rows(owner,origin),current=pushEndpoint(endpoint);
  return {serverNow:Date.now(),devices:rows.map(publicRow),currentId:current?rows.find(r=>r.endpoint_hash===hash(current))?.id??null:null};
 }
 async register(owner:string,credential:string,origin:string,name:unknown,value:unknown,authorized:()=>boolean){
  const s=normalizeSubscription(value);
  if(!s||typeof name!=='string'||!name.trim()||name.trim().length>64||/[\x00-\x1f\x7f]/.test(name))return null;
  const secret=await encrypt(JSON.stringify(s),this.encryptionKey),h=hash(s.endpoint);
  return this.db.transaction(()=>{
   if(!authorized()||!this.db.prepare('SELECT 1 FROM device_auth_credentials WHERE owner=? AND id=? AND origin=?').get(owner,credential,origin))return null;
   const old=this.db.prepare('SELECT * FROM rr_push_devices WHERE endpoint_hash=?').get(h) as DeviceRow|undefined;
   if(old&&(old.owner!==owner||old.origin!==origin))return null;
   if(old){this.db.prepare('UPDATE rr_push_devices SET credential_id=?,secret=?,name=? WHERE id=?').run(credential,secret,name.trim(),old.id);return old.id;}
   if(this.rows(owner,origin).length>=20)return null;
   const id=randomUUID();
   this.db.prepare('INSERT INTO rr_push_devices(id,owner,credential_id,origin,endpoint_hash,secret,name,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,owner,credential,origin,h,secret,name.trim(),Date.now());return id;
  })();
 }
 rename(owner:string,origin:string,id:string,name:unknown){
  if(typeof name!=='string'||!name.trim()||name.trim().length>64||/[\x00-\x1f\x7f]/.test(name))return false;
  return this.db.prepare('UPDATE rr_push_devices SET name=? WHERE owner=? AND origin=? AND id=?').run(name.trim(),owner,origin,id).changes===1;
 }
 remove(owner:string,origin:string,id:string){return this.db.prepare('DELETE FROM rr_push_devices WHERE owner=? AND origin=? AND id=?').run(owner,origin,id).changes===1;}
 setEnabled(owner:string,origin:string,id:string,enabled:boolean){return this.db.prepare('UPDATE rr_push_devices SET enabled=? WHERE owner=? AND origin=? AND id=?').run(+enabled,owner,origin,id).changes===1;}
 async test(owner:string,origin:string,id:string,authorized:()=>boolean,send:typeof fetch=fetch,now=Date.now()){
  return this.deliver(owner,origin,id,authorized,testPushPayload(origin),120,send,now);
 }
 // Internal caller only: payload content comes from durable crossing evidence,
 // never a caller-supplied URL. Reuse the test transport's crypto and cooldown.
 async alert(owner:string,origin:string,id:string,event:LevelPushEvent,expiresAt:number,authorized:()=>boolean,send:typeof fetch=fetch,now=Date.now(),clock=Date.now){
  const ttl=Math.floor((expiresAt-clock())/1000);
  if(ttl<1)return 'unavailable';
  return this.deliver(owner,origin,id,()=>authorized()&&expiresAt-clock()>=1000,levelPushPayload(origin,event),Math.min(120,ttl),send,now);
 }
 // Position & Order Monitor. These must not wait for the pause between price
 // alerts; a delay the push service itself asks for is still respected.
 async message(owner:string,origin:string,id:string,text:{title:string;body:string;tag:string},ttl:number,authorized:()=>boolean,send:typeof fetch=fetch,now=Date.now()){
  if(ttl<1)return 'unavailable';
  return this.deliver(owner,origin,id,authorized,{web_push:8030,notification:{...text,navigate:new URL('/trades?tab=live',origin).href}},Math.min(3600,ttl),send,now,1000);
 }
 private async deliver(owner:string,origin:string,id:string,authorized:()=>boolean,pushPayload:ReturnType<typeof testPushPayload>,ttl:number,send:typeof fetch,now:number,pause=TEST_COOLDOWN_MS){
  const row=this.rows(owner,origin).find(r=>r.id===id);
  if(!row||!row.enabled)return 'unavailable';
  const readyAt=(r:DeviceRow)=>pause<TEST_COOLDOWN_MS&&r.last_status!=='provider-rate-limited'?(r.last_attempt===null?0:r.last_attempt+pause):r.retry_at??(r.last_attempt===null?0:r.last_attempt+TEST_COOLDOWN_MS);
  if(readyAt(row)>now)return 'rate-limited';
  const s=normalizeSubscription(JSON.parse(await decrypt(row.secret,this.encryptionKey)));
  if(!s)return 'unavailable';
  const k=await this.keys(owner);
  if(!authorized())return 'unavailable';
  // Revalidate the subscription and credential after asynchronous crypto. An
  // attempt made meanwhile changes last_attempt, and this one then waits.
  const claimed=this.db.prepare(`UPDATE rr_push_devices SET last_attempt=?,retry_at=?,last_status='sending',last_detail=NULL
    WHERE id=? AND owner=? AND origin=? AND enabled=1 AND secret=? AND last_attempt IS ?
    AND EXISTS(SELECT 1 FROM device_auth_credentials c WHERE c.id=rr_push_devices.credential_id AND c.owner=rr_push_devices.owner AND c.origin=rr_push_devices.origin)`).run(now,now+TEST_COOLDOWN_MS,id,owner,origin,row.secret,row.last_attempt);
  if(!claimed.changes)return 'unavailable';
  let status='failed',detail='Could not prepare encrypted push request',retryAt=now+TEST_COOLDOWN_MS;
  try{
   const payload=JSON.stringify(pushPayload);
   const req=library.generateRequestDetails(s,payload,{TTL:ttl,urgency:'high',contentEncoding:'aes128gcm',vapidDetails:{subject:PUSH_CONTACT,publicKey:k.publicKey,privateKey:k.privateKey}});
   if(req.endpoint!==s.endpoint||!pushEndpoint(req.endpoint))throw Error('Invalid endpoint');
   detail='Connection to push service failed';
   try{
    const response=await send(req.endpoint,{method:'POST',headers:req.headers,body:new Uint8Array(req.body),redirect:'error',signal:AbortSignal.timeout(10000)});
    status=response.ok?'accepted':response.status===404||response.status===410?'expired':response.status===429?'provider-rate-limited':'failed';
    if(status==='provider-rate-limited')retryAt=now+retryDelay(response,now);
    const reason=response.ok?null:await pushReason(response);
    detail='HTTP '+response.status+(reason?' · '+reason:'');
    await response.body?.cancel().catch(()=>{});
   }catch(error){detail=networkDetail(error);}
  }catch{/* Do not expose crypto or provider error text. */}
  this.db.prepare("UPDATE rr_push_devices SET last_status=?,last_detail=?,retry_at=?,enabled=CASE WHEN ?='expired' THEN 0 ELSE enabled END WHERE id=? AND owner=? AND origin=? AND last_attempt=?").run(status,detail,retryAt,status,id,owner,origin,now);
  return status;
 }
}
