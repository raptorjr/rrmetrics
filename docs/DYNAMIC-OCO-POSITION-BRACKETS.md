# Dynamic OCO on Position Brackets — design

Status: **design decided with the owner, 2026-12-23.** Simple mode and split and merge were built for Practice Micro Gold and first tried against TopstepX on 2026-12-24. The owner then asked for all markets; see "All markets" below. The Auto OCO version stays until this one is proven on Practice.

## Idea

TopstepX's automatic Position Bracket carries the **outermost SL and TP**. RR places separate orders only for **inner split levels**. The simple case, one SL and one TP, therefore needs no coordination by RR and leaves nothing behind when RR is offline.

Example, long 6:

| Line on chart | Shown | Order at TopstepX |
| --- | --- | --- |
| TP3 +150 | 2 | Native TP, size 6 |
| TP2 +100 | 2 | Separate limit, size 2 |
| TP1 +50 | 2 | Separate limit, size 2 |
| SL1 −50 | 3 | Separate stop, size 3 |
| SL2 −100 | 3 | Native stop, size 6 |

The native order always has the full position size. The chart shows what is left for it: position minus the inner orders on that side.

## Evidence (ORDER-11, Practice MGC, 2026-12-23)

| Behaviour | Buy | Sell |
| --- | --- | --- |
| Separate orders are never resized or cancelled by TopstepX | Yes | Yes |
| Native bracket follows size on reduce, add and close | Yes | Yes |
| A leftover order that opens a reverse position gets a native stop | Yes | Yes |
| RR can move the native stop and TP | Yes | Yes |
| A moved native stop stays after reducing and adding | Yes | Yes, reduced by a separate TP |
| Native bracket shrinks when a separate TP fills | Yes | Yes |
| Native TP can be cancelled, the stop stays, adding does not restore the TP | Yes | Yes |
| Opening N at once with $500 gives 500 / N ticks (1, 2, 6, 10) | Yes | 1, 2, 10 |
| Inner SL and native stop hit one tick apart: no reverse position | 3 of 3 | Not run |

In the last test both stops were gone and exactly 6 contracts had closed by RR's next read, up to about 2 seconds later. So TopstepX reduced the native stop in time. It does not show the behaviour in a price gap or a very fast market.

## Rules

1. RR never cancels the native stop or TP while a position is open. "Removing" one moves it far away, so it can be dragged back and TopstepX still manages it.
2. Inner orders on one side never add up to more than the position.
3. After any reduction, trim inner orders from the far end until rule 2 holds. The native order absorbs a reduction first, which gives the farthest-opposite-first behaviour already used in Virtual Trading.
4. When the position is flat, cancel every inner order.
5. RR changes only its own separate orders, recognised by their order tag, and the native pair. Unknown orders are shown, never touched.
6. Trading runs only on the user's device. The server may store the layout and watch, never trade.

## What each action does

| Action | Requests |
| --- | --- |
| Buy or sell N | One entry. When the native bracket appears, move each line to the distance in the order ticket, or far away if that field is empty |
| Remove SL or TP | Move that native order far away. Show "No SL" on the position, or no TP line |
| Drag the outermost SL or TP | One price change, any size |
| Split n contracts inward | Place one separate order for n |
| Drag a split part beyond the outermost line | Move the native order out first, then place a separate order at the old price for the rest |
| Drag an inner line | One price change |
| Merge into the outermost line | Cancel the inner order |
| Merge two inner lines | Grow one after shrinking or cancelling the other, never the reverse |
| Add contracts | One entry. The native bracket grows; new contracts belong to the outermost lines |
| Take off n | Trim inner orders if rule 2 requires it, then close n at market |
| Drag past the market | Close that quantity at market. Not a TP moved through the market: that took 4.6 to about 20 seconds to fill, and once did not fill within 20 |
| X on the position | Close the position, then cancel inner orders immediately |

Every step order above leaves too little inner coverage rather than too much if it is interrupted. The native stop covers the difference.

## Opening RR again or switching device

The provider's orders are the truth. RR reads position and orders, recognises the native pair and its own tagged orders, draws the lines, and applies rules 2 to 4. No saved layout is needed to be safe. The existing one-device-at-a-time lock stays.

Applying the rules automatically on opening is client-side automation. Topstep allows automated strategies run from the user's own device; the owner may still want Topstep's confirmation for this combination.

## Remaining risks

