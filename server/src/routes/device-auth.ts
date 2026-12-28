import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { createHash, randomBytes } from 'node:crypto';
import { bodyLimit } from 'hono/body-limit';
import { DevicePasskeys, matchesDeviceOrigin } from '../services/device-passkeys';
import { DEVICE_CHALLENGE_MS, DEVICE_SESSION_MS, type DeviceSite } from '../services/device-auth-store';
import { configuredDeviceSite, deviceStore, DEVICE_COOKIE, DEVICE_BOOTSTRAP_COOKIE, readDeviceSession } from '../middleware/device-auth';
import { DeviceAccessRequests, ACCESS_REQUEST_MS } from '../services/device-access-requests';
import { readLiveAccessDigest, verifyLiveAccess } from '../services/live-access';
import { readDisplayPreferences } from '../db/display-preferences';
import type { Env, AuthContext } from '../bindings';

type AppEnv = { Bindings: Env; Variables: AuthContext };
const cookieOpts = { httpOnly: true, secure: true, sameSite: 'Lax' as const, path: '/' };
const bootstrapOpts = { ...cookieOpts, sameSite: 'Strict' as const };
const REQUEST_COOKIE = '__Host-rr_device_request';
export const KNOWN_DEVICE_COOKIE = '__Host-rr_device_known';
// Browsers cap cookie lifetime at 400 days; every unlock renews it. Locking
// keeps it, because a locked browser is still a known one.
const KNOWN_DEVICE_SECONDS = 400 * 24 * 60 * 60;
function rememberDevice(c: Context<AppEnv>, credentialId: string | undefined, renew = true) {
  const token = credentialId ? deviceStore(c.get('db')).knownDeviceToken(c.get('user').id, credentialId) : null;
  if (token && (renew || getCookie(c, KNOWN_DEVICE_COOKIE) !== token))
    setCookie(c, KNOWN_DEVICE_COOKIE, token, { ...bootstrapOpts, maxAge: KNOWN_DEVICE_SECONDS });
}
const requestStores = new WeakMap<object, DeviceAccessRequests>();
function accessRequests(db: AuthContext['db']) {
  let requests = requestStores.get(db);
  if (!requests) { requests = new DeviceAccessRequests(db); requestStores.set(db, requests); }
  return requests;
}
const tokenValid = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

