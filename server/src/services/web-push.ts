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
type DeviceRow={id:string;owner:string;credential_id:string;origin:string;endpoint_hash:string;secret:string;name:string;enabled:number;created_at:number;last_attempt:number|null;last_status:string|null};
type PublicDevice={id:string;name:string;enabled:boolean;createdAt:number;lastAttempt:number|null;lastStatus:string|null};
const publicRow=(r:DeviceRow):PublicDevice=>({id:r.id,name:r.name,enabled:!!r.enabled,createdAt:r.created_at,lastAttempt:r.last_attempt,lastStatus:r.last_status});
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
    last_attempt INTEGER, last_status TEXT
  );
  CREATE INDEX IF NOT EXISTS rr_push_devices_owner ON rr_push_devices(owner);`);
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
  return {devices:rows.map(publicRow),currentId:current?rows.find(r=>r.endpoint_hash===hash(current))?.id??null:null};
 }
 async register(owner:string,credential:string,origin:string,name:unknown,value:unknown,authorized:()=>boolean){
  const s=normalizeSubscription(value);
  if(!s||typeof name!=='string'||!name.trim()||name.trim().length>64||/[\x00-\x1f\x7f]/.test(name))return null;
  const secret=await encrypt(JSON.stringify(s),this.encryptionKey),h=hash(s.endpoint);
  return this.db.transaction(()=>{
   if(!authorized()||!this.db.prepare('SELECT 1 FROM device_auth_credentials WHERE owner=? AND id=? AND origin=?').get(owner,credential,origin))return null;
   const old=this.db.prepare('SELECT * FROM rr_push_devices WHERE endpoint_hash=?').get(h) as DeviceRow|undefined;
   if(old&&(old.owner!==owner||old.origin!==origin))return null;
   if(old){this.db.prepare('UPDATE rr_push_devices SET credential_id=?,secret=?,name=?,enabled=1,last_status=NULL WHERE id=?').run(credential,secret,name.trim(),old.id);return old.id;}
   if(this.rows(owner,origin).length>=20)return null;
   const id=randomUUID();
   this.db.prepare('INSERT INTO rr_push_devices(id,owner,credential_id,origin,endpoint_hash,secret,name,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id,owner,credential,origin,h,secret,name.trim(),Date.now());return id;
  })();
 }
 remove(owner:string,origin:string,id:string){return this.db.prepare('DELETE FROM rr_push_devices WHERE owner=? AND origin=? AND id=?').run(owner,origin,id).changes===1;}
 setEnabled(owner:string,origin:string,id:string,enabled:boolean){return this.db.prepare('UPDATE rr_push_devices SET enabled=? WHERE owner=? AND origin=? AND id=?').run(+enabled,owner,origin,id).changes===1;}
 async test(owner:string,origin:string,id:string,authorized:()=>boolean,send:typeof fetch=fetch,now=Date.now()){
  const row=this.rows(owner,origin).find(r=>r.id===id);
  if(!row||!row.enabled)return 'unavailable';
  if(row.last_attempt!==null&&now-row.last_attempt<15000)return 'rate-limited';
  const s=normalizeSubscription(JSON.parse(await decrypt(row.secret,this.encryptionKey)));
  if(!s)return 'unavailable';
  const k=await this.keys(owner);
  if(!authorized())return 'unavailable';
  // Revalidate the subscription and credential after asynchronous crypto.
  const claimed=this.db.prepare(`UPDATE rr_push_devices SET last_attempt=?,last_status='sending'
    WHERE id=? AND owner=? AND origin=? AND enabled=1 AND secret=? AND (last_attempt IS NULL OR last_attempt<=?)
    AND EXISTS(SELECT 1 FROM device_auth_credentials c WHERE c.id=rr_push_devices.credential_id AND c.owner=rr_push_devices.owner AND c.origin=rr_push_devices.origin)`).run(now,id,owner,origin,row.secret,now-15000);
  if(!claimed.changes)return 'unavailable';
  let status='failed';
  try{
   const payload=JSON.stringify({web_push:8030,notification:{title:'RR Metrics',body:'Test notification — your device can receive RR alerts.',navigate:origin+'/trades?tab=settings&settings=notifications'}});
   const req=library.generateRequestDetails(s,payload,{TTL:120,urgency:'high',contentEncoding:'aes128gcm',vapidDetails:{subject:origin,publicKey:k.publicKey,privateKey:k.privateKey}});
   if(req.endpoint!==s.endpoint||!pushEndpoint(req.endpoint))throw Error('Invalid endpoint');
   const response=await send(req.endpoint,{method:'POST',headers:req.headers,body:new Uint8Array(req.body),redirect:'error',signal:AbortSignal.timeout(10000)});
   status=response.ok?'accepted':response.status===404||response.status===410?'expired':response.status===429?'rate-limited':'failed';
   await response.body?.cancel().catch(()=>{});
  }catch{/* No endpoint, keys or provider response text in logs. */}
  this.db.prepare("UPDATE rr_push_devices SET last_status=?,enabled=CASE WHEN ?='expired' THEN 0 ELSE enabled END WHERE id=? AND owner=? AND origin=? AND secret=? AND last_attempt=?").run(status,status,id,owner,origin,row.secret,now);
  return status;
 }
}