- **RR offline with split levels.** Inner orders are not trimmed or cancelled. A leftover can open a reverse position. TopstepX gives that position its own native stop, so the loss is limited, not prevented. One SL and one TP has no such risk.
- **Both orders filling before TopstepX shrinks the native one.** Not seen in three rounds; possible in a gap. Splits only.
- **Just after entry** the native stop sits at Risk / N, for example 25 ticks for 20 contracts with $500 (calculated). It can be hit before RR moves it out.
- **Partial fills** of separate orders are untested.
- **Bracket mode cannot be read through the API.** If no native stop appears after an entry, RR must say so at once and offer Close all.
- Live Funded accounts cannot trade through the API, so this covers Practice, Combine and XFA only.

## Owner decisions (2026-12-23)

1. **Split levels: yes.** On Practice they come before the Position & Order Monitor (owner, 2026-12-24). The monitor must work before splits are allowed on Combine or XFA, so a leftover order is reported while RR is offline. Show a small note on the chart when levels are split.
2. **No TP:** move the native TP far away and hide its line. List it as "TP hidden" in RR's order list.
3. **No SL:** the same. Show a small "No SL" label, with no popups. RR never moves a stop closer by itself. Rejected: a compulsory safety stop, and an amount or percentage that tightens as the account shrinks. The trader's freedom to choose the risk comes first; RR informs.
4. **After entry** the SL and TP fields in the order ticket decide. Empty means none. The last used values are remembered per market. This is a trial: judge how it feels in use, then adjust.

Distance for "none": 20,000 ticks. TopstepX accepted it for both orders (ORDER-11 test 8), the largest distance tried.

5. **Selling more than is held** closes the position; the rest is never sent. Buying works the same way when short. No flips (2026-12-24).

## Build order

1. **Simple mode, Practice MGC.** Entry of any allowed size, one SL and one TP, drag, add, reduce, close. RR already has guarded controls for exactly one native stop and one native TP (`protectedCloseCandidate`); extend these. Test on Practice up to 20 contracts.
2. **Position & Order Monitor** on the server with messages to the phone. Read-only. Must not open its own market data stream.
3. **Split and merge.** Reuse the Virtual Trading allocation in `dynamicPositionBrackets.js`. Cover partial fills, interruption between steps and rejected changes with a fake provider first.
4. **Restore** after reload and on another device.
5. Other markets (built for Practice, 2026-12-24) and account types, each with its own approval.

The monitor is also useful for ordinary trading and with the current Auto OCO version.

## Step 1 as built

Code: `client/utils/practiceBracketTrading.js` (trading), `PracticeExitRow.jsx` (the SL/TP row in order entry), `PracticeEntryTicket.jsx` (routing).

- Switch in the Practice order ticket, in every market, and only changeable when flat. Off by default. The switch and the SL and TP fields are saved per market.
- At most 20 contracts. The SL and TP fields apply on opening; adding contracts never moves the existing lines.
- Every action reads the account first, sends once, and reads until the result is visible. An unclear answer is reported and never sent again. If the position differs from what was on screen, an entry is not sent. A close still is, because it cannot open the other side.
- "None" is `FAR_TICKS` (20,000) from the average price. Lines at least 10,000 ticks away are hidden on the chart, marked "hidden" in the order list, and the position label says "No SL".
- SL and TP buttons on the chart's position line, one for each side without a line. Drag the button to a price to add the line; tapping it does nothing. The X on a line removes it. The ticket has no buttons for this.
- Dragging an existing line past the market closes the position at market. A line that is only being added is refused there instead, because its button starts at the entry price, often already past the market.
- Selling more than the open quantity closes the position, and the button shows "Close n"; there are no flips.
- An entry is refused while working orders RR does not know exist in the market. RR's own waiting entries are no obstacle.

Limits: limit and stop entries are described under "Waiting entries" below. If RR closes between the entry and the line moves, TopstepX's distances also stay. The JSON scenario runner is unavailable while the mode is on.

## Split and merge as built (2026-12-24)

Code: `practiceBracketSplit.js` (the rules, pure arithmetic in ticks), `practiceBracketDisplay.js` (lines, gestures and preview on the chart), `practiceBracketTrading.js` (order changes). Chart and engine use the same rules.

