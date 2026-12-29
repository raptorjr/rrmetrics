# Trading Combine and XFA accounts in Live

Status: **plan agreed with the owner 2026-12-29. Step 1 (the read-only check) is built; no Combine or XFA can be traded yet.** Checked against `development` at 1663bf3. This is about real Combine and Express Funded accounts at TopstepX. The simulated ones in Virtual Trading are a separate feature.

## Goal

Trade a Combine or XFA in Live with the same ticket, chart gestures and Dynamic OCO as Practice. Orders are still sent only from the trader's own device. Live Funded accounts stay read-only, because TopstepX does not allow API trading there.

## What stops it today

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

1. **Read-only check (built 2026-12-29, not yet run on real accounts).** Trading Diagnostics → Account check, only when pressed. Code: `server/src/services/ProjectXAccountCheck.ts`, `POST /api/live/account-check`, `client/utils/accountCheck.js`. Show, for each account, what TopstepX reports: simulated, tradable, complete orders. Confirms on a real XFA what is only assumed here. No orders.
2. **Account permission.** One shared rule for browser and server in place of the name checks, the switch per account, complete order reads for enabled accounts. Developer test panels stay Practice only.
3. **Per-account ticket and size limit,** and the clear account label.
4. **Opposite positions.** Before an entry, compare with positions and waiting entries in the other Combine and XFA accounts RR can see. Never stop an order that closes or reduces.
5. **First real use,** below. Split SL/TP follows when the monitor has been accepted.
6. **Names.** "Practice" goes from texts the trader sees where it no longer fits. Internal file names can wait.

Steps 1–4 are tested offline with the fake provider: wrong type, Live Funded, a changed answer from TopstepX, switching account during an order, limits across several markets, and opposite waiting orders. Practice must behave as before.

## First real use

The owner does this; agents never place live orders. First the whole sequence on Practice with the new code, then on a flat XFA with one micro contract: market entry with SL and TP, move both, close with X. Then a limit entry that is cancelled, one that fills, and Close all. An XFA has no undo, so nothing is tried there that has not passed on Practice.

## Decisions

Decided:

- **Size limit (owner, 2026-12-29): entered by hand.** One number per account, in minis. RR counts open contracts and waiting entries in all markets and does not send an entry above it. Closing is never stopped. RR does not calculate Topstep's Scaling Plan; the trader raises the number himself.

- **Opposite positions (owner, 2026-12-29):** RR does not send an entry that would be opposite to a position or waiting entry in another Combine or XFA in the same market; a mini and its micro are the same market, and a product without a micro is the same market as itself. Closing and reducing are never stopped. Practice accounts do not count, as Topstep leaves them out of its detection. No block or warning for different markets such as NQ and ES: Topstep's rule says "correlated" and one version of its page names NQ and ES, another only MES/ES and MNQ/NQ. Whether its detection acts on NQ against ES is not known. The ? beside the message can mention it.

- **First account (owner, 2026-12-29):** one of the owner's XFAs.

Decided earlier: the trader is responsible for what is done in TopstepX beside RR; no broker rules that need constant updating; leftover messages are on while splits are used.

## Not known yet

- Whether TopstepX reports Combine and XFA as `simulated` through the API. Step 1 answers this; if not, the permission rule must change.
- Whether TopstepX refuses an entry above the Scaling Plan or accepts it.
- Whether Position Brackets behave the same as on Practice.

## Sources (read 2026-12-29)

- [TopstepX API Access](https://help.topstep.com/en/articles/11187768-topstepx-api-access)
- [What is the Scaling Plan?](https://help.topstep.com/en/articles/8284223-what-is-the-scaling-plan)
- [Understanding Hedging](https://help.topstep.com/en/articles/13747047-understanding-hedging)
