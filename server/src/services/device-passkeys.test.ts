import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import Database from 'better-sqlite3';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { DeviceAuthStore } from './device-auth-store';
import { DevicePasskeys, matchesDeviceOrigin, parseDeviceSite } from './device-passkeys';

const site = { origin: 'https://rr.example', rpId: 'rr.example' };
const binding = 'server-derived-enrollment-binding';
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest();
const encode = (value: Buffer) => value.toString('base64url');

// Minimal CBOR encoding solely for test fixtures, not production verification.
function cborHead(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  throw new Error('Fixture value too large');
}
type Cbor = number | string | Buffer | Map<Cbor, Cbor>;
function cbor(value: Cbor): Buffer {
  if (typeof value === 'number') return cborHead(value < 0 ? 1 : 0, value < 0 ? -1 - value : value);
  if (typeof value === 'string') {
    const bytes = Buffer.from(value); return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value)) return Buffer.concat([cborHead(2, value.length), value]);
  return Buffer.concat([cborHead(5, value.size), ...Array.from(value, ([k, v]) => Buffer.concat([cbor(k), cbor(v)]))]);
}
function fixture() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'), ('other')");
  const store = new DeviceAuthStore(db), passkeys = new DevicePasskeys(store, site);
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const id = randomBytes(32), id64 = encode(id);
  const cose = cbor(new Map<Cbor, Cbor>([[1, 2], [3, -7], [-1, 1],
    [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
  const authData = (flags: number, counter: number, rpId = site.rpId) => {
    const n = Buffer.alloc(4); n.writeUInt32BE(counter);
    return Buffer.concat([sha(rpId), Buffer.from([flags]), n]);
  };
  const clientData = (type: string, challenge: string, origin: string, crossOrigin = false) =>
    Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin }));
  function registration(challenge: string, { origin = site.origin, rpId = site.rpId, flags = 0x45, crossOrigin = false } = {}): RegistrationResponseJSON {
    const len = Buffer.alloc(2); len.writeUInt16BE(id.length);
    const data = Buffer.concat([authData(flags, 0, rpId), Buffer.alloc(16), len, id, cose]);
    const attestation = cbor(new Map<Cbor, Cbor>([['fmt', 'none'], ['attStmt', new Map()], ['authData', data]]));
    return { id: id64, rawId: id64, type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: encode(clientData('webauthn.create', challenge, origin, crossOrigin)), attestationObject: encode(attestation) } };
  }
  function assertion(challenge: string, counter: number, { origin = site.origin, rpId = site.rpId, flags = 0x05, badSignature = false, userHandle, crossOrigin = false }: { origin?: string; rpId?: string; flags?: number; badSignature?: boolean; userHandle?: string; crossOrigin?: boolean } = {}): AuthenticationResponseJSON {
    const client = clientData('webauthn.get', challenge, origin, crossOrigin), data = authData(flags, counter, rpId);
    const signature = badSignature ? randomBytes(64) : sign('sha256', Buffer.concat([data, sha(client)]), privateKey);
    return { id: id64, rawId: id64, type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: encode(client), authenticatorData: encode(data), signature: encode(signature), userHandle } };
  }
  return { db, store, passkeys, registration, assertion, id64 };
}

test('passkey site requires a fixed HTTPS DNS origin and same-origin request', () => {
  assert.deepEqual(parseDeviceSite('https://rr.example/'), site);
  assert.deepEqual(parseDeviceSite('https://rr.example:8443'), { origin: 'https://rr.example:8443', rpId: 'rr.example' });
  for (const value of ['http://rr.example', 'https://192.168.1.2', 'https://rr.example/path', 'https://rr.example?q=1', 'https://evil@rr.example', 'https://*.example', 'https://rr.example.']) assert.equal(parseDeviceSite(value), null);
  assert.equal(matchesDeviceOrigin(site, site.origin, site.rpId, 'same-origin'), true);
  assert.equal(matchesDeviceOrigin(site, site.origin, site.rpId, 'same-site'), false);
  assert.equal(matchesDeviceOrigin(site, site.origin, 'evil.example', 'same-origin'), false);
});

