# Virtual Trading — replay workspace

Open Virtual Trading → Replay sessions → Backtesting or Virtual practice. Backtesting creates a named finite session with optional description, a historical date/time range and USD starting balance. The range must be covered by one base-resolution imported OHLCV dataset in this first version. Select an eligible execution market in the workspace before replay or the first order. The session then uses that one execution instrument and base interval; chart intervals remain independently adjustable. Independent chart symbols are supported as historical context; shared Dashboard/Analytics account switching is implemented for finite backtests; ongoing practice accounts await virtual chronology.

The full-window workspace uses a compact account header (Save & exit, starting balance, balance, equity, realized/unrealized P/L, save status and fullscreen), expandable charts, the existing order panel and collapsible trade history and always-visible statistics at the bottom of the order panel. The fullscreen control covers the whole workspace; individual chart fullscreen is disabled. The session selector and account values are one centered framed group, and the fixed header columns keep it steady while saving. Replay sessions is the first/default tab; the leading play button starts or resumes a session. Manual journal describes manual trade recording and has one centered Start Session action in its list when no session is active.

Session metadata, versioned checkpoints, order state, fills, completed trades, selected contract presets, draft and replay speed are stored in SQLite. The chart grid layout captures its indicators, drawings and independent horizontal and manual price viewport via TradeCanvas; full visual round-trip needs browser acceptance. Restore reloads the same historical range and compares its fingerprint, restores paused, and never executes an order merely by opening the session. Changed or missing data blocks continuation without deleting saved trades. Same-symbol drawings sync across chart timeframes; previous independent drawings are merged by ID on restore. Speed is simulated active-market seconds per real second (60× = one minute per second), independent of source resolution; no execution bars are skipped, and closed-market gaps are skipped. Previous bars/sec settings are mapped to the nearest time-speed preset. Autosave runs every five seconds once replay/trading starts; Save & exit awaits the latest acknowledged checkpoint. A stale revision blocks saving to avoid overwriting another device. Unsaved progress can be lost on abrupt shutdown. Restart is available only for an unfinished finite backtest and requires confirmation; it atomically clears only that session's simulated trades/orders/position, resets cash and time, clears chart drawings and viewport, and retains chart layout and indicators. Revisions protect against stale resets.

Balance includes realized partial exits, equity includes open unrealized P/L. This is gross simulated USD cash, not margin or buying power. Completed trades are one round trip when flat. Existing broker and manual journal tables remain untouched.

# Manual Backtesting — Chart Replay

## Product direction

RR Metrics owns the backtesting tools and experience. Historical market data is optional and is purchased/licensed independently by each user. RR Metrics must not bundle or redistribute provider data.

Historical data is imported and managed centrally under Settings → Providers → Historical Futures, using a shared internal market-data interface so the replay engine is independent of the provider and source file format. The replay workspace must never ask users to upload, select, or manage source files. It consumes the available catalogue and handles data retrieval automatically.

### Replay workspace product requirements

- The user chooses a market/instrument and a historical date/time range from the data that is actually available to that user.
- Only instruments with usable historical data are offered. Do not show a hard-coded list of instruments that may have no data.
- Date-range controls are bounded by the selected market/source coverage. Show the actual available coverage and prevent selecting unavailable periods. If coverage has gaps, do not imply that the entire range is continuous.
- Offer only chart timeframes that can be served from the available data. This includes native stored timeframes and higher timeframes that RR Metrics can reliably aggregate from a lower timeframe. Never offer a timeframe that would require inventing missing resolution or unsupported downsampling.
- RR Metrics automatically chooses the appropriate source dataset(s), queries the selected range, and prepares the requested timeframe(s). Source selection and dataset IDs remain internal implementation details unless the user explicitly opens an advanced diagnostic view.
- Changing the market, date range, or timeframe updates the replay data automatically. There is no separate manual data-loading workflow in the normal path.
- The replay chart supports multi-panel layouts using TradeCanvas: each panel can use its own supported timeframe, while all panels share one replay clock and reveal only information available at that replay instant.
- The primary execution chart is distinct from context charts. Orders, fills, stops and targets are managed against the chosen execution timeframe; other panels provide market context.
- All displayed dates and times respect the user's RR Metrics date, time and timezone preferences. Stored timestamps and query boundaries remain unmodified UTC instants.
- Keep the experience automatic and maintainable. Prefer straightforward, deterministic aggregation and execution assumptions over exchange-level simulation complexity.

## First implementation milestone

The first Chart Replay view is an interactive frontend prototype alongside the existing Backtesting session journal.

It currently supports:
- TradeCanvas candlestick charting with independently positioned and resampled multi-chart layouts. The host replay policy preserves horizontal anchors and follows new candles near 90% of the plot width.
- Generated synthetic demonstration candles for development/empty states only. They must never be presented as selectable historical markets.
- Play, pause, single-bar stepping, replay speed and pre-trade seeking.
- Simulated long/short market entries, configurable quick contract-size presets, optional stop-loss and take-profit levels, manual close and automatic stop/target exits.
- Simulated limit and stop-market entry orders with pending-order cancellation and interactive chart order lines. Limit orders fill at the limit or a better opening price; stop-market orders fill at the stop or worse when the market gaps through it.
- Single play/pause toggle and configurable replay speed.
- Basic closed-trade statistics and a trade history table.

