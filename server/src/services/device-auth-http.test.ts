import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { Hono } from 'hono';
import { createHash } from 'node:crypto';
import { createDeviceGate, deviceStore, DEVICE_COOKIE, DEVICE_BOOTSTRAP_COOKIE } from '../middleware/device-auth';
import { createDeviceRoutes } from '../routes/device-auth';
import { createScheduledProjectXSyncRequest } from './scheduled-projectx-request';
import { issueTrustedLiveSession, issueTradingLiveSession } from './live-access';
import type { Env, AuthContext } from '../bindings';

const site = { origin: 'https://rr.example', rpId: 'rr.example' };
const key = 'a'.repeat(64), digest = createHash('sha256').update(key).digest('hex');
const owner = 'fixture-owner';
function fixture() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('fixture-owner')");
  const app = new Hono<{ Bindings: Env; Variables: AuthContext }>();
  let configured: typeof site | null = site, currentDigest: string | null = digest;
  app.use('*', async (c, next) => { c.set('db', db); c.set('user', { id: owner, email: 'fixture@example.com' }); await next(); });
  app.use('*', createDeviceGate(() => configured));
  app.route('/', createDeviceRoutes(() => configured, () => currentDigest));
  app.get('/api/health', c => c.json({ ok: true }));
  app.get('/api/private', c => c.json({ private: true }));
  app.get('/uploads/:name', c => c.text('private fixture', 200, { 'Cache-Control': 'public, max-age=31536000, immutable' }));
  app.get('/trades', c => c.text('journal'));
  app.get('/device-access', c => c.text('login page'));
  app.get('/assets/deviceAccessBundle.js', c => c.text('public bootstrap'));
  app.get('/assets/appBundle.js', c => c.text('private app'));
  app.get('/api/tradovate/callback', c => c.text('oauth fixture'));
  app.post('/api/projectx/sync', c => c.json({ synced: true }));
  app.post('/api/private', c => c.json({ changed: true }));
  const store = deviceStore(db);
  const register = (id = 'fixture-device') => store.registerVerifiedAndIssueSession(owner, {
    id, name: 'Test passkey', publicKey: Uint8Array.of(1), counter: 0, ...site,
  });
  const request = (route: string, {method = 'GET', cookie, body, headers = {}}: {
    method?: string; cookie?: string; body?: unknown; headers?: Record<string, string>;
  } = {}) => app.request(site.origin + route, {
    method, headers: { Host: site.rpId, Origin: site.origin, 'Sec-Fetch-Site': 'same-origin',
      ...(cookie ? { Cookie: cookie } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
  });
  const cookieFor = (token: string) => DEVICE_COOKIE + '=' + token;
  return { db, app, store, register, request, cookieFor, setSite: (next: typeof site | null) => { configured = next; },
    setDigest: (next: string | null) => { currentDigest = next; } };
}
test('mandatory gate activates only after verified enrollment; never falls back after revocation', async () => {
  const f = fixture();
  try {
    assert.equal((await f.request('/api/private')).status, 200);
    assert.equal((await f.request('/trades')).status, 200);
    const session = f.register(), cookie = f.cookieFor(session.token);
    for (const path of ['/api/private', '/uploads/fixture.png', '/assets/appBundle.js', '/api/tradovate/callback']) {
      const denied = await f.request(path);
      assert.equal(denied.status, 401, path);
      assert.match(denied.headers.get('Cache-Control') ?? '', /no-store/);
      assert.equal(denied.headers.get('X-RR-Device-Auth'), 'required');
      assert.equal((await f.request(path, { cookie })).status, 200, path);
    }
    const page = await f.request('/trades');
    assert.equal(page.status, 303);
    assert.equal(page.headers.get('Location'), '/device-access');
    assert.equal((await f.request('/device-access')).status, 200);
    assert.equal((await f.request('/assets/deviceAccessBundle.js')).status, 200);
    assert.equal((await f.request('/api/health')).status, 200);
    const img = await f.request('/uploads/fixture.png', { cookie });
    assert.match(img.headers.get('Cache-Control') ?? '', /no-store/);
    const legacy = 'rr_live_trusted=' + issueTrustedLiveSession(digest, owner) + '; rr_live_trading_v1=' + issueTradingLiveSession(digest, owner);
    assert.equal((await f.request('/api/private', { cookie: legacy, headers: { 'X-RR-Live-Key': key } })).status, 401);
    assert.equal((await f.request('/api/private', { cookie, method: 'POST' })).status, 200);
    for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'same-site' }, { Host: 'evil.example' }] as Record<string, string>[])
      assert.equal((await f.request('/api/private', { cookie, method: 'POST', headers })).status, 403);
    assert.equal((await f.request('/api/private', { cookie, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await f.request('/api/tradovate/callback', { cookie, headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate' } })).status, 200);
    f.setSite(null);
    assert.equal((await f.request('/api/private', { cookie })).status, 403);
    f.setSite(site);
    const revoked = await f.request('/api/device/revoke', { cookie, method: 'POST', body: { id: 'fixture-device' } });
    assert.equal(revoked.status, 200);
    assert.equal((await revoked.json() as { signedOut: boolean }).signedOut, true);
    assert.equal(f.store.isEnabled(owner), true);
    assert.equal((await f.request('/api/private', { cookie })).status, 401);
    assert.equal((await f.request('/api/device/login/options', { method: 'POST' })).status, 403);
    // Recovery begins with the administrator key, even without an active session.
    const pending = await f.request('/api/device/register/options', { method: 'POST', body: { key } });
    assert.equal(pending.status, 200);
    assert.equal(f.store.listCredentials(owner).length, 0);
  } finally { f.db.close(); }
});
test('only original in-process scheduled ProjectX request can pass active gate', async () => {
  const f = fixture();
  try {
    f.register();
    const original = createScheduledProjectXSyncRequest('fixture');
    assert.equal((await f.app.fetch(original.clone())).status, 403);
    assert.equal((await f.app.fetch(original)).status, 200);
    assert.equal((await f.app.fetch(original)).status, 403);
    assert.equal((await f.request('/api/projectx/sync', { method: 'POST', headers: { 'X-RR-Internal': 'true' } })).status, 401);
  } finally { f.db.close(); }
});
test('device bootstrap is strict same-origin, key-gated, bounded and bound to its browser nonce', async () => {
  const f = fixture();
  try {
    assert.equal((await f.request('/api/device/register/options', { method: 'POST', body: { key: 'wrong' } })).status, 403);
    assert.equal((await f.request('/api/device/register/options', { method: 'POST', body: { key }, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await f.request('/api/device/register/options', { method: 'POST', body: { key }, headers: { 'Content-Type': 'text/plain' } })).status, 415);
    const pending = await f.request('/api/device/register/options', { method: 'POST', body: { key } });
    assert.equal(pending.status, 200);
    const data = await pending.json() as { ticket: string };
    const set = pending.headers.get('Set-Cookie') ?? '';
    assert.match(set, new RegExp(DEVICE_BOOTSTRAP_COOKIE + '='));
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(set.includes(part), part);
    const nonce = set.split(';')[0];
    assert.equal((await f.request('/api/device/register/verify', { method: 'POST', body: { key, ticket: data.ticket, name: 'Test' } })).status, 403);
    assert.equal((await f.request('/api/device/register/verify', { method: 'POST', cookie: nonce, body: { key, ticket: data.ticket, name: 'Test', response: {} } })).status, 403);
    assert.equal(f.store.isEnabled(owner), false);
    f.setDigest(null);
    assert.equal((await f.request('/api/device/register/options', { method: 'POST', body: { key } })).status, 403);
    assert.equal((await f.request('/api/device/register/options', { method: 'POST', body: { key: 'x'.repeat(70_000) } })).status, 413);
    assert.equal((await f.request('/api/private')).status, 200);
  } finally { f.db.close(); }
});
test('logout revokes the opaque session and does not affect a second credential', async () => {
  const f = fixture();
  try {
    const a = f.register(), b = f.register('other-device'), cookie = f.cookieFor(a.token);
    const status = await f.request('/api/device/status', { method: 'POST', cookie });
    const data = await status.json() as { authenticated: boolean; currentCredential: string; devices: Record<string, unknown>[] };
    assert.equal(data.authenticated, true);
    assert.equal(data.devices.length, 2);
    assert.equal(data.currentCredential, 'fixture-device');
    assert.equal('publicKey' in data.devices[0], false);
    assert.equal('generation' in data.devices[0], false);
    assert.equal((await f.request('/api/device/logout', { method: 'POST', cookie })).status, 200);
    assert.equal((await f.request('/api/private', { cookie })).status, 401);
    assert.equal((await f.request('/api/private', { cookie: f.cookieFor(b.token) })).status, 200);
  } finally { f.db.close(); }
});