test('real verifier enrolls synthetic ES256 credential and checks signed assertion, owner, challenge and revocation', async () => {
  const { db, store, passkeys, registration, assertion, id64 } = fixture();
  try {
    assert.equal(await passkeys.beginRegistration('owner', binding, () => false), null);
    const enrollment = await passkeys.beginRegistration('owner', binding, () => true);
    assert.ok(enrollment);
    assert.equal(enrollment.options.authenticatorSelection?.userVerification, 'required');
    assert.equal(store.isEnabled('owner'), false);
    const response = registration(enrollment.options.challenge);
    assert.equal(await passkeys.finishRegistration('other', binding, enrollment.ticket, 'Desktop', response, () => true), null);
    assert.equal(await passkeys.finishRegistration('owner', 'wrong-binding', enrollment.ticket, 'Desktop', response, () => true), null);
    const session = await passkeys.finishRegistration('owner', binding, enrollment.ticket, 'Desktop', response, () => true);
    assert.ok(session);
    assert.equal(store.isEnabled('owner'), true);
    assert.equal(store.readSession('owner', session.token, site)?.credentialId, id64);
    assert.equal(await passkeys.finishRegistration('owner', binding, enrollment.ticket, 'Desktop', response, () => true), null);
    assert.equal(await passkeys.beginLogin('other', 'login'), null);
    const login = await passkeys.beginLogin('owner', 'login');
    assert.ok(login);
    assert.equal(login.options.userVerification, 'required');
    assert.deepEqual(login.options.allowCredentials?.map(c => c.id), [id64]);
    const verified = await passkeys.finishLogin('owner', 'login', login.ticket, assertion(login.options.challenge, 1));
    assert.ok(verified);
    assert.equal(store.getCredential('owner', id64)?.counter, 1);
    assert.equal(await passkeys.finishLogin('owner', 'login', login.ticket, assertion(login.options.challenge, 2)), null);
    const wrongSite = new DevicePasskeys(store, { origin: 'https://rr.example:8443', rpId: site.rpId });
    assert.equal(await wrongSite.beginLogin('owner', 'login'), null);
    store.revokeCredential('owner', id64);
    assert.equal(store.readSession('owner', session.token, site), null);
    assert.equal(store.readSession('owner', verified.token, site), null);
    assert.equal(store.isEnabled('owner'), true);
  } finally { db.close(); }
});

test('invalid enrollment cannot activate authentication and authorization is rechecked after verification', async () => {
  const { db, store, passkeys, registration } = fixture();
  try {
    for (const options of [{ origin: 'https://evil.example' }, { rpId: 'evil.example' }, { flags: 0x41 }, { crossOrigin: true }]) {
      const pending = await passkeys.beginRegistration('owner', binding, () => true);
      assert.ok(pending);
      assert.equal(await passkeys.finishRegistration('owner', binding, pending.ticket, 'Desktop', registration(pending.options.challenge, options), () => true), null);
      assert.equal(store.isEnabled('owner'), false);
    }
    const pending = await passkeys.beginRegistration('owner', binding, () => true);
    assert.ok(pending);
    let checks = 0;
    assert.equal(await passkeys.finishRegistration('owner', binding, pending.ticket, 'Desktop', registration(pending.options.challenge), () => ++checks === 1), null);
    assert.equal(store.isEnabled('owner'), false);
    assert.equal(store.listCredentials('owner').length, 0);
  } finally { db.close(); }
});

test('wrong origin, RP, missing verification, signature or handle never mints a session', async () => {
  const { db, store, passkeys, registration, assertion, id64 } = fixture();
  try {
    const pending = await passkeys.beginRegistration('owner', binding, () => true);
    assert.ok(pending);
    assert.ok(await passkeys.finishRegistration('owner', binding, pending.ticket, 'Desktop', registration(pending.options.challenge), () => true));
    for (const options of [{ origin: 'https://evil.example' }, { rpId: 'evil.example' }, { flags: 0x01 }, { badSignature: true }, { userHandle: 'wrong' }, { crossOrigin: true }]) {
      const login = await passkeys.beginLogin('owner', 'login');
      assert.ok(login);
      assert.equal(await passkeys.finishLogin('owner', 'login', login.ticket, assertion(login.options.challenge, 1, options)), null);
      assert.equal(store.getCredential('owner', id64)?.counter, 0);
    }
    const login = await passkeys.beginLogin('owner', 'login');
    assert.ok(login);
    assert.equal(await passkeys.finishLogin('owner', 'login', login.ticket, assertion('wrong-challenge', 1)), null);
    assert.equal(store.getCredential('owner', id64)?.counter, 0);
  } finally { db.close(); }
});
