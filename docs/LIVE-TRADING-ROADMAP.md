# Live workspace roadmap

## Feasibility (first implementation)

Topstep REST preflight observed from the user's RR origin on 2026-12-02: loginKey and Account/search returned 204 with wildcard origin, POST and requested headers. Market negotiate returned 401, user negotiate 405; these are not WebSocket tests. [ProjectX real-time documentation](https://gateway.docs.projectx.com/docs/realtime/) documents direct WebSockets with skipNegotiation. The diagnostic client implements a bounded JSON SignalR handshake and read-only subscription probe, not a production reconnecting transport.

Run Live from a trusted HTTPS deployment or localhost through an SSH tunnel to the existing server port; e.g. ssh -N -L 127.0.0.1:8459:192.168.1.2:8459 root@192.168.1.2 then open http://localhost:8459/trades?tab=live. Only use if SSH is already available. No change to deployment configuration is implied. On ordinary insecure HTTP only an empty REST probe is allowed.

Enter Topstep username and API key from the TopstepX API settings page. The current local server is unauthenticated: do not add a route that reveals existing stored credentials or bearer tokens. Diagnostic inputs and token remain in browser memory during explicit tests; no persistent storage, no raw error text or payloads in the shareable report. All connections close on completion, cancellation or page navigation; market events are counted for up to 20 seconds. No events is inconclusive, especially outside trading hours. Browser developer network tools may still show credentials and token-bearing WebSocket URLs; do not share screenshots or raw network logs. Key is not scoped read-only by the provider merely because our client only invokes read methods. No new order-capable APIs. Existing journal imports unaffected.

## Desktop verification and first chart milestone

User's 2026-12-02 desktop localhost SSH-tunnel report: all 10 diagnostics passed, including authenticated REST, contract discovery, User and Market SignalR handshakes, subscription acknowledgements, 14 quote events and one trade event. Sim entitlement, MNQ. This is scoped connectivity evidence, not broker execution or mobile approval.

Live defaults to the chart tab with Diagnostics retained separately. The same ReplayTradeCanvasGrid is used with liveMode: real dates/prices, native date navigation, shared chart theme, indicators, drawings and multi-pane layout. Replay and order actions disabled. All panes show the selected contract initially. Completed 1-minute REST history (up to three days / 5,000 bars) is stitched with timestamped market trades from the subscription minute onward; quotes are display-only and never contribute volume. The first streamed minute is explicitly partial; no invented gap candles or overlapping partial REST volume. The chart refreshes at most four times per second, retains viewport using existing grid policy, and flags stale/closed connections; reconnect manually to backfill after interruptions. No persistence of market data, credentials, or orders. Actual chart/history behavior requires desktop acceptance testing.

## Reusing existing Topstep provider credentials (opt-in)

Live chart defaults to Existing Topstep provider. The local journal remains unauthenticated. A new protected token-issuance route is disabled until a server administrator runs `docker exec rrmetrics node server/scripts/live-access-key.cjs` from a trusted terminal. Save the generated 256-bit RR access key privately (never paste into chat). Only a SHA-256 digest is persisted in the existing data volume, mode 0600. `--rotate` replaces the digest, `--disable` removes it. No restart needed. Existing issued ProjectX tokens are NOT revoked by these operations. The browser unlocks with that key over trusted HTTPS or localhost SSH, lists configured providers, and requests a separate session token for the selected connection. No permanent Topstep key or journal token is returned. The access key remains in memory until explicit lock or browser-tab closure, the bearer token is ephemeral and receives the same broad provider privileges as any ProjectX token. No cookie, localStorage or server-side order relay. Same-origin POST with explicit secret, private no-store headers, owner/provider check and bounded issuance; this is not full-app authentication. Keep the service private and do not expose it publicly. Manual entry remains available in Live and Diagnostics. Reconnect after session expiry; automatic renewal and persistent trusted-device access remain future work.

Topstep's September 17, 2026 API policy permits private server supporting work without order flow but explicitly prohibits VPNs/VPS/remote servers for trading activity. Stored authentication here is for read-only charts only; no broker execution before written clarification of server-assisted authentication and VPN implications. ProjectX 24-hour tokens are not read-only scoped. See https://help.topstep.com/en/articles/11187768-topstepx-api-access and https://gateway.docs.projectx.com/docs/getting-started/authenticate/authenticate-api-key/.

## Later milestones (not implemented)

1. Verify actual REST and streaming from desktop and iPhone; clarify Topstep's current personal-device, authentication and market-data terms before enabling execution. Verify mobile suspend/reconnect and data freshness.
2. Build production-grade provider-neutral market-data adapter, historical/live chart stitching, reconnect/resubscription, stale data and time-zone handling; reuse TradeCanvas. Prefer supported SignalR library for production.
3. RR Paper Trading: live data, RR-only simulated orders, separate account/trade domain, shared workspace/risk/checklist/analytics, no broker orders. Verify fill semantics and session continuity.
4. Broker execution only after explicit approval and security/compliance review. Require secure authenticated application access, personal-device execution, broker-managed protection, verified account/position/order reconciliation, no blind retries, clear Practice/Combine/XFA distinction, independent execution locks and disconnect safeguards.
5. Mobile-optimized workspace/PWA using shared logic, no Windows companion unless direct browser architecture proves unsuitable.

