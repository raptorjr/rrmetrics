## Read-only representative continuous-history preview

- The preview chart fills its modal panel. A separate sizing wrapper keeps the canvas visible when TradeCanvas sets its host position and when the modal resizes.

- Connections → History collection offers daily preview for completed market candidates. Uses local native candles and recorded rollover offsets, complete observed hourly sessions where supported, and validated holiday splits. Explicitly not TopstepX-equivalent; no automatic activation, order prices, live chart changes or new intraday stitching.

## Full-width Live charts from Topstep REST

- Remove outer Live frame and page padding. Populate shared TradeCanvas picker from provider Contract/available, lazy-load exact-contract candles and periodically replace forming bars via REST. Multi-pane layout, drawings and indicators reuse Virtual controls; saved provider layouts accept actual provider symbols. Existing journal token stays server-side; no new login, WebSockets or order operations.

## Live workspace aligned with Virtual Trading

- Replace the standalone REST mirror dashboard with the shared Virtual workspace header, account selector, 300px trading sidebar and collapsible history. Top-left Unlock, direct account selection, exact-contract market selector and disabled shared order/position controls; no market feed or broker mutations. Normal Live no longer mounts experimental charts/Demo/diagnostics.

## REST mirror rate-limit handling

- Distinguish RR's cooldown from a Topstep HTTP 429; honor provider Retry-After, automatically recover, mark retained data stale and suspend risk evaluation. Conservative adaptive polling budget, no new provider session.

## Live advisory personal risk and strategy

- Reuse the Virtual Trading risk profile and strategy checklist panels in explicit monitor-only mode for each selected real account. Absolute USD daily P/L preview requires complete current-day provider execution evidence; unknown metrics remain unevaluated. Manual strategy drafts are temporary and never attached to external fills. No additional provider calls or order mutations.

## REST-only Live account workspace and execution history

- All monitored positions and orders or selected account in a dedicated read-only workspace. Partial fill details and exact provider IDs; unavailable states shown. Rotating rolling 24-hour execution-leg history using existing token, same bounded request budget, correction/void display and no journal writes.

## Topstep mirror REST-only safety correction

- Disable User hub after a live test logged out TopstepX. Remove the mirror stream toggle and reject cached client requests server-side. Preserve independent monitor preferences and use adaptive REST polling with rate-limit headroom. No importer changes.

## Topstep account mirror User stream

- One read-only stored-token User hub per monitored provider, same-origin event relay, event-triggered bounded REST reconciliation, fallback polling and independent saved monitor account preferences. Session-local execution events deduplicate by account/trade identity; journal importer unchanged. Additive preference table only. Market and order APIs remain disabled in mirror.

## TopstepX account-only mirror

- Default Live workspace now reads actual visible active Topstep accounts, balances, positions and working orders using the journal's existing token inside Babylon. No new login, market feed, order operations or journal writes. Independent account selection and bounded snapshots; expired/rejected sessions stop. Experimental chart/Demo workspace retained separately. Actual coexistence pending user verification.

## Combined Live Demo workspace acceptance milestone

- Reuse Virtual personal-risk and strategy panels with account-wide Demo risk checks, exposure cancellation, explicit overrides and synthetic fill checklist evidence; retain exits. Add deterministic synthetic price controls and confirmed reset to flat. Separate profile-persisted visual layouts for Demo and provider with explicit save and exact-contract restore. All actual provider orders remain disabled; no schema migration.

## Live workspace parity and Demo responsiveness

- Immediate authoritative Demo snapshots on acknowledgments and fills, unchanged line objects retained on price-only updates, multiple working orders per instrument, reduce-only reservations, SL/TP and partial fill reconciliation, account-wide open positions/orders, equity, execution history and debug log. Actual providers remain read-only; no schema or order API changes.

## Offline Demo provider order management

- Demo Practice supports market/limit/stop, pending drag/cancel, explicit linked SL/TP, scale/reduce/close using shared order ticket and chart intents, independent per-contract synthetic books and provider-owned snapshots. Actual providers and other sample accounts remain read-only. No order API or database migration.

## Live read-only account chart overlays

- Exact-contract account position and working-order lines use the shared grid; lock drags, hide management buttons, retain provider ownership, and clear on selection change/disconnect or failed snapshots. Unsupported price types remain in account details. Demo uses near-market MNQ position/stop and MGC order and external changes. Temporary Paper remains independent and hides provider overlays. No execution or database migration.

## Multi-market Live chart foundation

- Connect one browser session and Market hub to multiple explicitly chosen futures markets, with exact contract routing, independent histories/quotes/candles and freshness. Reuse shared chart grid for symbol selection and active chart readout; live layouts restore without historical provenance. Offline Demo defaults to three markets. Account reader remains shared; temporary Paper remains scoped to its initial market and cannot be routed to other charts. No broker execution or schema changes.

## Live account synchronization

