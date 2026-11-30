# Virtual Trading roadmap

## Purpose

Practice. Refine. Evolve. The application should be an unobtrusive companion to independent skill development, not a signal service, prediction engine, or shortcut to profit. Keep self-hosted, local-first, free/open-source software separate from licensed third-party data and services. RR Metrics remains the working name.

## Current batch: two modes

- Backtesting: one named, user-selected historical period and starting balance. Save/resume until finished, review completed results. No continuation. A new attempt has its own identity. Explicit restart remains available for an unfinished backtest; completed results are read-only.
- Virtual practice: ongoing account. Choose a name and starting balance, then the server selects a historical month from a fixed pool of twelve. The initial pool is the latest twelve UTC calendar months whose minute-precision boundaries fit a shared compatible base-resolution coverage envelope. Recognized regular closures can be clipped at month boundaries; catalogue metadata does not prove uninterrupted market coverage. The temporary MNQ development pool additionally allows partial boundary coverage (up to three leading and seven trailing days, with at least 75% of the calendar span).
- Persist the pool and source selection before replay. Draw without replacement in each cycle; after twelve months, the next cycle begins. Virtual labels are Year 1 · January through December, then Year 2. Historical periods may occur out of chronological order and repeat only in a later cycle. Optional blind-practice settings hide source dates and shift prices without changing P/L.
- Finish the current period before beginning the next, close remaining positions at the final bar close, cancel pending orders, carry the saved balance, and prevent restart/rewind or individual month deletion in multi-month practice accounts. No real-world time limit or forced daily practice. The user starts the next period explicitly. New periods retain chart configuration without prior drawings or orders. The user confirmed the first month transition works on Babylon.
- Old simulated test accounts need not be preserved if doing so complicates the new design; the current additive migration classifies them as finite backtests without automatically deleting anybody's data. No separate legacy mode. Never delete real trading, historical data, settings or strategies.
- Month/account totals and current-day statistics are available in the workspace and account list. Do not mix prior virtual months into today's statistics. Practice accounts appear in the Virtual account selector and dedicated virtual Dashboard/Analytics using the shared editable tile grid and valid shared performance tiles. Virtual month sequence, year/month filters, relative futures trading-day calendar, monthly realized balance and closed-trade P/L curve are implemented. Traditional backtest charts remain separate. Intraday mark-to-market equity and advanced chronology-sensitive risk statistics remain future work.
- First implementation uses bar-based execution, not real liquidity, fees, slippage, tick sequencing or margin. Browser acceptance and actual data coverage verification are still required.

## Next milestones

1. Refine the practice experience: virtual chronology, yearly/monthly summaries and chart continuity are implemented; validate the virtual dashboard on Babylon, then expand analytics and add optional real-time concentration/break reminders. If prices are shifted, preserve tick alignment and assess percentage-based indicators and intermarket effects. Do not falsify the original historical data.
2. Personal risk rules: optional daily loss, profit target, maximum trades/wins/losses and consecutive losses, configurable warnings or lockouts. Daily risk for prop firm accounts should be based on available drawdown, not simply nominal account size. Separate virtual-day locks from real-world breaks; firm rules cannot be overridden. Add equity-based liquidation/cancellation when capital is exhausted, before claiming realistic account risk modeling.
3. Strategy development: immutable strategy versions, persistent pre-entry checklist, distinguish mandatory/optional/prohibited conditions, configurable threshold and enforcement. Capture the checklist and version at entry; review later with future candles hidden, preserve original and reviewed assessments separately. Separate execution adherence from profitability; show sample size, uncertainty and overfitting risk. Do not label externally imported trades as nonadherent merely because no checklist exists.
4. Simulated prop firm training: personal virtual cash, evaluation fees/resets/payouts, multiple Combine/XFA attempts under independently verified and versioned rules (Topstep first). Track lifecycle and net costs, failures, payouts, longevity, account balance and drawdown. Avoid premature abstraction and do not claim unverified rules.
5. Data and analytics: directory registration for compatible Parquet, streaming large-file ingestion and storage efficiency before a full archive, tick replay and realistic execution where supported, shared analytics for real and virtual accounts with separate domains. Real account overview across firms/brokers, active/historical accounts, fees and payouts. Automated Topstep data collection deferred until explicit permission; do not risk API access.
6. Future AI-assisted behavioural review based on the user's actual evidence, not trade signals. Live paper trading and real connected trading are exploratory. Broker-authoritative execution and server-confirmed protective orders are prerequisites for real trading; reconcile on reconnect, avoid local simulated protection, and use read-only mode when capabilities are insufficient.
7. Branding: explore names without deadline. Retain upstream attribution, Git history, licensing, About & Credits and RR Classic theme; optional new palettes with shared theme tokens. Follow public release gates; no new name or distribution approved yet.