Historical source files and normalized datasets are managed by the central Historical Futures provider. Replay sessions and simulated trades remain temporary unless a later persistence feature is explicitly implemented.

## Interactive chart orders

- Settings (the gear at the far right of the active chart toolbar) controls currency, points, ticks and percentage labels (multiple allowed). Shared across replay charts and devices, stored by the local user profile in SQLite, and display-only. It has five groups (Chart, Trades on chart, Order labels, Order confirmations, Advanced), the same names as on the phone. Preferences load from the server before editing and each change is saved as it is made; a failed save is shown and the change put back. Pending entries show distance from the last revealed market price; active position and protective labels show signed movement from entry. Currency uses total contracts; other units describe price movement. History overlays remain future work.

- Right-click a price on any chart to place market, limit or stop-market entries using the order panel's configurable quantity presets. The available pending types depend on the last revealed execution candle's close, not the chart's own timeframe.
- The open position entry line, tag and price-axis badge are green for positive unrealized P/L, red for negative and blue at zero. All charts use the last revealed execution price; SL/TP and pending-order colours are unchanged. The panel's Cancel pending order action is a filled red button.
- Drag a pending order to move its entry; drag the SL and TP buttons from an open position to create protective levels, or drag their existing lines to move them. New levels start at the entry line and follow the pointer; clicking without dragging does not place a protective order. The chart's close and cancel buttons route to RR Metrics. Changes synchronize across every chart and the order panel.
- The BE button moves or creates the stop at the entry price, leaving the target untouched. It is only available when the revealed market price permits the stop and it would not loosen existing protection. BE refers to gross entry-price breakeven, not net of fees or slippage.
- RR Metrics owns order state and simulation. TradeCanvas renders the interactive lines and emits intents; its order ticket, native replay and execution adapter are not used. All changed levels are rounded to the configured instrument's tick size and validated against the latest revealed execution price. The original risk for R-multiple is retained when a stop is subsequently moved or removed.
- One net position and one working entry/size-adjustment order are supported. The order panel places type first, prefills non-market prices from the last revealed close on type selection, keeps the draft fixed as replay moves, provides an explicit reset-to-market control, and validates each Buy/Sell button continuously against the latest revealed close (strictly above/below, not equal). Submission revalidates the same rules using the latest replay state, and uses the selected contract quantity for buy/sell. Same-side orders add at weighted average; opposite-side orders reduce or flatten, never reverse. Existing protective levels apply to remaining quantity. SL/TP are managed on the chart only. A whole round trip counts as one trade when flat; partial realized P/L is displayed separately while open. Fills are retained in the temporary trade record. Initial R risk is preserved, plus known risk of added contracts; R is unavailable if an exposure has unknown risk. BE uses the remaining average entry rounded toward protection to a valid tick. Reversing, trailing stops, commissions and persistent sessions remain deferred.

## Execution assumptions and limitations

- Market entries are simulated at the close of the last revealed candle. Limit and stop-market orders are evaluated against each subsequently revealed candle; pending orders do not fill on the candle in which they are placed. If an existing protective exit and a pending size adjustment touch in the same bar, protective exit takes priority and the working order is cancelled.
- Stop and target checks use the high/low of each subsequent candle.
- If a candle touches both stop and target, the stop is assumed to have executed first. This is a conservative bar-based assumption, not a reconstruction of actual intrabar sequence.
- Stop and target fills are simulated at their configured prices. Limit entries may receive a better fill at the candle open; stop-market entries account for gaps through the stop price. Intrabar sequencing, queue position, bid/ask spread, slippage, fees, commissions, partial fills and market depth are not yet modelled.
- P/L uses the selected instrument's point value and quantity in the entry label, SL/TP labels (including drag previews), and simulated results. It is a gross estimate before trading costs.
- The workspace uses the available Historical Futures catalogue; synthetic fixtures used in tests are not selectable historical markets.

## Data and replay roadmap

1. Centralize historical data ingestion, ownership, normalization and range queries under Settings → Providers → Historical Futures. **Implemented.**
2. Make replay selection catalogue-driven: available markets, actual base-resolution coverage and only supported/native-or-aggregatable timeframes. Automatically query data when the user's selection changes. **Implemented in the initial replay UI; date controls are now constrained to one continuous coverage interval. Runtime validation against each user's installed datasets remains necessary.**
3. Add multi-panel replay layouts with independent timeframes and one synchronized replay clock. **Initial 1/2/3-panel layouts added; context charts reveal data only through the current replay time.**
4. Add deterministic higher-timeframe aggregation from the best available lower-timeframe source. Respect exchange/session candle boundaries and never expose incomplete future information during replay. **UTC-bucket aggregation implemented; exchange-specific session boundary configuration remains follow-up work.**
5. Integrate tick replay and practical tick-driven execution using the project's agreed accuracy/complexity trade-off.
6. Consider persistent backtest sessions, trades, settings and statistics after the core practice workflow is established.

