# Communication benchmark

A repeatable before/after measurement of how RR Metrics talks to TopstepX and to the browser. It runs the real server of one or more commits against a fake TopstepX on loopback and reports the same metrics for each, so an optimisation can be shown to help (or caught when it does not) without touching the real provider.

## What it does

`scripts/perf/communication-benchmark.cjs`, for each checkout:

1. Starts `scripts/perf/fake-topstepx.cjs`: the read-only REST routes the Live mirror and charts use, plus minimal JSON SignalR user and market hubs. Market trades carry unique prices so each arrival can be matched to its emission time on one clock. Order routes are not implemented: any call is counted and fails the run.
2. Seeds an isolated temporary `DATA_DIR` (`scripts/perf/seed-benchmark.mts`): local user, one ProjectX connection with a fake token, the Live access file and one passkey device session.
3. Starts the checkout's own `server/src/node.ts` with `scripts/perf/redirect-provider.cjs` preloaded. The preload sends `api.topstepx.com` and `rtc.topstepx.com` traffic to the fake provider and refuses every other non-loopback request, so a run can never reach the real provider or the internet. Application code is not changed or configured for this.
4. Acts like an open Live tab, the way the current client does it:
   - managed mirror enrolment, then the ordinary managed poll (1 s after each response);
   - the fast-baseline loop (`baseline:true`, 1 s between reads, `initial:true` until the first accepted baseline), as `maintainManagedBaseline` runs it;
   - the user event relay (`/api/live/mirror-events`);
   - the contract catalogue, then three markets' initial chart history at once;
   - the market event stream for one contract, over the market WebSocket with SSE fallback like the client (the `Market stream transport` row shows which was used).
5. Closes the tab abruptly (no explicit stop, like a phone) and keeps counting what the server still does on its own.
6. Reopens the tab (like waking a phone) and measures how long until a fast baseline is accepted again.

When client cadence changes (for example push instead of polling), update the simulated client in the same PR so it still behaves like the real one.

## Metrics

| Metric | Meaning |
| --- | --- |
| App first load / reload, warm server (KB) | `/trades` plus its bundle and stylesheet as a browser fetches them (Accept-Encoding, then a reload obeying Cache-Control: `no-store` downloads again, otherwise immutable/max-age is kept and the rest revalidates by ETag). Needs a built checkout (`npm run build`); the server workflow builds both. The reload is measured at the end of the open phase, when maximum brotli is ready |
| Provider calls/min, tab open / closed | REST requests reaching the fake TopstepX (hub connections and subscriptions excluded) |
| … account mirror | `Account/search`, `Position/searchOpen`, `Order/searchOpen`, `Order/v2/query`, `Trade/search` |
| … charts/archive | `History/retrieveBars`, `Contract/available`, `Contract/searchById` (includes one-time archive backfill) |
| Fast trading ready after open / reopen | From the tab's first request (or its return after the closed phase) to the first accepted fast baseline |
| Fast baseline median / p95 | Duration of accepted `baseline:true` mirror reads: how long the browser waits for a fresh independent snapshot |
| Market tick median / p95 | Provider trade emission → market SSE frame at the client, same clock |
| Three charts loaded | Time until three concurrent initial `market-bars` loads have all succeeded, retrying local 429s like the client |
| Stream checks / dropped event detected / false alarms | Stream shadow check: 20 s into the open tab the fake creates two working fixture orders, one announced on the User Hub and one whose event is dropped; detected should be 1 and false alarms 0 (needs ≥ 75 s open) |
| Browser requests/min, KB/min | Client traffic to RR Metrics, with a per-endpoint breakdown |

The fake account has a trading day of `--trade-legs` fills (default 200, round trips over the last 24 h) so payload sizes resemble real use; the simulated browser sends `Accept-Encoding: gzip, deflate, br` and byte counts are wire bytes. `RR_BENCH_DUMP=<file>` saves the last full managed mirror payload for size analysis.

`--quiet-accounts N` adds N Practice accounts with nothing on them, to measure how reads scale with the number of monitored accounts. The fake's User Hub sends a SignalR keep-alive every 10 s as TopstepX does; without it the server rightly closes a quiet stream after about a minute.

Fake latency: 150 ms per REST call, 250 ms per `History/retrieveBars`, a trade and a quote every 500 ms per contract. Repeated runs of the same commit agree within about 5 % (tail percentiles move most); the comparison marks changes under 10 %, tick moves under 5 ms, readiness moves under 1 s, KB moves under 10 KB and other timing moves under 100 ms as noise (≈).

## Running it

Locally (after `npm ci`):

```bash
node scripts/perf/communication-benchmark.cjs --checkout current=. --active-seconds 120 --idle-seconds 90
# Compare two checkouts, e.g. a worktree of development and your branch:
git worktree add ../rr-base origin/development
node scripts/perf/communication-benchmark.cjs --checkout before=../rr-base --checkout after=. --markdown report.md
```

On the server: push the commit to a branch named `server-bench/<topic>`. `.github/workflows/server-benchmark.yml` compares it with its merge base on `development` and writes the table into the run summary; JSON results and server logs are uploaded as the `server-communication-benchmark` artifact. A branch identical to `development` produces a single `current` column. The workflow can also be dispatched manually with another `base`. Delete the branch afterwards. Like the server test workflow it has no `pull_request` trigger and uses no secrets.

`RR_BENCH_TRACE=1` prints every fake provider request (route and the first 200 characters of its body) to stderr for investigation.

## Baseline (development 1170571, 2026-12-18, sandbox run, 120 s open / 90 s closed)

| Metric | Value |
| --- | ---: |
| Provider calls/min, tab open | 49.5 |
| … account mirror | 22 (4 routes × every 10 s) |
| … charts/archive | 27.5 |
| Provider calls/min, tab closed | 50.7 (mirror 24) |
| Fast baseline median / p95 | 10003 / 10943 ms |
| Market tick median / p95 | 104 / 195 ms |
| Three charts loaded | 3331 ms, 3 local 429 retries |
| Browser requests/min | 69.5 (mirror polls 65) |

The account mirror keeps polling at the same rate after the tab closes (24 h resume grace). Charts/archive traffic in these short runs is mostly the one-time persistent archive backfill in 3-day windows and rollover contract lookups, not steady state. Numbers from the server runner may differ slightly from this sandbox run; compare commits on the same machine.
