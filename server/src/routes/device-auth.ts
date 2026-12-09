import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { createHash, randomBytes } from 'node:crypto';
import { bodyLimit } from 'hono/body-limit';
import { DevicePasskeys, matchesDeviceOrigin } from '../services/device-passkeys';
import { DEVICE_CHALLENGE_MS, DEVICE_SESSION_MS, type DeviceSite } from '../services/device-auth-store';
import { configuredDeviceSite, deviceStore, DEVICE_COOKIE, DEVICE_BOOTSTRAP_COOKIE, readDeviceSession } from '../middleware/device-auth';
import { readLiveAccessDigest, verifyLiveAccess } from '../services/live-access';
import type { Env, AuthContext } from '../bindings';

type AppEnv = { Bindings: Env; Variables: AuthContext };
const cookieOpts = { httpOnly: true, secure: true, sameSite: 'Lax' as const, path: '/' };
const bootstrapOpts = { ...cookieOpts, sameSite: 'Strict' as const };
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
    return c.json({ enabled: store.isEnabled(owner), authenticated: !!current, expiresAt: current?.expiresAt ?? null,
      recoveryAvailable: !!digestForRequest(), devices: current ? store.listCredentials(owner) : [], currentCredential: current?.credentialId ?? null });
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
      return c.json({ authenticated: true, expiresAt: session.expiresAt });
    });
  }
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
