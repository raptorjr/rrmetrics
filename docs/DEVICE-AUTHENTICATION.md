# Device authentication — implementation checkpoint

Decision (2026-12-09): use WebAuthn/passkeys (Windows Hello, Face ID or a compatible authenticator) as the general RR Metrics authentication foundation. Use the existing RR access key for authorized enrollment/emergency recovery; ordinary unlock should be one device verification, not a second trading password. Named credentials can be revoked individually. Sessions last a fixed 24 hours. Switching accounts, instruments or orders should not introduce another authentication prompt while the session is valid; existing Practice confirmation and execution interlocks remain separate.

## Implementation status

The previous unified browser unlock commit `1be0127` passed CI. The new persistence layer is deliberately not connected to HTTP or browser UI yet. It provides additive SQLite tables, a sticky activation marker, public credential storage, owner-scoped one-use challenges, hashed opaque 24-hour sessions and per-credential revocation. Its isolated tests use in-memory SQLite. Existing behavior remains unchanged; this is not a deployable passkey feature by itself.

The scheduled ProjectX sync now creates an in-process-marked Request. The helper uses a one-use WeakSet capability tied to the original object and exact sync route, with Hono integration tests; cloned/network requests and spoofed headers cannot acquire that capability. No authentication bypass is active until the app gate is implemented.

## Integration gates (not completed)

- Use a maintained WebAuthn verification library and its exact resolved dependency lock. Verify challenge, RP ID, exact configured HTTPS origin, user verification, credential ownership and signature counter. Do not hand-roll WebAuthn cryptography. The existing RR access key is never stored in the browser or logged; verify it for recovery/enrollment and recheck authorization before committing registration. Bound and rate-limit attempts and issue/consume server-side challenges.
- Enable mandatory app authentication only after successful first registration; never revert to anonymous access after deleting all passkeys. Preserve existing journal profile and data. Recovery must work without a current session and must not issue trading authorization solely from legacy cookies.
- Enforce authenticated sessions for app pages, journal and provider APIs, including live credential issuance after activation. Protect state changes against cross-origin requests. Public login/bootstrap assets must be explicitly scoped. Review existing screenshot/static/service-worker paths and cache behavior. Session cookies must be HttpOnly, Secure, same-site, and fixed-expiry; revoke immediately server-side, including related live authorization.
- Scheduled ProjectX sync currently calls app.fetch on /api/projectx/sync from node.ts. The isolated request marker is implemented; connect its one-use consumer to the mandatory auth gate and test the real route, rather than trusting a spoofable HTTP header, host or localhost address. Other background imports must remain independent of browser sessions.
- Review recovery behavior, concurrent challenge consumption and credential revocation races, live relay/token lifetime and legacy proof migration; use a stable RP ID and exact trusted HTTPS origin, not an arbitrary incoming host. Test all migration, unauthorized access, recovery and Practice-specific gates before enabling the feature. Revocation cannot retract a provider bearer already issued to a browser; do not claim otherwise.
- Add enrollment/login and device management UI; test Windows Hello and phone passkey behavior on the actual trusted origin. Passkeys can be synced across devices; name the credential rather than claiming hardware identity or local-only storage unless attestation evidence supports that.
- No real credentials, provider writes or production deployment during development. User acceptance and actual deployment remain pending. Existing CSP/general security review remains necessary before broader exposure.

Shared Babylon instructions: `4d2c2fb`. 
