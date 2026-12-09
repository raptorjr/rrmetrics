import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { DeviceAuthStore, DEVICE_SESSION_MS, DEVICE_CHALLENGE_MS, type DeviceChallengeScope } from './device-auth-store';

function fixture() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'), ('other')");
  const store = new DeviceAuthStore(db);
  const device = { id: 'credential', publicKey: Uint8Array.from([1, 2, 3]), counter: 0, name: 'Desktop', origin: 'https://rr.example', rpId: 'rr.example' };
  return { db, store, device };
}

test('first verified registration activates sticky auth without changing profiles', () => {
  const { db, store, device } = fixture();
  try {
    assert.equal(store.isEnabled('owner'), false);
    assert.throws(() => store.registerVerified('missing', device));
    assert.equal(store.isEnabled('owner'), false);
    store.registerVerified('owner', device, 100);
    assert.equal(store.isEnabled('owner'), true);
    assert.equal(store.isEnabled('other'), false);
    assert.equal(store.getCredential('other', device.id), null);
    assert.deepEqual(store.listCredentials('owner'), [{ id: 'credential', name: 'Desktop', origin: device.origin, rpId: device.rpId, createdAt: 100, lastUsedAt: null }]);
    assert.throws(() => store.registerVerified('other', device));
    assert.equal(store.isEnabled('other'), false);
    assert.equal(store.revokeCredential('other', device.id), false);
    assert.equal(store.revokeCredential('owner', device.id), true);
    assert.equal(new DeviceAuthStore(db).isEnabled('owner'), true);
    assert.deepEqual(store.listCredentials('owner'), []);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM profiles').get() as { n: number }).n, 2);
  } finally { db.close(); }
});

test('session is opaque, hashed, owner-bound, fixed expiry and revocable per credential', () => {
  const { db, store, device } = fixture();
  try {
    assert.equal(store.issueSession('owner', device.id), null);
    store.registerVerified('owner', device);
    store.registerVerified('owner', { ...device, id: 'phone', name: 'Phone' });
    const now = 1000, a = store.issueSession('owner', device.id, now)!, b = store.issueSession('owner', 'phone', now)!;
    assert.ok(a && b && a.token !== b.token);
    assert.equal(a.expiresAt, now + DEVICE_SESSION_MS);
    assert.deepEqual(store.readSession('owner', a.token, device, now), { credentialId: device.id, expiresAt: a.expiresAt });
    assert.equal(store.readSession('other', a.token, device, now), null);
    assert.equal(store.readSession('owner', a.token, { ...device, origin: 'https://rr.example:8443' }, now), null);
    assert.equal(store.readSession('owner', a.token, { ...device, rpId: 'other.example' }, now), null);
    assert.equal(store.readSession('owner', a.token, device, a.expiresAt), null);
    assert.equal(store.readSession('owner', a.token + 'x', device, now), null);
    assert.equal(db.prepare('SELECT 1 FROM device_auth_sessions WHERE token_digest = ?').get(a.token), undefined);
    store.revokeSession('other', a.token);
    assert.ok(store.readSession('owner', a.token, device, now));
    store.revokeCredential('owner', device.id);
    assert.equal(store.readSession('owner', a.token, device, now), null);
    assert.ok(store.readSession('owner', b.token, device, now));
    store.revokeSession('owner', b.token);
    assert.equal(store.readSession('owner', b.token, device, now), null);
  } finally { db.close(); }
});

test('challenge scope, one-time consumption, expiry and outstanding cap', () => {
  const { db, store } = fixture();
  try {
    const scope: DeviceChallengeScope = { owner: 'owner', purpose: 'register', origin: 'https://rr.example', rpId: 'rr.example', binding: 'authorized-enrollment' };
    const now = 500, first = store.issueChallenge(scope, now)!;
    assert.ok(first.ticket !== first.challenge);
    for (const mismatch of [{ owner: 'other' }, { purpose: 'login' as const }, { origin: 'https://other.example' }, { rpId: 'other.example' }, { binding: 'different' }]) {
      assert.equal(store.consumeChallenge({ ...scope, ...mismatch }, first.ticket, now), null);
    }
    assert.equal(store.consumeChallenge(scope, first.ticket, now), first.challenge);
    assert.equal(store.consumeChallenge(scope, first.ticket, now), null);
    const expired = store.issueChallenge(scope, now)!;
    assert.equal(store.consumeChallenge(scope, expired.ticket, now + DEVICE_CHALLENGE_MS), null);
    for (let i = 0; i < 20; i++) assert.ok(store.issueChallenge(scope, now + DEVICE_CHALLENGE_MS));
    assert.equal(store.issueChallenge(scope, now + DEVICE_CHALLENGE_MS), null);
    assert.ok(store.issueChallenge(scope, now + 2 * DEVICE_CHALLENGE_MS));
  } finally { db.close(); }
});

test('verified login counter advances atomically and supports zero-counter authenticators', () => {
  const { db, store, device } = fixture();
  try {
    store.registerVerified('owner', device);
    assert.equal(store.recordVerifiedLogin('owner', device.id, 0, 0, 10), true);
    assert.equal(store.recordVerifiedLogin('owner', device.id, 0, 3, 20), true);
    assert.equal(store.recordVerifiedLogin('owner', device.id, 0, 4, 30), false);
    assert.equal(store.recordVerifiedLogin('owner', device.id, 3, 3, 30), false);
    assert.equal(store.recordVerifiedLogin('owner', device.id, 3, 0, 30), false);
    assert.equal(store.recordVerifiedLogin('other', device.id, 3, 4, 30), false);
    assert.equal(store.getCredential('owner', device.id)?.lastUsedAt, 20);
    assert.equal(store.recordVerifiedLogin('owner', device.id, 3, 4, 40), true);
    assert.equal(store.getCredential('owner', device.id)?.counter, 4);
  } finally { db.close(); }
});

test('first registration and session issuance are atomic; re-enrollment has a new generation', () => {
  const { db, store, device } = fixture();
  try {
    db.exec("CREATE TRIGGER reject_session BEFORE INSERT ON device_auth_sessions BEGIN SELECT RAISE(ABORT, 'fixture'); END");
    assert.throws(() => store.registerVerifiedAndIssueSession('owner', device, 100));
    assert.equal(store.isEnabled('owner'), false);
    assert.equal(store.getCredential('owner', device.id), null);
    db.exec('DROP TRIGGER reject_session');
    const first = store.registerVerifiedAndIssueSession('owner', device, 100);
    const generation = store.getCredential('owner', device.id)?.generation;
    assert.ok(generation && store.readSession('owner', first.token, device, 100));
    store.revokeCredential('owner', device.id);
    store.registerVerifiedAndIssueSession('owner', device, 100);
    assert.notEqual(store.getCredential('owner', device.id)?.generation, generation);
    assert.equal(store.readSession('owner', first.token, device, 100), null);
  } finally { db.close(); }
});
