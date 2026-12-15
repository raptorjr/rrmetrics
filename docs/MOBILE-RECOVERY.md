# Mobile recovery acceptance · 15 December 2026

Development checkpoint RESUME-06. Shared Babylon instructions 87675c3. No installation or provider actions. Track the exact installed SHA separately from approved development.

## Why previous coverage missed it

RESUME-01/04 established ordered server candles and leases. RESUME-02 tested credential-scoped intent on reload. RESUME-03 retried local verification. ACCOUNT-RESUME-01 established managed snapshots and a separate browser barrier. RESUME-05 repaired drawing/alert handling after a rejection. The phone screenshots show simultaneous chart and read failures but do not identify the request. Prior mocks rejected promptly, honored abort, or tested pure state with no frozen renderer. A promise that never rejects never enters those retry handlers. Market progress cannot certify account, drawings or journal progress.

RESUME-06 coordinates foreground signals and timer gaps per document. A new observation invalidates account projections and the fast barrier. Each resource keeps its scope, cancellation, retry policy and authority. Reads race a deadline covering headers and body. Connected relay frames renew a 35 s watchdog against Babylon's 10 s heartbeats. Transient disconnect retries slow to one per minute. Repeated market replacement still pauses. Explicit server limits survive resume. A transient layout failure holds startup to avoid overwriting a saved workspace with defaults. No generic write retry, new login, additional provider polling loop, or change to execution eligibility.

## Evidence matrix

| Scenario | Evidence and status | Remaining boundary |
|---|---|---|
| Wedged headers/body despite abort and immediate network return | Three failures on b209105 code, all pass locally after change | WebKit process behavior |
| Missed events, repeated wake, scope cancellation, silent User SSE, layout retry/denial, cooldown, trace privacy | Local Node regression suite passed | Physical lock and network handoff |
| 30 s, 5/10/30 min, 4/12 h | Synthetic ordered minute suffix checks include forming OHLCV and reject wrong epoch or uncovered boundary. CI pending | No invented missing data. Long gaps use simulated data |
| Shared market collection, disconnects, subscriptions and stale tokens | Existing mock adapter, observed minute cache and warm baseline suites | Real overnight retention depends on authorization, market hours, provider and archive coverage |
| All browsers absent, restart | Existing account demand store, read model and lease tests | Process-owned RAM can be lost. Never infer fresh balance or continuous candles after restart |
| Projection, journal scope, realized/unrealized P/L and trading | Existing scoped mirror and PNL-01 tests. Fresh managed display never authorizes fast execution. Independent bind, quotes and preflight remain mandatory | No real order, live provider latency or execution claim |
| Calendar CI | Run 49610587986 passed 1321 tests and previews. News fixture inherited 1d for 60 minutes of data. Explicit 1m restored test without loosening marker assertions | Unrelated to phone failure |

## Diagnostic procedure

In a trusted local developer console inspect window.rrRecoveryTrace(). It returns a copy of up to 64 in-memory transitions, limited to fixed component/result names, generation and relative milliseconds. No persistence, request paths, IDs, tokens, account values or server logging. A new process starts empty. Compare first successful components per generation. HTTP success alone cannot prove the UI rendered or trading is ready. Fast baseline is a separate event. Do not share credentials, screenshots of balances or raw network logs.

## Consolidated physical check after owner deployment

Use the installed iPhone PWA with an already authorized read-only view, no orders. Note SHA, selected market/account, zoom, timeframe, indicator and an existing shared drawing/alert. Leave desktop visible for one 10-minute phone lock. Switch Wi-Fi to cellular only where Babylon is normally accessible, then return without refreshing. Compare current and completed bars, account, journal, chart drawings and alert status independently with desktop. Record seconds until warnings disappear, data agrees, and readiness follows normal gates. Never submit an order. Then leave both clients suspended overnight, reopen phone first, check the same items and one existing notification if available. If iOS recreated the app, note whether intent survived or genuine passkey verification was requested. Record sanitized trace before any reload. Real memory eviction, background delivery, biometric prompts, lock-screen timing and radio transitions require physical evidence. Keep SYNC-01 open.

## Browser and shell checkpoint

The CI lifecycle jobs use a temporary persistent browser profile, loopback HTTP and production client modules. WebKit job 152783744932 passed interruption before headers, stalled/truncated bodies, repeated unavailability, SSE during HTTP failure, independent SSE termination, browser offline/online, server restart and browser relaunch. Chromium must observe a real freeze event and a stopped timer. Playwright focus emulation can prevent this even when the CDP command succeeds. The authenticated application fixture restarts its own disposable HTTPS process on the same port with synthetic accounts, tests failed journal reads across recovery and rejects unexpected execution traffic. No broker scheduler. Display preferences, device verification, journal status and trades use bounded reads. Failed preference GETs retry without blocking the shell or replaying PUTs.

## Ticket and chart timing

A stalled ticket preference read could leave controls loading, while rejection selected defaults. Keep entry disabled and retry a transient GET with the existing write queue intact. Neither a timeout nor a later response can silently choose a new quantity. No login or execution retry is added. Diagnostics distinguish chart-series initialization, entry-controls availability, account-current and fast-baseline. Entry controls remain subject to existing device authorization, review and per-action safety checks. The first two independent CDP cycles in run 49612991824 observed real freeze/resume events and zero timer progress. The third needs a disconnected listener as Chrome may still reach loopback. The rendered accessory recovery took 6339 ms in that run. The authenticated React test uses actual network loss and local server restart separately from CDP.
