# Position & Order Monitor

Status: **built 2026-12-24, not yet tried with a real account or phone.** Required before Dynamic OCO splits are allowed on Combine or XFA (see [DYNAMIC-OCO-POSITION-BRACKETS.md](DYNAMIC-OCO-POSITION-BRACKETS.md)).

The server watches positions and orders and sends messages to the user's devices, also when RR is closed. It is read-only: it has no function that can place, change or cancel an order, and it opens no market data stream.

## Owner decisions (2026-12-24)

- Nothing is sent until the user chooses it. **There is no separate switch** (2026-12-25): the server follows the accounts while at least one message or account amount is chosen, and stops when none is.
- Extra help is opt-in: SL or TP hit, before the close, and No SL are off by default.
- **The user's own levels** instead of broker rules. RR knows no loss limits here, so nothing needs updating when a broker changes its rules or offers a new kind of account.
- RR informs. It does not act on a problem it reports.

## Messages

| Message | When | Default |
|---|---|---|
| Leftover order | A position is closed and an order that was an exit of that trade, or waited beside it, is still working | Off (Order problems) |
| Order filled | A waiting entry filled while RR was closed, so its SL and TP are not set after 15 seconds | Off (Order problems) |
| Too many SL / TP orders | Separate exit orders of one kind cover more than is held | Off (Order problems) |
| Cannot see your account | No read for 200 seconds while a position or leftover order is known; one message when it is back | Off (Order problems) |
| SL / TP hit | An exit order filled; its fills are gathered for 3 seconds | Off |
| Trading closes in N minutes | A position is open N minutes before Topstep's close for that market | Off |
| No SL | Contracts without a stop for 60 seconds; a hidden far-away stop counts as none | Off |

The first four are one choice, **Order problems**. It was always on before 2026-12-25; settings saved before then keep it on. It should be on when splits are used on Combine or XFA.

- One message per problem. A problem must still be there in an account read made at least 5 seconds after it was first seen.
- Recognising a leftover needs no order tag: the monitor remembers which orders were exits while the position was open. The documented open-order search does not show the tag.
- Resting orders without an earlier trade are never reported.
- **SL / TP hit is not sent to a device that shows the account** (owner request, 2026-12-30). See below. Every other message is always sent.

## Not on the device you are looking at

- While Live is visible with current account data, the browser tells the server every 4 seconds which accounts it shows (`client/utils/liveWatching.js`, action `watching`). The device is recognised by its own push address. When the page is hidden it says so at once. Nothing is stored; the server forgets a device after 10 seconds.
- The hit is held back only when that device reported again **after** the message was made. If the phone was locked just before, no new report comes and the message is sent, at the latest 10 seconds later.
- It counts per device. RR left open on the PC never silences the phone.
- An account that is not the one shown still gives a message, as does an account whose data is not current.
- Without "SL or TP hit" turned on, or without messages on the device, the browser asks only every 30 seconds.

## The user's own levels

- Any amount, several per account. Today's loss or profit reaches it, or the balance falls or rises to it. A balance can be negative, as in an XFA that starts at zero.
- Today is Topstep's trading day (from 17:00 Chicago), after fees, with open positions included. The balance also includes open positions.
- One message per level and trading day. The level must still be reached in an account read made at least 2 seconds later, because a closing trade can arrive just before its position disappears.
- The price comes from TopstepX's newest minute candle, read every 10 seconds and only for positions in accounts with a level. Not a market data stream.
- If the result cannot be calculated for 3 minutes while a position is open, one message says so. RR never guesses.
- It is a message, not a limit: a fast market can pass the level before the message arrives.

## How it works

- `position-monitor-rules.ts`: pure rules. `position-monitor.ts`: permission, stored state, delivery. `routes/position-monitor.ts`: settings from a signed-in device. `positionMonitorSource` in `routes/live.ts`: keeps the shared account reads and TopstepX's live account events going, with no new login.
- The permission is stored per Topstep connection and tied to a passkey. It lasts until it is turned off or the passkey is removed.
- With no RR open, the server reads once a minute and reacts to live events in between; a suspected problem asks for an earlier read, within the existing limits.
- State and messages are stored together, so a restart neither repeats nor forgets a message. Failed deliveries are repeated up to 8 times within an hour, unless the problem is over.

## Limits

- If the server or its internet connection is down, nothing can be sent.
- Without live events a problem can take a little over a minute to be reported.
- An order of a trade that opened and closed while the server could not see the account is not recognised as a leftover.

## Still to do

- Try it on Practice with a real phone, then on a Combine.
- Other brokers: the rules are not tied to Topstep, but RR's Live and the monitor only connect to TopstepX so far.