## Collaboration

Challenge assumptions constructively rather than just agreeing. Work in meaningful testable batches, keep code and documentation aligned, and ask before sacrificing existing data or building unnecessary compatibility. Do not claim browser or live verification from automated tests alone.


### Simplified Virtual Trading page and temporary development testing

One page header, two creation actions and one combined list replace nested mode tabs. Manual journal implementation and records remain intact but hidden. Standalone backtests are flat rows; practice accounts expand into months. Insufficient data opens a themed information dialog. Explicit development test accounts use three MNQ months, allowing up to three days of missing boundary coverage for testing only, and repeat the fixed pool without replacement while retaining twelve virtual months per year. Normal accounts still require twelve full covered months. Actual imported coverage and browser behavior need verification on Babylon. Remove the development option before public release.

### Progressive historical replay

New sessions use a timestamp-only index and bounded candle pages. The real final bar is distinct from the buffer boundary; legacy checkpoints retain their original content-fingerprint path. Indexed prefixes remain in memory for charts and seeking; persistent indices, eviction, and warm-up before the selected period are follow-ups. See [Historical Market Data Architecture](HISTORICAL-MARKET-DATA-ARCHITECTURE.md).

### Bounded replay memory

Implemented in paged sessions: absolute-index execution windows, direct page access, independent exact-resolution chart history and profile-saved advanced cache settings. Chart rebuilds still stream historical bars from the beginning to preserve indicators; active charts retain all revealed bars at their selected resolution. Future work: persistent index, pre-session warm-up, efficient active-chart paging and indicator state, tick event cursor and execution.

### TradeCanvas-native history coordination

Generic chart history sharing, aggregation and inactive cache policy moved to the controlled TradeCanvas fork. RR Metrics retains the simulation clock, immutable source access and execution buffers. Before requesting new deployment tests, verify the pinned library package and app integration. Active chart/indicator history paging and ordered tick execution are distinct next foundations; no silent indicator truncation.

### Blind practice

Practice masking v1: new virtual practice accounts offer independent immutable date/contract-code hiding and tick-aligned price translation, both initially selected in the creation UI. Existing accounts and normal backtests remain unchanged. Server stores the account policy in replay_practice_mask and requires the checkpoint maskVersion. Actual historical timestamps, source identities and fingerprints remain authoritative. Day labels preserve local weekdays and time of day (including DST); virtual month/year labels follow the account sequence. Positive deterministic session/family price offsets preserve tick alignment, absolute movement, stop/target distances and dollar P/L; percentage-based indicators and price ratios may differ. All pages, charts, fills, orders and saved prices use the same translated coordinates. Original imported files remain unchanged. This is a blind-practice aid, not security: source data remains accessible to the owner via APIs/database, and historical patterns may be recognizable. Native chart features that directly expose dates (date picker, data window, alerts, symbol information, drawing coordinate settings, export/share and marks) are disabled when date masking is enabled; ordinary chart drawings remain available. Do not change the v1 mapping for existing accounts; introduce a new version for incompatible changes.

### Automatic multi-market coverage

New normal practice accounts automatically include all supported imported markets when at least twelve common eligible calendar months exist. Otherwise the creation dialog offers maximal compatible market combinations and their common month counts. The server recomputes coverage, persists the chosen market roots and a fixed twelve-month pool, and checks every required market against every pooled period before continuing. Additional markets with full selected-period coverage may be used as context. Existing accounts and the three-month MNQ development pool retain their original behavior. Coverage remains metadata-based, not proof of internal gap-free data. Refreshing the pool at a future year boundary is deferred; new imports never silently reroll an existing pool.

### Carry practice setup into the next month

New practice months automatically reuse the previous month's portable chart arrangement, compatible timeframe and indicator configuration, preferred execution instrument, quantity presets and playback speed. Rebind exact contract or instrument root to current data; unavailable context markets fall back to the execution instrument. Old drawings, positions, orders, alerts, source fingerprints and viewport coordinates are not carried forward. Explicitly anchored/date-dependent indicator configurations are omitted. A normal same-month resume still uses the saved checkpoint and validates its original source. Browser acceptance remains required.
