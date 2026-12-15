# Calendar and display preferences

This guide describes calendar and display-preference additions maintained on the `development` branch of the `raptorjr/rrmetrics` fork.

## Calendar views

The calendar provides four views:

- **Daily** — a month grid with daily P&L, trade count, win rate, and weekly summaries. Selecting a day opens its trade details, notes, and rule checks.
- **Heatmap** — a year-at-a-glance daily P&L heatmap. Selecting a day opens the same day detail panel.
- **Monthly** — a month-by-month P&L summary for the selected year.
- **Yearly** — a matrix with years as rows, January through December as columns, and a Total column.

### Yearly metrics

The Yearly view has three metric selectors:

- **P&L** — sum of the trade P&L for each month. Positive and negative months use green and red intensity respectively.
- **Win rate** — winning decisive trades divided by decisive trades, expressed as a percentage. Breakeven trades are excluded, consistent with the existing analytics calculations.
- **Trades** — number of trades in the month.

The total column aggregates the selected year's trades. Yearly win rate is weighted across all decisive trades in the year; it is not an average of the twelve monthly percentages.

Month cells show the selected metric and trade count. Selecting a month with trades switches the calendar to Daily view for that month. Empty months are not clickable.

### Date attribution

The calendar uses the existing `groupTradesByDate` helper. Trades are attributed to the date of their exit time in the existing America/New_York trading-date convention. This keeps the yearly calendar consistent with the Daily, Heatmap, and Monthly calendar views and existing market-day grouping.

## Dashboard and Analytics metric tiles

The Dashboard and Analytics pages share a metric-tile customization component.

- Show or hide supported tiles.
- Drag tiles to change their order.
- Reset each page independently to its original layout.
- Preferences are stored in browser local storage, separately for Dashboard and Analytics.
- Existing default tile sets remain in place until a user customizes a page.

Tile customization changes presentation and ordering only; it does not change the underlying calculations or trade data.

## Time display preferences

Open **Settings → Preferences**.

### Date format

Choose Automatic (browser locale), DD.MM.YYYY, DD/MM/YYYY, MM/DD/YYYY, or YYYY-MM-DD. The selected format is stored in browser local storage and is used by the shared date formatter.

### Time format

Choose either 12-hour or 24-hour display. The selected format is stored in browser local storage. The default remains 12-hour for compatibility with the previous display.

### Display time zone

Choose:

- **Automatic** — use the browser's detected IANA time zone.
- **A specific time zone** — select an IANA time zone such as `Europe/Oslo`.

The preference is stored in browser local storage and affects shared trade date/time display formatting. It does not rewrite stored trade timestamps.

**Important:** Display time zone and trading-session time zone are separate. Market-day grouping and session calculations remain anchored to `America/New_York`; the preference changes how timestamps are displayed to the user, not how trades are assigned to trading days.


## Account currencies

Topstep accounts have a **P&L currency** setting in Settings → Integrations → Topstep accounts. Set the currency for each account before syncing its history. Newly discovered accounts default to USD; existing accounts keep their saved account classification and friendly name and receive USD as the initial currency default.

The selected ISO currency code is copied onto each imported trade and is updated during reconciliation. The Yearly calendar uses that code when formatting monthly and yearly P&L. If a month or year contains more than one currency, the P&L cell displays **Mixed currencies** rather than adding unlike amounts and showing a misleading total.

Existing trades receive USD through an additive database migration. This preserves current display assumptions but does not infer currency from an import file or broker account balance. Verify the account currency before relying on monetary reports. Conversion to a common reporting currency using historical FX rates is not yet included.

## Verification status

The Yearly view is present on the `development` branch and its GitHub Actions CI run passed. The view still needs interactive verification in the Babylon self-hosted installation before it should be treated as runtime-tested.


### Compact calendar display

Compact currency totals use two decimal places at absolute values of 1,000 or more (for example, $1.24K or -$1.24K in an English USD locale). Below that threshold the existing whole-unit display remains. The daily grid scrolls within narrow calendar tiles to preserve readable day cells rather than forcing the entire dashboard to scroll horizontally.