- User hub notifications trigger bounded read-only reconciliation of selected account balance, positions and working orders, with periodic snapshots and independent reconnect. Offline sample accounts can simulate external changes and interrupted stream. Timestamps follow RR display preferences; stale or updating account state is identified. No broker execution or database migration. Browser/provider verification pending.

## Live provider account selection (read-only)

- Explicit Live connection now provides visible active account selection grouped by the connected provider, balance, and read-only open-position/working-order details. Uses the same session token and only read endpoints; selection and Refresh fetch snapshots, not a synchronized execution book. No automatic selection or Practice classification. Offline Demo includes separate sample accounts for UI development; existing temporary simulation and Virtual Trading remain independent. Disconnect clears account state and late responses cannot populate another account. No database or execution changes. Browser acceptance pending.

## Shared RR indicator preferences and Volume legend

- Sessions and both Volume placements use profile-owned Inputs, Style and timeframe Visibility settings. Existing layout settings initialize a missing profile entry once (first saved instance in layout order); thereafter profile preferences take priority. Changes commit on confirmed settings-dialog edits, not previews; all currently open matching charts update, and added, restored and unparked charts inherit preferences. Presence, manual hide/show, order and pane geometry remain local. Overlay and separate-pane Volume share common inputs; overlay height is retained independently. The authenticated API updates one indicator at a time in existing chart-preference storage; failed writes are visible and retryable. Native layout undo cannot replace authoritative shared preferences. No schema migration.
- The built-in header's Vol readout is disabled in RR's shared chart workspace; Volume's own legend shows the selected or latest bar volume with native compact formatting and, if enabled, its moving average. Overlay legend reads only one candle and a bounded trailing period, without allocating a second history series. Browser acceptance pending.

## Volume as a native indicator

- Virtual and Live charts start with a native Volume overlay in the indicator legend and picker. The legacy chart Volume setting is disabled. The overlay delegates the actual bars and reserved price space to TradeCanvas's existing optimized Canvas 2D/WebGL volume renderer, rather than calculating duplicate history or repainting volume through the price scale. Default colors follow the candle theme; explicit indicator colors are independent. Native Inputs offer optional moving average, period, bar opacity and overlay height; Style controls up/down/average colors and line look; Visibility uses standard timeframe ranges. A second native picker entry, Volume (separate pane), gives volume its own scale and pane; switching between those two entries currently means removing/adding the other variant. Saved layouts migrate the old enabled volume setting once, preserve disabled volume and persist the indicator or its removal. No trading or data-provider changes. Browser and package validation pending.

## Simplified Sessions settings

- All session times follow the chart's effective display time zone (profile preference when the chart has no explicit zone); a time zone switch immediately moves the shading. Existing HH:MM inputs are retained as entered and now interpreted in that shared clock, not converted from old per-session zones. Old zone fields and standard-session name overrides are ignored. Asia, London and New York have fixed names; custom slots retain their own names. The native legend lists enabled session names rather than the numeric background opacity. Other styling and visibility controls are unchanged.

## Sessions custom indicator

- Sessions is listed under Custom Indicators in the native TradeCanvas picker and is registered before layout restore on every shared Virtual/Live chart. Inputs configure Asia, London, New York and three disabled-by-default custom slots, names, HH:MM start/end, IANA time zones, weekday inclusion, labels and opacity. Style uses native per-session background/boundary colors, visibility, line dashes and common width; the native Visibility tab filters intervals. Shading is genuinely under the candles on Canvas and WebGL, with clear foreground boundary lines and small top labels. No price values or autoscale contribution. Sessions use original revealed timestamps and independent DST zones, handle overnight windows and collapse historical gaps, with no price look-ahead. Intraday timed bars only; the fixed number of native input slots can be extended by adding another indicator instance. Invalid time/zone inputs leave that slot hidden. No broker or execution changes. Browser acceptance pending.

## Silent replay autosave

- Successful automatic saves no longer append a status to playback/navigation guidance. Save failures, revision conflicts and optional concentration-evidence save warnings remain visible. Explicit Save & exit retains its in-progress label and existing save-before-exit safeguards. No changes to persistence, save cadence or the legacy workspace (already silent on success).

## Cash-limited virtual accounts

- Virtual replay accounts use a non-overridable cash capital limit. At completed execution marks, protections and existing reductions retain priority; once marked equity is zero or below, cancel all working orders, permanently latch the failure, and close every currently marked position at its verified close. A lagging market is liquidated on its first subsequent verified source completion; during pending liquidation no new exposure, manual order changes, rewind or restart are allowed. The failure survives save/reopen, remains final if delayed liquidation produces positive cash, and prohibits Practice continuation. An already insolvent saved open session settles at its restored mark without rewriting earlier trades. V2/V3 checkpoints preserve the failure clock and verify forced close prices and first eligible timestamps against original Parquet sources; legacy V1 single-market playback applies the same equity rule at its current mark and existing flat-balance exhaustion guard. This is completed-candle cash simulation, not broker margin, intrabar liquidation, a balance floor or independent server re-execution. Realized loss can exceed starting capital on a price gap. Browser acceptance pending.

