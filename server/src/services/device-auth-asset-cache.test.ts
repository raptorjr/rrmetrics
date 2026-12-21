import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { Hono } from 'hono';
import { createDeviceGate, deviceStore, DEVICE_COOKIE } from '../middleware/device-auth';
import { staticAssets, assetVersion, IMMUTABLE } from '../middleware/static-assets';
import type { Env, AuthContext } from '../bindings';

const site = { origin: 'https://rr.example', rpId: 'rr.example' }, owner = 'fixture-owner';
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-gate-assets-'));
  fs.mkdirSync(path.join(root, 'assets'));
  fs.writeFileSync(path.join(root, 'assets', 'appBundle.js'), 'console.log("app");'.repeat(100));
  fs.writeFileSync(path.join(root, 'assets', 'app.css'), 'body{}'.repeat(100));
  const db = new Database(':memory:');
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('fixture-owner'); CREATE TABLE display_preferences(user_id TEXT PRIMARY KEY,settings_json TEXT NOT NULL,updated_at TEXT NOT NULL)");
  const app = new Hono<{ Bindings: Env; Variables: AuthContext }>();
  app.use('*', async (c, next) => { c.set('db', db); c.set('user', { id: owner, email: 'fixture@example.com' }); await next(); });
  app.use('*', createDeviceGate(() => site));
  app.use('/assets/*', staticAssets(root));
  // A handler trying to look like a cacheable asset must not get through.
  app.get('/assets/fake.js', c => c.text('x', 200, { 'Cache-Control': IMMUTABLE }));
  app.get('/api/private', c => c.json({ private: true }, 200, { 'Cache-Control': IMMUTABLE }));
  const session = deviceStore(db).registerVerifiedAndIssueSession(owner, { id: 'd', name: 'Test', publicKey: Uint8Array.of(1), counter: 0, ...site });
  const get = (route: string, cookie = true) => app.request(site.origin + route, { headers: { Host: site.rpId, Origin: site.origin, 'Sec-Fetch-Site': 'same-origin', ...(cookie ? { Cookie: DEVICE_COOKIE + '=' + session.token } : {}) } });
  return { root, get };
}
test('with device access on, only the exact versioned bundle and stylesheet stay cacheable', async () => {
  const f = fixture();
  for (const file of ['/assets/appBundle.js', '/assets/app.css']) {
    const v = await assetVersion(file, f.root);
    const pinned = await f.get(file + '?v=' + v);
    assert.equal(pinned.status, 200, file);
    assert.equal(pinned.headers.get('Cache-Control'), IMMUTABLE, file);
    assert.equal(pinned.headers.get('Pragma'), null);
    assert.equal(pinned.headers.get('Referrer-Policy'), 'no-referrer');
    for (const other of [file, file + '?v=0000000000000000'])
      assert.match((await f.get(other)).headers.get('Cache-Control') ?? '', /no-store/, other);
  }
});
test('a device session is still required, and nothing else becomes cacheable', async () => {
  const f = fixture();
  const v = await assetVersion('/assets/appBundle.js', f.root);
  const denied = await f.get('/assets/appBundle.js?v=' + v, false);
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get('Cache-Control') ?? '', /no-store/);
  for (const route of ['/assets/fake.js', '/api/private']) {
    const res = await f.get(route);
    assert.equal(res.status, 200, route);
    assert.match(res.headers.get('Cache-Control') ?? '', /no-store/, route);
  }
  const notModified = await f.get('/assets/appBundle.js');
  assert.match(notModified.headers.get('Cache-Control') ?? '', /no-store/);
});
