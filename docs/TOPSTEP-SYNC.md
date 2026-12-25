# Topstep sync in this fork

This document describes the Topstep (ProjectX Gateway) changes maintained in the `development` branch of `raptorjr/rrmetrics`.

## Execution reconstruction, partial exits, and costs

Topstep's execution history is treated as a sequence of execution legs, not as a one-row-per-order trade list. The importer rebuilds positions separately for each account and contract.

- Multiple entries are combined into one position using quantity-weighted entry price.
- Partial exits are accumulated until the position is closed.
- A reversal is split into the closing of the old position and the opening of a new position in the opposite direction.
- Execution identifiers are used to group related legs; the broker's fill identifier is preferred when present, with order identity used as the fallback.
- Fees and commissions are accumulated across opening and closing legs. The reconstructed journal P&L is net of both costs.
- Updated copies of an execution replace older copies with the same account/trade ID, so broker corrections and voided-state changes can be applied during rebuilds.

The importer validates the execution sequence. If an instrument's history contains an unmatched close, conflicting side, or another unsafe sequence, it reports a warning and quarantines later reconstructed positions for that instrument rather than inventing a plausible-looking result. Positions completed before the first inconsistency can be retained. An uncertain open balance is not published as a reconstructed open position; the broker's open-position snapshot remains the authority for current exposure.

The raw execution history is retained locally so positions can be rebuilt after incremental syncs. Verified overrides for fully filled orders whose trade legs are marked voided are refreshed only for accounts whose Orders history was successfully queried. If an account is deselected, or its Orders query fails, its prior corroboration is retained alongside its historical raw executions. A successful query that no longer confirms an override clears that account's stale override. The importer does not silently discard anomalous records to make the journal appear complete; inspect the detailed sync diagnostics when warnings are reported.

## How far back an import reads

- **First import, and an account that is ticked:** the account's full history (from 2020-01-01). Only that account is read in full; other accounts continue as usual.
- **Every other import:** from 24 hours before the last successful import. The overlap catches late fills and recent corrections, and after a longer pause nothing in between is missed.
- **Import everything again** (under More): the full history of all ticked accounts, on request only. There is no weekly full import.

Responses are merged into the locally stored execution history by account and trade ID, so reading the same trades again never adds them twice. Position reconstruction uses the complete local history. Older raw executions are retained.

## Historical correction and order reconciliation

Broker history can be revised, including older executions being marked voided. Corrections within the 24-hour overlap are picked up by normal imports; for older ones use **Import everything again**.

The importer also requests order history as an independent cross-check. A voided trade-leg set is only reinstated in the narrow case where all of the following are true:

- The complete set of trade legs for the order is marked voided.
- The Orders API reports the order as filled.
- The filled quantity is greater than zero.
- The contract and side match.
- The sum of the trade-leg quantities exactly matches the order's filled quantity.

The check is scoped to the affected order. It does not make voided executions generally valid. If the Orders API is unavailable, the normal import can still proceed, but anomalous voided legs remain quarantined.

The sync also compares reconstructed open positions with the broker's current open-position snapshot where that endpoint is available. Warnings and discrepancies are shown in the connection's detailed sync status.

## Accounts in your journal

Settings → Providers → TopstepX lists the accounts of the login. For each account:

- **Tick** it to import its trades. The first time, nothing is read until **Import** is pressed; after that each tick is saved at once. Unticking only stops new imports: the trades stay, with their names. Ticking again reads the account's full history, so the trades in between are added.
- **Type** is suggested from the name (Combine, XFA, Live Funded, Practice) and can be changed. Combine trades are marked as Eval.
- **New** marks an unticked account that appeared after setup, for 14 days.

At least one account stays ticked. Settings are saved per account, not per login. Existing setups are kept as they are and need no new import. A copy-trading multiplier or display name saved by an earlier version still applies; there are no controls for them any more.

## Automatic sync

Automatic sync runs in the RR Metrics server process, not in the browser. Closing the Settings page therefore does not stop scheduled syncs.

### Switches

- **Import trades automatically** is turned on by the first import and can be turned off. It covers both the live executions and the timed check (5 minutes, hourly while the live connection is healthy). Connections that had automatic sync on now also use live executions.
- **Use in Live** decides whether the login is offered in Live.

The server checks for due connections every 15 seconds.

### Status

One line says when trades were last checked and when the last trade was; it is only a warning when the sign-in or the last import failed. Routine imports are silent. The journal observer uses a local-only status endpoint, never a Topstep account request.

**Check for new trades now** remains available. Scheduled sync requests have a two-minute timeout; timed-out requests record an error and release the scheduler lock so later attempts can proceed. The request is also aborted where supported. The in-progress marker is recovered after a server restart if it has been left stale for longer than the timeout. Manual and scheduled sync requests for the same connection remain protected by a per-connection in-process lock.

### Data and credentials

- Enabling automatic sync does not clear or replace imported trades.
- The existing Topstep credentials and selected account settings are retained.
- Automatic sync settings are stored in the local SQLite database. The schema changes are additive and are applied when the server opens the database.

### Operational notes

- The scheduler runs in the Node server process. It is active while that server process is running.
- If the server is stopped or restarted, due syncs resume after startup.
- The scheduler uses the same server-side sync endpoint as manual sync; it does not maintain a separate importer or different trade reconstruction rules.
- This is designed for the normal single-server self-hosted deployment. The overlap guard is in-process, not a distributed lock for multiple server replicas.

## Deployment on Unraid

For this fork, deploy the `development` branch only after its GitHub Actions CI run passes:

```bash
cd /mnt/user/appdata/RRMetrics || exit 1
git pull origin development
docker compose build
docker compose up -d --force-recreate
```


### Journal refresh after sync

The open journal uses a functional refresh revision rather than a captured boolean toggle. On observing changed automatic-attempt or last-successful-sync timestamps, it reloads the shared trades data from the server even when the most recent attempt imported zero trades. This also covers a suspended browser missing an earlier import. Returning to a visible tab requests a fresh snapshot; manual sync reloads the journal even with zero new trades. The browser does not start additional Topstep imports. Superseded trade fetches cannot overwrite a newer response.


### WebSocket-first journal ingestion (first conservative batch)

The server-owned, already opted-in User Hub can append validated execution legs directly to a reconciled journal baseline. The existing reconstruction and journal identity are reused with an append-only guard: uncertainty rolls back rather than rewriting previous journal entries. Existing corrections, voids, out-of-order events, missing required cost evidence, unresolved baselines, CSV-linked/unresolved journals and very large histories fall back to REST. A durable stream revision refreshes open journals via the local-only observer. Stream-applied evidence remains unverified until actually received in REST history; gaps and failures retain prompt reconciliation. Healthy append-only streams defer routine verification to the existing hourly integrity cycle. Restart and disconnect invalidate the baseline until reconciliation. This is deliberately a bounded first step, not yet a universal stream-only importer. Provider-specific live acceptance remains required.