## Economic calendar v1

Shared profile-scoped impact/currency/category filters; defaults USD/Global high and medium, all categories. The ordinary Dashboard daily month view groups events into the same New York civil day bins as trades, including future dates. The folder uses the highest impact and a count; details use display preferences. No price-chart or Virtual/Review integration yet (no real-date requests from replay calendars). Categories are inferred, unknown titles use Misc. No claim of complete coverage from date ranges.

The local SQLite collector is independent of broker access, opt-in with an inline source-terms notice (no separate acknowledgement checkbox), uses the official Forex Factory weekly JSON endpoint hourly with bounded response, timeout and Retry-After, retains previously saved events, and hides missing upcoming weekly entries only within an overlapping successful snapshot. Historical CSV import identifies the UTC filename automatically, rejects NYC or ambiguous names without silently assuming a timezone, and supports the documented Hanover chronological UTC headers, strict explicit timestamps, atomic validation, idempotent exact title/currency/time merge and preservation of nonempty actual values. No historical bulk downloads or data are bundled. Source terms restrict copying; permission for automated retention and third-party archive use must be established by the operator. Actual archive encoding and impact/date variants require real-file acceptance. Schedule revision history and point-in-time coverage still need work before Virtual integration; no inferred historical availability.

Calendar folders sit at the lower right of day cells; the note button moves up when necessary. Calendar settings distinguish archive and weekly counts, import feedback is independent of settings saves, and empty month messaging distinguishes filtered stored events from missing data. Archive data is available in normal Dashboard queries; source counts represent stored normalized events rather than proof of complete historical coverage.

Real archive acceptance (Dec 15): the supplied chronological UTC file is headerless, with 13 positional columns, 91,947 records, and two events on 2006-12-31 UTC. Support this layout directly as well as the previous headered format. Ignore the extra revised-previous and result-direction fields for now rather than mistaking them for the original previous/actual values. Keep the existing strict atomic import, filename timezone check, and normalized identity.

Source panels show only their own counts and date ranges, plus last successful archive import and next weekly download. Combined total counts matching event identities once. Weekly provenance is persisted independently of the archive-preferred primary source; migration preserves known weekly rows but cannot reconstruct previously merged weekly provenance or historical import times without evidence. Archive timestamp changes only in the same successful transaction as the import. The news button itself is positioned absolutely to avoid wrapper line-height offsets.

Historical CSV imports show a spinner and an accessible in-progress message until the upload and server transaction return. The file picker and import button cannot initiate another import during that request. Success clears the file picker; failure preserves the selected file for retry. The indicator is indeterminate, not a fabricated percentage. Browser acceptance covers pending, failure and success states.

### Economic News indicator — Live first

RR custom indicator uses the shared calendar filters and normal saved indicator style/visibility/timeframe settings. It delegates marker rendering, grouping and pointer interaction to the existing pinned TradeCanvas native chart marks API. The local month cache is shared across active charts, bounded, refreshed once a minute, and requests no data while no indicator is shown. Native marks are coloured badges (N), not the final folder shape; the first mark sets a clustered badge's colour. Only existing time-aligned chart bars can carry marks; future whitespace support is deferred to the library enhancement. Clicking opens all grouped events in the existing details dialog. Calendar errors are shown without deleting cached events; very wide ranges ask the viewer to zoom. No Virtual/Review data requests, trading changes, or external source requests from clients.

Browser fixture exercises registration, local range retrieval, marker color, hide/show, timeframe suppression and removal. The previous import-spinner test intentionally returns HTTP 400; its expected network-console message is excluded only for that fixture endpoint, with the actual error UI still asserted.

Economic News marker enhancement: opt-in native folder shapes, highest-impact cluster colour and future slots. The chart range now includes visible extrapolated time slots, allowing the same bounded local month cache to supply upcoming releases. No fake candles, price data, automatic zoom or future actual values are generated. Existing filters, details, styles and timeframe visibility remain unchanged. Time-aligned charts with enough bars to extrapolate show future events as they enter the visible right margin; the library retains its ordinary replay boundary. Virtual integration remains deferred.
