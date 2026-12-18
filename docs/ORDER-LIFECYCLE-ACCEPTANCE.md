# Practice order lifecycle acceptance

Status (2026-12-18): **ordinary Limit and Stop Market price/quantity/cancel provider accepted; standalone trailing entry lifecycle (place, distance amendment, cancel) provider accepted on revision `07479a0`; attached pending limit parent with fixed SL/TP (ORDER-05a) provider accepted with unreported child prices; stop parent with trailing SL (ORDER-05b) not yet performed.** The Stop Market runner extension `ae70580` passed all five CI jobs (run 50182371576). The next extensions cover quantity amendments, trailing entries, and pending attached-parent cancellation. Do not treat the mocked transport as evidence that the provider supports a particular operation.

Use the existing locally initiated **Automated Practice test** panel, only on the owner's personally selected, eligible Practice account and exact active delivery. Disable native brackets for these ordinary scenarios. Start flat and free of every working/suspended order, verify that state in TopstepX, keep RR in the foreground, and run one reviewed JSON plan once. Pending orders can fill unexpectedly; the owner retains control and monitors TopstepX. No background execution, replay, auto-cleanup, or live/Combine/XFA/funded-account use. If the run stops, inspect the provider state before any further test. Do not rerun an uncertain action. This procedure does not authorize a provider mutation or deployment.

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

ORDER-05a (fixed SL, limit parent, MGC Practice) **passed** on a build containing `0e7281a` (all five push CI jobs, run 50314779780; runtime SHA not independently queried). History: the first owner run stopped at verification, the new failure diagnostics identified `invalid-order` on `Order/v2/query` (the provider reports no prices on a resting parent's suspended children until the parent fills), and the owner approved accepting unreported prices on suspended, parent-linked children only. Passing run: step 1 placed one working parent plus two suspended children, verified (3 orders, 2 suspended, `childPriceEvidence: unreported`, single attempt, 486 ms); step 2 cancelled only the parent and verified `cancelled-with-linked-orders` with exact terminal evidence for both children, then the final independent read was flat and order-free. The stream showed the parent cancelled and both children terminally cancelled. **Limitation:** the TP/SL distances were not confirmed by the provider (children unreported); a TopstepX screenshot of the same setup showed the expected levels. Fixed-SL pending bracket on a limit parent is accepted. ORDER-05b (stop entry with trailing SL) first run: parent and two suspended children placed and acknowledged, then verification stopped on a reported trailing-child price that failed the distance check (`bracket-child-price-invalid`); the run left the orders for manual cleanup in TopstepX. Encoding diagnostic added; not accepted yet.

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
