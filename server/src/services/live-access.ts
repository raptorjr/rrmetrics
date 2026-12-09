import fs from 'node:fs';
import path from 'node:path';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DATA_DIR } from '../config';

export const liveAccessPath = path.join(DATA_DIR, 'live-access.sha256');

// Require a real same-origin browser request, not a cross-origin form or a
// CORS-enabled route. HTTPS termination is the owner's responsibility; never
// trust a forwarded protocol header alone as authentication.
export function validLiveOrigin(origin: string | undefined, host: string | undefined, fetchSite?: string): boolean {
  if (!origin || !host || (fetchSite && fetchSite !== 'same-origin')) return false;
  try {
    const url = new URL(origin);
    return url.origin === origin && url.host.toLowerCase() === host.toLowerCase()
      && (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)));
  } catch { return false; }
}

export function readLiveAccessDigest(filename = liveAccessPath): string | null {
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.size > 128) return null;
    const digest = fs.readFileSync(filename, 'utf8').trim();
    return /^[a-f0-9]{64}$/.test(digest) ? digest : null;
  } catch { return null; }
}

export function verifyLiveAccess(key: unknown, digest: string | null): boolean {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) || !digest || !/^[a-f0-9]{64}$/.test(digest)) return false;
  return timingSafeEqual(createHash('sha256').update(key).digest(), Buffer.from(digest, 'hex'));
}

// A trusted browser receives only a signed, owner-bound HttpOnly proof.
// Rotation/disable of the administrator key invalidates every such proof.
export const LIVE_TRUST_SECONDS=365*24*60*60;
const liveSignature=(digest:string,owner:string,body:string)=>createHmac('sha256',Buffer.from(digest,'hex')).update(JSON.stringify([owner,body])).digest('hex');
export function issueTrustedLiveSession(digest:string,owner:string,now=Date.now()){
 const body=(Math.floor(now/1000)+LIVE_TRUST_SECONDS)+'.'+randomBytes(24).toString('hex');
 return body+'.'+liveSignature(digest,owner,body);
}
export function verifyTrustedLiveSession(value:unknown,digest:string|null,owner:string,now=Date.now()){
 if(typeof value!=='string'||!digest||!/^\d{1,12}\.[a-f0-9]{48}\.[a-f0-9]{64}$/.test(value)||!(/^[a-f0-9]{64}$/.test(digest)))return false;
 const [expiry,nonce,signature]=value.split('.');
 if(Number(expiry)<=Math.floor(now/1000)||Number(expiry)>Math.floor(now/1000)+LIVE_TRUST_SECONDS)return false;
 return timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(liveSignature(digest,owner,expiry+'.'+nonce),'hex'));
}
export function verifyLiveAuthorization(key:unknown,session:unknown,digest:string|null,owner:string){
 return key!==undefined&&key!==null&&key!==''?verifyLiveAccess(key,digest):verifyTrustedLiveSession(session,digest,owner);
}

// Distinct, shorter-lived trading grant issued ONLY at explicit browser unlock.
// Legacy read-only cookies cannot be promoted or used for credential transfer.
export const LIVE_TRADING_SECONDS=24*60*60;
const tradingSignature=(digest:string,owner:string,body:string)=>createHmac('sha256',Buffer.from(digest,'hex')).update(JSON.stringify(['device-trading-v1',owner,body])).digest('hex');
export function issueTradingLiveSession(digest:string,owner:string,now=Date.now()){
 const body=(Math.floor(now/1000)+LIVE_TRADING_SECONDS)+'.'+randomBytes(24).toString('hex');
 return body+'.'+tradingSignature(digest,owner,body);
}
export function tradingLiveExpiry(value:unknown,digest:string|null,owner:string,now=Date.now()):number|null{
 if(typeof value!=='string'||!digest||!/^[a-f0-9]{64}$/.test(digest)||!/^\d{1,12}\.[a-f0-9]{48}\.[a-f0-9]{64}$/.test(value))return null;
 const [expiry,nonce,signature]=value.split('.'),seconds=Number(expiry);
 if(seconds<=Math.floor(now/1000)||seconds>Math.floor(now/1000)+LIVE_TRADING_SECONDS)return null;
 return timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(tradingSignature(digest,owner,expiry+'.'+nonce),'hex'))?seconds*1000:null;
}
export function verifyDeviceCredentialAccess(session:unknown,trading:unknown,digest:string|null,owner:string,origin:string|undefined,host:string|undefined,fetchSite:string|undefined){
 return !!origin?.startsWith('https://')&&fetchSite==='same-origin'&&validLiveOrigin(origin,host,fetchSite)&&verifyTrustedLiveSession(session,digest,owner)&&tradingLiveExpiry(trading,digest,owner)!==null;
}
