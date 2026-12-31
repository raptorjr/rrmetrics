# Simulated prop firm accounts in Virtual Trading — design

Status: **approved by the owner 2026-12-29.** Stage 1 is being built on `feature/virtual-prop-accounts`. Stages 1 (Combine), 2 (XFA) and 3 (summary and review) are built: see "Implementation status" at the end. This is roadmap item 4 in [VIRTUAL-TRADING-ROADMAP.md](VIRTUAL-TRADING-ROADMAP.md). Development happens on `feature/virtual-prop-accounts`, which the owner runs on an isolated test instance. Only when he has accepted the feature does it go into `development` in one PR.

## Goal

Practise the whole prop firm path on historical data: buy a Combine, pass or fail it, reset, trade the Express Funded Account (XFA), take payouts, and see what it all cost. The same rules apply as at the firm, so a trader learns how the rules feel before risking real fees.

What it answers for the trader:

- Do I pass, and how many days and resets does it take?
- Which rule fails me: the Maximum Loss Limit, consistency, the close time, or size?
- What did the path cost in fees, and what did it pay back in payouts?
- How long do my XFAs survive?

## Idea in one picture

```
Prop journey "Topstep 50K practice"   (own budget: fees out, payouts in)
 ├─ Combine #1   failed day 6 (MLL)            -$49 subscription
 ├─ Combine #2   reset                          -$49 reset
 │   └─ passed day 9  →  XFA #1                 -$0 activation (as entered)
 │                         ├─ payout 1  +$900
 │                         └─ lost day 31 (MLL)
 └─ Combine #3   active, day 3
```

A **journey** groups attempts against one rule set. Each Combine and XFA is an ordinary virtual practice account underneath, so charts, orders, Dynamic OCO, statistics, Dashboard, Analytics and Calendar all work the same as today. What is new is a rules layer that the engine checks, and a ledger for money that is not trading P/L.

## Rule sets: firm rules entered as data

Firm rules change often. On 2026-12-28 Topstep's own help pages disagreed with each other on the Consistency Target (50% or 55%) and the Daily Loss Limit (on or off for TopstepX). So rules are never hard-coded.

- A **rule set** is a versioned, editable record, like personal risk profiles: edits create a new immutable version.
- RR ships one **built-in template, "Topstep as checked 2026-12-28"**, with the numbers below and a link to Topstep's rule pages. A trader who just wants to start picks it and goes. To change anything, he copies it into his own rule set, or creates one from scratch. The template itself cannot be edited.
- Defaults (owner decision 2026-12-29): the two built-in Topstep rule sets take every value from Topstep's "Compare all Trading Combines" page as it was on 2026-12-29, with the Responsible Trading Advantage prices shown there. Standard: $49 / $99 / $199 a month, reset the same, $149 XFA activation. No activation fee: $85 / $129 / $199 a month, reset the same, free activation. Daily Loss Limit $1,000 / $2,000 / $3,000. They need not stay exact: when Topstep changes, the trader changes the fees in the dialog or creates his own rules. The journey stores the fees it was started with.
- For stage 2, from the same page: payout caps per payout, Standard path (5 winning days of $150 or more) $4,000 / $6,000 / $10,000; Consistency path (3 trading days, best day at most 40%) $6,000 / $8,000 / $12,000.
- A Combine or XFA **pins the exact rule set version** when it starts. Editing the rule set later never changes an attempt in progress.
- Within an attempt the firm rules **cannot be overridden**, unlike personal risk lockouts. That is the point of the exercise. The trader may still take any risky trade the rules allow.

Fields per account size (Topstep values as read on 2026-12-28, 50K / 100K / 150K):

| Field | Combine | XFA |
| --- | --- | --- |
| Starting balance | 50,000 / 100,000 / 150,000 | 0 |
| Profit Target | 3,000 / 6,000 / 9,000 | none |
| Maximum Loss Limit (MLL) amount | 2,000 / 3,000 / 4,500 | same |
| MLL trails end-of-day balance, locks at | starting balance | 0 |
| Consistency Target | best day at or below 55% of Profit Target | per payout type |
| Minimum trading days | 2 | per payout type |
| Max contracts | 5 / 10 / 15 minis, micros at 10:1 | Scaling Plan tiers |
| Optional Daily Loss Limit | off, or 1,000 / 2,000 / 3,000 | carried from the Combine |
| Close time | 15:10 CT, no new positions after 15:08 | same |
| Payouts | none | Standard: 5 winning days of at least $150, up to 50% of balance, max $5,000, 90% to trader. Consistency: 3 days, best day at most 40% of net profit, max $6,000, resets after each payout |
| Fees | monthly subscription, reset | activation, Back2Funded reactivation |

