# Mobile recovery acceptance · 15 December 2026

Development checkpoint RESUME-06. Shared development instructions 87675c3. No installation or provider actions. Track the exact installed SHA separately from approved development.

## Why previous coverage missed it

RESUME-01/04 established ordered server candles and leases. RESUME-02 tested credential-scoped intent on reload. RESUME-03 retried local verification. ACCOUNT-RESUME-01 established managed snapshots and a separate browser barrier. RESUME-05 repaired drawing/alert handling after a rejection. The phone screenshots show simultaneous chart and read failures but do not identify the request. Prior mocks rejected promptly, honored abort, or tested pure state with no frozen renderer. A promise that never rejects never enters those retry handlers. Market progress cannot certify account, drawings or journal progress.

RESUME-06 coordinates foreground signals and timer gaps per document. A new observation invalidates account projections and the fast barrier. Each resource keeps its scope, cancellation, retry policy and authority. Reads race a deadline covering headers and body. Connected relay frames renew a 35 s watchdog against the server's 10 s heartbeats. Transient disconnect retries slow to one per minute. Repeated market replacement still pauses. Explicit server limits survive resume. A transient layout failure holds startup to avoid overwriting a saved workspace with defaults. No generic write retry, new login, additional provider polling loop, or change to execution eligibility.

## Continuous wake (2026-12-28)

A wake is continuous only when the page provably ran throughout (no freeze, pagehide, persisted pageshow or offline; at most 12 s between proofs of life, which are market relay frames and a 1 s timer while hidden), a market relay frame arrived within 12 s, and every account session is a connected, sound and verified WebSocket stream. Then Live keeps its streams and projections. Every other wake keeps the RESUME-06 behaviour above.

## Fast return after a wake (2026-12-29)

Observed on the phone: after a longer sleep, every read failed at once and the account showed a new order only after 15–20 s, while the server already had it. Cause: each resource kept its own backoff (2, 5, 15, 30 s) and nothing told it the network was back.

- A read failure with no HTTP answer (fetch `TypeError` such as "Load failed", `RR_TIMEOUT`, `RR_NETWORK`) retries after 1 s during the first 30 s after a non-continuous wake.
- Such a failure marks the server unreachable. The next HTTP answer (any status, through `authFetch` or Live requests), bounded read or market relay frame clears the mark and runs every waiting network retry at once (`scheduleRead`, `waitForRetry`, `onServerReachable`). Managed account reads, the connection check, drawings and price alert status subscribe to it.
- HTTP errors, invalid responses, 429 and retry-after keep their delays and are never released early. A release happens once per loss, so successful steady polls never shorten another route's wait. Non-managed mirror reads, which reach the provider, are not released early.

## Evidence matrix

| Scenario | Evidence and status | Remaining boundary |
|---|---|---|
| Wedged headers/body despite abort and immediate network return | Three failures on b209105 code, all pass locally after change | WebKit process behavior |
| Missed events, repeated wake, scope cancellation, silent User SSE, layout retry/denial, cooldown, trace privacy | Local Node regression suite passed | Physical lock and network handoff |
| 30 s, 5/10/30 min, 4/12 h | Synthetic ordered minute suffix checks include forming OHLCV and reject wrong epoch or uncovered boundary. Passed Node CI in run 49612991824 | No invented missing data. Long gaps use simulated data |
| Shared market collection, disconnects, subscriptions and stale tokens | Existing mock adapter, observed minute cache and warm baseline suites | Real overnight retention depends on authorization, market hours, provider and archive coverage |
| All browsers absent, restart | Existing account demand store, read model and lease tests | Process-owned RAM can be lost. Never infer fresh balance or continuous candles after restart |
| Projection, journal scope, realized/unrealized P/L and trading | Existing scoped mirror and PNL-01 tests. Fresh managed display never authorizes fast execution. Independent bind, quotes and preflight remain mandatory | No real order, live provider latency or execution claim |
| Calendar CI | Run 49610587986 passed 1321 tests and previews. News fixture inherited 1d for 60 minutes of data. Explicit 1m restored test without loosening marker assertions | Unrelated to phone failure |

## Diagnostic procedure

In a trusted local developer console inspect window.rrRecoveryTrace(). It returns a copy of up to 64 in-memory transitions, limited to fixed component/result names, generation and relative milliseconds. No persistence, request paths, IDs, tokens, account values or server logging. A new process starts empty. Compare first successful components per generation. HTTP success alone cannot prove the UI rendered or trading is ready. Fast baseline is a separate event. Do not share credentials, screenshots of balances or raw network logs.

## Consolidated physical check after owner deployment

Use the installed iPhone PWA with an already authorized read-only view, no orders. Note SHA, selected market/account, zoom, timeframe, indicator and an existing shared drawing/alert. Leave desktop visible for one 10-minute phone lock. Switch Wi-Fi to cellular only where the server is normally accessible, then return without refreshing. Compare current and completed bars, account, journal, chart drawings and alert status independently with desktop. Record seconds until warnings disappear, data agrees, and readiness follows normal gates. Never submit an order. Then leave both clients suspended overnight, reopen phone first, check the same items and one existing notification if available. If iOS recreated the app, note whether intent survived or genuine passkey verification was requested. Record sanitized trace before any reload. Real memory eviction, background delivery, biometric prompts, lock-screen timing and radio transitions require physical evidence. Keep SYNC-01 open.