## Stable replay open-position information

- Supersedes the previous short-gap warning suppression: replay Open positions now uses a fixed information tooltip next to its heading and accurate per-position P/L hover details. No conditional stale-price footnote or asterisk is rendered in the normal replay workspace, including when paused or during long gaps. Other consumers retain the existing default presentation. Real last completed price, execution freshness, close eligibility, P/L and the separate actionable selected-market warning remain unchanged. No database or execution changes. Browser acceptance pending.

## Stable open-position mark warning

- The Open positions / Working orders panel no longer flashes its stale-price asterisk and footnote for ordinary short source gaps during playback or bounded navigation. The presentation uses the existing short-gap age limit (one source interval, capped at 300 seconds); paused stale marks and longer gaps still show the existing warning. Actual last completed mark, unrealized P/L, freshness validation, close eligibility and action alignment remain unchanged. Live and other users of the shared panel are unaffected. Browser acceptance pending.

## Replay actions during short source gaps

- A Babylon action trace showed a three-contract GC long, a valid Limit Sell 1 at 4149.8, and rejection solely because GC's last 10-second source candle completed 10 seconds before the merged NQ/GC clock. While playing, a price-sensitive manual action may now align under the existing execution lock to the next verified tradeable source completion, only when both the current mark's age and forward adjustment are within one source interval (maximum 300 seconds). Process intervening execution/risk normally, then verify the exact position and working-order identity, chart synchronization and current eligibility before applying the unchanged requested action. Revalidate price and risk at the new mark; do not convert a reduction to entry if its position closed. Fresh marks use the original path; paused stale marks, genuine gaps, terminal markets, risk pauses and navigation conflicts remain blocked. The action may advance the replay clock slightly ahead of normal pacing; it is not retroactive. Diagnostics record actionAlignment and actual outcomes. Browser verification pending.

## Rolling replay chart-action diagnostics

- The normal Virtual Trading workspace (shared V3 and legacy V1 compatibility) now automatically maintains a tab-local rolling action trace while mounted. **Copy debug log** beside Fullscreen copies a versioned JSON snapshot plus up to 300 recent records (100,000 serialized entry characters, oldest evicted; oversized entries explicitly truncated). No timers, per-tick market-data recording, persistence, telemetry, database writes or extra chart renders. Pointer down/up/cancel and sampled wheel gestures, chart identity/focus/symbol/timeframe and native trading state, menu construction and selection (including guard rejections), emitted modify/cancel/close and unsupported native placement/reverse intents, workspace requests, validation failures, simulated execution changes and overlay application are captured with simulated clocks and small whitelisted facts. V3 attempt IDs correlate asynchronous rejections and results; legacy traces expose its compatibility guards. Source keys, historical timestamps and simulated prices/order IDs may be present even in blind Practice; reports are copied only on explicit click, contain no intentionally collected credentials, full strategies, arbitrary DOM text or broker payloads, and should be shared only for diagnostics. Clipboard fallback provides selectable text for insecure HTTP and fullscreen. Copying does not clear the trace; closing/reloading the workspace does. This is host-side tracing rather than internal TradeCanvas hit-test or pixel recording; a gesture with no corresponding event identifies a likely chart-side issue but cannot establish its precise internal cause. No order/risk or chart policy change. Temporary acceptance preview and Live remain uninstrumented. Browser clipboard and interaction acceptance pending.

## Shared replay trading-day rollover

- Shared V2/V3 replay attributes fills and completed-trade daily metrics to the historical trading day at the source candle's completed boundary minus one second. A bar ending exactly at 18:00 New York belongs to the old day; a bar completing after it belongs to the new day, even if its raw start is earlier. OHLC does not establish an intrabar fill instant. The recorded prices, fill timestamps, original trade durations, totals and immutable risk evidence remain unchanged. The shared engine now advances across straddling bars with enabled risk; reductions/protective exits and settlement are evaluated before same-frame additions, and current-day locks cancel working exposure. Risk calculations, server checkpoint verification, Today/Month and Practice Calendar cash/count attribution use the verified source interval. Legacy V1 keeps start-time attribution; V1 upgrades with historical crossing fills remain on the compatibility path. Earlier unrestricted shared-engine fills spanning rollover can therefore appear in a different daily bin after this change; no aggregate P/L is changed. Existing historical locks and overrides stay append-only. No schema change, actual intrabar sequencing or broker-risk guarantee. Browser acceptance pending.

## Replay statistics consistency

