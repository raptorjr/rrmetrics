# RR Metrics — AI Development Guide

This document is the durable project context for ChatGPT, Claude Code, and other AI development tools. It exists so a new development session can resume work without losing the project's rules, architecture direction, operational constraints, or collaboration agreements.

**Read this together with the repository-root `AGENTS.md`.** The code and current GitHub state remain authoritative; this guide is not a substitute for inspecting them.

## 1. Repository identity and branch model

- Repository: [raptorjr/rrmetrics](https://github.com/raptorjr/rrmetrics)
- Active fork development branch: `development`
- `main` is kept aligned with upstream Snoe0/rrmetrics; fork-specific features belong on `development`.
- This is a public fork. Preserve upstream attribution and avoid accidentally mixing fork-specific work into the upstream-aligned branch.

At the start of every session, inspect the current branch, working tree, latest commit, recent history, and CI. Historical handoffs and this document may be out of date.

## 2. What the project is

RR Metrics is a self-hosted, local-first trading journal and analytics application. The fork adds and develops functionality around Topstep/ProjectX imports and reconciliation, trading analytics, Dashboard and Analytics tile customization, calendar and display preferences, and related workflows.

The application is deployed by the user on an Unraid server using Docker Compose. The repository also supports the normal Node.js development workflow. Do not assume that upstream's generic installation instructions describe the user's production deployment.

## 3. Technology and architecture

Verify details against the current source before making architectural changes. The known foundation includes:

- Server: Node.js 22+, TypeScript, Hono, `tsx` (the WebAuthn verification dependency requires Node 22).
- Database: local SQLite through `better-sqlite3`; user data persists in the mounted data directory.
- Client: React 19, JSX, Tailwind CSS, webpack.
- Broker integrations: service/API clients, server routes, persistence modules, and scheduled refresh/sync processes.
- Runtime deployment: Docker Compose on Unraid, with persistent application data mounted outside the container.

Useful commands (confirm package scripts and current configuration before relying on them):

```bash
npm install
npm run dev
npm run build
npm run build:watch
npm test
cd server && npx tsc --noEmit
```

The project has a test command in `package.json`; do not repeat older documentation that says there is no test suite. Run the relevant tests and checks for the code being changed.

### Running checks on Babylon (self-hosted runner)

A GitHub Actions self-hosted runner (labels `self-hosted, babylon`) runs as a container on Babylon. `.github/workflows/babylon-tests.yml` runs the server type-check, client build, `npm test` and the Playwright browser scripts (Google Chrome stable as in hosted CI, plus WebKit mobile recovery; the runner image is `myoung34/github-runner:ubuntu-noble` to match hosted CI's Ubuntu 24.04) on it. Each browser step runs even if an earlier one failed. Screenshots and diagnostics are uploaded as the `babylon-browser-evidence` artifact. To test any commit on Babylon, push it to a branch named `babylon-test/<topic>`, then read the run's result and job logs through the GitHub API (`actions/runs?head_sha=<sha>`, `actions/jobs/<id>/logs`). Delete the branch afterwards.

- The repository is a public fork, so the Babylon workflow deliberately has no `pull_request` trigger. Never add a `pull_request`/`pull_request_target` trigger or a `self-hosted` job to any other workflow. Fork-PR workflows must require approval (Settings → Actions → General).
- The runner container gets no Docker socket, no RR Metrics data mounts and no secrets. Do not add them without the owner's explicit approval.
- Hosted CI (`ci.yml`) remains the gate for PRs and Babylon Deploy approvals. The Babylon run is extra evidence, not a replacement.
- Communication benchmark: push a commit to `babylon-bench/<topic>` to run `.github/workflows/babylon-benchmark.yml`, which compares provider calls/min, fast-baseline wait, market tick latency, chart loading and client traffic with the merge base on `development`, using a fake TopstepX on loopback (no secrets, no real provider, no orders). Use it for every change that alters provider polling, relay transport or client cadence; see `docs/COMMUNICATION-BENCHMARK.md`.

## 4. Durable product and architecture direction

### Public distribution and chart engine policy

- We own the TradeCanvas fork and should change it when a generic chart capability benefits performance, memory, correctness or maintainability. Do not accumulate app-specific workarounds for library responsibilities. Keep chart data management separate from RR Metrics execution and accounts; verify library tests and pinned-package integration before asking for a single Babylon acceptance run.

- Public distribution through Unraid Community Applications (install/update without Docker Compose) is an approved long-term goal. See [PUBLIC-RELEASE-ROADMAP.md](PUBLIC-RELEASE-ROADMAP.md) for licence, security, packaging and release gates. Babylon remains the development/test installation.
- TradeCanvas is the sole standard market-chart engine. Use its existing host APIs and improve the fork when necessary instead of introducing other price-chart libraries. Audit any existing analytics visualizations for suitable TradeCanvas reuse over time, without sacrificing their usability. Do not remove genuine historical attribution or notices. Lightweight Charts, KLineCharts and their unused Fancy Canvas dependency have been removed after inspecting client and server source and the dependency graph.

### Provider verification and file import direction

- Improving existing broker integrations, verifying their real capabilities, and providing reliable CSV alternatives (initially TopstepX) are approved backlog milestones. See [PROVIDER-IMPORT-ROADMAP.md](PROVIDER-IMPORT-ROADMAP.md) for evidence requirements, verification levels, import architecture and delivery order. Official provider documentation and actual anonymized exports take precedence; never use another journal's calculations as the source of truth. Keep API and file imports reconciled without corrupting existing histories. Browser-based watched-folder import is the primary UX (supported Chromium on secure origins), with manual drag/drop, optional server-side watcher later. Topstep CSV stages in the browser and previews retained journal history before explicit import in provider settings. Keep disposable CSV TEST accounts excluded from default All Accounts and API reconciliation. See the provider roadmap for transactional matching and identity rules. Use per-account audit exports rather than sharing the entire production database. Shared ingestion supports provider adapters; generic CSV mapping with configured/derived missing fields is approved for later implementation.

### User experience across devices

- User-level preferences should be server-backed (SQLite scoped to the existing local profile), not tied to a browser. Browser-local storage is appropriate only for genuinely device-specific state or an explicitly labelled cache. Sidebar collapse and remembered expanded width are intentionally device-specific so a laptop can remain compact independently of a desktop.
- Prefer provider-specific import/synchronization entry points. The standalone Trade Syncer and generic CSV Settings entry are hidden from navigation, not deleted; preserve their implementation and existing data until a future product decision.
- Appearance is a versioned profile-scoped named theme collection. Keep RR Classic immutable and preserve existing custom themes. Use semantic CSS variables for UI colors; do not hard-code a new accent or assume a dark background. Keep light/dark mode independent of the selected theme; every named theme has both palettes. Use approved shared semantic colors and make TradeCanvas canvas/chrome follow the active palette by default, while preserving explicit chart styling. Use the existing theme editor for customization.
- RR custom indicators use authenticated profile-level Inputs, Style and timeframe Visibility preferences across Virtual and Live charts. Chart membership, manual hide/show, placement and order are local. Initialize missing preferences only from the first saved legacy instance; confirmed settings edits update matching charts, while previews/cancellation and layout restoration must not overwrite profile settings. Built-in TradeCanvas indicators remain instance-specific.
- Replay trading label settings use the server as the source of truth. Load before editing, preview locally, confirm saves, and show failures without silently overwriting the server with defaults. Chart layout persistence and replay-session persistence are separate future tasks where not already implemented.

### Unified Live and Virtual trading experience

- User-confirmed 2026-12-11: build the ordinary successful execution path first. Prefer broker-authoritative state and bounded reusable evidence over repeatedly re-proving unchanged facts; use reconciliation and recovery for uncertainty. Preserve exact scope, native protection and durable no-replay guarantees. Do not impose redundant confirmations or speculative restrictions on ordinary validated gestures. Distinguish normal price-only changes from exposure-changing or ambiguous actions and measure actual request paths.

- User-confirmed 2026-12-09: minimize differences between Live and Virtual trading workflows. Reuse shared trading components and controls, and add broadly applicable new features to both modes rather than building competing interfaces. Preserve distinct provider/simulation execution adapters, capability gates, data provenance, and safety restrictions. Practice-only direct device execution precedes any wider provider access.

### Virtual accounts and replay sessions

- Current model and approved roadmap: see [VIRTUAL-TRADING-ROADMAP.md](VIRTUAL-TRADING-ROADMAP.md). Virtual Trading is the umbrella for finite Backtesting and ongoing virtual practice. Preserve account/session P/L distinctions, immutable practice month selection, sealed histories and server-validated carry-forward balances. Shared account analytics must respect virtual sequence rather than historical timestamps. Use the same Dashboard, Analytics, Calendar and tile/layout system for real and virtual accounts; the virtual adapter supplies sequence-keyed day labels and actual historical weekday geometry without replacing source timestamps. Keep independently selected virtual accounts separate. Do not fork visual components or fabricate unavailable risk metrics. Virtual Combine/XFA training will be developed from verified rules, without speculative abstractions.

- Historical replay uses absolute-index bounded execution windows and independent chart-resolution history; never reduce execution fidelity to save chart memory. Keep cache preferences server-backed. Tick pages must preserve precise timestamps and equal-time event order. See [HISTORICAL-MARKET-DATA-ARCHITECTURE.md](HISTORICAL-MARKET-DATA-ARCHITECTURE.md).

- See [REPLAY-SESSION-ACCOUNTS.md](REPLAY-SESSION-ACCOUNTS.md). First version implements separate session records and trades, owner-scoped checkpoints, one execution instrument, balance and edge-to-edge workspace. Independent context chart symbols now use the shared execution clock; shared Dashboard/Analytics account mode uses a separate replay projection and SQLite-backed account selection; preserve this domain boundary. Preserve legacy manual journal and broker isolation.

### Strategy development

- See [STRATEGY-DEVELOPMENT.md](STRATEGY-DEVELOPMENT.md). Shared Strategy page and /api/strategies catalogue are account-neutral, with editable drafts and immutable published versions. Preserve historical definition snapshots and selected versions; publishing does not change preferred designation or fixed assignments. Strategy version lineage is a tree of immutable parent references; preferred and latest policies are opt-in and resolve only at safe session openings (flat and no working orders, uncompleted). Existing missing policies mean fixed; a changed version clears draft answers and never rewrites entry evidence. Required/optional/prohibited conditions are grouped by context, entry, management and exit. Checklist assistance is voluntary; replay now supports explicit published-version selection, persistent three-state answers, record-only/warning/enforced modes and deliberate one-order overrides. Capture each entry/scale-in at order submission and preserve the snapshot through a pending fill; keep exits and independent personal risk limits unaffected. New months inherit the version but not answers. Stage 3 foundation: auto-switch to Trade management when a position opens, allow manual return to the entry checklist; timestamp optional management observations without enforcement. Keep original observations append-only and separate from editable retrospective reviews, including on sealed periods. Review is voluntary and must not mutate executions or replay progress. Chart-based review uses a separate TradeCanvas instance, verifies the saved source fingerprint/count/checkpoint, supplies only fully revealed raw bars at the original execution-bar boundary, and limits markers to the recorded decision. Preserve masking; never restore the active replay's drawings, orders or layout into review. Missing historical data must not block review notes. Review navigation protects unsaved answers. Legacy general rules remain independent; archive rather than delete and do not relabel assessed rules. Distinguish unanswered from explicitly broken, and original pre-entry assessment from hindsight review. Do not invent missing analytics or infer execution quality from profitability.

### Personal risk management

- The application helps traders become the trader they want to be, not the trader we think they should be. Assistance is optional; use sensible suggested defaults without compulsory personal rules, trading pressure, or judgment. The user explicitly chooses warning or enforcement and may choose Unrestricted or override personal restrictions with recorded evidence. Future simulated firm constraints remain separate and non-overridable.
- See [PERSONAL-RISK-MANAGEMENT.md](PERSONAL-RISK-MANAGEMENT.md). Immutable built-in templates, custom immutable versions, account-pinned assignments and explicit archived deletion preserve prior evidence. Manage reusable risk profiles in the dedicated Risk Management page and shared /api/risk-profiles API, independent of account type or selected account mode. Account-specific assignment and enforcement remain in their respective execution domains. First version supports realized daily P/L and completed-trade counts in replay only. Do not equate realized limits with an equity/margin or liquidation model; never rewrite past adherence or invent missing evidence.

### Concentration and breaks

- The replay workspace has optional real-time concentration reminders (enabled by default, configurable per profile). The tab-local timer spans account switches; do not infer presence across devices or count simulated market time. Visible, focused playback counts without input; paused analysis counts until inactivity detection. Long background/system-sleep gaps are not charged as active time. Qualified absence resets the interval; overnight starts fresh. Breaks are never mandatory and cannot change virtual account risk or execution rules.
- A manual break pauses playback only when flat and without working orders; a due reminder is non-modal, deferred to a quiet indicator while positions/orders are active. Manual resume is always possible. The timer never automatically starts playback.
- Optional entry/exit timing evidence is appended with valid new replay checkpoints in a separate session-scoped table. Never reconstruct old timing or modify saved trade records. Missing evidence is not proof of fatigue or poor discipline. Future fatigue analysis needs sample-size safeguards and must distinguish observed concentration time from actual mental state.

### Dashboard and reusable components

### Dashboard persistence and remote access

- Dashboard and Analytics tile layouts are persisted on the RR Metrics server in SQLite, not only in browser storage.
- Collections are scoped by the existing local user profile and by each page's storage key, so Dashboard and Analytics remain independent.
- On first load after this feature is deployed, each browser's existing dashboard collection and legacy templates are migrated to the server only when that storage key has no server collection. The browser copy is retained as a local backup.
- After migration, the server collection is authoritative. A browser must successfully load it before dashboard editing is enabled. Failed saves are shown to the user; the local backup is retained, but an unsaved change will not appear on another computer.
- The API validates collection structure, dashboard count, names, and payload size. SQLite creates the settings table idempotently during normal schema initialization, including on existing installations.
- The user's remote access method is Tailscale. Tailscale provides private network reachability; it does not itself add application-level authentication. Do not expose the RR Metrics service publicly. Opt-in single-owner passkey authentication is implemented; it becomes mandatory only after the first verified enrollment. See [Device authentication](DEVICE-AUTHENTICATION.md).


The Dashboard is intended to become a flexible, responsive trading workspace, not a fixed collection of hardcoded widgets.

Established direction:
- A shared tile/component catalogue should serve Dashboard and Analytics, and be extensible to useful components from Trades, Calendar, Strategy, Risk Management, Backtesting, and future sections.
- A useful component should be reusable without duplicating its underlying calculation or business logic.
- The calendar is a tile/component, not inherently a full-width page section.
- Users should be able to choose, arrange, resize, and configure tiles.
- Components should adapt their content to the space available rather than forcing unnecessarily large tiles.
- Minimum dimensions should be based on real usability and verified behaviour, not arbitrary restrictions.
- Layouts/templates should remain independent; switching layouts must not overwrite another saved layout.
- Dashboards are independent named layouts with their own tile order, visibility, sizes, and positions. The dashboard selector switches the active dashboard; its per-dashboard action menu provides Rename dashboard, Edit tiles, and Delete dashboard. Creating a dashboard offers starter layouts, a blank dashboard, or a copy of the current dashboard. The dashboard collection is stored separately from the legacy single-layout key, and existing saved layout templates are migrated into independent dashboards on first load.
- Each dashboard stores independent tile sizes and positions for the 2-, 4-, and 8-column grid breakpoints. Tile visibility and order remain shared across breakpoints. A legacy dashboard with only one layout retains that layout as its 8-column layout; initial 4- and 2-column arrangements are generated once and then saved independently. Editing one breakpoint must never overwrite another breakpoint's positions or sizes. Adding/removing a tile or changing visibility/order is shared across all three layouts.
- Preserve existing Analytics and other page workflows while making components available for reuse.

The implementation has already evolved beyond the earliest design discussions. Verify the current code and latest development commits before treating any feature in this list as implemented or unfinished. For detailed visual decisions, use the current design reference documentation and recent design discussions; do not invent a new visual direction.


### Trading Trend tile — agreed design and implementation scope

The Trading Trend tile is designed with two distinct views:

1. **Financial Performance** — the first view to design and implement. It assesses whether recent financial results are improving, stable, or declining using the trade data already available in RR Metrics, including Topstep imports.
2. **Trading Quality** — a reserved future view in the same tile. Its purpose is to assess execution quality and adherence to the trader's plan independently of financial outcomes.

The tile's structure and view navigation should accommodate both perspectives from the outset. Use the same view-selector control pattern already established in other RR Metrics tiles; do not introduce a bespoke tab, dropdown, or navigation treatment for Trading Trend. Financial Performance is the initially available view, while Trading Quality is reserved for a future release. The Trading Quality view is a planned extension, not part of the initial implementation: do not invent a score, infer discipline from P/L, or present unsupported conclusions. It should be clearly identified as coming later or otherwise kept unavailable until the required data model and workflows exist.

#### Initial visual concept for Financial Performance

Use the earlier Trading Trend tile concept as the starting point for visual exploration, while treating the exact layout and styling as refinable:
- A clear overall status near the top (for example, Improving, Stable, Declining, or Insufficient Data).
- A concise subtitle that states the adaptive comparison window, expressed in active trading days and/or its resulting trade sample size.
- A compact set of individual metric comparisons with directional change indicators, so the overall status is explainable rather than a black-box judgement.
- A simple, restrained visual comparison of the previous and recent periods, using available tile space without adding clutter.
- Keep the tile's existing shared view-selector pattern for switching between Financial Performance and the future Trading Quality view.

The earlier visual mock-up is illustrative only. The current tile uses an at-a-glance overall assessment and comparison sample, followed by compact metric summaries showing recent value, change, and previous value. Detailed methodology belongs in the title's existing InfoTooltip. The tile receives the selected trade set and calculates a live comparison from closed trades. It compares two consecutive fixed windows of eight active days each (the eight most recent active days against the eight immediately preceding active days), requiring at least 30 trades in each period. Daily metrics use capped weighting: each day receives a weight equal to its trade count, capped at five. It calculates weighted daily per-unit expectancy, profit factor, average win, and average loss. Per-unit P/L removes direct position-quantity scaling, but does not make different instruments comparable. Therefore the overall assessment is withheld as Insufficient data when the comparison windows contain more than one instrument; metric values remain visible. Shared instrument filtering is available to scope the comparison to a single market. The neutral thresholds are instrument-aware. The reference ranges are expectancy ±15 ticks, profit factor ±0.36, average win ±21 ticks, and average loss ±19 ticks. Monetary thresholds are derived from each supported instrument's tick size multiplied by its point value. The reference tick ranges were initially calibrated against the available MGC historical sample; scaling them by contract specifications avoids fixed-dollar thresholds but does not establish that they are statistically valid for every asset class or instrument. Expectancy and profit factor form one profitability group; average win and average loss are supporting dimensions. Improving/Declining requires profitability and at least one supporting metric to agree, with no meaningful opposing deterioration/improvement. Stable requires all three dimensions to be neutral. Conflicting or insufficiently corroborated movements are Mixed. The metric grid adapts to the tile's available width. Directional change values are visually primary, with current and previous metric values secondary. Percentage changes crossing zero or reaching 100% or more are shown as absolute deltas.

#### Current Financial Performance implementation and remaining limitations

- Use two consecutive fixed windows of eight active trading days, with at least 30 trades in each window. Daily metrics are weighted by the day's trade count, capped at five.
- The current normalized measure is trade P/L divided by absolute position quantity. This removes direct contract-count scaling but is not a cross-instrument normalization method.
- Candidate neutral thresholds are expectancy ±$15 per unit, profit factor ±0.36, average win ±$21 per unit, and average loss ±$19 per unit. They are provisional, based on the available MGC history, and must be reviewed as more data accumulates.
- Expectancy and profit factor are one profitability dimension, not two independent votes. Average win and average loss are supporting dimensions. Improving or Declining requires profitability and at least one supporting dimension to agree, with no meaningful opposing movement. Stable requires all three dimensions to remain neutral. Conflicting or insufficiently corroborated movements are Mixed.
- A comparison containing multiple instruments is reported as Insufficient data for the overall assessment until a valid cross-instrument normalization method is implemented. The individual per-unit metric comparisons remain visible with this limitation. A single-instrument comparison is also withheld if the instrument has no supported tick-size and point-value specification for threshold scaling.
- The assessment is deliberately conservative. The available historical comparisons overlap and are not independent statistical observations; thresholds are starting guardrails, not proven confidence intervals.
- Preserve the application's established trade P/L calculations, fees/commissions, closed-trade selection, and currency integrity.
- Future work: evaluate a common risk-based normalization method (such as R-multiples).

#### Future Trading Quality direction

Trading Quality remains explicitly out of scope for the first release. Topstep trade imports alone do not provide enough information to reliably assess whether a trader followed their plan, respected intended stops, or executed according to their rules. A meaningful quality assessment will require a broader discussion and supporting product capabilities, potentially including structured trade plans, setup/strategy definitions, and post-trade reviews.

Do not calculate or display Trading Quality based only on imported outcomes. Revisit this view when the necessary data collection and workflows have been designed.

The two perspectives must remain separate: profitable results do not prove good execution, and a losing period does not necessarily indicate poor execution.
#### Follow-up backlog

- Shared instrument filtering is implemented in Dashboard, Analytics and Trades. Profile-scoped account-view settings persist separate trading and replay selections (null = all; empty array = none). Discover available symbols from the selected account history before date filtering; retain explicitly selected unavailable symbols rather than silently broadening scope. Normalize recognized futures delivery contracts to their root for filtering and Trading Trend identity only; keep micro/standard distinct and preserve raw tickers, original P/L and chronological data. Filter previous-period comparisons identically. Calendar date navigation stays independent; account-wide realized cash and balances are not filtered.

### Manual Backtesting and Chart Replay

The Virtual Trading page provides the two replay modes and retains the original manual Session Journal separately.

Current first-stage replay implementation:
- Uses the forked TradeCanvas library for rendering, independent multi-chart viewports, drawings and native interactive order lines. RR Metrics owns the single replay clock, revealed market data and simulated execution.
- Historical data comes from the central Historical Futures provider. Replay sessions, checkpoints and simulated trades persist in SQLite, separate from real and manual-journal trades.
- Supports candle-by-candle replay, simulated market/limit/stop-market entries, right-click quantity menus, draggable pending orders and SL/TP controls, BE, manual close and persistent session/account statistics. Maintain one canonical order state across charts and the panel; never enable TradeCanvas's native execution or replay engine for this workspace.
- Keep historical execution overlays in TradeCanvas, independent of adapters and saved layout state; RR Metrics selects complete trades within the current replay period and supplies recorded, mask-consistent coordinates and time labels. Reuse the same overlay in future chart-based review. Pin TradeCanvas dependencies to exact fork commits (not mutable preview aliases); validate the installed API in RR Metrics CI. Preserve the tested shared layout selector and host viewport policy.
- Do not commit provider-supplied or user-purchased historical market data to the public repository.
- Bar-based stop/target sequencing is approximate. If both levels are touched within one candle, stop-first is assumed. Fees, slippage, bid/ask liquidity and tick-level sequencing are not yet implemented. Explicit scale-in/out and partial reductions are supported; do not imply exchange liquidity modeling.

Longer-term direction:
- Historical data is optional and purchased/licensed independently by the RR Metrics user; RR Metrics provides tools, not bundled market data.
- Support multiple historical-data providers through a common normalized market-data interface. Provider configuration belongs in Settings → Providers, with a historical-data category alongside broker and prop-firm connections.
- Keep source files (including Parquet) outside the chart component. Evaluate a Node-compatible Parquet reader/query engine such as DuckDB before committing to a production import/storage design.
- Build and validate the chart/replay workflow with small samples before recommending paid historical archives.
- Add durable local data management, Parquet ingestion, tick replay, realistic execution assumptions, and persistent backtest sessions in later stages.

### Trading data and metric integrity

- Correctness of imported trade history and calculated metrics is more important than making a dashboard look complete.
- Preserve raw broker evidence and reconciliation history where the importer depends on it.
- Be explicit about fees, commissions, gross/net P&L, currency, account classification, trading-session dates, and breakeven treatment.
- Do not combine unlike currencies into a misleading aggregate. Follow the existing currency-aware behaviour and verify all affected views.
- A metric change should be consistent wherever the metric appears (Dashboard, Analytics, Trades, simulations, etc.) and should have regression coverage.

### Topstep / ProjectX

Topstep import logic reconstructs positions from execution legs and has explicit reconciliation behaviour. Before changing it, read:
- `docs/TOPSTEP-SYNC.md`
- `docs/FORK-CHANGES.md`
- The current importer, persistence, route, and test implementations.

Do not weaken validation or broaden exceptions for voided executions without strong broker evidence and focused tests. Keep normal incremental sync, full-history reconciliation, account selection, and scheduler behaviour consistent.

## 5. Working agreement with the project owner

The user prefers a practical, methodical development process:

- Take initiative on investigation, implementation, code review, and testing.
- Work in meaningful batches and provide updates at milestones rather than narrating every small step.
- Do not ask for approval of routine technical decisions when the safe approach is clear.
- Ask only when a real product decision, ambiguity, or user-side verification is needed.
- Temporarily suspend the four-change batching rule during Live/Paper acceptance (user request, 2026-12-02). Implement requested refinements directly until the user reinstates batching. The journal New Trade/Add Trade entry points are hidden (form/API and editing retained); the existing Dashboard refresh button now expands left for import/sync status. The separate legacy manual backtesting journal is unchanged.
- Throughout RR Metrics, place optional explanations behind a small clickable ? beside the relevant label; use the shared InfoTooltip, including inside dialogs. Keep errors, warnings and essential action instructions visible.
- Do not request unnecessary intermediate deployments.
- User-confirmed 2026-12-09: normal ChatGPT/GitHub development is the default. Investigate, implement, add regression tests, review, document and commit coherent changes autonomously until genuine user input is needed. The user deploys and performs ordinary acceptance tests. Reserve Work for substantial automated testing or local/browser tasks that genuinely need it.
- User-confirmed 2026-12-18 (Claude Code): work on a branch from `development`, run all available checks, push and open the pull request into `development` without asking, then check the PR's CI. Ask the user only for a real problem, a decision, or something to test. When all CI jobs pass and no decision is needed, merge the PR into `development` yourself (the user does not use Git or GitHub directly) and report the commit to deploy and what to verify. Never deploy or claim deployment without explicit instruction. The update script on Babylon deploys `development`, so a change is deployable only after its PR is merged.
- User-confirmed 2026-12-18 (Babylon Deploy approval): after merging to `development` and the exact merge commit passes all five push CI jobs, forward-verify it against the previously approved SHA, then `git push` an updated `src/rr-release.json` to `raptorjr/babylon-deploy` branch `rrmetrics-ready` and read it back. See AGENTS.md. Publishing an approval is never a deployment.
- Verify source changes and run applicable tests, type-checking, builds and CI whenever accessible. Missing Babylon terminal access alone is not a reason to stop ordinary remote code work: inspect the remote revision and preserve branch discipline, report unverified local state/checks explicitly, and distinguish a committed candidate from a fully verified release. Critical safety and data-integrity gates still apply.
- When requesting a live test, give the commit and a concise list of what to verify; use the established `./update` procedure when deployment instructions are needed.
- Do not deploy or claim deployment without the user's explicit instruction.
- Keep the user informed about meaningful risks, trade-offs, data migrations, and decisions that cannot safely be made autonomously.

## 6. GitHub and quality workflow

All meaningful project changes must be documented in GitHub. Code and its relevant documentation should be committed together.

For each task:
1. Inspect current branch/status/history and the actual implementation.
2. Understand existing behaviour and tests before changing anything.
3. Make a focused implementation.
4. Add/update regression tests for changed calculations, import behaviour, data migrations, and other critical paths.
5. Run applicable checks:
   - `npm test`
   - `cd server && npx tsc --noEmit`
   - `npm run build`
6. Inspect the diff and check for generated files, secrets, runtime data, and unrelated changes.
7. Update relevant documentation, including `docs/FORK-CHANGES.md` for fork-specific behaviour.
8. Commit to `development` with a descriptive commit message.
9. Verify GitHub Actions CI for the commit/branch. Report the exact result; do not infer success from a queued run.

If a check cannot run in the available environment, state that clearly and do not describe the change as fully verified.

## 7. Unraid deployment

### Isolated CSV test instance

Latest owner direction (2026-12-18): ChatGPT develops on dedicated CSV branches, merges green intermediate PRs into `feature/csv-import-chatgpt`, and notifies Stefan after all required push CI jobs succeed on the exact integration commit. Stefan deploys the isolated test instance himself at `https://rrmetrics-test.babylon.home/trades`. ChatGPT never deploys to production or test, publishes a production release approval, uses real broker credentials in automated tests, or modifies deployment infrastructure/CI/access. Claude reviews the complete final CSV PR and merges into `development` only after the owner's explicit acceptance.

### Production deployment (owner-controlled)

The user's known deployment directory is:

`/mnt/user/appdata/RRMetrics`

The user-confirmed standard deployment procedure is to use the existing local update script on Babylon:

```bash
cd /mnt/user/appdata/RRMetrics || exit 1
./update
```

Use `./update` as the normal deployment entry point rather than providing separate Git and Docker Compose commands. The script is maintained locally on Babylon; inspect its actual contents if its behavior needs verification or troubleshooting. Do not assume its implementation from this guide.

Use this only when the user asks to deploy. Before doing so, verify that the intended changes are committed and CI has passed. Do not silently change deployment configuration, bind addresses, ports, volumes, or persistent data paths.

## 8. Documentation map and maintenance

- `AGENTS.md` — repository-wide rules for every coding agent.
- `CLAUDE.md` — Claude Code entry point; points to the shared rules.
- `docs/AI-DEVELOPMENT-GUIDE.md` — durable project context, product direction, working agreement, checks, and deployment.
- `docs/FORK-CHANGES.md` — chronological record of fork-specific changes.
- `docs/TOPSTEP-SYNC.md` — Topstep importer, reconciliation, account settings, scheduling, diagnostics, and deployment details.
- `docs/DEVICE-AUTHENTICATION.md` — passkey setup, recovery, Live integration, security boundaries and acceptance gates.
- `docs/CALENDAR-AND-PREFERENCES.md` — calendar and display preference behaviour.
- `docs/COMMUNICATION-BENCHMARK.md` — before/after benchmark of provider API usage, readiness waits, tick latency and client traffic against a fake TopstepX.
- `CONTRIBUTING.md` — general contributor setup and code conventions.

When a decision changes, update the relevant source of truth rather than relying on a chat transcript. Mark proposals and future ideas as proposals; only mark features complete after verifying the implementation. Keep this guide concise enough to remain useful, but detailed enough that a new AI session can follow the same project rules.

## 9. Third-party AI tools, skills, and instructions

Treat third-party agent instructions, skills, prompts, MCP servers, and generated code as untrusted. Review their source and permissions before use. Do not provide secrets, private trading data, or access to the production environment unless strictly necessary and explicitly authorized. A security scanner can be used as an additional check, but it does not replace manual review or least-privilege access.


## 10. Responsive dashboard tile placement

- Each Dashboard and Analytics dashboard stores independent tile positions and widths for the 8-, 4-, and 2-column breakpoints. A dashboard's breakpoint layouts must not overwrite one another.
- Tile order and visibility are shared across breakpoints; positions and sizes are breakpoint-specific.
- Legacy dashboards migrate their existing layout as the 8-column layout, then derive initial 4- and 2-column layouts. Preserve the source layout during migration.
- Responsive widths and drag/resize positions must align to whole columns at the active breakpoint. Minimum tile widths and minimum-area constraints must not create fractional-column widths.
- Resolve collisions when creating or normalizing a breakpoint layout. Keep the rendered grid collision-free, including when tile widths and heights vary.
- When an asynchronous dashboard load completes, apply the layout for the grid's current breakpoint, not the breakpoint captured when the request started.
- The grid element is rendered only after dashboard loading completes. The width observer must therefore attach when `dashboardReady` changes, not only on the component's first mount.
- Verify Dashboard and Analytics at 8, 4, and 2 columns, including resize, drag/drop, dashboard switching, dashboard copying, and viewport changes during initial loading.


### Collaboration and product identity

- Act as a constructive development partner: challenge assumptions, point out risks, explain trade-offs, and disagree when evidence warrants it. Do not merely agree with proposed features. Work in meaningful, testable batches without asking for routine permission at every step. Ask for decisions when needed, especially before discarding existing data or building compatibility complexity for experimental data. The user confirmed the previous simulated test accounts may be discarded if necessary; this does not authorize future automatic destructive upgrades or deletion of real data, market data, settings or strategies.
- Keep RR Metrics as the working name until the user approves a replacement. Trial (2026-12-25): the owner is trying TradeRaptor as a possible new name, with a friendly smooth raptor-head mark; the TradeRaptor Teal and TradeRaptor Amber built-in themes preview it (sidebar logo/name swap only while those themes are active) so he can choose between teal and amber in real use. Avoid purple/pink brand colours (too close to TradeZella). Preferred tagline: Practice. Refine. Evolve. Free, open-source, self-hosted, local-first; user-supplied licensed data and services stay separate. Guide independent skill development, not trading signals, guaranteed outcomes or pressure to trade. Future AI should explain evidence from the user's own activity, with uncertainty and reflection. Preserve upstream history, attribution and licences; plan About & Credits and an RR Classic theme alongside optional new themes. No brand or public release is approved yet.

### Immutable practice masking

Practice masking v1: new virtual practice accounts offer independent immutable date/contract-code hiding and tick-aligned price translation, both initially selected in the creation UI. Existing accounts and normal backtests remain unchanged. Server stores the account policy in replay_practice_mask and requires the checkpoint maskVersion. Actual historical timestamps, source identities and fingerprints remain authoritative. Day labels preserve local weekdays and time of day (including DST); virtual month/year labels follow the account sequence. Positive deterministic session/family price offsets preserve tick alignment, absolute movement, stop/target distances and dollar P/L; percentage-based indicators and price ratios may differ. All pages, charts, fills, orders and saved prices use the same translated coordinates. Original imported files remain unchanged. This is a blind-practice aid, not security: source data remains accessible to the owner via APIs/database, and historical patterns may be recognizable. Native chart features that directly expose dates (date picker, data window, alerts, symbol information, drawing coordinate settings, export/share and marks) are disabled when date masking is enabled; ordinary chart drawings remain available. Do not change the v1 mapping for existing accounts; introduce a new version for incompatible changes.

### Low-friction product defaults

Automatic when possible, configurable when useful, and ask only when necessary. Use known data and sensible defaults; ask the user only when a meaningful trade-off or unknown preference remains.

New normal practice accounts automatically include all supported imported markets when at least twelve common eligible calendar months exist. Otherwise the creation dialog offers maximal compatible market combinations and their common month counts. The server recomputes coverage, persists the chosen market roots and a fixed twelve-month pool, and checks every required market against every pooled period before continuing. Additional markets with full selected-period coverage may be used as context. Existing accounts and the three-month MNQ development pool retain their original behavior. Coverage remains metadata-based, not proof of internal gap-free data. Refreshing the pool at a future year boundary is deferred; new imports never silently reroll an existing pool.


### Shared floating filter bar

Dashboard, Analytics and Trades use the reusable FilterBar / JournalFilterBar at the top of the workspace. The collapsed sticky summary shows active restrictions; click to open the panel, click outside or use Escape/Done to close. Expanded controls overlay the page without resizing it. Each filter has its own compact button in the expanded panel; open only one subsection at a time, using inline controls below the row. The active count leads the collapsed summary. Keep layout/view/column controls separate. Changes apply immediately; Reset filters means unrestricted (including evaluation trades where applicable). Shared calendar periods persist across Dashboard, Analytics and Trades; real, traditional replay and virtual-month periods are stored independently. Evaluation and Trades-specific direction, outcome, tags, ticker search and its view mode persist in the existing authenticated account-view preferences, with legacy evaluation preference migrated on first load. Instrument preferences keep their real/replay separation. The Dashboard refresh button expands left without shifting its icon or the page, showing sync progress and results. The lower-right notice remains the fallback when the Dashboard button is unavailable; neither blocks the filter overlay. Trades now shares the same period selection and date boundaries as Dashboard/Analytics. Calendar navigation is independent. Migrate other screens to FilterBar where appropriate; do not treat unrelated account setup or risk controls as analysis filters.


### Live workspace (feasibility stage)

Live is a dedicated workspace for stored-token monitoring and explicitly gated browser-direct Practice execution. See [LIVE-TRADING-ROADMAP.md](LIVE-TRADING-ROADMAP.md). Preserve provider boundaries, exact account/delivery eligibility, durable confirmation and reconciliation. Opt-in passkey authentication is described in [Device authentication](DEVICE-AUTHENTICATION.md); legacy unlock remains until first verified enrollment. Never expose the journal token or stored credentials to unauthenticated browsers; browser credential handoff is limited to the existing authorized HTTPS Practice flow. No real-account mutations, public exposure or broader provider support without the corresponding review and approvals.

Live and Virtual Trading must share the same chart/grid, layout controls, themes, drawing tools, and eventually order/position panels, risk/strategy and review experience. Restore features disabled solely for historical masking/replay where supported by live data; never expose native execution or replay for Live. Keep source/clock adapters independent. First live chart prototype reuses ReplayTradeCanvasGrid in read-only liveMode, one selected contract across panes, bounded history and streamed trades; no separate chart library, no paper/broker orders or live data persistence. See LIVE-TRADING-ROADMAP.md.

Display date/time format and time zone are profile-scoped authoritative server preferences (`/api/preferences/display`). Migrate explicit local values only if absent, never seed defaults from an empty browser. Mirror server values for existing local readers. Automatic locale/time zone still resolve per device by design. Keep chart date/time formatting aligned with shared preferences, preserve explicit chart zone overrides, and never enable live-only chart controls in virtual replay. Native feed indicators must reflect real adapter state, not synthetic status.

Paper Trading first milestone is explicitly temporary, local browser simulation only. Reuse shared TradingOrderPanel and fill accounting, but evaluate fresh source transactions after submission rather than candle extremes. Preserve the existing Virtual controls and account boundaries. Suspend rather than invent fills during data gaps; do not allow real broker execution. Do not build persistent local Paper accounts; the target Live model is provider-executed Practice first, with provider-owned positions/orders/balances. Demo is an isolated development tool.

For Live UI development use the offline Demo adapter by default, especially while the user is trading on TopstepX: new API sessions may interfere with their trading login. Never automatically authenticate Topstep from the Live workspace. Demo data and fills are synthetic, use a distinct RR-DEMO contract namespace, clearly label and isolate them from real-data Paper Trading and imported trades. Design the production layout as if authenticated user/account selection exists, but do not weaken actual credential security until application authentication is implemented and reviewed. Existing journal sync remains independent.

Live session lifetime is the RR browser tab, not page navigation. Keep the feed, credentials in memory and paper simulation alive across internal pages; detach/restore the visual grid without reauthenticating or resetting the canonical simulator. Tab visibility alone must not suspend execution. Actual loss of fresh market trades, clock rollback, invalid trades or connection failure still suspend; do not infer missing fills. Keep explicit end/disconnect and unload protections. Diagnostics must not open another provider session while the Live feed is connected. No guarantees if the browser freezes or closes the tab.


### Multi-market execution priority (2026-12-02)

User approved multi-market Virtual Trading before the redesigned provider-connected Live workspace. See [MULTI-MARKET-EXECUTION.md](MULTI-MARKET-EXECUTION.md) for active chart routing, one shared reveal clock, per-market books, source provenance, versioned checkpoints, account-wide risk and acceptance. First pure execution foundation is implemented; existing UI/checkpoint still single-market until integration. Use a finite normal backtest over verified overlapping imported data for testing. Do not build persistent local paper accounts or weaken Live security. Later Live shares the Virtual workspace layout with visible RR sidebar, provider-grouped eligible execution account selector, explicit Connect/Disconnect and independent opt-in trading permission in provider settings. Practice-account API execution is the first provider-connected target, not a new local simulation product.

Live provider account read model: the existing explicit connection supplies a provider-grouped visible active account list, selected account snapshot and manual refresh using the same browser session token. Never infer Practice identity from display name or generic canTrade. No broker execution, real-time account reconciliation or server relay until reviewed. Offline sample accounts remain distinct from temporary simulation and real provider accounts. See LIVE-TRADING-ROADMAP.md.

Live account synchronization uses User hub notifications as invalidation hints and provider REST snapshots as authority, not speculative deltas. Reuse ephemeral token; reconnect user stream independently; never authorize execution based on snapshot or canTrade alone. Preserve generation guards, bounded automatic reconciliation and visible stale status; demo controls are development-only. Account timestamps use profile display helpers.

Exception (owner decision 2026-12-21, `docs/DYNAMIC-OCO-ACCEPTANCE.md` REQ-02/REQ-03/REQ-04): with *Verify Practice orders from the live stream* on and not stepped back, an exact post-send stream proof decides native TP/SL moves, first-attempt native unit entries and coordinated market closes/reductions; REST is the backup and the 10 s shadow check keeps running. Extend this only to paths the owner has approved.

Live multi-market charts use one authenticated Market hub and exact-contract independent channels; selected market set is fixed per connection. Live grid reads supplied series only (never historical archive fallback), per-market stale status and shared account reader. Temporary Paper remains single-contract; do not extend it into the permanent execution engine. Provider multi-market execution remains gated. See LIVE-TRADING-ROADMAP.md.

Live provider overlays are read-only exact-contract projections from selected account snapshots. Lock chart lines and disable all management buttons independently of the existing host execution guard. Do not infer bracket ownership or prices. Clear unavailable state, indicate stale snapshots, and never mix with temporary Paper overlays. See LIVE-TRADING-ROADMAP.md.

Demo Practice alone has a provider-style offline mutation adapter for UI acceptance. Reuse existing fill arithmetic per exact contract, not a second persistent paper product. Actual providers remain read-only; never derive real execution permission from Demo capabilities or account names. See LIVE-TRADING-ROADMAP.md.

2026-12-04 Live development cadence: user requested larger coherent batches toward Virtual Trading interaction/layout parity before another browser acceptance round. Do not request repeated tests of small plumbing milestones or describe missing functionality as bugs fixed. Use authoritative immediate Demo snapshots for execution/acknowledgments, shared Virtual order queue/account panels, automated end-to-end fixture tests and bounded Demo diagnostics. Remote REST reconciliation is not an execution fast path; actual provider latency must be measured independently and security/Practice eligibility gates still apply.

Live Demo acceptance: shared personal-risk evaluator and strategy checklist run on the offline provider book, not merely the ticket. New exposure obeys daily locks and strategy confirmation, exits remain available, evidence is session-local, and synthetic price stepping enables deterministic checks. Keep separate profile-scoped visual layouts for Demo and provider; exact-contract restores, explicit Save layout, never persist order state, tokens or history. Actual provider execution remains disabled until verified and approved.

2026-12-04 user changed Live priority: actual read-only TopstepX mirror first, even without charts. Default to existing-token account-only REST snapshots; do not renew or log in from mirror, expose no stored bearer token, keep Live access gate. Monitor all visible active eligible accounts independent of journal import scope, select view locally; keep Demo internal/experimental. Add User hub only after account-only coexistence is confirmed; market data optional. Preserve one canonical ProjectX raw-leg UPSERT/reconstruction pipeline for future streaming/import and RR-originated orders; never independently insert journal trades from acknowledgments. No actual order mutations until read-only parity verified and explicit subsequent approval. See LIVE-TRADING-ROADMAP.md.

User confirmed REST-only mirror coexistence with TopstepX. User hub now optional on explicit monitoring start; server-only stored token, one account-only connection per provider, all configured eligible monitored accounts, bounded SSE invalidations + REST reconciliation. On revocation stop without login. Monitor preferences are independent of imports; no journal writes from events yet. Recent execution events preserve canonical provider trade ID and corrections, not complete history. Keep real order APIs disabled.

2026-12-04 coexistence correction: user confirmed the User hub causes a TopstepX logout in actual use. Mirror must be REST-only; do not open User/Market hubs or create/renew sessions for the mirror. Server rejects mirror-events requests, UI has no stream toggle. Retain monitor preferences and canonical importer. Use bounded adaptive REST polling and 429 backoff. Do not attempt to circumvent Topstep's concurrent session restriction. Any future concurrent stream approach needs provider confirmation and explicit user approval; no tests during trading.

REST-only mirror workspace now shows all monitored accounts or a selected account with authoritative positions and working orders. Rotate one rolling 24-hour Trade/search per cycle inside the existing request budget; replace per-account windows, preserve exact raw-leg identity/voids, no journal writes or incomplete P/L aggregate. Keep account monitoring and importer selection separate. No market data or order mutations; do not infer missing bracket ownership or prices. See LIVE-TRADING-ROADMAP.md.

REST-only Live advisory panels reuse Virtual risk/strategy components with monitor-only wording and no enforcement or overrides. Account-local session drafts, no auto evidence association. Absolute USD loss/profit preview uses complete fresh current 18:00 NY day of provider legs with known costs and no voids; percent baseline, round-trip counts and streaks unknown. No extra API calls, journal writes or broker order operations. See LIVE-TRADING-ROADMAP.md.

Mirror throttling: distinguish local busy/cooldown from provider 429, use sanitized retry timing and endpoint, retain last known data as stale only and suppress advisory evaluation. Conservative 40 requests/min per mirror connection, not a global limit guarantee. Respect provider backoff, no additional authentication or streams.

User explicitly rejected the standalone account dashboard and requested immediate Virtual Trading visual parity for actual Live. Both persistent Virtual and Live now reuse TradingWorkspaceLayout header/body/history and shared account bar, order ticket, open-position/order panels, risk/strategy. Live retains normal RR navigation, top-left Unlock, provider-grouped account selector and exact observed contract selector; read-only controls, no charts or market data. Hide experimental chart/diagnostic routes from normal Live (retain source). Keep polling, account settings and execution evidence independent of UI; never introduce a separate dashboard as the normal Live experience. See LIVE-TRADING-ROADMAP.md.

2026-12-04 user requested full-width Live workspace and real charts before market close, no orders. Normal Live now uses same TradeCanvas grid and complete provider Contract/available simulated-entitlement catalogue, lazy exact-contract History/retrieveBars one-minute partial candles with serial bounded REST refresh for visible panes. Keep token inside Babylon; no WebSocket/new login, no synthetic market data or order mutations. Chart focus controls position/order scope; shared profile layout save/restore with compatible actual symbols. Do not claim tick-by-tick updates or live verification until tested. See LIVE-TRADING-ROADMAP.md.


### Live connection and account selection (2026-12-04)
Use the shared Virtual workspace. Unlock is a persistent trusted-device proof, never a stored raw credential. Connected provider sessions are independent of selected account, which is remembered as a profile-scoped provider/account pair. Group the account toolbar by provider. Settings control provider eligibility; default transport REST, explicitly selected WebSocket test mode only. Keep the read-only mirror using the existing journal token, no new login or execution route. Preserve the active chart workspace on in-app navigation; do not silently reconnect a revoked stream. See LIVE-TRADING-ROADMAP.md for transport boundaries and outstanding acceptance.

- Shared Live/Virtual Trading drawing controls are browser-local preferences under `rr:shared-drawing-controls:v1`: one tool selection, last-used tool per sidebar group, magnet on/off and remembered strength, and stay-in-drawing mode across all panes. Restore these on new workspace creation without overwriting geometry or changing same-symbol drawing synchronization. Normal single-drawing mode still clears the tool after completion; stay-in-drawing keeps it active. Browser-local preferences survive refresh and restart, not browser data clearing or device change. Keep TradeCanvas reusable implementation separate from RR-specific storage key.

### December 10 execution-first checkpoint
Owner approved prioritizing complete Live trading functionality and practical Practice reliability before more Live Review/Strategy Analytics. See the latest [Live Trading roadmap](LIVE-TRADING-ROADMAP.md). Retain existing optional original evidence capture while the user accumulates RR trades. Practice-only execution until broader account/security/risk gates are verified; no unsupported native protection or provider actions by the assistant.

2026-12-10 owner accepted native Practice quantity click and requested that ordinary quantity modification honor the saved Modify order confirmation preference. Default remains on; an explicit saved opt-out removes the extra review, not pre-send provider validation, authorization, exact order reconciliation or durable recovery. Keep mandatory cancellation review for exposure/linked protection. Post-entry native bracket attachment remains unsupported by the documented public API; never fabricate it with independent orders.

### December 10 — Dynamic Position Brackets direction
Owner approved the position-level split/merge bracket experience and farthest-away-first opposite exit reduction. Prefer broker-managed native OCO groups as a candidate substrate rather than RR-dependent synthetic exit management; broker protection must survive disconnection. Conventional bracket modes remain available where supported. Share chart UX and pure allocation with Virtual Trading; Live support is conditional on verified native multi-group lifecycle, amendments, closure, recovery and bounded provider traffic. See the Dynamic Position Brackets checkpoint in [LIVE-TRADING-ROADMAP.md](LIVE-TRADING-ROADMAP.md) for design and Practice acceptance gates. Never substitute independent opposite-side orders or assume atomic multi-order mutation. This is an approved product direction, not implemented or live-verified functionality.

### Mobile trading companion (owner-approved 2026-12-13)
Same RR Metrics origin, authentication, database and Live/Virtual execution components. Prioritize order entry/management, open positions and working orders, basic account-scoped statistics and history; defer desktop-only editing, detailed analytics and review. Mobile defaults to Live, with explicit desktop escape. Do not expand Practice execution eligibility or change risk/reconciliation logic merely for mobile convenience. First layout uses scroll-to-section bottom navigation to avoid remounting chart/ticket; single chart with no writes to desktop saved geometry. Mobile-specific persistence, all-account/market position navigation, touch chart interaction and iOS suspend/resume acceptance remain follow-up work. No live-order tests by agents.

### Frozen interface demo (2026-12-13)
Owner requested weekend interface testing without market updates or orders. Use deterministic synthetic OHLC history and existing queue-mode multi-market replay engine in an isolated browser-only account, never live credential/broker adapters or saved virtual sessions. Demo opens in separate tab so Live is not stopped. Real chart and order components shared, explicit frozen simulation label and resettable scenarios, manually fill working orders without advancing time. Chart preferences retain existing shared behavior; no journal writes. This is not live provider parity. Shared instructions 238adb0. Add browser acceptance before promoting.

### Compact phone chart controls
Owner requested icon-based last drawing tool (tap repeat, hold picker), timeframe quick selector and editable mobile favourites, with other chart functions available on demand. Use pinned TradeCanvas public widget/chart APIs, keep native toolbars mounted and temporarily restore them via More. Mobile preferences separate from desktop. Preserve connection/market/history warnings, chart and order intent guards. Shared revision 238adb0. Test frozen demo with phone-sized Chromium; no broker calls. Actual iOS touch acceptance remains owner task.

### Mobile favourites refinement
Owner accepted compact chart layout and requested long press on timeframe for direct favourites editing, no edit or Close buttons in the quick timeframe popup, and configurable drawing-tool quick picker. Reuse pinned native tool catalogue and runtime descriptor/whitelist checks; keep independent browser-local last used tool and favourites. Tap outside quick dialogs to dismiss without triggering chart actions; native AppModal backdrop dismissal is opt-in only. Preserve desktop and trading guards. Shared revision 238adb0.

### Mobile indicator shortcut
Owner requested direct indicator access from the compact phone toolbar and confirmed the desire for all custom RR indicators including Sessions. Both phone workspaces use ReplayTradeCanvasGrid with the existing RR volume and session plugins; built-in volume remains disabled, existing defaults unchanged. Invoke the pinned widget's native indicator toolbar trigger (modal uses workspace overlay, not hidden anchor), not a duplicated catalogue or private widget methods. Native picker automatically enumerates registered indicators. Shared revision 238adb0. Browser verification uses frozen demo; iPhone visual acceptance remains manual.

### Mobile indicator management
Owner could open indicator properties by tapping the chart legend but could not remove indicators. Compact indicator icon now opens active instances with individual remove and Add indicators (existing native picker). Use chart getActiveIndicators/removeIndicator by exact instance ID, never mutate shared indicator preferences or legacy volume flags. Remove Desktop link from both mobile workspaces; retain explicit URL override and automatic desktop detection. Shared revision 238adb0. Browser fixture tests separate removals including duplicate EMA instances; iPhone acceptance still manual.

### Phone landscape workspace
Owner screenshot showed static portrait header and scenario controls consuming most landscape height. Use orientation-scoped CSS grid on the existing mobile scrollport (>=600px wide): compact account row, sticky chart filling measured scrollport height on left, right-column ticket/positions/stats/history, compact four-button navigation. Keep the permanent demo warning visible; scenario controls become scrollable rather than static. Do not remount the chart or change trading data/guard behavior. Preserve normal desktop and portrait chart geometry. Browser fixture covers rotation at 852x393 and 667x320 and verifies position/timeframe/DOM continuity. Shared revision 238adb0; iPhone acceptance pending.

### Mobile space recovery
Owner accepted side-by-side landscape and requested no persistent bottom navigation in either orientation and recovery of the unused non-camera margin. Remove navigation component and calls; keep native scroll and bottom safe-area padding. Existing viewport-fit=cover confirmed. Use iPhone orientation-aware CSS with full camera-side inset, up to 16px non-camera-side margin; unknown angle/device retains both. Keep chart mounted and existing trading guards. Tests emulate iPhone orientation and safe insets in Chromium (not native Safari); owner must check both physical rotations. Shared revision 238adb0.

### Provider-independent alerts, milestone 1
Owner approved RR-native Level Scanner replacing HA eventually; provider-independent alert engine and standard Web Push across Apple/Android/desktop. First milestone notification registration/testing only. Encrypted keys and subscription payloads, passkey-gated owner/origin and credential scope, explicit opt-in, no arbitrary destinations/redirects, fixed test content and rate limit. Private app remains online-only with public static worker/manifest/icons only (no private data). Future shared backend market service must reuse one Market Hub per normalized provider identity, never compete with the browser, respect revoked/expired tokens and existing provider budgets; no broker order endpoint. Bind alerts to exact delivery and avoid inferred gap triggers. Shared revision 238adb0. Actual iPhone and Android background push delivery requires practical verification.

### Notification first physical-device acceptance follow-up
Owner registered iPhone but test did not arrive; suggested name returned after reopen. Preserve saved name and diagnostics on same-subscription refresh. Change VAPID subject from private application origin to public RR repository contact (see Apple Web Push docs and https://sanderl.be/posts/angular-service-worker-and-badges/); no origin, key or subscription reset. Surface only recognized protocol reasons/HTTP status or allowlisted network diagnosis, no arbitrary response data, persistent local/provider cooldown with visible countdown. Provider rejection not yet established until next actual test. Shared revision 238adb0.

Owner confirmed real iPhone push delivery on 5c0f503. Tapping the notification opened Settings (desktop chrome). Route both declarative Web Push and service worker fallback to `/trades?tab=live` with existing responsive selection, no forced desktop/mobile override and no automatic broker connection. Existing notification registration and authentication unchanged. Add worker VM and browser route coverage. Physical iOS click acceptance pending; shared revision 238adb0.


### Native Level Scanner — crossing evaluator foundation
Add a pure provider-independent one-shot level-crossing evaluator with exact provider/source/delivery identity, explicit continuity epochs, contiguous per-market trade sequence, and first-observation baseline. Touch from the opposite side triggers once; explicit rearm resets the baseline. Duplicates/old sequences cannot rewind, and reconnects, known gaps, invalid trades and backwards timestamps cannot infer a crossing. The sequence is a local adapter contract, not evidence of exchange-level completeness. Tests use fixtures only. No persistent alert configuration, UI, market subscriptions, outbound push or automatic rearm yet. Next: inspect and consolidate the existing ProjectX market ownership path before connecting this evaluator; preserve every validated trade rather than coalesced quote snapshots, invalidate continuity on hub loss/replacement/overflow, and implement durable owner-scoped alert/event state plus bounded delivery through registered devices. Shared revision 238adb0.


### Native Level Scanner — persistent rule and event foundation
Add internal owner-scoped SQLite rules and immutable crossing evidence, with atomic one-shot trigger transition and event insert, explicit pause/rearm, bounded 100 definitions per owner, edits pause and reset evidence, explicit deletion cascades that rule's events. Keep baselines in one process-owned instance, never across restarts, and invalidate on adapter discontinuity or failed writes. No per-tick database writes; one lookup per market batch and durable write only on crossing. No route, provider hookup, push delivery, or production runtime registration yet. Future API must resolve authorized source IDs and exact contracts server-side. Next: shared market ownership and durable per-device delivery, including revoked credentials and provider cooldown. Fixture tests cover restart, isolation, rearm, transactional failure and deletion. Shared revision 238adb0. Prior c2605dd CI passed all checks including corrected mobile Chromium fixture.


### Shared Market Hub — provider-neutral subscription coordinator
Owner confirmed the common hub must serve future Live providers, not only Topstep. Add internal SharedMarketHub adapter contract: one process registry per provider + canonical identity, local owner/source binding, bounded union of exact contracts, serialized acknowledgement of subscription changes, independent consumer leases (browser release cannot stop scanner), synchronous validated immutable trade/quote fanout, local continuity epoch/sequence, revocation sweep and explicit terminal shutdown. No automatic reconnect; provider adapter must enforce token validity, provider budgets and acknowledged subscription changes. Known reconfiguration gaps reset baselines; no exchange completeness claim. Mock tests cover multiple providers, capacity, lifecycle, authorization, pending open, failures and integration with actual SQLite level store. No real provider socket or production route registered yet. Next: implement Topstep adapter on verified subscription semantics, migrate existing SSE market route to leases while preserving token/replacement/cooldown guards, then add owner-authorized background scanner lifecycle. Previous persistence CI all green. Shared revision 238adb0.


### ProjectX shared market adapter foundation
Verified documented Market Hub subscribe/unsubscribe methods (https://gateway.docs.projectx.com/docs/realtime/) and extended only the read-only market method allowlist. Adapter uses existing bounded SignalR transport, scopes exact delivery, reuses acknowledged subscription changes on a single socket, terminates on malformed trades, replacement, logout or loss, and reports sanitized terminal status to provider lifecycle. Idle socket status checked every 200 ms without provider polling. Added existing-format bounded SSE consumer buffer (known gap terminates instead of silently bridging). Mock tests cover shared chart/scanner, unsubscribe, terminal states and failures. Existing production route remains unchanged in this commit; migrate route and preserve existing cooldown/token invalidation before enabling the background scanner. Shared revision 238adb0. Prior shared hub CI fully passed.


### Live market relay uses shared hub
Migrate existing authenticated ProjectX market SSE route to the common hub and adapter, retaining the existing exclusive chart-route guard, catalogue validation, explicit WebSocket mode, current token/provider checks, canonical identity cooldown and conditional token invalidation. Keep prior SSE wire shape and 200ms batching; terminate on known gap/overflow so chart recovery can reload. Adapter owns socket and provider authorization separately from consumer lease. No automatic login, reconnect, new browser credentials, scanner activation or order changes. This is the first production consumer; before background scanner activation, establish a stable provider-session registry shared by both consumers instead of per-route adapter creation and verify the actual market feed/recovery. Shared revision 238adb0. CI and actual market acceptance pending.


### Shared ProjectX provider session ownership
Move the production market relay to a process-owned ProjectXMarketSessions registry; stable adapter identity across browser/background leases, independent provider authorization (owner, normalized identity, connection existence, enabled state, exact encrypted token and expiry), shared cooldown and conditional token invalidation. Separate consumer authorization and release; no browser request retained by the adapter. Initial fresh-consumer continuity marker before first market data is not a chart-stream failure; later gaps still force recovery. Tests cover canonical identity alias, ownership rejection, browser release, cooldown across release, token renewal protection and disabled/expired source. Background monitoring remains unregistered until explicit persisted consent and lifecycle/API exist. Previous relay CI all green. Shared revision 238adb0.


### Background monitor permission and lifecycle
Add provider-neutral persisted opt-in grants scoped to owner, provider connection, enrolling passkey and trusted origin. Revocation/deletion invalidates the grant; no browser session dependency or trading authorization. BackgroundAlertMonitor reconciles armed exact contracts to one consumer lease per source, stops idle/revoked/replaced sources, resets baselines on release/gap, uses bounded retry delay and avoids silently switching contracts. The provider resolver and outbound delivery must be connected before registering the scheduler or exposing activation to users; otherwise a real crossing could be consumed before notification delivery exists. Mock tests exercise actual SQLite state, independent monitoring, explicit consent, revocation and replacement. Shared revision 238adb0.


### Durable level-alert Web Push delivery
Wire the background monitor's crossing callback into the same SQLite transaction as the trigger event; snapshot only already-enabled credential-bound devices at the trusted origin. Internal delivery queue with per-event/device unique key, 120s freshness window, bounded polling and concurrent independent devices. Reuse existing encrypted Web Push/VAPID/endpoint allowlist/credential and cooldown checks; fixed Live destination and bounded alert name/contract/level/trade price. Retry only explicit push 429 or local cooldown within the delivery window, never ambiguous network errors or a recovered in-flight attempt. Acceptance means push service accepted, not phone display. Explicit one-time recovery marks sending rows unknown. Mock tests exercise actual encryption, transactions, revocation, expiry, retry and restart. Scheduler/API/provider resolver and UI not activated yet; next wire all pieces as one runtime and add acceptance fixtures. Shared revision 238adb0.


### Level Scanner runtime and authenticated API
Register one process-owned runtime at Node startup. Default-off persisted grants; only explicitly enabled owner/passkey sources with known active exact ProjectX deliveries can open read-only shared sessions, no automatic login and no trading access. Reuse current provider token, Live kill switch and provider cooldown. One-second local monitor/delivery polls, atomic crossing recipient queue, no provider REST polling. Authenticated same-origin passkey API status, create/edit/pause/arm/remove, explicit source enable/disable, per-event delivery status. Source enable requires at least one enabled notification device. Existing installations with no grants generate no scanner provider traffic. Exact deliveries are not rolled automatically; currently supports ProjectX source resolution only. End-to-end HTTP/SQLite/mock feed/mock encrypted push fixture; phone/desktop configuration controls and physical market acceptance still needed. Shared revision 238adb0. Prior monitor commit unit checks passed; full CI had a chart-drawing fixture timeout, not yet resolved.


### Responsive Level Scanner configuration dialog
Add shared desktop/mobile Level Scanner modal beside Notifications in the existing Live workspace. Default source/exact contract follows current chart where available; source opt-in confirmation, device setup shortcut, CRUD, pause/rearm and trigger history. Responsive theme-native controls, no added chart or trading dependencies. Display server-reported subscription status and last observed trade separately from armed rule status; a closed market need not produce trades. Scheduler must have an enabled device to resolve/continue a real ProjectX feed. Enforce contract capacity when rearming and prevent create request IDs bypassing limits. Existing HTTPS Chromium fixture checks empty state and notification navigation; real configured source CRUD/trigger browser acceptance remains to add. Previous runtime server typecheck/build/unit tests passed. Shared revision 238adb0.


### Scanner browser CRUD acceptance and exact subscription status
Expand the existing real HTTPS/virtual passkey Chromium fixture with temporary SQLite-only ProjectX connection and exact delivery (no token/API key, no scheduler/provider requests). Exercise source enable/disable, create, close/reopen persistence, pause/rearm, edit, history, deletion and mobile overflow; delete fixture provider before later checks. Expose acknowledged subscription contract IDs separately from source-level status so an armed alert on a new delivery is not shown as confirmed monitored prematurely. Delivery history resolves current recipient name with owner/origin scoping. Previous backend runtime CI all green (49157897011). New browser fixture and UI checks pending CI.


### Scanner failure-state and freshness guard
Correct nonblocking confirmation-hook naming flagged by the existing static browser-dialog test; retain the test unchanged. Monitoring now fails closed on crossing persistence errors, reports unavailable/retry instead of a silently detached listening consumer, and clears baselines across late (>120s) or implausibly future (>30s) trade timestamps. Tests cover transaction failure, retry and stale/replayed trades. These conservative freshness bounds are an initial implementation policy; validate real provider timestamps on Babylon before live acceptance. Shared revision 238adb0. Latest UI acceptance pending CI.


### Native chart-linked scanner rules (stage 1)
Additive SQLite link stores exact drawing identity, tool and anchor time with alert scope; moves reset evidence and preserve armed state only when previously armed, deletion detaches and pauses while retaining trigger history. Manager price editing is disabled on linked rules. API accepts explicit drawing changes scoped to the owner/provider/exact delivery. Chart interaction integration follows; do not publish this intermediate commit alone. Shared revision daf2d94.


### Chart creation and lifecycle
Live ChartGrid now uses a host-owned bell action when one supported price-pane horizontal line/ray is selected, independent of order-execution capability. A dialog pre-fills the exact drawing price, asks only for name/direction and shows explicit monitoring-off warning. After creation the drawing is rekeyed with a UUID, retained in desktop layout, and linked rules are reconstructed from the server when opening the same exact contract (including phone reload). Explicit move/remove events call the scoped server API; deletion pauses/detaches preserving evidence, manager deletion removes the managed line on reconciliation. Local pending/failed changes prevent reconciliation and show retry warning; no action inferred from switching/restoring a chart. Only anchor and tool are restored on phone, not the original styling. Test exact scope, unsupported drawing tools and idempotent reconciliation. Real device chart gestures and multi-client/failed request acceptance still require verification. Shared revision daf2d94.

### Chart alert browser acceptance
Extend isolated Chromium chart preview with actual RR Grid, public TradeCanvas drawing API and intercepted scanner endpoints: select line, create from drawing price, change price, reopen at phone viewport and restore exact UUID, delete and pause. Creation retry is idempotent for the exact same scoped definition. No real provider or live market. Browser acceptance pending CI; physical touch gestures still need acceptance.

### Shared Live drawings (storage stage)
Owner confirmed normal drawing data should be shared between phone/desktop/browser independent of chart layout, with original trade evidence immutable. Add server-owned exact-delivery drawing sets, revision-checked writes and one-time conservative legacy initialization. Preserve old layout; only seed unambiguous saved symbols under a single known provider connection. Keep scanner-owned UUID lines separate to avoid duplicate records. UI integration and scanner fixture correction pending; do not promote intermediate commit.

### Shared Live drawings client integration
Ordinary drawing changes now use the revisioned server set for the active exact delivery. Phone/desktop retain independent chart layout; both load shared drawings and reconcile periodically without touching scanner-owned lines. Concurrent stale writes retain the local draft and show explicit use-shared/keep-mine choices. Migration retains a separate immutable copy of the old drawing bank; only unambiguous single-source legacy sets migrate automatically. Scanner conversion updates the ordinary set after rekeying (separate requests, retry warning if ordinary write fails). Actual browser fixture expanded; pending CI. Full cross-device live acceptance, ambiguous legacy migration UX and atomic scanner conversion remain follow-up checks.

### Atomic scanner conversion and refresh races
Creating a chart-linked scanner rule now converts a saved ordinary drawing in one SQLite transaction, checks its exact price/tool/anchor and shared revision, and returns the new drawing set; idempotent retry never removes a second ordinary drawing. Both clients see one linked line instead of duplicate ordinary/alert lines. Refreshes no longer accept a newer server revision over pending edits silently; pointer release defers reconciliation until chart event dispatch completes. API fixture tests stale revision, successful conversion and idempotent retry. Original line styling on scanner-managed reconstruction is still limited to the linked-line representation. CI pending.


### Compact mobile Live header
Owner requested the provider connection plug icon, account selector between Connections and gear, remaining Balance/Today P/L/Unrealized P/L in a single summary row, and existing daily-change percentage alongside the mobile chart symbol. Mobile gear opens a themed menu for Level Scanner, Notifications, Monitored accounts and Open demo; no extra shortcut row or market strip. Keep 44px portrait targets, 40px landscape controls and one-row landscape header to maximize chart height. Desktop and frozen demo layouts remain unchanged. Reuse existing daily change provenance, colors and unavailable marker. Extend real authenticated mobile fixture and chart browser fixture. Shared revision daf2d94; physical iPhone acceptance pending.

### Persistent phone Live chart layout
Mobile previously skipped all layout reads and writes. Use profile-owned `provider-mobile` (single chart only) initialized from the desktop active pane on first read, then independently save timeframe, indicator instances, legend collapse, visual settings and viewport through the existing layout capture/restore. Drawings remain separately shared; never duplicate them in the mobile layout. Faster mobile autosave plus event-triggered save and bounded keepalive on app hide. Existing desktop layout and trade evidence are untouched. Mobile-specific favourites/last tool remain browser-local; full synchronization of those and demo presentation persistence are separate tasks. Shared revision daf2d94; real iPhone suspend/reload acceptance pending.

Browser acceptance adds the real mobile LiveMirrorWorkspace with isolated deterministic REST data and intercepted profile layout endpoint. Set a 5-minute interval, add EMA, collapse legend, observe actual autosave, unmount/remount and verify restored widget state. No real provider session or orders. Await CI before publication.

### Simultaneous mobile/desktop Live (initial correction)
Owner reported desktop reconnect-required and refresh cooldown while phone connected. Confirmed production market SSE retained exclusive browser guard despite shared Market Hub. Remove it; existing canonical identity, owner/source, bounded lease and exact subscription validation remain. Reuse successful account snapshot within normal local cooldown, preserving original timestamp, token/monitor scope and fail-closed provider cooldown; cached reads must not establish fast execution baseline or reconcile newer User Hub projections. Remove redundant mobile market/connected messages, retain connection errors/recovery, prioritize native Auto control in compact status bar. Shared User Hub and chart history request deduplication still require follow-up; do not claim full multi-device live acceptance from fixtures. Shared revision daf2d94.

### Shared account User Hub
Replace remaining exclusive browser User Hub guard with same-identity session leases, scoped to owner/source/stored token and the exact common monitored-account set. Each browser has independent wake/event buffer and authorization; release of one reader does not close the other. Existing snapshots and execution preflight guards remain authoritative; revoked/changed scope terminates readers. Add mock two-reader lease tests. Historical chart bootstrap requests remain separately admitted and live simultaneous physical-device verification is outstanding.

Market subscription refinement: keep acknowledged unchanged exact deliveries streaming while other per-contract subscriptions are added/removed. Newly added deliveries remain blocked until acknowledgment; removed deliveries reset continuity; actual adapter gap/terminal still resets or ends readers. This avoids reconnect cascades when phone and desktop select different markets. Native compact Auto override accounts for TradeCanvas's narrow-width rule hiding the entire scale group. Browser fixture verifies actual Auto toggle twice. CI pending; no actual provider or physical-device verification.

### Multi-device refresh coalescing and daily percentage stability
Owner reported repeated `Another RR refresh is in progress` and desktop percentage flicker after multi-reader release. Successful cache alone did not cover requests during an active snapshot. One server-owned in-flight promise now serves identical owner/token/monitor-scope readers; per-reader access and token/scope checked after completion; no additional provider call or changed rate limits, original timestamps retained, joining readers cannot establish fast execution barriers. Actual provider errors still pause risk evaluation. Explicit recoverable stream retries can display the last verified same-session percentage dimmed for up to the existing 60-second observation age; terminal failures/revocation and session rollover still clear it. Added coalescing and percentage regression tests. No live provider verification; shared revision daf2d94.

### Multi-device architecture review (2026-12-14)
Reviewed shared Market/User Hub lifecycle, mirror refresh, chart REST and archive admission, direct Practice execution and browser interlock, chart preferences and drawing synchronization. See MULTI-DEVICE-LIVE-REVIEW.md for verified findings and phased remediation. Correct the lost previous-close reference in adapter quote batching, SSE coalescing and late-joining readers by retaining a separate exact-contract reference at its original provider time; pass it only alongside genuine live data. Never use it to refresh an execution price or infer a scanner crossing. Reset on continuity break/lease end; client existing session-bound reference validation remains authoritative. Shared revision daf2d94; no live orders/provider access.

### Shared execution reservation — first implementation
Owner approved automatic temporary coordination; actual order submission must remain browser-direct and all chart/account streams independent. Add SQLite durable owner + canonical provider identity exclusion with exact source/account/contract/nonce. Wrap all existing local Web Lock paths, including native batches, pending chains and recovery, without removing existing provider preflight or local ledger. Reserve before operation; release only after local guard is clear (verified or known preflight failure). Persist nonce before request; lost acknowledgment/release retains it. No expiration, order forwarding, automatic replay, or provider request added. UI shows peer busy and local retry-release only when no unresolved local record. The reservation protects cooperating updated RR clients; existing old tabs must be closed before update. Cross-device transfer of unresolved evidence is deliberately not implemented in this first stage: original browser can recover, but loss of that browser requires a separately designed read-only evidence recovery flow; do not manually delete the SQLite reservation. **Update 2026-12-21 (owner-approved):** the server now releases a reservation at least 2 minutes old when its latest complete account read, taken at least 30 s after the lock and no older than 30 s, shows the locked contract flat with no working/suspended orders (`releaseVerifiedFlat`). Rejected modifies of already-ended orders settle via Verify and flat recovery. See FORK-CHANGES "Stuck Practice lock". Provider authentication and multi-device acceptance still outstanding. Shared revision daf2d94.

### Temporarily hide chart alert creation controls
Owner reported desktop chart resizing on horizontal ray selection and dragging, snap-back and crosshair desynchronization. Temporarily disable the selection alert panel and creation modal by default on desktop/mobile while preserving scanner management, existing linked alert updates/removals and actual notifications. Errors remain actionable without consuming chart width. TradeCanvas uses native mouseup/touchend; defer remote drawing reconciliation through those events rather than releasing on pointerup capture/microtask. Ignore pre-mutation status responses and avoid redundant ordinary drawing replacements when only linked drawing ordering differs. Regression fixtures exercise hidden production default and retain explicit opt-in creation coverage; physical mouse/crosshair behavior remains to be checked. Shared revision daf2d94.

### Actual native drawing drag commit fix (2026-12-14)
Owner confirmed snap-back persisted after the gesture timing patch. Root cause in exact TradeCanvas pin `076a2b9`: DrawingManager.onPointerUp records undo for moving/resizing but never emits drawingUpdate; ordinary shared persistence, same-symbol grid synchronization and linked scanner updates therefore miss the final coordinates. Fixed in fork preview branch at `b5b8266` (no upstream/main merge); emit only changed drawing commits after selected state restored, never intermediate drag or unchanged selection. Pin chart/core/commons together in package and lockfile. Add native manager regression and RR actual Playwright mouse drag of a horizontal ray, assert new price persists through server refresh and phone remount. Alert creation controls remain hidden. Preview publication verified, CI pending. Shared revision daf2d94.

TradeCanvas library tests passed, including the completed-drag event regression. RR first browser attempt stopped at fixture setup (remembered interval could yield fewer than 25 bars). Explicitly select 1m and wait for chart data and a visible ray before the real mouse gesture. No relaxation of persistence assertions. TradeCanvas full CI still reports outdated generated llms-full.txt; preview publication, build, typecheck and tests succeeded. RR release remains gated on its exact CI.

### Desktop Live header and daily display stability
Owner requested desktop Level Scanner, Notifications and Open demo in the existing gear, and remove normal Practice execution connected text. Share the mobile Live settings menu across both layouts, retain monitored-account settings and actionable execution/recovery messages. Give desktop a symmetric independent center account column and fixed tabular percentage width; mobile gets a bounded percentage width. UI-only same-session/exact-contract last verified percentage cache covers temporary missing reference or observation for at most the original 60-second age; muted on recovery, cleared for revoked/terminal state, expiry, rollover and market switch. No execution-price changes. Browser geometry and desktop menu coverage added. Native drag regression also explicitly fits viewport to the fixture's loaded bars (previous retry failed before drag because ray was outside the saved view). Library tests passed; full RR CI pending. Shared revision daf2d94.

### Daily percentage subsecond clock correction (2026-12-14)
Owner observed unavailable between normal percentage updates. Found a reproducible timestamp edge: the render clock was truncated to whole seconds before checking a millisecond provider quote, so an otherwise tolerated subsecond lead could alternate valid/invalid with the phase of the second. Use exact milliseconds in Live display validation and do not overwrite an existing reference with an implausibly future-dated quote. Added a successive-update regression. Also correct the duplicate `geometry` declaration that stopped the previous Chromium CI fixture before execution. Actual Babylon/provider reproduction is not yet verified; do not claim this is the only cause. Shared revision daf2d94.

### Shared Live statistics and history period (2026-12-14)
Owner requested removing the redundant mobile history selector. Live statistics already owns the same controlled historyScope and choosePeriod handler used by the history query and chart execution scope. Remove only the second control; preserve history title, loading/error indication, pagination reset, account isolation and data provenance. Extend authenticated mobile browser acceptance to switch all three periods via statistics and verify history title, and verify desktop has one selector. No provider, execution or database change. Shared revision daf2d94; CI and physical-device acceptance pending.

### Compact desktop notifications — backend foundation (2026-12-14)
Owner chose reuse the existing chart toolbar bell, compact indicator-style list, automatic creation/highlight from selected horizontal line/ray, edit/delete, manual level entry, Touch only in first version and capture creation timeframe for later candle-close conditions. Add additive touch/TF metadata and independent exact-market drawing attachments. Keep legacy directional rules and reserved-ID links intact until a deliberate compatibility strategy; new touch attachments never convert or rekey drawings. Update/remove via revision-checked shared drawing writes atomically. Actual exact-level trade or continuous crossing from either direction triggers once; no inferred gap crossings. Existing push authorization and monitoring grants unchanged. Backend tests added. Do not promote this intermediate commit until UI integration is complete. Shared revision daf2d94.

### Desktop notification list (2026-12-14)
Reuse TradeCanvas host bell callback, disable native widget alert UI in desktop Live, render compact themed list without resizing chart. Capture exact widget/market/TF/selected supported drawing at open; auto-create only after shared revision is settled; highlight and scroll existing or new row. Manual Touch alerts use active market/timeframe defaults, editable. Attached drawing prices stay chart-owned; edit timeframe or arm/pause, remove notification without modifying ordinary drawings. Legacy linked deletion materializes the existing line as an ordinary drawing (uses local styling if available, otherwise previous reconstruction style), then removes alert. Explicit legacy chart deletion now deletes its alert. Existing directional conditions unchanged. Test full desktop lifecycle and physical appearance before release; mobile adaptation deferred. Shared revision daf2d94.

Desktop bell integration: pin published TradeCanvas preview 93b9328, extend real Chromium fixture with native bell click, shared-drawing attachment, highlight/deduplication, timeframe editing, notification-only deletion, manual level and deletion via chart. Scanner administration also creates Touch by default. Corrected unsupported Vitest matcher in identical library runtime's test-only follow-up; generated TradeCanvas documentation still requires regeneration with local package tooling. RR full CI pending. No release approval before browser tests pass.

### Installed iPhone PWA startup recovery (2026-12-14)
Owner reported installed app black splash followed by white screen; Safari on same phone works. Exact native cause unverified. Approved version 2442285 had empty app HTML and window.onload initialization. Add independent themed HTML startup/recovery screen, fixed diagnostic codes for asset/JS/render/timeout, immediate DOM-ready mount, React error boundary and device-access bundle fallback. Timeout remains recoverable and does not cancel a slow valid mount. Reload is user-triggered, no storage clearing, no new public routes, no authentication changes, no automatic order action. Dashboard recovery link uses existing explicit route. Preserve URL query when cleaning OAuth hash. Actual authenticated Chromium fault injection covers missing bundle, throwing bundle, render/bootstrap error and retry with retained session, plus access bundle failure. Native iOS cause/acceptance still unverified. Shared revision daf2d94. Full CI required before release.

### Notification list refinements (2026-12-14)
Owner reported deleted notification leaving its edit form open, monitoring settings closing the list, and requested the mobile-style favourites-only timeframe popup. Close a draft only on confirmed disappearance from the authoritative alert list (including other devices); do not clear it on rejected deletion. Keep parent native modal mounted while scanner opens above it, preserving draft/highlight and avoiding duplicate auto-create. Extract shared quick-picker component from mobile chart controls; desktop alert editor reads current chart's existing `tcw:tf-favorites` pins, filters allowed canonical intervals, preserves existing non-favourite TF until changed, no chart timeframe mutation. Desktop/mobile preferences stay separate. Browser fixture covers delete during edit, actual nested Level Scanner Close/Escape, favourites-only selection and retained chart interval. Shared revision daf2d94; CI pending.

Notification nested-modal regression: first scanner fixture lacked ConfirmationProvider; fixed test context. Subsequent CI passed actual Close and draft preservation, but Escape was intercepted. The pinned TradeCanvas keyboard guard recognizes explicit aria-modal/role attributes, not native dialog implicit semantics; add aria-modal=true to AppModal so focused app dialogs own shortcuts rather than the chart. Keep the real Escape assertion and check focus/ARIA. No production trading actions. Full CI required.

### Mandatory RR date/time display preferences (2026-12-14)
Owner reported the recurring browser-default date/time format bug in Level Scanner. Added a durable mandatory rule to AGENTS.md (read at every development session): every new/changed user-visible timestamp uses RR's shared preference-aware formatting, not raw browser locale formatting; review and test all three preferences before completing UI changes. Keep exchange/trading-session semantics and machine timestamps intact. Scanner last trade and trigger history now use formatDateTimeEST; browser fixture verifies a fixed UTC instant crossing midnight in Europe/Oslo with dmy-dot and 24h. Shared revision 6b29fb0. Full CI required before release.

### Inline notification controls (2026-12-14)
Owner requested direct row editing rather than a separate edit form, favourites picker on TF, one arm/disarm play/pause icon, immutable market and inline price editing. Replace edit form with direct controls, keep manual creation form. Decision: manual price is editable in row; linked price remains chart-owned/read-only until atomic linked price editing is designed, so no divergence. Touch only; condition displayed read-only, future picker when more triggers supported. Backend update-row accepts one field, preserves scope/status; TF metadata does not reset touch continuity, manual price resets generation/baseline without arming. Legacy directional conditions retained. Existing scanner editor market immutable, touch edits preserve status. Unit/API and Chromium coverage for toggle, TF, manual price, delete during inline edit and unchanged chart, retain monitoring popup and timestamp regressions. Shared revision 6b29fb0. Full CI pending.

## Browser regression checks

Use the existing fixture-based Chromium CI and extend it for reproducible UI bugs. See [Browser regression testing](BROWSER-REGRESSION-TESTING.md) for scope, diagnostics and safety boundaries.

### Backend-first architecture and automatic import ownership (2026-12-14)
Owner wants the backend to perform background work independently of any browser, leaving rendering/user interaction and browser-direct order execution on the client. Recorded as a durable architecture rule in AGENTS.md. Source audit at 9477359: server/src/node.ts already starts the opt-in ProjectX automatic journal scheduler (15-second due-time poll, configured 1/5/10/15/30-minute interval, persisted attempts/results, provider-budget deferral, restart recovery). client/trades.jsx observes its read-only status and refreshes data; other currently listed broker startup syncs are initiated by a React mount effect. CsvSandboxProvider still scans device-local folders in the browser every five seconds and stages records; it requires manual resume after reload and explicit reviewed Import to journal. The provider import roadmap already envisages server-accessible watched folders. Future migration: reusable provider-aware read-only import jobs with persisted configuration/status, one concurrent job per connection, bounded retries/cooldowns, and durable per-account file import queues using mounted allowlisted paths and reviewed mapping/validation. Keep browser-only upload/permission workflows as optional inputs, no background access to arbitrary client disks, no forced provider logins or automatic order activity. This is a planning/documentation change only; no scheduler, import or execution runtime behavior changed. Shared revision e06eb03.

### Event-driven automatic imports (2026-12-14)
Owner asked whether live provider execution events can replace frequent automatic-sync polling, including trades made directly in TSX. Yes as the preferred architecture, with REST fallback and periodic reconciliation retained for correctness. Verified source at db8100a: ProjectXUserMirror subscribes to GatewayUserTrade and buffers normalized per-leg evidence without journal writes; shared User Hub currently has browser-relay consumers only, requires identical account scope, and closes at last release. Current server timer runs separately. Documented proposed server-owned opt-in consumer, shared subscription scope, coalesced persistent dirty-account jobs using canonical importer, gap/backfill fallback and later direct execution persistence in PROVIDER-IMPORT-ROADMAP.md. Keep provider budget/authorization, no automatic new login or trading mutations. No code, timer or runtime changes; actual trade-event payload completeness and unattended coexistence need verification. Shared revision e06eb03.

### Execution-triggered journal import milestone 1 (2026-12-14)
Owner approved event-driven import work while active market makes OCO testing inappropriate. Add one persisted wake per connection at existing shared User Hub observer boundary, once per event rather than per reader. Scope to exact owner/current token/selected account (copytrade lead if configured), existing automatic sync opt-in; validate via existing normalizer; no order action/new provider session. Keep existing scheduler and budget, 5s settling/60s minimum event-attempt spacing, generation acknowledgement after nonpartial success, full reconciliation for old signals. Existing poll remains safety net and unattended path. This stage does not yet establish autonomous User Hub lease or suppress scheduled reconciliation; verify stream evidence and shared subscription ownership before enabling that. Tests use SQLite and mock User Hub only. Shared revision e06eb03. CI pending.

### Background execution import opt-in (2026-12-14)
Implemented server-owned, default-off read-only User Hub lease for existing auto-sync-enabled Topstep sources. Same canonical identity registry; background may share a superset, interactive clients can reclaim a background-only incompatible scope, no duplicate hub or change to browser order submission. Exact journal accounts and current stored token, existing Live kill switch, bounded retries. Persist catch-up on new lease, retain fallback polling for unconfirmed evidence, rejected payloads and errors. Verify execution signatures against stored raw REST evidence before clearing dirty state; healthy caught-up streams use hourly integrity fallback, configured interval when unhealthy. Settings opt-in and status, no default activation. Fixture coverage; full CI and actual inactive-market acceptance required. Shared revision e06eb03.

Event import safety review: explicitly gate live execution wake-ups by the new opt-in (off retains timer only). Persist the initial coverage gap before ordinary startup sync can advance last_sync_time; record lease-loss gaps. Normalize timestamps before hashing exact evidence. Keep pending evidence on partial or missing history, rate-limit repeat full scans after a completed full reconciliation, serialize scheduler polls, and refuse extra event-triggered authentication if the stored token expires. Settings distinguishes pending reconciliation from caught-up stream. No live tests. CI required.

### Mobile Live chart and foreground recovery (2026-12-14)
Owner screenshots: long-press pinned OHLC obscures plot, ATR label lacks value, requests taller chart, account mirror invalid after switching apps. Found exact protocol mismatch: shared cached server mirror may return 1000ms remaining cooldown; browser rejected less than 4000ms for all responses. Accept 1000ms only for explicit shared snapshot. Foreground visibility transition/persisted page restore invalidates fast account baseline, resets User Hub projections and restarts read stream after new snapshot; preserves active request ownership and provider retry deadline, rejects pre-resume responses as fresh; cached snapshot does not clear stale on recovery. Refresh local journal stats and chart/trade history on resume. Increase portrait Live chart from 43 to 49dvh (320–530px), landscape unchanged. No order submission change. Native iOS cause of every warning not established. Shared revision e06eb03. CI required.

Mobile chart library integration: host `chartOptions.features.pinnedTooltip` is false only in mobile workspaces, true on desktop. TradeCanvas preview 9667fcf adds the independent gesture switch and stable legend readout width, schedules add/remove updates, keeps current ATR first and historical value in parentheses. Extend Chromium fixture to assert collapsed ATR visible without crosshair and updated after a forming candle, mobile pin off/desktop on, 49dvh height. Foreground account read has a separate bounded abort controller, invalidates old in-flight response on resume without aborting the shared provider session or bypassing cooldown. Native iOS acceptance remains. Full CI pending; generated chart docs must be refreshed separately.

### Mobile history notice refinement (2026-12-14)
Owner requested one history notification on mobile. Remove the duplicate toolbar message, keep the severity-labelled status-bar button, open a themed dialog on tap/click with live aggregate details. Retain desktop hover details and existing blocking loading/error overlays. Add mobile fixture regression for one notice, tap, full details, close. TradeCanvas ATR compact label work is separate. Shared revision e06eb03. CI and physical-device acceptance required.

### Compact ATR legend (2026-12-14)
The previous mobile readout fix passed RR CI at ca5351c (49300779342), but the Babylon Deploy approval still pointed to 9477359 when the owner reported the problem. Actual installed revision is unverified. TradeCanvas preview eee765e keeps its prior live/hover calculation and width fixes; use a chart-legend-only ATR name, leaving the period in settings, object labels and indicator calculation. Published preview verified via Actions 49304561016. Pin all three TradeCanvas packages together. Extend the collapsed mobile regression to assert the name and exact price-formatted live value before and after the forming candle changes. Existing library historical readout tests retained. Full CI and physical iOS acceptance required; do not assume the original symptom was solely stale deployment. Shared revision e06eb03.

CI 49304976800: all 1239 executed Node tests passed (one skipped), client build and server typecheck passed; mobile notice open/details/close assertions passed. Browser regression then attempted a nonexistent Close Live fixture button. Opening the next fixture already unmounts Live; remove the redundant click without relaxing the feature assertions. TradeCanvas full CI and tests passed. Re-run exact RR revision before approval.

### 2026-12-14 — ATR visibility regression on 625697e

Reproduced with TradeCanvas eee765e. A 945 px row showed 18.1 but hid 5.3 and 2.1. The flex item shrank to the intrinsic width of a short value. The legend's ResizeObserver classified anything below 1.5 em as unusable, applying visibility:hidden even with ample space. Adding a historical reading widened the item. TradeCanvas 824be2d requires actual overflow for this fallback. No change to market data, pointer handling, storage or trade execution.

The previous preview used 25.0 and removed ATR before reload. Keep the short-value regression in scripts/atr-legend-preview.cjs. It runs in the continuous history preview with a synthetic Live workspace and in-memory layout. Check initial and restored charts without pointer input, last-bar changes, historical inspection, release and 5m switching. Compare rendered pixels against the same rectangle with transparent values. CI retains synthetic crops in rr-atr for one day.

Babylon Playwright passed 18 checks on the library fix (2dc6534). The final preview adds a scene audit harness correction. TradeCanvas CI, tests and scene audit passed on 824be2d. Mobile coverage uses Chromium touch emulation. Verify the approved RR commit and CI run in Babylon Deploy before physical-device acceptance. Shared instructions e06eb035.

### Mobile Live chart toolbar shortcuts (2026-12-14)
Owner approved replacing the compact Live ellipsis with the existing Price notifications list, moving full toolbar expansion into the Live gear, and opening the native market selector from the market symbol. Use the active widget and existing hidden native symbol trigger (same approach as indicators). Keep a compact/full toggle in Live settings; non-Live charts retain their ellipsis, and the market shortcut is shared. Phone notification favourites use mobile chart preferences. No TradeCanvas package or order execution changes. Browser fixture checks visibility, menu transitions and compact layout. Shared revision 17778fe; CI and physical phone acceptance required.

### Manual notification market labels (2026-12-14)
Owner requests friendly names alongside market choices. ChartNotificationList uses the presentation-only marketNames helper; the six Live market roots have explicit descriptions, with exact delivery tickers and provider-name fallback for unknown roots (the scanner status registry currently exposes no separate description). No registry, stored notification, monitoring or execution changes. Unit coverage for different deliveries and fallback, desktop/mobile fixture verifies displayed labels and exact MNQ creation payload. Shared revision 17778fe; CI required.

### 2026-12-15 — RESUME-01 observed minute cache foundation

Add bounded exact-contract observed OHLCV snapshots to the existing shared Market Hub and authorized lease, with local epoch/sequence, retention, partial boundary and invalid-evidence metadata. No independent provider connections, UI or execution changes. Tests cover late ticks, quiet intervals, retention, detached reader, gap and revocation. See LIVE-RESUME-CONTINUITY.md; this is internal evidence only, not verified complete provider history. Snapshot/continuation wire integration, explicit background lease and physical phone acceptance remain open. Shared revision 17778fe. Do not promote this intermediate milestone as a resume fix.

### 2026-12-15 — RESUME-01 versioned snapshot relay

Milestone 1 CI passed 49500751763. Add opt-in continuity:1 to market-events SSE, atomic initial per-contract snapshots and overlapping sequenced trade batch, no replay of cached trades. Preserve legacy reader wire format and terminate on a known gap after initial baseline. Client reader validates snapshot scope and bounds and sequenced event shape; chart recovery not yet switched on. Fixture covers detached reader, watermark, next trade, empty-baseline gap and malformed frames. Shared revision 17778fe. No background opt-in or order action change. Full CI pending; not a release candidate.

### 2026-12-15 — RESUME-01 foreground chart recovery

Opt Live into versioned market relay, add compact authoritative observed candle updates, local same-epoch recovery preserving REST prefix and replace forming/late candles by watermark, and trigger bounded chart reconnect on foreground revision without remount. No cache-derived execution prices. Missing/invalid/nonoverlapping coverage falls back to REST. Added server and client protocol/recovery regression tests. Shared revision 17778fe. Independent opt-in market subscription and real phone verification still outstanding; do not claim full unattended coverage. Full CI required.

### 2026-12-15 — RESUME-01 background market grant and integration acceptance

Default-off, device-bound per-source selection of up to six exact active deliveries via Connections → Background chart data, shared process-owned Market Hub lease, no new auth/order authority, replacement revokes grant. Fixture tests retain server history with every browser detached and check same-epoch resume, forming candle and zero extra provider reads. Full CI and physical iPhone/Practice verification required. No automatic rollover; longer/unverified gaps fall back to history. Shared revision 17778fe.

### 2026-12-15 — Owner correction: seamless chart continuity

Supersede the previous manual background market grant. Live chart demand automatically retains only each view's exact subscribed deliveries across transient transport loss; shared hub combines devices, changes demand when charts change, and releases explicit stops or expired/revoked views. Initial grace 120 minutes, bounded by existing passkey/session/token authorization; no independent background subscription, login or unattended reconnect. No settings or six-market selection. Existing dormant grant data left untouched. Tests cover phone-only gold, desktop three-market union, reattachment, market switching, stale revisions, stop, revocation and expiry. CI pending; physical iPhone acceptance still required. Shared revision 17778fe.

### 2026-12-15 — RESUME-02 Live connection intent and authentication separation

Owner reported manual reconnect after roughly ten minutes of iPhone suspension. Running revision, exact prompt and server logs not captured. Source confirms a full page recreation lost all selected provider sessions despite successful passkey-cookie restoration. Persist only connection IDs/modes in device-local UI intent scoped to a server-confirmed non-authorizing credential namespace. Restore only after successful same-origin authorization, never from local storage alone; explicit disconnect and lock clear intent. Initial transient Babylon failures retry automatically; foreground/online triggers local verification and fresh account/market baseline. Distinguish device verification from provider expiry; wait on local stored-token availability before recovering a paused provider, no autonomous provider login. Fix old-token renewal races in mirror, market catalogue/history and relay startup; late rejection cannot expire the newer stored token. Do not change 24-hour passkey lifetime, browser-direct execution or freshness checks. Shared guide 87675c3. CI and physical iPhone acceptance required; actual trigger not proven.


## Development feedback loop (2026-12-15)
- Use `npm run test:trading` for a focused local regression pass after Live/Practice changes when an authorized Node 22 checkout with installed dependencies is available. It is supplemental; the complete CI release gate remains mandatory. Do not treat a local pass as deployment approval.
- CI runs the full build/type-check/test suite plus passkey test (which requires built production assets), browser history/ATR, remaining browser interactions, and Chromium/WebKit lifecycle fixtures independently in parallel. No browser fixture or artifact removed. Compare exact-run wall time to baseline 49652057323 (158s main job, 25s Chromium lifecycle, 47s WebKit lifecycle). Extra hosted workers may slightly increase aggregate runner time. All jobs must pass on exact HEAD before updating Babylon Deploy; do not auto-deploy.
- `npm run trace:trading -- /path/to/report.json` summarizes timings, request counts, stream faults, unresolved operations and availability delays locally. Do not commit or upload original diagnostics to public GitHub; only synthetic fixtures with relative timing, fake IDs and prices. A trace is observational, not sufficient to reconstruct provider payloads or authoritative order state. Missing observations stay unknown. Turn observed failures into deterministic fixtures using actual validation logic and a simulated clock; retain user-only provider acceptance.
- Chat does not currently have an authorized Babylon shell. Do not claim local execution; use hosted CI and reserve the approved isolated runner/Work for local-only checks. No general-purpose runner on public RR Metrics or access expansion.

### Diagnostic analysis workflow (2026-12-15)
Run the existing offline trace analyzer before manually reading a trading report. Its diagnostic phases now separate preview, preview-to-submit (not necessarily human delay), submit-to-ack, ack-to-final-verification and verified-to-controls. Match provider request start/end by unique local request number, route and operation; report missing/ambiguous pairs rather than invent durations. Sum of request durations is aggregate elapsed request time, not wall time when calls overlap. Unscoped receipt wakes are not assigned to an operation. Missing stream counters and safety observations remain null; unidentified request events are counted separately and pairs with missing routes are rejected. Dropped/in-progress captures or captures without explicit stop evidence are incomplete (this does not prove provider event coverage). A later unresolved verification supersedes an earlier successful intermediate observation. Never infer actual fill time or cause from these timing fields. Raw owner reports stay local/private; only synthetic test fixtures enter GitHub. No runtime application or broker behavior changes. Shared guide 87675c3.

### Diagnostic follow-up (2026-12-16)
An entry verifier may emit adjacent same-time matching result and metrics summary, the latter without lock status. Preserve the explicit result rather than treating the summary as a new unlock or failure. A multi-unit close can time out with partial verified steps and later independently prove flat; preserve the original batch count and distinguish late exact flat evidence. See DYNAMIC-OCO-ACCEPTANCE.md G1-UX4. No trading runtime changes; full CI required.

### Native close price evidence
Offline trace analysis now compares each adjacent final-price diagnostic and correlated successful modify request to its same-aliased pre-terminal working order within the acknowledgment window. Price margins and reported-minus-requested differences use price units, not guessed tick sizes. Missing/ambiguous evidence remains unknown. Fill observation times are receipt times, not execution timestamps. No absolute prices, aliases, provider I/O or changes to trading behavior. See G1-UX7.

### Fixed native TP chart drag (2026-12-16)
See E-CHART-11. Chart drag uses the reviewed context and exact parent checks before a fresh complete account preflight. Never apply the whole-close repricing rule to a fixed drag. The offline trading trace analyzer reports timeline and dragPriceEvidence for nativeTargetExit chart releases. Use receipt times as observations only. Shared revision 4fd4b5c.

### Explicit chart TP release
Owner-selected tick-aligned TP drop is authoritative for an explicit one-contract cross-market release, rather than the old derived nominal offset. Preserve exact child, parent, whole-book and terminal verification; provider acceptance is independent. Automatic whole-close prices remain bounded. Other native move topology/stop-crossing behavior is unchanged pending separate verification. See E-CHART-12.

### Fixed Auto OCO distance feasibility
The owner requested removing the arbitrary fixed bracket 1000-tick ceiling for a controlled Practice test. UI, signed payload, exact child verification/recovery and authenticated preference validation permit positive safe integer fixed offsets >=6. Trailing stop and automatic close bounds unchanged; no dormant or hidden order implementation. See E-BRACKET-DISTANCE.

### Compact position bracket Practice experiment
See E-COMPACT-PRACTICE. MGC only, explicit session opt-in, real fixed native 10,000-tick pair per unit, exact verified child identity before chart compaction; account order details remain authoritative. No durable cross-device presentation or unattended repricing. Owner Practice acceptance pending.

### Phone menus and naming (owner decisions, 2026-12-25)
One clear job per icon on the phone: gear = the chart, plug = the TopstepX connection, bell = Alerts. No separate monitoring switches: an alert or a chosen message is itself the request to watch. No warning-type message is on without the user's choice. Alerts show their last trigger, not a history. Phone settings that save by themselves have Back and Close at the top and no Done, OK or Cancel button. Report a problem must stay reachable on the phone without developer tools, because Live on the phone has no way to Settings. Say TopstepX for the platform and Topstep only for the company. RR's own chart settings live once, in `client/components/settings/ChartSettingGroups.jsx`; the desktop Settings dialog still shows them as one list and is to be restructured with the owner at the PC.
