# Practice order lifecycle acceptance

Status (2026-12-18): **ordinary Limit and Stop Market price/quantity/cancel provider accepted; standalone trailing entry lifecycle (place, distance amendment, cancel) provider accepted on revision `07479a0`; attached pending limit parent with fixed SL/TP (ORDER-05a) provider accepted with unreported child prices; stop parent with trailing SL (ORDER-05b) provider accepted on revision `ffec056` with unreported child prices (both directions: buy stop parent with Sell child, and sell stop parent with Buy child).** The Stop Market runner extension `ae70580` passed all five CI jobs (run 50182371576). The next extensions cover quantity amendments, trailing entries, and pending attached-parent cancellation. Do not treat the mocked transport as evidence that the provider supports a particular operation.

Turn on Settings → Preferences → **Show developer tools** first (off by default). Use the existing locally initiated **Automated Practice test** panel, only on the owner's personally selected, eligible Practice account and exact active delivery. Disable native brackets for these ordinary scenarios. Start flat and free of every working/suspended order, verify that state in TopstepX, keep RR in the foreground, and run one reviewed JSON plan once. Pending orders can fill unexpectedly; the owner retains control and monitors TopstepX. No background execution, replay, auto-cleanup, or live/Combine/XFA/funded-account use. If the run stops, inspect the provider state before any further test. Do not rerun an uncertain action. This procedure does not authorize a provider mutation or deployment.

## Suites (`rr-practice-suite-v1`)

Paste one suite to run 2–6 of the scenarios below in order with a single Run once. Each scenario still runs through the same single-scenario runner (its own review, flat-account start check, device authorization, verification and final check); the suite adds no operation. It stops at the first scenario that does not pass and never runs the rest, retries, skips or cleans up. All scenarios must be the same mode (all ordinary, or all native with the native attestation), names must be distinct, and a filled trailing bracket (which leaves its position open) may only be last. The result lists every scenario that ran, and one diagnostics recording covers the whole suite. Late native-exit annotation applies only to a single scenario.

```json
{"schema":"rr-practice-suite-v1","name":"Ordinary pending lifecycles","scenarios":[
 {"schema":"rr-practice-automated-v1","name":"Limit price and quantity lifecycle","steps":[{"op":"limitEntry","side":"buy","offsetTicks":100},{"op":"limitMove","offsetTicks":150},{"op":"limitIncrease"},{"op":"limitDecrease"},{"op":"limitCancel"}]},
 {"schema":"rr-practice-automated-v1","name":"Stop Market price and quantity lifecycle","steps":[{"op":"stopEntry","side":"buy","offsetTicks":100},{"op":"stopMove","offsetTicks":150},{"op":"stopIncrease"},{"op":"stopDecrease"},{"op":"stopCancel"}]}
]}
```

### Learning mode (`"learning": true`, owner decision 2026-12-18)

For finding several provider-shape problems in one run. Add `"learning": true` to a suite. When a scenario stops, RR records its evidence, sends nothing more and pauses. Close every position and order in TopstepX, then press **Continue**. RR then checks read-only that the account is flat and free of working or suspended orders: first the ordinary verification read of the last action, else the existing flat recovery (two whole-account reads). Only then does the next scenario start. If the account is not verified flat, or the engine cannot verify the last action read-only, the suite stops for good and the ticket's normal recovery controls apply. **RR never cancels, closes or cleans up itself.**

- A stopped scenario stays a finding; it is never counted as passed. The result status is `finished` when every scenario ran with at least one finding, and records `learning.pauses` and `learning.findings`.
- At most 3 pauses per run; each pause expires after 10 minutes. Stop works during a pause.
- A filled trailing bracket may appear anywhere in a learning suite: RR pauses after it so the owner can close the open position before the next scenario.
- One diagnostics recording covers the whole suite, so the exported trace contains every finding.

```json
{"schema":"rr-practice-suite-v1","name":"ORDER-07 both sides","learning":true,"scenarios":[
 {"schema":"rr-practice-automated-v1","name":"Filled trailing bracket buy","steps":[{"op":"bracketFillEntry","side":"buy","stopTicks":200,"targetTicks":300}]},
 {"schema":"rr-practice-automated-v1","name":"Filled trailing bracket sell","steps":[{"op":"bracketFillEntry","side":"sell","stopTicks":200,"targetTicks":300}]}
]}
```

## ORDER-02 — Limit price and quantity

One pending order, initial size 1; reprice; size only 1 → 2 → 1; cancel. The engine must corroborate unchanged exact order identity, side and price at each size amendment, no partial fill, and a flat account with no other orders. Use the existing supported micro contract and keep test quantities bounded. Both buy and sell directions are covered in fixtures; the initial provider run need not duplicate accepted operations merely for symmetry.

```json
{"schema":"rr-practice-automated-v1","name":"Limit price and quantity lifecycle","steps":[{"op":"limitEntry","side":"buy","offsetTicks":100},{"op":"limitMove","offsetTicks":150},{"op":"limitIncrease"},{"op":"limitDecrease"},{"op":"limitCancel"}]}
```

## ORDER-03 — Stop Market price and quantity

Same lifecycle, with the stop on the non-triggered side. This covers the price move from ORDER-01 and quantity changes in one reviewed run rather than separate manual gestures. Unexpected activation or price crossing stops the plan. A stop-market fill is not the expected outcome of this scenario.

```json
{"schema":"rr-practice-automated-v1","name":"Stop Market price and quantity lifecycle","steps":[{"op":"stopEntry","side":"buy","offsetTicks":100},{"op":"stopMove","offsetTicks":150},{"op":"stopIncrease"},{"op":"stopDecrease"},{"op":"stopCancel"}]}
```

