import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { DeviceAuthStore, DEVICE_CHALLENGE_MS, type DeviceChallengeScope, type DeviceSite } from './device-auth-store';

// The origin must be operator-configured, never derived from a request's
// Host/Forwarded headers. The current app's HTTP APP_URL is not eligible.
export function parseDeviceSite(value: unknown): DeviceSite | null {
  if (typeof value !== 'string' || !value || value.length > 512) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
        url.search || url.hash || (value !== url.origin && value !== url.origin + '/')) return null;
    const rpId = url.hostname;
    if (isIP(rpId) || rpId.includes(':') || rpId.length > 253 ||
        !rpId.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
        (rpId !== 'localhost' && !rpId.includes('.'))) return null;
    return { origin: url.origin, rpId };
  } catch { return null; }
}
export function matchesDeviceOrigin(site: DeviceSite, origin: unknown, host: unknown, fetchSite: unknown): boolean {
  return origin === site.origin && host === new URL(site.origin).host && fetchSite === 'same-origin';
}

const userId = (owner: string) => createHash('sha256').update('rrmetrics-passkey-user-v1\0' + owner).digest();
const credentialId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 2048 && /^[A-Za-z0-9_-]+$/.test(id);
const sameSite = (a: DeviceSite, b: DeviceSite) => a.origin === b.origin && a.rpId === b.rpId;
const validBinding = (binding: string) => typeof binding === 'string' && binding.length > 0 && binding.length <= 256;
type AuthorizationCheck = () => boolean;

// The library tolerates crossOrigin=true without topOrigin for older Safari.
// RR Metrics has no embedded/cross-origin WebAuthn use case, so fail closed.
// The maintained verifier still checks the challenge, signed client data,
// exact origin, RP ID and authenticator response.
function topLevelClientData(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 16384 || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  try {
    const data = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    return !!data && typeof data === 'object' &&
      (data.crossOrigin === undefined || data.crossOrigin === false) &&
      data.topOrigin === undefined;
  } catch { return false; }
}

// Service only: no HTTP exposure until enrollment authorization, rate limiting,
// cookie handling, legacy-proof migration and the app middleware are reviewed.
export class DevicePasskeys {
  constructor(private readonly store: DeviceAuthStore, private readonly site: DeviceSite) {}

  private scope(owner: string, purpose: 'register' | 'login', binding: string): DeviceChallengeScope {
    return { owner, purpose, binding, ...this.site };
  }

  async beginRegistration(owner: string, binding: string, authorized: AuthorizationCheck) {
    if (!validBinding(binding) || !authorized()) return null;
    const scope = this.scope(owner, 'register', binding), pending = this.store.issueChallenge(scope);
    if (!pending) return null;
    try {
      const options = await generateRegistrationOptions({
        rpName: 'RR Metrics', rpID: this.site.rpId,
        userName: 'RR Metrics owner', userDisplayName: 'RR Metrics owner',
        userID: Uint8Array.from(userId(owner)),
        challenge: Uint8Array.from(Buffer.from(pending.challenge, 'base64url')),
        timeout: DEVICE_CHALLENGE_MS,
        attestationType: 'none',
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        excludeCredentials: this.store.listCredentials(owner).filter(c => sameSite(c, this.site)).map(c => ({ id: c.id })),
      });
      if (options.challenge !== pending.challenge || !authorized()) throw new Error('Registration authorization changed');
      return { ticket: pending.ticket, options };
    } catch {
      this.store.consumeChallenge(scope, pending.ticket);
      return null;
    }
  }

