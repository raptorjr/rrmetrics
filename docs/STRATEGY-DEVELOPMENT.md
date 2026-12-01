# Strategy development and management

Status: stage 1 — shared strategy catalogue, grouped conditions, drafts and immutable published versions. Strategy selection, order execution integration, post-trade review and version analytics are not implemented yet.

## Shared Strategy page

The main Strategy sidebar entry is independent of the selected real/virtual account mode. Strategies is the default tab. General rules retains the existing journal-wide trade/day rule workflow; Analytics retains recorded general-rule adherence counts. The same catalogue will be usable by virtual practice, classic backtesting and real-trade review. No strategy is mandatory or applied automatically.

Create a named strategy, describe its idea and save a draft. The editor supports ordered conditions in Market context, Entry conditions, Trade management and Exit conditions. Each has a stable version-local ID, a label, optional clarifying notes and Required, Optional or Prohibited classification. Required means the condition should be present; Prohibited means it should be absent; Optional provides supporting evidence. The editor supports reordering within each group. Include overall strategy notes and a version change note. Strategy screenshots/attachments are deferred.

The draft stores a minimum optional-confirmation percentage (integer 0–100; 0 when there are no optional pre-entry conditions) and assistance preference (Record only, Warning or Enforced). Defaults are 0 and Record only. Only context/entry conditions participate in future entry eligibility; management/exit conditions are for subsequent review. These settings are saved for future integration, not applied to orders in stage 1.

## Version lifecycle and evidence

A strategy has a durable identity, one editable saved draft and zero or more immutable published snapshots. Repeated draft saves do not create published versions. Publishing the saved draft allocates the next sequential version, records its source version if any, and clears the draft. A new draft can start from any published version, not only the latest. Editing/discarding that draft cannot change a published snapshot. Published definitions include their historical name, ordered conditions, notes, thresholds and enforcement preferences. Never auto-upgrade a future assignment or relabel historical evidence when a new version is published.

Archive/restore is reversible and preserves all published versions and saved drafts; there is no hard-delete API. An unpublished-only strategy can be archived; a saved draft of a published strategy can be explicitly discarded. All mutations are owner-scoped and optimistic revision checked, including archive and restore. Maximum 100 active strategies per user, 200 published versions per strategy and 100 conditions per definition. Storage is additive and idempotent, with catalogue CRUD under /api/strategies. No changes to trades, replay checkpoints, account state or TradeCanvas.

## Legacy general rules

Legacy trade/day rules remain separate from named strategies and are not automatically copied into a new strategy or retrospectively assigned a version. Existing check IDs, labels, states and references remain unchanged. The former DELETE action now archives a rule, excluding it from active checklists while preserving historical trade/day check records. Restore from General rules. A rule with existing recorded checks cannot be relabelled; archive it and add a new rule to avoid changing historical meaning. New checks require an active owned rule of the correct type and an owned trade for trade checks. Existing check toggling remains retrospective; shared checklist UI distinguishes Unanswered, Followed and Not followed. Historical archived checks remain in storage and legacy aggregate counts; restore the rule to see it in active checklists. No invented assessments.

The legacy analytics endpoint supplies recorded counts but not all richer historical UI fields (win rates, profit factors, combinations, account/evaluation filtering). The tab uses an honest count/adherence fallback including archived rules, labels it as journal-wide real-account checks, excludes missing checks and shows unavailable for no observations. Existing richer frontend code is retained pending verified analytics; no unverified profitability comparison is displayed in the fallback.

## Subsequent stages

1. Shared catalogue and immutable version storage (implemented; browser acceptance required).
2. Explicit selection of published strategy version, voluntary pre-trade checklist with true/false/unanswered states, contextual optional threshold, record-only/warning/enforcement, persistent draft checklist and entry snapshot. Ensure pending orders snapshot intended evidence at order placement, distinguish fill and order time, and preserve reductions/exits. Define how scale-ins and strategy changes while trading work before execution integration.
3. Post-trade review, hide unrevealed candles, separate original entry observations from retrospective assessments; no hindsight rewriting. Preserve missing data as unknown.
4. Adherence/strategy comparison and Trading Quality: separate financial results from adherence; condition-level evidence, sample sizes, uncertainty, different instrument/currency/position-size effects, and overfitting. Do not treat correlation as causation or equate profitable trades with sound decisions. Imported trades without original observations are not rule violations.
