## Virtual has Live's drawing tools and chart bars (2026-12-31)

- Owner request: Live is the template, and Virtual copies everything that is possible.
- The drawing toolbar docks in the top toolbar at the same window width as in Live. Virtual's "Go to" text button took the room it needs, so on a 1920 screen at 125% scaling only Live could dock it. **Go to** now sits in the bottom bar, where Live has Go to date, and its menu opens upward.
- Sessions with hidden dates have the full drawing settings, the bell, the Data window and symbol details. Only the date field on a drawing's Coordinates tab is hidden (`HIDDEN_DATE_CSS`). Share, CSV export and event marks stay off there, because they carry real dates. The trade review chart follows the same rule.
- The bottom bar has Live's range presets (1D to All), and the exchange and Topstep session countdowns, which follow the replay clock. With hidden dates they show only the time left.
- The header uses Live's layout from 1024 px.
- Not in Virtual: the bar's wall clock (the replay clock is under the chart), economic news marks, and alerts sent by the server.
- `scripts/drawing-parity-preview.cjs` draws in both workspaces and compares them; it runs in CI.
## Combine and XFA accounts get the Live-like Virtual trading (2026-12-31)

- `development` with the shared trading panel (#433) and Live's order, SL and TP rules (#434) is merged into the prop journey branch.
- The Combine and XFA rules cover the new behaviour: orders waiting against the position are cancelled at the last entry time, and making a waiting order larger respects the account's max contracts.

## Virtual orders, SL and TP work like Live (2026-12-31)

- Owner request: as close to Live as possible, so that anything disliked in Virtual would be disliked in Live too. The multi-market sessions now read chart gestures, draw lines and labels and build the chart menu with Live's own code.
- SL and TP lines can cover some of the contracts, each line can be removed on its own, and a limit or stop against the position becomes a TP or SL line. A line dropped past the price closes its contracts at market. Breakeven gathers every SL at the entry price.
- Waiting orders in the other direction stay when an order fills. When one fills it closes contracts first and opens the rest the other way. Closing a position cancels only the orders that would have added to it.
- Join bid / ask is a choice in Virtual. Recorded data has no bid and ask, so the order waits one tick from the last price.
- The chosen order type and price stay after an order, and order type and contracts are kept per market. A double press counts once, and a press while the replay is busy waits up to 3 seconds.
- The quantity picker, Edit order and Change contracts are on the chart as in Live. The menu's Set and Remove stop loss / take profit entries are gone, because Live has none.
- Saved sessions open unchanged. A session saved with an SL or TP on only some contracts, or with a waiting order against its position, cannot be opened by an older version of the app.
- The older single-market sessions keep their simpler behaviour. Virtual still allows at most 100 contracts per order.
- Covered by `client/utils/replayLiveLines.test.js` and `scripts/trail-preview.cjs --virtual` with and without `--panel`.

## One design and the same order functions in Live and Virtual (2026-12-31)

- Owner request: the same experience everywhere. The phone's order ticket and sections (one-line empty lists, short Personal risk and Strategy, small ?, no routine info texts) are now the only design, for Live and Virtual on desktop too. The one difference: the desktop keeps "Order entry" with the market, because a split chart can trade several. Virtual now shows the market there as well. Trade history on the desktop stays a table.
- Virtual Trading gained from Live: SL and TP in the ticket, Close all, SL and TP listed under Working orders with an X, and an opposite market order that closes the position at most.
- A waiting Virtual order carries its SL and TP, with lines to drag out, move or remove. Dropped across the market it becomes the other type, as in Live.
- Virtual remembers its own SL and TP per market (`virtualExits` in the order ticket preferences), so practice never changes Live's.
- Waiting orders can have `exits` in the saved session (`client/utils/replayOrderExits.js`). Older sessions open unchanged; an older version of the app ignores them, so a waiting order would then fill without its SL and TP.
- Not in Virtual: Join, because recorded data has no bid and ask. The older single-market sessions get the design and Close all, not SL and TP in the ticket.
- Covered by `scripts/trail-preview.cjs --virtual --panel`.

## Join bid / ask as an order type (2026-12-31)

- Order type has a fourth choice, Join bid / ask. The buttons read BUY @ BID and SELL @ ASK. There is no price to type, so the ticket is as low as with Market.
- TopstepX sets the price when the order arrives. After that it is a normal waiting limit order with the ticket's SL and TP: drag it, cancel it, or drag out an SL or TP. It does not follow the market.
- With a position open, the button against it puts its TP at the current ask or bid instead of opening an order that could turn the position around.
- On Practice accounts, Combines and XFAs (Practice test 16 passed on 2026-12-31). Not in Virtual Trading, whose recorded data has no bid and ask. Join orders placed in TopstepX itself are now also shown and handled as the limit orders they are, also by the order messages.
- Practice test 16 checks the price TopstepX gives, moving the order, and SL and TP after the fill. How it works: [DYNAMIC-OCO-POSITION-BRACKETS.md](DYNAMIC-OCO-POSITION-BRACKETS.md), "Waiting entries".

## Arrows show what unfolds, and SL / TP is one line (2026-12-30)

- Every trade in the phone's Trade history has an arrow in front that turns when the trade is open.
- In order entry the arrow is in front of SL / TP, with the distances on the same line ("SL / TP – SL 120 · TP 240 ticks", or "No SL or TP") and the dollar value below. On the phone the row keeps its height with and without values, so Buy and Sell do not move. The desktop ticket shows the same row.
- Shared arrow: `client/components/shared/FoldArrow.jsx`. Covered by `scripts/waiting-entries-preview.cjs --fit`.

## Shorter sections below the phone's order ticket (2026-12-30)

- Without positions or orders the heading and its text share one line ("Open positions – No open positions"), without a 0. With positions or orders the count is back.
- Personal risk and Strategy look the same: heading, what is selected, and Choose, or Change once something is selected. "No active rules", "Advisory only" and the notes about the checklist are gone; the ? still explains them.
- The ? is a small circle no taller than its heading, also at SL / TP. Its touch area, and that of Choose and Change, reaches outside what is drawn.
- Live statistics and Trade history no longer show where the figures come from. The text still appears when something is wrong: imported history missing, partial or unavailable, costs incomplete, or a failed refresh.
- Phone only; the desktop panels are unchanged. Covered by `scripts/waiting-entries-preview.cjs --fit`.

## Buy and Sell on screen with the whole chart on the phone (2026-12-30)

- The phone's order ticket no longer has the "Order entry" title with the market name: the toolbar above the chart already names the only market. Order type moved up to the top, with Close all on the same line, and the rows sit a little closer together.
- Market, Limit and Stop orders all show Buy and Sell under the full chart without scrolling on an iPhone 15/16 sized screen, also with SL or TP set. With the SL / TP fields unfolded, or on a smaller phone, some scrolling can remain.
- After the first tap Close all reads "Tap again" on the phone. The desktop ticket is unchanged; it needs the name because several markets can be open.
- Covered by `scripts/waiting-entries-preview.cjs --fit`.

## No "SL or TP hit" message on the device you are watching (2026-12-30)

- With the account open in Live on a visible screen, that device no longer gets a notification for an SL or TP hit on it. Lock the phone or switch app and messages come again; a hit in that same moment is sent too, a few seconds later.
- It counts per device: RR left open on the PC never silences the phone. Leftover orders, too many exit orders, No SL, a lost view of the account, the coming close and your own amounts are always sent.
- No new setting and no database change. How it works: [POSITION-ORDER-MONITOR.md](POSITION-ORDER-MONITOR.md).

## A tap that was not sent gives the real reason (2026-12-30)

- Buy or Sell tapped right after waking the phone waits up to 3 seconds for the account. When that took longer the text blamed "the order before", though there was none. It now names what RR waited for, and a dropped tap takes the ones behind it along in one text.
- "Chart execution history may be incomplete" no longer shows during a lost connection, which has its own text; only when the failure stays for 10 seconds with the server reachable.
- Problem reports show how the first request after a wake travelled (`connection`: HTTP version, an existing or new connection, duration), and every one slower than 3 seconds. Seen once: after a wake the market WebSocket connected in 2 seconds while all ordinary requests got no answer for 26.

## Buy and Sell stay lit, and a tap waits its turn (2026-12-30)

- RR still works on one order at a time, because each order starts from a fresh read of the position and ends when SL and TP are in place. Buy and Sell no longer grey out for that. A tap in the meantime goes out right after, against the position at that moment.
- A tap is sent only within 3 seconds; after that the ticket says it was not sent. It is also dropped, with a text, when the order before it had a problem: a Sell meant to close a Buy that was refused must not open a short. A tap meant to close a position that is gone sends nothing.
- Owner decision: a second tap on the same button within half a second is the same tap. Later it is a new order.
- The buttons still grey out without a usable price, without a connection, with an uncertain order, or when an order takes more than 5 seconds. A pressed button shrinks slightly, as feedback.
- Before, a tap while RR moved a trailing SL or tidied orders in the background was lost without a word. It now waits too.
- Code: `client/utils/orderTaps.js`, `press` in `practiceBracketTrading.js`. Covered by the waiting-entries browser check.

## The order ticket stays silent about routine work (2026-12-30)

- Owner decision: what RR does in the background is shown only when there may be a problem.
- Fixed a false alarm: "Another device has an unfinished order" could appear for an order placed on this device. The ticket asks the server every 2 seconds who holds the order lock. An answer that crossed the device's own order named that lock as someone else's, or as left behind ("Order reservation awaiting release"). Such answers are now ignored until the next check.
- A lock this device really left behind (for example after a lost connection) is released without asking. A new order waits for that instead of being refused.
- "Working…" under SL / TP is gone; it also pushed the Buy/Sell row down. The buttons still wait while an order is handled.
- Texts that remain appear only when something lasts: an order on another device after 6 s, no answer from TopstepX after 5 s, an unconfirmed release after 10 s, and connecting, loading or paused after 3 s. Errors and unresolved orders still show at once. What is allowed is unchanged.
- The waiting-entries browser check places, moves and cancels orders with slow lock answers and fails if any of these texts appears.

## A slow market is no longer treated as a fault (2026-12-30)

- Owner decision: no text or warning only because the market is slow, and Buy/Sell stay usable then. Before, 15 seconds without a new price paused the ticket, whatever the reason.
- While a watched chart's price stream is silent for 10 seconds, the server compares TopstepX's newest minute candle with what the stream delivered (`MarketQuietChecks`), then every 20 seconds. If nothing was missed and the line still answers, the last price is still the current one. The state goes to the browser at least every 5 seconds and counts for 12.
- Real faults have their own text on the chart and in the ticket: **No contact with the server** (after 15 seconds, was 35), **TopstepX is not responding** (a line that has answered pings before is given up 10 seconds after an unanswered one, was up to 60), **Prices from TopstepX have stopped** (the line is open but trades are missing; the stream is restarted at most once in five minutes).
- While the check runs the buttons wait without a text; after 30 seconds without an answer the ticket says how old the price is, as before.
- Limits: only trades can be compared, not changes in bid and ask alone. After a reconnect in a slow market the first price must still arrive before trading is possible.
- A problem report includes each change (`market-feed`) and whether TopstepX answered the ping. The checks use the shared history budget as background work.

## Fix: a new Combine or XFA opened without its prop rules (2026-12-31)

- Creating a journey, Reset, Start XFA, New Combine and Back2Funded opened the new session from a copy read before it was linked to the journey, so the workspace showed no Combine/XFA card and enforced no prop rules in the browser until the session was reopened; the journey price mask and the layout carried from the previous account were also missing on that first open
- The server now reads the session again after linking it; the server-side prop checks on save were not affected

## Removed: Multi-market preview (2026-12-31)

- The **Multi-market preview** item in a backtest session's menu and its temporary, unsaved workspace are removed; it was an acceptance tool from before multi-market trading was part of normal Virtual Trading

## Virtual Trading row menus and Delete journey (2026-12-31)

- Prop journeys, their Combines/XFAs and virtual accounts use the same "…" menu as backtest sessions instead of loose links and buttons (shared `ActionMenu`)
- Journey menu: Summary, Add money, **Delete journey**; Combine/XFA menu: Statistics, Close XFA; virtual account menu: Statistics, Delete
- Delete journey asks first, then removes all its Combines and XFAs (months, trades, drawings) and its budget, fees and payouts; `DELETE /api/prop/journeys/:id`

## Virtual account switcher: grouped by journey, account and backtests (2026-12-31)

- The Virtual view's account switcher groups accounts instead of one flat "Virtual accounts" list: a group per prop journey (Combines and XFAs as children), a group per virtual account (years as children, setting the Year filter) and one Backtesting group for traditional backtest sessions
- Ticking a journey selects it as one account and drops its single Combines/XFAs, and the other way round; groups are collapsible and open where the selection is; search finds children in collapsed groups
- Fix: the journey itself no longer also appears as a "journey" child under its own group (it copied the last account's journey mark)

## Prop journeys: Back2Funded (2026-12-30)

- An XFA lost to the Maximum Loss Limit before any payout shows **Back2Funded · $price** on its row; after a confirmation it opens a fresh XFA of the same size and payout path at the next trading day ("XFA 1 · Back2Funded 1") and charges the journey budget
- Topstep defaults: $599 / $699 / $829 (50K / 100K / 150K), $50 off with the Daily Loss Limit, at most 2 per XFA; editable in the rule set editor, empty means none
- Needs a free XFA place and the budget; the journey summary counts Back2Funded XFAs and fees; `POST /api/prop/journeys/:id/back2funded`

## Prop journeys: several XFAs and closing an XFA (2026-12-30)

- After the latest Combine's XFA is activated, **New Combine** is available while the XFA keeps going; XFAs run side by side up to the rule set's **Most XFAs at once** (Topstep: 5)
- An active, flat XFA can be closed from its row in the journey (**Close XFA**, with a confirmation); `POST /api/prop/journeys/:id/close-xfa`
- An XFA closes after **Close after days without a trade** (Topstep: 30), counted in replay days since its last trade across its own months, only while flat; the XFA card shows the count from halfway, the workspace explains the closure, and the server records it as closed and refuses new trades
- Both limits are optional fields in the rule set editor; older rule sets keep no limit

## Prop journeys: rule set editor (2026-12-30)

- In the New prop journey dialog, **Copy and change…** opens an editor with a copy of the chosen rules (built-in or own); own rules also have **Edit rules…** and, in the editor, **Delete rules** (with a confirmation; journeys keep their own copy).
- The editor covers the Combine rules (Maximum Loss Limit type, consistency, minimum days, micros per mini, last entry and close time in Central time, monthly or one-time price, resets), every account size (balance, target, MLL, max contracts, optional Daily Loss Limit, price, reset, activation, Scaling Plan and payout caps, add or remove sizes) and the XFA payout rules, or no XFA at all.
- Wrong or missing values are named per field before anything is sent (`client/utils/propRuleSetDraft.js`); saving an own rule set makes a new version, and the saved rules are selected in the dialog.

## Prop journeys, stage 3: summary and analytics (2026-12-30)

- **Summary** on the journey row opens the journey summary: net result, budget left (and money added), fees by kind, payouts received; Combine attempts, pass rate, average trading days to pass and to fail; XFAs, how many trading days they lasted, payouts taken; and the full ledger with the running budget.
- Dashboard and Analytics offer each journey as one virtual account, "<name> · journey": its Combines and XFAs in journey order as consecutive periods, so all its trades can be reviewed together. The individual accounts stay available as before.

## Prop journeys continue on one timeline (2026-12-30)

- A reset, a new XFA after a pass and a new Combine after a lost XFA now start at the next trading day's open (17:00 Central) after the previous account's last replay moment, in the same historical month (owner decision: next trading day). If less than a full trading day is left in that month, the next account starts on the journey's next month instead.
- All accounts of a journey share its month order, so a month already played by the journey is not drawn again before the pool is used up.
- Blind practice: the price shift belongs to the journey and month, so the next account's prices line up with the previous account's.
- The next account's chart layout and settings come from the previous account's last month, as between months of one account.
- When it continues inside the same month, the previous account's drawings come along too, matched by market (chart symbol names differ per session with hidden dates). Months of an ordinary account still start without drawings.
- Hidden dates: an account that starts inside a month numbers its days from the month's start, so Day 09 follows Day 08.

## Prop journeys in the Virtual account list (2026-12-30)

- Owner decision: a prop journey is one entry in the Virtual Trading list, mixed in with virtual accounts and backtests. Its row shows the budget, budget left, net result, trades, win rate, trading days and what the journey is doing now, with Reset, Start XFA, New Combine and Add money on the row.
- Expanding it shows its Combines and XFAs as child rows, each like a virtual account (play, months, statistics, delete) but labelled "Combine 2" or "XFA 1 · Standard" with trading days and how it ended, for example "Passed in 6 trading days" or "Closed after 18 trading days · Maximum Loss Limit · 2 payouts $1,800".
- The separate Prop journeys section above the list is gone. The journey API now returns per-account trading days, trades, P/L, best day and payouts.

## Prop journeys, stage 2: Express Funded Account (2026-12-29)

- After a passed Combine the journey offers **Start XFA** (activation fee from the budget) with a choice of payout path, Standard or Consistency, fixed for that XFA.
- The XFA trades on the size's starting balance internally, so the MLL math is shared with the Combine; the card shows the XFA balance, which starts at $0. The MLL trails to $0 and moves to $0 for good after a payout.
- **Scaling Plan:** today's contract limit comes from the last finished day's balance (Topstep's 50K / 100K / 150K tiers in the built-in rules). The daily close, optional Daily Loss Limit and worst-price MLL check work as in the Combine.
- **Payouts:** the XFA card shows progress (winning days of $150+, or trading days and best-day share) and, when eligible, **Request payout**: up to 50% of the balance within the cap per request (doubled with the Daily Loss Limit), at least $125, while flat. The trader's 90% goes into the journey budget as a payout. The server checks eligibility from the saved state.
- After a lost XFA the journey offers **New Combine** at the monthly price.
- New tables, additive: `prop_xfa_accounts` (payout path) and `prop_payouts`. Rule sets may carry an `xfa` block and per-size `xfa` Scaling Plan and payout caps.
- API: `POST /api/prop/journeys/:id/xfa`, `/new-combine`, `POST /api/prop/sessions/:id/payout`.

## Prop journeys: Topstep defaults from the comparison page (2026-12-29)

- The built-in Topstep rule sets now take all prices from Topstep's "Compare all Trading Combines" page on 2026-12-29: Standard $49 / $99 / $199 a month and reset, $149 activation; No activation fee $85 / $129 / $199 a month and reset, free activation. No size needs a price typed in any more.
- The journey dialog chooses like that page: Standard or No activation fee, then $50K / $100K / $150K with the monthly price, and a short table of the chosen size's rules. Own rule sets show as extra choices.

## Prop journeys, part 3: in the app (2026-12-29)

- Virtual Trading has **+ New prop journey**: choose the rules (built-in Topstep Standard or No Activation Fee path, or your own), the size, a name, the budget and the fees. Fees are prefilled where Topstep shows them; empty ones must be entered. Optional Daily Loss Limit, development test, markets and blind practice as for a practice account. The button says what it buys, for example "Buy Combine · $49", and opens Combine 1.
- A **Prop journeys** section above the account list shows each journey's budget, net result, fees, payouts and attempts. After a failed Combine it offers **Reset** with its fee; when the budget cannot pay, it says so. **Add money** tops up the budget and is shown as a deposit.
- In the workspace, a **Combine card** below the open positions shows balance, the MLL level and distance, the Profit Target left (and when consistency raised it), best day, trading days, contracts and, if chosen, today's P/L against the Daily Loss Limit. It is status only; no extra warnings.
- When a Combine fails or passes during play, one app dialog says so and offers Save & exit. The footer names the Maximum Loss Limit instead of capital exhaustion.
- Server: each new virtual month of a Combine charges the monthly price to the journey; without enough budget the month cannot start. Reset (`POST /api/prop/journeys/:id/reset`) and deposit (`/deposit`) endpoints. A journey keeps its practice options for resets.
- Browser check `scripts/prop-journey-preview.cjs` (desktop and phone) in CI.

## Prop journeys, part 2: Combine rules in the replay engine (2026-12-29)

- New shared rules module `client/utils/propCombineRules.js`, used by the browser engine and the server. Everything except a failure is calculated from saved trades: a Combine is flat at the daily close, so the trailing MLL, best day, trading days and passing follow from closed trades.
- **Maximum Loss Limit:** trails each finished day's balance, never falls, locks at the starting balance (static if the rule set says so). Equity is checked at each open position's worst price of the completed candle. A touch fails the Combine through the existing irreversible account-failure path; positions close at the candle close with the reason "Maximum Loss Limit reached", and the server checks that price against the original data.
- **Profit Target and consistency:** the target rises to best day ÷ consistency share. A Combine passes at the end of a trading day with the target and minimum days met; it is then read-only and cannot continue into another month.
- **Daily close:** no new positions from 15:08 Central until 17:00, waiting entries are cancelled, and positions close on the candle that ends after 15:10 ("Prop daily close").
- **Max contracts:** open plus waiting entries, micros at 10:1; a larger entry is refused with the limit in the message.
- **Daily Loss Limit** (when chosen for the journey): flatten, cancel entries and no new positions until the next trading day.
- **Server checks on save:** a realized loss through the MLL without a failure is refused, as are entries in the no-entry window and open contracts above the limit. The journey's account status becomes failed or passed. A session view now carries its prop link and, in full, the trades of earlier months.

## Prop journeys, part 1: rule sets and journeys on the server (2026-12-29)

- First step of simulated Combine and XFA accounts in Virtual Trading (design: [VIRTUAL-PROP-ACCOUNTS.md](VIRTUAL-PROP-ACCOUNTS.md)). Server only; nothing in the app changes yet.
- New tables, additive: `prop_rule_sets`, `prop_rule_set_versions`, `prop_journeys`, `prop_accounts`, `prop_ledger`.
- Two built-in rule sets, "Topstep Combine, Standard path" and "No Activation Fee path", as published on 2026-12-28: 50K / 100K / 150K, Profit Target, trailing end-of-day MLL, 55% consistency, 2 minimum days, max minis, optional Daily Loss Limit, 15:08 last entry and 15:10 close (Central time). 50K prices come from Topstep's page; prices it does not show stay empty and the journey asks for them.
- Own rule sets: create, edit (new immutable version) and archive, as with personal risk profiles. Only a rule set's current version starts a new journey; a journey keeps its own copy, so later edits never change it.
- Creating a journey checks that its budget covers the first Combine, charges it to the journey ledger and opens Combine 1 as an ordinary practice account with the size's starting balance. If no practice data fits, nothing is saved.
- API: `/api/prop/rule-sets` (GET, POST, PUT /:id, DELETE /:id) and `/api/prop/journeys` (GET, GET /:id, POST).
## Contract limits follow the account in Combine and XFA (2026-12-29)

- In Connections → **Trading in Combine and XFA** you choose the account size once. RR then uses Topstep's limit: fixed for a Combine, the Scaling Plan step from the balance at the last close for an XFA. The window shows **Max today**, and the ticket does not go above it. The account list shows type and size after the name. Full screen on the phone does not name the account, so the open position has the room. Today's profit counts from the next trading day.
- An own, lower limit is optional. For other account sizes or changed rules, choose Other and enter one.
- Database: `live_trading_accounts` gets `account_size`, and the own limit becomes optional. The table is rebuilt once and saved choices are copied.

## Trading in Combine and XFA accounts (2026-12-29)

- Live can trade a Combine or XFA once the trader turns it on: Connections → **Trading in Combine and XFA**. Off for every account by default. Live Funded stays read-only.
- Each account has a largest size in minis. RR does not send an entry above it, counted over all markets with waiting orders, or opposite to another Combine or XFA in the same market (a mini and its micro are the same). Closing is never stopped.
- The ticket remembers contracts, SL and TP per account there, starting at 1 contract, and shows the account name.
- Splitting SL and TP stays Practice only for now. Practice works as before.
- Details and known limits: `docs/LIVE-COMBINE-XFA.md`.

## Charts load again after a quiet period or a server restart (2026-12-29)

- With a chart open for more than 15 minutes without a history request, switching timeframe could show "History unavailable" and stop at an old candle, and **Reconnect charts** did not help. A server restart did the same to an open page.
- Cause: the server kept its list of TopstepX contracts for 15 quiet minutes, in memory only, and refused history and price-stream requests without it. The page only asked for the list when it first loaded.
- The server now reads the list again when a request needs it, once for simultaneous requests, inside the shared request budget (`ChartCatalogues`). A contract that is not on the list is still refused.

## Taps stay where things are drawn after rotating the phone (2026-12-29)

- After rotating an iPhone Home Screen app, iOS can leave the page shifted by the status bar height (59 pt) while the pinned workspace is still drawn in place. Taps then landed that far off: the gear pressed the full screen button below it, and the button to leave full screen could not be reached. Phone Live and Demo now detect the shift after a rotation, a closed keyboard or a return to the app, and on every tap, and put the page back. An open keyboard and pinch zoom are left alone.
- A problem report includes each shift and whether it was corrected (`view-shift`).

## Phone Live and Demo stay in place outside full screen too (2026-12-29)

- On an iPhone the whole page could slide up in the normal phone view, hiding the header and leaving an empty gap below. Only full screen was protected (2026-12-25). The workspace is now pinned and the page locked whenever phone Live or Demo is shown; the ticket and history still scroll inside it. Other pages scroll as before, also while Live stays open in the background.

## Account check in Trading Diagnostics (2026-12-29)

- Trading Diagnostics has an **Account check**: press it to see what TopstepX reports for each account (simulated, can trade, visible, complete order list). Step 1 of trading Combine and XFA accounts in Live; see `docs/LIVE-COMBINE-XFA.md`.
- Read-only. It sends no order, stores nothing and gives no permission to trade. One account list and at most 10 order reads per press, inside the shared request budget, at most once every 15 s.
- A value TopstepX leaves out is shown as "Not reported", never as no.

## Each timeframe keeps its own price scale (2026-12-29)

- The price scale now belongs to the timeframe too. If you dragged the price axis on 1h, that range no longer follows you to 5m; going back to 1h brings it back, and a timeframe left fitted comes back fitted.
- A timeframe you have not opened yet is fitted to its own bars instead of taking the last timeframe's range.
- TradeCanvas fork commit e2eeeae (on top of the drawing-options fix ae2e100). Live no longer puts the old timeframe's price range back after loading the new timeframe's history.

## Drawing settings carry over to the next drawing (2026-12-29)

- A tool option changed in a drawing's settings dialog and confirmed with OK, such as switching off the price on a horizontal ray, is now used for the next drawing of that tool too, on the phone and the desktop. Before, only the colour, width and line style carried over; options needed Save as default. Cancel keeps nothing.
- TradeCanvas fork commit ae2e100 (on top of 243e44a). Kept in the browser like the remembered colour.

## Each timeframe comes back to its own view (2026-12-29)

- A timeframe you have already looked at now comes back exactly as you left it: its own zoom, and either the latest bar at the same distance from the right edge (it keeps following new bars) or the same moment in the past. Before, it opened where the previous timeframe was looking, so a 5m chart set up at the latest bar could come back with the latest bar off screen after looking at 1h.
- A timeframe you have not opened yet still opens where the last one was looking.
- TradeCanvas fork commit 243e44a.

## Order ticket ready at once after a wake: the server's newest price (2026-12-29)

- After a wake or a new page load the order ticket waited for the next price change before it allowed trading, because a quote heard before the connection opened was never used. In a quiet market this took 3–14 s although the server's price stream was running the whole time.
- The server now sends its newest live quote with the first market frame, together with the stream's epoch, when the quote is less than 15 s old. The browser uses it only when the epoch matches the candle snapshot (same unbroken stream) and the normal freshness check accepts it. Reference quotes, REST prices and candle closes are still never used, and the 15 s limit for trading is unchanged.
- The problem report now shows the market price at connect: `market-price` with `source` `server-latest` (sent quote, its age, accepted or not) and `stream-first` (first stream price, time since connect).
- Server: `SharedMarketHub` lease `latest()`, `createProjectXNoticeBuffer().initial(…, latest)`. Browser: `initialLatestPriceEvent` in `client/utils/liveStreamingCharts.js`.

## Charts keep their place when the timeframe changes (2026-12-29)

- Changing the timeframe in Live, Demo and Virtual Trading (phone and desktop) opens the new timeframe centred on the moment you were looking at. If you were at the latest bar, you stay at the latest bar.
- Each timeframe keeps its own zoom: zoom out on 1h, go to 1m and back, and 1h is zoomed out again. The zooms are kept while the chart is open, not after a reload.
- If the new timeframe's history does not reach that moment yet, the chart opens at its first bar and moves on to the moment as older bars load, unless you move the chart first. Switching back and forth without touching the chart returns to the same moment.
- TradeCanvas: `Chart.setRememberTimeframeViews(true)` (fork commit bf90e7f). Live's own step that jumped to the latest bar after a timeframe change is now only used when the data source changes for the same timeframe.

## Phone wake: data back as soon as the server answers (2026-12-29)

- After a longer phone sleep the first requests fail while the network comes back, and each part of Live (account, journal, chart executions, drawings, price alerts, order preferences, layout) then waited out its own retry: 2 s, 5 s, 15 s. Orders could appear 15–20 s after the wake although the server already had them.
- Now a request that got no answer at all (network error or timeout) retries every second for the first 30 s after a wake, and as soon as any request or relay frame reaches the server again, every such waiting retry runs at once. The account cache is read straight away.
- HTTP errors, invalid answers and server limits (429, retry-after) keep their own delays, and nothing is released on ordinary successful polls, so no route is polled faster in normal use. Only the server is asked, never TopstepX.
- `client/utils/recovery.js` (`scheduleRead`, `onServerReachable`, `serverReachable`); tests in `client/utils/recoveryWake.test.js`. Details in `docs/MOBILE-RECOVERY.md`.

## Ticket overlays readable; closed cover over the whole ticket (2026-12-29)

- The overlays on the order ticket had no background at all: `--bg-surface` holds an "r g b" triplet, so `color-mix()` with it was invalid CSS. They now use `rgb(var(--bg-surface) / …)`. This fixes the closed cover, the notice over Buy/Sell (now 92 % opaque and a little larger), the Virtual suspension overlay and the waiting-for-execution overlay.
- The closed cover is large text over the whole ticket, and it shows even with a position or order (Topstep flattens everything before the close). Still not during the flattening window.

## Trail in the normal Virtual Trading workspace (2026-12-28)

- The Trail button and the chart menu's "Trail the stop-loss" / "Stop trailing the stop-loss" now also work in the shared V3 Virtual Trading workspace, where new sessions open. Before, Trail was only in the older single-market workspace. Split SL levels move together and keep their gaps; the TP stays; a step that would reach the market waits for the next candle.
- During playback the SL follows every replayed candle, not only the ones drawn on screen. Trail is kept in the open tab only and is not saved with the session, as in Live.
- Browser check: `scripts/trail-preview.cjs` (Live against an offline TopstepX, and `--virtual`) on phone and desktop sizes, run in CI.

## Order ticket covered while trading is closed (2026-12-28)

- While the market or Topstep trading is closed, a semi-transparent overlay covers the whole order ticket with "Market closed", "Topstep trading closed", "Weekend closure" or the holiday name. It is not shown during the flattening window, or while a position or working order is open, so those stay manageable.

## Trading connection: the reason is shown, nothing jumps (2026-12-28)

- The "Practice device execution · Retry connection" row above the order ticket is gone. While connecting, and after a failed connection, the message covers the Buy/Sell buttons, with Retry beside it. The read-only line is hidden while such a message shows.
- A failed connection now says why (for example "TopstepX says this account cannot trade right now", "TopstepX sign-in failed", "The unlock was cancelled") instead of a general text, and the reason goes into the trading trace. The account check itself is unchanged.

## Order ticket messages no longer move the controls (2026-12-28)

- No more text after a successful action ("Position closed…", Close all's "everything is closed"); the chart and Open positions already show the result. The help line about editing working orders is gone, and Close all's two-tap warning is only the button's own "Tap again to close all".
- When both Buy and Sell are unavailable, the reason covers those buttons: waiting for TopstepX, another device's unfinished order, waiting for account data, loading preferences, paused for no fresh price.
- Errors, a Close all problem and the trail, drawing and checklist warnings float above the Buy/Sell row in the shared ticket (Live and Virtual). Errors stay until × is tapped; warnings fade after 8 s.
- The locked-submission recovery box stays inline, since it has the recovery buttons.

## Order ticket: fewer lines when trading is closed, no hidden orders (2026-12-28)

- The "Practice entry paused · Topstep trading closed" line under the order ticket is gone; the status under the chart already says when trading resumes. Other paused reasons (waiting for account data, no fresh price) still show.
- Working orders lists only orders that are on the chart. A Position Bracket leg parked far away, which the chart does not draw, is no longer listed as "hidden · no SL/TP".

## Trail button: the SL follows the market (2026-12-28)

- A **Trail** button next to BE (Live on TopstepX and Virtual Trading) and a "Trail the stop-loss" chart menu item. While on, every SL line moves with the market's best price, keeping its distance and the gaps between split lines; it never moves back. Turn it off with the same button; it turns off by itself when the position closes.
- It works while RR is open on that device. Otherwise the stops stay where they were. TopstepX's own trailing stop is not used, because it is left working after the position closes (Practice test 15).
- The Trailing stop… and Bracket order… buttons, and the chart menu's trailing and bracket entries, are gone.
- Design: [DYNAMIC-OCO-POSITION-BRACKETS.md](DYNAMIC-OCO-POSITION-BRACKETS.md), "Trail".

## Practice test 15: trailing stop with a Position Bracket (2026-12-28)

- New discovery test under Developer tools → Independent order tests, selected by default. With 1 contract and the automatic Position Bracket it asks TopstepX to turn the native stop into a trailing stop; if that does not happen it places a separate trailing stop, checks that it follows the market, and whether TopstepX cancels it with the position. Answers decide how trailing stops work without Auto OCO. Details: [ORDER-LIFECYCLE-ACCEPTANCE.md](ORDER-LIFECYCLE-ACCEPTANCE.md), test 15.

## Inactivity alerts: accounts grouped by provider (2026-12-28)

- The account picker under Alerts → + Add alert → Activity is grouped by provider (TopstepX, CSV import, other brokers), with the same names as account management, which now shares the naming helper (`client/utils/providerLabel.js`). TradeZella history is left out: it is a one-time move into RR and never gets new trades.
- Each watched account in the Activity section shows its provider in small text.

## Close all's "done" message goes by itself (2026-12-28)

- After Close all, "Account was already flat" or "Account verified flat" stayed until the page was reloaded. It now goes after 6 seconds. A problem, or a flat account with an unresolved RR order, stays until the next Close all.

## A waiting order dropped across the price changes type (2026-12-28)

- Dragging a waiting limit or stop entry across the current price was refused ("A buy limit goes below the current price"). It now becomes the other type at the dropped price and keeps waiting with its planned SL and TP: a buy limit dragged above the price is a buy stop there, a sell stop dragged above the price a sell limit. It never enters at once; a market order is one tap away for that.
- TopstepX cannot change an order's type, so RR cancels the order and then places the new one. If TopstepX refuses the new one, RR says that nothing is waiting now.

## Live chart status dot shows only problems (2026-12-28)

- The chart's always-green "Live" dot and word are gone. In their place RR shows its own dot on the status bar, and only while something is wrong for at least 5 seconds, so a normal reconnect, a chart opening or the phone coming back doesn't flash it.
- Amber: the chart's market data is late, stale, reconnecting or disconnected while the market is open. Red: the TopstepX account stream is offline, reconnecting or refreshing, so RR can't confirm orders and positions straight away. Red wins when both are wrong.
- Desktop shows the dot with a short word ("Data delayed", "Trading offline"); the phone shows the dot alone, and a tap opens the details. Hovering gives the details on both. The market's own closed state is not a problem.
- Logic in `client/utils/liveHealth.js`, the status bar item in `client/utils/liveHealthItem.js`.

## Inactivity alerts for funded accounts (2026-12-28)

- Prop firms close funded accounts that go too long without a trade (Topstep: an XFA traded less than once every 30 days "may be closed"). RR now warns before that happens. Every account marked XFA is watched automatically; any other account, for instance a funded account at another firm, can be added in Alerts → + Add alert → Activity.
- The clock is the newest trade RR has in the journal for the account, in calendar days. The rule is the user's own per account: "trade at least every N days" (default 30) and "warn M days before" (default 7). Nothing is Topstep-specific, so other firms' rules are just other numbers.
- A phone notification comes once when the warning time starts and once more on the last day, between 09:00 and 21:00 in the user's display time zone (sooner if the deadline is under 12 hours away). A new trade starts the clock again. Alerts shows an Activity section; days left appear from three days before the first warning, and a warning line is shown while one is due.
- TopstepX lists only active accounts. RR remembers that list from the reads it already makes (journal sync and connection status), so a lost or closed XFA goes quiet. No extra provider requests. For providers without such a list the warnings stop once the limit has passed.
- If the journal is not synced, a warning can come although a trade was made; it cannot come late for that reason.
- Database: one new table, `rr_account_inactivity` (per user and RR account key: on/off, limit, warning days, provider-active flag, last warning sent). Additive and safe to run twice; nothing existing changes. Design: [ACCOUNT-INACTIVITY-ALERTS.md](ACCOUNT-INACTIVITY-ALERTS.md).

## Close above and close below alerts (2026-12-28)

- A price alert can now fire on a candle close: **Close above** fires when a candle opens at or below the level and closes above it; **Close below** is the mirror image. A candle that gaps open across the level does not count. The candle is the alert's own timeframe (1 minute to 1 day), with the same boundaries as the chart; the daily candle closes at the 16:00 Chicago close.
- Choose it with "When" when adding a price alert, or switch an existing Touch alert in its row. The timeframe picker of a close alert only offers timeframes with a fixed candle. Changing the timeframe or the type starts the alert afresh and keeps it armed.
- The server decides from the live trades when it saw the whole candle. Otherwise, for example when the alert was created mid-candle or the stream had a gap, it reads that one candle from TopstepX a few seconds after the close. The phone message reads "Closed above 3650 on 5m · Close 3651.2".
- Database: one new column on alerts (`on_close`, default 0) and one on alert events (`close_timeframe`). Additive and safe to run twice; existing alerts are unchanged.

## A simpler order panel: SL/TP in order entry (2026-12-28)

- The "Dynamic OCO · Position Brackets" section is gone. RR always trades this way, so the trader does not need to know about it. Order entry has a folding SL/TP row instead: ticks, with the dollar value for the selected quantity, remembered per market. Its ? explains the chart gestures and the TopstepX setting.
- "Close all" is now a small link at the top right of order entry, still two taps. It works as before.
- The "Bracket order…" button (Auto OCO) is gone; "Trailing stop…" stays. With developer tools on, a switch can still turn Dynamic OCO off for the Auto OCO tests.
- TopstepX's bracket setting cannot be read through its API, so RR looks at the bracket that comes with each fill. Missing, or nearer than the planned SL or TP, gives one message with what to set in TopstepX.
- The history note under the chart no longer appears for exchange holidays or for reaching the start of the stored history. A missing weekday that is not a US exchange holiday is still reported.

## Planned SL/TP shown at once when a waiting entry fills (2026-12-28)

- When a waiting entry filled, TopstepX's own SL and TP appeared at its Position Bracket distances, then jumped to the planned prices when RR moved them, under a second later.
- The chart now shows the planned prices from the moment of the fill (owner decision 2026-12-28: a display that runs ahead of the orders for under a second is fine). Only for the fill that opened the position, with exactly TopstepX's one SL and one TP, and for at most 3 seconds: if RR has not moved them by then, the real orders show again.

## The phone sees a fill as soon as the stream reports it (2026-12-28)

- With Live open, the chart and order ticket show the server's copy of the account, which the device asks for once a second. A fill reached the device at once through the stream, but the ticket only saw it at the next turn, up to a second later. RR then started moving the SL/TP of a filled waiting order that much later (0.9 s in the owner's trace).
- A stream change now asks the server again at once, at most every 150 ms. The server applied the event before relaying it, so its answer already has it. Only RR's server is asked, never TopstepX. After a failed request the usual wait still applies.

## Waiting orders stay where they are dropped; faster SL/TP after their fill (2026-12-28)

- Moving a waiting limit or stop entry, or its planned SL or TP, made the line jump back to the old price until TopstepX confirmed, then jump to the new one. It now stays where it was dropped, as other order moves already did.
- When a waiting entry filled, RR asked TopstepX again what became of the order, although the stream had already reported the fill, and read the account a second time to find TopstepX's bracket. It now uses the stream's report when the stream is whole (owner decision 2026-12-28), and the first read when it already shows the bracket. That saves about half a second between the fill and the SL/TP reaching their planned prices.
- With Position Brackets on and no amounts set in TopstepX, TopstepX puts its own SL and TP 4 ticks away at the fill. They stay there until RR moves them, so a short jump remains.
- The trading trace records when RR first sees a waiting entry that needs settling and when it starts (`waiting-settle`), to find a pause of about 0.6 s seen before the start.

## Quiet accounts are read less often (2026-12-28)

- Every account shown in Live used to be read in full (positions and orders) on every account read, whether anything was happening on it or not. With several accounts most of those requests found nothing.
- Every shown account stays on the server's live stream, and all balances are still read every time. While that stream is healthy, a full read now skips a quiet account and keeps its last result (marked `carried`). Quiet means flat, with no working orders, no stream event in the last 10 minutes, and not selected in Live on any device.
- Quiet accounts take turns, so each is read again at least every 5 minutes in case the stream ever misses something (`server/src/services/AccountReadPlan.ts`). A stream event on a quiet account, or selecting it, reads it at once.
- A kept result is used only if it was read after the current stream was ready. Without a healthy stream every account is read as before. The stream check skips kept results, and the order checks still need a fresh read of the selected account.
- "Accounts shown in Live" is unchanged and still decides which accounts are listed and watched.
- Communication benchmark, six accounts, 5 minutes: account requests with Live open 30.8 → 18 a minute, with the tab closed 28 → 12. The dropped test event was still caught, with no false alarms.

## Full account reads every 30 s while the stream is healthy (2026-12-28)

- With Live open, RR read the whole TopstepX account (balance, orders, positions, trades) about every 10–12 s, even though the live stream already delivers each change. The stream check had found 0 missed and 1 late event in 16,153 checks.
- While the server's own User stream is open and has applied every event since the last full read, the full reads are now 30 s apart (owner decision 2026-12-28). In the communication benchmark this cut account reads with Live open by about 30%.
- Every age check follows the same rule (`client/utils/accountFreshness.js`): a read may be up to 35 s old only while it is marked stream-backed (`streamPollMs`); otherwise the old limits apply. The server adds the mark only while its stream is healthy, so the marked read and the stream agree.
- When the server's stream closes while someone is looking, the next read is pulled forward. Reads at start, reconnect and wake are unchanged. With the tab closed nothing changes.
- The fast baseline waits up to 35 s on the server and 40 s on the device for the next read, so it is not reported unavailable between reads.
- The stream check keeps running on every full read, so it now collects about a third as many checks per hour.

## Live is ready at once after another RR view (2026-12-28)

- Leaving Live for another view removed the trading panel and showed a read-only copy. Coming back built the panel again, so it jumped and Buy/Sell stayed disabled for a moment.
- The panel now stays in place while Live is hidden, just as it does when the whole tab is behind another tab, so it is ready the moment Live is shown. Automated Practice tests still stop when Live is hidden.
- Open P/L and equity stay filled in, and the journal statistics keep their figures while they refresh instead of showing loading.

## Settings gear in the toolbar's corner (2026-12-28)

- The chart toolbar's Settings is a gear alone, without the word, at the far right of the toolbar, where RR's other gears are. Its name stays for screen readers and as the tooltip. It still never folds under "more".

## Trading stays ready after switching tabs (2026-12-28)

- Every return to the RR tab, even after one second, closed the price and account connections and built them again. Until a new price and a verified account had arrived, trading paused with "Waiting for a fresh WebSocket quote or trade".
- A desktop tab behind another tab keeps running, and so do its connections. RR now checks that on return: if the page provably ran the whole time, the market relay kept delivering (at most 12 seconds between frames, its heartbeat is 10) and the account stream is still connected, sound and verified, nothing is rebuilt and trading stays available.
- Everything else recovers as before: a phone that stopped the page, a tab the browser froze, a page restored from the browser's cache, a network change, a sleeping computer, a quiet or broken price feed, or an account stream that is not fully verified. Freshness checks on prices and orders are unchanged.

## Plain message when the device's clock is wrong (2026-12-28)

- When the device's clock was more than two seconds behind, trading paused with "Market timestamp unavailable or clock mismatch". The message now says about how far behind the clock is and to sync it in the device's date and time settings.
- The pause no longer flickers. Price time is compared with the moment the price arrived, not with the current time, so a slow clock no longer allows trading for a few seconds whenever the market is quiet. After a sync, the next price clears the message.
- Prices that arrive 15 seconds or more late now say so, or that the clock may be ahead.
- The clock is deliberately not corrected: after an order, RR searches TopstepX up to this device's time, so a slow clock could leave a new order unconfirmed. The limits are unchanged.

## Desktop chart Settings in groups (2026-12-28)

- The desktop chart toolbar's Settings has the phone's groups on the left: Chart, Trades on chart, Order labels, Order confirmations and Advanced (the historical data cache). The menu keeps its size and opens on the group used last. Live and Virtual share it.
- No Save or Cancel: each change is saved as it is made, by the same code as on the phone. A failed save is shown and the change put back; an invalid number of trades goes back to the last valid one. Reset defaults now asks first, because it takes effect at once.
- TradeCanvas's own settings open from Chart, More chart settings, with a back arrow and no OK or Cancel. Their separate toolbar button is gone, so there is one settings button. The chart's right-click menu still opens them as before.
- No setting is removed, and the saved preferences are unchanged.

## Lock screen: unlock or request access, not both (2026-12-28)

- A browser that has unlocked RR Metrics before now only shows **Unlock with passkey**. A browser RR does not know only shows **Request access**. The rest is behind one link: "Trouble unlocking?" or "Other ways to get in", with the other choice and the administrator key.
- "I already have a passkey" stays available on an unknown browser, because a passkey can arrive through a password manager and cleared cookies make a known browser look new. The server cannot see either.
- If the browser refuses a new passkey because the device already has one, the screen says so and switches to unlocking.
- When no passkey is left, only the administrator key is offered.
- The server remembers a browser with an HttpOnly cookie derived from its passkey. It grants nothing, survives locking, is renewed at each unlock and stops counting when the passkey is revoked. Unlocked browsers are marked automatically. No schema change.

## Win Rate tile layout (2026-12-28)

- On a low, wide Win Rate tile the percentage was drawn on top of the gauge and the win/loss counts were cut off; the narrow tile lost its coloured bar. Since the start screen change of 2026-12-24 the app stylesheet loads at the end of the page, so its general layout classes overrode the tile's own rules, which sat in a `<style>` inside the component. The rules now live in `globals.css`, like those of the Average Win/Loss tile. The numbers were never affected.

## Phone chart: Auto in the corner, settings that save themselves (2026-12-28)

Phone:

- **Auto** is in the chart's bottom-right corner, under the price column, also in full screen and in Virtual. It is lit while the price scale follows the candles. It is gone from the status row.
- The price column is 8 points narrower. It makes room for the candle countdown when that is wider than the prices, as on the daily chart.
- **More chart settings** opens with a back arrow to Chart options and no OK or Cancel. Each change is kept as it is made; Undo takes back everything changed in one visit.
- Trades on chart, Order labels, Order confirmations and Candle change are saved with each change instead of when the page is left. If saving fails, the change is put back and the page says so. An invalid number of trades goes back to the last valid one.

Phone and desktop:

- The price at the finger or crosshair is always one the market trades at (0.25 for Micro Nasdaq, 0.1 for Micro Gold). The line itself follows the pointer exactly.
- A price alert between two tradable prices triggers at the nearest one. The line and its stored level do not move. The step is the one TopstepX gave for the contract; without it the level is used as drawn.
- The faint market name behind the candles follows a market switch.
- "Follow statistics" is now "Same period as Statistics".
- The order label preview shows amounts in Live too, from the chart's last price.

No schema change. Uses TradeCanvas `d6af0de` (raptorjr/tradecanvas#47).

## Daily chart in the first hour of a trading day (2026-12-28)

- TopstepX dates the current daily candle at midnight UTC of its trading date, but the session opens the evening before. Until midnight UTC (one hour in winter, two in summer) that candle was ahead of the clock and rejected, so the daily chart in Live stood still on the previous day, with "History unavailable" and no countdown. The one candle dated at the coming midnight UTC is now accepted for current daily snapshots; every other future candle is still rejected, and completed history is unchanged.

## Neutral server wording and alert focus (2026-12-27)

- Messages, settings, code, tests and documentation say "the server" instead of the private name of the owner's own server. Test addresses use `.example`. The self-hosted workflows are now `server-tests.yml` and `server-benchmark.yml`, started by `server-test/<topic>` and `server-bench/<topic>` branches. They run on the repository's only self-hosted runner without needing its private label.
- The Alerts popup no longer opens with the gear highlighted. It starts on the alert it was opened for, otherwise the first alert, or on Add alert when there are none. The whole row is highlighted, not a button in it, so Enter cannot disarm or delete an alert.
- No stored-data or schema change.

## Shorter AI instructions (2026-12-26)

- Documentation only; the app is unchanged and nothing needs deploying. The AI Development Guide now holds lasting rules only, and AI tools read the sections they need instead of all of it.
- Older feature notes, dated December checkpoints and the finished ChatGPT CSV hand-over moved word for word to [AI-GUIDE-NOTES.md](AI-GUIDE-NOTES.md).
- Corrected steps that still said to commit straight to `development`; all work goes through a branch and pull request.

## TradeRaptor brand preview themes (trial, 2026-12-25)

- Settings → Appearance has two new built-in themes, **TradeRaptor Teal** and **TradeRaptor Amber**, so the owner can compare the two candidate brand colours in real use. Both use the same dark/light neutrals and the shared profit/loss colours; only the brand accent differs. Amber moves the warning colour to coral red so warnings stay distinct from the brand.
- While a TradeRaptor theme is active, the sidebar shows the raptor mark and the TradeRaptor working name instead of the RR Metrics logo. All other themes, and the favicon, are unchanged. RR Metrics remains the approved name; TradeRaptor is a trial.
- No stored-data, schema or chart changes. To end the trial, remove the two presets and the sidebar block, or switch back to another theme.

## Trade Syncer removed (2026-12-25)

- The original RR Metrics page that copied Tradovate orders from one account to others is gone, with its server routes, its Tradovate order functions and its live connection. It was already hidden from the menu. Tradovate trade import is unchanged.
- New databases no longer get its two tables (`trade_syncer_configs`, `syncer_order_log`). In existing databases they stay untouched and unused.

## TopstepX provider tile (2026-12-25)

- Settings → Providers → TopstepX is rebuilt around three stages: connect, choose accounts, daily use. One list, "Accounts in your journal", with a tick, the number of trades and a suggested type; new accounts are marked. Two switches: Import trades automatically and Use in Live. Before connecting, the tile offers two choices: connect, or import CSV files without an API subscription. History collection, Import everything again, another login and Disconnect are under More.
- Changing the accounts no longer re-imports everything: only a newly ticked account reads its full history. Unticking keeps the trades. After a longer pause an import goes back to the last successful one instead of only 24 hours.
- Removed: weekly full import setting, interval choice, copy-trading options, currency choice, display names and clearing the setup. Saved multipliers and display names still apply. No schema change; existing setups need no new import. See [TOPSTEP-SYNC.md](TOPSTEP-SYNC.md).

## Phone candle line (2026-12-26)

- Phone charts in Live, Demo and Virtual no longer repeat the market and timeframe inside the chart; the row above it already shows them. Open, high, low and close get that room and normally fit on one row.
- The candle's change is off on the phone and can be turned on in Chart options → Candle change. On an iPhone it still fits on one row for Micro Gold; longer prices such as Micro Nasdaq may need a second. Saved per user (`phoneCandleChange` in the chart settings; no schema change). Desktop is unchanged and TradeCanvas needs no change.

## Phone settings without Done (2026-12-26)

- The pages in Chart options, and the favourites for timeframes and drawing tools, no longer have a Done button. They save by themselves; Back and Close are at the top.

## Phone price column (2026-12-25)

- Phone charts in Live and Demo let the price column fit its numbers instead of always taking 70 px, so the chart is wider in and out of full screen. Longer prices, tags and the crosshair's price still widen it. Desktop is unchanged. Uses the new `minPriceAxisWidth` chart option in TradeCanvas `2b168d6`; independent of the full screen trial.

## Full screen (trial, 2026-12-24)

- Phone Live and Demo: a full screen button in the chart's top row shows only the chart; the same button returns. Account header, ticket, statistics and history are hidden with CSS but stay mounted, so the chart, drawings, streams and all chart order gestures continue unchanged. Implemented in RR rather than with the browser Fullscreen API, which iPhone Safari offers only for video. A lock or lost chart brings the header back.
- The page is locked and the chart pinned to the screen while phone full screen is on, so dragging cannot slide the chart off (2026-12-25).
- While full screen, the free space left of the market status shows position and unrealized P/L, working orders, or why trading is paused. Ticket messages appear on the chart: ordinary refusals fade, uncertain or unresolved order results stay until dismissed or resolved and offer **Show ticket**.
- Desktop: chart-only full screen is deliberately not offered. Live now has the same whole-workspace fullscreen button as Virtual, replacing the chart library's button that expanded a single chart cell.
- Owner approved this as a trial that may be reversed. It is one self-contained change without stored settings, schema or TradeCanvas changes: revert the merge commit to remove it.

## CSV import — TopstepX file provenance and account workspace

- NinjaTrader has its own CSV import: setting, row, logo and account tiles. It reads the Trades export from Trade Performance with its real commission and fees, checks whether Profit is before or after costs, and handles regional number and date formats. Prop firms on Tradovate accept this export too. Built from the documented layout; not yet verified with a real export. See [csv-import.md](csv-import.md).

- Tradovate and seven prop firms on Tradovate (Apex, Blue Guardian, FundedNext, Lucid, My Funded Futures, Top One, Tradeify) each have their own CSV import: a setting in the provider tile, a row with logo and account tiles, and their own group in the account selector. The Performance and Position History reports need only an account name, time zone and costs. Additive `provider_key` column on CSV accounts. Built from the documented layout; not yet verified with a real export. See [csv-import.md](csv-import.md).

- Generic CSV review fixes (2026-12-23, no schema change): journal edits and deletions no longer lock an account; a removed file can be imported again with a corrected mapping; broker corrections show current and new values with an Update or Keep choice; identical ID-less fills can be confirmed; automatic import continues after a rate change; AM/PM times, currency symbols and accounting negatives are read. Adding a note to an imported trade no longer alters its times, ticker or zero P/L. CSV-first linked Topstep trades can be deleted. See [csv-import.md](csv-import.md).

- Generic CSV account gear now supports previewed renaming and protected permanent removal. An approved additive nullable source-account name preserves broker matching independently of the RR display name; row IDs, history and annotations survive renaming. Removal verifies all source evidence and blocks annotated or independently supported trades, revokes monitoring and deletes only the confirmed account scope. See `docs/csv-import.md`.

- Generic CSV account gear can preview and adopt the latest active revision of its existing saved format. Compatible defaults, stable identity, previous journal trades and batch evidence are retained; incompatible defaults are cleared, changed mapping pauses automatic monitoring, and potentially ambiguous revision overlap requires manual review. No schema migration or other provider changes. See `docs/csv-import.md`.

- Generic CSV supports independently mapped, explicit round-trip fee and commission rates per exact instrument and account. Discovered markets appear in the mapping wizard and saved account gear. The approved additive migration stores rates separately; reported costs and previous trades remain unchanged. Unknown rates and changed-rate ID-less overlaps require review, including automatic folder imports. See `docs/csv-import.md`.

- Owner-approved reusable generic CSV format versions: explicit save after valid preview, exact structural recognition across accounts, reuse of mappings and source conventions without storing fixed account values, saved format management (inspect, rename, archive/restore). One additive profile-scoped format table; generic account/trade persistence and import provenance remain future work.

- Generic CSV has its own provider tile and profile-scoped Enable CSV import checkbox (default off). Tools → CSV import appears only when at least one CSV provider is enabled; only enabled providers are shown or offered for routing. Reuses the existing CSV preference table; TopstepX accounts, folder opt-in and imports are unchanged by generic preference changes. Generic remains a read-only mapping preview.

- Generic CSV format questions are now inferred from mapped file values; actual source examples appear only for ambiguous number/date interpretation, mixed cost signs or missing source time zone. Correctly grouped thousands are supported; incompatible conventions and unsafe mixed costs block a valid preview. Fixed numeric values are independent of source conventions. No persistence, schema or TopstepX changes.

- Generic CSV first slice: peer new-account tile, file-first completed-trade mapping and read-only preview, explicit generic fallback for single unknown workspace drops. No saved generic accounts/templates/trades or changes to existing import/reconciliation contracts. See `docs/csv-import.md`.

- Add compact question-mark help beside the CSV import workspace heading for dropping CSV files onto existing and new account tiles or elsewhere in the view. No import behavior changes.

- API-linked CSV accounts are grouped in an initially collapsed provider subsection, with an attention count when review is needed. The original tiles and all actions remain available on expansion; the normal grid contains new and unlinked accounts. Remove duplicate API link status from Account details. Uses existing server binding metadata, not API online status; no data, monitoring or reconciliation changes.

- Owner-approved saved-file removal simplification: default checked **Retain existing trading costs** preserves only exact reported historical totals for independently reconstructed Orders trades in their existing CSV journal links, without new schema or market rates. Fresh Trades and independently reported API costs retain precedence, no unrelated trade inherits a cost, and incomplete executions stay blocked. Confirming removal persists the totals and file state atomically; unchecking reopens the existing missing-cost flow if needed.

- Saved CSV removal now asks inline for historical Orders costs when surviving evidence reconstructs the exact position but loses its fee/commission evidence. Existing cost normalization, full before/after proof, explicit impact confirmation and transactional settings/file status write remain mandatory; incomplete executions, protected journal data or missing independent API costs receive specific instructions instead of a dead-end retry. No schema or reconciliation-rule changes.

- Account-centered TopstepX CSV workspace: provider settings have an Enable CSV import checkbox (owner-approved, persistent profile/provider preference shared across devices); the separate Tools → CSV import view shows provider-grouped icon/account tiles, last file import and actionable status. Scoped CSV positions, tracked files, source date range and link status are in the account gear popup; new versus already-saved files are shown in the server-verified import preview; unresolved fee interpretation is inline and unchanged applied staging is marked saved. Account changes pause the prior device-local folder, protect unsaved staging, and switch retained file history. Folder handles are exact profile/account-scoped; reselect legacy unscoped folders once. No new trades, cost, reconciliation or deletion rule. Only an additive CSV-specific preference table, approved by the owner. Saved file history shows the newest file, with older files in a bounded expandable list refreshed on open; account link status is explicit and Close is bottom-right. Workspace and new-account tile accept drag-and-drop; single-account Orders route by exact name, while Trades/multiple accounts require a deliberate destination. No permanent drop area.

- TopstepX import guidance is available through a compact question mark beside the provider title. The optional modal compares Orders and Trades, recommends Trades for routine journal imports and both matching exports for fuller source evidence, and preserves acknowledgement and folder guidance.

- Optional process-owned background folder imports per existing TopstepX CSV account. Owner-approved additive watch/pending tables retain unresolved original bytes across restart; automatic clean imports reuse the original-byte preview/provenance transaction, while pending cases open the normal wizard. Explicit opt-in, generated server-accessible folders, provider pause, bounded queue/reader, no source mutations and no automatic restore. Browser folder monitoring remains available.
- Account gear → Import folder now offers a read-only **Test folder access** check for the browser and RR backend separately: permission/mount problems, empty folders, visible CSV counts and up to three recently modified readable/unreadable file samples. No staging, file changes, new permissions or automatic import from a check. See [CSV import](csv-import.md).
- Supersedes independent browser/background controls with one account-scoped Manual, Browser or Background method in the owner-approved existing watch-table migration. Choose/connect, test selected access, then explicitly start; pause/disconnect before switching. Background folder choices are restricted to approved dedicated profile subfolders. Browser read-only monitoring has a renewable exclusive browser lease. Manual Downloads workflow and existing queued evidence are preserved. No native desktop helper or deployment.
- Owner-directed simplification: Manual or Browser import only. Choose a read-only device folder and RR automatically checks it whenever the app is open, regardless of selected page/account. No access-test/start/pause/backend setup controls; Manual is the pause. Complete recognized exports reuse transactional provenance import, unanswered files remain queued for the existing wizard. Retire previously configured backend watches at startup without deleting pending evidence; no schema changes or desktop helper.
- CSV account settings now have one Enable automatic browser import checkbox. Manual selection and drag/drop are always available; uncheck to pause without forgetting the device-local folder, recheck to resume when browser permission is retained (including after reload). No server or schema change.

- Production TopstepX preview/import now receives original CSV bytes, derives its records with the existing server-side CSV adapters, and stores per-account SHA-256 batches and source-row memberships atomically with journal changes.
- Identical bytes (even renamed) reuse the existing batch; overlapping distinct files can support the same record. Existing pre-tracking source records are protected, not assigned invented file histories.
- Existing trade identities, exact execution matching and fees remain unchanged. A verified CSV-first exact API match now records an identity alias; subsequent full and append-only journal projection resolves the canonical API key to the original journal row, preserving annotations and blocking conflicting native rows. See [CSV import](csv-import.md) for limits and current behavior. The internal read-only TopstepX batch evidence planner now verifies memberships and reconstructs surviving canonical records for a proposed exclusion or restore, without changing journal rows or batch status. Transactional TopstepX exclusion/restore endpoints now re-prove journal effects, preserve independent API rows, refuse ambiguous or protected changes, and apply status plus journal updates atomically. Saved CSV files now shows persistent, selected-account file history in the TopstepX CSV provider panel. The themed Remove/Restore dialog displays the server-proved journal impact, requires explicit confirmation (including remembered fee interpretation when requested), and refreshes journal/history after success. Staged-only history is labelled separately. Stale or failed actions require fresh preview; originals, independently supported records and protected legacy history remain safe. TradeZella and legacy import behavior are unchanged.

## PERF-07: versioned app bundle may be cached under device access

- Owner decision (2026-12-19): keep everything secure that needs to be, but let the app code be cached. With passkey device access enabled, the device gate still sets `no-store, private` on every response except one: a `200` response created by `staticAssets` for an exact `?v=<content hash>` match of `/assets/*.js|css`, which keeps `private, max-age=31536000, immutable`.
- The exception is identity-tracked (a `WeakSet` of responses created by the asset middleware), not header-based: a handler that sets the same Cache-Control text, any API response, the pages, uploads, unversioned or stale-version asset URLs all stay `no-store`. A device session is still required to fetch the files; a new release changes the hash, so the browser fetches the new bundle once.
- What is cached is application code built from the public repository, never journal, account or provider data.
- Benchmark (sandbox, stand-in bundle): reload on a warm server 668 -> 4.7 KB (page only); first load unchanged.

## PERF-06: compressed, content-versioned app bundles

- `middleware/static-assets.ts` serves `/assets/*.js` and `*.css`: each file is compressed once per build (gzip 9 at once, brotli 11 in the background from server start; a request right after a start or rebuild waits up to 2 s for gzip instead of sending the raw file), with `ETag` and `Vary: Accept-Encoding`. Before, the 4.79 MB app bundle and 101 KB stylesheet were sent uncompressed with no caching headers on every page load.
- `trades.html` / `device-access.html` bundle and stylesheet links get `?v=<content hash>`; a matching URL is marked `private, max-age=31536000, immutable`, any other `private, no-cache`; `/trades` itself is `private, no-cache`.
- **Unchanged security policy**: while passkey device access is enabled, the device gate still replaces Cache-Control with `no-store` on every response (deliberate). Then the browser keeps nothing between loads and only the compression applies (~4.9 MB -> ~0.8-1.1 MB per load). Allowing the versioned bundle to be cached is an owner decision.
- `npm test` now also runs `server/src/middleware/*.test.ts` (previously never run, including `local-timing.test.ts` and PERF-04's `compress-json.test.ts`).
- `scripts/device-auth-preview.cjs` routes match versioned bundle URLs (`appBundle.js*`).
- Communication benchmark: app first load and reload (browser rules: no-store = download again; otherwise Cache-Control / ETag); the server workflow builds both checkouts. Sandbox, stand-in 4.8 MB bundle: 4899 -> 1082 KB per load (gzip; brotli once warm is smaller).
- Benchmark noise floors: readiness rows ±1 s (where the scheduled 10 s read falls), KB rows 10 KB.

## PERF-05: market events over WebSocket

- The Live chart market stream now prefers a WebSocket (`/api/live/market-events-ws`), the same design the account stream has used since COMM-04: the upgrade passes the existing same-origin and Live authorization gate (`relay-probe-authorize`), the browser sends one subscription message (the same body as the SSE request), and the server replays it in-process as the normal `/api/live/market-events` SSE request through every Hono gate, forwarding each frame as one WebSocket message. Separate capacity (16 sockets), 4 KB subscription limit, 8 MB frame limit for the 24 h continuity baseline.
- Why: on the real server path SSE showed burst stalls (COMM-03b: p95 273 ms vs 97 ms for WebSocket, 8 of 32 burst-second frames delayed > 200 ms on SSE, none on WebSocket). The account stream already moved; market data did not.
- Fallback: if the socket fails before its first frame the browser uses SSE, and keeps SSE for 5 minutes before trying the socket again. After a frame was published a failure is reported to the caller (which restarts), never spliced onto a second stream. Explicit denials (4xx) are reported, not retried on SSE.
- Fix found by the benchmark: the diagnostics relay-probe socket rejected every WebSocket upgrade except the account relay's path with 403; it now also leaves the market relay path alone.
- In-process market relay requests are added to the existing identity-tracked relay origin exception (`matchesInternalUserRelayOrigin`), scoped to the exact path.
- Communication benchmark: the simulated tab uses the market WebSocket with SSE fallback and reports the transport (before: sse, after: websocket); on loopback latency is equal, as expected — the gain is on the real proxy/network path.

## PERF-04: compressed JSON API responses

- `middleware/compress-json.ts` (on `/api/*`) brotli-compresses JSON responses of 1 KB or more when the browser offers it (gzip otherwise). The decoded body is identical, so no client logic changes. Event streams (SSE), WebSocket upgrades, already-encoded and small responses are untouched, so ticks and relay frames are never buffered.
- Why: each managed account payload repeats the rolling trade history four times (`history`, `histories` and both inside `managedView`) and is resent about every 5 s. With a 200-leg trading day one payload is ~326 KB; brotli (quality 4, ~0.6 ms) makes it ~5 KB.
- Communication benchmark (sandbox, 200 trade legs): browser traffic 4793 -> 149 KB/min (account mirror 3842 -> 81 KB/min, chart history 899 -> 14 KB/min); everything else unchanged. If Nginx Proxy Manager already gzipped proxied responses, the real saving is smaller (gzip gives ~25 KB per payload) but brotli is still ~5x smaller.
- Benchmark: the fake account now has a realistic trading day (`--trade-legs`, default 200) and the simulated browser offers compression and counts wire bytes.

## PERF-03: Live stream reliability measurement (shadow check)

- Observation only: nothing shown, nothing "current" and nothing tradable changes. Purpose: evidence for whether the 15 s REST freshness rule could safely be relaxed while the User Hub stream is healthy.
- Topstep stream events have no sequence numbers, so a dropped event is invisible in the stream. `services/StreamShadowCheck.ts` therefore compares every completed REST read (before reconciliation) with what the stream alone showed: previous REST snapshot plus stream events (`LiveAccountReadModel` observer).
- Findings: `order-missing`/`position-missing`/`trade-missing` (REST has it, the stream never sent it), `order-stale`/`position-stale` (stream showed an older state), `order-extra`/`position-extra` (stream still showed something REST no longer has). Ignored as in flight: changes from the last 1 s before the REST read started and entities the stream touched after that. Checks start only once the hub had been ready before the read. A finding the stream confirms within 30 s is `late`, otherwise `missed`; missed findings record how old the change was when REST caught it (provider timestamp; positions are untimed).
- Stored per day and per finding (last 2000) in `live_stream_shadow_daily` / `live_stream_shadow_findings`; shown in Trading Diagnostics → Live stream reliability (`POST /api/live/stream-shadow`, own data, existing Live gate).
- Communication benchmark: the fake TopstepX now creates two fixture orders, one announced on the User Hub and one whose event is dropped; the run reports stream checks, whether the dropped event was detected and false alarms (sandbox: detected 1, false alarms 0). No order routes involved.

## PERF-02: account reads when fresh state is needed, fewer when nobody watches

- Unchanged safety rule: a managed account is current only while its last Topstep REST snapshot is at most ~15 s old, and the scheduled cadence while a browser is connected stays at 10 s. Trade history and management anchors are untouched.
- `services/AccountMirrorSchedule.ts` pulls the next account read forward when fresh state is needed now: a browser's first fast baseline after open, wake or reconnect (`initial:true`, sent by `LiveAccountMirror` until a baseline is accepted), a browser returning after the server went idle, User Hub ready, or an event the stream model could not apply. Reads are spaced at least 1 s from the previous read start, each reason at most every 5 s, at most 6 triggered reads per minute per connection; error, cooldown and provider rate-limit back-offs are never shortened. The baseline must still come from a snapshot that started after the request.
- With no browser connected (no mirror request and no user relay stream for 30 s) the server reads every 60 s instead of 10 s; the User Hub stays connected. A returning browser triggers an immediate read.
- Communication benchmark (sandbox, 90 s open / 120 s closed): fast trading ready after open 10.9 -> 1.0 s, after reopen 9.5 -> 1.6 s; account mirror calls with the tab closed 22 -> 10/min in that window (steady state 24 -> 4/min). One extra read at open (+2.7 calls/min over 90 s). Everything else unchanged.

## PERF-01c: chart history loads two at a time

- The server admitted one chart request per connection and answered any other with an immediate 429 `mirror_busy`, so a multi-market layout loaded its charts one by one with 1.5 s client retries. `ChartRequestSlots` now admits two candle loads (`market-bars`) per connection together; a request without a free slot waits up to 3 s in arrival order instead of failing. Catalogue refresh, the historical probe and background archive steps still run alone, and archive steps never overtake waiting chart requests.
- The browser's chart request queue (`liveRestCharts.js`) likewise runs up to two candle loads at once; catalogue and archive steps stay exclusive.
- Provider quota is unchanged: every `History/retrieveBars` call still passes `LiveChartRequestBudget` (40 per 30 s, 5 per second), below TopstepX's 50 per 30 s.
- Communication benchmark (sandbox): three charts loaded 3341 -> 645 ms, local 429 retries 3 -> 0; account mirror, ticks and baseline unchanged.
## PERF-01b: market event relay wakes on provider notices

- `/api/live/market-events` used a fixed 200 ms sleep between drains, so every quote and trade waited 0-200 ms on the server before being written. The loop (`services/MarketRelayLoop.ts`) now wakes on each provider notice, as the user relay already does, and coalesces bursts to at most one frame per 50 ms (20 frames/s, previously at most 5/s).
- Idle behaviour unchanged: authorization re-checked every 250 ms (was 200 ms), heartbeat every 10 s. Gap/end notices now also wake the loop, so a failed stream closes sooner. Frame content, buffering, overflow and continuity rules are unchanged; no extra provider traffic.
- Communication benchmark (fake TopstepX, sandbox): server-side tick delay median 102 -> 2 ms, p95 193 -> 4 ms; all other metrics unchanged.
## PERF-01a: journal sync names contracts without a provider lookup

- A ProjectX sync no longer calls `Contract/searchById` for every recently traded contract. The journal ticker is the contract ID's root (`CON.F.US.MGC.G27` -> `MGC`), which is what the lookup produced after stripping the month/year suffix from the provider name (`MGCG7`), and what the stream import already used.
- One shared helper (`projectXContractTicker` / `projectXContractRoot` in `ProjectXTradeIdentity.ts`) serves REST sync and stream import. Position identity, reconstruction and deduplication are unchanged; the ticker is display data.
- A failed lookup used to store the full contract ID as the ticker; that case now gets the root too.

## PERF-00: communication benchmark (before/after measurement)

- New `scripts/perf/communication-benchmark.cjs` runs the real server of one or more checkouts against a loopback fake TopstepX (`scripts/perf/fake-topstepx.cjs`) and reports provider calls/min (tab open and closed, split account mirror vs charts/archive), fast-baseline wait, market tick latency, three-chart load time and client traffic. The fake implements no order routes; any order call fails the run.
- The server is started unchanged with a benchmark-only preload (`scripts/perf/redirect-provider.cjs`) that redirects `api.topstepx.com`/`rtc.topstepx.com` to the fake and refuses all other non-loopback traffic. No application code or configuration changed.
- `.github/workflows/server-benchmark.yml` runs it on the server runner for any push to `server-bench/<topic>` and compares with the merge base on `development`; `npm run bench:communication` runs it locally. Details and the development baseline: `docs/COMMUNICATION-BENCHMARK.md`.

## ORDER-06: a resting bracket parent that fills (`nativeFillEntry`)

- New reviewed step `nativeFillEntry` (fields `side`, `offsetTicks` 50-200, `stopTicks`, `targetTicks` 100-500): one contract, fixed SL, placed as a **limit priced through the market** so it fills at once, with the native Auto OCO TP/SL attached. It must be followed by exactly one `nativeExit`, so the accepted scenario is `nativeFillEntry,nativeExit`. Same attestation as the native family (MGC Practice, Auto OCO, fixed native TP+SL, compact mode off) and only from a completely flat account.
- It reuses the accepted native-unit entry verification: the parent must be filled with a fill price and one filled contract, and exactly two live, parent-linked, zero-fill children must match the requested distances from the **actual fill price** (not the limit price). A reported price must match exactly; there is no unreported-price allowance for a filled parent.
- The limit is re-checked right before sending and is never sent if it is no longer through the market. No automatic retry or cleanup after a stop.
- Fixed SL only. Trailing SL after activation, and a stop parent that has to be triggered, are separate later scopes.
- Server preference validation now accepts the op, and the all-operations fixture covers it.

## ORDER-05b: resting trailing child is reported as a direction-signed distance

- The second ORDER-05b run reported `trailOffsetTicks: -36851` against a parent at 3665.1, i.e. the provider's trailing-child value was exactly -20.0 for a requested 200 ticks of 0.1: the requested distance, negative because the child is a Sell stop below the market.
- With owner agreement, verification of a *resting* (unfilled) native bracket now accepts a trailing child whose reported value is the requested distance with the sign of its direction (Sell child negative, Buy child positive). The size must match exactly, a wrong sign or size still stops at `bracket-child-price-invalid`, and a missing value is still accepted as before. Filled-parent verification, fixed SL children and standalone trailing orders are unchanged.
- The Buy-child (short entry) sign is the logical mirror and has not yet been observed at the provider; a mismatch will stop with the offset diagnostic.

## ORDER-05b: trailing child offset from the parent is now reported

- The first classified ORDER-05b run came back `failureTrailEncoding: other`: the provider's trailing-child price is not missing, not the requested distance, not the requested tick count and not the exact expected SL level.
- A stopped trailing-bracket result now also carries `trailOffsetTicks` (the child's reported value minus the parent price, rounded to whole ticks, signed) and `trailOnTick` (whether that offset lands on a tick). Both are derived against numbers already in the trace; the raw value is never exported. No verification rule was changed.

## ORDER-05b: trailing child price encoding is now classified

- ORDER-05b (stop entry with trailing SL) stopped at verification with `bracket-child-price-invalid`: the stream showed no child prices, but the provider's account read reported a trailing-stop child price that is not a whole-tick distance within the 1,000-tick limit. How the provider encodes it was not visible in the sanitized trace.
- A stopped trailing-bracket result now carries `failureTrailEncoding`: `missing`, `distance-price`, `distance-ticks` (value equals the requested tick count), `level` (value equals the expected stop level) or `other`. It is a comparison against what RR itself sent; the value is never exported. No verification rule was changed, so the next ORDER-05b run will say how the provider reports the child and what verification must accept.

## Resting native bracket children no longer need provider prices

- ORDER-05a owner run (with the new diagnostics): the account read failed with `invalid-order` on `Order/v2/query`. A resting parent's two suspended children come back from the provider with offsets but no price fields until the parent fills (TopstepX itself shows the levels), and the strict account read rejected any limit or stop without a price.
- Owner-approved narrow change (Option A): the account read now accepts a missing, null or zero price only on a **suspended (status 8), parent-linked** limit or stop child. Every other order still needs a valid price. The ordinary working-order read is unchanged.
- Bracket verification for a pending (unfilled) parent still requires the exact parent, two parent-linked children of the right types and sides, size 1, zero fill, mutual links, and the parent's requested price. A child price the provider **does** report must still match the requested distance exactly; only an absent price is accepted. Filled-parent verification is unchanged and still requires priced children.
- The scenario result records `childPriceEvidence`: `matched` when the provider reported both child prices and they matched, `unreported` when it did not. Unreported means the TP/SL distances were not confirmed by the provider, only by what RR sent; check them in TopstepX. The cancel step still requires both children terminally cancelled and a flat account.
- The failure gate `bracket-child-unpriced` is now `bracket-child-price-invalid` (a reported price that is not valid).

## Bracket verification stops now say which check failed

- A stopped Practice scenario at the verification stage now exports fixed local categories: `failureReason` (for example `verify-locked`, `verify-outcome-mismatch`, or a sanitized read category such as `invalid-order`), `failureDetail` (which pending-bracket gate rejected the book: book shape, parent shape, missing child, unpriced child, order scope or child link) and `failureRoute` (the read route, when a read itself failed). The Trading Diagnostics `verify-failure` event carries the same `cause`, `gate` and `route`. None contain provider text, identifiers or prices.
- Motivation: the first ORDER-05a run stopped at verification with only "terminal evidence was not verified". The trace had no `verify-end`, so the adapter read may have thrown before any bracket check ran. The gate names come from the same single function that admits the book (`pendingBracketCheck`), so they cannot drift from the verifier. No verification rule was relaxed and nothing is retried or cleaned up.
- The server's saved-result whitelist now accepts these fields plus `suspendedChildOrders`, `previousOrderQuantity`, `currentOrderQuantity` and the trailing tick fields the client already emitted; unknown values still drop only the result, never the scenario JSON.

## Practice scenario JSON is remembered again

- The automated Practice test input restores the last scenario JSON after closing the dialog, refreshing, restarting RR Metrics or updating the container. It stays editable and never starts a scenario by itself.
- Root cause: the server's preference validator knew only the original ten scenario operations, so saving any stop, trailing, quantity-resize or pending-bracket scenario was rejected and the previous JSON or the sample came back. The server now accepts the same operation vocabulary as the client parser, and a test fails if the two drift apart.
- The scenario source is stored and restored whenever it is valid. A diagnostic result that is missing, mismatched or in a shape the server does not recognise is dropped on its own (stored as no result) instead of discarding the JSON. Provider identifiers and unrecognised result fields are still never stored.

## Short ATR readings on desktop and mobile

- Keep short readings such as 2.1 visible in collapsed and expanded panes. Only the parenthesized historical reading disappears after mouse exit or touch release. TradeCanvas 824be2d checks for actual overflow before hiding a narrow value. Instrument formatting and calculation periods are unchanged.

## Compact mobile chart history notices and ATR

- Show ATR's current price-distance value without the calculation period in the chart legend; keep the period in indicator settings and the object list. Historical crosshair readings remain in parentheses.

- Remove the duplicate history message above the mobile chart. The existing status-bar notice opens a themed dialog with all affected charts and current history details. Blocking chart loading and failure labels remain visible.

## Mobile chart gesture and indicator readouts

- Turn off candle-information pinning on mobile without changing drawing gestures or desktop Alt-click. Keep indicator values visible and up to date, including the latest ATR in a collapsed pane. Cancel abandoned foreground account reads safely on app return.

## Mobile Live foreground recovery and chart space

- Accept the server's valid shared-account cooldown response. Refresh account and journal views when returning from another app, keeping trading blocked until fresh account data is available. Increase portrait Live chart height from 43 to 49% of viewport; keep landscape unchanged.

## Optional independent execution-driven imports

- Topstep automatic sync can opt in to a backend-owned read-only User Hub. Validated executions wake the existing importer; exact pending evidence must appear in REST history. Healthy caught-up streams replace frequent polling with hourly integrity checks, while unavailable or uncertain streams retain configured fallback. No automatic activation or broker order changes.

## Execution-triggered journal import (first stage)

- Validated Topstep account execution events can wake the existing backend journal importer before its normal due time. Durable coalesced wake-ups retain new events during an import, respect existing automatic-sync selection and provider budgets, and reuse canonical reconciliation. Existing periodic imports remain enabled; no additional provider connection or order action is introduced.

## Inline price notification controls

- Edit timeframe directly via the favourites picker and manual prices directly in their row. Market identity is fixed after creation. One arm/disarm icon per row; triggered notifications can be rearmed. Edits do not change armed state. Linked prices remain drawing-owned and trigger conditions are read-only until more conditions are supported.

## Consistent Level Scanner timestamps

- Use RR's shared date/time formatter for the last trade and trigger history timestamps, respecting the saved date format, clock format and display time zone.

## Notification list refinements

- Close the edit form once its notification disappears from the confirmed server list. Monitoring settings opens above the notification list, preserving the draft and highlight on Close or Escape. Reuse the mobile timeframe quick-picker style for notification editing and manual entry, showing only the desktop chart's favourite timeframes; selecting one never changes the chart interval.

## Startup recovery

- Display a self-contained startup screen before the main bundle loads; distinguish bundle load failure, initialization failure, render failure, and slow startup with safe diagnostic codes. Offer reload, dashboard and device access without resetting local data. Start React when the DOM is ready, not after all resources load; contain React render failures outside the application. Device access also shows a reload option if its bundle fails. No authentication or push registration changes.

## Compact desktop price notifications

- Reuse the chart toolbar bell for the application-owned notification list. Create a touch notification from the selected horizontal drawing and highlight its row; existing notifications are highlighted without duplication. Show market price, originating timeframe, status, edit/delete, and manual level entry. Keep ordinary drawing identity/style and exact-contract scope. Existing directional notifications retain their condition. Desktop first; mobile chart toolbar adaptation deferred.

## Touch notifications (backend foundation)

- Add two-direction one-shot touch evaluation, persisted creation timeframe and independent shared-drawing attachments. Exact observed trades trigger even without a prior baseline; discontinuous feeds never infer crossing. Ordinary drawing updates and deletions atomically update/remove attached alerts; removing the alert does not alter the drawing. Existing directional rules are preserved. UI integration is pending.

## Shared Live statistics and history period

- Remove the duplicate mobile trade-history period selector. The existing Live statistics Today/Month/Account selection controls statistics, imported trade history and chart execution scope; changing it resets history pagination. Desktop behaviour is unchanged.

## Live percentage timestamp stability

- Evaluate daily-change references against the full millisecond browser clock rather than a rounded-down second. Retain a usable previous-close reference when an implausibly future-dated update arrives. No additional provider calls or execution-price changes.

## Desktop Live header refinement

- Move desktop scanner/notification/demo links into the settings gear, remove redundant connected execution text, reserve the daily percentage width and keep account header independent of market strip changes. Hold recent verified daily values during brief missing data, visibly stale.

## Drawing drag synchronization fix

- Use TradeCanvas preview `b5b8266` which emits the final drawing update when a native drag completes, allowing shared drawings and existing linked scanner alerts to persist their moved coordinates. Keep chart alert controls hidden.

## Multi-device snapshot refresh and daily percentage

- Join an in-progress account refresh instead of rejecting a second authorized browser. Keep a recent verified percentage during bounded stream recovery without representing stale values as live.

## Mobile refinement and shared Live relay

- Remove redundant mobile status text, prioritize Auto in compact native chart status bar, allow multiple authorized browser consumers of the shared Market Hub and reuse recent account snapshots during local refresh cooldown.

## Mobile Live chart persistence

- Restore and automatically save a separate profile-backed single-chart phone layout; inherit the active desktop chart initially and preserve desktop geometry. Shared drawings remain independent.

## Mobile Live space recovery

- Compact two-row portrait header, plug-icon Connections, gear menu for secondary actions, daily percentage beside the chart symbol. Preserve single-row landscape and desktop layouts.

## Shared Live drawings

- Share ordinary Live drawing sets by exact market source and delivery across phone and desktop, with revision conflict protection and preserved legacy data. Independent layouts and original trade snapshots remain separate.

## Chart-linked Level Scanner

- Persistent links follow explicit drawing moves/deletion; trigger history preserved. Select a horizontal line/ray in Live and use Set alert; linked drawings restore from the server across devices.

## Level Scanner interface

- Shared desktop/mobile Live dialog for source consent, alert configuration, monitoring state and trigger history; notification setup shortcut and responsive controls. No live-market acceptance yet.

## Level Scanner runtime and API

- Start default-off scanner runtime; authenticated passkey API for alert definitions, explicit provider monitoring permission and delivery evidence. Mock end-to-end fixture, no real provider or phone acceptance yet. UI remains next.

## Durable scanner Web Push delivery (internal)

- Record alert recipient snapshots atomically with crossing evidence; reuse encrypted Web Push, track per-device outcome, enforce freshness and avoid automatic replay of uncertain attempts. Runtime integration and configuration interface remain pending.

## Background alert monitoring lifecycle (internal)

- Persist explicit source/passkey/origin consent and reconcile armed alerts to independent background leases. Tests use mocked sources; scheduler and UI not activated until real notification delivery is connected.

## Shared ProjectX provider sessions

- Stable process-owned provider session registry shared by future background monitoring and the existing chart relay. Preserve token ownership, expiry, replacement/cooldown and separate consumer authorization. No background monitoring enabled yet.

## Shared hub Live market relay

- Route the existing authenticated TopstepX chart market stream through the new backend hub, preserving explicit streaming mode, provider authorization, rate limits and SSE response shape. Scanner not enabled yet; live feed acceptance pending.

## TopstepX shared market adapter (internal)

- Add read-only ProjectX adapter and bounded chart consumer buffer for the common hub; documented unsubscribe methods, exact delivery filtering, terminal state handling and mock tests. Existing production route remains unchanged until integration.

## Shared market hub foundation (internal)

- Add a provider-neutral subscription coordinator with bounded shared contract subscriptions, independent consumers, authorization, validated trade fanout and continuity boundaries. Mock coverage includes scanner persistence without a browser. Live provider integration is not activated yet.

## Native Level Scanner persistence (internal)

- Add owner-scoped SQLite definitions and one-shot crossing events, atomic trigger and event persistence, pause/rearm, edit resets and restart-safe baselines. No provider, push or UI integration yet.

## Native Level Scanner foundation (internal)

- Added a provider-independent one-shot crossing evaluator and fixture regressions for exact delivery/source isolation, equality, duplicate and out-of-order events, reconnects and gaps. No new market connections, notifications or user-visible controls yet; persistent alerts and integration remain next.

## Notification click destination

- Owner confirmed physical iPhone test notification delivery after the VAPID contact correction, but tapping it opened desktop-style Settings. Both the declarative push payload and online-only service worker now target `/trades?tab=live`; responsive layout remains automatic on mobile and desktop. No provider connection, authentication or subscription change. Test declarative target, worker fallback/focus and phone browser route; actual iOS click acceptance remains pending.

## Notification device names and real push diagnostics

- Owner reported personal device name replaced by the suggested name on reopening and refresh, and no actual iPhone notification. Restore name from the saved endpoint's device record; preserve enabled state and last test evidence when refreshing the same subscription. Use the public RR project URL as VAPID contact instead of the private app origin (Apple private-domain subject rejection is a documented community observation, not yet confirmed in this installation). Keep notification click target private and original subscription/VAPID key pair unchanged. Persist sanitized HTTP status, recognized Apple protocol reason or bounded network diagnosis, distinguish local 15s test cooldown from provider 429, honor Retry-After (bounded 24h) with at least 60s provider cooldown; show disabled countdown. Additive lazy migration retains devices. Tests decode generated VAPID JWT, exercise failures and name retention on reopen; real push remains owner acceptance.

## Web Push notification foundation

- Add Settings → Notifications and a shortcut from unlocked Live, installable manifest, online-only service worker, persistent encrypted VAPID keys and owner/credential/origin-bound device registrations. Register only after passkey login and direct user gesture; allowlisted browser push hosts, strict subscription validation, no redirects, bounded test sends, sanitized statuses, disable/remove and credential revocation. Uses pinned web-push 3.6.7 to generate encrypted RFC Web Push requests; declarative payload plus service-worker fallback. No market connection, scanner or broker actions. Browser acceptance uses a simulated PushManager subscription and a fixture-only push transport, with real app UI, service worker registration, encryption and authenticated routes. Real iOS/Android delivery remains unverified. Correct prior landscape test's CSP-incompatible wait using locator evaluation without changing security headers.

## Mobile workspace space recovery

- Removed the redundant bottom navigation in portrait and landscape for Live and Demo. All sections remain in the existing scrollport; landscape chart stays sticky while right panel scrolls. Bottom safe-area padding remains so controls clear the home indicator. The trading document already uses viewport-fit=cover. iPhone landscape now preserves the full camera-side safe inset and reduces the opposite side to at most 16px for corner clearance, based on reported orientation (legacy +90 left, -90/270 right; modern landscape angle fallback). Unknown orientations/devices retain both insets. No change to desktop or order behavior. Unit tests cover mapping and fallback; Chromium fixture simulates symmetric 59px margins, both rotations, scrolling, and chart/position continuity. Actual iOS rendering and corner clearance require owner acceptance.

## Phone landscape workspace

- Mobile Live and Demo switch to a side-by-side layout in landscape at widths of 600px or more. Compact account row, chart using the measured remaining scrollport height on the left, and scrolling order entry, positions, stats and history on the right. Trade resets the right scroll position. Demo simulation warning stays visible; scenario controls join the scrollable area (including portrait), and become the first right-column panel in landscape. Existing chart/ticket instances, account selection, orders and safety restrictions remain mounted on rotation. Desktop and portrait chart layout unchanged. Chromium fixture checks 852×393 and 667×320 geometry, right-column navigation, timeframe/position and chart DOM continuity; actual iOS safe area and Safari visual checks remain manual.

## Mobile indicator management

- The compact chart indicator icon opens active indicators, with an individual remove button and Add indicators entry to the existing native catalogue. Uses actual chart instance IDs; removing one of multiple copies does not remove others or change shared defaults. Tap outside to dismiss; existing on-chart indicator properties remain available. Removed the Desktop shortcut from both mobile Live and Demo navigation (four sections remain); explicit desktop URL and normal desktop layout unchanged. Phone browser acceptance exercises removal of initial RR Volume, Sessions and two EMA instances, plus native catalogue access.

## Mobile indicator shortcut

- Add a single icon to the compact mobile chart toolbar that opens the existing TradeCanvas indicator picker without revealing the full toolbar. The catalogue, search, favourites, templates and indicator settings use the existing widget. The RR Volume (overlay and pane) and Sessions plugins are registered through the shared chart grid, with legacy built-in volume disabled; future registered RR indicators appear automatically. Desktop unchanged. Phone browser fixture verifies RR Volume, Sessions (add) and EMA through the compact shortcut.

## Mobile favourites refinement

- Tap the current timeframe to show only favourite intervals; hold it (or Down Arrow) to edit favourites directly. The selection popup has no edit/close button; selecting an interval or tapping outside dismisses it. Hold the last drawing icon or tap its chevron to show favourite drawing tools. Star editor includes all 76 native tools supported by the pinned chart, plus eraser, grouped and searchable; the cursor remains available independently. Keep at least one favourite and remember the last used tool independently. Existing device-local preferences migrate automatically; desktop unaffected. More still restores native toolbars. Browser tests exercise long-press suppression, outside dismissal, changed favourites and stored preferences. iOS touch acceptance remains manual.

## Compact mobile chart controls

- Phone Live and frozen Demo hide the native toolbar, drawing sidebar, range shortcuts and chart navigation by default. Compact symbol, timeframe, last drawing icon, small accessible picker chevron and ellipsis remain. Tap last tool to activate/cancel; hold to open quick drawing picker. More restores native toolbar/sidebar so indicators, settings, market selection, less common drawings and chart actions remain reachable. Native live connection/market status is retained, and history warnings remain visible. Phone timeframe favourites are device-local, filtered to supported intervals and separate from desktop. Desktop layout unchanged. Mobile browser touch acceptance remains necessary.

## Frozen trading demo

- Live → Open demo opens a separate browser tab at `/trades?tab=demo` on desktop and phone. Synthetic deterministic MNQ/MGC/MES history and an in-memory account; no real market data or broker execution. Same shared chart, ticket, positions, statistics, history and mobile navigation. Five resettable scenarios; market fills at fixed mark, pending orders only fill via explicit Simulate fill at trigger price; market brackets, scale, close, cancel, price changes and split bracket chart gestures. Ordinary chart preference controls still use existing shared preferences. Reload discards demo account; journal and real accounts untouched. This is Virtual execution semantics, not a provider-equivalent execution/reconciliation test. Trailing and native provider-specific cases remain outside this first demo. Isolated authenticated Chromium test exercises market entry, close, scenario reset and manual pending fill while rejecting Live API calls.

## Mobile trading companion — initial layout

- Narrow screens or coarse-pointer handhelds start in Live; `?view=desktop&tab=live` opens the existing desktop layout. Explicit tabs and OAuth callbacks are preserved. One mounted TradeCanvas chart and the existing order ticket, position management, imported history and statistics, with bottom section navigation and compact history cards.
- No change to order authorization, Practice-only restrictions, data sources or provider limits. Positions remain scoped to the current chart market. Phone chart geometry starts independently and does not overwrite the desktop saved layout. Chromium phone-size acceptance checks the real authenticated page, navigation, disabled order entry when disconnected, rotation, overflow and explicit desktop escape. iPhone chart touch and provider acceptance are still required before relying on it for trading.

## Topstep overlap and cost preview

- The combined preview shows the journal net and counts reported and estimated costs after API comparison. Known provider names appear as choices without preselecting an account.
- Overlapping Orders exports can advance a pending or working order to its terminal status. Older snapshots cannot reverse a fill, and conflicting terminal records still require review.
- Complete API costs can resolve Orders-only history. Matching positions remain linked when later history has a gap. CSV-only journal quantity uses peak exposure.

## Import from Topstep settings

- Open Settings → Topstep → Open CSV import. The first visit explains both exports. Import guide reopens it. The browser remembers a read-only folder per profile. Re-select folders saved before this change.
- Confirm the source for Trades, then review the automatic preview and choose Import to journal. Each profile retains cost choices by source. Test accounts remain under Isolated test accounts.

## Topstep journal reconciliation

- Normal CSV history has its own retained evidence, independent of disposable CSV TEST accounts. Journal writes recheck the preview and preserve the original trade ID when API fills arrive. Destructive Topstep cleanup is blocked for linked accounts.
- A zero commission needs no fee interpretation. Complete API cost evidence can distinguish inclusive and separate fees. Disputed API components remain unchanged.

## Topstep CSV recovery and provider entry

- Open the isolated CSV importer from the Topstep provider card. The help control explains when to use Trades, Orders, or both. Folder and manual files waiting for a Trades account retry once you confirm the mapping.
- If Orders history starts with unmatched closing fills, RR can include a later completed position when a distinct opening in the opposite inventory direction establishes a safe boundary. The preview asks for the earlier missing executions and keeps optional diagnostics collapsed.

## Compact CSV test imports

- Staged reconciled summary replaces expanded diagnostic panels by default; execution breakdown, file history and cost settings are available on demand. Different source coverage is informational, actual reconciliation failures are grouped with recovery instructions. Reported historical costs remain authoritative; no averaging variable rates. For Orders-only positions with varying rates, same-day consistent Trades evidence can supply an estimate; unresolved dates require matching Trades or an explicit rate. Isolated test saves and existing data are unchanged.

## Protected Practice position sizing

Normal market controls and chart close now support bounded protected position quantities within the existing 15-contract Practice limit, with explicit native bracket confirmation and exact provider reconciliation. Multi-contract provider acceptance remains pending; no reversals or unrelated account activity allowed.

## Approve new devices without the recovery key

- Locked browsers request access by name and show a six-digit verification code. Existing signed-in browsers can review from Settings → Security or the sidebar notification, enter the code from the requesting device (not displayed or sent to the approver) and perform a fresh passkey assertion. Five incorrect code submissions deny the request. All device-access dates and times use RR Metrics display preferences (saved authenticated preferences or the local mirror/defaults before login). Requests expire after five minutes and are usable once, only by the requesting browser; the new browser must register a passkey. Deny, withdraw, cancel and recent request history are available. Existing recovery and Live safety gates remain unchanged.

## Opt-in passkey device authentication

- Settings → Security offers named passkeys, one 24-hour journal and enabled Live/Practice session, lock, recovery with the existing administrator key, and per-credential revocation. First verified registration activates protection; configure the exact HTTPS origin using RR_DEVICE_ORIGIN. The journal and scheduled Topstep import retain existing data. A fresh browser authorization check precedes each Practice mutation. See [Device authentication](DEVICE-AUTHENTICATION.md) for setup, verification and limitations.

## Faster ProjectX history collection

- Run background collection one step at a time, with a two-second delay after each poll. Alternate research and selected-delivery collection when both can run. Background requests share the Live history limiter and leave 10 rolling slots and one burst slot for foreground charts. Provider throttling still pauses both.
- Search up to three days of native minutes or 90 days of native hours per background request. Request only enough rows for the exact window and its inclusive end, with one spare slot. Existing cursors, retry deadlines, bounded search ranges and the seven-day successful-empty cutoff carry forward. Foreground chart pages keep their existing sizes.

## Representative intraday archive paging

- Continue paging within the same delivery when a bounded archive result has more history to check, even when the provider search reached the roll. This prevents archived candles from being skipped before the chart moves to the prior delivery.

## Daily candle countdown and intraday evidence

- Use the confirmed current native daily candle and scheduled Chicago session close for the native countdown in both 1D modes, rather than assuming UTC midnight is the bar close. Hide when unconfirmed/stale or unsupported/closed; retain user visibility setting.
- Copy intraday coverage report from Connections diagnostics to inventory actual hourly session coverage and both deliveries' hourly/minute rollover evidence. No new stitching, provider requests or automatic activation.

## Live daily candle refresh

- The normal and opt-in representative 1D display now projects the confirmed current native candle from fresh exact-contract minute OHLC in a recognized Chicago session. Native daily snapshots still refresh once per minute; native open and volume remain authoritative, and completed/adjusted history, execution prices and archive rows are untouched. No synthetic daily bars or additional provider requests.

## Live representative daily history

Live’s connected charts offer an unchecked **Representative daily history** control. It applies to 1D panes in the current chart workspace. The chart loads the completed, local active-delivery candidate and scrolls back through that archive in pages. The selected delivery supplies the unadjusted daily tail from the archive cutoff. Missing weekday labels may include holidays. The archive has a finite search window, and unavailable candidates show a chart notice. Reopening or reconnecting starts with the default chart history.

The Connections preview remains a separate read-only workflow. Hourly and minute integration require their own evidence. First inventory stored exact-delivery intervals by market, delivery and session, then verify observed overlap and rollover timestamps against the native hourly archive. Check holiday and DST sessions, partial intervals and gaps before making hourly stitching eligible. For minute data, verify exact minute coverage independently on both sides of each rollover, with missing intervals visible and no upsampling. Keep the verified existing scopes until each new scope has separate validation and authorization.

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

- Default Live workspace now reads actual visible active Topstep accounts, balances, positions and working orders using the journal's existing token inside the server. No new login, market feed, order operations or journal writes. Independent account selection and bounded snapshots; expired/rejected sessions stop. Experimental chart/Demo workspace retained separately. Actual coexistence pending user verification.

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

- A server action trace showed a three-contract GC long, a valid Limit Sell 1 at 4149.8, and rejection solely because GC's last 10-second source candle completed 10 seconds before the merged NQ/GC clock. While playing, a price-sensitive manual action may now align under the existing execution lock to the next verified tradeable source completion, only when both the current mark's age and forward adjustment are within one source interval (maximum 300 seconds). Process intervening execution/risk normally, then verify the exact position and working-order identity, chart synchronization and current eligibility before applying the unchanged requested action. Revalidate price and risk at the new mark; do not convert a reduction to entry if its position closed. Fresh marks use the original path; paused stale marks, genuine gaps, terminal markets, risk pauses and navigation conflicts remain blocked. The action may advance the replay clock slightly ahead of normal pacing; it is not retroactive. Diagnostics record actionAlignment and actual outcomes. Browser verification pending.

## Rolling replay chart-action diagnostics

- The normal Virtual Trading workspace (shared V3 and legacy V1 compatibility) now automatically maintains a tab-local rolling action trace while mounted. **Copy debug log** beside Fullscreen copies a versioned JSON snapshot plus up to 300 recent records (100,000 serialized entry characters, oldest evicted; oversized entries explicitly truncated). No timers, per-tick market-data recording, persistence, telemetry, database writes or extra chart renders. Pointer down/up/cancel and sampled wheel gestures, chart identity/focus/symbol/timeframe and native trading state, menu construction and selection (including guard rejections), emitted modify/cancel/close and unsupported native placement/reverse intents, workspace requests, validation failures, simulated execution changes and overlay application are captured with simulated clocks and small whitelisted facts. V3 attempt IDs correlate asynchronous rejections and results; legacy traces expose its compatibility guards. Source keys, historical timestamps and simulated prices/order IDs may be present even in blind Practice; reports are copied only on explicit click, contain no intentionally collected credentials, full strategies, arbitrary DOM text or broker payloads, and should be shared only for diagnostics. Clipboard fallback provides selectable text for insecure HTTP and fullscreen. Copying does not clear the trace; closing/reloading the workspace does. This is host-side tracing rather than internal TradeCanvas hit-test or pixel recording; a gesture with no corresponding event identifies a likely chart-side issue but cannot establish its precise internal cause. No order/risk or chart policy change. Temporary acceptance preview and Live remain uninstrumented. Browser clipboard and interaction acceptance pending.

## Shared replay trading-day rollover

- Shared V2/V3 replay attributes fills and completed-trade daily metrics to the historical trading day at the source candle's completed boundary minus one second. A bar ending exactly at 18:00 New York belongs to the old day; a bar completing after it belongs to the new day, even if its raw start is earlier. OHLC does not establish an intrabar fill instant. The recorded prices, fill timestamps, original trade durations, totals and immutable risk evidence remain unchanged. The shared engine now advances across straddling bars with enabled risk; reductions/protective exits and settlement are evaluated before same-frame additions, and current-day locks cancel working exposure. Risk calculations, server checkpoint verification, Today/Month and Practice Calendar cash/count attribution use the verified source interval. Legacy V1 keeps start-time attribution; V1 upgrades with historical crossing fills remain on the compatibility path. Earlier unrestricted shared-engine fills spanning rollover can therefore appear in a different daily bin after this change; no aggregate P/L is changed. Existing historical locks and overrides stay append-only. No schema change, actual intrabar sequencing or broker-risk guarantee. Browser acceptance pending.

## Replay statistics consistency

- Completed-trade win rate excludes breakeven trades consistently in replay workspace, session/account list, shared Dashboard/Analytics and daily Calendar. Account summaries carry exact win/decisive counts rather than reconstructing them from percentages. Breakeven trades still count toward trade count and expectancy.
- Classic V2/V3 analytics projection retains verified reveal time and saved trade order, preserving original entry/exit timestamps for durations and date grouping. Cumulative P/L, drawdown and streaks follow actual reveal order, including mixed execution intervals; pooled independent backtests remain completed-trade statistics, not an account equity model.
- Replay weekday charts use the same historical Calendar exit-day classification, including the 18:00 New York Practice trading-day rollover. Classic historical dates retain the existing New York civil-day grouping; imported accounts retain their existing weekday conventions. No persisted execution changes. Browser acceptance pending.

## Verified paged V1 execution upgrade

- Opening an active V1 session attempts a server-owned, owner/revision-scoped conversion only when the original paged historical source and absolute cursor can be verified, fills reconcile with the same source, risk/strategy evidence remains valid, and the saved layout and Practice eligibility are compatible. V3 adds exact market/instrument/reveal attribution to completed trades and preserves all original trade values, IDs, fills and evidence; position and working-order state is preserved with explicit queue intent. Changes are atomic with the checkpoint revision. No schema change. Legacy content-hash/aggregated, ambiguous/incompatible, read-only and unverified periods remain untouched on their original engine, with a compatibility explanation. Server migration acceptance pending.

## Shared execution for new single-market sessions

- The V3 queue-aware persistent engine now accepts one to six sources. New unambiguous single-source backtests, single-root Practice and MNQ-only development Practice use the same execution, batching, chart, risk and persistence path as multi-market sessions. A sealed V1 Practice period may begin a new V3 month only if its old instrument matches the single frozen required root (MNQ for development); prior history is not modified. Existing V1 checkpoints, ambiguous-source single-market selections and older unfrozen/multi-root V1 Practice continuations retain compatibility routing pending a verified migration/selection path. Single-book sessions retain covered read-only context charts; MNQ development accounts remain restricted. No database schema change or automatic conversion of existing trades. Server verification pending.

## Batched multi-market playback

- Server baseline at 1200x (two 10-second sources, flat) observed 359x: 1,191 frames, 1,191 chart readiness blocks and 97.9% of recorded loop-plus-wait time in scheduler waits. Normal playback now checks chart readiness at the published clock, executes up to 20 chronological frames or an 8 ms work budget under one mutation lock, and publishes only the final valid cut. Risk, settlement and concentration evidence are handled per frame; pause, failure and completion stop advancement. Reuse the verified frame for budget and execution rather than reading it twice. Existing scheduler cadence, playback gap charging, save guards and manual navigation remain. Server rebenchmark pending.

## Opt-in replay performance baseline

- Persistent multi-market workspace exposes a temporary browser-console capture (`rrReplayPerformance.start()`, `rrReplayPerformance.report()`, `rrReplayPerformance.stop()`). Reports active playback throughput, scheduler waits, chart readiness blocks, chart-history/overlay updates, historical page fetch/cache activity, duplicate frame lookup, terminal lookup, risk/execution, publishing and saves. No account IDs, prices, trade records, telemetry or persistence; no playback pacing or execution changes. Timings are elapsed, nested/overlapping stages, not exclusive CPU percentages. Baseline server measurement pending.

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

- Previous candle targets the selected market's actual prior completion, not an unrelated market's intermediate clock. Go to and slider jumps retain each chart's zoom, manual price scale and relative candle position rather than scrolling to the default end. Genuine market data gaps remain protected against stale-price fills.

## Replay navigation performance and chart stability

- Go to status overlays the chart without changing its size. Schedule and candle step searches use page indexes, and unrestricted flat accounts can fast-seek forward without processing empty execution frames. Open orders, positions and enabled risk rules still use normal frame processing. Previous candle retains the chart viewport; TradeCanvas keeps verified candles instead of clearing/rebuilding the historical prefix. Browser acceptance pending.

## Playback navigation refinements

- Go to jumps visually in one update while still executing all intervening orders and risk checks. The progress slider previews the historical date/time during dragging. Previous and Next candle follow the active chart's actual timeframe and market data gaps, using the same candle buckets as the chart.

## Multi-market backtest navigation

- Restore beginning, previous candle, seekable progress, and explicit restart in unfinished multi-market backtests. Seeking is restricted to sessions without trades, exposure or risk/management evidence; restart requires confirmation and preserves source identities, order sequence, strategy and risk assignment while clearing attempt history and chart drawings. Go to reuses existing schedules: empty backtests seek directly; other sessions advance through all execution frames and respect risk pauses. Practice remains forward-only; completed/depleted sessions remain read-only. Browser acceptance pending.

## Multiple pending orders in Virtual Trading

- Persistent multi-market backtests and practice sessions support independent entry and reducing orders on each market, including several scale-in and partial-exit levels. All orders appear on the corresponding charts and in the working-order list. Each can be moved or cancelled by its own ID. Existing net-position, whole-position protection and risk rules remain; aggregate reservations prevent unintended reversal or oversized positions. Automatic saving preserves the entire queue; older V2 multi-market sessions upgrade without rewriting execution evidence. Legacy V1 single-market sessions retain their original execution path for now. Browser acceptance pending.

## Market synchronization toggle in shared chart toolbar

- Replaces symbol information with a link toggle beside the market selector. Enable to align visible charts immediately with the active chart and synchronize subsequent market changes, preserving independent timeframes where supported. Disable to choose markets independently. The active Sync button retains the selected theme's accent highlight, even when the pointer leaves it. The sync setting is retained in saved layouts and practice continuation. Uses TradeCanvas's native symbol synchronization; no change to execution books, pending orders or existing trades.

## Shared in-workspace replay statistics

- Both replay versions share the compact statistics card. Both account modes expose Today, Month and Account in the same card; only the heading differs. Month uses the current historical trading month for finite backtests and the current virtual period for practice. Multi-market metrics combine all books and realized partial exits, not just the selected chart. Existing historical day rollover and date masking are preserved.

## Persistent multi-market Virtual Trading (initial acceptance)

- New eligible historical sessions trade independent books on one shared replay clock, with the shared chart grid, order ticket, continuous speed control and account-level risk/strategy evidence. Existing saved single-market sessions retain V1; the isolated preview remains temporary. Saved multi-market sessions restore paused with their original data provenance. Forward-only playback in this initial version. Browser acceptance pending. Both replay versions share the original centered account panel, embedded session selector, fullscreen control and Save & exit workflow; no separate Save button. Multi-market account starting balance and cumulative realized P/L include earlier practice months.

## Journal action cleanup and sync notices

- Hide manual trade creation from Dashboard, Trades and the trading Calendar, retaining the existing form/API and editing workflow. The separate legacy manual backtesting journal remains available.
- The existing Dashboard refresh button expands left over the header for import/sync progress and results, with its refresh icon anchored. Results collapse automatically and only active progress spins. Manual requests stay guarded across navigation. On pages without the Dashboard button, keep the non-obstructive lower-right status. No importer, schedule, account or schema changes.

## Personal risk management v1

- The dedicated Risk Management sidebar page and shared /api/risk-profiles endpoint offer immutable Unrestricted, Guided practice and Structured practice templates, custom duplication/editing, immutable versions and archival deletion. New/existing accounts default to unrestricted; explicitly select or change a pinned profile version while flat and without working orders. Practice months inherit the current assignment; snapshots preserve historical settings.
- Six optional realized daily loss/profit and completed-round-trip count rules; choose Disabled, Warning or Enforced independently. Realized cash includes partial exits, percent limits use opening daily cash, daily reset follows 18:00 New York historical time. Lockouts prevent new or increased exposure while allowing protection, reductions, closing and playback. Explicit personal overrides are recorded and saved before new exposure resumes.
- Append-only risk trigger/override observations and assignment snapshots remain separate from trade P/L. Existing accounts/data unchanged; additive schema, no TradeCanvas changes. No equity liquidation, prop rule enforcement or live trading; see [PERSONAL-RISK-MANAGEMENT.md](PERSONAL-RISK-MANAGEMENT.md). Browser acceptance remains required.

## Review and strategy refinements

- Strategy catalogue publication dates and timestamps use the shared app date, time and time-zone preferences; practice timestamps remain masked.
- Calendar day trade cards open the existing review workspace for simulated trades using the saved session and original trade IDs, showing Review, Continue review or Reviewed and refreshing status on return. The day remains selected; queue navigation covers that day's trades in the same session.
- Management slider updates automatically, coalescing intermediate positions while retaining the same TradeCanvas chart and analysis tools. Rewind hides any stale future bars, and the current decision stays in view at the existing zoom. Go to time removed; one-bar navigation retained.
- Review-only hover chart navigation disabled; other chart contexts are unchanged. No migration or TradeCanvas dependency change.

## Chart-based trade review

- Large responsive TradeCanvas review workspace with Entry/Scale-in, Management time navigation, Reduction/Exit and Full trade views, independent assessment/notes and optional P/L reveal only in full view. Uses existing read-only white execution overlay. Native chart analysis tools operate on independently reconstructed, mask-consistent and reveal-bounded data. Source fingerprint, count and checkpoint timestamp verified; unavailable or changed history leaves the review form usable. Decision-local annotations, no trading state or layout writes.
- Previous/Next trade across the caller's list, including pending-only history, with discard confirmation and Mark reviewed & next. Original trade evidence and review persistence unchanged. No schema or dependency changes. See [STRATEGY-DEVELOPMENT.md](STRATEGY-DEVELOPMENT.md).

## Strategy version and visual refinement batch

- Published strategies retain parent version lineage and now have an explicit preferred version, independent of newest publication. The version tree supports branching from any published version, with existing selected versions remaining pinned by default. The existing Change dialog offers preferred, latest and specific versions, dynamic change notes, parent version and full definition preview. Automatic policies resolve only on opening a flat, uncompleted session without working orders, including the next virtual month. A change clears draft answers and displays the old and new version; original execution evidence remains immutable. Archived strategies retain their saved selection rather than auto-upgrading. Additive preference table, no trade migration.
- Date-range and month controls share a 34px height; empty endpoints say Start date and End date.
- Provider filters use existing provider identities, All / Prop Firms / Market Data / Brokers. TradeZella remains under All; coming-soon brokers retain their status. No unimplemented market-data capabilities are advertised. Remove aggregate connection counters, preserve connection limits and provider-specific status/configuration.
- TradeCanvas #17 (pinned 7885cb9) draws white execution arrows, quantities and solid connectors with thin dark contrast outlines; direction and filled/outlined entry/exit semantics are unchanged.

## Chart execution history

- Native TradeCanvas read-only execution overlay (TradeCanvas #16, pinned b078885) uses time-indexed history and price-anchored fills on the containing candle, optional related-execution lines and quantity labels, hover detail with masked time support. Does not use native paper execution or change recorded trades.
- Replay chart Settings offers Last trade, Last N trades (default 5), All trades and show/hide, lines and quantities. The count is complete current-period round trips plus any open position. Only execution-instrument panes show the markers; earlier virtual months are excluded. Profile-scoped backward-compatible preferences; no schema migration. Trade Review chart remains a subsequent integration.

## Trade synchronization display refresh

- Fix stale automatic-sync refresh closure; reload shared trades on every observed changed sync completion (including zero imports), manual sync and return to a visible browser tab. Ignore superseded fetch responses. No changes to the importer, reconciliation or scheduled interval.

## Trade management and review foundation

- Switch the Strategy panel automatically to Trade management on an actual opening fill (including pending orders), allow switching back to Entry checklist for scale-ins, and return to entry after closing. Optional timestamped management observations are append-only checkpoint evidence, never entry restrictions.
- Voluntary Review now / Review later notice; open the saved trade's review while flat, or use trade history including sealed periods. Review entry and scale-in answers separately from original evidence, assess management and exit conditions, add notes and save drafts or mark reviewed. Session history shows review status and pending-only filtering.
- Independent owner-scoped revision-checked review storage with additive schema; original trades and checkpoint revisions are unchanged by review. Historical chart/true blind review, calendar access and adherence analytics remain future stages. See [STRATEGY-DEVELOPMENT.md](STRATEGY-DEVELOPMENT.md).

## Workspace refinements

- Floating collapsed sidebar previews have an inset theme-aware frame without changing their geometry.
- Checklist response buttons have constant height, equal widths and border geometry regardless of answer; status and enforced override controls reserve space to avoid reflow.
- Newly reached personal risk warnings and lockouts produce grouped notifications. Pause and acknowledge by default; custom profile versions can opt out of pausing (non-modal alert). Fast replay and forward jumps stop at the triggering execution bar; acknowledgement does not unlock or restart playback.
- Three protected educational strategy examples are read-only and separate from published strategies. Copy to an independent draft; no verified performance claims.

## Strategy checklist in Virtual Trading

- Published strategy versions are optionally selected in the replay workspace, with persistent three-state context/entry answers, optional threshold, record-only/warning/enforced assistance and explicit one-order override. No strategy by default; flat/no working order to change version; practice continuation inherits version, clears answers.
- Entry and scale-in orders snapshot exact version and answers at submission; pending fills retain original evidence, answers clear after order placement. Existing reductions/protective exits and personal risk gates remain independent. Original assessments are available in expanded trade history, with submission/fill time and unknowns preserved. Canceled orders do not create trade evidence.
- Owner/version-validated, immutable saved entry evidence and selected checklist in existing replay JSON; no new DB tables, no real-trade or TradeCanvas changes. Post-trade review and strategy analytics deferred. See [STRATEGY-DEVELOPMENT.md](STRATEGY-DEVELOPMENT.md).

## Strategy catalogue and versioning v1

- Strategy is now a shared account-neutral page with Strategies, General rules and Analytics tabs. Create named drafts with descriptions, notes, ordered market context/entry/management/exit conditions, required/optional/prohibited classifications and future optional-confirmation/assistance preferences. Publish immutable numbered versions, inspect history and branch a new draft from any published version. Archive/restore preserves drafts and publications.
- General rules retain existing check data. Archive instead of destructive rule deletion; assessed labels cannot be rewritten. Shared retrospective checklists distinguish unanswered, followed and not followed; legacy Analytics shows supported recorded adherence counts, including archived rules, rather than crashing on unprovided metrics.
- Additive SQLite tables, owner-scoped revision-checked /api/strategies mutations. No order/checklist integration yet; no TradeCanvas, real trade or replay checkpoint changes. See [STRATEGY-DEVELOPMENT.md](STRATEGY-DEVELOPMENT.md).

## Navigation and provider settings refinements

- Desktop sidebar has a direct collapse/expand button, 64px icon-only mode with floating expanded navigation buttons on hover or keyboard focus (no content reflow) and accessible names, and restores the last expanded width. Existing drag resize and mobile drawer are retained; width preference is local to the device/browser because screen sizes differ. The collapsed account picker remains available.
- Selecting an enabled provider scrolls to the shared configuration section after rendering, respecting reduced-motion preferences. Closing a provider or refreshing/saving its data does not trigger a scroll.
- Hide the standalone Trade Syncer sidebar entry and general Import trades from CSV Settings card. Keep their implementation, the existing direct syncer route, APIs, provider-specific imports and stored data. No database or TradeCanvas changes.

## Optional concentration and break management

- Replay includes a real-time concentration timer in the playback controls, independent of simulated time and account. Defaults: 45 minutes active, 10-minute rest, 20-minute rest after three completed intervals, 2-minute idle detection, 5 active-minute snooze. All are configurable, including disabling the feature. Preferences are saved per profile in SQLite; the current timer stays within the browser tab across account switches and reloads. No monitoring outside the replay workspace.
- Visible, focused playback counts; paused analysis counts until inactivity detection. Hidden/unfocused, loading and suspended-device time is excluded. Qualifying rest resets concentration; brief interruptions retain accumulated time; next local day resets. Inactivity is a heuristic, not evidence of physical rest. Reminders are inline, and manually starting a break pauses playback only when there are no open positions or pending orders. End a break at any time; playback is not automatically resumed.
- Capture optional real-time concentration samples on new initial entry and final exit. Store only timing and cycle count, session/trade ID and phase; no input contents or positions from mouse tracking. Persist with the normal validated checkpoint, without modifying trade JSON. Missing/invalid samples are not substituted. Restart clears that replay's samples; deletion cascades. Existing history is not retroactively populated, and disabling stops new sampling on the active client. Fatigue analytics are deferred until sufficient data is available. Additive tables only; no TradeCanvas changes.

## Shared Dashboard and Calendar for virtual accounts

- Reuse the normal Dashboard and Analytics pages, tile catalogues, saved layouts and the four Calendar views (Daily, Monthly, Yearly and Heatmap). The account adapter only selects a single virtual account or separate classic backtests; no special virtual tile UI. Old virtual layout settings are not deleted, but the normal shared layouts are now used.
- Virtual day keys and source-period weekday slots preserve sequence when historical months repeat or arrive out of order. Completed-trade P/L, drawdown, streaks, daily bars, Trading Trend and Trading Score use that chronology; original prices and timestamps remain untouched. Account cash includes realized partial exits and is shown separately. Sharpe/Sortino remain visible but unavailable until virtual daily account returns are supported. Monte Carlo and Kelly remain hypothetical closed-trade-based estimates, not actual simulated firm-rule outcomes.
- Virtual filters offer all time, year and month without inventing Gregorian dates. The heatmap uses separate virtual-month week columns, and the calendar is read-only for replay data. No database or TradeCanvas changes.

## Virtual Dashboard and Analytics (superseded initial presentation)

- Practice accounts now have an editable server-persisted Dashboard and Analytics layout, using shared valid performance tiles, account starting/saved balance, realized P/L, relative-day calendar, month/year results and balance/closed-trade P/L curves. Select virtual years or months; multiple selected practice accounts are inspected individually, never pooled on a fictional shared clock. Classic backtests remain separate. Account-list Statistics opens the practice dashboard directly.
- Read-only analytics returns practice period evidence separately from classic trade projection, preserving recorded P/L, month sequence, original durations and fills. Daily realized amounts use existing reconciled partial-exit allocation, with unknown splits marked unavailable. Calendar day numbers follow the 18:00 New York futures day and source period, not invented Gregorian dates. Closed-trade drawdown excludes unrealized equity and open partial exits; no unsupported annualized risk or prop simulations are exposed in this release.
- Theme deletion sits at the right of custom theme cards; built-ins cannot be deleted. Replay chart time axes show hour/minute only while crosshair retains precise seconds, for both masked and unmasked sessions. No database or TradeCanvas dependency changes.

## Paired light/dark appearance and chart palettes

- Replace provisional palettes with the approved Nordic Slate, Graphite Copper and Midnight Blue values, plus RR Classic dark/light from the upstream stylesheet. Theme identity and appearance mode are independent server-backed preferences. Every built-in/custom theme contains both modes; edit either palette and preview live while retaining the other.
- Version 2 reads version 1 collections without losing any saved custom colors. An existing single-mode custom theme receives RR Classic for its previously undefined opposite mode. Old provisional preset IDs map to the nearest approved theme (Ember → Graphite Copper, Daylight → Nordic Slate light, RR Light → RR Classic light).
- The supplied muted color also supplies the existing subtle-text role; primary accent supplies info where not explicitly specified. RR Classic's previously undefined secondary accent uses its original information color. Non-classic themes share approved positive/negative/warning colors. Chart canvas and replay chrome use the selected palette and semantic position colors through the pinned TradeCanvas Theme API and scoped CSS; the existing optional chart-specific light/dark override uses the corresponding mode of that same theme. Explicit chart style overrides can still take precedence. No library pin or DB schema changes.

## Named appearance themes

- Settings → Preferences → Appearance offers immutable built-ins RR Classic (original dark palette), RR Light (original light palette), and provisional Midnight Blue, Graphite, Ember and Daylight palettes. Existing custom profile colors become a named My previous theme when different from the original palette; the legacy columns are not removed or overwritten.
- Users may duplicate, create, edit, rename, select and delete named custom palettes. Edit thirteen semantic colors, select the underlying light/dark mode, see an immediate app preview and swatch, and save or cancel. Accent foreground is chosen by relative contrast; low text/profit/loss contrast is reported in the editor. Built-ins cannot be overwritten.
- The profile-scoped appearance collection is validated and persisted in an additive SQLite table, with a browser cache for startup only. The same gallery is used in onboarding. Existing app CSS variables remain the source of UI colors; `data-theme` remains light/dark for compatibility. TradeCanvas retains independent chart styling and follows the selected light/dark mode when configured to follow the app. No trading data changes or chart-library changes.
- Semantic colors should be used for future app components instead of hard-coded foreground/background colors, except for intentionally independent brand assets or chart-specific styles. Exact historical alternative palette values were unavailable; provisional palettes can be revised after user feedback.

## Virtual account selector catalogue fix

- Include both practice and classic backtest accounts in Virtual account discovery, including empty and partially completed months. Stable keys and server-persisted selections are unchanged.
- Show practice account totals and progress on Dashboard/Analytics rather than empty or misleading historical-date charts. Mixed selections show separate practice summaries and classic backtest charts; do not merge randomized dates into the historical calendar. Full virtual calendar and shared tile analytics remain a planned milestone.

## Compact virtual trading UI batch

- Practice accounts start collapsed; account Play remains directly accessible. The account selector displays Virtual rather than Backtesting, preserving its internal mode key and saved account selection.
- Chart settings use Left/Right selection buttons, a live visual label preview, and a server-backed Show chart navigation controls preference (on by default). Cancel restores saved label and navigation preferences; Reset defaults restores the right side and visible navigation.
- Shared information buttons open on click, dismiss on outside click or Escape, and render in the containing native dialog/fullscreen layer. Optional details in virtual trading and replay settings move behind these buttons; warnings/errors remain visible. Apply the same guideline throughout the app as interfaces are developed or refined.
- First-visit Virtual Trading welcome uses the approved introduction and remains available through the page heading question mark. Versioned, owner-scoped dismissal is persisted independently in an additive feature_introductions table; other preferences cannot reset it.
- Four small refinements form a batch for implementation/testing; larger features or urgent correctness fixes may proceed immediately.

## Virtual practice account Play action

- Start or resume trading directly from the account row without expanding its months. If the latest month is complete and the server permits continuation, Play creates the next month using the existing revision-checked API, then opens it. No separate Next month button or confirmation dialog. The account row shows the current month and progress, or a completed/ready message between months. Completed sessions remain available for read-only review; depleted accounts cannot continue. Ordinary backtests retain their existing controls.

## Trading label placement

- Replay chart Settings → Order and position labels → Label position offers Right (existing default) or Left. Preview changes immediately; Save & close persists the setting per profile across devices. Cancel restores the saved setting. Positions, protective lines and pending orders share the chosen edge; price-axis badges, hit areas and execution semantics are unchanged. The existing settings JSON accepts the optional `tagSide` field; older clients preserve it.

## Shared replay status bar visibility correction

- TradeCanvas's shared grid status bar is moved outside its individual widget root, so native per-widget feature CSS does not apply there even though the flags disable the corresponding behavior. Apply replay-workspace-scoped visibility rules to hide the entire range group, live market and connection status, and wall clock in both shared and individual bars, including active-chart changes. Keep native feature flags and the price scale controls. No library dependency changes; generic moved-bar feature scoping remains a potential library improvement.

## Simplified replay controls

- Show the current simulation clock (last revealed candle close) centered below playback controls. Remove candle count and percentage labels; retain the session progress slider, start/end date labels, and meaningful data-loading feedback. End label uses the final candle's close time, consistent with the simulation clock.
- Disable native TradeCanvas range presets, range-driven timeframe changes, calendar/go-to actions, wall clock, live market status and feed connection indicators in both replay modes and all grid cells. Retain RR Metrics Go to, chart navigation, timeframes, chart time zone settings and price-scale controls.

## Replay status visual stability

- Autosave runs silently in both replay modes; remove the routine Saved/Saving header status and reclaim its width. Keep the Save & exit button's busy state and visible save errors until a successful save. The save interval, checkpoint protocol and unload protection are unchanged.
- Delay the compact synchronization notice by 750 ms for a chart with a valid snapshot; routine replay-clock updates remain unobtrusive. Initial chart loads and errors remain immediately visible, and all synchronization/trading guards are unchanged.

## Virtual month setup continuity

New practice months automatically reuse the previous month's portable chart arrangement, compatible timeframe and indicator configuration, preferred execution instrument, quantity presets and playback speed. Rebind exact contract or instrument root to current data; unavailable context markets fall back to the execution instrument. Old drawings, positions, orders, alerts, source fingerprints and viewport coordinates are not carried forward. Explicitly anchored/date-dependent indicator configurations are omitted. A normal same-month resume still uses the saved checkpoint and validates its original source. Browser acceptance remains required.

## Automatic virtual-account market selection

New normal practice accounts automatically include all supported imported markets when at least twelve common eligible calendar months exist. Otherwise the creation dialog offers maximal compatible market combinations and their common month counts. The server recomputes coverage, persists the chosen market roots and a fixed twelve-month pool, and checks every required market against every pooled period before continuing. Additional markets with full selected-period coverage may be used as context. Existing accounts and the three-month MNQ development pool retain their original behavior. Coverage remains metadata-based, not proof of internal gap-free data. Refreshing the pool at a future year boundary is deferred; new imports never silently reroll an existing pool.

## Practice masking and header sizing

- Account selector uses the available header width instead of a fixed 220px cap; the account group can scroll on narrow screens.
- Practice masking v1: new virtual practice accounts offer independent immutable date/contract-code hiding and tick-aligned price translation, both initially selected in the creation UI. Existing accounts and normal backtests remain unchanged. Server stores the account policy in replay_practice_mask and requires the checkpoint maskVersion. Actual historical timestamps, source identities and fingerprints remain authoritative. Day labels preserve local weekdays and time of day (including DST); virtual month/year labels follow the account sequence. Positive deterministic session/family price offsets preserve tick alignment, absolute movement, stop/target distances and dollar P/L; percentage-based indicators and price ratios may differ. All pages, charts, fills, orders and saved prices use the same translated coordinates. Original imported files remain unchanged. This is a blind-practice aid, not security: source data remains accessible to the owner via APIs/database, and historical patterns may be recognizable. Native chart features that directly expose dates (date picker, data window, alerts, symbol information, drawing coordinate settings, export/share and marks) are disabled when date masking is enabled; ordinary chart drawings remain available. Do not change the v1 mapping for existing accounts; introduce a new version for incompatible changes.

## Shared history in TradeCanvas

- Paged replay delegates multi-chart history to the TradeCanvas fork: source pages are read once across active resolutions, identical timeframe/zone peers share immutable candle objects, and incremental append batches reduce render/indicator work. Rewind clears stale chart prices immediately. Saved layouts load their complete active view set before chart history reconstruction.
- Replay waits for chart synchronization before continuing normal playback or allowing manual trade actions; source errors surface a retry action. Memory settings still control raw-page count and optional inactive-resolution retention.
- Active chart histories and indicator outputs are not bounded yet; exact custom indicator support takes priority over trimming input. Tick execution remains separate future work. Existing checkpoint schema and source data are unchanged.

## Bounded replay execution and independent chart history

- Paged sessions now address execution bars by absolute session index, keep the current and prefetched pages, and discard completed execution pages independently of chart history. Resume and explicit seek address the required page directly. Forward Go to still evaluates every underlying bar while a position or working order exists.
- Each active chart keeps its own exact-resolution revealed history. The host streams original bars into calendar-aware aggregates using TradeCanvas's bucket function, including the partially revealed current aggregate. Changing timeframe rebuilds from source or uses a valid cached aggregate; no future prices are exposed and no indicator warm-up is silently shortened. Legacy content-hash sessions keep their original loading behavior.
- Advanced replay Settings: automatic three-page raw cache per market (1/3/6/12 selectable) and optional minimum resolution for retaining up to two inactive chart histories (automatic retains only active charts). Settings are profile-scoped, backward compatible, and do not alter execution resolution. Active fine-resolution charts still retain their own entire revealed history; direct chart rebuild/scroll is not yet a fully bounded indicator-state solution.
- No database migration or TradeCanvas dependency change. Tick replay itself is not implemented; future tick pages must preserve nanosecond timestamps and equal-time source sequence rather than using candle deduplication.

## Shared historical coverage and progressive replay

- Compatible base-resolution datasets now form shared client/server coverage envelopes across adjacent candle intervals and ordinary CME equity/metal daily and weekend closures. Source symbols and base resolutions remain separate. This is metadata coverage, not proof of internal completeness; special holiday calendars are not yet modeled.
- Backtests may span multiple files. The temporary MNQ development practice pool permits a trailing partial month (up to seven days, at least 75% calendar-span coverage, with the existing three-day leading tolerance). Normal practice still requires twelve months, with only recognized regular-closure clipping at month boundaries. Persisted practice ranges remain stable if additional data is imported.
- New execution and context replay loads use a timestamp-only index, immutable-source fingerprint, and bounded 20,000-bar pages. Playback prefetches near its buffer boundary, waits without advancing if the next page is unavailable, and completes only at the full indexed final bar. The checkpoint stores the real total count and source mode; legacy content-hash checkpoints retain their existing loader. Explicit seeking and resume load the required prefix; future prices are not revealed to charts. Context charts indicate loading if behind the common clock.
- The index still scans the timestamp column at startup, and previously loaded candle pages are retained in memory for chart history and backward seeking. Persistent indexing, bounded history eviction, pre-session indicator warm-up and tick-level loading remain future work. No database migration or TradeCanvas dependency change.

## Replay statistics layout polish

- Reserve optional statistics rows across Today, Session and Account so switching scopes does not shrink the panel when a message or additional P/L detail is absent. Center the market-hour duration beneath the entire speed control group. No calculation or execution changes.

## Replay statistics by trading day, session and account

- Backtest statistics now switch between Today (default), Session and Account. Today follows the replayed candle's historical trading date, rolling at 18:00 America/New_York, independent of display time zone and DST. This is a standard futures convention, not a provider-specific holiday calendar.
- Account and Today include preceding sealed sessions with their original instruments; current unsaved executions update immediately. Closed-trade counts, win rate, profit factor and averages use whole round trips assigned to the final exit day. Realized P/L follows exit fills, including partial exits, and remains distinct from closed-trade P/L when they differ. Cross-day splits must reconcile to stored totals; unavailable allocations are labelled, not invented. No fees or margin model added.
- Prior history is read-only and owner-scoped; no database migration, execution engine or chart changes. Configurable daily objectives remain the next separate batch.

## Replay speed duration hint

- Show a live estimate of real time for one active market hour beneath the playback speed slider. The estimate is theoretical (3600 seconds divided by the speed multiplier), not a measured rendering benchmark.
- Server acceptance confirmed the preceding per-cell viewport restoration fix. The previously reported intermittent symbol substitution remains unconfirmed; daily statistics and objectives are next.

## Replay viewport restoration follow-up

- Reapply saved independent replay viewports after the grid arrangement, active toolbar, theme and deferred cell resizing settle. Resize each visible chart before restoring; match its saved cell index, symbol and interval, not just the symbol.
- Server chart-usability acceptance passed nine of eleven checks. Viewport restoration requires further browser testing; intermittent symbol substitution on resume is reported but not reproducible yet and is not claimed fixed.

## Replay chart usability

- Secondary charts display a per-cell historical-data loading overlay. Autosave defers while a context series is loading; explicit Save & exit waits for the pending request before capturing the complete layout. Source failures are still reported and provenance validation is unchanged.
- Replace discrete replay speeds with a logarithmic 1×–1200× slider; exact integer time-based speeds are checkpointed, and older candle-based checkpoints retain the existing conversion.
- Chart theme follows the application's theme by default. Explicit native chart toggles or the chart settings selector persist an override in the current browser; Follow application clears it. Apply after saved-layout restoration and to newly added/unparked charts. No TradeCanvas dependency upgrade.
- The server confirmed the preceding account hierarchy refinement. Next batches: current trading-day statistics and optional objectives, then automatic capital-loss liquidation.

## Virtual account hierarchy refinement

- Indent the resume/review control together with the session name, rather than indenting only the label; retain aligned statistics columns.
- Rename the Backtesting view selector to Virtual accounts. Server acceptance of the preceding account-management batch passed eight of nine checks; the remaining visual hierarchy check is addressed here and awaits verification.

## Virtual account management follow-up

- Account-first header and create button; indented session names and matching primary continuation buttons.
- Whole virtual accounts can be deleted atomically, including exhausted accounts. Only the latest standard practice session can be individually deleted; for multi-session accounts this restores the predecessor's saved state and increments its revision. Deleting the sole session also deletes its account. Earlier sessions stay protected. Account deletion validates all member revisions and never removes imported market data or real trades.
- Shared confirmations use the defined negative color token and explicit viewport centering; session actions use the same modal. Chart theme preference integration remains a separate follow-up, together with pending chart loading/playback work.

## Replay usability — account grouping and dialogs

- Replay sessions are grouped by virtual account in expandable rows with account totals; session filters preserve full account totals. Create the next session directly from its account; default names use Session N and can be edited.
- Replay date/time options respect start/end boundaries including hours, minutes and AM/PM.
- Shared app-themed confirmation dialogs replace browser confirmations; Historical Futures deletion displays its existing impact details in a modal. Native browser file selection and beforeunload remain.
- Server acceptance on the preceding account/import milestone passed all 24 user checklist items. Next separate batches: context-chart loading and autosave feedback, playback speed slider, daily statistics and objectives, then equity-based forced liquidation.

## Replay continuation and historical import polish

- Selecting historical CSV/Parquet files immediately stages and inspects each file sequentially; explicit import confirmation remains. Progress identifies the current filename, failures do not stop subsequent files, and staged/ready status is blue while imported status is green.
- Continuing an account automatically selects the earliest later selectable minute within imported coverage, restricts earlier ranges, and explains exhausted coverage. New accounts show the latest available coverage as guidance, not a guarantee of contiguous data.
- Flat standard virtual accounts with zero/negative remaining capital stop playback and cannot trade, restart or continue; saved history stays reviewable. No margin, forced liquidation, prop-firm rules or payouts are implied.

## Persistent virtual accounts

- Introduced an independent virtual account identity with multiple chronological replay sessions. Legacy accounts migrate one-to-one without losing account selections, trades or saved checkpoints. New sessions can continue a flat saved account, inherit its balance and seal the prior session. Dashboard and Analytics aggregate by virtual account; session history remains separate. Multi-session deletion, prop-firm constraints, payout simulation and equity history are not implemented yet.

## Public release preparation

- Documented the provider verification and improved CSV import roadmap, including TopstepX file import without an API subscription, independent reconciliation tests, verification status and shared watched-folder infrastructure. Planning only; no broker or import behaviour changed.

- Added the Unraid Community Applications public-release roadmap and a durable TradeCanvas-first chart policy. Removed unused Lightweight Charts, KLineCharts and orphaned Fancy Canvas dependencies after a source and lockfile audit. Kept historical change records and existing statistical visualizations.

## Replay workspace refinements

- Saved replay sessions now offer a read-only Trade history action, using the existing owner-scoped session endpoint independently of historical market-data availability. The same paginated table is shared with the replay workspace; expand a completed trade to inspect recorded fills, scaling and partial exits. The saved account balance includes realized partial exits on open positions, while history lists completed round trips only. No broker/manual trade mutations or schema changes.

- Shared Dashboard and Analytics now accept isolated replay accounts through a read-only projection; Trading/Backtesting selector, SQLite-backed independent selections, Statistics navigation, and read-only backtesting calendar. No simulated trades inserted into the real journal.

- Replay session row actions: Rename and confirmed Delete, using owner/revision-checked APIs and cascading only the selected replay account's trades. Documented future Statistics navigation and user-confirmed multi-symbol acceptance.

- Create-session historical range shortcuts and eligible market names; viewport-bounded calendar popup outside the dialog scroll container, minute-precision date/time selection with inward-rounded coverage.

- Independent chart symbols and contract-specific historical context, per-symbol timeframe menus and drawings, and exact-origin execution guards. Restore context source fingerprints without mixing contracts or exposing future bars.

- Extracted the trade editor clock field into a shared time picker; Go to uses the same field and dropdown with minute precision, while trade editing keeps seconds.

- Positioned Go to before candle type and aligned its display and time controls with user timezone and 12/24-hour preferences, preserving existing timezone-anchored schedules until edited.

- Added configurable New York-time Go to destinations in the shared chart toolbar, SQLite-backed profile preferences, forward-only execution-safe jumps and immediate clearing of the restored status once ready.

- Grouped and centered replay session selector/account metrics with stable header columns during autosave; disabled individual chart fullscreen. Leading play action in the replay list, replay-first tabs, accurate manual-journal description and one centered Start Session action.

- Replay polish: session selector with save-before-switch, centered account values, quieter save status, one replay progress readout, visible BE styling, restart clears drawings, chart display starts at a compatible favourite, source intervals in menu, and candle-matched default volume colours.

- Brighter labels, centered playback controls, simulated-time speed, explicit loading state, bottom-aligned statistics, and revision-checked Restart retaining layout and indicators. Same-symbol drawings synchronize, new charts keep the correct instrument, chart viewports are captured/restored independently and native dialogs follow the workspace fullscreen. Existing broker trades untouched.

## 2026-11-25 — Persistent replay sessions (first version)

- Added isolated virtual replay accounts with create/list/resume, SQLite checkpoint revisions and append-only completed trade records. Historical source fingerprint prevents silent substitution. Full-window workspace, compact balance/equity header, Save & exit and workspace fullscreen; collapse trade history and statistics. One execution instrument per session; multi-symbol and shared analytics are deferred. Browser restoration verification required.

## 2026-11-25

### Interactive chart replay trading

- Restored the visible Settings label alongside the gear, made Cancel pending order a filled button, and colour the open-position entry line/tag/axis badge by unrealized P/L (green/red/blue at zero) on every chart. SL/TP and pending-order colours remain independent.

- Removed the redundant contract counter. Limit/stop entry shows current market price and an explicit reset-to-market button; Buy/Sell availability follows the latest revealed price without changing the entered draft. Final submission uses the same validator.

- Compact order panel: type and seeded limit/stop price first, quantity controls then always-available buy/sell while no order is working, chart-only SL/TP, smaller Close position and BE to its right. Gear and Settings label in the chart toolbar. Weighted-average adds, partial exits and complete round-trip accounting with one working adjustment, no implicit reversal, and protection-first ambiguous candle handling.

- Keep the Trading settings button visible in the active native toolbar by excluding it from TradeCanvas automatic overflow folding. Retains the existing shared layout selector and settings persistence.

- Added a dedicated Trading settings dialog on the active chart toolbar. Currency, points, ticks and percentage can be combined; preferences are shared across charts and devices, saved in the SQLite database with explicit save confirmation. Pending orders show market distance, not P/L. No simulation or statistics changes.

- Corrected SL/TP dollar labels to use the same futures point value and contract quantity as simulated execution, including drag previews. No execution or statistics changes.

- New SL/TP drags start directly at the position entry rather than jumping to a preset distance. Clicking without dragging does not create a protective order.

- Added native TradeCanvas position and pending-order lines, draggable entry, SL and TP levels, chart cancel/close actions and synchronized order state on every replay chart.
- Added right-click market, limit and stop-market order entry with quantity submenus, contextual position management and a BE button in the existing panel.
- Validate changed prices against the last revealed execution candle and snap them to instrument ticks. Preserve original risk for R-multiple after BE or profitable stop changes.
- Keep the host replay engine authoritative, the layout picker and viewport behavior unchanged, and TradeCanvas dependencies pinned to exact fork commits. No live trading or database changes.

## 2026-11-24


### Manual chart replay — first frontend milestone

- Added a Chart Replay view alongside the existing Backtesting Session Journal; existing session and trade logging workflows remain available.
- Added TradingView Lightweight Charts candlestick charting, synthetic demonstration candles, and CSV OHLCV upload for local replay experiments.
- Added candle-by-candle playback, pause, speed controls, pre-trade seeking, simulated long/short entries, contract quantity, stop-loss and take-profit levels, manual close, and automatic bar-based exits.
- Added temporary closed-trade history and basic win-rate, net P/L, and profit-factor statistics.
- Replay uploads and simulated trades are held in browser memory only; no market data or replay trades are persisted yet. No provider-supplied data is committed to the repository.
- Documented execution assumptions and limitations, including conservative stop-first handling when both stop and target are touched in one candle, and the current absence of fees, slippage, partial fills, and tick-sequenced execution.
- Added the initial replay design and roadmap in `docs/BACKTESTING-REPLAY.md`.

### Independent responsive dashboard layouts

- Added separate saved tile sizes and positions for each dashboard at the 8-, 4-, and 2-column breakpoints. Moving or resizing tiles at one width no longer changes the arrangement saved for another width.
- Tile visibility and order remain shared across breakpoints, so hiding, showing, adding, or reordering a tile is consistent on all screen sizes.
- Existing dashboards retain their saved layout as the 8-column desktop layout. Initial 4- and 2-column arrangements are generated from that layout and persisted when the collection is saved; subsequent edits are breakpoint-specific.
- Added automated layout tests for collision-free placement, legacy dashboard migration, and independent saved positions.
- Corrected initial server loading so a delayed response selects the breakpoint that is active when loading completes, even if the browser width changed during the request.
- Kept minimum-area resize corrections aligned to whole breakpoint columns, preventing fractional logical widths at narrow sizes.
- Fixed the dashboard's breakpoint ref initialization order so the component no longer reads the breakpoint state before it is initialized.

# Fork changes

## 2026-11-24

### Server-side dashboard persistence

- Added a SQLite-backed dashboard settings API, scoped to the local user and each page's storage key so Dashboard and Analytics layouts remain separate.
- Existing browser dashboard collections and legacy templates are migrated on first server load when no server collection exists. The browser copy remains as a fallback.
- Server data is authoritative after migration. Dashboard editing waits for a successful load, and failed saves display a warning while retaining the local backup.
- The collection API validates dashboard structure, names, count, and payload size. Existing installations receive the new table through the normal idempotent schema initialization.
- Remote access is intended through the user's private Tailscale network; Tailscale is network access control, not application-level authentication.


### Dashboard selector and management

- Replaced the single Edit dashboard control with a named dashboard selector and popup list.
- Added per-dashboard actions for renaming, editing tiles, and deleting dashboards, with confirmation before deletion and protection against deleting the final dashboard.
- Added dashboard creation from a starter layout, a blank layout, or a copy of the current dashboard.
- Each dashboard now stores its own tile layout. Existing single-dashboard layouts are retained, and legacy saved layout templates are migrated into separate dashboards on first load.


### Trading Trend — conservative overall assessment

- Added an overall Financial Performance assessment with five possible states: Improving, Stable, Declining, Mixed, and Insufficient data.
- Grouped Expectancy and Profit Factor into one profitability dimension so correlated metrics do not count as separate votes. Average win and average loss provide supporting evidence.
- Replaced fixed dollar neutral ranges with instrument-aware thresholds. Reference ranges are expectancy ±15 ticks, profit factor ±0.36, average win ±21 ticks, and average loss ±19 ticks; monetary thresholds are scaled using the selected instrument's tick size and point value. The reference tick ranges were initially calibrated against available MGC history and remain provisional, not statistically validated for every instrument or asset class.
- Withhold the overall assessment when an instrument lacks a supported tick-size/point-value specification, as well as when comparison windows contain multiple instruments.
- Improving/Declining requires profitability and at least one supporting metric to agree, without meaningful opposing deterioration/improvement. Stable requires all dimensions to be neutral; conflicting or insufficiently corroborated movements are Mixed.
- Suppressed the overall classification for comparison windows containing multiple instruments because per-unit P/L is not cross-instrument normalization. Metric comparisons remain visible.
- Added scenario tests for improving, declining, stable, mixed, conflicting metrics, missing data, and the latest observed pattern.

This file records changes maintained in the `raptorjr/rrmetrics` fork. It is not the upstream project's changelog.

The fork keeps `main` aligned with upstream and develops additional work on `development`. To use the fork-specific features, clone that branch:

```bash
git clone --branch development https://github.com/raptorjr/rrmetrics.git
cd rrmetrics
```

## 2026-11-23

### Trading Trend tile — remove redundant instrument label

- Removed the ticker label from the tile footer. Instrument selection belongs in the shared filtering experience rather than being displayed as passive metadata.
- Added a follow-up backlog item to support ticker/instrument filtering in the shared Dashboard and Analytics filters; the current filter only supports dates.

### Trading Trend — fixed comparison windows and capped daily weighting

- Replaced adaptive trade-count windows with two consecutive fixed windows of eight active trading days: the eight most recent active days and the eight immediately preceding active days.
- Require at least 30 trades in each eight-day period before displaying metric comparisons.
- Replaced equal daily weighting with capped daily weighting. Each day is weighted by its trade count, capped at five, so low-volume days contribute less while high-volume days cannot dominate.
- Apply the weighting consistently to daily expectancy, profit factor, average win, and average loss. Actual trade counts remain visible.

### Trading Trend tile — simplified visual prototype

- Simplified the tile to an at-a-glance overall trend and comparison sample, followed by compact metric summaries showing recent value, change, and previous value.
- Moved the methodology explanation into the existing InfoTooltip beside the tile title; removed the in-tile methodology link and expandable section.
- Retained the shared view selector and reserved Trading Quality as a disabled future view.
- The tile now calculates live metric values from the selected trades. It estimates target sample size from the latest four active days, builds two comparison samples from complete active days (minimum four days and 20 trades per period), and calculates daily-weighted per-unit expectancy, profit factor, average win, and average loss. The metric grid adapts to the tile's available width. Directional change values are primary and green/red; current and previous metric values are secondary. Changes crossing zero or reaching 100% or more are shown as absolute deltas rather than exaggerated percentages when the previous value is close to zero. Direct position-quantity scaling is removed, but cross-instrument normalization is not solved; mixed-instrument samples are flagged. Overall Improving/Stable/Declining classification is intentionally withheld until normalization and neutral thresholds are validated.

### Trading Trend tile — adaptive sampling and daily weighting

- Rejected a fixed 20-trade comparison sample as the sole sizing method. Estimate typical trading frequency from the average number of trades across the latest 3–4 active trading days, excluding zero-trade days from that frequency calculation.
- Use the estimated average to derive an adaptive trade sample; the 3–4 days are a frequency-calibration window, not a fixed trend-measurement window.
- Prevent a high-volume scalping day from dominating the result: calculate normalized performance at the active-day level and give active days equal influence in the period comparison, rather than allowing days with more trades to receive more weight simply due to volume.
- A minimum trade sample is required before assigning a trend status. The minimum, target-equivalent duration, exact comparison-window construction, and treatment of days with very few trades remain open design details.

### Trading Trend tile — normalized performance direction

- Confirmed that the initial Financial Performance view will use normalized performance as its trend basis, rather than raw monetary P/L or a separate raw-financial-results view.
- The purpose is to compare trading performance without contract size alone making a larger-position period appear better. The calendar and existing financial views already provide context about actual monetary results over recent days and weeks.
- Normalization must be based on reliable execution-level data and account for partial exits, changing position sizes, and instrument-specific tick/point values where applicable. Simple division by contract count must not be assumed to be sufficient.
- Per-contract normalization does not by itself make different instruments directly comparable. A common risk-based measure such as R-multiples should be evaluated before cross-instrument comparisons are finalized.
- Exact calculation rules, sample sufficiency, thresholds, and aggregation remain to be designed. No Trading Trend implementation is included in this documentation change.


- Corrected the metric grid to use the tile's available width rather than viewport breakpoints. It now auto-fits as many metric cards as the tile can accommodate (minimum card width 220px), so a narrow tile on a large desktop no longer forces four cramped columns. Cards expand into available height without an internal vertical scrollbar.
### Trading Trend tile — initial scope clarified

- Defined the tile structure to accommodate two separate views: **Financial Performance** and **Trading Quality**.
- The initial release will implement Financial Performance only, using existing reliable trade data. Its proposed comparison is 20 recent closed trades versus the preceding 20, pending validation of methodology and sample sufficiency.
- Trading Quality is reserved as a future view in the same tile. It is not to be inferred from Topstep P/L or execution imports; meaningful assessment requires additional structured data and product workflows such as trade plans, strategy/setup definitions, and reviews.
- The two perspectives must remain distinct. Financial trend calculations, thresholds, and aggregation rules still require design before implementation.
- The tile must use the same view-selector control pattern already used by other RR Metrics tiles, rather than introducing a new navigation style.
- Recorded the earlier visual concept as the starting point: a clear overall trend status, visible comparison window, individual metric direction indicators, and a restrained period-comparison visual. Exact layout and styling remain open to refinement.


### RR Trading Score tooltip formatting

- Fixed the RR Trading Score information tooltip so the intended paragraph break renders as a real line break instead of displaying the literal `\n\n` characters.

### Account selector all-or-none toggle

- Changed the **All Accounts** row in the account selector to act as a toggle.
- When all accounts are selected, clicking **All Accounts** deselects every account.
- When any subset or no accounts are selected, clicking **All Accounts** selects every account.
- The existing **No Accounts** state is used when all accounts are deselected, preserving the distinction between no filter (all accounts) and an explicit empty selection.
- The selector remains open after clicking **All Accounts**, matching individual account and broker-group selection.
- The **Clear filter** action continues to close the selector.

## 2026-11-19

### Topstep historical account integrity

- Retained raw executions and saved account settings for accounts that are deselected or no longer appear in the current broker account list.
- Scoped voided-order reconciliation refreshes to accounts whose Orders history was successfully queried, preserving previously corroborated overrides for deselected accounts and accounts with failed Orders queries.
- Added tests for retaining, refreshing, and clearing per-account override evidence.

## 2026-11-18

### Topstep execution reconstruction

- Added deterministic reconstruction of positions from ProjectX execution legs, separated by account and contract.
- Combined multiple entries and partial exits into a single position with quantity-weighted entry and exit prices.
- Split reversals into a closed position and a new position in the opposite direction.
- Aggregated gross P&L, fees, and commissions across execution legs and calculated net P&L after costs.
- Used fill IDs when available and order IDs as the fallback execution grouping key; later versions of the same trade ID replace earlier versions during rebuild.
- Added sequence validation and warning-based quarantine. When an instrument's history becomes inconsistent, later positions and uncertain open balances are not published as if they were reliable.
- Added automated reconstruction tests covering partial exits, multiple fills, reversals, cost aggregation, voided records, and unsafe sequences.

### Topstep import reconciliation

- Added an Orders API cross-check for historical executions.
- Added a narrow reconciliation rule for the case where all trade legs for an order are marked voided but the broker order history confirms a filled order and an exact matching fill quantity.
- Kept other voided execution legs quarantined; the change does not globally accept voided records.
- Kept sync resilient when the optional order-history cross-check is unavailable.
- Restored and retained detailed per-connection sync diagnostics and the imported-data clear control.

### Topstep incremental sync

- Changed normal manual and scheduled syncs to fetch only the rolling last 24 hours of trades and orders.
- Kept the initial import as a full-history fetch, then automatically performs a full-history reconciliation every seven days.
- Added an explicit **Full reconciliation** action for users who want to run a full-history pass before the weekly schedule.
- Incremental broker responses are upserted into retained local raw execution history; position reconstruction continues to use the complete locally stored history.
- Persisted broker-verified voided-order overrides so incremental rebuilds do not accidentally drop older executions previously corroborated by the Orders API.
- Added a visible last-full-reconciliation timestamp and reset it when imported data is explicitly cleared or the selected account / copy-trading lead selection changes.

### Topstep automatic sync

- Added server-side automatic syncing for each Topstep connection.
- Automatic sync is opt-in and disabled by default; existing connections are not silently enabled.
- Added selectable intervals: 1, 5, 10, 15, or 30 minutes (default 5 minutes).
- Added last-attempt, next-run, and last-error status to the connection settings.
- Persisted the latest automatic sync result so diagnostics remain available after a page refresh.
- Reuses the existing ProjectX sync importer and reconciliation path rather than introducing a second import implementation.
- Added a per-connection in-process lock to avoid overlapping manual and scheduled sync requests.
- Added additive SQLite migrations so existing installations gain the new settings without replacing their database.

### Topstep account management

- Replaced the connection-wide Eval classification control with per-account classification: Evaluation, Express Funded (XFA), Live Funded, and Other / Practice.
- Added an optional friendly display name for each account while retaining the original Topstep account ID and broker name for matching.
- Account selection and classification are managed inline in the Topstep integration panel.
- Added additive SQLite storage for per-account settings. Saving account settings does not immediately rewrite existing imported rows; the next sync rebuilds the imported projection using the saved account names and Eval classification.
- Evaluation is reflected in RR Metrics' existing `is_eval` trade flag. XFA and Live Funded are retained as distinct account types in connection settings but currently map to non-Eval in the existing trade model.

### Customizable Dashboard and Analytics metric tiles

- Added a shared metric-tile customization component used by Dashboard and Analytics.
- Users can show or hide supported metric tiles, drag them into a preferred order, and reset each page to its original layout.
- Dashboard and Analytics preferences are stored independently in browser local storage.
- Existing default tile sets are preserved for users who have not customized either page.
- Tile customization changes presentation only; metric calculations, trade data, filters, and charts remain unchanged.

### Display preferences

- Added a global 12-hour / 24-hour time format preference in Settings → Preferences. The selected format is saved in browser local storage.
- Added a display time zone preference with Automatic browser detection and manual IANA time zone selection. The preference is saved in browser local storage.
- Shared trade date/time display formatting uses the selected time zone and format. Trading-session calculations and market-day grouping remain anchored to America/New_York; only displayed timestamps are converted.

### Calendar yearly view

- Added a Yearly view alongside Daily, Heatmap, and Monthly in the calendar.
- Added monthly P&L, Win rate, and Trades metric modes, with color intensity to compare months and years.
- Added year totals and clickable month cells that open the selected month in Daily view.
- Monthly and yearly statistics use the calendar's existing trade-date grouping. Win rate excludes breakeven trades and is calculated from decisive trades.
- The Yearly view's GitHub Actions CI run passed; interactive verification in the server self-hosted installation is still pending.

### Consistent metric tiles and explanations

- Standardized shared metric-card styling across Dashboard, Analytics, and Trades, using Dashboard as the visual reference.
- Extracted the Dashboard Avg Win / Loss visualization into a shared component and reused it in Analytics and Trades so the ratio, comparison bar, amounts, spacing, and help text match.
- Added a consistent, keyboard- and touch-accessible question-mark tooltip to metric cards. Explanatory copy is shown in the tooltip rather than taking up permanent tile space.
- Added concise definitions for Profit Factor, Expectancy, Drawdown, Breakeven Rate, Sharpe / Sortino, Kelly risk, and other metrics where a definition helps interpretation.

### Trades tracking views and overview tiles

- Added Day, Week, and All tracking views to the Trades page, with All remaining the default view to preserve the existing trade-table workflow.
- Day and Week group trades by the New York trading-session date. Group summaries show net P&L, trade count, win rate, and profit factor, and can be expanded or collapsed to review the underlying trades.
- Added customizable overview tiles to the All view, reusing the shared Dashboard / Analytics tile customization component. The default tiles show net P&L, profit factor, win rate, and average win/loss; additional trade metrics can be enabled and reordered.
- Existing filters, sorting, table columns, trade editing, bulk actions, and CSV export remain available across the views.
- Aggregate monetary metrics are withheld when multiple currencies are present rather than combining unlike currencies. Individual trade monetary values use their recorded currency code.

### Account and trade currency foundation

- Added an ISO currency code to each trade record, with an additive SQLite migration that assigns existing trades USD to preserve the current RR Metrics assumption.
- Added a per-account P&L currency selector to Topstep account settings (USD, EUR, GBP, CAD, AUD, CHF, JPY). Existing Topstep accounts default to USD and retain their saved classification and display name.
- Imported Topstep positions now inherit the selected account currency, and subsequent reconciliations update the trade currency alongside P&L and fee fields.
- The Yearly calendar formats P&L using the currency code instead of assuming a dollar sign. If a month or year contains more than one currency, its P&L cell displays “Mixed currencies” instead of presenting an invalid combined amount.
- This is the currency metadata and display foundation. Currency conversion into a single reporting currency is a separate follow-up; mixed-currency totals are deliberately not converted or combined for display.

### TradeZella CSV import and matching

- Added a dedicated TradeZella CSV importer with account selection, persistent source-account mapping, friendly names, currency and Evaluation settings.
- Matching first uses the explicitly mapped RR account, then checks other RR accounts for possible cross-account duplicates. A possible match outside the selected account is held for review, including trades already linked to another TradeZella source account, so umbrella exports such as Practice do not silently duplicate Topstep history.
- Source fingerprints are retained so repeat imports do not create duplicates.
- Supports aggregated matching in both directions only when the matching RR position or group is unique. If multiple individual trades, aggregate candidates, or partial-position groups satisfy the rules, affected rows are held for review rather than linked arbitrarily.
- Supports one TradeZella row matching multiple RR trades only when entry/exit boundaries, signed net quantity, gross/net P&L, fees and commissions reconcile uniquely.
- Reversal episodes whose signed net direction conflicts with the TradeZella side remain in review; matching absolute quantities alone is not sufficient evidence.
- Uncertain matches are held until the owner chooses to link, add or skip each one. Undecided trades are not imported and can be decided by importing the same file again.
- TradeZella is a one-time move into RR, not a recurring CSV provider (owner decision 2026-12-24). It keeps its own importer in Settings and gets no Tools → CSV import row, folder monitoring or file history.
- Times are read with AM/PM, UTC offsets and common zone abbreviations. When the file names no zone, or an ambiguous one such as CST or IST, the owner chooses it once; RR no longer assumes CET. Rows imported under the earlier CET reading are still recognised, and their saved times are not changed.
- Unreadable rows are listed with their reason, losses in parentheses are read, and missing Fee or Commission values are announced before import.
- Preview and import share one matching pass, refreshed when the selected accounts or the matched RR account change.
- **Move to provider** (Settings → Account Management → TradeZella): history imported from TradeZella can join the Topstep, broker or CSV account that continues it. It is shown, filtered and counted as part of that account, including its evaluation setting.
  - Trades in both: the provider's trade stays. Notes, tags, pictures and rule checks move to it, and the TradeZella file stays recognised.
  - Uncertain trades are never merged without the owner's choice. "Keep both" is remembered.
  - Every later sync, live update, CSV import or file restoration joins new overlaps the same way, so the move also works before the provider has any history.
  - **Separate** returns the remaining TradeZella trades to their own account. Trades already replaced by the provider's stay there. Deleting the destination account shows the remaining history under TradeZella again.
  - A provider file holding joined trades cannot be removed while those trades carry TradeZella evidence or annotations; the existing protection explains this.
  - Additive migration: `tradezella_accounts.moved_to` and the table `tradezella_kept_trades`. No existing row is changed by the upgrade.
- Instruments are compared without their contract month (MESZ6 and MES) when TradeZella rows are matched with RR trades.

## Deployment notes

- Fork-specific changes are developed on `development`; upstream's `main` branch is not the deployment target for these additions.
- Run the development-branch CI before deploying.
- The Topstep automatic-sync feature is opt-in and remains off until explicitly enabled in Settings.
- Read [Topstep sync](TOPSTEP-SYNC.md) for importer behaviour, reconciliation, account settings, scheduling, diagnostics, and Unraid deployment.
- Read [Calendar and display preferences](CALENDAR-AND-PREFERENCES.md) for the calendar views, tile customization, and time display settings.

## Documentation maintenance

Update this changelog whenever a user-visible feature, importer/reconciliation behaviour, data migration, or operational requirement changes. Keep detailed usage and troubleshooting instructions in the relevant document under `docs/`.


### Responsive dashboard breakpoint observer fix

- Fixed the grid-width observer so it attaches after the dashboard finishes loading and the grid element is mounted. This allows wide desktop screens to select the 8-column layout instead of remaining at the initial 2-column state.
- Added a regression test to ensure the observer effect is tied to `dashboardReady`.


### Responsive dashboard correction

- Switch the measured dashboard grid to four columns below 1600px (two below 640px), preserving independent saved breakpoint layouts. Compact win-rate and average win/loss tiles adapt to their own available widths, and trading-score radar labels are larger. The daily calendar can scroll horizontally in narrow tiles instead of squeezing cells; compact calendar currency values at or above 1000 use two decimals. Browser verification on the laptop remains required.


### Virtual Trading — finite backtesting and ongoing practice

- Renamed the replay navigation to Virtual Trading and separated finite, date-selected Backtesting from ongoing virtual practice. Account mode is immutable and stored server-side. Existing replay test accounts are categorized as backtests, without automatic deletion or continuation. Real trades, manual journal and market data remain separate.
- Virtual practice uses a fixed twelve-month source pool and a server-selected month without replacement per virtual year. Selected dates persist; continuation requires a completed flat predecessor, matching revision, positive capital and available original pool coverage. Completed periods are read-only. Practice months cannot be restarted, rewound or individually removed from a multi-month account. Ending a period cancels orders and closes remaining positions at the last bar close.
- Show virtual Year/Month names, carry balances, display period and account totals, and keep current-day practice results separate from previous virtual years. Shared Dashboard/Analytics for randomized practice are deferred until virtual chronology is implemented. Actual historical dates and prices remain visible. Browser acceptance and real dataset coverage validation are pending.


### Simplified Virtual Trading page and temporary development testing

One page header, two creation actions and one combined list replace nested mode tabs. Manual journal implementation and records remain intact but hidden. Standalone backtests are flat rows; practice accounts expand into months. Insufficient data opens a themed information dialog. Explicit development test accounts use three MNQ months, allowing up to three days of missing boundary coverage for testing only, and repeat the fixed pool without replacement while retaining twelve virtual months per year. Normal accounts still require twelve full covered months. Actual imported coverage and browser behavior need verification on the server. Remove the development option before public release.


### Date/time picker layering

The replay date/time picker is hosted inside its owning native modal and opened as a manual top-layer popover, retaining viewport-aware placement and internal scrolling. Escape dismisses the picker before the creation dialog. Verify this behavior on a small laptop viewport in the browser; geometry unit tests alone do not verify native top-layer behavior.


### Shared instrument filtering and review update indicator

- Dashboard, Analytics and Trades share the server-backed multi-instrument selection within real or replay mode. Recognized futures delivery contracts are grouped by root without modifying trade records or merging micro and standard contracts. All/none are distinct; unavailable selected instruments stay visible and can be cleared. Current/previous period statistics and Calendar completed trades use the selected instruments. Account balances remain account-wide and filtered virtual Calendar details omit the account-wide realized-cash figure. Existing account settings default to all instruments without a schema migration. The existing Trades ticker text search remains available for more specific searches.
- Management review displays the transient update status inside the chart as an absolute-positioned, non-interactive overlay, preserving chart height during scrubbing. No changes to chart reconstruction or reveal rules.


### Shared floating filter bar v1

- Dashboard, Analytics and Trades use a compact sticky summary and click-to-expand shared filter panel. Expanding does not change content height; changes apply live and Done, Escape or an outside click collapse the panel. Date range, month and instruments share the same group. The panel scrolls on short screens and nested calendars expand inline instead of overflowing the overlay.
- Trades uses the shared period picker and date range calculation, preserving its direction/outcome, tags and all-trades ticker text search. Presentation controls (view mode, columns and dashboard layout) remain outside. Reset clears restrictions, including evaluation exclusion where visible. Date periods remain page-local and instrument choices retain their existing server persistence. No schema or trade data changes.


### Floating filter bar refinements

- Individual Date range, Month, Instrument, Evaluation, Direction, Outcome, Tags and Ticker search buttons expand one subsection at a time inside the panel. The active count leads the collapsed summary.
- Common periods and evaluation selections now persist in authenticated account-view preferences across page navigation and sessions; traditional replay calendar periods and virtual year/month periods are separate from real trading. Trades-specific restrictions and view mode persist independently; existing account and instrument selections are preserved. Legacy evaluation selection is migrated from browser storage. Existing settings remain readable without a schema migration.
- Automatic trade sync status moved from top centre to the lower right, beneath the filter overlay; it does not intercept pointer events.


### Live workspace: browser connectivity diagnostics

- New Live sidebar entry under Tools. Test ProjectX directly from the current browser: empty REST probe, manual API-key authentication, active accounts and contract discovery, native JSON SignalR handshakes and read-only subscriptions, quote/trade event reception. Copy sanitized results for troubleshooting. No orders or persistent credential changes.
- Credentialed tests require HTTPS or localhost. The existing journal provider key is not exposed via a new server route (local RR has no application authentication). CSP permits only the additional fixed Topstep REST and secure WebSocket hosts. No database changes.


### Live chart foundation

Desktop direct browser diagnostics verified by user (10/10). Live chart and Diagnostics tabs. Shared TradeCanvas grid uses actual prices/dates and one-minute trade aggregation with completed REST bars for initial context, event counts and connection status. No order execution, market-data persistence, automatic reconnect or multi-symbol live subscription yet. First streamed minute explicitly partial; no quote-volume mixing or fabricated missing candles. Credential security unchanged.


### Live provider reuse

Opt-in administrator-generated RR Live access key unlocks stored Topstep providers for read-only chart sessions. Dedicated protected token route uses the existing encrypted credentials to issue a separate ephemeral ProjectX token, never exports the permanent key or journal token. No database or deployment configuration changes. Manual credentials remain available; expiry prompts reconnect. See LIVE-TRADING-ROADMAP.md for setup, security limits and rotation/disable.


### Shared date/time preferences and Live chart controls

Date format, 12/24-hour time format and time zone now have an independent profile-scoped SQLite record. Existing explicit browser preferences initialize it once; an empty browser does not create defaults or overwrite existing settings. Startup loads the server values and mirrors them for legacy local readers. Field changes save independently; failures are visible. Charts use the configured date format and time-format helper, with explicit chart time-zone overrides retained. Live restores native fullscreen, range navigation, date navigation and clock while keeping RR execution/replay, unsupported range-driven intervals and native feed status disabled. Virtual restrictions unchanged. Native market/connection status not enabled because RR owns the stream and does not provide authoritative market session metadata yet.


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

Live statistics now owns the shared Today/Month/Account selection for trade history, removing the duplicate selector. The history header identifies the requested period and shows counts only for that period. During local fetches retain the previous same-account table with a labeled loading state and disabled interaction, replacing it when the new response arrives; errors are labeled and no old account data is shown. Reset pagination on period change; preserve disclosure state. Virtual statistics remain locally controlled. Different result sizes may still naturally resize the open panel; server visual acceptance pending.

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

- Persist selected-delivery minute collection on the server independent of browser lifetime, reusing stored journal token and shared history admission. Add advanced pause/resume and local status; no catalogue scraping or additional logins.

- Follow provider-designated active deliveries of previously selected market roots using bounded metadata-only refreshes, preserving old data and collecting a seven-day overlap. No enrollment or candle downloads for unselected roots; chart adjustments remain evidence-gated.

- Automatically collect bounded daily crossover evidence for observed changes of enrolled active deliveries; store raw daily candles and candidate date/gap without activating an unverified map.

- Add low-priority bounded initial discovery of historical deliveries for selected roots and an evidence-only daily continuous candidate builder that skips non-dominant contracts.

- Preserve latest native-candle observation time even for unchanged prices; add local archive coverage and completed candidate evidence to the existing historical discovery diagnostics export, without adding chart clutter or provider calls.

- Add bounded forward native archive pages with exclusive cursor, deterministic page fingerprint and trusted local access independent of broker-token availability; prevent concurrent compaction admission during the archive existence check.

- Extend selected-market history collection to bounded native hourly backfill for confirmed daily candidate deliveries, preserving original prices and resumable search cursors.

- Show automatically refreshed, per-market history collection progress separately from technical connection diagnostics; distinguish discovery, minute/hourly searches and ongoing collection.

- Extend the isolated representative historical preview to 1H, 2H and 4H from actual archived hourly observations, revalidating paired rollover evidence and identifying partial or mixed-delivery UTC buckets; normal Live history remains unchanged.

- Extend opt-in representative Live history to every supported chart interval with a generic observed rollover map, pinned per-series provenance, exact-delivery fallback and bounded native/provider pages; keep current prices and execution unchanged.

- Recover recent native minute data from earlier candidate deliveries automatically within the existing research budget and show separate bounded search progress; no speculative enrollment or synthetic prices.

- Handle ProjectX Gateway replacement, subscription result 4, failed MarketHub upgrades and revocation with bounded reconnect/resubscribe, a per-provider-user connection gate and conditional token invalidation; preserve existing read-only Live authorization.

- Improve live relay recovery, stale-session guards and archive preview startup during provider backoff; exercise an actual local WebSocket HTTP 429 handshake and replacement/resubscription lifecycle.

- Add a read-only personal-device Practice eligibility check and mock-tested Practice order command/confirmation foundation. No server or browser order transmission is enabled yet.

- Recognize the user-verified PRAC-V2 Practice provider-name prefix in the read-only device check and fixture command eligibility; retain strict account identity checks and no broker order transmission.

- Share drawing tool selection, magnet strength and stay-in-drawing across all panes in Live and Virtual Trading; remember selected/last-used tools and magnet preferences in browser storage. Preserve symbol-scoped drawing geometry and existing layouts. TradeCanvas preview 22af237; library and RR browser regression checks cover pane switching, new panes, completion and re-opening.

- Update TradeCanvas preview to `f25e8cf` to include horizontal drawing price tags in main-axis collision avoidance, including the live price countdown; preserve drawing geometry.

- Preserve per-pane indicator legend expansion in the actual server-backed Live layout and Virtual practice-month carry paths, with authenticated persistence regression coverage. Previously the server removed the preference despite successful widget capture/restore.

- Reuse Virtual Trading P&L units and theme colors for conditional Live exit-order projections, preserving actual order identities and read-only controls. Unconfirmed bracket associations remain explicitly conditional.

- Add persistent compact daily-market strip and default latest indicator value labels; preserve crosshair history. No additional provider requests.

- Move the market daily-change group into the shared trading header, between Connections/Save & exit and the account summary. Match the account toolbar styling and keep one clickable item per displayed market. Remove the separate collapse control. Retain complete provider previous-close quotes through sparse updates within the verified regular session, reset eligibility at rollover, use current wall time for freshness, and show brief market-data waits as stale rather than clearing a still-valid percentage. Unknown session schedules retain the conservative quote-age check; disconnects and expired prices remain unavailable. No added API requests.

- Live daily market change now requires the provider's valid previous-close reference before displaying any percentage. The historical session closing candle may differ from the provider's daily reference, so it is no longer used as a provisional live value during REST startup, reconnect or rollover. REST-only mode shows a dash without a provider reference; replay keeps its revealed historical closing-candle calculation. No new requests or chart feed changes.

- Preserve each exact contract's provider previous-close reference and last actual streaming price observation across chart market-set changes and relay reconstruction. Existing market percentages remain visible through brief subscription restarts, retaining their original observation age; newly added markets wait for their own data. REST candle reloads and older events cannot refresh the saved observation. Retain existing expiry, rollover and disconnection checks. Simplify the market strip to symbol and percentage/dash without status or diagnostic tooltips.

- Sort the supplied Live/Virtual chart symbol catalogue alphabetically, without changing market selection or execution priority. TradeCanvas static-symbol favourites implementation is committed at `df6e3de` (fork PR #31); integration awaits a verified preview and exact dependency pin. Favourites are browser-local and keyed by displayed symbol in this candidate, not yet a rollover-aware or profile-synced preference.

- User-requested market favourites follow the root instrument (MGC across delivery months, distinct from GC) and are saved per authenticated profile in existing chart settings JSON. GET on opening the selector, per-key idempotent PUT merges concurrent edits and preserves unrelated chart preferences. Live and Virtual use the same root, including masked historical symbols, without changing exact contract selection or revealing hidden dates. TradeCanvas host-controlled favourites committed at `392fc7b`; RR host/API code is prepared, but the dependency remains pinned to the previous verified preview pending CI and package integration. No new database table or destructive migration. Browser-local favourites were not released in RR Metrics and are not imported across profiles.

- Integration candidate pins the built TradeCanvas preview `392fc7b` in package.json and all seven corresponding lockfile URLs. Preview build and publication succeeded; its merge commit tree is identical to the source commit. The host now requires the installed library's preference hook, checked in the package regression tests. Client rollover/HTTP-helper tests passed in an isolated harness; full CI and browser/profile acceptance remain pending. The previous library test run had a folded-pane price-axis assertion failure outside the symbol selector. Do not treat this candidate as a verified release before checking the current CI.

- User confirmed rollover-aware database favourites work on the server. TradeCanvas candidate `47144a5` adds a visual divider at the first ordinary symbol, only when favourites and ordinary results are both visible; it does not add a selectable listbox row. ATR keeps its latest plotted value first and adds a parenthesized historical reading while the crosshair is over older bars, even when indicator value labels on the axis are disabled. Confirmed drawing selection-toolbar and settings-dialog appearance edits remember changed fields for future drawings of that tool, using existing shared per-tool defaults and browser storage; existing unrelated drawings and text/geometry are not changed. Cross-device drawing defaults are not yet database-backed. Library preview/CI and RR package pin still need verification before deployment. Shared instructions revision `4d2c2fb`.

- Integration candidate pins TradeCanvas `47144a5` in manifest and lockfile. Preview compilation and publication succeeded; merge tree matches the source tree. Full library and RR Metrics CI still require checking before deployment.

- Drawing selection toolbar: one visible action owner (active chart) in shared grids; drag its grip into the unused top toolbar gap to dock. Shared floating/docked placement survives pane switching, layout changes and browser reopening using a device-local key; small viewports fall back to floating. Double-click grip restores default placement. No change to drawing synchronization or execution semantics. TradeCanvas preview `f256aad` built and published successfully (matching source tree), pinned in manifest/lockfile. Added Chromium coverage for active owner, docking, persisted placement and switching. CI pending.

- Refine drawing selection docking: vertically snap into the unused top toolbar gap, but permit horizontal dragging, clamped to the gap edges even when the pointer moves across existing buttons. Remember the relative horizontal position; older dock preferences default to centered. Drag vertically out to float, with floating placement kept below the top controls. User confirmed initial shared toolbar works. Pin published TradeCanvas preview `1439f47` (source and preview merge trees match). Added Chromium regression for sliding, edge constraints and saved fraction. CI pending; prior shared toolbar fixtures passed after test-only corrections. The pre-existing folded-pane formatting test remains unresolved.

- Practice execution first integration batch: direct personal-device exact-contract and account-wide snapshot validation; read-only device preflight extends existing identity check to orders and positions. Guarded browser-only authenticated command factory added, not yet connected to UI; synthetic transport tests only. Order actions still disabled, no server order route, no credentials stored, no auto-retry. Shared Live/Virtual interaction parity recorded in project instructions. Next acceptance: verify actual direct contract/account snapshot before wiring shared order ticket and reconciliation.

- Practice execution foundation: explicit acknowledgment reconciliation uses bounded direct order history and fresh exact-contract account snapshots. Unknown sends, partial fills, missing/contradictory evidence stay locked; cancel requires terminal evidence, close confirms flat state only. No production order controls enabled. Reuse shared Live/Virtual ticket in next batch after actual read-only device acceptance.

- Fix User Hub order normalization using the user-observed single-argument `data` envelope. Preserve bare events and strict validation, ignore envelope metadata, diagnose nested field failures, reject ambiguous representations. Existing direct order projection can now receive actual order events without waiting for REST. No provider writes, polling frequency changes or unverified position/trade payload assumptions. Actual latency acceptance pending.

- Live viewport persistence: fixed server sanitizer dropping hostReplayView on both save and read. Explicitly validate visual viewport fields, preserve per-pane zoom, offset and manual Y range. Save a latest-bar or historical timestamp anchor for time-aligned live charts so changing history prefix does not invalidate absolute offsets; wait for a missing historical anchor within existing bounded history loading, and let direct pane interaction cancel that pending restoration. No execution data persisted and Virtual viewport handling unchanged. User confirmed actual TSX order updates now instantaneous after data-envelope fix. Database and client anchor regression tests added; CI and server reconnect acceptance pending. Previously stripped views cannot be recovered.

- Horizontal Ray and Horizontal Line: separate plot price visibility (legacy showPrice) from axis visibility (showPriceOnAxis), preserving old enabled/disabled defaults and saved templates. Axis visibility now applies while selected too. The shared drawing coordinates dialog and native Live Go to Date dialog read current RR date/time preferences on open, using explicit numeric date formats and 12/24h clocks with canonical wall-clock conversion in the chart timezone. Auto date retains the browser's native locale date input. Explicitly formatted coordinates are editable text fields rather than OS-controlled native date/time fields; Go to retains its inline calendar. Shared Live/Virtual grid supplies the same host preferences. Published TradeCanvas preview `f7d06ac` (matching source/merge tree); regression coverage in fork and installed API test in RR. Prior viewport CI passed (821 passed, 1 skipped); new integration CI and actual visual acceptance pending. No execution changes.

- Practice execution preflight latency: after initial fixed-account Practice verification, parallelize four fresh read-only snapshot requests without relaxing eligibility, exact-delivery or freshness validation. Add sanitized direct-device check timings (authentication, account, fresh state). No provider mutations or increased request count, non-Practice stays read-only. User confirmed real-time TSX order projection acceptance; exact-contract open-state personal-device acceptance remains required before enabling shared order controls. Fixture concurrency tests added.


- Live Trading: share the Virtual order-entry ticket for direct-device Practice previews. Verified Practice and exact delivery only; explicit preview labels, no order transmission, no saved provider credentials. The extended read-only device check passed on MGCG7 on December 9. Actual execution remains gated.

- Live charts: display actual selected-account TopstepX executions using the shared Virtual Trading execution-marker settings. Completed round trips use canonical reconstruction; verified ungrouped fills are standalone markers. Initial coverage is the existing rolling 24-hour provider window, independent of the trade table page; no order actions or new provider requests.

- Live chart execution settings: Follow statistics replaces All trades in Live (Today / Month / Account); Last trade and Last X ignore the statistics scope. Chart evidence merges the selected physical account's stored canonical history with the existing recent provider window, deduplicating by provider trade ID. Virtual settings retain All trades. No extra provider calls.

- Live Practice: first explicitly confirmed direct-device market/limit/stop entry for verified Practice accounts. A durable browser-origin unresolved submission interlock prevents duplicate attempts after uncertain responses or session replacement. Explicit read-only verification, no broker order relay, no automatic retries, other accounts and management controls remain read-only. Actual provider acceptance pending.

- Live Practice: explicit confirmed cancellation, price modification, full position close when no working orders remain, and breakeven of a unique full-size opposite stop. Shared chart existing order drag/cancel/close and sidebar management wired for selected verified Practice contract only; no inferred bracket linkage.

- Practice native Auto OCO entry protection: optional stop and target ticks, direct complete working/suspended-order preflight, and explicit parent/child reconciliation. No emulated OCO or automatic provider setting changes.

- Practice: durable scoped recovery evidence and unique entry tags permit read-only verification of interrupted submissions after reload. No automatic replay; credentials/tokens are not stored.

- Practice mirror: complete v2 working and suspended order snapshots, explicit provider parent/link metadata, suspended/cancelling chart and list labels, and active-only management gates.

- Practice ticket: normal shared order controls replace the separate Auto OCO fields; same-side additions and explicit partial market reductions use exact position identity, total size cap and the durable confirmation/reconciliation path. Size changes while working orders remain are intentionally blocked pending native position protection verification.

- Practice cancellation reconciliation now permits explicitly linked provider-cancelled children only with matching terminal history and unchanged unrelated state. No child cancellation request is generated automatically.

- Practice submissions now attempt one automatic read-only reconciliation after acknowledgment; manual verification remains available for inconclusive responses. No mutation is retried.

- Practice: exact provider order-ID evidence for acknowledged submissions; bounded, complete delivery-filtered v2 lookup for lost entry acknowledgments. Read-only device check can report anonymized working/suspended order relationships to investigate native Position Brackets without changing account settings.

- Practice eligibility additionally requires the provider's documented simulated=true flag. Read-only reconciliation can proceed when the market feed is unavailable, provided the same selected account/contract and account readiness remain valid; mutation gates unchanged.

- Practice reconciliation recognizes exact ordinary-entry partial fills and verified cancellation/expiry of the remainder. Price changes to partly filled orders remain blocked; cancellation requires unchanged cumulative fills and net position. Native bracket partial-fill behavior remains unverified.

- Practice chart and order list show partial fill counts and disable price modification of a partially filled order; cancel remains available. Suppress full-order exit estimates for partially filled orders.

- Practice acceptance: inspect and copy redacted current-contract order evidence directly from the already-authenticated execution session, including while mutation interlock is locked. Refresh is read-only; no additional login, mutation or interlock release.

- Live position stream now projects validated explicit full position updates and exact zero-size closures immediately, with scoped REST reconciliation and bounded fallback. Working order rows distinguish likely full-size position SL/TP by red/green instead of buy/sell alone (presentation only, no assumed native linkage).

- Practice partial-close verification now records redacted mismatch details, consults bounded closing execution history when net side/quantity match but identity/average changes, and offers explicit two-read flat recovery only for acknowledged partial closes after external cleanup. No mutation retry or general unlock.

- Position stream diagnostics expose accepted and rejected position events separately. Partial-close fallback rechecks the unchanged net state after closing-trade evidence; direct transport fixture added.

- Practice verification clears the owned persistent marker before discarding the engine attempt; a storage failure preserves read-only retry. Current unresolved route/acknowledgment is displayed separately from previous successful verification details. Explicit flat recovery for an unresolved modification additionally requires exact terminal original-order evidence on both reads. Connect explains market readiness delay.

- Practice mutation failures retain bounded HTTP status, API code, boolean success and fixed provider message categories in the current durable record and copyable verification details. No raw error message, response, credentials or arbitrary provider text is stored or copied. Fail-closed behavior and no-retry rules unchanged.

- All Practice price-only edits (ordinary limit/stop, native bracket SL/TP, breakeven) omit size and unrelated price fields from the public Order/modify request. Fresh preflight and verification still enforce original quantity, position and unchanged unrelated orders. Actual native bracket acceptance remains pending.

- Practice authentication is read-only and no longer waits for a fresh quote or regular session; order preview, submission and management retain the existing market gate. Live side-panel prices use instrument tick precision without altering stored prices. Chart conditional exit estimates retain SL/TP details while the market stream is temporarily not connected if account state and exact contract remain available.

- Live Practice execution readiness uses current-cycle exact-contract WebSocket price observations (both provider timestamp and browser receipt within 15 seconds), account synchronization and existing schedule restriction, independent of initial candle-volume correction. Chart drag/management uses the same gate. Disconnect/reconnect/revocation clears observation; REST-only data cannot authorize trading. Paused ticket identifies the blocking condition.

- Added a deliberately separate, operator-confirmed one-contract Practice native protected-close acceptance test. Sends one documented full-close request, no cancellation/retry. Requires one position and exactly two full-size unfilled opposite exits account-wide, and verifies exact cancelled zero-fill original orders plus two fresh flat account snapshots. Ordinary close/resize remains blocked with working orders. Uncertain test outcome remains durably locked until verified or explicit external flat recovery.

- Practice native protected scale-out experiment: explicit two-to-one reduction, one documented partial close, exact original stop and target both resized with unchanged prices and identity, two matching fresh account reads, durable lock on mismatch. Ordinary protected sizing still unavailable.

- Practice native protected scale-in experiment: explicit one-to-two same-direction market entry with unique tag, exact fill and weighted average verification, original exits resized at unchanged prices, two fresh account snapshots, durable lock and terminal evidence for external flat recovery. No synthetic protection or retries.

- Integrated accepted one-to-two, two-to-one and one-to-zero protected Practice paths into normal market BUY/SELL, position close and chart close controls; removed temporary test buttons. Retained operator native-bracket confirmation and direct account-wide validation, exact reconciliation and durable recovery. Other protected quantities and bracket creation remain unavailable.

- Fix protected partial-close verification after adding at different prices: provider may change remaining average entry. Preserve exact position identity/side/quantity and both original exit IDs, sizes, prices, links and zero fills; accept changed average only after independent scoped closing trade history matches one non-bracket close, with a second identical complete snapshot. Existing durable recovery records remain compatible; no mutation replay.

- Practice trading can authenticate directly from the browser using the saved encrypted Topstep credential, authorized by a fresh RR Live administrator key AND existing trusted-browser proof on exact HTTPS same-origin requests. No server order relay or stored bearer reuse. Browser keeps only the device token in memory for same-provider scope changes; lock/disconnect/provider change clears it. No long-lived Topstep or RR key persisted by this flow.

- Unified Live browser unlock authorizes both monitoring and Practice execution: distinct 24-hour HttpOnly Secure SameSite trading grant issued only with explicit RR Live key on HTTPS, legacy read-only cookie alone denied permanent credential transfer. Selecting eligible Practice auto-binds device session; no second key prompt; retry/recovery controls remain. Provider and browser lock clear client session; grant expiry stops trading and prompts one new browser unlock.


- Practice order quantity ceiling now distinguishes exact supported standard micro deliveries (150) from the conservative 15-contract fallback. Applies consistently to the ticket, protected controls, command validation and recovery. These are technical ceilings, not account-specific permissions. Provider and program limits remain authoritative; no real-account execution enabled.

- Practice execution reports expandable elapsed preview, fresh-state, authorization, provider request/response and reconciliation timings. No extra provider requests or change to submission safety; not an exchange fill-latency measurement.

- Shared chart Trading Settings includes saved Practice order confirmation preferences (all enabled by default). Optional confirmation dialog can be bypassed by an explicit user action, with underlying preview, fresh-state confirmation, authorization and reconciliation unchanged. Native bracket attestation and potentially protective cancellation review remain mandatory; Virtual behaviour unchanged.

- Shared order panel and draft validation now respect the host quantity ceiling; Virtual retains its existing 100-contract cap, Practice micros can reach 150. Potentially protective cancellation discovered during the confirmation recheck requires a new review.

- Ordinary Practice actions with saved confirmation opt-out use one fresh state snapshot inside the submission interlock instead of preview plus repeated snapshot. Mandatory safety reviews, native bracket attestation, authorization, durable locking and reconciliation remain; latency details identify direct acknowledgment.

- Remember Live order quantity and type per underlying instrument, with profile-wide shared Live/Virtual quantity presets. Never restore an old Live price or order intent. Existing Virtual session checkpoint workflow retained, display presets may reach 150 without increasing simulator execution cap.

- Market price formatting derives decimals from provider tick size or recognized futures roots; GC/MGC show one decimal. Shared trading/history/review/journal displays and chart precision use market-aware formatting; underlying prices and currency amounts remain unchanged.

- Shared Trading Settings supports profile-persisted crosshair synchronization modes, gated on the TradeCanvas price-sync API. Defaults to time only; applies after saved layout restoration.

- Pin TradeCanvas preview 1e7475b with crosshair price synchronization; Settings offers Off, Time only, Time and price. Same-symbol absolute price mirroring works with separate viewport scales; mixed symbols remain time only. Focused core/grid tests passed; integrated Chromium verification pending.

- Virtual trades record optional original drawings by fill and exact market, with separate immutable storage and stage-aware review restoration. Old trades and unobserved decisions remain explicitly missing rather than using final layout. Delayed entries and scale-ins with a recorded earlier submission time have distinct submission and execution steps; the latter reveals the matching fill snapshot without leaking it into the earlier decision. Accepted pending Virtual entries also capture original submission drawings by exact order ID, persist them across saves, and restore them separately from fill observations, even without a strategy for V3 and legacy initial entries.

- Live Practice entry drawing evidence foundation: bounded original browser observations for acknowledged RR-originated entries, saved independently of execution and matched on demand to exact imported nonvoid order legs. Full Live review UI is not yet enabled.

- Live imported history now opens a read-only decision review using exact-delivery local archived candles and original RR entry drawing observations, with later executions and forming candles excluded. Live notes and strategy review are not yet implemented.

- Live review notes, completion and retrospective strategy answers use revision-checked local storage tied to exact canonical execution identity. Corrected trades preserve previous reviews separately.

- RR Practice entry and scale-in submissions now record optional original advisory strategy answers independently of chart drawings, matched to canonical provider executions and shown separately from retrospective review.

- Added append-only Practice management and exit-condition observations anchored to a fresh exact open execution prefix, with chronological review stages and conservative rejection of stale/corrected identities. No automatic exit-order attribution.

- Pin verified TradeCanvas preview 7861af1. Matching-symbol crosshair time and price are clipped independently; ATR and other price-unit legend/Data Window values use the instrument's precision without rounding calculations or changing RSI/volume formatting. Folded indicator panes no longer reserve axis width for hidden labels. All library CI/test workflows passed; RR integration CI pending.

- Live Practice pending-order Edit supports explicit quantity amendments for a single unfilled unlinked entry in a flat account; retains price-only protection modification behavior. Always confirm size amendments and verify exact provider outcome. CI and Practice acceptance pending.

### Practice chart trading menu (December 10)

Live Practice now supplies the existing shared chart context menu with guarded market, limit and stop entries, quantity presets, position close/breakeven and working order edit/cancel/quantity actions. The chart menu rechecks exact account, delivery and unchanged working book, and validates pending prices against the latest mark. Direct drag and edit compare the displayed original price and size with the fresh provider snapshot. Quantity amendments retain mandatory confirmation and account-wide flat/single unlinked entry eligibility. Read-only accounts remain locked; the existing instrument symbol search is retained. Clicking the order quantity tag itself is not implemented by this batch; right-click Change contracts and Custom quantity are available. No provider writes or deployment.

### Native TradeCanvas working-order quantity control (December 10)

The pinned fork preview adds a per-order `quantityEditable` opt-in and `orderQuantityClick` host UI event. In RR Live Practice, only an exact-scope eligible unfilled entry gets that control; the click opens a quantity-only editor with saved presets/custom input. Price stays unchanged. The existing review and mandatory explicit confirmation send and reconcile any size change. Price dragging and cancel remain independent. Virtual and non-Practice orders retain existing behavior. Preview, CI and practical acceptance are required before deployment.

### Live Practice streamlined quantity and existing protection controls (December 10)

Owner confirmed chart quantity editing works and requested fewer dialogs. The existing saved Modify order confirmation preference now governs ordinary working-entry quantity amendments as well as price changes. Opt-out uses the guarded direct path; exact old quantity/price, flat account, one unfilled unlinked order, authorization, durable marker, one provider send and read-only reconciliation remain mandatory. Native quantity editor preset clicks apply immediately (one optional confirmation); custom quantity uses Apply. No changes to the default-on preferences. Existing full-size opposite-side stop/target projections have named Edit/Move here/Cancel chart menu actions, validate price side against the latest mark, and preserve normal chart dragging. Cancel with exposure or linkage still requires explicit safety confirmation. The public ProjectX API documents existing-order modify/cancel but no post-entry native bracket attachment, so no synthetic protection is created. No provider calls or deployment.

### Practice execution responsiveness (December 10)

Overlap the independent post-ack evidence and complete fresh book reads for ordinary flat pending-entry actions, with exact matching, ordered fallback for unusual outcomes, and unchanged mutation/lock boundaries. Add read-only User Hub versus direct preflight comparison and a sanitized Copy order timings button. Streaming projections remain advisory for execution. No new authentication, provider subscriptions or automatic order submissions.

### Experimental Practice fast preflight (December 10)

Temporary explicit Practice ticket opt-in reuses only recent complete direct REST anchors when synchronous live User Hub book and health agree. Flat entries and ordinary single unlinked, unfilled order amendments/cancellation only. Exact account/contract, previous order facts, age, stream generation, health and per-action authorization checked before the same durable single-send path; automatic REST fallback on mismatch. Existing full reconciliation remains mandatory. Experimental, not a gap-free stream guarantee. No actual deployment/provider orders.

### Quiet WebSocket-first Practice workflow

Enable existing anchored fast path by default, with opt-out under latency diagnostics. Normal acknowledged submissions hand off to quiet bounded read-only reconciliation; do not show routine success/verification text or clear previous diagnostics while a new action runs. Slow or unresolved verification, rejection, expiry and terminal partial fills remain actionable. The existing durable single-attempt guard still protects subsequent sends; concurrent unresolved mutations remain deferred. Copy report now records actual preflight source, fallback and verification outcome. No broker calls/deployment by development agent.

User Hub account/order/position events now wake the browser relay immediately, with short burst coalescing, while idle checks and heartbeat remain unchanged.

The ordinary Practice fast path can reuse a fresh complete background REST account snapshot that matches the current WebSocket book and an independently device-verified exact contract. Strict eligibility, freshness and account-event barriers retain automatic REST fallback without extra provider requests.

### Multi-attempt execution foundation

Durable Practice recovery storage uses a bounded version-3 attempt ledger at the existing key, with per-entry identity and revision, backward-compatible v2 adoption and fail-closed handling of corruption. Single-attempt submission/recovery remains enforced until exact WebSocket event receipts and multi-attempt reconciliation/recovery are implemented. No provider action or deployment.

Retain exact raw normalized User Hub order receipts apart from inherited projection fields and compare them against a pre-send stream watermark. Advisory timing report observes whether the action's explicit order event is complete at acknowledgment and REST verification. No execution decision changed.

### Dependent Practice pending-order chains

Ordinary single unfilled pending order actions can now continue after exact provider event proof, while a prior read-only verification is in flight. Atomic revisioned recovery chain and single mutation lock persist each action. Coalesced final-head reconciliation validates the full account state; older reads cannot release newer attempts. Recovery adopts the complete chain, never replays. Scope remains bounded same-order, flat, unlinked Practice modifications/cancellation with confirmations disabled; no independent-account or position/protection concurrency. User acceptance and CI pending.

Native Practice trailing-stop entry and distance amendment use provider type 5, absolute initial level at send and separately verified returned distance. Explicit confirmation and current price guard; no client-side trailing simulation, no guessed chart line, no synthetic protective order. Existing native trailing orders are listed with distance and can be reviewed for cancellation. Practice only; live validation pending.

Working orders: remove list Edit buttons, retain cancellation and chart-based order editing, wrap names and price/distance details without pushing cancellation outside the sidebar.

Native Auto OCO entry groundwork: strict flat-account tick-based fixed/trailing SL + limit TP, explicit parent/child reconciliation; separate from existing Position Bracket behavior. No account-setting changes or independent synthetic exits.

Expose explicit optional native Auto OCO bracket draft in Practice trading panel/chart menu (market, limit, stop; fixed/trailing SL plus limit TP). Owner must confirm account mode; existing Position Brackets and ordinary entries remain unchanged. Revalidate pending entry side at send and report unresolved protection.

Native trailing child amendments use explicit shared-parent position/target proof and guarded price-only mutation; linked cancellations and suspended children reconcile through exact evidence. Parent drag disabled when children are present. No position-bracket conversion or Auto OCO scale/flatten assumption.

- V3 Virtual Trading dynamic position bracket candidate: quantity-tag press/number/drag, split/merge exits, farthest-opposite-first protective fills, and persisted allocation. Requires both SL and TP; no native Live provider changes. See Virtual Trading roadmap.

- Practice read-only native OCO group feasibility inspector: exact filled-parent and sibling evidence, stable session-local aliases and previous-sample comparison of up to three one-contract fixed OCO groups. No new mutation permissions or Live Dynamic Brackets support.

- Explicit Practice-only native OCO close experiment: dedicated one-contract partial close or full close of a bounded verified native group book, mandatory review, durable reconciliation of original children and remaining coverage, independent closing-trade evidence for partial close. Provider API behavior not yet accepted; no Live Dynamic Brackets support.

- Disabled new dedicated partial-close experiments for native per-entry OCO groups after Practice demonstrated excess working exits; retained previous attempt reconciliation and verified-flat recovery, and the separately gated full-close experiment.

- Retire native per-entry dedicated full-close experiment following provider acceptance failure (four residual orders when flat). Add bounded Practice-only native target exit experiment with explicit reviewed limit, one price-only amendment, exact terminal pair and unchanged surviving group verification; no automatic order retry, no Live enablement.

- Extend redacted native target reconciliation diagnostics to distinguish reported terminal limit, original limit and execution price using relative ticks and explicit identity/protection checks. No relaxation of mutation or reconciliation gates.

- Practice native target reconciliation recognizes the observed terminal limitPrice = filledPrice representation only for an exact fully filled TP respecting the reviewed limit, with valid tick-aligned prices, distinct original target and all existing native pair/coverage checks intact.

- Add separately reviewed Practice-only single native OCO unit entry from flat or complete same-side native group book (maximum three groups), with durable exact parent/new pair and unchanged prior protection verification. No automated batching or Live enablement.

- Correct native Auto OCO API bracket tick offsets to signed entry-relative distances while preserving positive UI input and historical unsigned recovery records.

- Show read-only combined native OCO unit chart labels at equal tick prices for a complete matching Practice book; individual orders remain in the sidebar. No synthetic order ID can authorize a chart action. Fix signed-offset mock broker regression fixtures.

- Recognize the observed intermediate terminal target limit only when tick-aligned, improved from the requested limit, satisfied by the fill, and strictly before the old target; preserve exact native pair and surviving book verification.

- Add guarded single-contract native OCO chart split/drag experiment, using existing gesture and exact whole-book verification; reject coordinated multi-amendment plans before sending.

- Improve native single-level merge drag with a two-tick same-side magnet and explicit preflight reasons; preserve all exact native verification rules. Fix locked aggregate boolean regression.

- Replace independent post-drop tick magnet with shared TradeCanvas exact merge preview, combined quantity and host veto using Virtual allocation and Practice native single-amendment validators.

- Use a symmetric two-market-tick merge magnet for Virtual and Practice, independent of zoom, with temporary overlap of the moving label and ordinary collision layout after release.

- Experiment: quantize opted-in order dragging to valid market ticks and merge only at the same tick; retain floating overlap and host veto, no extra magnet.

- Add Practice-only bounded sequential native price amendment planner for multi-unit chart drags and rank crossings; each intermediate preserves inverse-rank pairing and all native links, with exact durable per-step verification under one browser lock. Exact tick accepted.


- Native Practice multi-amendment moves reuse the original reviewed or previous independently verified snapshot as a comparison baseline, removing redundant repeat previews. Each native amendment retains fresh direct account/parent preflight and exact post-send verification; rate-limit or unknown results stop the batch without automatic replay. Provider rate-limit resolution remains unverified.


- Native Practice price amendments use a bounded exact-contract order query to retrieve complete parent/child evidence in fewer requests when timestamps and identities permit; existing exact matching and stable snapshots remain. Add copyable direct API request counts for rate-limit diagnosis. No change to mutation permission or recovery guarantees; provider behavior needs acceptance.


- Practice native price-only confirmation rechecks filled parents before a fresh matching complete book; successful first verification compares two independent complete working books without duplicating their exact child evidence via another query. Unknown or terminal results retain exact read-only recovery and the durable submission lock.


- Share observed non-history ProjectX API traffic counts and provider cooldown across server account monitoring, journal imports, chart metadata and authorized direct Practice device reports. Automatic imports/archive collection defer during active trading; mirror retains higher priority. Diagnostic copy includes source/route counts. Best-effort reporting is not a global provider quota guarantee; history keeps its independent budget.


- Native fixed OCO price-only moves may reuse an exact recent direct book corroborated by a healthy unchanged User Hub, with fresh parent verification and pre-send authorization. An exact raw post-send event plus a complete matching REST book can replace a redundant second REST book; missing or inconsistent evidence uses the conservative existing REST path. No stream-only reconciliation or additional execution permissions.


- Reuse a recent full native direct book only as a comparison starting point, and avoid repeated account/contract metadata calls in the immediately following read-only whole-book comparison. Initial and pre-send eligibility, exact native parent checks, verified post-send order/position state and historical recovery remain guarded.


- Check observed API capacity before a confirmed multi-amendment native move, allowing conservative room for REST fallback. A known cooldown or insufficient observed capacity stops before any mutation and leaves the gesture single-use. Read-only recovery and single-order management are not restricted by this admission check.


- Native Practice price-only movement uses recent exact book planning, reuses short-lived filled-parent evidence for unchanged topology, and verifies exact successful amendments with one complete fresh provider book. Saved Modify confirmation preference now applies to these bounded native moves; other native review requirements and unresolved-outcome recovery remain unchanged. Shared observed capacity reflects the cheaper fallback.


- Virtual Trading now uses RR's normal sidebar-aware page layout. Switching pages pauses the historical clock and keeps the current workspace mounted; return without reloading the session, charts, open positions or working orders. Save & exit and explicit fullscreen remain available. Timed checkpoint capture resumes when the workspace is visible.
- Fix native confirmation lookup for an absent ticket and align two older assertions with the newly approved Modify confirmation preference; prior normal-path CI had failed on these three tests, not the request-count fixtures.


- Add isolated Settings → File imports development mode, shared CSV validation/staging and local browser folder polling, TSX Trades and Orders adapters, separate reconstructed summaries with explicit account mapping and configurable costs. All test data stays in the tab; no production journal or API writes. Generic mappings and production reconciliation remain pending.

- Mobile Live: the compact chart toolbar now has a Price notifications bell (same chart notifications as desktop); the market symbol opens the existing market selector directly. The Live settings gear contains a Chart options / Hide chart options toggle for the full native chart toolbar. Desktop and non-Live toolbar access remain intact. Mobile notification timeframe favourites follow the phone chart preferences.

- Manual chart price notification market picker: show the exact delivery ticker with a friendly name for the six supported Live market roots (e.g. MGCZ6 · Micro Gold, MNQH27 · Micro Nasdaq). Unknown roots retain their ticker and distinct provider name. Exact source and contract selection, alert names and monitoring are unchanged.

### 2026-12-14 — Compact Sessions labels
- On a price plot up to 480 CSS px wide, the Sessions indicator can use the space beside the genuinely folded indicator legend, rather than reserving its full height across the entire plot. Labels that would overlap the toggle stay below it; expanded legends, wide charts, session time calculations, and drawing clearance are unchanged. TradeCanvas preview `b295a8a` exposes the measured folded toggle; regression tests cover expanded, folded, overlapping, absent and wide states. Physical phone acceptance pending.

- Added a real Live-workspace Chromium regression using a deterministic Sessions label and the native indicator toggle on desktop and phone. Capture actual Canvas text coordinates and screenshots for expand/fold/re-expand. Initial RR CI started before the exact preview packages were published and stopped at HTTP 404; the library preview has since published successfully. Release remains gated on fresh CI.

### 2026-12-14 — Shared native timeframe favourites on phone
- Fix divergence between the compact quick picker, hold-to-edit dialog, full native timeframe menu and mobile chart notification picker. All read the actual widget's native favourites; compact edits update native stars, and native changes appear on reopening the compact picker. Existing native pins are authoritative; obsolete mobile timeframe preferences are discarded without losing drawing favourites or the last tool. Device-local scope unchanged; cross-device sync not introduced. Unsupported intervals are filtered. Exact TradeCanvas preview `8dde778`; regression reproduces the reported six native pins with a stale four-pin mobile preference and exercises edits in both directions. Physical phone acceptance pending.

### 2026-12-14 — Timeframe picker initial focus
- Owner's iPhone showed the first timeframe with the native dialog focus ring while another timeframe was selected. Focus the selected enabled timeframe when opening the shared quick picker, preserving native keyboard navigation, selection semantics and focus restoration. No interval, favourites or trading changes. Phone Chromium regression checks non-first selected interval and keyboard navigation; physical iPhone acceptance pending.

### 2026-12-14 — Mobile Live account selector alignment
- Owner's iPhone showed the native account select visually shorter than its 44px connection/settings neighbours despite min-height. Keep the native select interaction, suppress native decoration, paint the shared theme border/background and add a pointer-transparent chevron. All three controls use 44px portrait / 40px landscape geometry without increasing header height. Desktop and replay selectors unchanged. Browser regression measures actual control edges, height, border, radius, background and appearance in both orientations; physical iPhone acceptance pending. Shared revision 17778fe.

### 2026-12-14 — Deliberate mobile drawing movement
- Enable TradeCanvas touchDrawingHold in mobile Live/Virtual chart workspaces. A quick swipe from a drawing pans instead of moving it; hold 500ms then drag to move/resize, tap to select, stationary hold and release for the context menu. Pinch and cancellation before activation never grab the drawing. Mouse, new drawing tools, eraser, trading line priority and order submission unchanged. Exact preview d98fdf0. Core touch tests and real mobile workspace Chromium gesture regression added; physical iPhone acceptance pending. Shared revision 17778fe.

- Initial CI exposed an unrealistic touch manager mock that consumed movement without an active press, a stale generated feature catalog, and the browser fixture's always-empty shared drawing response (discarded the test drawing). Corrected mock drag state and generated catalog in TradeCanvas 6a646c2, suppressed sub-slop jitter after activation, and made the RR mock drawing book revision-aware. Browser regression now requires persistence before the swipe and after the held move. Release gate remains full CI on the exact new pin.

### 2026-12-15 — Native OCO chart exit experiment
- Owner clarified ordinary TP drag across market must be an intended exit, not a blocked reposition. Practice-only one-unit target drag now opens existing native target review with dragged limit prefilled; exact fresh book/member and farthest-stop pairing required, existing mandatory confirmation and terminal reconciliation retained. Multi-unit/rank-changing exits and market-crossing SL not enabled; normal release still gated by actual chart acceptance. No backend order execution or widened account scope. See DYNAMIC-OCO-ACCEPTANCE E-CHART.

### 2026-12-15 — Mobile resume: local journal scope and market continuity
- Owner repeatedly sees journal-history refresh failed and missing MGC minutes after resume, even once the warning clears. Local-only statistics/history/chart-execution endpoints incorrectly require the provider mirror account observation to be under 120 seconds old, while the phone starts those reads concurrently with account refresh. Remove that age dependency only for those three read-only local endpoints; require existing owner/connection/device checks, previously observed monitored account, and current configured monitoring scope. Retain same-account execution markers while refreshing. Unknown scope after server restart still requires initial account discovery. No provider request, order authorization or live mutation change. Exact on-device HTTP error not captured; verify the actual symptom after deployment.
- **RESUME-01 remains open**: server owns shared Market Hub but currently relays and discards batches; minute OHLCV is assembled in client liveStreamingCharts.js. Browser suspension or relay removal loses continuity unless provider history fills it. Archive collector handles enrolled deliveries in delayed completed-minute windows, not a live forming candle cache. A browser resume only restarts account mirror/local history reads; it does not explicitly repair chart continuity. See LIVE-RESUME-CONTINUITY.md. Do not count local warning correction as a candle-gap fix.

- Live chart resume: bounded server-owned observed minute cache and sequenced recovery; optional read-only background exact-market subscription in Connections. Missing or unverified coverage falls back to provider history; cached prices never authorize orders.

- Supersede manual background chart data selection with automatic exact chart-view demand. Existing revocable Live leases survive transport suspension for a bounded two-hour grace, combine across devices, and release on explicit stop, replacement, revocation or expiry. No separate user settings, background authentication or additional execution authority.

- Live connection intent survives iOS page recreation after verified passkey authorization; manual disconnect/lock clears device-local intent. Automatic network recovery and local stored-token verification; old-token renewal races do not falsely revoke a new session. Existing authentication and order safety gates unchanged.

- Live partial recovery (RESUME-03): retry failed local access checks independently of provider pause; resume affected reads on recovery. New shared account observations can restore read-only P/L while risk/execution verification remains paused. Retry demanded intraday older-history pages after transient failure, respecting server cooldown.

- Live warm chart first milestone (RESUME-04): 24-hour authorized detached lease and observed-minute retention; negotiated snapshots, efficient affected-minute patches and bounded local REST-prefix reuse. Fresh browsers can join server-owned continuity without a redundant history read when coverage is established. Persistent seven-day observations and restart/overnight gap recovery remain separate work.

- Live recent history: persist seven-day native chart prefixes and completed observed minute evidence separately in the existing history SQLite database. Repair bounded missing native windows after interruptions/restart under existing authorization, share the background history budget, and periodically seal coverage; never infer missing bars or restore a cached trade price as live.

- Live account continuity first batch: the server retains authorized read-only account demand, schedules shared REST snapshots independently of clients, retains the already-connected User Hub and delivers warm scoped account/history data locally. Existing direct device authorization, independent fast preflight and provider limits remain binding.

- Persist revocable read-only account monitoring demand for the existing passkey session and automatically rebuild the shared account source after server restart or User Hub interruption without provider login, respecting the original session expiry, scope and cooldowns.

- Live account synchronization notices use the existing chart status bar before market status, with compact mobile text and accessible details. The fallback warning remains visible before the chart is ready; trading gates and actionable connection errors are unchanged. Routine foreground verification no longer inserts a row above a ready chart.

- Compact Live session bar: colored clock and opposing-arrow SVGs with minute countdowns, separate from the existing native connection status. Provider-specific schedule adapters display an extra indicator only when states or upcoming boundaries differ; identical closed sessions omit duplicate information. Full regular-session details use shared display preferences on hover/tap. No execution or calendar-policy changes.

- Silent successful Topstep automatic imports; local-only journal status observer and stream revision. First conservative WebSocket-first append path reuses journal reconstruction, preserves prior trades, retains independent REST verification, and falls back on ambiguous or CSV-linked histories.

- Keep Live history/account notices and exchange/provider countdowns in one ordered status-bar portal. Newly mounted notices stay to the left rather than shifting the countdowns. Browser checks cover ordering and desktop position stability.

- Pin TradeCanvas preview `b2ce1a9` for Economic News folders, highest-impact grouped colour and visible future release slots. Exact preview publication verified in TradeCanvas run 49591877733; RR Metrics regression and browser checks gate release.

- Recover shared chart drawing reads automatically after transient suspension/network errors; clear scanner status read warnings on successful refresh without clearing mutation failures. Preserve draft conflicts and explicit write retry. See RESUME-05 in LIVE-RESUME-CONTINUITY.md.

### 2026-12-15 · Mobile foreground recovery

Bound Live read and relay stalls, recover ordinary outages without manual stream reconnection, preserve layout during retries and expose sanitized recovery timing. See [acceptance matrix](MOBILE-RECOVERY.md).

- Mobile recovery also protects display preferences, local journal reads and saved ticket settings. A failed ticket read keeps entry paused while recovering the saved quantity and type. Existing device and provider gates remain required.

- Detect half-open server market sockets with a control ping only after sustained inbound silence. Quiet healthy sockets remain subscribed. See MOBILE-RECOVERY.md for fixture timings and remaining physical checks.

- Correct native fixed bracket price labels (only actual trailing orders show a trail distance), and distinguish a recovery record's last observed protection count from current broker state. See UI-01/UI-03 and the E-CHART checkpoint in DYNAMIC-OCO-ACCEPTANCE.md.

- Practice chart TP crossing now expresses an exit intent independent of drag distance; derive a bounded execution limit for explicit confirmation without sending the raw drop price. See E-CHART-02. No wider trading permissions.

- Remove both chart-specific TP-crossing confirmation dialogs per owner instruction; the explicit one-contract Practice chart drop uses the existing exact-ticket guarded submission and reconciliation. Manual diagnostic review and unrelated confirmation preferences remain unchanged.

- Extend bounded read-only verification of an acknowledged still-working native TP when exact original protection is intact; keep the durable interlock and terminal checks, stop on discrepancy or throttling. See E-CHART-04.

- Use fresh account mirror evidence of a late native TP reduction to wake the existing read-only exact verifier once per unresolved attempt. Record verified short chart reduction and remaining latency issue in E-CHART-05.

- Native TP exits reuse bounded historical parent proof and exact comparison reads; use complete bulk child evidence when available, tolerate known read-only amendment propagation, expose gesture/late verification timing and collapse verbose target diagnostics. E-CHART-06.

- Native TP verification can wake on matching mirror transition while waiting, retain sanitized read-failure reasons and specific stream completeness reasons, and perform owned read-only reconciliation through transient stale mirror state. E-CHART-07.

- Add Tools > Trading Diagnostics: bounded document-local event recorder, pre-history, start/stop, copy/save, execution, direct provider HTTP timing, account stream, verification and lifecycle trace. No additional provider calls or raw payloads.

- Use exact post-send terminal native TP/sibling User Hub receipts as an additional bounded read-only wake even when the managed display is stale; add sanitized rejection and stream completeness reasons to unified trace. E-CHART-09.

- G1: integrate one-contract native fixed OCO market entry and same-side add into normal Practice ticket and chart menus; save distances per instrument, keep Auto OCO attestation scope-local and existing guarded review. Extend rejection price-field diagnostics. E-CHART-10.

- G1-UX: skip repeat normal native entry modal, recognize exact unpriced suspended native child lifecycle, reuse guarded entry context for fresh book recheck, bulk prior child evidence, add bounded explicit native close-one control. Full one-click native flatten pending.

- Replace close-one UI with guarded bounded native Close position gesture: independently verify each pair before another exit; stop and report partial progress on uncertainty. No automated resume.

- G1-UX2: strict wrapped trade normalization, safe managed-account fault diagnostics, and one read-only recheck for delayed native close receipts; preserve whole-book safeguards and bounded readiness wait between verified steps.

- G1-UX3: accept healthy stream synchronization evidence; keep the original native close gesture alive for a bounded terminal pair receipt and one read-only authoritative recheck, with no resubmission or extra provider polling while waiting.

- Live settings gear on mobile and desktop now exposes the same Trading Diagnostics start/stop/copy/save panel in-place; red recording dot on the gear, no change to recorder scope, provider traffic or trading behavior.

- Development infrastructure: parallelize existing CI browser groups; add focused trading regression command and local-only trace timing summarizer; replay delayed exact terminal pair receipts with the actual wake predicate. Full release gate unchanged.

- G1-UX5: reuse the verified native close baseline for exact parent and fresh complete book confirmation, recalculate the same bounded whole-close limit once after authorization and before durable send, and record the requested and previous limits with last-price provenance. Fixed explicit target prices and all terminal safety checks retained. Bid/ask not yet available through the relay. Practice acceptance pending.

- Preserve valid same-message ProjectX best bid/ask through existing shared market relay; use independent fresh executable-side observation for whole-close final calculation when available, otherwise existing last-price path, with diagnostic provenance. No new market connection or REST calls, no widening of limit offset or changes to explicit chart moves.

- Native TP chart drag reuses the reviewed book for exact parent checks with one fresh complete confirmation book. Preserve fixed price and terminal verification. Consolidate target lock feedback and add scoped verification failures, link-field diagnostics and offline per-drag price/timing evidence. See E-CHART-11.

- Explicit native cross-market TP chart releases send the exact selected tick-aligned drop instead of deriving a ten-tick target. No automatic-close offset restriction on this manually selected price; fresh identity/authorization and independent verification retained. Automatic whole-close pricing and other native move topology safeguards unchanged. Practice acceptance pending.

- Practice native fixed Auto OCO TP/SL distances no longer have RR's 1000-tick ceiling; provider acceptance and exact child verification remain mandatory. Saved preferences preserve the same distances. Trailing stop and automatic close bounds unchanged.

- Experimental Practice MGC compact native brackets: verified distant legs compacted on chart with TP/SL position handles; provider orders remain visible in account details. Existing native add, reviewed one-unit reduction and close paths retained.

- Trading Diagnostics: pasteable guided Practice scenarios (version 1 JSON), recording and evidence matching with per-step timing and compact result export. No automated provider orders; independent account/cleanup checks and existing trading guards retained. Experimental and pending physical acceptance.

- Automated Practice test runner (experimental): one reviewed local run of a pasteable bounded market or ordinary limit lifecycle, with existing device authorization and reconciliation, live per-step progress and compact result export. No native OCO close automation; Practice acceptance pending.

- Extend automated Practice scenarios with native fixed Auto OCO unit entry, rank-preserving target/stop amendment and existing verified single-unit TP exit. Add detailed timings and request counts; retire the redundant guided editor from Trading Diagnostics. Direct native market close remains disabled. Native runner acceptance pending.

- Native automated test verification: retain acknowledgment and stopped-step diagnostics; bounded read-only follow-up after an unresolved TP amendment, including exact protected working-book observation of a small favorable provider reprice. No mutation retry or relaxed terminal proof.

- Native OCO Practice performance candidate: reuse fresh preview metadata for native unit entry comparison, overlap first acknowledged entry/TP-exit evidence and whole-account read; retain full fresh confirmation and independent terminal verification. No runtime performance claim before owner comparison.

- Practice automated tests now retain the last reviewed scenario and compact report in authenticated user preferences; exact late native exit verification can annotate the stopped result without rerunning. Recognize validated provider-repriced working exits in normal read-only observation. No new trading routes.

- An unresolved, exactly protected native TP exit retains a bounded one-minute diagnostic capture tail, ending early on exact late verification or manual Stop. Original stopped result remains distinct from any late completion.


### Native Practice chart/ticket parity (2026-12-17)
The active complete one/two-unit Micro Gold native OCO chart exposes the normal position close X and supported Market context menu, using the existing coordinated guarded close/reduction path. Opposite two-unit Market in the normal ticket no longer inherits the one-unit *entry* restriction. Aggregated protection lines retain native move behavior, not individual cancel or generic edits. Existing provider verification, authorization and recovery unchanged. See E-CHART-12.

### Automated Practice test suites (2026-12-18)

- The Automated Practice test panel also accepts an `rr-practice-suite-v1` suite: 2–6 reviewed scenarios of one mode, run in order with one Run once, stopping at the first that does not pass. Each scenario uses the unchanged single-scenario runner and safeguards; no new operation, retry, skip, resume or cleanup. A filled trailing bracket may only be last. The saved last test (owner preference) accepts a suite source up to 24,000 characters and a strictly whitelisted suite result; a single scenario keeps its 8,000-character limit. See `docs/ORDER-LIFECYCLE-ACCEPTANCE.md`.

### Strict distances for triggered stop entries (2026-12-21)

- `bracketStopTrigger` now verifies, by owner approval from ORDER-09 evidence:
  - TP exactly at the fill ± target ticks.
  - Fixed SL exactly at the fill ∓ stop ticks.
  - Trailing SL with the signed requested distance, and a live level between the fill and at most 3 ticks beyond the requested distance.
- Anything else stops with `trigger-distance-mismatch` and records its evidence.

### Fix: learning-mode flat check waits for the account to refresh (2026-12-21)

- The check now also requires two flat passes about 3 s apart, because a late account refresh 0.6 s after a passed check refused the next order (nothing was sent). After the owner closed orders in TopstepX, RR's Live account was briefly not ready (managed revision), and Continue refused without reading. The read-only flat check now retries about once a second for up to 20 s, sending nothing, and still stops for good if the account is not flat. The pause message now names a stop order that did not trigger and is still working.

### Triggered native stop entry scenario (2026-12-21)

- New Practice discovery scenario `bracketStopTrigger` (ORDER-09): one native stop entry 3–20 ticks from the market with fixed or trailing SL and TP. RR verifies the pending bracket like ORDER-06, then only reads the account (about once a second, up to 5–40 s) until it triggers. It records tick-only facts: slippage, and where the children sit relative to the fill and to the trigger price. It passes when the position is protected by both children of that parent. Distances are recorded, not judged. No retry, cancel or cleanup; the open position or the untriggered order is the owner's to close. Allowed in suites and learning mode. The saved-scenario server whitelist was extended for it.

### Fix: suites could not send orders (2026-12-21)

- A suite run (including learning mode) refused every order before sending: the ticket's authorization asks the running test whether it may still send, and the suite object had no such check, so authorization failed with nothing sent (owner run 2026-12-21: both ORDER-07 scenarios stopped at submission, no orders in TopstepX). The suite now answers for the scenario that is running and refuses between scenarios, while paused and after a stop. A real-engine regression test wires authorization exactly like the ticket. Unrecognised preview/submission refusals are now reported as `preview-unclassified` / `submission-unclassified` instead of a blank reason.

### Developer tools toggle and debug cleanup (2026-12-18)

- Settings → Preferences → **Show developer tools** (saved per user with the display preferences, default off; older saved preferences read as off). When off, RR hides the Automated Practice test panel (unless a test is running), the Compact position brackets experiment (unless it is on), Inspect provider order evidence, Order latency details, the Live connection Diagnostics section, the Practice device check and Settings' Analyze stored trades. Trading Diagnostics stays in the Live settings menu.
- Removed (owner decision): the manual Native OCO unit entry and target exit experiments, the SSE/WebSocket Communication test, the unmounted guided scenario recorder and unused Live connection probes, User Hub diagnostics and the daily session comparison. Order engine, relay and probe server routes are unchanged.

### Automated Practice learning mode (2026-12-18)

- Suites accept `"learning": true`: after a stopped scenario RR sends nothing and pauses; the owner closes everything in TopstepX and presses Continue; RR verifies read-only (ordinary verification read or existing flat recovery) that the account is flat and order-free before the next scenario, else stops. RR never cleans up itself. Findings stay findings (`finished` status, `learning` counts); at most 3 pauses of 10 minutes each. One diagnostics recording now spans a whole suite. Saved suite preference validation accepts the learning fields.

### Automated Practice pending-order coverage (2026-12-18)
Reviewed finite JSON scenarios now cover ordinary Stop Market price moves, size-only 1→2→1 limit/stop amendments, and standalone trailing entry placement/distance amendment/cancellation. Show the planned size transitions, observed pending quantity, and expected/observed trailing distance. No provider activation, retry, cleanup or production order-flow change. See [order lifecycle acceptance](ORDER-LIFECYCLE-ACCEPTANCE.md); provider evidence remains a separate gate.

- The same reviewed runner also supports an unfilled, one-contract native Limit or Stop Market bracket parent (fixed or trailing SL); verifies two suspended children, cancels only the parent and demands exact child terminal cancellation before completion. Unexpected activation stops the run; live activation is not accepted by this test.

- Standalone unfilled trailing entry amendment/cancellation uses exact stable order facts instead of requiring the provider-owned moving trigger and update timestamp to remain stationary during confirmation. The exception is confined to one unlinked order and a flat account; distance, quantity, identity, exposure, status, link and market guards remain intact. Automated diagnostic results preserve fixed local review-failure categories.

## ORDER-06: the pre-send bracket price guard now allows a bounded through-the-market limit (native unit entry only)

First ORDER-06 run stopped at submission with no provider request. `bracketEntryPriceValid` only accepted a bracketed limit on the passive side of the market, so the deliberately marketable `nativeFillEntry` limit was refused with "Bracket entry price or market changed. No order sent." Earlier fake-provider tests did not run that guard.

- Only `nativeUnitEntry` commands pass a `through` option. There a limit may also sit on the aggressive side, at most 400 ticks from the last mark. Every other bracketed limit, and stop entries, are unchanged.
- The runner still re-checks marketability immediately before sending, and post-fill verification is unchanged and strict.
- Regression test runs the real execution engine (limit at 3780.5 and 3790 sends; 3900 is refused with no `Order/place`).

## ORDER-06: native exit verification waits about 15 s instead of 3.6 s (read-only)

The provider re-pegs an amended take-profit to the last price, where it can rest for several seconds in a quiet market before filling. Two of three ORDER-06 exits filled after the old 3.6 s window and were only settled by late verification.

- The scenario runner's read-only observation of `nativeExit` now makes up to eight follow-up reads (150 ms, then 2 s apart), about 15 s in total, instead of two.
- Unchanged: the strict verifier and its outcome; the wait continues only while the exact protected book remains known and the target is working or provider-repriced; no mutation is resent, no cleanup or retry; the late verification path remains.
- Tests cover a fill at the 2nd and 6th read (passes) and no fill (stops after 9 reads).


## Rejected stop modify no longer strands the shared reservation (incident 2026-12-18)

A stop dragged to the wrong side of the market on the phone was rejected by the provider (`Order/modify`, errorCode 3, nothing changed). RR treated that clear refusal like a lost reply: a durable unresolved record plus a shared reservation with no expiry, which blocked the desktop. "Verify order outcome" could never clear it because nothing recognised "order unchanged", and the flat-recovery refusal hid its cause.

- **Prevention:** a stop modify on the wrong side of the last price (sell stop at or above it, buy stop at or below it) is refused locally, before any request ("Stop price is on the wrong side of the market. No order sent."). No market price available means no local verdict.
- **Owner-approved loosening:** an `Order/modify` the provider answered with a parsed rejection (`provider-response`, `success:false`, non-zero `errorCode`) is checked once, read-only. If the original order is still working and exactly unchanged (id, type, side, size, status, prices, fills, parent/link ids), no other order or position differs from the pre-send book, and fresh order evidence agrees, the outcome `modify-rejected-unchanged` clears the record and releases the reservation. Anything else keeps the lock. Transport errors, timeouts, HTTP errors, malformed replies, `success:true` with an error code and any other route are unchanged and stay locked. No order is ever resent.
- The ticket runs that check once per rejected attempt automatically; "Verify order outcome" runs it on demand. The phone's earlier lock is retired the same way after this ships.
- **Explanations:** the "another device" banner shows when the hold started (shared date/time preference) and what to do; the reservation route returns only `since`, never a nonce or identity. A refused flat recovery now names the fixed reason (position still open, working orders remain, no provider history, order not terminal, history older than the action).
- Tests: real-engine reproduction of the incident, eligibility edge cases, wrong-side stops, reasons, server `since`.

## ORDER-07: filled trailing-stop bracket discovery plan

- New scenario op `bracketFillEntry` (single-step plan only): a market entry with a native trailing SL and fixed TP at 100–500 ticks, MGC Practice, same attestation as the other native plans. It reuses the existing ordinary bracket place path and exact filled-bracket verifier; no new order route, no change to any verifier.
- The runner adds a trailing-filled book shape (one position, one trailing child, one limit child, same parent, mutually linked) for this plan only, and finishes with an independent read that must show the same open book. The result is `passed` with an explicit "still open, close in TopstepX" message; RR never closes or cleans up.
- Fixed evidence fields only (child trail sign and size in ticks, whether a stop price is present, child statuses). No prices or IDs in the result.
- Exit automation for trailing stops is deliberately not built yet; it follows the real provider evidence.

- ORDER-07 attempt 1 follow-up: the runner's trailing-filled-book shape no longer requires the stop to link back to the target (the provider only links the target to the stop); child evidence is recorded whenever a trailing child exists, with signed tick offsets from the position average and link booleans. The filled-bracket verifier is unchanged and still strict.

## ORDER-08: two-contract leg discovery plan (2026-12-19)

- New Practice-only automated scenario `bracketPairEntry → legResize → legExit`: one two-contract native OCO pair, resize its TP to one contract, then fill that contract, recording whether TopstepX keeps, reduces, replaces or cancels the linked stop. Fixed outcome classes; no retry or cleanup, the owner closes the rest in TopstepX. See ORDER-LIFECYCLE-ACCEPTANCE.md ORDER-08.
- The "never resize linked protection" guard is unchanged for the normal chart, ticket and non-Practice paths; the single runner-only exception is isolated in `client/utils/practiceLegDiscovery.js`.

## Stuck Practice lock: ended orders and server-verified release (incident 2026-12-21)

- **Cause.** On 18 Dec the phone's stale view still showed a 5-contract position and its stop after the account had gone flat. Dragging that stop sent a modify for an order that had already ended; TopstepX rejected it (errorCode 3). The rejected-modify check from #230 only accepted "still working and unchanged", and flat recovery required the order to have ended *after* the change was sent, so neither Verify nor Recover could ever settle it. The phone kept its unresolved record and re-took the shared reservation on every attempt, blocking the desktop; manual SQL removed only the server row.
- **Verify order outcome** now also settles an explicitly rejected modify when the exact original order (same id, account, contract, type, side) is terminal at the provider and the locked contract is flat with no working orders (`modify-rejected-order-ended`). The automatic one-time check after a rejection uses the same rule, so this case clears itself once the device is connected. Lost replies and HTTP/transport errors are not eligible.
- **Recover after closing in TopstepX** for a modify no longer requires the order to have ended after the change; a valid terminal timestamp is still required, with the existing identity, size and flat checks.
- **Server-verified release.** The reservation route releases a lock when it is at least 2 minutes old and the latest complete server account read (started at least 30 s after the lock was taken, received within the last 30 s, full order coverage, no read error) shows no open position and no working or suspended order on the locked contract. Read-only, no provider call; it runs when any RR device checks the lock. Any incomplete, stale or non-flat read keeps the lock. Constants are in `server/src/db/practice-reservation.ts`.
- **Visible reasons.** Verify/Recover errors and results now appear inside the "Practice submissions locked" box instead of below the order buttons, and a button that cannot run says why. The other-device banner explains the automatic release.
- **Not changed:** no extra pre-send provider read before a drag (it would delay every modify); a rejected change to an ended order now clears automatically instead. `server/src/db/*.test.ts` is now part of `npm test`.


### TopstepX CSV new-account wizard (2026-12-21)

Owner-directed focused UI iteration: start with a dedicated New CSV account tile and file picker. A modal wizard uses the exact existing TopstepX file parser and read-only server preview to ask account identity and only unresolved cost questions, then creates the account on the explicit token-bound import. Cancelling or rejected files cannot write new journal data; existing selected account and folder staging remain separate. Synthetic browser coverage includes Trades-only and Orders-only questions, invalid/cancelled inputs, exact original bytes, stale preview retry, account selection, duplicate refusal, and prior saved-file controls. No drag-and-drop for this tile yet; existing-account wizard and Tools drop area are follow-ups. See `docs/csv-import.md` for scope and checkpoint.


### CSV wizard supplemental Trades (2026-12-21)

Owner-requested refinement: add matching Trades CSV directly in the new-account wizard when Orders costs are missing. Preserve the original files, exact account and valid entered rates, use the existing read-only preview on the combined batch, and ask only the remaining questions. Invalid, repeated, or rejected files do not reset the wizard. Original-byte transactional save remains unchanged. Extended the synthetic Chromium acceptance path; see `docs/csv-import.md`.


### Compact CSV account tiles (2026-12-21)

Owner-directed layout refinement: responsive narrow account tiles with accent selection (no Selected label), top-right gear popup for all settings/review/history, direct CSV selection or drop for existing accounts, and compact actionable status. Closing preserves staging and folder monitoring; account switching and file history confirmation remain guarded. New-account wizard and all backend contracts unchanged. See `docs/csv-import.md`.

### Separate CSV account settings and import review (2026-12-21)

The gear now opens only account-scoped folder/cost settings and saved file history, with section help behind question marks and one account heading. File selection/drop on the tile opens the separate import review, where missing fee/cost questions and diagnostics belong. Pending/rejected staging remains reopenable via the tile's review action; close preserves staging and monitoring. No importer, journal, server endpoint or provider rules changed. See `docs/csv-import.md`.

### Existing-account CSV question-only imports (2026-12-21)

The existing-account import uses the server's combined-history preview to skip answered questions and display only missing fee interpretation or market costs. Users can add a matching Trades CSV to the same open import; supplemental staging is adopted only after content validation and successful combined preview. Rejected files, failed previews and concurrent staging changes preserve existing files and answers. Explicit journal confirmation remains required. New-account wizard, settings layout, file history, provider and backend contracts are unchanged. See `docs/csv-import.md`.

### Quiet CSV import review (2026-12-21)

Existing-account reviews prioritize authoritative new-position/file status, resulting journal totals, relevant estimated costs and actionable warnings. The repeated account name, redundant zero metrics and local-only technical details no longer dominate. One subdued, initially closed Advanced details disclosure contains optional cost settings, execution diagnostics, staged totals and file history. Existing questions, journal confirmation, settings and backend rules are unchanged.

- Advanced CSV review subsections now share the same compact disclosure styling; staged history has no extra frame within Advanced details. No behavior changes.


### Generic CSV automatic browser import

Generic account settings now mirror the CSV settings layout with account details, an opt-in read-only browser folder monitor, pending review and file history. The pinned mapping and existing transactional file provenance verify automatic imports; ambiguous or missing fields require manual review. No schema change or server filesystem watcher; Topstep import remains independent.


### Generic CSV remembered fixed values

Owner-approved additive account-only JSON column and idempotent migration. The import wizard can remember values on confirmation; gear settings allow explicit edit/clear. Automatic browser imports reuse saved values, with pending review for missing values or potentially overlapping ID-less exports after changes. No prior trade economics or provider settings are rewritten.


## Close all and ORDER-11 independent-order tests (2026-12-23)

- **Close all (Practice).** Owner decision: allow closing everything from RR even when RR is unsure about order state. Two taps in the Practice ticket. `client/utils/practiceCloseAll.js` verifies the Practice account at the provider, reads the whole account fresh, closes every position, cancels every working or suspended order, and repeats from a new read (at most 3 rounds). It reports flat only after two flat reads. It never places an order, does not depend on the submission lock, mirror or stored order state, and does not clear an unresolved lock; the existing recovery buttons do that. Runs only on the user's device.
- This is the one exception to "RR never cleans up itself": an explicit press, or the reviewed last step of ORDER-11. The JSON scenario runner and its learning mode are unchanged.
- **Independent order tests** (developer tools, no JSON, runnable from the phone): four fixed Practice MGC tests of separately placed TP/SL orders beside the automatic Position Bracket. See ORDER-LIFECYCLE-ACCEPTANCE.md ORDER-11. The last result is kept in this browser without account or order numbers.
- ORDER-11 test 5 (2026-12-23): how the native stop distance behaves when scaling 1 → 10, and whether RR can move it through the API. It is the default selection in the panel. The stop move is limited to this fixed Practice test; normal chart and ticket behaviour is unchanged.
- ORDER-11 test 6 (2026-12-23): whether the native Position Bracket can serve as the outermost SL and TP. Selected by default in the panel. Needs Risk and Profit set to $500.
- ORDER-11 test 7 (2026-12-23): whether an inner SL and the whole-position native stop can both fill and open a reverse position. Selected by default. Test 6 now waits up to 60 seconds for the separate TP and records fill timing.
- Live P/L (2026-12-23): when account data is outdated, unrealized P/L is shown for at most 30 seconds after the last account read instead of 120. The chart already hid positions and orders immediately, so a closed position could keep showing a moving P/L. ORDER-11 test 7 reads less often, follows the market and uses nearer stops.
- Design for Dynamic OCO on Position Brackets, decided with the owner (2026-12-23): [DYNAMIC-OCO-POSITION-BRACKETS.md](DYNAMIC-OCO-POSITION-BRACKETS.md). Documentation only.
- ORDER-11 test 8 (2026-12-23): the largest distance TopstepX accepts for the native SL and TP. Selected by default in the panel.
- Holiday trading hours (2026-12-23): `liveTradingCalendar.js` now knows Christmas 2026 and New Year's Day 2027, so RR blocks Practice entries from Topstep's holiday cutoff (12:00 Chicago on December 24, simulated accounts) until the published reopen, and shows the holiday and the correct countdown. Before this RR called those hours open. Add new dates when Topstep publishes them: https://help.topstep.com/en/articles/13350348-topstep-holiday-trading-hours. Daily candle boundaries are unchanged.
- Dynamic OCO on Position Brackets, step 1 (2026-12-23): optional mode in the Practice ticket for Micro Gold with one SL and one TP. TopstepX keeps the bracket's size; RR sends the entry, moves the two native orders and closes. Off by default; other entries and Auto OCO are unchanged. Saved ticket preferences gain an optional `bracketEntry`; no schema change. See [DYNAMIC-OCO-POSITION-BRACKETS.md](DYNAMIC-OCO-POSITION-BRACKETS.md).
- Dynamic OCO on Position Brackets (2026-12-24): an opposite market order larger than the position closes it instead of being refused, and the rest is never sent. "No SL" and "No TP" now use 20,000 ticks, confirmed by ORDER-11 test 8. The shared order panel gains an optional `reduceOnly`; other modes are unchanged.
- Dynamic OCO on Position Brackets (2026-12-24): SL and TP are dragged out of the position line on the chart instead of set with buttons in the ticket. The chart package is unchanged; RR now offers its existing `addStops` buttons in this mode.
- Dynamic OCO on Position Brackets (2026-12-24): split and merge of SL and TP lines on Practice Micro Gold. RR places separate tagged orders only for the inner lines, trims them after fills and cancels its own leftovers, from the user's device only. TradeCanvas `fd107b4` adds an optional `quantityPicker`: hold the number on a line and slide sideways to choose how many contracts to split off. See [DYNAMIC-OCO-POSITION-BRACKETS.md](DYNAMIC-OCO-POSITION-BRACKETS.md).
- Dynamic OCO on Position Brackets (2026-12-24): refusals and problems are shown on the chart, not only in the ticket below it. A line dropped on the wrong side says which side is right. Trading recordings gain `bracket-gesture` and `bracket-result`.
- Dynamic OCO on Position Brackets (2026-12-24): after a close by drag the chart shows the whole expected result until TopstepX has all of it, so lines no longer jump. TradeCanvas `6f46089` takes a line released over the price axis or just past another line instead of dropping the drag.
- Dynamic OCO on Position Brackets (2026-12-24): available in every market Topstep permits, still Practice only. Trading hours for all products, a "none" distance that fits each market's price, and split lines are also tidied in markets not on screen. Practice size limit: standard micros 150, Micro Silver 75.
- Market names (2026-12-24): TopstepX's internal contract codes (EP, ENQ, CLE, EU6) are shown and saved as the common symbols (ES, NQ, CL, 6E), in the journal, live history, account details, notifications and chart history. Saved TopstepX trades are renamed once at start; only their symbol changes. A Topstep CSV file now also finds synced trades in these markets.
- Start screen (2026-12-24): drawn at once, no longer after Google's font server and the stylesheet have answered. It stays until Live's charts are ready and shows the real steps: app, access, account, charts, layout. It leaves at once for an unlock, an error or a missing connection, and after 10 seconds in any case. Live no longer says "Unlock Live" while access is only being checked. `Copy chart loading timings` now includes the start times.
- Position & Order Monitor (2026-12-24): the server can message the phone about leftover orders, too many exit orders and a lost view of the account; SL/TP hits, the coming close and a missing SL are optional. The user can add own levels for today's result or the balance of any account. Off by default, read-only. See [POSITION-ORDER-MONITOR.md](POSITION-ORDER-MONITOR.md).
- Phone menus and Alerts (2026-12-25). **Gear** (phone) opens Chart options: chart type, undo/redo, theme, trades on chart, order labels, order confirmations, TradeCanvas's own settings and Report a problem. Leaving a page saves it. The native toolbar no longer unfolds on a phone. **Plug**: connection, Accounts shown in Live (was Monitored accounts) and Lock browser; stream status only when something is wrong. **Bell**: one Alerts popup for price alerts and account amounts, with its own gear for devices and position messages; also in Settings → Alerts. It replaces Level Scanner, Price notifications and Notifications on phone and desktop. An armed price alert is watched without a switch, and shows when it last triggered; the trigger list is gone from the interface, its data is kept. New cross above/below alerts can no longer be made from the popup; existing ones keep working. Order problem messages are now a choice, see [POSITION-ORDER-MONITOR.md](POSITION-ORDER-MONITOR.md). Report a problem saves about the last 3 minutes with one tap and never depends on developer tools; Open demo and Technical details do. History collection moved to Settings → Providers → TopstepX. The Practice device check is removed.
- TopstepX name (2026-12-25): the platform is called TopstepX everywhere in the interface, no longer ProjectX or Topstep; Topstep is the company and its rules. A connection still named `ProjectX — <username>` by RR is renamed once at start. Code, tables and API paths keep the name ProjectX.
- Dynamic OCO on Position Brackets (2026-12-25): limit and stop entries, Practice only. SL and TP are dragged out of the waiting order and set when it fills. The plans are stored with the order ticket preferences (`waitingEntries`; no schema change). When a position closes RR cancels the orders that would add to it and leaves opposite ones. The monitor can say that an order filled while RR was closed. TradeCanvas `711833a` adds opt-in SL and TP buttons on a working order. See [DYNAMIC-OCO-POSITION-BRACKETS.md](DYNAMIC-OCO-POSITION-BRACKETS.md).
- Practice tests 9–14 for waiting entries (2026-12-25): tap-only, in Independent order tests, with pass or fail and a button to select only what did not pass. See ORDER-LIFECYCLE-ACCEPTANCE.md.
- Practice tests 9–14 (2026-12-28): paced to about 105 TopstepX requests a minute, so the account view keeps its share, and a refused move is recorded and tried again further from the price. First results at TopstepX: ORDER-LIFECYCLE-ACCEPTANCE.md.