## ORDER-04 — Trailing entry lifecycle

One unlinked trailing entry, one new market-relative level, cancellation. Provider request `trailPrice` is an absolute initial level; the working order reports a distance. Compare the latter as a tick distance against the exact authoritative order, not the original absolute request. Require a demonstrably changed, valid working distance after the amendment, then exact cancellation and a separate empty-account read. Export requested-at-send and observed distance ticks (they can differ due to provider market movement). No assumption that changing a trailing level leaves an identical absolute stop trigger.

```json
{"schema":"rr-practice-automated-v1","name":"Trailing entry lifecycle","steps":[{"op":"trailEntry","side":"buy","offsetTicks":100},{"op":"trailMove","offsetTicks":150},{"op":"trailCancel"}]}
```

## ORDER-05 — Native pending bracket parent cancellation

Enable the existing fixed native TP + SL ticket capability and explicitly attest **Auto OCO** in TopstepX, on MGC Practice only. The scenario specifies its own fixed/trailing stop kind and positive distances; the saved normal native-entry distances are not used. Verify one unfilled parent and two explicitly parent-linked, zero-fill, correctly priced suspended children. Cancel **only** the parent, then require exact terminal cancellation evidence for both children plus an independent flat account-wide read. Do not amend an attached parent, cancel a child, or deliberately trigger the entry. Fixtures cover both sides, limit/stop parents and fixed/trailing stops. For the first provider batch, these two complementary scenarios exercise both entry types and both stop kinds; expand only if evidence requires it.

```json
{"schema":"rr-practice-automated-v1","name":"Native pending limit with fixed SL","steps":[{"op":"bracketLimitEntry","side":"buy","offsetTicks":100,"stopKind":"fixed","stopTicks":200,"targetTicks":300},{"op":"bracketCancel"}]}
```

```json
{"schema":"rr-practice-automated-v1","name":"Native pending stop with trailing SL","steps":[{"op":"bracketStopEntry","side":"buy","offsetTicks":100,"stopKind":"trailing","stopTicks":200,"targetTicks":300},{"op":"bracketCancel"}]}
```

Current authoritative bracket reconciliation accepts unreported child prices for suspended, parent-linked children of a resting parent (owner-approved 2026-12-18, after the ORDER-05a run showed the provider reports no child prices until the parent fills); a price that is reported must still match, and filled-parent verification still requires priced children. Earlier provider stream captures included transient unpriced status-8 children before activation of market parents; this does not establish how a resting parent appears in the direct account book. If the direct book has unpriced or missing children, a parent fills, or any child remains after cancellation, the scenario stops. Do not infer protection or relax verification. The owner inspects TopstepX and resolves the actual state; no automatic cleanup or re-run.

