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
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('fixture-owner'); CREATE TABLE display_preferences(user_id TEXT PRIMARY KEY,settings_json TEXT NOT NULL,updated_at TEXT NOT NULL)");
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

test('locked browser can only see its own request; approval requires current authenticated session and valid assertion',async()=>{
 const f=fixture();
 try{
  const post=(path:string,body:unknown={},cookie?:string)=>f.request('/api/device/'+path,{method:'POST',body,cookie});
  assert.equal((await post('request/create',{name:'New'})).status,409);
  const s=f.register(),admin=f.cookieFor(s.token);
  const response=await post('request/create',{name:'New'});
  assert.equal(response.status,200);
  const browser=response.headers.get('Set-Cookie')!.split(';')[0];
  assert.match(browser,/^__Host-rr_device_request=/);
  const data=await response.json() as {request:{id:string;code:string}};
  const {id,code}=data.request;
  const hidden=await (await post('status')).json() as {ownRequest:unknown;accessRequests:unknown[]};
  assert.equal(hidden.ownRequest,null);assert.equal(hidden.accessRequests.length,0);
  const own=await (await post('status',{},browser)).json() as {ownRequest:{id:string};accessRequests:unknown[]};
  assert.equal(own.ownRequest.id,id);assert.equal(own.accessRequests.length,0);
  const review=await (await post('status',{},admin)).json() as {accessRequests:Record<string,unknown>[]};
  assert.equal(review.accessRequests[0].id,id);assert.equal('code' in review.accessRequests[0],false);
  assert.equal((await post('request/approve/options',{id,code},browser)).status,401);
  assert.equal((await post('request/enroll/options',{},browser)).status,403);
  assert.equal((await post('request/approve/options',{id,code:'xxxxxx'},admin)).status,409);
  const options=await post('request/approve/options',{id,code},admin);
  assert.equal(options.status,200);
  const pending=await options.json() as {ticket:string;options:{allowCredentials:{id:string}[]}};
  assert.deepEqual(pending.options.allowCredentials.map(c=>c.id),['fixture-device']);
  assert.equal((await post('request/approve/verify',{id,code,ticket:pending.ticket,response:{}},admin)).status,403);
  assert.equal((await post('request/enroll/options',{},browser)).status,403);
  assert.equal((await f.request('/api/private',{cookie:browser})).status,401);
  assert.equal((await post('request/deny',{id},admin)).status,200);
  assert.equal((await post('request/approve/options',{id,code},admin)).status,409);
  assert.equal((await post('request/cancel',{},browser)).status,200);
 }finally{f.db.close();}
});

test('display preferences are read only with an authenticated session',async()=>{
 const f=fixture();
 try{
  const settings={dateFormat:'dmy-dot',timeFormat:'24h',timeZone:'Europe/Oslo'};
  f.db.prepare('INSERT INTO display_preferences VALUES (?,?,?)').run(owner,JSON.stringify(settings),new Date().toISOString());
  const session=f.register();
  const locked=await (await f.request('/api/device/status',{method:'POST'})).json() as {displayPreferences:unknown};
  assert.equal(locked.displayPreferences,null);
  const unlocked=await (await f.request('/api/device/status',{method:'POST',cookie:f.cookieFor(session.token)})).json() as {displayPreferences:unknown};
  // A row saved before developerTools existed stays valid and reads as off.
  assert.deepEqual(unlocked.displayPreferences,{...settings,developerTools:false,streamVerifiedSince:null});
 }finally{f.db.close();}
});

test('the lock screen remembers a browser until its passkey is revoked; the marker grants nothing',async()=>{
 const f=fixture();
 try{
  const post=(path:string,body:unknown={},cookie?:string)=>f.request('/api/device/'+path,{method:'POST',body,cookie});
  const status=async(cookie?:string)=>{const r=await post('status',{},cookie);return {set:r.headers.get('Set-Cookie'),data:await r.json() as {knownDevice:boolean;hasPasskeys:boolean;authenticated:boolean}};};
  const session=f.register(),cookie=f.cookieFor(session.token);
  const unknown=await status();
  assert.deepEqual([unknown.data.knownDevice,unknown.data.hasPasskeys,unknown.set],[false,true,null]);
  // An already unlocked browser is marked by its next status check, once.
  const marked=await status(cookie);
  assert.match(marked.set!,/^__Host-rr_device_known=[a-f0-9]{64};.*HttpOnly.*Secure.*SameSite=Strict/);
  const known=marked.set!.split(';')[0];
  assert.equal((await status(cookie+'; '+known)).set,null);
  // Locking keeps it, but it opens nothing.
  const logout=await post('logout',{},cookie+'; '+known);
  assert.doesNotMatch(logout.headers.get('Set-Cookie')??'',/rr_device_known/);
  assert.deepEqual([(await status(known)).data.knownDevice,(await status(known)).data.authenticated],[true,false]);
  assert.equal((await f.request('/api/private',{cookie:known})).status,401);
  assert.equal((await status('__Host-rr_device_known='+'0'.repeat(64))).data.knownDevice,false);
  f.register('second');f.store.revokeCredential(owner,'fixture-device');
  assert.deepEqual([(await status(known)).data.knownDevice,(await status(known)).data.hasPasskeys],[false,true]);
  f.store.revokeCredential(owner,'second');
  assert.equal((await status(known)).data.hasPasskeys,false);
 }finally{f.db.close();}
});