Topstep sells several Combine products with different rules, so a rule set describes one product and the template holds more than one:

- **Standard path** and **No Activation Fee path:** same rules; the Standard path has a lower monthly price plus an activation fee on passing, the other a higher monthly price and no activation fee. Both ship in the template, with prices left for the trader to enter.
- **Limited "Labs" products** (for example the Best Trading Combine, December 2026): static instead of trailing MLL, a one-time price instead of a subscription, 90-day expiry, no resets, no consistency, other payout rules. Not shipped, but the fields allow entering one.

So the rule fields also include: MLL type (trailing end-of-day or static), price model (monthly or one-time), expiry and inactivity days, resets allowed, payout rules per path (minimum, caps per payout and lifetime, profit split, winning-day or consistency requirement), and whether the MLL moves after a payout.

The Scaling Plan tiers are a table the trader enters (balance from → max contracts), because Topstep publishes them only as an image.

## How the rules are checked

Virtual Trading is bar-based: it knows completed candles, not every tick. Every check below runs at the same completed execution marks the engine already uses for its cash capital failure, and the server verifies the result from the original data as it does today.

- **MLL:** the MLL level starts at starting balance minus the MLL amount. After each trading day it rises to end-of-day balance minus the MLL amount, never moves down, and stops at the lock level. If equity, including open P/L at the candle's worst price, touches the level, the account fails: working orders are cancelled, positions close, the failure is final and survives save and reopen. This reuses the existing liquidation path with the MLL level in place of zero.
- **Daily Loss Limit (if set):** when the day's P/L including open positions reaches it, positions close, orders cancel and trading is paused until the next trading day. Not a failure.
- **Max contracts:** an order that would take open contracts above the limit is refused with a short reason in the order ticket. Reducing and closing always work. In an XFA the limit comes from the Scaling Plan tier of the start-of-day balance.
- **Close time:** at 15:08 CT new entries are refused; at 15:10 CT RR closes any open position and cancels working entries. This matches what Topstep's risk desk does.
- **Consistency:** RR tracks the best trading day. The effective Profit Target is the larger of the Profit Target and best day ÷ consistency %. This is Topstep's own formula (best day ÷ 0.55), from its Consistency article: a $1,800 best day on a 50K gives $3,273.
- **Passing a Combine:** checked at the end of a trading day: balance at or above start + effective target, minimum days met, MLL not touched. RR then offers the XFA, as the firm does.
- **Trading day:** 17:00 CT to 15:10 CT, which matches the existing 18:00 New York day boundary.

Personal risk profiles still work on top. Whichever limit is stricter applies first.

## Money: the journey ledger

Trading P/L stays in each account, as today. The journey has its own **budget**, entered when it is created. Everything else goes into an append-only ledger on the journey and is paid from or into that budget: subscription, reset, activation, reactivation and payouts. The subscription is charged at the start of each virtual month while a Combine is active, using the virtual calendar Practice already has. A payout lowers the XFA balance by the full amount and adds the trader's share to the ledger.

A fee the budget cannot pay is not charged: no new Combine or reset can start, and the journey ends there unless the trader adds money to the budget, which is recorded in the ledger. The journey summary shows: budget left, fees paid, payouts received, net result, attempts, pass rate, average days to pass or fail, the rule behind each failure, and XFA lifetime.

## What the trader sees

- Virtual Trading gets a third creation action, **New prop journey**. Like Topstep's comparison page, it shows the two payment paths (Standard or No activation fee) and the three sizes with their monthly price, then the rules of the chosen size, the budget and the fees. The trader's own rule sets appear as extra choices next to the two paths. The first Combine starts at once, with the same month pool, market choice and blind-practice options as a practice account.
- The workspace shows a compact **rules card** in the statistics area: balance, distance to MLL, distance to target (including consistency), days traded, contracts allowed. It is status, not warnings. A warning when close to the MLL is optional, off by default, with the trader's own distance.
- Failing, passing, a Daily Loss Limit pause and payout eligibility are shown with the app's own dialog. Nothing pops up for normal in-between states.
- After a failure the account turns read-only and the dialog offers **Reset** (a new Combine, reset fee to the ledger) or **Back to journey**.
- In the Virtual account list, a journey is one entry like an account (owner decision 2026-12-30) and expands into its Combines and XFAs. Their rows show trading days and how they ended rather than calendar months.

## Data (additive only)