- Completed-trade win rate excludes breakeven trades consistently in replay workspace, session/account list, shared Dashboard/Analytics and daily Calendar. Account summaries carry exact win/decisive counts rather than reconstructing them from percentages. Breakeven trades still count toward trade count and expectancy.
- Classic V2/V3 analytics projection retains verified reveal time and saved trade order, preserving original entry/exit timestamps for durations and date grouping. Cumulative P/L, drawdown and streaks follow actual reveal order, including mixed execution intervals; pooled independent backtests remain completed-trade statistics, not an account equity model.
- Replay weekday charts use the same historical Calendar exit-day classification, including the 18:00 New York Practice trading-day rollover. Classic historical dates retain the existing New York civil-day grouping; imported accounts retain their existing weekday conventions. No persisted execution changes. Browser acceptance pending.

## Verified paged V1 execution upgrade

- Opening an active V1 session attempts a server-owned, owner/revision-scoped conversion only when the original paged historical source and absolute cursor can be verified, fills reconcile with the same source, risk/strategy evidence remains valid, and the saved layout and Practice eligibility are compatible. V3 adds exact market/instrument/reveal attribution to completed trades and preserves all original trade values, IDs, fills and evidence; position and working-order state is preserved with explicit queue intent. Changes are atomic with the checkpoint revision. No schema change. Legacy content-hash/aggregated, ambiguous/incompatible, read-only and unverified periods remain untouched on their original engine, with a compatibility explanation. Babylon migration acceptance pending.

## Shared execution for new single-market sessions

- The V3 queue-aware persistent engine now accepts one to six sources. New unambiguous single-source backtests, single-root Practice and MNQ-only development Practice use the same execution, batching, chart, risk and persistence path as multi-market sessions. A sealed V1 Practice period may begin a new V3 month only if its old instrument matches the single frozen required root (MNQ for development); prior history is not modified. Existing V1 checkpoints, ambiguous-source single-market selections and older unfrozen/multi-root V1 Practice continuations retain compatibility routing pending a verified migration/selection path. Single-book sessions retain covered read-only context charts; MNQ development accounts remain restricted. No database schema change or automatic conversion of existing trades. Babylon verification pending.

## Batched multi-market playback

- Babylon baseline at 1200x (two 10-second sources, flat) observed 359x: 1,191 frames, 1,191 chart readiness blocks and 97.9% of recorded loop-plus-wait time in scheduler waits. Normal playback now checks chart readiness at the published clock, executes up to 20 chronological frames or an 8 ms work budget under one mutation lock, and publishes only the final valid cut. Risk, settlement and concentration evidence are handled per frame; pause, failure and completion stop advancement. Reuse the verified frame for budget and execution rather than reading it twice. Existing scheduler cadence, playback gap charging, save guards and manual navigation remain. Babylon rebenchmark pending.

## Opt-in replay performance baseline

- Persistent multi-market workspace exposes a temporary browser-console capture (`rrReplayPerformance.start()`, `rrReplayPerformance.report()`, `rrReplayPerformance.stop()`). Reports active playback throughput, scheduler waits, chart readiness blocks, chart-history/overlay updates, historical page fetch/cache activity, duplicate frame lookup, terminal lookup, risk/execution, publishing and saves. No account IDs, prices, trade records, telemetry or persistence; no playback pacing or execution changes. Timings are elapsed, nested/overlapping stages, not exclusive CPU percentages. Baseline Babylon measurement pending.

## Adaptive replay speed estimate

- Backtesting and Practice now estimate one active market hour using completed normal-playback progress and elapsed browser time, with smoothing and an explicitly labelled theoretical target until measured. Changing speed can provisionally use the last observed throughput ceiling; pause retains the last measurement. No execution pacing or persistence changes.

## Replay price marker colour

- TradeCanvas price-axis last-price marker and line now follow the forming OHLC candle's open, rather than the previous tick or previous candle close, consistently through host replay updates, timeframe changes and historical jumps. Existing custom marker colours remain available.

## Stable replay trading controls

- Separate temporary playback/navigation availability from the displayed state of the order ticket, Personal risk and Strategy controls. The risk status no longer changes to Waiting for replay during routine navigation. Actual order and mutation guards, risk restrictions, invalid draft indications, and native disabled states remain enforced; paused market gaps still visibly restrict trading.

## Tradeable candle alignment

- Manual pause and paused market selection advance to a nearby tradeable completion in the selected market, processing intervening executions normally. Before trading, slider seeking snaps to the nearest eligible completion. Automatic alignment is limited to one source candle interval and at most five minutes; long market gaps and terminal boundaries remain explicit. No backward adjustment after trades or automatic advance following a risk pause.

## Replay market availability hint

- Suppress the transient no-new-candle hint during playback and navigation. Show it when paused on a genuinely non-current market frame; terminal-market notices and all stale-price execution guards remain unchanged.

## Replay candle boundaries and jump viewport

- Previous candle targets the selected market's actual prior completion, not an unrelated market's intermediate clock. Go to and slider jumps retain each chart's zoom, manual price scale and relative candle position rather than scrolling to the default …20418 tokens truncated… with explicit chart time-zone overrides retained. Live restores native fullscreen, range navigation, date navigation and clock while keeping RR execution/replay, unsupported range-driven intervals and native feed status disabled. Virtual restrictions unchanged. Native market/connection status not enabled because RR owns the stream and does not provide authoritative market session metadata yet.