- **Split:** hold the number on a line. A row of numbers appears above it, clear of the finger. Slide right for more and left for fewer, then drag up or down: the amount locks and that many move (owner's idea, 2026-12-24). Without a slide one contract moves. Letting go on the line does nothing. Up to ten contracts the row has every number; above that, the trader's own ticket amounts and the whole line. Digits typed while holding still work. **Merge:** drop a line, or part of one, on another line of the same kind.
- **Which order carries what:** if every contract has a line, the native order sits on the outermost one. Otherwise the native order is far away and every visible line is a separate order. Separate orders never cover the whole position, so the native order stays recognisable.
- **Order of changes:** take away, move the native order, move separate orders, then add. Each group is confirmed before the next. If RR stops in between, too few contracts have an inner line, never too many.
- **X on an inner line:** its contracts join the outermost line. **X on the outermost line:** only its own contracts lose their line.
- **Past the market:** the dragged contracts close at market. The close goes first; lines that no longer fit are taken away as soon as TopstepX accepts it.
- **Reducing and fills:** contracts leave the farthest line first. After a fill, a reload or a change of device, RR trims the other side and cancels its own leftovers. It acts only when two reads in a row agree.
- **Breakeven** gathers all SL lines at the entry price.
- **Identity:** separate orders carry the tag `rrp-in-…`. RR never changes an exit order placed in TopstepX; the X still cancels it.
- The position label says "Split", and "SL 2 of 6" when only some contracts have a stop. The ticket says to keep RR open.

First Practice run by the owner (2026-12-24, Buy 6 then Sell 6, from a phone recording): placing a split SL, merging SL and TP back, closing one contract and closing the position all worked. TopstepX shrank both native orders from 6 to 5 right after the partial close and removed them at the full close; RR's leftover split SL was cancelled about 0.3 seconds after the position closed. Each action took about 0.8 to 1.2 seconds. Opening with empty fields moved both native orders 20,000 ticks away.

In the same run every attempt to drag SL or TP out of a short's position line sent nothing. Replayed offline, this fits lines dropped on the wrong side for a short; the recording did not hold the reason. The explanation was only in the ticket, below the screen on a phone. Such messages now show on the chart and say which side is right, and recordings hold each gesture and its result.

Second recording the same day (Sell 6): TP and SL dragged out of a short to the correct sides worked at once, as did three splits (3, 1 and 2 contracts), three closes by dragging an SL past the market, and the final full close. TopstepX rejected nothing and no order was left behind. Two display faults were found. During a close by drag the chart fell back to TopstepX's half-finished book as soon as the position size changed; it now shows the whole expected result, both sides at the new size, until TopstepX has all of it. And a whole-line drag was thrown away when the finger was lifted over the price axis, or just after passing another line; the chart now takes both. The recording does not show which of these stopped the owner's last drag (outer SL of 2 across an SL of 1 and the market); that move itself is supported and closes the 2 and keeps the 1. Drags RR ignores are now recorded. RR's own tidy check waits until a state has lasted 1.2 seconds.

Not confirmed at TopstepX yet: changing the size of a separate exit order, and partial fills of one. A partly filled order is replaced instead of resized.

## All markets (2026-12-24)

RR's charts already list every contract TopstepX reports as active. What was limited to a few markets was trading:

- **Hours.** RR knows all products on [Topstep's list](https://help.topstep.com/en/articles/8284206-when-and-what-products-can-i-trade). Grains (19:00-07:45 and 08:30-13:20 Chicago) and livestock (08:30-13:05) have their own hours. A product Topstep adds later follows the general hours until RR's list has it; a fresh price is still required.
- **"None" per market.** 20,000 ticks would put an SL below zero in oil or grains. The distance is now 20,000 ticks or 55 % of the entry price, whichever is less. That is about the share TopstepX accepted for Micro Gold. Half of it or more counts as "none", so an SL or TP that far away is refused with the largest allowed distance.
- **Size.** Dynamic OCO keeps its limit of 20 contracts, 15 for full-size products. Other Practice orders: 150 standard micros, 75 Micro Silver, 15 for the rest. TopstepX's own limits still apply; at times it sets a product to 0, and then it refuses the order.
- **Markets not on screen.** RR also tidies split lines there: it cancels its own leftovers after a close and trims lines that cover too much. This works on the same rules and needs RR open.

Tested offline only: entry, none, set, split, merge, reduce and close in 15 products from E-mini S&P to yen and corn, long and short, and in a real browser for ES, CL, 6J and ZC. **Not yet known:** whether TopstepX accepts the "none" distance outside Micro Gold. If it refuses, the bracket stays at TopstepX's own distance and RR says so.

## In the order panel (2026-12-28)

Dynamic OCO is how RR trades; the trader does not see it as a mode (owner decision 2026-12-28). Order entry has a folding SL/TP row: ticks per market, with the dollar value for the selected quantity, remembered per market (`bracketEntry` in the order ticket preferences). Its ? explains the gestures and the TopstepX setting. The Auto OCO choice and the Bracket order button are gone; only developer tools still show the switch, for the Auto OCO tests. The Auto OCO code stays until Dynamic OCO is proven on Combine/XFA.

TopstepX's setting cannot be read through the API, so RR looks at the bracket that comes with a fill. No SL or TP, or one nearer than the plan, gives one message with the setting to change (`SETUP` in `practiceBracketTrading.js`). TopstepX's Risk and Profit are for the whole position, so more contracts mean a nearer bracket.

- A Buy or Sell tapped while RR handles another order waits up to 3 seconds for its turn (2026-12-30). `press` then decides from a fresh read what it means; it never opens the other side when it was meant to close, and is dropped after a problem with the order before it.

## Trail (2026-12-28)

Owner decision after Practice test 15 (ORDER-LIFECYCLE-ACCEPTANCE.md): TopstepX refuses to make its own bracket stop trail, and a separate TopstepX trailing stop is left working after the position closes. So RR trails the stop itself.

- **Trail** sits next to BE in the order panel, and in the chart menu while a position is open. It is a toggle; it turns itself off when the position closes, turns around, or has no visible SL left.
- Every visible SL line moves the same number of ticks as the market's best price since Trail was pressed, so split lines keep their gaps. A dragged line keeps trailing from where it was dropped. The SL only ever moves towards the market; a move that would reach the market is skipped and tried again on the next move. Contracts without an SL keep none. The TP is never touched.
- On TopstepX the lines move after 2 ticks, at most every 4 seconds (`TRAIL_STEP_TICKS`, `TRAIL_GAP_MS` in `PracticeEntryTicket.jsx`), each time from a fresh read through the order engine (`trailStops` in `practiceBracketTrading.js`). A refused or unclear move turns Trail off and shows the problem.
- It runs only while RR is open on that device. When RR closes or the phone sleeps the lines stay where they last were, as ordinary stops; nothing is left that could fill later.
- Virtual Trading has the same button and menu entries: the stops follow completed candle closes. In the shared V3 workspace (`PersistentMultiMarketWorkspace.jsx`) every split SL level moves together through `trailMarketStops` (`multiMarketReplay.js`, `trailReplayStops` in `replayDynamicBrackets.js`); during playback it runs after every replayed candle through the batch's `afterFrame`. Trail is not saved with the session. The older single-market workspace (`BacktestingReplayWorkspace.jsx`) moves its single stop. The shared bookkeeping is `client/utils/trailingStop.js`.
- Browser check: `scripts/trail-preview.cjs` (Live) and `--virtual`, phone and desktop.
- Removed with it: the Trailing stop… and Bracket order… buttons in order entry and the chart menu's trailing and bracket entries. Existing native trailing orders can still be edited and cancelled from the chart menu.
- Possible later: trailing to an indicator such as an EMA, checked at candle closes, in the same tighten-only way. Not built.

## Waiting entries (2026-12-25, Practice)

Limit and stop entries, in every market, with the SL and TP they are to get. Code: `practiceWaitingEntries.js` (plans and chart), `practiceBracketTrading.js` (`placeWaiting`, `moveWaiting`, `cancelWaiting`, `exitLine`, `settle`).

TopstepX cannot hold our SL and TP before the fill: in Position Bracket mode an order carries no bracket of its own. So RR keeps a **plan** per order, stored on the server with the ticket preferences (`waitingEntries`, at most 40), saved before the order is sent. The server only stores it. Orders carry the tag `rrp-en-…` and are never taken for an SL or TP.

Owner decisions, a trial to be judged in use:

- **Before the fill** the order has SL and TP buttons to drag out, and its planned lines can be dragged or removed. A planned line exists only in RR; moving it sends nothing. "For buy" or "For sell" says which order it belongs to.
- **Exact prices:** a dragged line stays at its price. Ticket values are measured from the actual fill, and follow the order when it is moved.
- **At the fill** TopstepX adds its bracket and RR moves it to the plan, also for a partial fill. Later fills of the same order change nothing.
- **Adding** to a position never moves its lines.
- **Both directions may wait at once.** The first fill leaves the opposite order alone. Its label says what it would do: "Closes 2", "Closes 2, short 1". A switch "first fill cancels the opposite order" was considered and left out for now.
- **When the position closes,** by SL, TP or the X, RR cancels the orders that were to add to it. Opposite orders stay and can open a trade. Close all removes everything.
- **A new limit or stop against an open position** is one of its TP or SL lines, taken from TopstepX's own line. So a click never flips a position; only an opposite order placed before the fill can.
- **RR closed at the fill:** TopstepX's own Risk and Profit distances apply until RR is open. `settle` then puts the lines right, or says that the price already passed a level. If several orders filled meanwhile, the plan of the first one counts. With leftover messages on, the monitor asks to open RR after about 15 seconds.

`settle` runs when the account view no longer matches the plans. It decides from TopstepX's own answers and does nothing while an answer is missing. What became of an order that is gone comes from the live stream's report when the stream is whole and the report is complete (owner decision 2026-12-28, `client/utils/practiceStreamOrder.js`); otherwise from `Order/searchById`. When the first account read already shows TopstepX's bracket after a fill, it is moved without reading again.

A waiting entry dropped across the price becomes the other type at that price (owner decision 2026-12-28): a buy limit above the price waits as a buy stop, a sell stop above the price as a sell limit, and so on. TopstepX cannot change an order's type, so `retype` cancels the order and then places the new one, never both at once, and moves its SL/TP plan to the new order. If it filled just before the cancel, its own plan stays and nothing new is placed.

**Join (2026-12-31).** The fourth order type: Buy joins the bid, Sell joins the ask, with no price to type. RR sends TopstepX's own order types 6 and 7 without a price, so TopstepX picks the bid or ask when it receives the order. It stays at that price and does not follow the market. From then on it is an ordinary limit entry with a plan: `client/utils/joinOrders.js` turns a listed type 6 or 7 with a price into a limit for every reader. A row without a price stays as it came. Against an open position Join is the TP line at RR's own live ask (long) or bid (short), at most 2 seconds old; unlike a dragged line it never means "close at market". In Virtual Trading, whose recorded data has no bid and ask, Join waits one tick from the last price. **Seen at TopstepX (ORDER-11 test 16, Practice MGC, 2026-12-31, two runs):** a Join bid got a price 2 ticks under the last trade RR had, could be moved like a limit, and filled. A second Join bid filled before RR's first read. A Join ask got a price 3 ticks under the last trade RR had, in a moving market, and filled while RR was moving it, so moving a Join ask is not seen separately. TopstepX added its own SL and TP at each fill, and RR put them at the plan (60 and 90 ticks from the average price) in about a second. Join is therefore on for every account RR may trade; the size limit and opposite-position check apply as for any entry.

Just after a waiting entry fills, the chart shows the planned SL and TP instead of TopstepX's own until RR has moved them, for at most 3 seconds (`settlingBracket`, owner decision 2026-12-28).

A released move of a waiting order or of its planned SL/TP stays where it was dropped until TopstepX or the saved plan shows it, a refusal or a short timeout, like every other order move.

**Virtual Trading (2026-12-31)** follows the same rules in its multi-market sessions. The order itself holds its SL and TP (`exits`, `replayOrderExits.js`), measured from the simulated fill unless dragged to an exact price. If a gap fills the order beyond an exact level, the level keeps its distance to the order, so no simulated exit is better than the market gave. `replayLiveBook.js` describes the simulated book in Live's words: `virtualBook` feeds Live's overlay and `virtualGesture` reads every chart gesture with Live's functions. `replayDynamicBrackets.js` splits and merges lines with `practiceBracketSplit.js`. Opposite waiting orders stay; an opposite fill closes contracts first and opens the rest the other way (`turn` in `multiMarketReplay.js`). Changing the size of the only waiting order replaces it with a new order ID, because recorded evidence belongs to one size. Differences that remain: fills follow candles, Join is one tick from the last price, and nothing waits for a provider.

Tested offline only, and in a real browser at phone size (`scripts/waiting-entries-preview.cjs`). **Not yet known at TopstepX:** whether a waiting order that fills gets both native orders (ORDER-11 showed the stop), partial fills, and how the bracket behaves when an opposite order turns the position around. ORDER-11 tests 9–14 ask TopstepX this from the phone. Trailing entries are not part of this.