## Browser and shell checkpoint

The CI lifecycle jobs use a temporary persistent browser profile, loopback HTTP and production client modules. WebKit job 152783744932 passed interruption before headers, stalled/truncated bodies, repeated unavailability, SSE during HTTP failure, independent SSE termination, browser offline/online, server restart and browser relaunch. Chromium must observe a real freeze event and a stopped timer. Playwright focus emulation can prevent this even when the CDP command succeeds. The authenticated application fixture restarts its own disposable HTTPS process on the same port with synthetic accounts, tests failed journal reads across recovery and rejects unexpected execution traffic. No broker scheduler. Display preferences, device verification, journal status and trades use bounded reads. Failed preference GETs retry without blocking the shell or replaying PUTs.

## Ticket and chart timing

A stalled ticket preference read could leave controls loading, while rejection selected defaults. Keep entry disabled and retry a transient GET with the existing write queue intact. Neither a timeout nor a later response can silently choose a new quantity. No login or execution retry is added. Diagnostics distinguish chart-series initialization, entry-controls availability, account-current and fast-baseline. Entry controls remain subject to existing device authorization, review and per-action safety checks. The first two independent CDP cycles in run 49612991824 observed real freeze/resume events and zero timer progress. Run 49613685155 also passed cycle three with the listener stopped while frozen, then restored. Chrome may still reach loopback during emulated loss. That job failed during profile cleanup, now using graceful close and bounded removal retries. The rendered accessory recovery took 6339 ms in that run. The authenticated React test uses actual network loss and local server restart separately from CDP.

## Independent transport checks and acceptance boundaries

| Path | Automated evidence | Limit |
|---|---|---|
| Upstream market WebSocket | Production openHub quiet socket regression failed before fix and passed afterward. After 45 seconds without a frame the server sends a WebSocket control ping, then closes on the next 15-second check without inbound evidence. Since 2026-12-30 a silent line is also pinged after about 5 seconds; once it has answered one ping it is closed 10 seconds after an unanswered one. Real loopback ws test disables pong. | A healthy transport does not prove fresh market data. No ping alone grants price freshness: a slow market also needs the candle comparison in `MarketQuietChecks`. |
| Device and provider session | WebAuthn expiry/revocation, stored revision, rejected token and competing session tests. Repeated access denial must never loop through login. | Actual credential expiry, changed identity, disabled provider or competing login may still require owner action. |
| Scope changes | Repeated recovery across two providers, colliding account IDs, different markets and fresh/stale marks. Earlier completions cannot grant a fast baseline. | Fixture selections use production selection and readiness helpers, not physical mobile gestures. |
| Shared state | Rendered alert/drawing warning recovery and phone layout persistence in continuous-history-preview. Automatic retry is limited to read paths. Conflicting drawings and ambiguous mutations require reconciliation. | No replay of uncertain order or alert changes. Unacknowledged writes and edits lost to OS termination cannot be guaranteed durable. |
| All consumers paused | CDP freezes both probe pages. Separate server tests verify demand deduplication, revocation, cache freshness and scheduled baseline barriers. | No full overnight wall-clock provider soak. An authenticated process restart uses a synthetic account and isolated SQLite. |
| Trading | Practice readiness requires current account and a new valid exact-contract observation. No quote or chart fallback authorizes execution; an older price stays usable only while the server confirms a slow market. Existing preflight, device grant, rate budgets, mutation locks and order checks remain in place. | No provider submission or production latency measurement. A failed direct login is not automatically repeated. |

Reproduce with npm test, server type-check, client build and the CI browser commands in .github/workflows/ci.yml. Browser fixtures have no provisioned broker credentials. Keep the GitHub run of the tested commit as final authority for status.

## Measurements · synthetic, milliseconds

Run [49613685155](https://github.com/raptorjr/rrmetrics/actions/runs/49613685155), successful main job 152789628468. These are observations, not a service guarantee. Network restoration follows restart of the actual fixture HTTPS server at the original origin. Authorization persisted. The Live connection and account routes are mocked and the journal reads are deliberately interrupted once. No manual reload between loss and recovery.

| Observation | Measured ms | Start |
|---|---:|---|
| Connection list, one verification | 13 | Online wake |
| Managed current account | 15 | Online wake |
| Chart execution history | 2025 | Online wake |
| Journal history | 2029 | Online wake |
| Journal statistics | 2029 | Online wake |
| Both accessory warnings gone, rendered chart | 6367 | Failure injection stopped in separate chart fixture |

Prior fixed refresh intervals were 30 s for statistics/history and 60 s for chart executions. A first transient failure now retries after 2 s with bounded backoff. No extra successful steady-state polls. Entry timing remains unmeasured on provider. The authenticated run deliberately uses a non-tradable synthetic account. The first satisfactory managed snapshot can restore ordinary readiness without waiting for an independent fast baseline. Do not interpret that as execution permission.
