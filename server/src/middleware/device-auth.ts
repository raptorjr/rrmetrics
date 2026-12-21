import { createMiddleware } from 'hono/factory';
import { getCookie } from 'hono/cookie';
import { DeviceAuthStore, type DeviceSite } from '../services/device-auth-store';
import { matchesDeviceOrigin, parseDeviceSite } from '../services/device-passkeys';
import { consumeScheduledProjectXSyncRequest } from '../services/scheduled-projectx-request';
import { matchesInternalUserRelayOrigin } from '../services/user-relay-request';
import { isVersionedAssetResponse } from './static-assets';
import type { Env, AuthContext } from '../bindings';

export const DEVICE_COOKIE = '__Host-rr_device';
export const DEVICE_BOOTSTRAP_COOKIE = '__Host-rr_device_bootstrap';
export const configuredDeviceSite = () => parseDeviceSite(process.env.RR_DEVICE_ORIGIN);

type AppEnv = { Bindings: Env; Variables: AuthContext };

const stores = new WeakMap<object, DeviceAuthStore>();
export function deviceStore(db: AuthContext['db']): DeviceAuthStore {
  let store = stores.get(db);
  if (!store) { store = new DeviceAuthStore(db); stores.set(db, store); }
  return store;
}

// No wildcard public API/static directory exemptions. All private data,
// screenshots and generated application assets pass the same gate.
const publicGet = new Set(['/device-access', '/assets/deviceAccessBundle.js', '/assets/deviceAccess.css', '/assets/img/logo.svg', '/sw.js', '/manifest.json', '/assets/img/icon-192.png', '/assets/img/icon-512.png', '/api/health']);
const publicPost = new Set(['/api/device/status', '/api/device/register/options', '/api/device/register/verify',
  '/api/device/login/options', '/api/device/login/verify',
  '/api/device/request/create', '/api/device/request/cancel', '/api/device/request/enroll/options', '/api/device/request/enroll/verify']);
const oauthCallbacks = new Set(['/api/tradovate/callback', '/api/webull/callback']);
const safeMethod = (method: string) => method === 'GET' || method === 'HEAD';

export function readDeviceSession(db: AuthContext['db'], owner: string, token: unknown, host: unknown, site = configuredDeviceSite()) {
  if (!site || host !== new URL(site.origin).host) return null;
  return deviceStore(db).readSession(owner, token, site);
}

// Legacy behavior until the first verified enrollment. Once activated the
// sticky database marker is authoritative even if the configuration is removed.
export function createDeviceGate(siteForRequest: () => DeviceSite | null = configuredDeviceSite) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const db = c.get('db'), owner = c.get('user').id, store = deviceStore(db);
    const site = siteForRequest(), active = store.isEnabled(owner);
    if (!active) return next();
    if (consumeScheduledProjectXSyncRequest(c.req.raw)) return next();

    const route = c.req.path, method = c.req.method;
    const safe = safeMethod(method), publicRoute = safe ? publicGet.has(route) : method === 'POST' && publicPost.has(route);
    // Override downstream cache headers, including previously public screenshots.
    const response = await (async () => {
      if (publicRoute) { await next(); return; }
      if (!site || c.req.header('Host') !== new URL(site.origin).host)
        return c.json({ error: 'Use the configured trusted HTTPS RR Metrics address.', code: 'DEVICE_ORIGIN_REQUIRED' }, 403);
      const session = readDeviceSession(db, owner, getCookie(c, DEVICE_COOKIE), c.req.header('Host'), site);
      if (!session) {
        if (safe && (route === '/' || route === '/trades' || route === '/trades.html'))
          return c.redirect('/device-access', 303);
        return c.json({ error: 'Passkey login required.', code: 'DEVICE_AUTH_REQUIRED' }, 401, {'X-RR-Device-Auth':'required'});
      }
      if (!safe && !matchesDeviceOrigin(site, c.req.header('Origin'), c.req.header('Host'), c.req.header('Sec-Fetch-Site')) && !matchesInternalUserRelayOrigin(c.req.raw, site))
        return c.json({ error: 'Same-origin request required.' }, 403);
      const fetchSite = c.req.header('Sec-Fetch-Site');
      // OAuth callbacks already validate a stored nonce and are top-level GETs.
      // Lax cookies preserve legitimate provider redirects; cross-site API reads
      // and other cross-origin subresource requests are rejected.
      if (safe && fetchSite && !['same-origin', 'none'].includes(fetchSite)) {
        const navigation = c.req.header('Sec-Fetch-Mode') === 'navigate';
        if (!(navigation && (oauthCallbacks.has(route) || route === '/' || route === '/trades' || route === '/trades.html')))
          return c.json({ error: 'Same-origin request required.' }, 403);
      }
      await next();
      return;
    })();
    const headers = response ? response.headers : c.res.headers;
    // Only the content-versioned app bundle/stylesheet created by staticAssets
    // may stay cacheable (private, immutable): application code, no user data.
    if (!isVersionedAssetResponse(response ?? c.res)) {
      headers.set('Cache-Control', 'no-store, private, max-age=0');
      headers.set('Pragma', 'no-cache');
    }
    headers.set('Referrer-Policy', 'no-referrer');
    return response;
  });
}

export const deviceAuthMiddleware = createDeviceGate();
