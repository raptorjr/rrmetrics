import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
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
