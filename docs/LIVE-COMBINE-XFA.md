# Trading Combine and XFA accounts in Live

Status: **steps 1–4 are built (2026-12-29), off for every account until the trader turns it on. Not yet used on a real Combine or XFA.** Checked against `development` at 1663bf3. This is about real Combine and Express Funded accounts at TopstepX. The simulated ones in Virtual Trading are a separate feature.

## Goal

Trade a Combine or XFA in Live with the same ticket, chart gestures and Dynamic OCO as Practice. Orders are still sent only from the trader's own device. Live Funded accounts stay read-only, because TopstepX does not allow API trading there.

## What stopped it before

| Where | Now |
| --- | --- |
| `practiceEligibility` in `client/utils/projectxPracticeExecution.js` | Order engine: requires the name `PRACTICE` or `PRAC-V2…`, plus `simulated`, `canTrade` and `isVisible`. Used by every order path and Close all |
| `practiceProviderName` in `LiveMirrorWorkspace.jsx` | Shows the ticket and chart trading for Practice names only |
| `readProjectXMirror` in `server/src/services/ProjectXAccountMirror.ts` | Same name rule, twice: which accounts may trade, and which get the complete order read with parent and linked orders |
| `practiceEvidenceAccountIds` in `server/src/routes/live.ts` | Cross-device reservation, strategy and drawing evidence accept Practice accounts only |

The rest of the order engine works on account and contract IDs, not on the account type.

## Gaps to close first

1. **Permission.** A name must not decide that an account may trade (existing rule). Proposed: TopstepX reports it as simulated, tradable and visible, its saved type is Combine or XFA, and the trader has turned trading on for that account. A missing or different answer means no trading. The switch is stored on the server and is off for new accounts.
2. **Remembered size.** The ticket remembers contracts, SL and TP per market, not per account. 10 contracts used on Practice would be filled in on an XFA. Remember them per account and market; a new account starts at 1.
3. **Size limit.** RR's ceiling is the same for every account: 15, or 150 standard micros (Dynamic OCO 20). An XFA's limit can be much lower and grows with its balance. Topstep counts all markets together, 10 micros as 1 mini (Micro Silver 5 to 1; Micro Bitcoin and Micro Ether have no micro discount), and may review an account that stays over for 10 seconds or more. See Decisions below.
4. **Opposite positions.** Topstep prohibits being long in one account and short in another in the same or a related market. Practice accounts are not included. RR has no check. With several tradable accounts this can happen by accident, also through a waiting order that fills later.
5. **Which account am I in.** The selected account must be unmistakable next to Buy and Sell, on the phone too. No extra confirmation.
6. **Position & Order Monitor.** Must be tried with a real phone before split SL/TP is allowed here (owner decision 2026-12-23).
7. **TopstepX's Position Bracket setting** cannot be read. The existing message after a fill covers a wrong setting, but by then a position is open. The first-use step should name the setting to check for that account.

## Build order

1. **Read-only check (built and run on two real XFAs 2026-12-29: simulated, tradable, visible, complete orders).** Trading Diagnostics → Account check, only when pressed. Code: `server/src/services/ProjectXAccountCheck.ts`, `POST /api/live/account-check`, `client/utils/accountCheck.js`. Show, for each account, what TopstepX reports: simulated, tradable, complete orders. Confirms on a real XFA what is only assumed here. No orders.
2. **Account permission.** One shared rule for browser and server in place of the name checks, the switch per account, complete order reads for enabled accounts. Developer test panels stay Practice only.
3. **Per-account ticket and size limit,** and the clear account label.
4. **Opposite positions.** Before an entry, compare with positions and waiting entries in the other Combine and XFA accounts RR can see. Never stop an order that closes or reduces.
5. **First real use,** below. Split SL/TP follows when the monitor has been accepted.
6. **Names.** "Practice" goes from texts the trader sees where it no longer fits. Internal file names can wait.

Steps 1–4 are tested offline with the fake provider: wrong type, Live Funded, a changed answer from TopstepX, switching account during an order, limits across several markets, and opposite waiting orders. Practice must behave as before.

## How it works

