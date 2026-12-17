# Live communication milestone — COMM-01 (2026-12-17)
Baseline da9b3f35, shared Babylon instructions 6ae3761. The latest owner report before that candidate observed 1.662 s between provider order timestamps and browser receipt for one entry batch. This is not measured Babylon transport latency; provider and browser clocks may differ. User relay already wakes on events with 25 ms coalescing, so do not assume the protocol is the cause.

## Current batch
- Shared User Hub timestamps callback entry before provider authorization and synchronous import observation; measure observer and per-consumer fanout elapsed on the server's monotonic clock.
- Per-browser SSE frame sequence, bounded timing aggregate (first/last hub observation, emit wall time, count and max observer/fanout durations), including heartbeats. Detect sequence gaps/duplicates and mixed version framing; existing unversioned streams remain accepted. A new HTTP stream restarts sequence, **not** provider continuity proof. Existing baseline and recovery required.
- Client trace captures frame receipt, parsing/validation time, cross-host wall delta (can be negative), server queue durations and projection publication time. Not actual React paint or exact socket arrival. No clock synchronization assumption; no secrets, raw IDs or payloads in new trace fields.
- Publish projected order/position state and stream diagnostics in one client update rather than two; preserve existing safety, authorization and stale handling. Preserve explicit terminal filled/trail price facts already validated by the provider normalization; do not manufacture absent fields.
- Measure local reserve/release HTTP duration, separately from existing authorization and provider requests. No additional provider requests or mutation retries. No proxy config changes.
- Acceptance: synthetic sequence/gap/legacy/heartbeat, bounded data and timing stage tests; full CI. Owner may collect a normal existing Practice scenario trace or read-only activity after deployment; no repeat just for previously accepted trading capability. Compare actual times before proposing transport redesign.

## Next milestones
COMM-02: measure provider source → Babylon hub observation (clock-dependent), hub → write (same-host), write → browser (clock-dependent), frame → projection, proxy buffering and server event-loop lag. Determine source of long tail before optimizing. Verify actual LAN RTT and clock offsets locally when authorized. Evaluate event-driven market relay and separate rendering workload if measurements justify.
COMM-03: versioned shared account event retention with scope/epoch/cursor, bounded replay and fresh baseline on any gap, restart or revocation; never replay trading commands. Cross-device reservation push and compatible authorization/reservation consolidation only after explicit guard review and tests.
Goals: local event delivery p95 <30ms on LAN, auth <20ms, brief interruption recovery <500ms when complete authorized evidence exists, typical provider actions <10 calls. Aspirational, not current measurements. Provider limitations and device auth unchanged.


## COMM-01 Practice evidence — 2026-12-17 14:30 UTC
Owner supplied successful two-entry/full-close scenario with the new relay diagnostics, after approval of b441b53 (CI 50075127638, 1469 passed, one skipped, five jobs successful). Runtime SHA not independently queried; new fields and matched verification corroborate the candidate. Six nonempty frames (3–8) plus two connection frames, no gaps, dropped trace events, rejected rows or unsafe flag. Observer max per frame 0.011–0.282 ms, fanout max 2.325–5.730 ms, oldest queued observation 4–32 ms, newest 4–9 ms. Emit-to-client wall delta 21–38 ms, not clock-calibrated one-way latency; decode 0–1 ms, synchronous projection 0 ms at browser timer resolution (not React paint). No recurrence of E26 delayed delivery; one short sample cannot establish tail reliability or locate earlier delay. Cold baseline 2631 ms; controls ready at document 4218 ms. Prior baseline 13481 ms is not a controlled comparison.

Local critical-path calls stand out:
| Action | Initial reserve ms | Authorization ms | Verification reserve ms | Release ms | Local total ms | Action total ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Entry | 640 | 76 | 100 | 360 | 1176 | 1570 |
| Additional entry | 79 | 130 | 96 | 73 | 378 | 786 |
| Full two-unit close | 83 | 81 | 70 | 75 | 309 | 795 |
These sequential observed round trips total 1863 ms, about 54% of the 3481 ms complete scenario; no server-side route breakdown or clock calibration yet. First reserve 640 ms, release 360 ms; do not attribute to SQLite, network, proxy or scheduling without evidence. Prioritize COMM-02 instrument reserve/auth/release at server boundaries and examine duplicate same-nonce reserve on verification, safe consolidation of fresh authorization with ownership checks, and avoidance of unnecessary serial release/read round trips. Maintain exclusive cross-device reservation, durable uncertainty/recovery, authorization/revocation at dispatch, no mutation replay; no blind lease TTL or bypass. Measure with synthetic fixture and next useful owner test rather than repeat E29. Keep resumable event retention as separate COMM-03 milestone. No proxy changes or provider actions by agent.