// Factory injection is for isolated tests. The production instance always
// reads the configured origin and existing server-held administrator digest.
export function createDeviceRoutes(siteForRequest: () => DeviceSite | null = configuredDeviceSite,
  digestForRequest: () => string | null = readLiveAccessDigest) {
  const app = new Hono<AppEnv>();
  const attempts = new Map<string, number[]>();
  const admit = (key: string, max: number, now = Date.now()) => {
    const recent = (attempts.get(key) ?? []).filter(t => t > now - 60_000);
    if (recent.length >= max) return false;
    recent.push(now); attempts.set(key, recent); return true;
  };
  app.use('/api/device/*', async (c, next) => {
    c.header('Cache-Control', 'no-store, private, max-age=0');
    c.header('Pragma', 'no-cache');
    c.header('Referrer-Policy', 'no-referrer');
    if (c.req.method !== 'POST') return c.json({ error: 'POST required.' }, 405);
    const site = siteForRequest();
    if (!site || !matchesDeviceOrigin(site, c.req.header('Origin'), c.req.header('Host'), c.req.header('Sec-Fetch-Site')))
      return c.json({ error: 'Use the configured same-origin HTTPS RR Metrics address.' }, 403);
    if (c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return c.json({ error: 'JSON required.' }, 415);
    await next();
  });
  app.use('/api/device/*', bodyLimit({ maxSize: 64 * 1024, onError: c => c.json({ error: 'Request too large.' }, 413) }));
  app.post('/api/device/status', c => {
    const site = siteForRequest()!, owner = c.get('user').id, db = c.get('db'), store = deviceStore(db);
    const current = readDeviceSession(db, owner, getCookie(c, DEVICE_COOKIE), c.req.header('Host'), site);
    // Also marks browsers that were unlocked before this marker existed.
    if(current)rememberDevice(c,current.credentialId,false);
    const requests=accessRequests(db);
    const history=current?requests.list(owner,site):[];
    // Only authenticated browsers receive saved profile display preferences.
    // A corrupt preference must not prevent recovery or device management.
    let displayPreferences=null;
    if(current){try{displayPreferences=readDisplayPreferences(db,owner);}catch{}}
    return c.json({ enabled: store.isEnabled(owner), authenticated: !!current, expiresAt: current?.expiresAt ?? null,
      pendingRequests:history.filter(r=>r.state==='pending').length,
      accessRequests:history, displayPreferences,
      ownRequest:!current?requests.browserRequest(owner,site,getCookie(c,REQUEST_COOKIE)):null,
      recoveryAvailable: !!digestForRequest(),
      knownDevice: !!current || store.isKnownDevice(owner, getCookie(c, KNOWN_DEVICE_COOKIE), site),
      hasPasskeys: store.listCredentials(owner).some(d => d.origin === site.origin && d.rpId === site.rpId),
      devices: current ? store.listCredentials(owner) : [], currentCredential: current?.credentialId ?? null });
  });
  // Every registration (including recovery and additional credentials) requires
  // the administrator key, never an anonymous or legacy-cookie enrollment.
  // Bind the challenge to an independent HttpOnly browser nonce and the digest.
  for (const phase of ['options', 'verify'] as const) {
    app.post('/api/device/register/' + phase, async c => {
      const site = siteForRequest()!, owner = c.get('user').id, db = c.get('db'), store = deviceStore(db);
      if (!admit('register:' + owner, 8)) return c.json({ error: 'Too many enrollment attempts. Retry in a minute.' }, 429);
      const body = await c.req.json().catch(() => null), initialDigest = digestForRequest(), key = body?.key;
      const authorized = () => !!initialDigest && digestForRequest() === initialDigest && verifyLiveAccess(key, initialDigest);
      if (!authorized()) return c.json({ error: 'Valid RR administrator key required.' }, 403);
      const service = new DevicePasskeys(store, site);
      if (phase === 'options') {
        const nonce = randomBytes(32).toString('base64url');
        const pending = await service.beginRegistration(owner, hash(nonce + ':' + initialDigest), authorized);
        if (!pending) return c.json({ error: 'Could not start passkey enrollment.' }, 409);
        setCookie(c, DEVICE_BOOTSTRAP_COOKIE, nonce, { ...bootstrapOpts, maxAge: DEVICE_CHALLENGE_MS / 1000 });
        return c.json(pending);
      }
      const nonce = getCookie(c, DEVICE_BOOTSTRAP_COOKIE);
      if (!tokenValid(nonce)) return c.json({ error: 'Enrollment expired. Start again.' }, 403);
      deleteCookie(c, DEVICE_BOOTSTRAP_COOKIE, bootstrapOpts);
      const session = await service.finishRegistration(owner, hash(nonce + ':' + initialDigest), body?.ticket, body?.name, body?.response, authorized);
      if (!session) return c.json({ error: 'Passkey enrollment failed. Start again.' }, 403);
      store.revokeSession(owner, getCookie(c, DEVICE_COOKIE));
      setCookie(c, DEVICE_COOKIE, session.token, { ...cookieOpts, maxAge: DEVICE_SESSION_MS / 1000 });
      rememberDevice(c, body?.response?.id);
      return c.json({ authenticated: true, expiresAt: session.expiresAt });
    });
    app.post('/api/device/login/' + phase, async c => {
      const site = siteForRequest()!, owner = c.get('user').id, db = c.get('db'), store = deviceStore(db);
      if (!admit('login:' + owner, 12)) return c.json({ error: 'Too many login attempts. Retry in a minute.' }, 429);
      const service = new DevicePasskeys(store, site);
      if (phase === 'options') {
        const nonce = randomBytes(32).toString('base64url');
        const pending = await service.beginLogin(owner, hash(nonce));
        if (!pending) return c.json({ error: 'No available passkey. Use administrator recovery.' }, 403);
        setCookie(c, DEVICE_BOOTSTRAP_COOKIE, nonce, { ...bootstrapOpts, maxAge: DEVICE_CHALLENGE_MS / 1000 });
        return c.json(pending);
      }
      const nonce = getCookie(c, DEVICE_BOOTSTRAP_COOKIE), body = await c.req.json().catch(() => null);
      if (!tokenValid(nonce)) return c.json({ error: 'Login expired. Start again.' }, 403);
      deleteCookie(c, DEVICE_BOOTSTRAP_COOKIE, bootstrapOpts);
      const session = await service.finishLogin(owner, hash(nonce), body?.ticket, body?.response);
      if (!session) return c.json({ error: 'Passkey login failed. Start again.' }, 403);
      store.revokeSession(owner, getCookie(c, DEVICE_COOKIE));
      setCookie(c, DEVICE_COOKIE, session.token, { ...cookieOpts, maxAge: DEVICE_SESSION_MS / 1000 });
      rememberDevice(c, body?.response?.id);
      return c.json({ authenticated: true, expiresAt: session.expiresAt });
    });
  }
  // Public request routes are exact same-origin and JSON-only, with no access
  // to other requests, credentials, journal data or sessions.
  app.post('/api/device/request/create', async c => {
    const site=siteForRequest()!, owner=c.get('user').id, db=c.get('db');
    if(readDeviceSession(db,owner,getCookie(c,DEVICE_COOKIE),c.req.header('Host'),site)) return c.json({error:'This browser is already unlocked.'},409);
    if(!admit('request:'+owner,8))return c.json({error:'Too many requests. Try again later.'},429);
    const body=await c.req.json().catch(()=>null);
    const created=accessRequests(db).create(owner,site,body?.name,getCookie(c,REQUEST_COOKIE));
    if(!created)return c.json({error:'Cannot start a request. Cancel any pending request or use recovery.'},409);
    setCookie(c,REQUEST_COOKIE,created.browser,{...bootstrapOpts,maxAge:ACCESS_REQUEST_MS/1000});
    return c.json({request:created.request});
  });
  app.post('/api/device/request/cancel',c=>{
    const site=siteForRequest()!, owner=c.get('user').id, db=c.get('db');
    accessRequests(db).cancel(owner,site,getCookie(c,REQUEST_COOKIE));
    deleteCookie(c,REQUEST_COOKIE,bootstrapOpts);
    return c.json({cancelled:true});
  });
  for(const phase of ['options','verify'] as const){
    // Fresh assertion on the approving browser, not a login. The challenge
    // binding includes action, current session token, request ID and code.
    app.post('/api/device/request/approve/'+phase,async c=>{
      const site=siteForRequest()!,owner=c.get('user').id,db=c.get('db'),store=deviceStore(db),requests=accessRequests(db);
      const sessionToken=getCookie(c,DEVICE_COOKIE);
      const current=()=>readDeviceSession(db,owner,sessionToken,c.req.header('Host'),site);
      const session=current();
      if(!session||!tokenValid(sessionToken))return c.json({error:'Passkey login required.'},401);
      if(!admit('approve:'+owner,12))return c.json({error:'Too many approval attempts.'},429);
      const body=await c.req.json().catch(()=>null),id=body?.id,code=body?.code;
      if(!requests.checkApprovalCode(owner,site,id,code))return c.json({error:'Request expired or verification code does not match.',code:'DEVICE_APPROVAL_CODE_REJECTED'},409);
      const binding=hash('approve:'+sessionToken+':'+id+':'+code);
      const service=new DevicePasskeys(store,site);
      if(phase==='options'){
        const pending=await service.beginLogin(owner,binding,session.credentialId);
        if(!pending||current()?.credentialId!==session.credentialId||!requests.pending(owner,site,id,code))
          return c.json({error:'Approval unavailable.'},403);
        return c.json(pending);
      }
      const approved=await service.finishAssertion(owner,binding,body?.ticket,body?.response,session.credentialId,credential=>{
        if(current()?.credentialId!==credential.id)return false;
        return requests.approve(owner,site,id,code,credential.id,credential.generation);
      });
      if(!approved)return c.json({error:'Approval failed or expired.'},403);
      return c.json({approved:true});
    });
    app.post('/api/device/request/enroll/'+phase,async c=>{
      const site=siteForRequest()!,owner=c.get('user').id,db=c.get('db'),store=deviceStore(db),requests=accessRequests(db);
      const browser=getCookie(c,REQUEST_COOKIE);
      if(!tokenValid(browser)||!admit('request-enroll:'+owner,12))return c.json({error:'Enrollment unavailable.'},403);
      const row=requests.browserRequest(owner,site,browser);
      if(!row||row.state!=='approved')return c.json({error:'No active approved request.'},403);
      const authorized=()=>{const current=requests.browserRequest(owner,site,browser);return current?.id===row.id&&current.state==='approved';};
      const binding=hash('request-enroll:'+browser+':'+row.id);
      const service=new DevicePasskeys(store,site);
      if(phase==='options'){
        const pending=await service.beginRegistration(owner,binding,authorized);
        if(!pending)return c.json({error:'Enrollment unavailable.'},409);
        return c.json(pending);
      }
      const body=await c.req.json().catch(()=>null);
      const session=await service.finishRegistration(owner,binding,body?.ticket,row.name,body?.response,authorized,
        ()=>requests.consume(owner,site,browser,row.id));
      if(!session)return c.json({error:'Approved enrollment failed or expired.'},403);
      store.revokeSession(owner,getCookie(c,DEVICE_COOKIE));
      deleteCookie(c,REQUEST_COOKIE,bootstrapOpts);
      setCookie(c,DEVICE_COOKIE,session.token,{...cookieOpts,maxAge:DEVICE_SESSION_MS/1000});
      rememberDevice(c, body?.response?.id);
      return c.json({authenticated:true,expiresAt:session.expiresAt});
    });
  }
  app.post('/api/device/request/deny',async c=>{
    const site=siteForRequest()!,owner=c.get('user').id,db=c.get('db');
    const current=()=>readDeviceSession(db,owner,getCookie(c,DEVICE_COOKIE),c.req.header('Host'),site);
    const body=await c.req.json().catch(()=>null),session=current();
    if(!session)return c.json({error:'Passkey login required.'},401);
    if(!accessRequests(db).deny(owner,site,body?.id,session.credentialId))return c.json({error:'Request no longer active.'},409);
    return c.json({denied:true});
  });
  app.post('/api/device/revoke', async c => {
    const owner = c.get('user').id, db = c.get('db'), store = deviceStore(db);
    const session = readDeviceSession(db, owner, getCookie(c, DEVICE_COOKIE), c.req.header('Host'), siteForRequest());
    if (!session) return c.json({ error: 'Passkey login required.' }, 401);
    const body = await c.req.json().catch(() => null);
    if (typeof body?.id !== 'string' || body.id.length > 2048) return c.json({ error: 'Invalid credential.' }, 400);
    if (!store.revokeCredential(owner, body.id)) return c.json({ error: 'Credential not found.' }, 404);
    if (session.credentialId === body.id) deleteCookie(c, DEVICE_COOKIE, cookieOpts);
    return c.json({ revoked: true, signedOut: session.credentialId === body.id });
  });
  app.post('/api/device/logout', c => {
    deviceStore(c.get('db')).revokeSession(c.get('user').id, getCookie(c, DEVICE_COOKIE));
    deleteCookie(c, DEVICE_COOKIE, cookieOpts);
    deleteCookie(c, DEVICE_BOOTSTRAP_COOKIE, bootstrapOpts);
    return c.json({ signedOut: true });
  });
  return app;
}
export default createDeviceRoutes();
