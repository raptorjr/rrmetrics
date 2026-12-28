import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db/connection';

// Persistence only. Callers must verify WebAuthn responses with a maintained
// verifier before invoking registration or login methods. Not wired into HTTP.
export const DEVICE_SESSION_MS = 24 * 60 * 60 * 1000;
export const DEVICE_CHALLENGE_MS = 5 * 60 * 1000;
const opaqueToken = () => randomBytes(32).toString('base64url');
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const validToken = (token: unknown): token is string =>
  typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

export interface DeviceSite {
  origin: string;
  rpId: string;
}
export interface VerifiedDevice extends DeviceSite {
  id: string;
  publicKey: Uint8Array;
  counter: number;
  name: string;
}
export interface StoredDevice extends VerifiedDevice {
  generation: string;
  createdAt: number;
  lastUsedAt: number | null;
}
type ChallengePurpose = 'register' | 'login';
export interface DeviceChallengeScope {
  owner: string;
  purpose: ChallengePurpose;
  origin: string;
  rpId: string;
  // A server-defined binding to the enrollment authorization/session.
  binding: string;
}

export class DeviceAuthStore {
  constructor(private readonly db: Db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS device_auth_enabled (
        owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS device_auth_credentials (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        public_key BLOB NOT NULL,
        counter INTEGER NOT NULL CHECK(counter >= 0),
        name TEXT NOT NULL,
        generation TEXT NOT NULL,
        origin TEXT NOT NULL,
        rp_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS device_auth_credentials_owner ON device_auth_credentials(owner);
      CREATE TABLE IF NOT EXISTS device_auth_sessions (
        token_digest TEXT PRIMARY KEY,
        owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        credential_id TEXT NOT NULL REFERENCES device_auth_credentials(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS device_auth_sessions_owner ON device_auth_sessions(owner);
      CREATE TABLE IF NOT EXISTS device_auth_challenges (
        ticket_digest TEXT PRIMARY KEY,
        owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL CHECK(purpose IN ('register', 'login')),
        origin TEXT NOT NULL,
        rp_id TEXT NOT NULL,
        binding TEXT NOT NULL,
        challenge TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS device_auth_challenges_owner ON device_auth_challenges(owner);
    `);
  }

  isEnabled(owner: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM device_auth_enabled WHERE owner = ?').get(owner);
  }

  // Enrollment activates authentication only after cryptographic verification.
  // The sticky marker survives even if all passkeys are revoked; recovery
  // must never silently return an installation to its unauthenticated mode.
  registerVerified(owner: string, device: VerifiedDevice, now = Date.now()): void {
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO device_auth_credentials
        (id, owner, public_key, counter, name, generation, origin, rp_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(device.id, owner, Buffer.from(device.publicKey), device.counter, device.name, opaqueToken(), device.origin, device.rpId, now);
      this.db.prepare('INSERT OR IGNORE INTO device_auth_enabled(owner) VALUES (?)').run(owner);
    })();
  }

  registerVerifiedAndIssueSession(owner: string, device: VerifiedDevice, now = Date.now(), consumeAuthorization?: () => boolean): { token: string; expiresAt: number } {
    return this.db.transaction(() => {
      if (consumeAuthorization && !consumeAuthorization()) throw new Error('Enrollment authorization expired');
      this.registerVerified(owner, device, now);
      const session = this.issueSession(owner, device.id, now);
      if (!session) throw new Error('Device session could not be issued');
      return session;
    })();
  }

  getCredential(owner: string, id: string): StoredDevice | null {
    return (this.db.prepare(`SELECT id, public_key AS publicKey, counter, name, generation, origin, rp_id AS rpId,
      created_at AS createdAt, last_used_at AS lastUsedAt
      FROM device_auth_credentials WHERE owner = ? AND id = ?`).get(owner, id) as StoredDevice | undefined) ?? null;
  }

  listCredentials(owner: string): Omit<StoredDevice, 'publicKey' | 'counter' | 'generation'>[] {
    return this.db.prepare(`SELECT id, name, origin, rp_id AS rpId, created_at AS createdAt, last_used_at AS lastUsedAt
      FROM device_auth_credentials WHERE owner = ? ORDER BY created_at, id`).all(owner) as Omit<StoredDevice, 'publicKey' | 'counter' | 'generation'>[];
  }

  // Remembers which browsers have unlocked before, so the lock screen can offer
  // the right action. It is only a hint: it never grants access. It is derived
  // from the credential, so revoking the passkey also makes the browser unknown.
  knownDeviceToken(owner: string, id: string): string | null {
    const generation = this.getCredential(owner, id)?.generation;
    return generation ? digest('known-device\0' + generation) : null;
  }

  isKnownDevice(owner: string, token: unknown, site: DeviceSite): boolean {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false;
    return this.listCredentials(owner).some(c => c.origin === site.origin && c.rpId === site.rpId &&
      this.knownDeviceToken(owner, c.id) === token);
  }

  // Compare-and-set against the counter actually used for verification.
  // Authenticators with unsupported signature counters may legitimately use 0.
  recordVerifiedLogin(owner: string, id: string, previous: number, next: number, now = Date.now()): boolean {
    if (!Number.isSafeInteger(previous) || !Number.isSafeInteger(next) || previous < 0 || next < 0 ||
        ((previous !== 0 || next !== 0) && next <= previous)) return false;
    return this.db.prepare(`UPDATE device_auth_credentials SET counter = ?, last_used_at = ?
      WHERE owner = ? AND id = ? AND counter = ?`).run(next, now, owner, id, previous).changes === 1;
  }

  revokeCredential(owner: string, id: string): boolean {
    return this.db.transaction(() => {
      // Explicit deletion also works when a test/embedding connection does
      // not enable SQLite foreign-key cascades.
      this.db.prepare('DELETE FROM device_auth_sessions WHERE owner = ? AND credential_id = ?').run(owner, id);
      return this.db.prepare('DELETE FROM device_auth_credentials WHERE owner = ? AND id = ?').run(owner, id).changes === 1;
    })();
  }

  issueSession(owner: string, id: string, now = Date.now()): { token: string; expiresAt: number } | null {
    return this.db.transaction(() => {
      if (!this.getCredential(owner, id) || !this.isEnabled(owner)) return null;
      const token = opaqueToken(), expiresAt = now + DEVICE_SESSION_MS;
      this.db.prepare('DELETE FROM device_auth_sessions WHERE owner = ? AND expires_at <= ?').run(owner, now);
      this.db.prepare('INSERT INTO device_auth_sessions VALUES (?, ?, ?, ?)').run(digest(token), owner, id, expiresAt);
      return { token, expiresAt };
    })();
  }

  readSession(owner: string, token: unknown, site: DeviceSite, now = Date.now()): { credentialId: string; expiresAt: number } | null {
    if (!validToken(token)) return null;
    return (this.db.prepare(`SELECT s.credential_id AS credentialId, s.expires_at AS expiresAt
      FROM device_auth_sessions s JOIN device_auth_credentials c
        ON c.id = s.credential_id AND c.owner = s.owner
      WHERE s.owner = ? AND s.token_digest = ? AND s.expires_at > ? AND c.origin = ? AND c.rp_id = ?`)
      .get(owner, digest(token), now, site.origin, site.rpId) as { credentialId: string; expiresAt: number } | undefined) ?? null;
  }

  revokeSession(owner: string, token: unknown): void {
    if (validToken(token)) this.db.prepare('DELETE FROM device_auth_sessions WHERE owner = ? AND token_digest = ?').run(owner, digest(token));
  }

  issueChallenge(scope: DeviceChallengeScope, now = Date.now()): { ticket: string; challenge: string } | null {
    return this.db.transaction(() => {
      this.db.prepare('DELETE FROM device_auth_challenges WHERE owner = ? AND expires_at <= ?').run(scope.owner, now);
      const count = this.db.prepare('SELECT COUNT(*) AS n FROM device_auth_challenges WHERE owner = ?').get(scope.owner) as { n: number };
      if (count.n >= 20) return null;
      const ticket = opaqueToken(), challenge = opaqueToken();
      this.db.prepare('INSERT INTO device_auth_challenges VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(digest(ticket), scope.owner, scope.purpose, scope.origin, scope.rpId, scope.binding, challenge, now + DEVICE_CHALLENGE_MS);
      return { ticket, challenge };
    })();
  }

  // Consume exactly once, before asynchronous verification. A mismatched
  // scope does not reveal or consume someone else's challenge.
  consumeChallenge(scope: DeviceChallengeScope, ticket: unknown, now = Date.now()): string | null {
    if (!validToken(ticket)) return null;
    return this.db.transaction(() => {
      const row = this.db.prepare(`SELECT challenge FROM device_auth_challenges
        WHERE ticket_digest = ? AND owner = ? AND purpose = ? AND origin = ? AND rp_id = ?
        AND binding = ? AND expires_at > ?`).get(digest(ticket), scope.owner, scope.purpose,
          scope.origin, scope.rpId, scope.binding, now) as { challenge: string } | undefined;
      if (!row) return null;
      this.db.prepare('DELETE FROM device_auth_challenges WHERE ticket_digest = ?').run(digest(ticket));
      return row.challenge;
    })();
  }
}