Provider-specific parsing must normalize into a common market-data contract.

Never commit user-purchased or provider-supplied historical datasets to this public repository. Keep test fixtures synthetic or otherwise explicitly redistributable.

- Switch sessions directly from the header; the current checkpoint is acknowledged before opening the selected account. Routine save success and restored-paused messages are hidden; saving and failures remain visible. New charts start at the shortest compatible existing timeframe favourite, separately from execution resolution, with supported source intervals in the menu. Native chart settings (right-click → Settings → Symbol → Volume) control visibility and up/down colours per chart. Default volume colours follow candle bodies; explicit user colours override them.

The interval selector is restricted to resolutions that can be reconstructed from the loaded base series, including compatible saved custom intervals. Independently stored resolutions that cannot be aggregated from the base series need a separate source-selection path; finer candles are not synthesized. Existing TradeCanvas interval favorites are browser-local until a separate profile migration. Volume visibility is saved per chart panel; changing the same panel's interval does not automatically toggle it.

- The status bar has Go to presets for Asian, London, New York and next-day open, with editable Eastern Time values, enable switches and custom options. Preferences are stored separately per profile in SQLite. Go to moves forward to the next scheduled occurrence with data (up to two hours after the target), skips unavailable dates, and pauses at the destination. When a position or order exists, intervening execution bars use the existing simulation path; no rewind or history replacement. Go to bulk-loads only the revealed bars and scrolls every chart to the destination instead of appending each bar individually. Restoring status clears when chart restoration completes, independently of autosave.

- Go to sits in the status bar after the range presets (since 2026-12-31), where Live has Go to date, and its menu opens upward. Menu and hour/minute/AM-PM controls follow the configured RR Metrics display timezone and time format, using the historical replay date for conversion. Existing New York-anchored schedules keep their original instants; editing a time or adding an option anchors it to the selected display timezone. No schema migration is required.

- Go to time fields reuse the trade editor's shared ClockTimeInput: editable text with clock-button dropdown, HH:mm or hh:mm AM/PM, no seconds. Invalid time text blocks Save. Trade editing retains seconds.

## Independent chart markets

Use the symbol selector in each chart to choose a historical market covering the session range. The execution instrument is selected separately above the grid and remains locked once the session starts. Each panel uses its own source contract/base resolution and compatible interval menu; all reveal only fully elapsed source bars at the common execution-clock timestamp. Context panels cannot submit, drag, modify or close execution orders. Same-contract drawings sync; other contracts keep independent drawings. Context data loads on demand and its provenance is saved alongside the grid. Restoring a missing or changed context source reports an error without replacing saved trades. Browser validation remains required.

The drawing bank also retains drawings for markets temporarily absent from the visible layout; re-expanding parked panels restores the latest same-symbol drawings. A session restart clears that bank and all chart drawings, without changing context source selections.

- The create-session dialog lists clickable historical source periods (grouping identical ranges), with the exact eligible market names for each range and for the current selection. Dates use the configured timezone and format. Minute-only bounds round inward to actual imported coverage, rather than showing hidden seconds; the calendar is rendered in a viewport-bounded portal outside the scrollable form. Eligibility still requires one base-resolution dataset to cover the full session period.

- Replay session rows have a three-dot menu with Rename and Delete. Rename retains the stable account ID and all trades/checkpoint data; confirmed Delete removes only that virtual account and its associated replay trades. Both require the current revision and owner. Imported historical files and other accounts are preserved. Statistics is reserved for the future account-selector/Dashboard integration, not an inactive menu item.

- The sidebar Trading/Backtesting selector now filters Dashboard and Analytics using a separate read-only replay analytics API. The server stores independent account selections and selected mode. The session Statistics action opens Dashboard for only that virtual account. Calendar is read-only in backtesting mode; broker sync, trade edits and evaluation filters remain trading-only. Completed round-trip metrics exclude open exposure and simulated costs; account balances/equity tiles are future work.


## Current virtual practice mode

See [VIRTUAL-TRADING-ROADMAP.md](VIRTUAL-TRADING-ROADMAP.md). Practice accounts own a fixed pool of twelve historical calendar months; the server draws without replacement and saves the choice with the session before replay starts. Each month carries forward the prior flat saved balance. The virtual month label is separate from the original source timestamp; date/price masking is not yet implemented. Practice playback is forward-only. When the final execution candle is reached, cancel pending orders and close remaining positions at its close. Saved completed periods cannot be reopened for trading. The user explicitly begins the next month from the account list.


### Date/time picker layering

The replay date/time picker is hosted inside its owning native modal and opened as a manual top-layer popover, retaining viewport-aware placement and internal scrolling. Escape dismisses the picker before the creation dialog. Verify this behavior on a small laptop viewport in the browser; geometry unit tests alone do not verify native top-layer behavior.
