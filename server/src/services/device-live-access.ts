import { getCookie } from 'hono/cookie';
import type { Context } from 'hono';
import type { Env, AuthContext } from '../bindings';
import { DEVICE_COOKIE, configuredDeviceSite, deviceStore, readDeviceSession } from '../middleware/device-auth';
import { matchesDeviceOrigin } from './device-passkeys';
import { matchesInternalUserRelayOrigin } from './user-relay-request';
import { readLiveAccessDigest, verifyLiveAuthorization, verifyDeviceCredentialAccess, tradingLiveExpiry } from './live-access';

type LiveContext = Context<{ Bindings: Env; Variables: AuthContext }>;
export const LEGACY_TRUST_COOKIE = 'rr_live_trusted';
export const LEGACY_TRADING_COOKIE = 'rr_live_trading_v1';

export function passkeyLiveEnabled(c: LiveContext): boolean {
  return deviceStore(c.get('db')).isEnabled(c.get('user').id);
}
function passkeyGrant(c: LiveContext, readOnlyRelay = false): number | null {
  const site = configuredDeviceSite();
  if (!site || (!matchesDeviceOrigin(site, c.req.header('Origin'), c.req.header('Host'), c.req.header('Sec-Fetch-Site')) && !(readOnlyRelay && matchesInternalUserRelayOrigin(c.req.raw, site)))) return null;
  return readDeviceSession(c.get('db'), c.get('user').id, getCookie(c, DEVICE_COOKIE), c.req.header('Host'), site)?.expiresAt ?? null;
}
export function liveRequestAuthorized(c: LiveContext): boolean {
  const digest = readLiveAccessDigest();
  if (!digest) return false; // existing administrator-controlled Live kill switch
  if (passkeyLiveEnabled(c)) return passkeyGrant(c, true) !== null;
  return verifyLiveAuthorization(c.req.header('X-RR-Live-Key'), getCookie(c, LEGACY_TRUST_COOKIE), digest, c.get('user').id);
}
export function liveTradingExpiresAt(c: LiveContext): number | null {
  const digest = readLiveAccessDigest();
  if (!digest) return null;
  if (passkeyLiveEnabled(c)) return passkeyGrant(c);
  if (!verifyDeviceCredentialAccess(getCookie(c, LEGACY_TRUST_COOKIE), getCookie(c, LEGACY_TRADING_COOKIE), digest, c.get('user').id,
      c.req.header('Origin'), c.req.header('Host'), c.req.header('Sec-Fetch-Site'))) return null;
  return tradingLiveExpiry(getCookie(c, LEGACY_TRADING_COOKIE), digest, c.get('user').id);
}
export function revokePasskeyLiveSession(c: LiveContext): boolean {
  if (!passkeyLiveEnabled(c)) return false;
  deviceStore(c.get('db')).revokeSession(c.get('user').id, getCookie(c, DEVICE_COOKIE));
  return true;
}
