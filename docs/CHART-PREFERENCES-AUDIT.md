# Chart preferences audit

RR Metrics' Live and Virtual chart workspaces use `ReplayTradeCanvasGrid`. The grid opts in to browser-local chart settings with `rr:shared-chart-settings:v1` and uses the existing shared drawing-controls key. RR Metrics continues to own server-backed profile and indicator preferences and the host countdown clock. Existing layouts still restore their pane geometry, symbols, timeframes, indicators and viewports. A confirmed shared preference takes precedence for the fields it covers. A legacy layout's other fields continue to supply their saved values until the viewer changes them.

## Settings paths

| Chart Settings area | Control and model path | Verification |
| --- | --- | --- |
| Symbol | Series visibility, extended hours, volume and high/low go through `WidgetChartSettings` to the chart. Chart-type parameters use the chart's normalized type options. Series, price line and volume colors use the active theme's user overrides. | Source trace and TradeCanvas settings tests. Visual cases for every type and extended-hours feed remain open. |
| Status line | The OHLC legend switch goes to the chart. Legend text and label colors use theme-specific overrides. | Source trace and existing settings and appearance tests. Individual rendering of each color in RR Metrics remains open. |
| Scales | Mode, inversion, left axis, overlay tags, collision avoidance, countdown, time zone and locale use `ChartSettingsState`. Axis appearance uses user overrides. Auto-scale follows the pane's viewport. | Widget settings and render-engine checks. Chromium fixture exercises the right-click dialog, cancellation, confirmation and chart read-back for collision avoidance and countdown. |
| Appearance | Background, grid, crosshair, sessions and drawing handle styling use theme-specific overrides. Grid visibility and crosshair mode/cursor use `ChartSettingsState`. | Widget appearance and grid tests cover confirmed and canceled changes and remount. Per-control visual verification remains open. |
| Layers | Volume/market profile, market profile split, letters, buckets and opacity, heatmap visibility and opacity, swing markers/strength/structure, session shading and period levels route through feature-gated chart setters. | Source trace and settings tests. The full dataset-dependent visual matrix remains open. |
| Drawing tools | The shared sidebar remembers the active tool, recent tools, magnet strength, stay mode and palette. The explicit **Save as default** action stores each tool's style together with its validated options. | Drawing store, grid and pointer-driven core checks. The core check verifies that saving a default preserves existing drawing styles. |

The renderer now uses the overlap switch for right-axis overlay indicator tags as well as its existing fixed-price tag placement. Last price, quote and trading tag behavior remains covered by the existing renderer tests. Live host-countdown eligibility is separately covered for supported intraday clocks, daily Chicago session boundaries, stale data and closed markets. A mocked settings test can verify countdown visibility but cannot establish that a real feed has correctly identified a forming bar.

## Verification results

- Shared development instructions were read at `912f3bbbb2e03461af46aa01ba577ca8115d6f70`. RR Metrics started at `e65eaf06e9ae39ba16fa3b3c96bb49d5fc8fd1e1`. TradeCanvas PR 31 started at `ce8509bb84dca1833cd24f565f9c171077dc805c`. Its changes relative to the installed preview `22af2378f2e89487c977a75a2a30fccb11191d21` were confined to the generated catalog.
- RR Metrics' baseline development CI failed in the Chromium fixture when the magnet strength submenu intercepted the main magnet button's click. The corrected fixture passed locally with locally built TradeCanvas packages. It exercises the unobstructed magnet control, right-click Settings, Cancel, OK, a grid remount, a new pane and Reset to defaults. It uses routed test data and exercises no order entry.
- RR Metrics built successfully and the server TypeScript check passed. The full Windows suite produced the same 781 passes, 13 failures and one skip with the changed packages and with the original `22af237` preview. The targeted host status and countdown tests all passed.
- TradeCanvas core and chart builds and TypeScript checks passed. The drawing-default, renderer, chart-widget and grid regression tests passed. The full per-setting visual matrix and actual Live/Virtual acceptance on the server remain open. The available server SSH login did not authenticate.
- RR Metrics pins the TradeCanvas PR 31 preview at `6adba6c5e3672d2e557cebb5be04960c25b4d109`. GitHub's commit tree matches the locally built and browser-tested TradeCanvas revision `a4d3a2a49ce206cf47386f79be370b442e298550`.

## Historical coverage display