The existing `replay_account_modes` check allows only `backtest` and `practice`, so each Combine and XFA stays a `practice` account and gets its prop data in new tables:

- `prop_rule_sets`, `prop_rule_set_versions`: same pattern as the risk profile tables.
- `prop_journeys`: owner, name, rule set id and version, account size, starting budget in cents, created.
- `prop_accounts`: replay account id, journey, stage (`combine` or `xfa`), attempt number, parent Combine for an XFA, status (`active`, `passed`, `failed`, `closed`), started and ended.
- `prop_ledger`: journey, optional account, kind, amount in cents, virtual time, created. Append-only.
- MLL level, best day, days traded and payout counters go into the account's existing checkpoint, so the server verifies them with everything else, and rule events (failure, pass, pause, payout) go next to the existing risk events.

Nothing existing is changed or deleted. Deleting a journey cascades to its accounts, as deleting a practice account does today.

## Stages

1. **Combine:** rule sets with the built-in template, journeys, one Combine at a time, MLL with trailing and lock, Profit Target with consistency, minimum days, max contracts, close time, pass and fail, reset, and the rules card.
2. **XFA:** XFA from a passed Combine, Scaling Plan, Standard and Consistency payouts, several XFAs at once, closing, Back2Funded.
3. **Money and review:** fees, ledger, journey summary, and failure reasons in Analytics.

Each stage is a set of small PRs into `feature/virtual-prop-accounts`, tested on the isolated instance.

## Not in scope now

- Copy trading between XFAs. Several XFAs can be active in a journey, but each is traded on its own; one order is not copied to the others.
- Commissions and fees per contract. RR's Virtual Trading is gross today. Adding costs per trade affects all Virtual accounts, so it is a separate decision.
- Tick-level touches. Within a candle RR cannot know whether the MLL was touched before the target, so it decides at the completed candle, using the candle's worst price for open positions.
- Virtual Trading on the phone. Today Virtual is desktop only and the phone has Live only. Journeys follow Virtual; bringing Virtual to the phone is its own feature.
- Other firms. The rule set fields are general enough that another firm can be entered by hand, but RR ships only the Topstep template for now.

## Questions answered by the owner

1. ~~MLL touch within a candle.~~ **Decided 2026-12-28:** use the candle's worst price for open positions, so a wick through the MLL fails the account, as Topstep's "touching it at any point" does.
2. ~~Built-in template.~~ **Decided 2026-12-28:** ship the Topstep template and let a trader start with it directly; copying or creating an own rule set is for those who want to change something.
3. ~~Consistency percentage.~~ **Resolved 2026-12-28:** Topstep's Consistency article gives 55% for the Combine, with the target raised to best day ÷ 0.55. Some other Topstep pages still say 50%; the Consistency article is the specific source, so the template follows it.
4. ~~Wallet.~~ **Decided 2026-12-28:** each journey has its own budget, chosen at the start ("I have $1,000 for this"). Fees are paid from it, payouts go into it, and when it cannot pay for another reset the journey ends. The owner's reason: a real budget makes it feel like real money. Normal practice accounts are not touched.
5. ~~Payout requests.~~ **Decided 2026-12-29:** the trader requests payouts himself, as at the firm. The rules card shows when an XFA is eligible and how much can be taken; RR never takes a payout on its own.

## Implementation status