Pending public distribution licensing and market-data rights; not validated by passing technical diagnostics.


### Live chart control refinement

Stored-provider connection confirmed by the user. Native fullscreen, range navigation, Go to Date and clock are enabled in Live only; do not turn on range-driven timeframe switching beyond the bounded supplied data, native market/connection status without a native feed, depth or broker execution. Display formatting now follows the server-backed profile date/time settings, retaining chart-specific time-zone overrides. Actual browser rendering and native clock format need acceptance testing.


### Streaming acceptance issue

User confirmed stored connection, history, and price quotes, but chart froze with zero accepted trades and many rejected events. Support documented single objects and independently reported batched market payloads; sparse quotes are normal. Preserve actual trade-based OHLCV, do not fabricate volume from quote messages. Live feed report exposes only allowlisted counts/rejection reasons and last candle time, no raw payloads or credentials. Verify actual incoming stream and disconnect behavior before paper execution.


### Temporary Paper Trading (first execution milestone)

User confirmed the batched streaming fix works on desktop. Live now offers an explicit temporary Paper Trading session on the currently selected contract. The same TradingOrderPanel, TradeCanvas order/position overlays, order draft validation, position/fill accounting and trade history component serve Virtual and Paper. RR owns all simulated execution; broker order APIs remain absent. Paper orders evaluate individual fresh, forward-observed market trades after submission; market and stop fill at the observed transaction price (including gaps), limit/target allow price improvement. One net position and one working order; scale in/out, SL/TP, BE, cancel/modify and close; no implicit reversal. No spread, queue, liquidity, fees or latency model. Paper execution never evaluates historical candles or buffered startup trades. Reject stale timestamps; suspend exposure/working orders on disconnect, long feed gap or rejected trade messages. Resume explicitly only with fresh trades on the same contract; no inferred fills during interruption. Temporary results in browser memory only, export JSON, confirm discard on explicit end, browser unload warning. No persistent balance, accounts, shared risk/checklist or review yet; those are next milestones. No broker order execution or processing after the browser tab closes.


### Paper timestamp safeguards

User's MGC acceptance exposed repeated suspension on individual timestamp outliers while quotes and trades continued. The actual source/receipt offset was not captured in the original screenshot. The simulator now distinguishes arrival freshness, bounded source clock skew (absolute 15 seconds) and source ordering. Individual outliers are excluded from execution; suspend active risk if no eligible trades for 15 seconds, a clock rollback, connection interruption or rejected trade payload. New/modified orders and protection use both action receipt time and last observed source timestamp, never compare unrelated clocks as a single cutoff. Cancel clears a suspended session when flat and no order remains. Feed report v3 includes numeric timing counts/offsets and suspension reason, no credentials. These are temporary simulator safeguards, not proof of provider latency or production execution fidelity.


### Paper chart interaction acceptance

User confirmed simulated fills but not active position lines or SL/TP. Pinned TradeCanvas `Chart.ts` constructor sets TradingManager enabled and installs interaction handlers based on `features.trading`; `setFeatures` does not install these handlers or enable that manager. Use the same initial headless chart options as Virtual Trading even for read-only Live. The separate widget `trading:false` prevents native execution. Active paper state and matching symbol gate overlays and callbacks, clearing host state when inactive. No remount required. Verify actual active position, pending order and draggable protection on Babylon.


### Offline workspace development (current focus)

User needs to trade in TopstepX during market hours and reports API testing logs them out. Do not require a Topstep connection for ordinary UI development/acceptance. Live Workspace defaults to an explicit offline Demo source. Generated one-minute history and continuous synthetic transactions run entirely in the browser, share the live candle aggregator and temporary paper execution engine, use distinct RR-DEMO contract identities and clearly labeled prices/account/export. No provider auth, REST, WebSocket, real orders, market-data persistence or journal imports are performed by this source. Real Topstep connections remain opt-in with existing secure access gate; no changes to scheduled journal imports. Demo works on the normal HTTP address without credentials. A compact connection/session status strip, account-like realized/unrealized P/L and workspace view provide the basis of the final layout; technical counters are under Feed details. Persistent paper account management and risk/checklist integration are the next milestone; demo results must remain separate from real-data paper and journal accounts. Design future normal workflow around an authenticated RR user selecting configured accounts, not repeated API-key entry. Actual general RR authentication and broker execution remain deferred; never bypass the existing token-issuance security gate.


### Offline acceptance: first execution group

User reports market entry, SL/TP drag and modification, scale-in average/quantity, scale-out realized P/L and chart close passed. Pending-order, multi-chart/viewport, expanded workspace and interruption tests remain unverified. Reported only market choices and a flashing ticket on scale-in/out. Paper menu now adds valid pending choices for open positions when no order is working; at exact market price adjacent tick alternatives are explicitly labeled, not silently shifted. Ticket retains all pending-order submission locks with compact transient status and stable layout. No Topstep authentication required for further tests.


