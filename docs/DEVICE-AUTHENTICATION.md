# Device authentication

Implemented on the RR Metrics development branch; activation on Babylon and physical passkey acceptance remain pending. This feature is for private, self-hosted use, not permission to expose RR Metrics publicly.

## Operation

- Set `RR_DEVICE_ORIGIN` to the exact trusted HTTPS origin, including a non-default port if used. The checked-in Docker Compose file reads this from the deployment environment or its .env file. No default origin is inferred from request headers or the existing HTTP APP_URL. Restore the same origin if it is accidentally removed after enrollment.
- Open RR Metrics at that address, then Settings → Security → Manage device access. Verify the existing RR administrator key and register a named passkey. The first successfully verified registration activates application-wide authentication; merely configuring an origin does not activate it.
- Use a registered passkey for one 24-hour session covering the journal and enabled Live/Practice access. No additional Live key prompt during a valid session. The existing Live digest file is retained as a server-side Live enable/disable control and administrator recovery mechanism.
- Register another passkey with the administrator key. Passkeys may be synced by the authenticator or password manager; names identify credentials, not proven physical devices. Save the administrator key securely for recovery and register a backup passkey when practical.
- Lock RR Metrics or revoke a credential in device access. Revocation removes that credential's server-side sessions. Removing the last credential does not disable protection; use administrator recovery to enroll a replacement. Lock browser in Live locks the whole app after activation.
- Existing Topstep automatic imports continue using a narrowly scoped in-process request capability, never a network-visible bypass. The previous private single-user workflow remains unchanged before first enrollment.

## Implementation and safeguards

- SimpleWebAuthn server 14.2.0 and browser 14.0.0 pinned to an npm-generated lock. Node 22+ (existing CI and Docker image already use Node 22). No existing resolved dependency versions changed. The isolated dependency-resolution workflow run 48389011838 supplied a SHA-256-verified lock delta; do not merge its temporary branch.
- Additive SQLite credential and session tables; owner-scoped one-use challenges, mandatory user verification, exact HTTPS origin and RP binding, administrator key checked both before and after enrollment verification, atomic first activation and session issuance, credential generation and counter checks. Opaque session tokens are hashed at rest; cookies are HttpOnly, Secure, host-only, SameSite=Lax and fixed-expiry. Enrollment/login use a separate short-lived Strict browser nonce. Cross-origin embedded ceremonies are refused.
- Global gate protects journal, provider APIs, uploaded screenshots and application assets after activation. Only explicit bootstrap paths and health are public. State-changing requests require exact same-origin headers; top-level OAuth navigation preserves the existing nonce-checked callback flow. Protected responses override downstream cache headers with no-store. The PWA service worker is online-only.
- A passkey session authorizes Live and its existing browser-only Practice credential flow; legacy cookies/key cannot authorize it after activation. Live relay rechecks read the current server-side session. A same-origin trading grant check runs before each durable submission marker and provider mutation. A denied or expired grant cannot create a pending marker or submit. Existing Practice confirmation, exact account and delivery checks, market readiness, protected order constraints and reconciliation remain unchanged. The provider token is still memory-only; revocation cannot retract already-issued provider bearers or undo an already transmitted request.
- The app checks its session at startup, on focus and every 15 seconds, and redirects on the dedicated authentication-required response. Data already seen by a browser cannot be un-disclosed. Browser and OS authenticator behavior, exact proxy headers, and the current private HTTPS certificate still need practical acceptance.
- Current limitations: same-origin script compromise can act with the user's session; broader CSP/security review and provider policy verification are still required before public exposure or expanded trading access. Older versions and pre-activation cached responses cannot be retroactively protected. Do not roll back to an older binary after activation without first isolating the app, since older versions lack the mandatory gate.

## Verification and deployment gate

CI exercises generated ES256 credentials and actual library verification, invalid origin/RP/UV/signature/challenge/counter, sticky activation, revocation and expiry, private uploads and assets, legacy-cookie denial, recovery key and nonce binding, scheduled-sync isolation, pre-submission grant denial and existing regression suite. Chromium fixture uses a temporary database and synthetic administrator key, isolated localhost HTTPS and virtual authenticator, blocks external browser requests, starts no schedulers and makes no real provider requests. CI status must be checked for the current commit; no claim of passing physical or proxy acceptance.

Before enabling on Babylon: use the existing deployment procedure, verify current CI, preserve the existing .env configuration and database backup, confirm the real trusted origin and proxy Host behavior. Register first on a known device, lock and re-open, verify a private browser cannot see the journal or use Live until authenticated, and check that the journal and scheduled importer still function. Test a second passkey/revocation and one-unlock Practice connection without submitting orders. Actual Practice order acceptance, if needed, is user-operated only, using an eligible Practice account and the existing test procedure.

No production deployment, actual broker actions, or physical device enrollment performed by the assistant.

Shared Babylon instructions: `4d2c2fb`.
