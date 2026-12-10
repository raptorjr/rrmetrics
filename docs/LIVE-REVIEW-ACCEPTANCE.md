# Live review deployment acceptance (December 10, 2026)

## Baseline and safeguards
- Branch: development; 545c033 verified full CI (953 pass, zero fail, one skip). Verify the latest candidate's CI before deployment. Use the established Babylon ./update procedure only after approval; no local runtime inspection or deployment performed here.
- Keep original trading records and provider account selection intact. Test with Practice only; do not place real-account orders for acceptance.
- Use an already imported completed trade first, and optional Practice transactions during ordinary user testing. Confirm chart source is exact delivery; no adjusted continuous-history substitution.

## Suggested acceptance sequence
1. Open Virtual Trading and verify existing multi-chart layouts and review controls remain available. Review an already saved Virtual trade; test decision navigation and original drawing snapshots where present.
2. In Live, select the intended physical Practice account. Open a completed imported trade from history. Confirm entry/exit prices and quantities against its execution rows, then navigate backward and forward. The chart must not show future candles or execution markers. Missing exact local archive should be explicit and never prevent notes.
3. Save a draft note; close and reopen. Select a published strategy version, record a retrospective answer and mark reviewed. Confirm the history label updates. Edit a note and test the discard prompt; cancel must preserve the draft.
4. During ordinary Practice testing, optionally select a strategy, answer an entry condition and draw on the exact contract. After an acknowledged RR entry, verify original evidence saves and only the unchanged checklist clears. Inspect order latency details (original evidence capture, fresh state, authorization, provider acknowledgment); compare repeated observations, not one market-order fill.
5. While a Practice position is open, test management or exit-condition observations once a fresh matching execution-history snapshot is available. If unavailable, do not manufacture evidence or increase provider polling to force it.
6. After the trade is closed and imported, review the original submission and management stages. Original answers must be read-only and distinct from retrospective assessments. Partial fills should not invent duplicate submissions. Exit conditions are manual observations, not proof of an exit order.
7. Check that a review cannot be saved under a different connection/account and that Live lock closes the workspace. Verify no new order actions occur merely by opening history or reviewing charts.

## Known boundaries
- Original drawings/checklist: RR-originated acknowledged Practice entries only. Lost acknowledgments, external submissions and optional storage failures cannot be reconstructed.
- Management: recent matching snapshot, exact ordered execution prefix; stale/corrected prefixes excluded. On-screen latest answers are panel-local.
- Automatic exit execution association is not implemented: close/reduce acknowledgments do not return a closing order ID.
- Review context: exact locally archived 1m data up to 24 hours before each decision, only completed base bars. Missing archive or forming candles remain unknown; original indicators and layout are not reconstructed.
- Retrospective entry assessment is trade-wide, not per scale-in. Practical latency and real Babylon rendering remain unverified until user acceptance.