### Live feed corrections

Decode individual and batched GatewayTrade and GatewayQuote payloads, distinguish legitimate sparse quotes from rejected data, aggregate actual trade volumes only and preserve candle snapshot identity for quote-only updates. Show feed status separately when trades/candles have not arrived, and copy a sanitized feed report with batch counts and rejection categories. Disconnect is a separate button outside the connect form; invalidate session before abort. Actual live message shape and chart updates require acceptance testing.


### Temporary paper execution

Live chart acceptance confirmed by user. Added opt-in temporary RR-only paper session using streamed transactions and shared Virtual order panel, fill accounting, chart intents and history. Market/stop use observed trades, no inferred historical or gap fills; stale/hidden/disconnected exposure suspends until explicitly resumed on the same contract. Export or discard temporary session; no database/journal writes, broker execution, fee/liquidity modeling or personal risk/strategy enforcement yet.


### Paper timing correction

Do not suspend on an isolated source timestamp outlier; reject it and wait for an eligible observed trade, suspend if eligible updates cease for 15 seconds. Bound provider clock skew, separate source timestamp watermark from action receipt time, preserve original fill timestamps, clear flat suspension after cancellation and expose sanitized timing diagnostics. No broker execution or persistence changes.


### Live/Paper chart overlay initialization

Initialize TradeCanvas's headless TradingManager and pointer handlers when the Live grid is constructed, as in Virtual Trading. Switching on the runtime chart feature after construction does not enable its internal manager or register drag handlers in pinned 7885cb9. Native widget execution remains disabled; RR guards all host intents and clears orders/positions outside the active paper session. Do not recreate the grid on starting/ending Paper Trading or disable its initialized overlay capability on each mode change. No broker operations or library version change.


### Offline Live workspace

Default explicit Demo source generates synthetic tick-aligned history and streamed trades in the browser, without provider authentication, REST or WebSockets. Share actual live chart/paper execution components and distinct demo identity/export. Condense connected controls into a status strip, move feed details behind an optional disclosure, add expanded workspace view and compact temporary account metrics. Existing Topstep access gate and imports unchanged. Demo requires no API key or secure origin; no broker orders or persistent trade data. Desktop acceptance pending.


### Paper trading acceptance refinements

User passed all six initial market execution/SL/TP/scale/close tests in offline Demo. Paper chart menu now exposes valid order types for scaling while a position is open, filters quantities by net-position constraints, and offers explicitly labeled one-tick-away pending prices when clicking exactly at market. No new order choices while a working order exists; stale menu state and latest-price validation still gate submission. Virtual menu behavior unchanged. Shared order panel has an opt-in stable market-pending presentation for Paper: retain submission locks and cancellation, avoid large transient card and opacity flash, reserve a compact status row and consistent position metrics. Actual browser acceptance pending.


### Compact Paper order feedback and Live price scale

Restore compact ticket layout: no permanently reserved market-pending status row, no routine success text. Keep actual order lock; show a translucent non-layout overlay with cancellation only when a market order remains working for one second. Rejections remain visible, normal pending limit/stop controls unchanged, Virtual ticket behavior retained. Live chart updates use widget incremental same-time last-bar replacement and append, avoiding full reload per trade. Detect older corrections and rolling retained history; preserve manual price range on same-series full reload while keeping the new horizontal anchor. No package upgrade or broker access. Browser acceptance pending.


### Order ticket selection and context action priority

Both Virtual and Paper retain the ticket's selected type, draft price and quantity when an order is submitted from the chart or closed through a chart action. A successful pending order submitted directly from the ticket restores the previous type/price selection (Market fallback if no earlier draft is available). Working order details remain separate; dragging a pending order never rewrites the next-order draft. Keep all existing validation and single-working-order locks. TradeCanvas host chart actions are prioritized above native chart commands, with a separator; other menu ordering is unchanged. Offline acceptance pending.


### Live navigation continuity

Keep a single Live session host mounted after first visit across journal/Virtual page navigation and Live Diagnostics tab. Remove visibility-only suspension and navigation discard guard. Detach and restore chart layout in memory while retaining the market stream, temporary simulator and ticket state. Diagnostics require disconnecting active feed. Preserve interruption/freshness guards and unload warning; show resume/cancel overlay over ticket on genuine suspension. No persistence across reloads or broker changes.


### Multi-market historical acceptance preview

Explicit action on normal Backtest sessions opens isolated temporary execution over verified overlapping imported markets, with bounded data, merged completed-bar clock and per-market orders/positions. Chart selector and active chart route the shared ticket; chart order actions bind to their own market. Compact account-wide positions and orders include close/cancel actions; redundant instrument/last-close row removed in preview. Account state remains unchanged, preview export only; no risk/strategy enforcement or saved-session integration yet. See MULTI-MARKET-EXECUTION.md.