- **Switch.** Connections → Trading in Combine and XFA, or the link in the ticket of a read-only account. One switch, the account size and an optional own limit per account, table `live_trading_accounts` (owner approval 2026-12-29, after it was first merged without asking), `server/src/services/live-trading-accounts.ts`, `POST /api/live/trading-accounts`. The server only stores the choice and then reads all orders of that account. It cannot be turned off while the account has a position or order: RR would no longer look after it.
- **Permission.** `client/utils/tradingAccounts.js`. The order engine reads the account list from TopstepX itself and trades only a Practice name, or an account the server reported as turned on under exactly that name, and only if it is simulated, tradable and visible.
- **Today's limit.** `client/utils/topstepSizePlan.js`. Balance at the last close = the balance now minus today's realized result with fees, from the 24-hour execution read; a day starts at 18:00 New York. It stays the same all day: a changed value counts only when two reads agree, because balance and trades arrive separately. While it is not known the lowest step applies. A payout during the day lowers it.
- **One table with Virtual Trading.** The steps must equal the Topstep rule set of the simulated accounts. When that branch is merged, Live should read the trader's own rule set, so a change by Topstep is entered once. Until then a changed plan can be bridged with Other and an own limit.
- **Before every entry** (`createEntryCheck`): largest size over all markets, from a fresh read of the account; then opposite positions and waiting entries in every other account that is not Practice, from the live account data. TopstepX is asked when that data is missing or old, and once more before an entry is refused. If that read fails, nothing is sent. Closing, reducing and moving SL or TP are never checked.
- **An order against a position, no larger than it, counts as an exit** unless RR placed it as an entry.
- **Ticket.** Own contracts, SL, TP and order type per account and market (`liveAccounts` in the ticket preferences), starting at 1 contract without SL or TP. The account list shows type and size after the name, as in "Main (XFA $50k)"; what the name already says is not repeated. The ticket shows neither account nor limit (owner, 2026-12-29); the phone's full-screen chart, which has no account list, shows the name.
- **Not here:** splitting SL and TP (`allowSplit`), the test tools and the older order path. Making a waiting order larger goes through the same check.

Known limits:

- RR sets the SL and TP of a waiting entry when it fills only while RR is open with that account selected, as on Practice. Until then TopstepX's own bracket applies.
- The check happens when the entry is sent. A position opened in TopstepX afterwards is not stopped.
- Accounts under another TopstepX login are not compared.
- A server version from before this change cannot read ticket preferences saved for a Combine or XFA.

## First real use

The owner does this; agents never place live orders. First the whole sequence on Practice with the new code, then on a flat XFA with one micro contract: market entry with SL and TP, move both, close with X. Then a limit entry that is cancelled, one that fills, and Close all. An XFA has no undo, so nothing is tried there that has not passed on Practice.

## Decisions

Decided:

- **Size limit (owner, 2026-12-29, replaces the hand-entered number of the same day):** RR works it out. The trader chooses the account size once (50K, 100K, 150K). A Combine has its fixed limit; an XFA follows the Scaling Plan from its balance at the last close. An own, lower limit is optional; for "Other" sizes it is the only limit. RR counts open contracts and waiting entries in all markets and does not send an entry above it. Closing is never stopped.

- **Opposite positions (owner, 2026-12-29):** RR does not send an entry that would be opposite to a position or waiting entry in another Combine or XFA in the same market; a mini and its micro are the same market, and a product without a micro is the same market as itself. Closing and reducing are never stopped. Practice accounts do not count, as Topstep leaves them out of its detection. No block or warning for different markets such as NQ and ES: Topstep's rule says "correlated" and one version of its page names NQ and ES, another only MES/ES and MNQ/NQ. Whether its detection acts on NQ against ES is not known. The ? beside the message can mention it.

- **First account (owner, 2026-12-29):** one of the owner's XFAs.

Decided earlier: the trader is responsible for what is done in TopstepX beside RR; no broker rules that need constant updating; leftover messages are on while splits are used.

## Not known yet

- Whether a Combine reports the same as the XFAs did in step 1. If not, it stays read-only.
- Topstep's troubleshooting page lists "Exceeded Maximum Position Size" as a reason for a rejected order. It does not say whether that includes the Scaling Plan step of an XFA; only third-party sites do. RR's own limit does not depend on it.
- Settled: TopstepX reports an XFA's balance from $0. The owner compared the balance for two XFAs on 2026-12-29 and it was right.
- Whether Position Brackets behave the same as on Practice.

## Sources (read 2026-12-29)

- [TopstepX API Access](https://help.topstep.com/en/articles/11187768-topstepx-api-access)
- [What is the Scaling Plan?](https://help.topstep.com/en/articles/8284223-what-is-the-scaling-plan)
- [General Platform Troubleshooting](https://help.topstep.com/en/articles/8284136-general-platform-troubleshooting)
- [Understanding Hedging](https://help.topstep.com/en/articles/13747047-understanding-hedging)