- **2026-12-29, part 1 (server):** tables, the two built-in Topstep rule sets, own rule sets with versions, journeys with budget, fees, the optional Daily Loss Limit choice and the ledger, and creation of Combine 1 as a practice account. API under `/api/prop/`. Not yet: rule checks in the replay engine, resets, monthly charges, XFA, and anything in the app.
- **2026-12-29, part 2 (engine):** `client/utils/propCombineRules.js` and the lifecycle hooks: MLL at the worst price with trailing and lock, consistency target, minimum days, passing at a day end, max contracts, 15:08 last entry and 15:10 close, optional Daily Loss Limit. Liquidations reuse the account-failure path (`capitalFailureClock`) with the reason "Maximum Loss Limit reached". The server refuses saves that skip a realized MLL breach, entries in the no-entry window or too many contracts, and records failed or passed. The engine reads the rules from `session.prop` (with `history`, the earlier months' trades), which the session view now provides. Server checks do not yet cover the unrealized worst-price touch, which only the browser sees, or the close-time flatten price.
- **2026-12-29, part 3 (app):** New prop journey dialog, Prop journeys section with Reset and Add money, Combine card in the workspace, fail/pass dialog, monthly charges on each new virtual month. Combines still appear as ordinary accounts in the account list, named after their journey. Not yet: XFA (stage 2), editing own rule sets in the app (the API exists), the journey summary in Analytics (stage 3).
- **2026-12-29, stage 2 (XFA):** Start XFA with the payout path, XFA on the size's starting balance internally with a $0-based display, MLL to $0 after a payout, Scaling Plan from the last finished day, Standard and Consistency payouts with caps (doubled with the Daily Loss Limit, which is what Topstep's comparison page shows), 50% of balance, $125 minimum, 90% to the budget, New Combine after a lost XFA. Payouts are requested from the saved, flat state of the latest month. Not yet: Back2Funded, several XFAs at once, inactivity closure, the journey summary in Analytics (stage 3).
- **2026-12-30:** journey rows in the account list with child rows for each Combine and XFA; the separate section is removed. 
- **2026-12-30, timeline:** every account after the first starts at the next trading day's open after the previous account's last replay clock, in the same month (or the journey's next month if under a day is left); shared month history across the journey; journey-and-month price-shift seed; layout carried over, and drawings too when the next account continues in the same month; hidden-date day numbers count from the month's start.
- **2026-12-30, stage 3:** journey Summary dialog (money, Combines, XFAs, ledger; `client/utils/propJourneySummary.js`) and the journey as one virtual account in Dashboard and Analytics (`replayAnalytics` adds `journey:<id>` with renumbered periods). Not yet: Back2Funded.
- **2026-12-30, rule set editor:** Copy and change… / Edit rules… in the journey dialog, with Delete rules; form drafts in `client/utils/propRuleSetDraft.js`.
- **2026-12-30, several XFAs and closing:** a journey runs one Combine at a time, but after the latest Combine's XFA is activated the trader can buy the next Combine while the XFA keeps going. XFAs run side by side up to the rule set's **Most XFAs at once** (`xfa.maxActive`, Topstep 5); Start XFA and New Combine wait while every place is taken. The trader can close an active, flat XFA from its child row (**Close XFA**, with a confirmation); it becomes read-only and its trades and payouts stay. An XFA also closes after **Close after days without a trade** (`xfa.inactivityDays`, Topstep 30): replay days counted since the last closed trade across the XFA's own months in playing order, only while flat. Days pass only while that XFA is replayed, so an XFA left alone never closes. Rule sets saved before these fields have no limit and never close.
- **2026-12-30, Back2Funded:** an XFA lost to the Maximum Loss Limit before any payout shows **Back2Funded · $price** on its row. It opens a fresh XFA of the same size and payout path ($0 balance, no winning days) at the next trading day, named "XFA n · Back2Funded k", and charges the journey (`reactivation` in the ledger). Topstep values (checked 2026-12-30 on its Back2Funded help page): $599 / $699 / $829 for 50K / 100K / 150K, $50 off with the Daily Loss Limit, up to 2 reactivations per XFA. Rule set fields: per-size `xfa.back2FundedFee`, and `xfa.back2FundedMax` and `xfa.back2FundedDllDiscount`; empty means no Back2Funded, so rule sets saved before this have none. It needs a free XFA place and the budget. Not modelled: Topstep's 30-day window to decide, since replay time and real time differ; the offer stays until used or until the XFA's limit is reached. Closing by hand or for inactivity is not a rule violation and gives no Back2Funded. API: `POST /api/prop/journeys/:id/back2funded`.
- **2026-12-31, account switcher groups:** in the Virtual view the account switcher shows one group per prop journey (the journey as a whole; its Combines and XFAs as children, in journey order), one group per virtual account (its years as children; a year sets the Year filter) and one shared Backtesting group (one child per session). Ticking a journey replaces its single Combines and the other way round, so a journey's trades are never counted twice. Groups start collapsed except those holding the current selection; search opens matching groups. The separate "· journey" entry is gone from the list.
- **2026-12-31, row menus and deleting a journey:** every Virtual Trading row uses the same "…" menu (`client/components/shared/ActionMenu.jsx`). Journey: Summary, Add money, Delete journey; the next-step buttons (Reset, Start XFA, New Combine) stay visible. Combine/XFA: Statistics, Close XFA (active XFAs); Back2Funded stays a visible button on a lost XFA. Single Combines/XFAs are not deleted one by one, only with their journey. Virtual account: Statistics, Delete. **Delete journey** asks first, naming how many Combines and XFAs go, then removes them with their months, trades and drawings, and the journey with its budget, fees and payouts (`DELETE /api/prop/journeys/:id`). Rule sets and other accounts are kept.