### Compact ticket and manual price scaling

User requested removal of reserved status space and routine success feedback. Show delayed market-order overlay after 1 second only, retain cancel and submission locks, report actual errors. Live price axis reset traced to full setData on forming bar replacement; use pinned TradeCanvas appendDataBar same-timestamp update API, including higher intervals. For late corrections or bounded window rollovers, preserve manual Y range on same-contract replace while respecting the chart's new X anchor. User suspended four-change batching during acceptance. No Topstep session required.


### Ticket selection and menu priority

User requested returning to previous order type after pending submission and placing RR chart context actions first. Chart orders are one-shot and leave the panel draft intact; successful ticket-origin pending orders restore the prior explicit type/price, default Market when no prior draft exists. Limit/stop details and drag state remain independent of ticket preferences. Shared behavior across Virtual and Paper; existing order locks stay in effect. Native chart commands remain below host actions. No Topstep session required.


### Live session continuity

User requested continuing Live and Paper Trading while switching browser tabs or browsing other RR pages. After first opening Live, a stable app-level host keeps the session, access key, feed, simulated orders, positions, completed trades and ticket state in the same RR tab. Navigation does not reauthenticate, abort, discard or suspend. Detach visual chart grid when not viewing Workspace to avoid hidden chart rendering and global hotkeys; capture its existing host layout and restore it from an in-memory snapshot for the same connection generation/contract, with current bars and canonical execution overlays. If snapshot capture is unavailable during restoration, keep the last valid snapshot. Diagnostics remain unavailable while the feed is connected to avoid extra provider login. Genuine data interruption, clock changes, malformed trade payloads and sustained 15-second absence of eligible trades still suspend; visibility itself does not. A translucent order-ticket overlay explains suspension and offers resume (when fresh) and cancel. Closing/reloading the tab still ends temporary in-memory session; browser may freeze/suspend background work and trigger a real data gap. No server execution or broker changes. Browser acceptance pending.


### Multi-market execution priority (2026-12-02)

User approved multi-market Virtual Trading before the redesigned provider-connected Live workspace. See [MULTI-MARKET-EXECUTION.md](MULTI-MARKET-EXECUTION.md) for active chart routing, one shared reveal clock, per-market books, source provenance, versioned checkpoints, account-wide risk and acceptance. First pure execution foundation is implemented; existing UI/checkpoint still single-market until integration. Use a finite normal backtest over verified overlapping imported data for testing. Do not build persistent local paper accounts or weaken Live security. Later Live shares the Virtual workspace layout with visible RR sidebar, provider-grouped eligible execution account selector, explicit Connect/Disconnect and independent opt-in trading permission in provider settings. Practice-account API execution is the first provider-connected target, not a new local simulation product.


### Provider account read model (next Live milestone)

Implemented read-only account discovery after explicit connection using the existing browser token; no extra login. Accounts are grouped by the connected provider and no account is selected automatically. The documented ProjectX Account/search response includes balance, canTrade and isVisible but no trustworthy Practice/Combine/XFA classification. Do not treat name or canTrade as proof of Practice eligibility. Select an account to read its open positions and orders using Position/searchOpen and Order/searchOpen; manual Refresh obtains a new snapshot, not a real-time synchronized book. Malformed/cross-account data fails closed; old selection/disconnect invalidates in-flight results. Disconnect clears account display. Offline Demo offers isolated synthetic sample accounts to exercise selection and details without provider traffic; independent of temporary simulation. No order APIs, real-time User hub reconciliation, persistent broker accounts, or execution yet. Sources: https://gateway.docs.projectx.com/docs/api-reference/account/search-accounts/ ; https://gateway.docs.projectx.com/docs/api-reference/positions/search-open-positions/ ; https://gateway.docs.projectx.com/docs/api-reference/order/order-search-open/ ; https://help.topstep.com/en/articles/11187768-topstepx-api-access . Topstep policy still requires personal-device order flow and prohibits server order relay. Browser acceptance pending.


### Account synchronization (read-only)

Selected accounts subscribe to the documented User hub account/order/position/trade notifications using the existing market session token. Notifications invalidate the account read model; do not merge speculative deltas. Reconcile against validated Account/search and open positions/orders snapshots, coalesce bursts (automatic starts at least 3 seconds apart), poll every 20 seconds, back off after read errors, and reconnect the User hub independently with bounded retry and heartbeat timeout. Account/market disconnection and selection changes invalidate old results; no auto-authentication, order endpoints, or atomic snapshot guarantee. UI marks updating/stale data, connection state and last snapshot time using profile display formatting. Demo offers synthetic external changes and stream interruption/restoration controls; no provider traffic. User accepted prior static account UI on Babylon; new stream and actual provider payloads remain unverified. Reference: https://gateway.docs.projectx.com/docs/realtime/ and https://gateway.docs.projectx.com/docs/getting-started/rate-limits/.
