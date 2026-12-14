# Dynamic OCO acceptance

Updated 2026-12-14 · Practice only · **Hold normal release**. Next run **A**. Source reviewed at `8d6ea63`, shared Babylon guide `17778fe`. Record the actual installed build separately for each run. The repository head alone does not identify the running client.

The [Live roadmap](LIVE-TRADING-ROADMAP.md) contains the original December 10 design and December 11 observations. This ledger tracks what remains. A passing fixture proves the tested code path only. A provider pass requires matching TopstepX and RR evidence for the stated scope. Preserve prior passes unless a dependency changes or contradictory evidence appears.

## Coverage

| ID | Capability | Implementation | Automated evidence | Topstep Practice evidence and remaining gate |
| --- | --- | --- | --- | --- |
| P0 | Ordinary pending limit | Available | Outside this run | Passed Dec 14, one Micro Gold buy 3680.0 → 3675.2 → trader cancelled, same ID, no fill, flat and empty. Exclude from OCO proof. |
| P1 | Fixed one-contract Auto OCO units | Experimental, one at a time, cap three | Entry, signed offsets and preflight | Dec 11 long add after 2ae9d00 and two shorts after 66d624d. Two distinct groups with four children. Reuse as setup. |
| P2 | Combined labels, single TP/SL splits, exact-tick merge | Implemented for eligible books | Overlay and move tests | Dec 11 TP exact amendment, SL visual evidence, Practice merge with four exits and two verified groups. Preserve one-tick separation. No standalone repeat. |
| A | Whole level, two units | Sequential price amendments | Planner, batch guard, receipt and capacity | A1 grouped TP passed in Practice. Grouped SL pending. |
| B | Cross one rank with distinct opposite prices | Bounded planner | Both directions and both exit types | Verify actual two-step reassignment and inverse pairing. A simple split or merge cannot prove this. |
| C | Three units and request headroom | Up to three steps, observed budget and short-lived parent proof | Transport counts, cooldown, stale proof, partial completion | Last documented failure after e2781e2 stopped at 1/3 with mirror HTTP 429. Exact source of traffic unknown. Require clean 3/3 on current build. |
| D | Provider fill and sibling cancellation | Native linked pairs | Entry, target and evidence checks | Dec 11 long TP then SL consumed only their respective groups. Check after rearrangement, opposite direction, and broker operation without RR intervention. |
| E | Intentional partial and final exit | Guarded existing TP amendment | Target terminal variants and delayed verification | Delayed long 2→1 verified, short 1→0 verified after f5b7576. Short partial observed but complete corrected report missing. Verify short 2→1 and long final via RR as opportunities arise. |
| F | Unknown outcome, interruption, external edit, expired review | Durable interlock, scoped recovery, no automatic resend | Guard and move fixtures incl. 429 after one verified change | Capture naturally occurring exceptions. Still need provider reconciliation after external change and independent proof of surviving protection. Never deliberately induce outages with exposure. |
| G | Normal Dynamic OCO workflow | Incomplete | Normal UI end-to-end coverage pending | No release. Integrate safe entry, add, split by quantity, merge, reduce and close in shared workspace. Validate partial entry, unequal fill anchors, multiple fills, cancellation and recovery before removing experimental controls. |

**Rejected approaches.** Practice dedicated partial close left four exits for one unit. Dedicated full close left four exits while flat. Opposite Auto OCO entries increased exits from four to six to eight. Keep these paths out of Dynamic OCO. The separately observed TopstepX UI Close cleared a short book once. Never infer API cleanup from it. No synthetic siblings, automatic rollback or standalone reverse entry.

## How to run a batch

The operator controls all provider mutations locally. The observer reads the two tabs and RR's read-only provider inspector. Keep the Practice account and exact delivery fixed. Check fresh account data, a flat account with zero orders at session start, matching account history, working connections, no recovery lock and provider Auto OCO mode. Position Bracket mode does not qualify. Only the operator may change provider settings. Respect every eligibility check and confirmation. An expected Ineligible label alone is not a synchronization failure.

