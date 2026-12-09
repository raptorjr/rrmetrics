import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { Db } from '../db/connection';
import { DeviceAuthStore, type DeviceSite } from './device-auth-store';

export const ACCESS_REQUEST_MS = 5 * 60 * 1000;
export const MAX_CODE_FAILURES = 5;
const HISTORY_MS = 30 * 24 * 60 * 60 * 1000;
const token = () => randomBytes(32).toString('base64url');
const validToken = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
export const validRequestName = (v: unknown): v is string => typeof v === 'string' &&
  !!v.trim() && v.trim().length <= 64 && !/[\x00-\x1f\x7f]/.test(v);
type State = 'pending' | 'approved' | 'denied' | 'cancelled' | 'expired' | 'consumed' | 'revoked';
type RequestRow = {
  id: string; name: string; code: string; state: State; createdAt: number; expiresAt: number;
  changedAt: number; approverId: string | null; approverGeneration: string | null; approverName: string | null;
};

export class DeviceAccessRequests {
  private readonly auth: DeviceAuthStore;
  constructor(private readonly db: Db) {
    this.auth = new DeviceAuthStore(db);
    db.exec(`
      CREATE TABLE IF NOT EXISTS device_access_requests (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        origin TEXT NOT NULL,
        rp_id TEXT NOT NULL,
        browser_digest TEXT NOT NULL,
        name TEXT NOT NULL,
        code TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('pending','approved','denied','cancelled','expired','consumed','revoked')),
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        changed_at INTEGER NOT NULL,
        approver_id TEXT,
        approver_generation TEXT,
        approver_name TEXT
      );
      CREATE INDEX IF NOT EXISTS device_access_requests_owner ON device_access_requests(owner, origin, rp_id, state);
      CREATE INDEX IF NOT EXISTS device_access_requests_browser ON device_access_requests(owner, browser_digest);
    `);
    // Additive migration. Older pending grants exposed their codes to approvers;
    // expire them once, so only newly created requests can use the new protocol.
    db.transaction(() => {
      const columns=db.prepare('PRAGMA table_info(device_access_requests)').all() as {name:string}[];
      if (!columns.some(c=>c.name==='code_failures')) {
        db.exec('ALTER TABLE device_access_requests ADD COLUMN code_failures INTEGER NOT NULL DEFAULT 0');
        db.prepare("UPDATE device_access_requests SET state='expired',changed_at=? WHERE state IN ('pending','approved')").run(Date.now());
      }
    })();
  }

  private prune(owner: string, now: number) {
    this.db.prepare(`UPDATE device_access_requests SET state='expired', changed_at=?
      WHERE owner=? AND state IN ('pending','approved') AND expires_at<=?`).run(now, owner, now);
    this.db.prepare(`UPDATE device_access_requests SET state='revoked', changed_at=?
      WHERE owner=? AND state='approved' AND NOT EXISTS (
        SELECT 1 FROM device_auth_credentials c WHERE c.owner=device_access_requests.owner
          AND c.id=device_access_requests.approver_id AND c.generation=device_access_requests.approver_generation
          AND c.origin=device_access_requests.origin AND c.rp_id=device_access_requests.rp_id)`).run(now, owner);
    this.db.prepare(`DELETE FROM device_access_requests WHERE owner=? AND state NOT IN ('pending','approved')
      AND (changed_at<=? OR id NOT IN (SELECT id FROM device_access_requests WHERE owner=? AND state NOT IN ('pending','approved')
      ORDER BY changed_at DESC,id LIMIT 100))`).run(owner, now-HISTORY_MS, owner);
  }

  private select(owner: string, site: DeviceSite, condition: string, args: string[]) {
    return this.db.prepare(`SELECT id,name,code,state,created_at AS createdAt,expires_at AS expiresAt,
      changed_at AS changedAt,approver_id AS approverId,approver_generation AS approverGeneration,approver_name AS approverName
      FROM device_access_requests WHERE owner=? AND origin=? AND rp_id=? AND ${condition}`)
      .get(owner, site.origin, site.rpId, ...args) as RequestRow | undefined;
  }

  create(owner: string, site: DeviceSite, name: unknown, previousBrowser: unknown, now = Date.now()) {
    if (!validRequestName(name) || !this.auth.isEnabled(owner) ||
      !this.auth.listCredentials(owner).some(c => c.origin === site.origin && c.rpId === site.rpId)) return null;
    return this.db.transaction(() => {
      this.prune(owner, now);
      if (validToken(previousBrowser)) {
        const previous = this.select(owner, site, 'browser_digest=? ORDER BY created_at DESC LIMIT 1', [hash(previousBrowser)]);
        if (previous && ['pending','approved'].includes(previous.state)) return null;
      }
      const count = this.db.prepare("SELECT COUNT(*) AS n FROM device_access_requests WHERE owner=? AND state IN ('pending','approved')").get(owner) as { n: number };
      if (count.n >= 10) return null;
      let code = '';
      for(let i=0;i<20;i++) {
        const candidate=String(randomInt(0,1000000)).padStart(6,'0');
        if(!this.db.prepare("SELECT 1 FROM device_access_requests WHERE owner=? AND state IN ('pending','approved') AND code=?").get(owner,candidate)) {
          code=candidate; break;
        }
      }
      if(!code) return null;
      const id=token(), browser=token(), expiresAt=now+ACCESS_REQUEST_MS;
      this.db.prepare(`INSERT INTO device_access_requests
        (id,owner,origin,rp_id,browser_digest,name,code,state,created_at,expires_at,changed_at)
        VALUES (?,?,?,?,?,?,?,'pending',?,?,?)`).run(id,owner,site.origin,site.rpId,hash(browser),name.trim(),code,now,expiresAt,now);
      return { browser, request: { id,name:name.trim(),code,state:'pending' as const,expiresAt } };
    })();
  }