  async finishRegistration(owner: string, binding: string, ticket: unknown, name: unknown, response: RegistrationResponseJSON, authorized: AuthorizationCheck, consumeAuthorization?: AuthorizationCheck) {
    if (!validBinding(binding) || !authorized()) return null;
    const challenge = this.store.consumeChallenge(this.scope(owner, 'register', binding), ticket);
    if (!challenge || typeof name !== 'string' || !name.trim() || name.trim().length > 64 ||
        /[\x00-\x1f\x7f]/.test(name) || !credentialId(response?.id) || !topLevelClientData(response.response?.clientDataJSON)) return null;
    try {
      const verification = await verifyRegistrationResponse({
        response, expectedChallenge: challenge, expectedOrigin: this.site.origin,
        expectedRPID: this.site.rpId, requireUserVerification: true, requireUserPresence: true,
      });
      if (!verification.verified || !verification.registrationInfo || !authorized()) return null;
      const { credential, userVerified } = verification.registrationInfo;
      if (!userVerified || credential.id !== response.id || credential.publicKey.length === 0 ||
          !Number.isSafeInteger(credential.counter) || credential.counter < 0) return null;
      return this.store.registerVerifiedAndIssueSession(owner, { ...this.site, id: credential.id, name: name.trim(),
        publicKey: credential.publicKey, counter: credential.counter }, Date.now(), consumeAuthorization);
    } catch {
      // Never log verifier exceptions: they can contain credential identifiers,
      // submitted client data, challenges, or other untrusted input.
      return null;
    }
  }

  async beginLogin(owner: string, binding: string, expectedCredential?: string) {
    if (!validBinding(binding) || !this.store.isEnabled(owner)) return null;
    const credentials = this.store.listCredentials(owner).filter(c => sameSite(c, this.site) && (!expectedCredential || c.id === expectedCredential));
    if (credentials.length === 0) return null;
    const scope = this.scope(owner, 'login', binding), pending = this.store.issueChallenge(scope);
    if (!pending) return null;
    try {
      const options = await generateAuthenticationOptions({
        rpID: this.site.rpId, challenge: Uint8Array.from(Buffer.from(pending.challenge, 'base64url')),
        timeout: DEVICE_CHALLENGE_MS, userVerification: 'required',
        allowCredentials: credentials.map(c => ({ id: c.id })),
      });
      if (options.challenge !== pending.challenge) throw new Error('Invalid challenge');
      return { ticket: pending.ticket, options };
    } catch {
      this.store.consumeChallenge(scope, pending.ticket);
      return null;
    }
  }

  async finishLogin(owner: string, binding: string, ticket: unknown, response: AuthenticationResponseJSON) {
    return this.finishAssertion(owner,binding,ticket,response,undefined,credential => this.store.issueSession(owner,credential.id));
  }

  // The callback runs synchronously after a verified, one-use assertion and
  // credential generation/counter recheck. Approval never issues a login session.
  async finishAssertion<T>(owner: string, binding: string, ticket: unknown, response: AuthenticationResponseJSON,
    expectedCredential: string | undefined, complete: (credential: { id: string; generation: string }) => T): Promise<T | null> {
    if (!validBinding(binding) || !this.store.isEnabled(owner)) return null;
    const challenge = this.store.consumeChallenge(this.scope(owner, 'login', binding), ticket);
    if (!challenge || !credentialId(response?.id) || !topLevelClientData(response.response?.clientDataJSON)) return null;
    const credential = this.store.getCredential(owner, response.id);
    if (!credential || !sameSite(credential, this.site) || (expectedCredential && credential.id !== expectedCredential)) return null;
    const handle = response.response?.userHandle;
    if (handle && handle !== userId(owner).toString('base64url')) return null;
    try {
      const verification = await verifyAuthenticationResponse({
        response, expectedChallenge: challenge, expectedOrigin: this.site.origin,
        expectedRPID: this.site.rpId, requireUserVerification: true,
        credential: { id: credential.id, publicKey: Uint8Array.from(credential.publicKey), counter: credential.counter },
      });
      if (!verification.verified || !verification.authenticationInfo.userVerified ||
          verification.authenticationInfo.credentialID !== credential.id) return null;
      // Re-check after async signature verification: a removed/re-enrolled
      // credential or a counter changed by another login must not mint a session.
      const current = this.store.getCredential(owner, credential.id);
      if (!current || current.generation !== credential.generation || !sameSite(current, this.site) ||
          !Buffer.from(current.publicKey).equals(Buffer.from(credential.publicKey)) ||
          !this.store.recordVerifiedLogin(owner, credential.id, credential.counter, verification.authenticationInfo.newCounter)) return null;
      return complete({id:credential.id,generation:credential.generation});
    } catch {
      return null;
    }
  }
}