Healthy representative continuous history is silent. The active shared bottom status bar summarizes issues across visible panes, with hover/focus details identifying each affected chart, symbol and timeframe. Connection status stays separate. Unrequested older 1m history is not itself a warning; actual loading, errors, exact-only fallback, unavailable daily refresh, gaps and reached history limits remain visible. Virtual loading notices and diagnostics remain available. Automated tests cover the aggregation and Chromium fixture covers focus details and healthy-history silence.

## Pane-local indicator list

The published TradeCanvas preview `26abc70` adds an optional boolean `indicatorLegendCollapsed` to each saved widget layout. Capture/restore includes parked cells and does not reset when indicators temporarily disappear or arrive asynchronously. This is intentionally not shared between panes. The browser fixture checks the actual legend toggle, remount and restored state; existing server-backed layout saves carry this optional cell field. New/legacy layouts without a saved choice use the default expanded list.

## December 9 follow-up: drawing price-axis collisions

Server screenshot showed a yellow horizontal drawing price tag covering a red last-price tag/countdown despite overlap avoidance. The earlier test only established settings propagation and overlay indicator tag alignment. Root cause: drawing spans were rendered after the main price-axis tag plan and ignored by it. TradeCanvas `f25e8cf` includes main-axis drawing tags in that plan, reserving the full countdown strip while preserving actual drawing geometry and price; original behavior is retained when alignment is disabled. The new render-engine test captures actual text positions using CurrentPriceLine, BarCountdown and CrosshairHandler. Separate indicator-pane and transient crosshair/time-axis collision coverage is not claimed. Actual server visual acceptance remains necessary. Shared instructions `912f3bb`.

## December 9 — saved indicator list server round-trip

The user confirmed drawing-axis label alignment works on the server, but indicator lists always reopened expanded. The prior Chromium remount fixture captured/restored a TradeCanvas layout directly; it bypassed RR Metrics' server whitelist. `validateLiveWorkspaceLayout` rebuilt each cell without `indicatorLegendCollapsed`, stripping the value at both save and read. Preserve the optional boolean (including explicit false) in the validated visual layout. Legacy cells with no value remain unchanged. Also carry this pane-local preference through the server's new Virtual practice-month configuration seed and the client's market rebinding, which used separate whitelists. Regression coverage exercises actual authenticated layout PUT/GET, stored profile revalidation, unrelated profile saves, explicit expansion, legacy/invalid fields, parked cells and Virtual month carry. Previously discarded choices cannot be recovered; choose the desired state once after deployment and allow the usual layout save. No TradeCanvas changes or database migration required. Shared development revision `912f3bb`.

## Latest indicator and daily-market display

RR defaults existing indicatorValueLabels feature on for new layouts; saved explicit settings retain precedence. Folded pane keeps its first numerical output in the right-axis header. Historical indicator legend remains separate. The compact market strip appears below the existing workspace header controls (Connections and account selector share one row), one item per distinct visible exact symbol, click focuses first matching pane, browser remembers collapse. ProjectX GatewayQuote.change (https://gateway.docs.projectx.com/docs/realtime/) supplies prior close from the same quote, with no new subscriptions or requests. REST and replay fallback only on the existing verified regular-session calendar and actual exact prior closing source candle; missing close or unsupported schedule shows unavailable, no future source candle used. Masked replay uses displayed shifted prices, never original masked values. No execution changes. shared development revision 912f3bb.

Published TradeCanvas preview `5fa66f5` is pinned by RR Metrics for folded-pane latest values. One value fits in the collapsed header; expanded panes keep the existing multi-output axis display.


## December 9 — favourites divider, ATR and drawing appearance

The user confirmed the profile-scoped favourites work. The earlier latest-indicator change relied on scale labels, whereas WidgetLegendView still used the hover index for the ATR legend. Candidate `47144a5` puts latest ATR first and historical ATR in parentheses when inspecting older bars; it leaves other indicator legends unchanged. The selection toolbar previously called setSelectedDrawingStyle only; it did not update the future tool style. Both selection-toolbar changes and confirmed settings edits now persist only changed appearance fields via the existing per-tool default mechanism. Cancelled settings, text, geometry and other existing drawings are unaffected. Per-tool styles use existing browser-local storage and grid synchronization; database-backed drawing styles are still outstanding under the cross-device preference policy. Added library regression tests; preview, CI and integration pending.
