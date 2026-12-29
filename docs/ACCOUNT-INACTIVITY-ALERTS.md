# Inactivity alerts for funded accounts

Owner decisions (2026-12-28):

- Warn before a funded account is closed for inactivity. Topstep's XFA rule ("no trades for more than 30 days may close the account") is the first case, but the feature is provider-neutral: other prop firms must be supported by the same settings.
- On by default for accounts marked XFA, because a missed warning can cost the account. Other accounts are switched on by the user.
- Default warning one trading week before the limit (7 calendar days). Days left are shown from a few days before the first warning (3 days, so from 10 days left with the defaults), not all the time.
- The user's own numbers per account, not built-in broker rules.

## How it works

- **Account identity:** RR's account key from `client/utils/accountIdentity.js` (the account selector's key, for example `projectx::<connection>::<account id>` or `generic-csv::<uuid>`). TradeZella history moved into an account counts for that account.
- **Clock:** the newest `enter_time`/`exit_time` of the account's journal trades. An XFA without trades uses `firstSeenAt` from its TopstepX settings when RR saw it appear; otherwise it shows "No trades yet" and sends nothing.
- **States** (`inactivityStatus` in `server/src/services/account-inactivity.ts`): `ok`, `soon` (days left shown), `warn`, `last` (one day left), `passed`, `closed` (the provider no longer lists it), `unknown`, `off`.
- **Messages:** the server checks every 15 minutes. One push when `warn` starts, one on the `last` day, each once per deadline (`warned` holds `<deadline ms>:warn|last`). A failed delivery is not marked and is tried again at the next check. Pushes wait for 09:00–21:00 in the display time zone unless the deadline is under 12 hours away. They go to the user's enabled notification devices; no position-monitor grant is needed, because nothing is read from a provider.
- **Active accounts:** TopstepX's `Account/search` returns active accounts only. The journal sync and the connection status record the list (`recordProviderActiveAccounts`); an empty list is ignored as a likely hiccup. A provider without such a list leaves the flag unknown.
- **Storage:** `rr_account_inactivity(owner, account_key, enabled, limit_days, warn_days, provider_active, active_checked_at, warned)`. A NULL setting means the default. TopstepX's own account settings are not used for this: the sync rewrites them every few minutes, and a change there restarts the live trade import.
- **API:** `GET /api/account-inactivity` lists the accounts and their state; `POST` saves `{key, enabled, limitDays, warnDays}`.
- **UI:** the Alerts popup (`InactivityAlerts.jsx`, `inactivityView.js`): an Activity section with each watched account, its rule and status, tap the name to edit, the bin turns it off. + Add alert → Activity watches another account; its picker is grouped by provider (names from `client/utils/providerLabel.js`, shared with account management) and leaves out TradeZella history, which is a one-time move into RR and never gets new trades. Each watched row shows its provider.

## Limits and ideas

- The clock follows the journal, so it is as current as the last sync.
- Other account types that mean "funded" at other providers do not exist yet; such accounts are switched on by hand.
- Possible later: days left beside the account in Live.