1. **Setup checkpoint.** For A use two independent same-direction one-unit fixed native entries. Operator chooses side and distances. Verify each entry before adding another. Expect one pair after the first, two filled parents and four working exits after the second. If necessary align TP prices using the accepted merge gesture. Stop for a baseline with a combined TP ×2. Never infer identity from a label.
2. **A · Group movement.** Drag the whole TP line to a distinct valid non-marketable level. Verify 2/2 amendments, same position identity, size, side and average, same two TP IDs at the destination and unchanged SLs. If both stops share a level, repeat on the whole SL with TPs unchanged. Preserve a volume-two level through both amendments. Never move protection solely to force a fill.
3. **B · Reassignment.** Reuse a verified two-unit book when practical. Establish two distinct targets and stops with nearest target paired to farthest stop. Move the nearer target beyond the farther one without merging. Verify two same-side price changes and both untouched stop IDs/prices. Check the resulting pairs by parent. Mirror on SL and cover the other direction in a later run. Record unsupported paths separately.
4. **C · Previous failure.** Only after A and B. Confirm three parents, three pairs and a combined level of three. One whole-level drag must complete 3/3 with six intact exits. Record request counts, verification source, latency and any cooldown. No rapid stress loop on provider.
5. **D/E · Exit checkpoint.** Reuse the confirmed book when safe. Distinguish natural fills from deliberately amended existing TPs. Verify exact filled child, cancelled sibling with zero fill, farthest opposite reduction, unchanged survivors and two working exits per remaining unit. Recheck after each exposure change. At the end verify zero positions and zero working or suspended orders across the account. Operator retains control of cleanup in TopstepX.
6. **F/G · Release gate.** Cover ambiguous responses, fill between steps, foreign edits, unavailable stream, reload, competing device and rate limits in fixtures first. Record independent native protection evidence. Require a normal user-facing workflow, actionable partial-progress feedback, appropriate saved preferences, no stale controls, verified rollback-free recovery, CI and explicit review before widening scope. Until then keep Practice restrictions.

**Batching.** During an agreed observation window the operator can perform related price gestures without a chat reply between them. Wait for each verified result and visible provider update before proceeding. Preserve each intermediate result with a time-stamped capture or a redacted RR verification report before the next preview replaces it. If observation misses a transition, mark it unobserved. A final book cannot prove a transient sequence. Pause between exposure changes and before a new batch. No background observation between chat turns.

**Stop immediately** for a fill outside the planned exit, mismatch, stale state, disconnect, missing protection, rejection, partial progress, throttle or uncertain outcome. Check TopstepX first. Do not repeat a gesture, send compensating orders or clear a lock based on the chart. Use read-only recovery and record verified progress separately from a possible in-flight step. Never wait for chat to manage an exposed position.

## Evidence log

Append one row per observed gesture. Use stable local aliases for orders and parents, never credentials, full account IDs or raw payloads. Record date/time zone, deployed build, delivery, side, quantity, before/after child prices and links, planned and verified steps, provider status, RR result, exceptions and final account state. Mark partial or missing observations explicitly.

| Run | Observation | Decision |
| --- | --- | --- |
| 2026-12-14 P0 · Oslo | Operator submitted, modified and cancelled. Observer matched both interfaces and refreshed provider evidence. | Passed ordinary lifecycle only. |
| 2026-12-14 F · local | 47 focused Node tests passed including new two- and three-unit 429 cases between steps and after the second send. | Fixture evidence only. No new provider action. |
| 2026-12-14 A0 · 20:25 Oslo · installed build unknown | Auto OCO mode confirmed. MGCG27 long ×2. TopstepX fills P1 3685.1 (20:25:42), P2 3684.8 (20:25:53). P1 TP 3695.1 / SL 3675.1, P2 TP 3694.8 / SL 3674.8. RR and provider child IDs matched. Inspector confirmed two filled parents, two one-sided linked pairs ±100 ticks, four open sells of one, zero child fills. | Baseline passed. Whole-level move pending. UI-01 observed RR labels fixed Limit and Stop Market children with “Trail distance” ±10.0. Investigate display mapping separately. |
| 2026-12-14 A1 · Oslo · installed build unknown | MGCG27 long ×2, displayed average 3685.0 unchanged. Operator merged then moved TP. RR reported exact 2/2. TopstepX and RR showed original P1 and P2 targets both open at 3695.8 (+7/+10 ticks from A0), original stops 3675.1 and 3674.8 (zero change), four sells ×1. Inspector confirmed both parents and pairs, unchanged child identities, no group or position change. | Grouped TP passed. Intermediate merge price unobserved. Grouped SL pending. |

## Source and backlog

- [Ticket](../client/components/pages/PracticeEntryTicket.jsx), [overlays](../client/utils/liveNativeUnitOverlays.js), [planner](../client/utils/practiceNativeUnitMove.js), [execution](../client/utils/projectxPracticeExecution.js), [admission](../client/utils/practiceNativeBatchCapacity.js).
- Focused suites in [client/utils](../client/utils/) — practiceNativeUnitEntry, practiceNativeUnitMove, practiceNativeTargetExit, coordinatedPracticeGuard and liveNativeUnitOverlays. Full CI remains a separate check.
- **SYNC-01 · backlog, cause unknown.** Background RR showed stale account values and paused entry. Foreground data recovered. Capture visibility, data age, connection events and request status before inferring throttling. Keep the stale-data block.