ORDER-05a (fixed SL, limit parent, MGC Practice) **passed** on a build containing `0e7281a` (all five push CI jobs, run 50314779780; runtime SHA not independently queried). History: the first owner run stopped at verification, the new failure diagnostics identified `invalid-order` on `Order/v2/query` (the provider reports no prices on a resting parent's suspended children until the parent fills), and the owner approved accepting unreported prices on suspended, parent-linked children only. Passing run: step 1 placed one working parent plus two suspended children, verified (3 orders, 2 suspended, `childPriceEvidence: unreported`, single attempt, 486 ms); step 2 cancelled only the parent and verified `cancelled-with-linked-orders` with exact terminal evidence for both children, then the final independent read was flat and order-free. The stream showed the parent cancelled and both children terminally cancelled. **Limitation:** the TP/SL distances were not confirmed by the provider (children unreported); a TopstepX screenshot of the same setup showed the expected levels. Fixed-SL pending bracket on a limit parent is accepted. ORDER-05b (stop entry with trailing SL) first run: parent and two suspended children placed and acknowledged, then verification stopped on a reported trailing-child price that failed the distance check (`bracket-child-price-invalid`); the run left the orders for manual cleanup in TopstepX. Two diagnostic runs followed: the first classified the reported trailing-child price as `other`; the second, using a new offset diagnostic, showed it was exactly the requested distance, negative for a Sell child (stop below the market). The owner agreed that direction-signed distances are the natural convention, and verification of a resting bracket now accepts a trailing child reported as the requested distance with the sign of its direction (Sell negative, Buy positive, exact size; a wrong sign or size still stops), while a missing value is still accepted. ORDER-05b (MGC Practice, buy stop parent, trailing SL 200 ticks, TP 300 ticks, entry offset 100 ticks) **passed** on a build containing `ffec056` (all five push CI jobs, run 50327573308; runtime SHA not independently queried): step 1 placed one working parent plus two suspended children and verified (3 orders, 2 suspended, `childPriceEvidence: unreported`, single attempt, 490 ms); step 2 cancelled only the parent and verified `cancelled-with-linked-orders`, the stream showing the parent and both children terminally cancelled, then the final independent read was flat and order-free. **Limitations:** in the passing run the provider reported no child prices, so the new signed-distance rule was not exercised at the provider (it is covered by fixtures and by the earlier observed -20.0 value), and the trailing and TP distances were not confirmed by the provider. The mirror run (MGC Practice, **sell** stop parent, trailing SL 200 ticks, TP 300 ticks, entry offset 100 ticks) also **passed** on the same build: step 1 placed one working parent plus two suspended Buy children and verified (3 orders, 2 suspended, `childPriceEvidence: unreported`, 493 ms); step 2 cancelled only the parent and verified `cancelled-with-linked-orders` with both children terminally cancelled; the final read was flat and order-free. **Limitation:** the provider again reported no child prices, so the Buy-child sign (positive assumed) is still unobserved at the provider. If a later run reports a Buy child's distance, it is accepted only as positive, and anything else stops with the offset diagnostic.

## ORDER-06 — Resting bracket parent that fills

Same readiness as ORDER-05 (MGC Practice, explicit Auto OCO attestation, fixed native TP + SL enabled, compact mode off, completely flat account). The entry is a marketable limit 50 ticks through the market with the native bracket attached, so it fills at once. Expected evidence: step 1 verifies one long (or short) contract, the parent filled with a fill price, and exactly two live, parent-linked children (status working) priced at the fill price minus the SL distance and plus the TP distance (reversed for a short); step 2 pushes the TP to a marketable price, the TP fills, the provider cancels the SL as its OCO sibling, and the final independent read is flat and order-free. Anything else stops the run for owner cleanup in TopstepX; no retry. Record separately whether the provider accepts a bracket limit order through the market, how the children are priced, and the timing.

```json
{"schema":"rr-practice-automated-v1","name":"Filled native bracket, fixed SL","steps":[{"op":"nativeFillEntry","side":"buy","offsetTicks":50,"stopTicks":200,"targetTicks":300},{"op":"nativeExit"}]}
```

- Attempt 1 (b3830b2) stopped at submission with 0 provider requests; the pre-send bracket price guard refused the marketable limit. Fixed for the native unit entry only.
- Attempt 2, step 1 `nativeFillEntry` passed. Buy limit 3673.7 (5 ticks through) filled at 3668.7 with Auto OCO fixed TP/SL. The provider created two parent-linked, mutually linked children (suspended, then working within about 25 ms): SL stop at 3648.7 (fill -200 ticks) and TP limit at 3698.7 (fill +300 ticks), both exact. Strict filled-parent verification passed on the first attempt (314 ms). No sign or price anomaly.
- Attempt 2, step 2 `nativeExit` stopped with `verify-locked`. The TP was amended to 3667.8 (bid 3668.4, ask 3668.6); the provider re-pegged it to 3668.6 (the last price, 8 ticks above the request), where it rested working with the SL intact for the 3.6 s verification window and did not fill. This is the already-handled "small favorable provider reprice" case, now seen resting at the ask in a quiet market. The owner closed the position in TopstepX afterwards; the late check saw both children cancelled and the account flat.
- Attempt 3 (45c0b4e) passed both steps and ended flat and order-free. Step 1: buy limit 3667.9 (5 ticks through the market) filled at 3662.7; children exact at SL 3642.7 (fill -200 ticks) and TP 3692.7 (fill +300 ticks), parent-linked and linked to each other; verified on the first attempt (259 ms). Step 2 `nativeExit`: TP amended to 3661.6 (bid 3662.6, ask 3662.8); the provider again re-pegged it to the last price 3662.6 (10 ticks above the request), it filled at 3662.7 within the first verification, and the SL sibling was cancelled by OCO. Position 0, no orders.
- Provider behaviour to keep in mind: an amended TP that is below the market is re-pegged to the last price. It fills only if the market trades at or through that price, which explains the attempt 2 timeout in a quiet market. This is not a code fault.

- Sell side (45c0b4e, `side:"sell"`): earlier tries were refused locally before any request (reservation 409). Cause: RR was also open on a phone that had moved an order and left an unresolved record plus a held shared reservation; TopstepX was flat throughout. The owner cleared the single stale row in the RR database by hand after confirming flat, so this was an operator recovery, not a code change. The phone's Recover buttons did not release it.
- Sell side run: step 1 passed. Sell limit 3666.5 (5 ticks through) filled at 3671.5 as a short; children exact at SL (Buy stop) 3691.5 (fill +200 ticks) and TP (Buy limit) 3641.5 (fill -300 ticks), linked, verified first attempt (277 ms). Step 2 `nativeExit` amended the TP to 3672.5 (bid 3671.5, ask 3671.7); the provider re-pegged it to the last price 3671.5 (10 ticks below the request). It rested working for the 3.6 s window (`verify-locked`, run reported stopped), then filled at 3671.5 about 2.6 s later. The late bounded verification saw position 0, TP filled, SL cancelled by OCO, flat and order-free. The reservation released normally.
- Net: entry and exit behave identically on both sides. The exit step ends flat and verified, but in a quiet market the re-pegged TP can fill just after the 3.6 s verification window, so the run is reported as stopped and settled by late verification (2 of 3 exit attempts).

- Sell side re-run with the 15 s read-only exit wait (d27f031): passed both steps, run status `passed`, ended flat and order-free. Step 1: sell limit 3669.9 (5 ticks through) filled at 3674.9 as a short; children SL (Buy stop) 3694.9 (fill +200 ticks) and TP (Buy limit) 3644.9 (fill -300 ticks), exact and linked; verified on the first attempt (255 ms). Step 2 `nativeExit`: TP amended to 3675.9 (bid 3674.7, ask 3675.0); the provider re-pegged it to the last price 3674.7 (12 ticks below the request). It rested working with the SL intact through verification attempts 1-3, then the fill was seen on attempt 4 (6.3 s of verification in total, well inside the 15 s window). TP filled, SL cancelled by OCO, position 0. No extra orders and no retry: one `Order/modify`, the rest read-only.
- Net: entry and exit behave identically on both sides. A re-pegged TP in a quiet market can take several seconds to fill; the 15 s read-only window now covers that, and the run is reported as passed instead of relying on late verification. Buy side not re-run with the longer wait (its exit already passed once within the old window).

Status: ORDER-06 accepted on both sides. Entry verified on both sides; the exit ends flat on both sides, and the sell-side re-run confirmed the longer verification window passes cleanly.

## ORDER-07 — Filled bracket with a trailing stop-loss (discovery)

Same readiness as ORDER-05/06 (MGC Practice, explicit Auto OCO attestation, native bracket mode on, compact mode off, completely flat account). One market entry (so it fills at once) with a native trailing SL and a fixed TP. RR verifies the fill with the existing exact filled-bracket verifier (position side, fill price, parent-linked, mutually linked children anchored at the fill), then re-reads the whole account and requires the same position and the same two protective orders still open. RR sends exactly one order and never closes or cleans up: **the owner closes the position in TopstepX afterwards.** Automated exits only handle fixed stops today, so the exit step is built after this evidence is in.

Record: how the provider reports the trailing child after the fill (sign and size of `trailPrice` in ticks, whether it also carries a stop price, its status), and the TP price relative to the fill. The result exports only fixed fields: `trailChildSign`, `trailChildTicks`, `trailChildHasStopPrice`, `trailChildStatus`, `targetChildStatus`.

```json
{"schema":"rr-practice-automated-v1","name":"Filled trailing bracket buy","steps":[{"op":"bracketFillEntry","side":"buy","stopTicks":200,"targetTicks":300}]}
```

- Attempt 1 (fb7ee6e) stopped with `verify-locked`; the entry itself worked. Market buy filled at 3671.1; the provider created a Sell trailing SL (type 5) and a Sell TP limit (type 1), both parent-linked, suspended then working. The TP was exact (fill +300 ticks = 3701.1) and linked to the SL; the SL did not report a link back (as in ORDER-06). The working SL reported `stopPrice` 3651.1 (fill -200 ticks), then re-anchored to 3650.8 within about 3 ms (the provider trails from the last price 3670.8, i.e. the stop moved DOWN 3 ticks right after activation). Two causes of the stop: (1) a bug in the new runner shape check that required both children to link to each other; (2) the existing filled-bracket verifier requires a positive `trailPrice` equal to the SL distance on a working trailing child, which has not been validated against the provider and is probably wrong (signed or absent). The run's own evidence fields did not record because of (1). Fixed (1) and made the evidence record whenever a trailing child exists, including `trailChildStopOffsetTicks` and `targetChildOffsetTicks` relative to the position average, and whether each child links to the other. No verifier was loosened; the next run reports the missing `trailPrice` facts.

Status: **passed 2026-12-21** (attempt 3, release 6c0957b, learning suite `ORDER-07 both sides`, one pause, no findings).

Attempt 3 evidence (Practice MGC, stopTicks 200, targetTicks 300, each verified on the first read in about 0.5 s). Buy: filled 3666.5; SL Sell child `trailPrice` negative 200 ticks, level fill −199 ticks (it had already trailed one tick); TP +300 ticks; TP→SL link only. Sell: filled 3665.9; SL Buy child `trailPrice` positive 200 ticks, level fill +197 ticks (already trailed); TP −300 ticks; TP→SL link only. Both left open for the owner to close, as designed.

Attempt 2 evidence (Practice MGC, stopTicks 200, targetTicks 300). Buy: filled, trailing SL is a Sell child with `trailPrice` **negative**, 200 ticks, stop level fill −200 ticks; TP +300 ticks; TP links to SL, SL does not link back; result `verify-locked`. Sell: SL is a Buy child with `trailPrice` positive, 200 ticks, stop level fill +201 ticks; TP −300 ticks; same one-way link; passed. The provider therefore reports a working trailing child after the fill with the same signed distance as a suspended child (negative for a Sell child). With owner approval (2026-12-21) `bracketChildrenMatch` now requires that signed distance on a filled parent; an unsigned distance on a Sell child no longer verifies. Amending a native trailing exit still assumes an unsigned distance and now fails closed until the trailing-exit lifecycle has its own evidence.

Offline engine harness (`client/utils/practiceScenarioEngine.test.js`): the scenario runner drives the real guarded Practice entry against a fake ProjectX gateway that answers with the attempt 1 book shape (SL re-anchored 3 ticks past the requested distance, one-way TP→SL link). Because `trailPrice` is not yet confirmed, each candidate encoding is a separate case with the current verdict: a positive unsigned distance price verifies on both sides; on a buy, a signed (negative) distance, an absent value or a distance in ticks stays `verify-locked`, sends no second mutation and still records the fixed child evidence. A sell entry's SL is a Buy child, so its signed distance is positive and indistinguishable from the unsigned case. This suggests, but does not prove, that attempt 1's provider did not report a positive unsigned distance; the fake may differ from the provider in other fields. The verifier is unchanged; attempt 2 provides the real values.

## ORDER-08 — One two-contract pair: resize a leg and fill it (discovery, 2026-12-19)

Owner question for Dynamic OCO: can one native OCO pair cover more than one contract and still be split? The public Gateway has no way to attach a bracket to an open position (Order/place brackets only, Auto OCO mode only), so a split must happen inside an existing pair. Two unknowns: (1) does TopstepX accept a **size change on a linked TP leg**, and (2) when that smaller leg fills, does it **reduce, keep or cancel the linked stop**? The SL-across-market gesture needs no probe: it is the same marketable-TP amendment that `nativeExit` already proved (ORDER-06, E-MARKET-CLOSE-01).

Same readiness as ORDER-05/06/07. Three steps, all one mutation each, no retry and no cleanup:

1. `bracketPairEntry` — market entry of **2** contracts with fixed SL and TP (one pair, both legs size 2). Verified with the existing exact filled-bracket reconciler.
2. `legResize` — Order/modify of the TP with `size: 1` only. Outcome classes: `leg-resized-sibling-unchanged` (SL still 2) or `leg-resized-sibling-resized` (SL also 1). A provider rejection stops the run at `submission` (that rejection is itself the answer).
3. `legExit` — the one-contract TP moved 20 ticks through the last price so it fills. Outcome classes: `leg-exit-sibling-reduced` (SL 1, desired), `leg-exit-sibling-unchanged` (SL 2, oversized), `leg-exit-sibling-gone` (no protection left on 1 contract) or `leg-exit-sibling-replaced` (old SL retired, a new one-contract stop).

Any other book keeps the durable lock for existing recovery. **The owner closes the remaining position in TopstepX afterwards**; with `sibling-gone` it is briefly unprotected (Practice only, accepted by the owner). Fixed result fields: `legPositionSize`, `legTargetSize`, `legStopSize`, `legStopSameOrder`, `legObservation`, plus the usual per-route request counts.

**Safety scope.** This is the only exception to the rule that RR never resizes a linked protection order, and it lives in `client/utils/practiceLegDiscovery.js`. Commands are prepared only for an automated scenario action (`scenarioBookKey`) on an attested MGC Practice book of exactly one two-contract pair; the normal chart, ticket and any non-Practice path keep the guard. Retire the steps once the evidence is in. Whatever the result, relaxing the guard in the normal path is a separate change with its own evidence.

```json
{"schema":"rr-practice-automated-v1","name":"Leg discovery buy","steps":[{"op":"bracketPairEntry","side":"buy","stopTicks":300,"targetTicks":300},{"op":"legResize"},{"op":"legExit"}]}
```

Known limitation: a two-contract market order that fills at two prices fails the existing average-equals-fill check and stops at `verify-locked` after step 1; inspect TopstepX and repeat later.

Status: implemented, fixture-tested (`client/utils/practiceLegDiscovery.test.js`); owner Practice run pending.

## ORDER-09 — Native stop entry that triggers (discovery, 2026-12-21)

Question: after a native stop parent triggers and fills, where does the provider put the SL and TP: relative to the fill, or to the trigger price? And how much slippage does a Practice stop get? The answer feeds the strict check and Dynamic OCO.

Same readiness as ORDER-05/06/07. One step, one mutation, no retry and no cleanup:

`bracketStopTrigger`: one native stop entry **3–20 ticks** from the last price, with a fixed or trailing SL and a TP at 100–500 ticks. RR first verifies the pending parent and its two suspended children exactly like ORDER-06. It then only reads the whole account, about once a second for up to `waitSeconds` (5–40), until that parent triggers. It passes when the position is protected by both children of that parent (one fixed or trailing stop plus a limit target, linked). The scenario records fixed facts in ticks, never prices:
- `triggerFillOffsetTicks`: the fill relative to the trigger price (slippage).
- SL: `trailChildStopOffsetTicks` and `stopFromTriggerTicks`.
- TP: `targetChildOffsetTicks` and `targetFromTriggerTicks`.
- Also: `stopChildType`, the trailing sign and ticks, the links, `triggerMs` and `triggerReads`.

Distances are recorded, not judged, until the owner approves a strict rule from real values.

- If the stop does not trigger in time: `trigger-watch` / `stop-not-triggered`, and the order stays working for the owner to cancel in TopstepX.
- If the book after the trigger is anything else: `trigger-book-unexpected`, with the same evidence.
- A passed run leaves the position open for the owner, like ORDER-07; in a learning suite RR pauses after it.

```json
{"schema":"rr-practice-suite-v1","name":"ORDER-09 triggered stops","learning":true,"scenarios":[
 {"schema":"rr-practice-automated-v1","name":"Triggered stop buy fixed","steps":[{"op":"bracketStopTrigger","side":"buy","offsetTicks":3,"stopKind":"fixed","stopTicks":200,"targetTicks":300,"waitSeconds":40}]},
 {"schema":"rr-practice-automated-v1","name":"Triggered stop sell fixed","steps":[{"op":"bracketStopTrigger","side":"sell","offsetTicks":3,"stopKind":"fixed","stopTicks":200,"targetTicks":300,"waitSeconds":40}]},
 {"schema":"rr-practice-automated-v1","name":"Triggered stop buy trailing","steps":[{"op":"bracketStopTrigger","side":"buy","offsetTicks":3,"stopKind":"trailing","stopTicks":200,"targetTicks":300,"waitSeconds":40}]},
 {"schema":"rr-practice-automated-v1","name":"Triggered stop sell trailing","steps":[{"op":"bracketStopTrigger","side":"sell","offsetTicks":3,"stopKind":"trailing","stopTicks":200,"targetTicks":300,"waitSeconds":40}]}
]}
```

Known limits: a stop 5 ticks away only triggers if the price moves that way within the wait, so in a quiet market some scenarios may end `stop-not-triggered`. That outcome is safe, and RR pauses so the owner can cancel the order. A learning suite allows at most 3 pauses, so a four-scenario run reaches the last scenario only if at most three pause (the last one ends the suite without a pause). A stop that triggers before RR's first verification read shows up as a placement finding.

Attempt 1 (2026-12-21, offset 5, quiet market): the buy stop was verified pending but did not trigger in 40 s (`stop-not-triggered`, 35 read-only reads). The owner cancelled it in TopstepX and pressed Continue about 7 s after RR's Live account went briefly not ready (`managed-revision`). The flat check refused without reading. Fixed: the learning-mode flat check now retries its read-only pass about once a second for up to 20 s while the account refreshes, and the pause message names a stop that did not trigger. The example now uses the minimum offset of 3 ticks.

Attempt 2 (2026-12-21, release 338f863, offset 3, wait 40 s): three of four scenarios passed; each stop triggered within 5–23 s.

| Scenario | Slippage (fill vs trigger) | SL from fill / trigger | TP from fill / trigger |
|---|---|---|---|
| Buy fixed | 0 | −200 / −200 | +300 / +300 |
| Sell fixed | 1 tick worse | +200 / +199 | −300 / −301 |
| Buy trailing | 1 tick worse | −192 (already trailed) / −191; `trailPrice` negative 200 ticks | +300 / +301 |

**Finding: the provider anchors both children to the actual fill price, not to the trigger price.** The trailing child uses the same signed distance as ORDER-07. TP→SL is linked one way only.

Sell trailing was refused before sending (`submission-unclassified`, no `Order/place`). The learning flat check had passed, but 0.6 s later the owner's TopstepX close triggered another Live account refresh (`managed-revision`) while RR was confirming, and the engine refused to send. Fixed: the flat check now requires the account ready and flat on two passes about 3 s apart before the next scenario. The sell trailing case is still to run.

Strict rule (owner-approved 2026-12-21, effective once sell trailing passes):
- TP: exactly the fill ± `targetTicks`.
- Fixed SL: exactly the fill ∓ `stopTicks`.
- Trailing SL: signed `trailPrice` of exactly `stopTicks` (negative for a Sell child). Its live level lies between the fill (exclusive) and at most 3 ticks beyond `stopTicks`.
- Anything else stops with `trigger-distance-mismatch` and keeps its evidence. Slippage is recorded, not judged.

Attempt 3 (2026-12-21, release d7a3f46, single scenario): sell trailing passed. It triggered after 20 s with 1 tick of slippage. The SL is a Buy child with a positive `trailPrice` of 200 ticks; its level is +200 from the fill and +199 from the trigger. The TP is −300 from the fill and −301 from the trigger. TP→SL is linked one way only.

Status: **passed 2026-12-21**, all four cases recorded (buy/sell × fixed/trailing). The strict distance rule above is in force from the release that contains it.

## Evidence and gates

- Record exact deployed revision and its five green CI jobs before practical testing; then paste the reviewed finite JSON into RR. Return Copy test result and, if stopped, the sanitized Trading Diagnostics trace. No credentials, account identifiers, raw positions/orders or personal P/L in GitHub.
- Expect one mutation per operation, exact acknowledgement and matching authoritative result before the next mutation. Final independent account-wide empty-book check is mandatory. Record ordinary price/size and trailing outcomes independently rather than assuming parity.
- Results report pending contract quantity and requested/observed trailing distance ticks; native position quantity remains a separate field. Provider evidence outranks fixture expectations; if a mismatch occurs, stop and investigate, not automatic retry or relaxed validation.
- Pending native activation and the active trailing native exit lifecycle remain separate acceptance scopes. Do not use ordinary pending scenarios with attached brackets. Fixed-group inspection already accepts exact filled parent types 1/2/4 once the complete fixed child topology is verified, but that is not evidence of real pending activation. Pending-parent amendment remains unsupported pending evidence. Native trailing exits use a different amendment path and must not be assumed to support fixed-group close.

## Owner-run evidence — December 18, revision 94d390f

- ORDER-02 Limit: passed all five operations, pending size 1 → 2 → 1 → 0, no positions, final independently flat/order-free, each verification one attempt, 14 provider calls per step and 5.635 s complete run. No additional manual action.
- ORDER-03 Stop Market: passed all five operations with the same exact quantities and terminal empty account, one verification attempt each, 14 provider calls per step and 6.611 s complete run.
- ORDER-04 Trailing: placement acknowledged/verified, one unfilled working order, 100 expected versus 102 observed ticks (price movement is not a distance verification failure). Step 2 preview succeeded; confirmation obtained four complete read responses, then stopped before authorization or any Order/modify dispatch. The trace records an update to the same unfilled working type-5 order during the confirmation read, with its provider-controlled stop level changing two ticks and its timestamp advancing 821 ms from the previous priced event. No cancellation was reached. Owner cancelled in TopstepX; independent post-cleanup flat/order-free confirmation not yet received. Exact exception was not captured by the earlier runner's generic category, so this is a strongly supported explanation rather than proven raw exception text.
- Correction: only for a complete flat account with one unlinked unfilled standalone trailing entry, project the exact stable identity, status, side, quantity, fill, distance, creation/tag, links and scope; exclude the moving trigger and update timestamp from the scenario book and review/confirmation key. Apply to exact selected trailing amend/cancel only, with the existing live-market/authorization/send/reconcile safeguards. Do not ignore timestamp/price changes in ordinary pending, linked protection, additional-order or position contexts. Record exact allow-listed local failure categories in results and traces; unknown error text remains omitted. Local regression 131/131 passed including continuously moving trigger/timestamp, changed stable facts, ordinary manual reviewed trailing controls, trace sanitization and previously tested scenarios. Hosted CI and real owner-run trailing re-test required; no autonomous retries.
- ORDER-04 Trailing re-test, revision 07479a0 (December 18, after the stable-review correction): passed all three operations. Step 1 placed one unfilled trailing entry, 101 expected and 101 observed ticks; step 2 amended the same order to 150 expected and 150 observed ticks (provider stop level moved accordingly); step 3 cancelled it with terminal zero-fill evidence. One verification attempt each, one provider mutation per operation, 14 provider calls per step and 4.232 s complete run. The final independent account-wide read was flat and order-free, which also closes the earlier post-cleanup confirmation. No trace events were dropped and no order or position was rejected. This run observed no trigger movement during its confirmation reads, so it accepts the lifecycle but does not by itself exercise the moving-trigger correction; keep that regression covered by the local tests and treat a future movement during confirmation as new evidence.

ORDER-08 attempt 1 (2026-12-21, release 23af92a): step 1 passed (two-contract market entry filled at one price, one pair with TP and SL both size 2, TP→SL linked one way). Step 2 stopped at preview with zero requests: the guarded device session's preview allowlist did not include the leg discovery kinds (the earlier fixture tests used the engine directly). Fixed by admitting `nativeLegResize`/`nativeLegExit` there (they still require the exact scenario book key) and adding `practiceLegEngine.test.js`, which runs the whole scenario through the guarded session against a fake gateway. No provider evidence on leg resizing yet.

## ORDER-11 — Independent TP/SL orders beside Position Brackets (discovery, 2026-12-23)

Status: tests 1–4 passed at the provider for Buy and Sell on 2026-12-23 (release 9e863ba); test 5 passed for Buy on 2026-12-23 (release b9644cd); test 6 passed for Buy (release a641b53) and Sell (release 6801df4) on 2026-12-23; test 7 for Buy (release 2357882) on 2026-12-23. Decides whether a client-managed Dynamic OCO with an automatic Position Bracket as safety net is viable (proposal, not decided).

Setup: Practice, MGC, flat. TopstepX in Position Brackets mode with the automatic bracket on and Risk well beyond the 100-tick test orders (suggested $500). Developer tools → Independent order tests. Entry side is selectable. RR must stay in the foreground; leaving it stops the test and closes everything.

1. **TP closes the position:** 2 contracts, separate SL and TP; the TP is moved through the market. Does the separate SL disappear?
2. **Reduce, then close:** do the separate orders shrink or cancel after a partial close and after a full close?
3. **Automatic stop beside separate orders:** does the native stop stay, and match 2 → 1 → 2 → flat?
4. **Leftover order opens a reverse position:** the separate TP left after a close is filled. Does the reverse position get a native stop of the right size?

RR only observes; it does not coordinate the orders. "Still working" is concluded after a 5-second watch, so slower provider changes would be missed. Every test starts from a verified flat account and ends with Close all; an unverified flat account stops the run.

5. **Native stop when scaling to 10:** no separate orders. Open 1, add to 2, 5 and 10, recording the native stop distance; ask to move that stop to 150 ticks (200 if it is already there); reduce to 5, add 1, close. Where does the stop go, can RR move it, and does it stay?

Results, tests 1–4 (Risk $500; identical for Buy and Sell):

- Separate orders are never managed by TopstepX: they kept their size after a reduction and kept working after the position closed. RR must resize and cancel them itself.
- The native bracket stayed beside them, matched 2 → 1 → 2 and was cancelled at the close.
- A leftover TP opened a reverse position, which got its own native stop of size 1. The leftover SL was still working and could have added to that position.
- The amount is for the whole position at opening: 250 ticks for 2 contracts, 500 for 1. It stayed at 250 ticks after reducing to 1. 20 contracts opened at once would therefore be about 25 ticks (calculated, not observed).
- Close all reached a verified flat account in one round all eight times.

Result, test 5 (Risk $500, Buy): the stop stayed at 500 ticks from the first entry while adding 1 → 2 → 5 → 10. RR moved it to 150 ticks through Order/modify; it stayed there after reducing to 5 and adding 1, always matched the position size, remained the same order, and was cancelled with the native TP at the close.

**Direction approved by the owner (2026-12-23), pending test 6:** the native Position Bracket carries the outermost SL and TP; RR places and coordinates separate orders only for inner split levels. The current Auto OCO implementation stays until the new one is proven.

6. **Native bracket as the outer SL and TP:** open 10 at once; move the native stop to 150 and TP to 200 ticks; let a separate TP take off 4; remove the native TP; add 1; close. Is the opening distance about $500 ÷ 10 = 50 ticks, can the TP be moved and removed on its own, and does the bracket follow a separate TP fill?

Result, test 6 (Risk and Profit $500):

- Buy, complete: opening 10 at once put the native stop and TP at 50 ticks. RR moved them to 150 and 200. When a separate TP took off 4, both shrank to 6. Removing the native TP left the stop, and adding 1 grew the stop to 7 without bringing the TP back. Nothing was left after the close.
- Sell, partial: opening distance and both moves confirmed. The separate TP, moved 10 ticks through the market, did not fill within 20 seconds, so the later steps were not reached. Close all then reached flat in one round. The Buy fill had also been slow. Cause unknown; test 6 now waits 60 seconds and records the timing. Do not use a TP moved through the market as the fast exit; use a market close.

**Open risk for the approved direction.** The native stop always has the full position size, so inner SL + native stop is more than the position. If both trigger before TopstepX shrinks the native stop, too much is sold and a reverse position opens. This conflicts with the December 10 rule never to let combined exits exceed exposure (LIVE-TRADING-ROADMAP.md) and must be decided by the owner. TPs overlap in the same way.

7. **Inner SL and native stop hit together:** 6 contracts, inner SL for 3 at 8 ticks and the native stop at 9 ticks from the market; wait for a normal move to trigger them; up to three rounds. A reverse position proves the risk. Clean rounds do not disprove it.

Result, test 6 Sell, complete (release 6801df4): same as Buy. The separate TP filled 4.6 seconds after TopstepX answered; RR waited 0 ms for a price and got its answer in 0.2 seconds, so the delay was in the fill, not in RR.

Result, test 7 first attempt (release 6801df4, Buy): no answer. The market did not fall 8 ticks within 90 seconds in round 1; the owner stopped round 2. Close all reached flat. The owner saw orders disappear from the chart while unrealized P/L stayed, with TopstepX flat. The test read the account about 85 times a minute (two requests each), which most likely delayed RR's own account updates (inferred from the code, not measured). Test 7 now reads every 2 seconds, uses 4 and 5 ticks and follows the market.

Result, test 7 (release 2357882, Buy): 3 of 3 rounds closed cleanly with no reverse position and no leftover inner SL. The position went from 6 to flat between two reads about 2 seconds apart, so the exact order of the fills is unknown. This does not cover a price gap. Design: DYNAMIC-OCO-POSITION-BRACKETS.md.

8. **How far the native SL and TP can move:** 1 contract; move both to 1,000, 2,500, 5,000, 10,000 and 20,000 ticks, each side until its first refusal; add 1; move both back to 150 and 200; close. Decides how "no SL" and "no TP" work in the new Dynamic OCO. Fixture-tested only.

Result, test 8 (2026-12-24, Buy): TopstepX accepted 1,000, 2,500, 5,000, 10,000 and 20,000 ticks for both the SL and the TP, and both were read back at the requested price. Adding 1 grew both to 2 and left them at 20,000. Both moved back to 150 and 200, and both were gone after the close. A limit above 20,000 was not looked for. Sell was not run.

### Tests 9–14 — waiting entries (2026-12-25)

Status: tests 9–13 passed at TopstepX on 2026-12-28 (release cdc5565, entry side Sell); test 14 not answered yet. Same panel, Developer tools → Independent order tests; no JSON. They use the order engine of normal trading (`practiceBracketTrading.js`) with plans kept in memory, wait for an ordinary fill a few ticks from the market and move closer while the market stays away. 1 or 2 contracts, SL 60 and TP 90 ticks. Unlike tests 1–8 they have a pass or fail, and what did not pass can be selected on its own.

9. **Limit entries**, buy and sell. 10. **Stop entries**, buy and sell. Does TopstepX add both native orders at the fill, and does RR put them at the plan?
11. **Both directions waiting:** the opposite order stays after the fill and after a close that RR did not make.
12. **Adding:** lines stay and grow; orders that would add go, for a close with RR and one outside it.
13. **Filled while RR was closed:** RR does nothing for 12 seconds. This is not a real closed app.
14. **Turned around by a larger order:** does the new position get its own native orders?

Not covered: dragging on the chart, a locked phone and its message, and partial fills, which cannot be forced with so few contracts (one that happens is noted).

Result, 2026-12-28 (Risk and Profit $500):

- A limit or stop entry that fills gets both native orders from TopstepX, at $500 ÷ size (250 ticks for 2, 500 for 1). RR had both at the plan about 0.7 seconds after it started.
- Opposite orders stayed after the fill and after the close. Orders that would add went, for a close with RR and one outside it. Adding left the lines at their prices and grew them.
- After 12 seconds without RR the native stop was in place, and RR then set the lines.
- Test 14 stopped early: TopstepX refused to move the waiting buy stop to 2 ticks above the last trade. The reason was not recorded. Likely the ask was already there; the last trade is not the bid or ask. The test now records the answer and tries again further away.
- During the run the account view was outdated for up to a minute. The tests sent up to about 250 requests in 60 seconds (measured offline), and TopstepX allows about 200 for everything together, so the server's own reads were probably refused. Not confirmed from a trace. Tests now wait between orders and stay near 105, so a full run takes longer.

### Test 15 — trailing stop with a Position Bracket (discovery, 2026-12-28)

Status: run at TopstepX on 2026-12-28 (release d7d3494, Sell), answered. Decides how trailing stops work once RR supports Position Brackets only (Auto OCO, which carried the old trailing SL, is planned to go). Same panel, Developer tools → Independent order tests, shown first.

Setup as for tests 1–8: Practice, MGC, flat, Position Brackets with the automatic bracket on, Risk $500. 1 contract at market; the native stop starts about 500 ticks away.

1. Ask TopstepX to turn the native stop into a trailing stop: `Order/modify` with `trailPrice` 100 ticks behind the market. Record whether it was accepted and what the order is afterwards (stop, trailing, gone).
2. Only if it is still a plain stop: place a separate trailing stop (`type 5`, 1 contract, 100 ticks behind). Record its type, distance and size, and the native stop beside it.
3. Follow the trailing stop, reading every 2 seconds, until the market has moved 5 ticks our way or a minute has passed. "Follows" means the stop moved at least 1 tick our way; a market that moved less than 5 ticks is an unclear answer to run again (shown as not passed).
4. Close the position and watch: is the trailing stop gone, or still working? Close all ends the test.

What the answers mean: if step 1 works, TopstepX trails the position's own stop on its servers, also when RR is closed. If only step 2 works and TopstepX cancels it with the position, a separate trailing stop is usable beside the bracket. If it is left after the close, RR must cancel it, the same risk as the separate orders in tests 1–4. If neither trails, RR has to move the native stop itself, which only works while RR is open.

Result, 2026-12-28 (Sell, 1 contract; the native stop and TP were 1,000 ticks away):

- TopstepX refused to turn the native stop into a trailing stop: error code 3, "not permitted". It stayed a plain stop.
- A separate trailing stop was accepted at 101 ticks (the market moved a tick between reading the price and sending). The native stop stayed beside it with size 1.
- It followed the market: 6 ticks for a 6-tick move, seen as one change in about 2 seconds. A single short sample.
- After the position closed TopstepX cancelled its own stop and TP, but the separate trailing stop kept working. RR must cancel it (Close all did, in one round).
- Not tested: Buy, resizing it when adding or reducing, moving its distance while in a position, and the trailing stop itself closing the position.

