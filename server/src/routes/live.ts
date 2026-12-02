import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import * as brokerDb from '../db/broker-connections';
import * as pxConnDb from '../db/projectx-connections';
import { decrypt } from '../utils/crypto';
import { ProjectXAPI } from '../services/ProjectXAPI';
import { readLiveAccessDigest, validLiveOrigin, verifyLiveAccess } from '../services/live-access';

const live = new Hono<{ Bindings: Env; Variables: AuthContext }>();
// Bound authorized issuance requests without blocking the journal importer.
const recent: number[] = [];
let issuing = false;
live.use('/api/live/*', async (c, next) => {
  c.header('Cache-Control', 'no-store, private, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const digest = readLiveAccessDigest();
  if (!digest) return c.json({ error: 'Stored Live access is disabled. Configure it from the server terminal.' }, 403);
  if (!validLiveOrigin(c.req.header('Origin'), c.req.header('Host'), c.req.header('Sec-Fetch-Site'))) {
    return c.json({ error: 'Same-origin HTTPS or localhost access required.' }, 403);
  }
  if (!verifyLiveAccess(c.req.header('X-RR-Live-Key'), digest)) return c.json({ error: 'Invalid RR Live access key.' }, 403);
  await next();
});

live.post('/api/live/connections', async c => {
  try {
    const db = c.get('db'), user = c.get('user');
    const connections = await brokerDb.findByOwnerAndBroker(db, user.id, 'projectx');
    const result = [];
    for (const connection of connections) {
      const px = await pxConnDb.findByBrokerConnectionId(db, connection.id);
      if (px?.username && px.api_key) result.push({ id: connection.id, label: connection.label || 'TopstepX' });
    }
    return c.json({ connections: result });
  } catch { return c.json({ error: 'Could not list configured Topstep connections.' }, 500); }
});

live.post('/api/live/session', async c => {
  const body = await c.req.json().catch(() => null);
  const id = body?.connectionId;
  if (typeof id !== 'string' || !id || id.length > 128) return c.json({ error: 'Select a Topstep connection.' }, 400);
  const now = Date.now();
  while (recent.length && recent[0] <= now - 60_000) recent.shift();
  if (issuing || recent.length >= 5) return c.json({ error: 'Too many session requests. Retry in a minute.' }, 429);
  issuing = true;
  recent.push(now);
  try {
    const db = c.get('db'), user = c.get('user');
    const connection = await brokerDb.findById(db, id);
    if (!connection || connection.owner !== user.id || connection.broker !== 'projectx') return c.json({ error: 'Topstep connection not found.' }, 404);
    const px = await pxConnDb.findByBrokerConnectionId(db, id);
    if (!px?.username || !px.api_key) return c.json({ error: 'Stored Topstep credentials unavailable.' }, 400);
    // Issue a separate token, not the journal's stored bearer token.
    // No database update, no order endpoint, no raw provider errors.
    const key = await decrypt(px.api_key, c.env.ENCRYPTION_KEY);
    const token = await new ProjectXAPI().authenticate(px.username, key, AbortSignal.timeout(12_000));
    if (typeof token !== 'string' || !token) return c.json({ error: 'Topstep authentication returned no token.' }, 502);
    // Re-check the admin key after asynchronous authentication in case it
    // was rotated/disabled while this request was running.
    if (!verifyLiveAccess(c.req.header('X-RR-Live-Key'), readLiveAccessDigest())) return c.json({ error: 'Live access has been revoked.' }, 403);
    return c.json({ token, expiresAt: now + 24 * 60 * 60 * 1000 });
  } catch { return c.json({ error: 'Could not authenticate the stored Topstep connection.' }, 502); }
  finally { issuing = false; }
});

export default live;