  browserRequest(owner: string, site: DeviceSite, browser: unknown, now=Date.now()) {
    if(!validToken(browser)) return null;
    this.prune(owner,now);
    const row=this.select(owner,site,'browser_digest=? ORDER BY created_at DESC LIMIT 1',[hash(browser)]);
    return row ? {id:row.id,name:row.name,code:row.code,state:row.state,expiresAt:row.expiresAt} : null;
  }

  pending(owner: string, site: DeviceSite, id: unknown, code: unknown, now=Date.now()): boolean {
    if(!validToken(id)||typeof code!=='string'||!/^\d{6}$/.test(code))return false;
    this.prune(owner,now);
    const row=this.select(owner,site,'id=?',[id]);
    return !!row && row.state==='pending' && row.code===code && row.expiresAt>now;
  }

  // Only call after authenticating the approver. Count failures atomically
  // across all approvers and both phases, surviving server restarts.
  checkApprovalCode(owner: string, site: DeviceSite, id: unknown, code: unknown, now=Date.now()): boolean {
    if(!validToken(id))return false;
    return this.db.transaction(()=>{
      this.prune(owner,now);
      const row=this.select(owner,site,'id=?',[id]);
      if(!row||row.state!=='pending'||row.expiresAt<=now)return false;
      if(typeof code==='string'&&/^\d{6}$/.test(code)&&row.code===code)return true;
      this.db.prepare(`UPDATE device_access_requests SET code_failures=code_failures+1,
        state=CASE WHEN code_failures+1>=? THEN 'denied' ELSE state END,
        changed_at=CASE WHEN code_failures+1>=? THEN ? ELSE changed_at END
        WHERE owner=? AND origin=? AND rp_id=? AND id=? AND state='pending' AND expires_at>?`)
        .run(MAX_CODE_FAILURES,MAX_CODE_FAILURES,now,owner,site.origin,site.rpId,id,now);
      return false;
    })();
  }

  approve(owner: string, site: DeviceSite, id: unknown, code: unknown, credentialId: string, generation: string, now=Date.now()): boolean {
    return this.db.transaction(() => {
      if(!this.pending(owner,site,id,code,now))return false;
      const credential=this.auth.getCredential(owner,credentialId);
      if(!credential||credential.generation!==generation||credential.origin!==site.origin||credential.rpId!==site.rpId)return false;
      return this.db.prepare(`UPDATE device_access_requests SET state='approved',changed_at=?,approver_id=?,approver_generation=?,approver_name=?
        WHERE owner=? AND origin=? AND rp_id=? AND id=? AND state='pending' AND expires_at>?`)
        .run(now,credentialId,generation,credential.name,owner,site.origin,site.rpId,id,now).changes===1;
    })();
  }

  deny(owner: string, site: DeviceSite, id: unknown, credentialId: string, now=Date.now()): boolean {
    if(!validToken(id))return false;
    const credential=this.auth.getCredential(owner,credentialId);
    if(!credential||credential.origin!==site.origin||credential.rpId!==site.rpId)return false;
    this.prune(owner,now);
    return this.db.prepare(`UPDATE device_access_requests SET state='denied',changed_at=?,approver_name=?
      WHERE owner=? AND origin=? AND rp_id=? AND id=? AND state IN ('pending','approved') AND expires_at>?`)
      .run(now,credential.name,owner,site.origin,site.rpId,id,now).changes===1;
  }

  cancel(owner: string, site: DeviceSite, browser: unknown, now=Date.now()): boolean {
    if(!validToken(browser))return false;
    this.prune(owner,now);
    return this.db.prepare(`UPDATE device_access_requests SET state='cancelled',changed_at=?
      WHERE owner=? AND origin=? AND rp_id=? AND browser_digest=? AND state IN ('pending','approved') AND expires_at>?`)
      .run(now,owner,site.origin,site.rpId,hash(browser),now).changes===1;
  }

  // Must be invoked in the same SQLite transaction as verified enrollment.
  consume(owner: string, site: DeviceSite, browser: unknown, id: string, now=Date.now()): boolean {
    if(!validToken(browser)||!validToken(id))return false;
    this.prune(owner,now);
    return this.db.prepare(`UPDATE device_access_requests SET state='consumed',changed_at=?
      WHERE owner=? AND origin=? AND rp_id=? AND id=? AND browser_digest=? AND state='approved' AND expires_at>?`)
      .run(now,owner,site.origin,site.rpId,id,hash(browser),now).changes===1;
  }

  list(owner: string,site: DeviceSite,now=Date.now()) {
    this.prune(owner,now);
    const rows=this.db.prepare(`SELECT id,name,state,created_at AS createdAt,expires_at AS expiresAt,changed_at AS changedAt,approver_name AS approverName
      FROM device_access_requests WHERE owner=? AND origin=? AND rp_id=? ORDER BY changed_at DESC,id LIMIT 110`)
      .all(owner,site.origin,site.rpId) as Omit<RequestRow,'approverId'|'approverGeneration'|'code'>[];
    return rows;
  }
}