### Replay manual price scale

Pin TradeCanvas preview `d0a3df71e32f9d4d09a7fcaa70d6a4770dc23923` (TradeCanvas PR #19, tested and merged). Host-owned same-market series replacements/timeframe resampling retain manual price-axis range and mode. Different market changes continue to clear and refit the chart. Browser confirmation remains needed.


### Live provider connections and transport selection (2026-12-04)
Trusted-browser unlock, a Connections dropdown, per-provider Live availability, grouped accounts with profile-backed last selection, independent provider sessions, and explicit REST or WebSocket transport. WebSocket mode adds provider market ticks and User change notifications to the shared workspace, while retaining REST history and authoritative account reconciliation. Order controls remain disabled. New additive SQLite tables store provider availability and last selection; browser trust is a signed HttpOnly cookie, not a stored access key. Actual provider/browser validation remains required.


### Live workspace parity — history and presentation
Shared chart theme scope includes Live; session labels move to the bottom of the plot. Shared history header stays visible while expanded, and Live uses the existing round-trip reconstruction and Virtual execution table. Raw open, voided and unreconciled fills remain separately inspectable. No journal records are written.

WebSocket status and diagnostics: independent market-only test mode, distinct account/market health, sanitized failure reasons and chart reconnect without layout reset.

Live chart layouts autosave when changed after a successful load/restore, with an explicit save and best-effort flush before switching providers or disconnecting. No overwrite of saved incompatible layouts by automatic saves.

Disconnected Live workspace hides the fallback market/delivery toolbar, leaving the chart placeholder to fill the available space. Connected loading/fallback controls remain available.

Live streaming: reconcile the initial partial candle against its exact completed REST candle, rejecting overlapping late trades. Regular supported CME/COMEX schedules separate Topstep trading cutoff and exchange closure; known scheduled market closure waits for reopening using existing authorization. Holiday/contract-specific overrides are not implemented. No authentication or execution changes.

Live streaming seeds the initial candle from the fresh partial REST bar, retaining its open and extrema. Incoming trades update price and extrema; overlapping volumes are not summed and remain provisional until completed-candle reconciliation. Each contract uses its own REST request minute, including queued requests crossing minute boundaries.

Live chart startup hides the temporary default grid until saved layout restoration completes. A loading state and retry keep restore failures actionable; the grid remains mounted for correct size measurements.

Live uses the native TradeCanvas connection and market status indicators with host-fed state. Routine chart diagnostics and account refresh move into Connections → Diagnostics; autosave replaces the visible Save layout action. Exceptional layout/connection errors retain actionable recovery. Virtual and demo chart chrome remains unchanged.

Provider Live diagnostics can copy the actual per-chart drawing IDs and anchor coordinates, with symbol, timeframe, magnet mode and drawing sync flag, without normalizing through saved layout capture. Use to diagnose reported mismatched horizontal ray prices.

TradeCanvas preview 38c77f5 provides magnet-aware price crosshair and axis labels before drawing placement; normal pointer and freehand placement stay unchanged.

Provider Live loads native completed intraday history by timeframe and requests older pages near the left edge, with bounded shared cache. Recent candles still come from existing minute snapshots; overlapping initial buckets are replaced rather than summed. Daily/custom intervals retain old resampling pending alignment verification.

Live account toolbar shows verified Today P/L and flat-account equity/unrealized. Live statistics show current trading-day closed round-trip metrics when all realized legs are reconciled; unavailable values remain blank, including longer periods and open-position equity pending provider verification.

Native TradeCanvas bar countdown works with host-fed live intraday charts, respects the user's chart setting, and pauses while data is stale or the market is closed. Preview pin 0299086.

Live: construct 2h/4h historical candles from genuine hourly bars aligned with the live minute tail, explicitly initiate initial history for displayed intervals, and clarify loading versus request failure.

Live: native daily candles with approximately one year of initial history, older paging and periodic seven-day refresh. Provider timestamps and OHLCV retained; daily is explicitly polled rather than combining incompatible minute/session buckets.

Shared chart crosshair/tooltip uses compact weekday dates and timeframe-aware clock precision. Live read-only position entry lines and tags follow the same profit/loss/breakeven theme colors as Virtual Trading when account and market data are fresh; otherwise neutral. Daily candle differences remain under investigation.

Same-symbol drawing style synchronization and native return-to-latest navigation via TradeCanvas preview d9fb22f. Live timeframe changes at the latest bar stay at the latest; historical browsing keeps its existing anchor when data is available.

Live daily candle comparison: explicit copy-only diagnostic of the most recent native daily history and chart input, with exact contract, time zone, timestamps and OHLCV differences. No changes to chart data or provider requests.

Live: evidence-only Thanksgiving 2026 hourly session comparison for MGCG27, using one explicitly requested existing historical page. Records confirmed native-vs-TopstepX holiday discrepancy and compares candidate reconstructed OHLCV without modifying chart or account data.

Live: automatically split the verified MGCG27 Thanksgiving 2026 combined daily candle for chart display only when actual hourly history fully reconciles, retaining native bars and explicit diagnostic provenance. Other contracts/dates remain unchanged.

Live: date-selectable daily session comparison for the active daily chart, including nearby native and chart OHLCV and DST-aware hourly session hypotheses. Evidence only; no additional automatic provider requests or candle changes.

Session indicator labels move below the measured OHLCV and indicator legend stack, retaining overlap and minimum-width checks; palette changes are implemented in the shared TradeCanvas fork. Pinned TradeCanvas preview 5633f48 (PR #30; CI, tests and publication passed). Browser visual verification remains pending.

User Hub diagnostics under Connections report per-type cumulative events, last event/relay/REST receipt times and a sanitized copy report. No change to polling cadence or provider order operations.

Read-only pending orders update directly from validated User Hub events; REST remains canonical with race-safe reconciliation and fallback. Diagnostics report applied, pending, rejected and conflicting projections. Positions and account balances remain REST-only.

User Hub diagnostics now include bounded, sanitized reasons and field-type evidence for rejected order payloads. Existing validation and REST fallback are unchanged.

Provider Live native chart status now shows regular-hours market opening/closing and independent Topstep cutoff countdowns, with compact labels on narrow charts and distinct scheduled pause, polling, live and genuine disconnected states. No provider calls or trading changes; special schedules remain unverified.

Fixed shared chart status-bar CSS hiding both host-managed market and connection indicators in provider Live; replay/demo visibility remains unchanged.

Shared Live/Virtual Trade history disclosure now places a right/down chevron immediately before the label and removes the redundant Expand/Collapse text. The full-width header remains a keyboard-accessible toggle.

Live statistics Month and Account now read the selected physical provider account's imported journal executions by exact connection/account ID; Today retains live evidence with imported fallback. Shared reconstruction, local 30-second refresh, no duplicate addition or provider calls. Imported/partial/unavailable history explicitly identified; automatic account enrollment and stream persistence remain subsequent work.

Live statistics keep the period/source label on one line, move imported-history freshness and caveats into its tooltip, and reserve the optional closed-trade P/L row across all scopes when required. Removes the scope-dependent footer height; preserves visible partial/unavailable history labels and the existing data sources.

Provider Live loading/disconnected chart area no longer renders the obsolete fallback market selector and delivery label. TradeCanvas remains the market selector when ready; internal read-only sidebar focus fallback and provider requests are unchanged.

Live Trade history now reads selected-account canonical database history with Today (default), Month and Account scopes, server-side 25-trade pagination, expanded raw executions and separate paginated other executions. Reuses journal statistics reconstruction, retains rolling provider history only for risk and current Today statistics. No additional provider requests or history writes.

Live Trade history Month and Account display centered, chart-inspired date markers at each change of exit trading date (18:00 New York rollover). Each page starts with its date marker; Today, Virtual history, trade counts, fills and pagination remain unchanged. Visual acceptance pending.

Live statistics now owns the shared Today/Month/Account selection for trade history, removing the duplicate selector. The history header identifies the requested period and shows counts only for that period. During local fetches retain the previous same-account table with a labeled loading state and disabled interaction, replacing it when the new response arrives; errors are labeled and no old account data is shown. Reset pagination on period change; preserve disclosure state. Virtual statistics remain locally controlled. Different result sizes may still naturally resize the open panel; Babylon visual acceptance pending.

Live chart loading timings: Connections > Diagnostics > Copy chart loading timings captures bounded relative-time trace (layout fetch, serialized REST queue/cooldown, HTTP duration/attempts, provider request+JSON duration, approximate server normalization, cache source, bar counts, client merge/native history load, saved-symbol preload, layout/indicator/viewport restore, grid-ready). No credentials/account IDs, response bodies, candle values, persistent logging, extra provider calls, or change to pacing. Grid ready is layout readiness, not a guarantee all native candles have painted. Actual startup timing measurement and visual acceptance pending.

Live startup optimization (measured baseline: grid ready 6.271s, native MGC daily received 11.060s; 4.598s of 4.785s daily request was queue/cooldown): choose exact compatible saved layout's first market after concurrent catalogue/layout reads, avoiding unused MNQ seed; default MNQ remains for no/incompatible layout. Server successful provider request cooldown 1000ms and client 1250ms (at most 30/30s server per connection, below documented History/retrieveBars 50/30s), still serialized, existing 429 Retry-After and account/provider cooldown retained. Warm catalogue cache hits do not add cooldown. Native daily initial pages take precedence because daily has no minute-derived fallback; defer older prefetch until visible initial history is loaded. No candle cache, authentication, account/risk polling, stream reconciliation or OHLCV changes. New diagnostic baseline and visual acceptance pending.

Live candle scheduling replaces fixed successful-request cooldown with server process-wide rolling admission: max five History/retrieveBars starts per rolling second and forty per rolling 30 seconds across all Live connections (documented provider limit 50/30s). Existing per-connection active lock and account-provider cooldown retained, provider 429 blocks all Live candle admissions for at least 60s or Retry-After if longer, local budget returns distinct chart_budget retry; browser serial queue remains and background REST polling retains 2250ms cadence. Diagnostics separate local throttles from provider rate-limit responses. Journal importer does not request historical bars; unrelated external clients and process restarts are outside this in-memory budget. No candle content changes. Real startup measurement pending.

- December 8, 2026: Add owner/connection-scoped ProjectX exact-delivery metadata registry and versioned roll-map storage foundation. Fresh existing catalogue/exact-lookup observations retain disappeared contracts and dated active status. Additive SQLite schema, no historical candle persistence, automatic roll selection, chart behavior or execution changes.

- December 8, 2026: Add explicit MGC registry setup diagnostic, bounded sample-verified map evidence and idempotent local registration after exact metadata lookup. Reports stored records and map versions; no chart activation or candle archiving.

- December 8, 2026: First MGC continuous Live daily/hourly integration from registered versioned map; exact active G27 quotes and minute tail preserved. On-demand bounded pages with source provenance and existing rate admission; no historical candle storage or other market/timeframe changes.

- Live diagnostics: add a bounded, explicitly invoked MNQ quarterly delivery overlap check. Report candidate volume crossovers and previous-session close gaps without activating a rollover map or saving candle history. Runtime evidence pending.

- Live diagnostics: add a bounded MNQ daily/hourly continuous history comparison prototype using observed quarterly volume crossovers; preserve raw-price provenance and require independent chart comparison before activation.

- Generalize continuous-history resolver tick arithmetic and add explicit offline MNQ regression fixtures. Live activation remains MGC-only; no new data persistence or automatic rollover policy.

- Extract reusable daily rollover candidate analysis and add an explicitly invoked MNQ March holdout diagnostic; ambiguous and missing evidence cannot generate candidate offsets. No automatic map activation.

- Add explicit registration and chart catalogue support for the independently sample-supported MNQ June–December map, alongside MGC. March coverage fallback remains diagnostic-only; unsupported intervals and anchors remain exact-contract.

- Add bounded intraday retention/aggregation experiment for MGC and MNQ; no chart behavior changes.

- Add bounded same-contract intraday retention diagnostic with native 15m/30m coverage; no chart activation.

- Document observed intraday retention and add MGC November native intraday rollover sample comparison, without activating minute chart maps.

- Enable scoped continuous MGC 1m/5m/15m/30m chart history across the independently checked November 24 rollover on the existing registered G27 map; exact live prices and unsupported intervals unchanged.

- Introduce a local, independent ProjectX candle archive and authenticated bounded minute backfill for selected chart deliveries only. No adjusted bars, catalogue scraping or automatic data deletion.

- Remove technical continuous-history and archive cursor rows from normal live charts. Move current status into Connections diagnostics; retire completed fixed historical experiments and drawing/Thanksgiving diagnostic menu controls, preserving User Hub, generic daily-session checks, timings and verified-map registration.

- Add verified native Parquet cold partitions and a hybrid archive reader; keep recent and corrected candles in SQLite, compact eligible older months in local maintenance without collecting new markets.

- Supplement completed native live chart history with owner-scoped SQLite/Parquet archive rows. Provider prices win overlaps; continuous maps apply the exact same adjustment to locally saved originals. No archive use for forming candles or unverified resolutions.

- Reconstruct larger intraday chart candles from complete archived minute/hourly input with native/provider precedence, bounded source reads and no invented missing slots.

- Persist selected-delivery minute collection on Babylon independent of browser lifetime, reusing stored journal token and shared history admission. Add advanced pause/resume and local status; no catalogue scraping or additional logins.

- Follow provider-designated active deliveries of previously selected market roots using bounded metadata-only refreshes, preserving old data and collecting a seven-day overlap. No enrollment or candle downloads for unselected roots; chart adjustments remain evidence-gated.

- Automatically collect bounded daily crossover evidence for observed changes of enrolled active deliveries; store raw daily candles and candidate date/gap without activating an unverified map.

- Add low-priority bounded initial discovery of historical deliveries for selected roots and an evidence-only daily continuous candidate builder that skips non-dominant contracts.

- Preserve latest native-candle observation time even for unchanged prices; add local archive coverage and completed candidate evidence to the existing historical discovery diagnostics export, without adding chart clutter or provider calls.

- Add bounded forward native archive pages with exclusive cursor, deterministic page fingerprint and trusted local access independent of broker-token availability; prevent concurrent compaction admission during the archive existence check.

- Extend selected-market history collection to bounded native hourly backfill for confirmed daily candidate deliveries, preserving original prices and resumable search cursors.

- Show automatically refreshed, per-market history collection progress separately from technical connection diagnostics; distinguish discovery, minute/hourly searches and ongoing collection.
