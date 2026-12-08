# TopstepX historical futures charts and ProjectX coverage

Investigation snapshot 2026-12-07. RR Metrics source baseline `a6ce998`. Shared Babylon workflow revision `912f3bb`. This is a chart-data investigation. [Previous observations and the current exact-delivery diagnostics](LIVE-TRADING-ROADMAP.md) record the original comparisons and Thanksgiving fixture.

## Conclusion

RR Metrics can offer a single market selector and build representative, session-aligned hourly and daily history if ProjectX returns the required expired deliveries at those resolutions. A third-party Gateway client reports this works for MNQ. The independent December 8 sample matches 8/8 daily and 9/10 hourly OHLC rows. Full-history parity remains unverified. The browser capture now establishes that TopstepX requests market-root history from its own chart service. The MGC sample supports the Q26 → Z26 → G27 reconstruction, with TopstepX’s general roll and adjustment policy still unknown. Expired sub-hour data is the main constraint on a Gateway-only solution. Keep exact delivery as the live identity and use market-root continuity for historical display.

## Numerical evidence

OHLC uses the order open / high / low / close. Dates denote trading days. The June RR data comes from the saved market-only daily session comparison for `CON.F.US.MGC.G27`. TopstepX values are the recorded chart observations in the roadmap.

| Date and source | Open | High | Low | Close | Volume |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2026-06-15 ProjectX native G27 and RR chart | 4414.1 | 4487.6 | 4398.2 | 4427.7 | 83 |
| 2026-06-15 G27 rebuilt from Chicago session hours | 4414.1 | 4487.6 | 4398.2 | 4427.7 | 83 |
| 2026-06-15 G27 rebuilt on UTC calendar date | 4411.1 | 4487.6 | 4408.2 | 4429.0 | 74 |
| 2026-06-15 TopstepX chart | 4375.7 | 4480.0 | 4371.4 | 4419.6 | Unobserved |
| 2026-11-26 G27 rebuilt; TopstepX OHLC matches | 3619.3 | 3634.6 | 3578.9 | 3593.5 | 198107 |
| 2026-11-27 G27 rebuilt; TopstepX OHLC matches | 3592.5 | 3712.6 | 3583.9 | 3681.2 | 278194 |
| 2026-11-27 ProjectX native G27, combined holiday bar | 3619.3 | 3712.6 | 3578.9 | 3681.2 | 476301 |

- June 15: both 17:00–16:00 and 17:00–17:00 America/Chicago windows select the same 18 populated hourly rows. The former uses the half-open UTC interval June 14 22:00 to June 15 21:00. Both Chicago windows also reproduce native OHLCV on June 16 (140 volume) and June 17 (49 volume). June 15 UTC grouping matches zero of four TopstepX price fields.
- June 15 TopstepX minus native G27 was −38.4 / −7.6 / −26.8 / −8.1. High–low ranges were 108.6 versus 89.4. A constant offset on this candle cannot account for the different range.
- As a boundary and wrong-date check, enumerated all 3,486 nonempty contiguous slices of the 83 timestamp-ordered captured hourly rows from June 12 to June 18 inclusive. For each slice, used first open, maximum high, minimum low, last close, and compared at the 0.1 tick. Exact OHLC matches: zero. Matches after one additive shift across all four fields: zero. Matches after a single close-implied ratio and rounding to ticks: zero. This tests whole-hour reassembly of the captured G27 sample. Sub-hour boundaries, missing transactions, another series or an adjustment on a different delivery remain possible.
- The November hours comprise 21 consecutive rows per session. Their total volume is 198107 + 278194 = 476301, matching the combined native candle. Both reconstructed OHLC sets match the TopstepX chart exactly. TopstepX per-session volumes were unavailable. December 1 and 3 exact G27 match all four TopstepX OHLC fields according to the recorded comparison. Across these fixtures, the Thanksgiving session grouping and the June price-source discrepancy require separate explanations.
- An independent June reference illustrates candidate-contract risk: Yahoo's [MGC December 2026](https://finance.yahoo.com/quote/MGCZ26.CMX/history/) listing reports 4305.1 / 4454.0 / 4305.1 / 4414.3, volume 2,010, for June 15. Relative to TopstepX the four price differences are +70.6 / +26.0 / +66.3 / +5.3. This public vendor bar is a cross-check, with its own session and close semantics. It does not identify TopstepX's delivery. Public Yahoo August and October contract history pages did not yield usable rows. CME links its historical Daily Bulletin through [DataMine](https://www.cmegroup.com/market-data/daily-bulletin.html). The dated exchange rows and a matching earlier MGC ProjectX delivery remain needed.

## Interfaces and evidence levels

| Question | Evidence | Confidence and limitation |
| --- | --- | --- |
| Normal TopstepX browser history request | Observed in the existing signed-in browser on December 8. Both daily and 30-minute chart requests used `https://chartapi.topstepx.com/History/v2` and `Symbol=/MGC` while the chart displayed `MGCG27`. | First-party chart service uses root-level lookup for these resolutions. The serving policy, mapping and adjustment remain unknown. See browser evidence below. |
| Supported Gateway endpoints | [Swagger](https://api.topstepx.com/swagger/index.html) lists `POST /api/Contract/available`, `/api/Contract/search`, `/api/Contract/searchById`, and `/api/History/retrieveBars`. [Retrieve Bars](https://gateway.docs.projectx.com/docs/api-reference/market-data/retrieve-bars/) uses a delivery identifier in its example plus range, unit, entitlement and partial-bar flag, with up to 20,000 bars/page. | Published Gateway interface. No continuous history operation appears in that interface. |
| Continuous identifiers | [project-x-py](https://texascoding.github.io/project-x-py/api/client.html#contract-rolls-and-gateway-limits) reports that `CON.F.US.MNQ` and `F.US.MNQ` returned no bars. The SDK obtains root history by discovering deliveries and composing exact-ID results. | Independent report for the stated IDs. No authenticated alias probe in this investigation. TradingView-style `MGC1!` or any first-party browser alias is unsupported by current Gateway evidence. |
| Expired deliveries | Official [Search by ID](https://gateway.docs.projectx.com/docs/api-reference/market-data/search-contracts-by-id/) shows an inactive E-mini Nasdaq March 2025 delivery. The SDK reports expired MNQ hourly/coarser history and no expired sub-hour history in its tests. | Metadata lookup alone does not establish bar availability. Verify MGC and MNQ separately by exact ID, entitlement, date, and resolution. Treat inactive and expired as distinct states. |
| Roll selection | [Topstep](https://help.topstep.com/en/articles/14434175-topstepx) says the active front month rolls during the 16:00–17:00 Central maintenance window using volume, open interest and expiration. [CME's customary U.S. index schedule](https://www.cmegroup.com/trading/equity-index/rolldates.html) gives June 15 and September 14 for 2026, with June expiration June 18. | Confirms active-contract policy inputs. It does not publish coefficients, tie-breaks, historical cutovers, an MGC roll calendar, or whether the historical chart uses the same policy. |
| Back-adjustment | [TradingView's site](https://www.tradingview.com/support/solutions/43000685266-how-can-i-enable-backadjustment-for-continuous-futures/) describes an optional additive adjustment on its continuous series, based on a pair of closes around a roll. | TradingView's site policy does not establish TopstepX settings. Zero offset on recent G27 bars is consistent with raw history and with back-adjustment anchored to the latest contract. June rules out shifting this G27 candle by one offset, leaving adjustment of another delivery open. |
| Intraday versus daily | Topstep advertises time charts down to one minute and up to one year of chart history in its [platform help](https://help.topstep.com/en/articles/14434175-topstepx). The existing numerical evidence compares TopstepX daily bars with ProjectX hourly and daily data. | No pre-roll TopstepX intraday OHLCV or delivery ID was captured. Neither consistent contract selection across timeframes nor one-year sub-hour Gateway coverage is established. |

## Recommended architecture

1. **Market-first selection.** Selecting MGC or MNQ opens the market chart automatically. Preserve the exact provider delivery for current prices, account overlays, orders and executions. Keep an advanced exact-contract view. Bind drawings and saved layouts to a stable chart-series identity with explicit migration from existing exact-contract layouts. Send provenance to diagnostics and show a compact history-coverage notice only when data is missing.
2. **Build a versioned roll map.** Cache validated exact IDs, listing and expiry metadata, and bounded overlapping history per market. Use an authoritative historical roll map if available. Otherwise use previous completed sessions' volume to choose a forward delivery, with product-specific eligibility, confirmation to prevent switching back and forth, an expiry cutoff, and open interest only where independently available. Treat CME index dates as an MNQ fallback or benchmark, and calibrate MGC separately. Freeze prior mappings until an explicit correction or policy-version change. Avoid simply concatenating overlaps and letting the later month win, since a distant month can trade well before becoming representative (G27 already traded in June).
3. **Share the roll map across resolutions.** Assign one exact delivery per exchange trading session. Fetch exact-ID history at the finest verified resolution the chart needs. Build ETH daily OHLCV from session-aligned hourly inputs when sufficient, including holiday splits supported by evidence and a timezone-aware session calendar. Keep calendar boundaries, session labels, timestamps, and trading-account dates separate. Retain raw bars and compute weekly/monthly from the session series. RTH and partial-hour boundaries require finer data. Handle missing hours explicitly without filling them with fabricated data.
4. **Ship raw prices first.** Preserve real roll gaps, mark the cutover in the series metadata, and keep adjustments display-only if later verified or requested. Validate raw/additive/ratio hypotheses using multiple pre-roll and post-roll O/H/L/C and volume observations and overlapping exact contracts. A raw match requires all OHLC at tick precision. An additive match needs the same tick offset throughout the preceding segment and a documented roll anchor. A ratio needs the same multiplier, allowing only tick rounding. Check whether volume identifies the same delivery independently.
5. **Handle missing sub-hour history honestly.** Use ProjectX as the first source for verified coverage and keep older minute data obtained under permitted archive terms. Report coverage by resolution and avoid turning hourly bars into minute candles. If old minute data is required and absent, use a separately licensed exact-contract archive, for example an approved existing Historical Futures dataset with verified delivery provenance or an exchange-data provider. [Databento](https://databento.tech/docs/examples/symbology/continuous?lang=python) offers unadjusted continuous mappings that can serve as a benchmark or licensed fallback. Its roll policy must be reconciled with RR's map. Avoid production reliance on any private first-party web route.
6. **Integrate through the existing chart-data pipeline.** Keep provider calls server-side in the bounded serialized historical queue, respect the existing connection lifecycle and backoff, and cache by provider entitlement, exact delivery, range and resolution. Keep stitched bars distinct from immutable raw history. Add fixture tests for overlap, expiry, DST, holiday splits, gaps and roll boundaries. Test at least one known MGC roll and one MNQ roll, at daily, hourly and one sub-hour resolution, before claiming parity.

## Browser evidence from the December 8 retry

Used Chrome DevTools in the already-open TopstepX tab, build 2.4.47.2, with extended trading hours selected. Changing the existing 1-hour chart to daily, then separately to 30 minutes, produced normal successful XHRs to `https://chartapi.topstepx.com/History/v2`. The daily capture also showed an adjacent `/Symbols` lookup on the same host. Both chart controls displayed MGCG27, but the requests carried the market root.

| Chart interval | Symbol | Resolution | Countback | From (Unix seconds) | To (Unix seconds) | Live |
| --- | --- | --- | ---: | ---: | ---: | --- |
| 1 day, initial request | /MGC | 1D | 314 | 1758758400 | 1796688000 | false |
| 1 day, follow-up request | /MGC | 1D | 10 | 1757548800 | 1758758400 | false |
| 30 minutes, initial request | /MGC | 30 | 314 | 1795820400 | 1796716719 | false |

The requests also carry a session parameter whose value was omitted. The network list confirmed successful HTTP 200 responses and a 204 preflight for daily history. The exact application HTTP verb was not independently read from the request details. The daily preview exposed an object with a `bars` array. Its first visible row was `t=1796709600000` (December 8 06:00 UTC), OHLC `3806.6 / 3820.8 / 3786.6 / 3799.2`, `v=116480`, `tv=103432`. This was a response observed during the live session. It is not an acceptance fixture for a completed day. Raw response inspection failed before the June row or delivery provenance could be retrieved. The request range alone does not establish returned coverage.

This resolves the request-symbol question for MGC daily and 30-minute charts. TopstepX keeps a current delivery label while requesting root history from a distinct first-party host. The observation does not establish which deliveries supplied those bars, whether prices are adjusted, or whether ProjectX exposes equivalent minute history. In particular, `/MGC` was observed only on the first-party chart service. RR Metrics should continue to use documented ProjectX interfaces for a local roll map rather than replay the browser request. The existing 1h/5m/1m chart intervals were restored. No refresh, new login, provider request replay, order action or credential export was performed.

## Next evidence that would resolve the open questions

- Extend the normal-browser capture to MNQ and to an actual pre-roll 1m or 5m window. Extract a bounded market-only sample of completed response bars across a confirmed roll for both daily and intraday, with session mode and any delivery or roll metadata. Exclude credentials, account identifiers and raw HAR. Compare with overlapping exact ProjectX deliveries without replaying any first-party request.
- From existing permitted captures or a later sanctioned historical data run, compare June 15 MGC candidate deliveries, starting with August 2026, against the observed TopstepX candle, then repeat around verified roll candidates. For MNQ use June to September and September to December 2026, with CME dates as comparison anchors. Record coverage for 1m, 5m, 60m and 1D, count and oldest/newest bar, and distinguish unknown contract, successful empty history, partial coverage, and access/rate-limit error. Pick a fully elapsed pre-roll session. Compare equal ETH/RTH modes and use the same date-label convention before interpreting differences.
- No provider login, new connection, authenticated Gateway probe, order action or production-code change was performed in this investigation. No manual action was requested.

## Fixed authenticated MGC probe (implementation; runtime evidence pending)

Connections → Diagnostics → Check MGC historical contracts runs twenty sequential, bounded steps against the existing authorized ProjectX session: exact Q26, V26, Z26 and G27 control metadata, 1m/5m/1h bars for June 15 Chicago trading session (June 14 22:00Z to June 15 21:00Z exclusive), and native daily bars June 1–December 1 with raw timestamps, June 12–18 OHLC and daily volumes for overlap assessment. Compare observed session OHLC at 0.1 tick to TopstepX reference; missing slots and observed-only aggregates are not proof of complete coverage. Metadata absence, successful empty history, provider rejection and transport/HTTP errors stay distinct; no arbitrary requests or catalogue expansion. The daily overlap may suggest volume crossover dates, not prove the TopstepX roll rule. Shared chart admission and provider backoff apply; stop on access/provider throttle; only local contention retried. No login, private browser route, orders, persisted market history, chart changes or credential export. The user should run once when not actively trading and copy the compact market-only report. Actual provider data and parity remain unverified.

## December 8 authenticated coverage results and follow-up

All 20 fixed probe steps completed. June 15 Q26 session has 23/23 hourly bars, volume 285735; native daily and hourly OHLC both 4287.4 / 4391.7 / 4283.1 / 4331.3. Compared with observed TopstepX 4375.7 / 4480.0 / 4371.4 / 4419.6, the identical +88.3 offset across all four fields is strong evidence for additive adjustment of that historical delivery, not yet proof of its roll formula across dates. V26 and Z26 each returned 23 hourly rows, G27 18; no other tested delivery matches all four fields after one additive shift. All four metadata and daily lookups succeeded. All four June 15 1m/5m lookups returned successful empty history, including active G27: this is not solely an expired-delivery issue; age and entitlement remain possible factors. Volume crossovers Q26→Z26 July 29 (89559 vs 244731) and Z26→G27 November 25 (124903 vs 392021) are candidate dates; V26 never dominates the four tested deliveries. The earlier coverage report is user-supplied market-only data, not a persisted provider response.

Follow-up: Connections → Diagnostics → Check MGC rollover adjustment performs three read-only requests through the same existing allowlist, authorization and rolling chart budget. Extracts actual daily OHLCV rows July 24–31 and November 19–30 for Q26, Z26, G27; compare shared exact provider timestamps at 0.1 tick. Report predeclared hypotheses: previous-session close gaps (July 28 + November 24), crossover-session close gaps (July 29 + November 25), crossover-session open gaps; residual versus +88.3. Exploratory exact close-gap combinations across the fixed windows are labeled separately and count all tested pairs; a numerical match alone does not establish rollover timing. No chart, provider session, production history, or orders changed. Real overlap measurements pending. Copy MGC comparison after running the new button while not actively trading.

## Rollover overlap results and isolated continuous prototype

Three overlap requests succeeded. The predeclared previous-session close hypothesis yields Q26→Z26 July 28: 4088.0−4028.6=59.4; Z26→G27 November 24: 3583.8−3554.9=28.9. Total 88.3 exactly reproduces all four June 15 TopstepX OHLC values from raw Q26. Crossover-session close yields 89.9, crossover-session open 79.5. Of 42 exploratory close pairs, a second pair (July 27 and November 19) also totals 88.3; the independently chosen volume crossover hypothesis is compelling but not conclusive. Do not treat this calibration as independent validation.

New read-only prototype button runs ten fixed history requests: three native daily series June–November and seven bounded hourly sample/roll windows. Re-derive offsets from the actual synchronized previous-session closes, retain raw OHLCV and exact delivery provenance, assign fixed candidate roll boundaries July 29 and November 25 by native daily date and preceding 17:00 Chicago hour boundary. Reconstruct in integer ticks; never infer missing anchors or interpolate missing bars. Export compact daily and hourly samples from all three segments including cutovers, with explicit missing rows and raw vs adjusted values. Native daily Thanksgiving grouping is intentionally not repaired here; compare November 27 with that limitation. No persistence, order, chart behavior or private endpoint changes. Compare independent daily dates (June 16, July 28–29, August 10–11, November 24–25 and 30) and selected hourly timestamps with the same ETH TopstepX chart. The runtime sample and independent chart comparison are recorded below. The general rollover rule remains unverified.

## December 8 independent TopstepX MGC chart comparison

Compared the user-exported prototype from PR #207 (`586662f`) against the existing authenticated TopstepX chart (build 2.4.47.2, displayed `MGCG27`, ETH). Used the normal daily and hourly controls, Go to, and the crosshair. Read OHLC and the Volume legend with the crosshair date or time label visible. The earlier browser request evidence above identifies `/MGC` for daily and 30-minute history. This comparison added chart observations and did not inspect hourly request payloads or delivery metadata. Restored the original three-chart layout and intervals (1h/5m/1m). ETH and the display timezone were kept throughout.

The export contained 127 daily candles and 274 sampled hourly candles. It applied +88.3 to Q26, +28.9 to Z26 and 0 to G27, using prior-session close gaps of 59.4 and 28.9. June 15 daily was the calibration and is excluded below. Each row shows TopstepX OHLC and displayed volume alongside the prototype's full volume count. A matching OHLC row means all four fields agree at the 0.1 price tick. Volume is the chart's abbreviated display and cannot establish exact equality.

### Daily ETH trading dates (2026)

| Trading date | TopstepX OHLC | OHLC vs prototype | TopstepX volume | Prototype volume |
| --- | --- | --- | ---: | ---: |
| 2026-06-16 | 4419.6 / 4464.8 / 4415.0 / 4441.6 | Match | 232.46K | 232460 |
| 2026-07-28 | 4168.8 / 4174.3 / 4099.4 / 4116.9 | Match | 191.06K | 191057 |
| 2026-07-29 | 4110.9 / 4205.5 / 4082.7 / 4155.4 | Match | 244.73K | 244731 |
| 2026-08-10 | 4428.9 / 4482.8 / 4402.6 / 4477.6 | Match | 239.44K | 239439 |
| 2026-08-11 | 4479.4 / 4524.0 / 4444.7 / 4457.0 | Match | 286.21K | 286313 |
| 2026-11-24 | 3665.3 / 3705.9 / 3574.1 / 3583.8 | Match | 353.02K | 353017 |
| 2026-11-25 | 3586.0 / 3619.2 / 3453.6 / 3617.7 | Match | 392.02K | 392021 |
| 2026-11-30 | 3684.0 / 3731.7 / 3634.3 / 3652.8 | Match | 334.47K | 334474 |

Daily labels identify trading sessions. The prototype's native daily timestamps at 00:00 UTC are date keys for this comparison. August 11 volume (286.21K versus 286313, which rounds to 286.31K) differs beyond display precision. The other seven daily volumes agree at the displayed precision.

### Hourly ETH bar starts (2026)

| UTC start | TopstepX crosshair label | TopstepX OHLC | OHLC vs prototype | TopstepX volume | Prototype volume |
| --- | --- | --- | --- | ---: | ---: |
| 2026-06-15 14:00 | Jun 15 16:00 | 4464.9 / 4480.0 / 4463.4 / 4466.9 | Match | 20.86K | 20863 |
| 2026-07-28 20:00 | Jul 28 22:00 | 4114.2 / 4119.0 / 4110.3 / 4116.9 | Match | 3.34K | 3338 |
| 2026-07-28 22:00 | Jul 29 00:00 | 4110.9 / 4122.6 / 4101.6 / 4106.2 | Match | 4.8K | 4796 |
| 2026-07-29 14:00 | Jul 29 16:00 | 4094.1 / 4097.4 / 4082.7 / 4092.4 | Match | 17.91K | 17915 |
| 2026-08-10 14:00 | Aug 10 16:00 | 4405.3 / 4440.1 / 4404.9 / 4434.0 | Match | 21.42K | 21421 |
| 2026-11-24 21:00 | Nov 24 22:00 | 3580.2 / 3584.4 / 3576.9 / 3583.8 | Match | 3.62K | 3615 |
| 2026-11-24 23:00 | Nov 25 00:00 | 3586.0 / 3596.1 / 3575.0 / 3577.9 | Match | 10.41K | 10406 |
| 2026-11-25 15:00 | Nov 25 16:00 | 3498.6 / 3500.3 / 3453.6 / 3472.6 | Match | 33.42K | 33418 |
| 2026-11-27 15:00 | Nov 27 16:00 | 3663.9 / 3665.4 / 3642.7 / 3654.1 | Open −0.1 (prototype 3664.0) | 17.67K | 17667 |
| 2026-11-30 15:00 | Nov 30 16:00 | 3679.7 / 3687.0 / 3658.8 / 3666.8 | Match | 23.93K | 23931 |

The toolbar read UTC+1 on December 8. Crosshair labels aligned with UTC+2 for June through August and UTC+1 in November. The adjacent observed close and reopen bars align with the Chicago ETH maintenance break (16:00–17:00). July 28 at 20:00 and 22:00 UTC maps to 15:00 and 17:00 CDT. November 24 at 21:00 and 23:00 UTC maps to 15:00 and 17:00 CST. The reopen bars belong to the next trading dates, July 29 and November 25.

Nine hourly candles match all OHLC fields. On November 27 at 15:00 UTC the open differs by one tick and the other three fields match. Nine hourly volumes agree at display precision. July 29 at 14:00 UTC shows 17.91K versus 17915, exactly at the display rounding boundary. The chart abbreviation leaves that comparison ambiguous. All 18 requested bars were observed. Exact TopstepX volume counts and the cause of the price and volume differences remain unknown.

The samples support the fixed additive adjustments and both candidate cutovers, including the hours immediately before and after the reopening at each roll. They leave the general roll-selection and adjustment rules, older minute coverage and full-series parity unresolved. The prototype still leaves the native Thanksgiving daily aggregation as described above.

## Persistent metadata foundation

The next implementation batch records observed contract identities from existing fresh Live catalogue and exact-metadata diagnostic responses, with no extra provider calls. Dated active-state observations are not a rollover policy. Add append-only roll-map storage primitives, not automatic map publication or chart integration. Independent MGC comparison (8/8 daily, 9/10 hourly, 71/72 OHLC fields) supports this architecture; one-tick and displayed volume differences remain provider evidence, not corrected data. Historical candle retention and archive integration are still gated. See HISTORICAL-MARKET-DATA-ARCHITECTURE.md.

## Registering the independently sample-tested map

The fixed MGC map is now eligible for explicit local registration once exact contract metadata is observed, using the existing four metadata requests. Evidence references independent comparison commit `7e184385`, bounded to June 1–November 30. Record 883/289/0 tick offsets, July 29 and November 25 ETH session boundaries, do not store source OHLCV or treat this as a general automatic roll policy. Diagnostics returns stored rows and evidence; repeat is idempotent. No automatic map activation or historical candle retention. See historical architecture guide.

### December 8 MNQ runtime evidence and independent comparison prototype

User-provided diagnostic completed all eight requests without truncation. Exact metadata recorded M26/U26/Z26/H27 with 0.25 tick size, $0.50 tick value, F.US.MNQ; Z26 was active. Returned daily counts M26 14 (June 1–18), U26 77 (June 1–September 18), Z26 132 and H27 126 (through December 7). Each of the first two adjacent pairs had exactly one observed crossover: M26→U26 June 15, previous-close gap +1173 ticks; U26→Z26 September 15, gap +1177 ticks. Z26→H27 had no observed crossover in the bounded interval. The candidate chart map anchored to Z26 has +2350/+1177/0 ticks (587.50/294.25/0 points), day boundaries June 15 and September 15, tentative hourly cutovers June 14 22:00Z and September 14 22:00Z. This is user-supplied observed diagnostic evidence, not an independently verified TopstepX map or a general rollover rule.

Connections → Diagnostics → Build MNQ continuous history prototype performs ten fixed sequential requests (three exact metadata, three daily histories, four hourly windows around both observed crossovers). Re-derive and check both crossover dates and close gaps against the prior result before emitting adjusted historical samples, requiring compatible metadata and valid ticks. Export bounded daily/hourly samples with exact delivery and raw/adjusted OHLC and volume; full response arrays remain transient. Missing or changed anchors suppress dependent adjusted samples. Compare these preselected samples independently with TopstepX before chart integration. No live chart changes, data retention, automatic map activation or order activity. Runtime verified by user-provided report. See the independent TopstepX comparison below.

All ten requests completed without truncation or errors, three compatible exact metadata observations and three daily histories, plus 90/90 hourly rows for the two June delivery windows and 67/67 for the two September windows. Both candidate gaps reproduced exactly (+1173, +1177 ticks); all eleven daily and eight hourly preselected adjusted samples were present, no validation issues. This verifies the ProjectX reconstruction, not equivalence with TopstepX. Independent comparison should use MNQZ26 continuous ETH display, same price tick, daily trading date and hourly UTC start (June/September UTC+2 display if Europe/Oslo). Compare all four OHLC fields and displayed volume, prioritizing June 12/15 and September 14/15 and the last/first hourly bars at both cutovers; include June 8 and August 10 as interior adjusted samples and December 7 as the exact anchor control. Record missing bars and mismatches instead of tuning offsets to a single sample. No raw response arrays saved in repository; the independent observations below inform the registration and resolver decisions.

## December 8 independent TopstepX MNQZ26 chart comparison

Compared the exact bounded prototype JSON from the user's diagnostic with the live chart at RR Metrics development reference [`5c8bfbf`](https://github.com/raptorjr/rrmetrics/commit/5c8bfbf887abb562d4ac5a584a65a7fe08245ef1). Reviewed the [historical data architecture](HISTORICAL-MARKET-DATA-ARCHITECTURE.md) and Babylon shared revision [`912f3bb`](https://github.com/raptorjr/babylon-development/commit/912f3bbbb2e03461af46aa01ba577ca8115d6f70).

In the existing authenticated TopstepX session, the Micro Nasdaq result resolved to **MNQZ26**. Read date and time from the crosshair and OHLC and volume from the visible legend. The intraday footer showed **ETH**. Daily crosshair labels below are trading dates corresponding to the diagnostic's UTC-midnight date keys. For hourly checks the chart was explicitly set to **UTC** and the table shows the visible bar starts. Volume equality is limited to the chart's displayed K/M precision. Price deltas are TopstepX minus prototype at 0.25 points per tick. Delivery is the prototype's source assignment.

Candidate M26 → U26 → Z26 uses June 15 and September 15 trading-date cutovers, June 14 and September 14 at 22:00 UTC for hourly cutovers, and cumulative prior-close offsets of +587.50 / +294.25 / 0 points (+2350 / +1177 / 0 ticks).

| Interval | Trading date or UTC bar start | Prototype delivery | TopstepX O / H / L / C | Price comparison | TopstepX displayed volume | Prototype volume | Volume comparison |
|---|---|---|---|---|---|---:|---|
| 1D | 2026-06-08 | M26 | 29431 / 30330.5 / 29408.5 / 30024.25 | All 4 match | 3.08M | 3080738 | Matches display |
| 1D | 2026-06-11 | M26 | 29045.5 / 30129.75 / 28851.75 / 30019.75 | All 4 match | 3.67M | 3670919 | Matches display |
| 1D | 2026-06-12 | M26 | 30037.5 / 30346.75 / 29818.75 / 30264.5 | All 4 match | 2.52M | 2520398 | Matches display |
| 1D | 2026-06-15 | U26 | 30394.25 / 31212.75 / 30394.25 / 31125.5 | All 4 match | 1.72M | 1721764 | Matches display |
| 1D | 2026-06-16 | U26 | 31127.25 / 31269.75 / 30568 / 30594.5 | All 4 match | 2.78M | 2775306 | Matches display |
| 1D | 2026-08-10 | U26 | 30145.75 / 30279.25 / 30013.25 / 30058 | All 4 match | 2.22M | 2219540 | Matches display |
| 1D | 2026-09-14 | U26 | 29364.5 / 29600 / 29109.75 / 29489.25 | All 4 match | 1.27M | 1271547 | Matches display |
| 1D | 2026-09-15 | Z26 | 29495.75 / 29495.75 / 29208.75 / 29276.75 | All 4 match | 1.62M | 1615889 | Matches display |
| 1D | 2026-09-16 | Z26 | 29268.5 / 29552.5 / 29052.75 / 29264.75 | All 4 match | 2.14M | 2144015 | Matches display |
| 1D | 2026-11-30 | Z26 | 26824.75 / 27238 / 26768.25 / 27084.75 | All 4 match | 3.27M | 3271186 | Matches display |
| 1D | 2026-12-07 | Z26 | 26923.25 / 27120 / 26374.75 / 26503.25 | All 4 match | 3.76M | 3759978 | Matches display |
| 1h | 2026-06-11 14:00 | M26 | 29488 / 29636.25 / 29193.75 / 29236.75 | All 4 match | 538.46K | 538455 | Matches display |
| 1h | 2026-06-12 20:00 | M26 | 30239.25 / 30318.25 / 30234.25 / 30264.5 | O +11 ticks (expected 30236.5) | 41.98K | 41847 | Differs (expected 41.85K) |
| 1h | 2026-06-14 22:00 | U26 | 30394.25 / 30689.5 / 30394.25 / 30641.75 | All 4 match | 73.06K | 73061 | Matches display |
| 1h | 2026-06-15 14:00 | U26 | 30997 / 31085.5 / 30964.5 / 31071 | O -2 ticks (expected 30997.5) | 288.6K | 288600 | Matches display |
| 1h | 2026-09-14 14:00 | U26 | 29297.5 / 29382.75 / 29250 / 29305 | All 4 match | 187.18K | 187178 | Matches display |
| 1h | 2026-09-14 20:00 | U26 | 29444 / 29494.25 / 29442 / 29489.25 | O -8 ticks (expected 29446) | 18.84K | 18818 | Differs (expected 18.82K) |
| 1h | 2026-09-14 22:00 | Z26 | 29495.75 / 29495.75 / 29449 / 29458.75 | All 4 match | 15.28K | 15276 | Matches display |
| 1h | 2026-09-15 14:00 | Z26 | 29429.75 / 29432.25 / 29215.75 / 29240 | O +3 ticks (expected 29429) | 295.52K | 295519 | Matches display |

All 19 requested bars were visible. OHLC matches on **11/11 daily** and **4/8 hourly** candles, or **72/76 price fields** (44/44 daily and 28/32 hourly). All four price differences are hourly opens. Volume agrees at display precision on **17/19** candles (11/11 daily, 6/8 hourly). Both first post-cutover hourly bars agree on OHLC and displayed volume. The two last pre-cutover hourly samples agree on H/L/C and differ on open and displayed volume. The September 15 open discrepancy occurs on the unadjusted Z26 anchor. A different additive offset would also shift the fields that already agree.

This supports the candidate dates and offsets for the sampled MNQ windows. Exact TopstepX volume, the cause of the hourly discrepancies, full-series coverage, other resolutions, future rolls and automatic rule generality remain unverified. Restored the original MGCG27 three-pane layout at 1h / 5m / 1m, the active 1h pane, collapsed indicator legend and Berlin timezone. Used normal chart controls only. No orders, new login, direct provider requests, private endpoint inspection, persisted raw responses or production changes.

Next generalization step is an offline resolver test using MNQ as the second root, an explicit versioned map, and synthetic candle fixtures. Exercise daily and hourly boundary selection, integer offsets, delivery provenance, stale anchors and missing coverage while preserving exact-contract behavior when no verified map applies. Carry the observed hourly differences into the parity criteria. Before proposing automatic roll inference or broader chart parity, predeclare a holdout rollover or another root and compare additional ETH samples, including a DST or holiday case.

### March holdout negative result and coverage investigation

All four requests completed; H26 returned 10 daily rows March 2–13, M26 22 March 2–31, with 10 paired dates and zero observed crossovers. No adjustment chain was proposed. The absence of H26 rows after March 13 is a coverage observation, not proof of a rollover or zero trading volume. New explicit six-request diagnostic Inspect MNQ March coverage compares daily February 1–April 1 (exclusive) and hourly March 12–18 (exclusive) for both deliveries, with bounded date/volume/gap evidence and hourly coverage. If a unique candidate exists, report sample comparisons. If there is no crossover but a last shared row followed by new-only coverage, produce separately labelled conditional chart samples using that boundary and last paired close gap, without accepting or registering the hypothesis. Independent TopstepX comparison and possibly exchange-calendar/provider coverage evidence are necessary. No map or activation changes. CI and runtime pending.

### March coverage follow-up: observed provider evidence

The six-request follow-up completed without errors or truncation. H26 returned 29 daily bars (February 2–March 13) and 44 hourly bars (March 12 00:00–March 13 20:00 UTC); M26 returned 41 daily bars (February 2–March 31) and 92 hourly bars (March 12 00:00–March 17 23:00 UTC). Across 29 shared daily dates there were no observed volume crossovers. On March 13 outgoing volume was approximately 79 times incoming volume; incoming volume increased approximately 33-fold on March 16, with outgoing data absent. The last paired close gap was +857 quarter-point ticks (+214.25). The coverage-edge hypothesis is March 16 daily / March 15 22:00 UTC hourly, conditional Z26 offsets +3207/+2350 ticks for H26/M26 respectively. The diagnostic emitted six daily and four hourly samples for independent chart comparison; raw candle arrays are not retained here. Missing outgoing data is not zero volume, and neither true exchange expiry nor provider-wide rollover policy can be inferred from this result. CI passed and user runtime verified the diagnostic. Independent chart comparison remains the next gate; do not activate or extend any production map on this evidence alone.

### December 8 independent TopstepX MNQ March holdout

Compared the predeclared RR Metrics samples from development checkpoint `6908badec76e9112f079fff18bce1e5179728953` against the existing authenticated TopstepX MNQZ26 continuous chart using normal chart controls. The hourly chart showed Extended trading hours and fixed UTC. Daily labels are trading dates. Volume is compared at chart display precision. Prices below are O/H/L/C, and tick deltas are chart minus expected at 0.25 points per tick.

| Sample | Expected O/H/L/C | TopstepX O/H/L/C | Expected volume | Displayed volume | Comparison |
| --- | --- | --- | ---: | ---: | --- |
| Daily Mar 11 | 25816.75 / 25981.75 / 25675.50 / 25749.25 | 25816.25 / 25981.25 / 25675.00 / 25748.75 | 1931831 | 1.93M | All four −2 ticks. Volume agrees at display precision. |
| Daily Mar 12 | 25741.75 / 25751.50 / 25318.75 / 25369.00 | 25741.25 / 25751.00 / 25318.25 / 25368.50 | 2184419 | 2.18M | All four −2 ticks. Volume agrees at display precision. |
| Daily Mar 13 | 25366.75 / 25606.75 / 25135.50 / 25137.00 | 25366.25 / 25606.25 / 25135.00 / 25137.00 | 2333203 | 2.33M | O/H/L −2 ticks, C matches. Volume agrees at display precision. |
| Daily Mar 16 | 25081.00 / 25620.25 / 25077.50 / 25460.75 | 25460.75 / 25460.75 / 25460.75 / 25460.75 | 979710 | 3 | O/H/L differ by +1519/−638/+1533 ticks. C matches. Volume differs. |
| Daily Mar 17 | 25463.50 / 25702.00 / 25316.50 / 25614.50 | 25463.50 / 25702.00 / 25316.50 / 25614.50 | 1334242 | 1.33M | OHLC and displayed volume agree. |
| Daily Mar 18 | 25613.50 / 25798.25 / 25151.50 / 25193.75 | 25613.50 / 25798.25 / 25151.50 / 25193.75 | 1641155 | 1.64M | OHLC and displayed volume agree. |
| Hourly Mar 13 19:00 UTC | 25250.50 / 25251.25 / 25152.50 / 25199.25 | 25250.00 / 25250.75 / 25152.00 / 25196.75 | 149487 | 149.4K | O/H/L −2 ticks, C −10 ticks. Volume differs. |
| Hourly Mar 13 20:00 UTC | 25199.50 / 25202.50 / 25135.50 / 25137.00 | 25196.75 / 25202.00 / 25135.00 / 25137.00 | 35942 | 36.02K | O −11 ticks, H/L −2 ticks, C matches. Volume differs. |
| Hourly Mar 15 22:00 UTC | 25081.00 / 25275.75 / 25077.50 / 25264.75 | No displayed candle | 20860 | — | Unavailable in the chart. |
| Hourly Mar 15 23:00 UTC | 25265.00 / 25296.00 / 25204.50 / 25237.50 | No displayed candle | 21129 | — | Unavailable in the chart. |

The hourly chart advanced directly from Mar 13 20:00 UTC to Mar 16 20:00 UTC. The latter displayed the same flat 25460.75 OHLC and volume 3 as Mar 16 daily. Mar 16 22:00 and 23:00 UTC were visible and belong to the following evening, a day later than the requested hours. The cause of the gap and flat candle is unresolved. The interface provides chart observations only. Abbreviated volume cannot establish exact counts. Missing provider or chart bars do not establish zero volume or expiry.

[CME's U.S. equity index roll calendar](https://www.cmegroup.com/trading/equity-index/rolldates.html) lists March 16 as the customary roll and March 20 as expiration. That supports the calendar plausibility of the proposed daily date. The calendar cannot validate TopstepX's stitching, first hourly bar, or adjustment.

The independent check supports the conditional M26 +587.50 offset on the two later daily samples. It does not validate the boundary or the H26 +801.75 offset across the sampled bars. Several H26 fields are two ticks below expectation, but both March 13 closes at the end of coverage (daily and 20:00 UTC) already agree. Retuning a uniform offset would break those matches. Preserve the +857-tick (+214.25) prior paired close gap and the proposed March 16 daily / March 15 22:00 UTC hourly switch as diagnostic evidence only. Keep the coverage-boundary fallback unapproved for resolver use. A further independently observed rollover with visible bars across the boundary is needed before considering a general rule.

Restored the original MGCG27 three-pane layout (1h / 5m / 1m), active 1h pane, collapsed legends and Berlin timezone. Used chart controls in the existing session. No orders, additional authentication, provider connections, private endpoint inspection, raw data archival or production changes.

### December 8 MGC native intraday provider comparison

The predeclared diagnostic on `ef9070c63c44e2fa31cdb20b763408a3ad2f9728` ran successfully on Babylon. Both November 24 windows (Z26 21:00–22:00 UTC, G27 23:00–00:00 UTC) returned full native 1m/5m/15m/30m/1h coverage. All eight complete aggregate-to-hour comparisons matched all OHLC and volume fields exactly. The last adjusted outgoing close was 3583.8 and first incoming open 3586.0. This establishes the provider-side prototype, not TopstepX equivalence. Independent chart comparison is pending; keep minute activation gated. Do not persist raw candle arrays, interpolate missing slots, or generalize beyond observed retention and verified maps. March MNQ fallback stays diagnostic-only.

### December 8 independent TopstepX MGC November intraday rollover

Checked the ten predeclared provider samples in the existing authenticated MGCG27 continuous chart, fixed UTC and Extended trading hours. Used the ordinary chart interval, Go to and crosshair controls. For each resolution the two samples were the adjacent displayed bars on either side of the 22:00–23:00 UTC maintenance break on November 24, 2026. The outgoing candidate is MGCZ26 with +289 ticks (+28.9 points) to each OHLC field. The incoming candidate is MGCG27 with zero adjustment. Prices are O/H/L/C and deltas are TopstepX minus the reconstruction.

| Interval | UTC | Delivery | TopstepX O/H/L/C | Price deltas (ticks) | Expected volume | Chart volume | Volume comparison |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| 1m | 21:59 | Z26 | 3583.3 / 3584.4 / 3583.3 / 3583.8 | 0 / 0 / 0 / 0 | 94 | 94 | Exact, delta 0 |
| 5m | 21:55 | Z26 | 3582.3 / 3584.4 / 3582.1 / 3583.8 | 0 / 0 / 0 / 0 | 244 | 244 | Exact, delta 0 |
| 15m | 21:45 | Z26 | 3580.7 / 3584.4 / 3580.4 / 3583.8 | 0 / 0 / 0 / 0 | 815 | 815 | Exact, delta 0 |
| 30m | 21:30 | Z26 | 3579.8 / 3584.4 / 3579.4 / 3583.8 | 0 / 0 / 0 / 0 | 1435 | 1.44K | Compatible, exact delta unavailable |
| 1h | 21:00 | Z26 | 3580.2 / 3584.4 / 3576.9 / 3583.8 | 0 / 0 / 0 / 0 | 3615 | 3.62K | Compatible, exact delta unavailable |
| 1m | 23:00 | G27 | 3586.0 / 3590.0 / 3584.7 / 3588.5 | 0 / 0 / 0 / 0 | 305 | 305 | Exact, delta 0 |
| 5m | 23:00 | G27 | 3586.0 / 3591.6 / 3584.7 / 3587.0 | 0 / 0 / 0 / 0 | 723 | 723 | Exact, delta 0 |
| 15m | 23:00 | G27 | 3586.0 / 3591.6 / 3583.7 / 3590.0 | 0 / 0 / 0 / 0 | 1998 | 2K | Compatible, exact delta unavailable |
| 30m | 23:00 | G27 | 3586.0 / 3596.1 / 3583.7 / 3593.6 | 0 / 0 / 0 / 0 | 4675 | 4.67K | Compatible, exact delta unavailable |
| 1h | 23:00 | G27 | 3586.0 / 3596.1 / 3575.0 / 3577.9 | 0 / 0 / 0 / 0 | 10406 | 10.41K | Compatible, exact delta unavailable |

All ten candles were available, and all 40 price fields match at the 0.1-point tick. Volume matches exactly where the chart showed integers (5/5). The five abbreviated labels are compatible with the expected counts under two-decimal thousands formatting with trailing zeros stripped, including JavaScript `(4675 / 1000).toFixed(2) === "4.67"`. This check does not establish the chart formatter implementation or the five hidden exact volumes.

The sampled boundary and offset are consistent at all five resolutions. The outgoing close is 3583.8 and incoming open 3586.0 throughout, preserving the +2.2 point roll gap. This supports a scoped MGC intraday activation for the verified Z26→G27 map and tested native resolutions, conditional on explicit coverage and capability wiring. A single cutover does not establish historical coverage beyond the sampled windows, other markets, automatic roll inference or future anchor validity. See [architecture decision](HISTORICAL-MARKET-DATA-ARCHITECTURE.md#independent-mgc-intraday-verdict-and-activation-scope).

Restored the layout as observed at the start of this test: MGCG27 daily / 5m / 1m, 1m active, collapsed indicator legends, Berlin (UTC+1), and ETH. The 15-minute item was confirmed to be unfavorited. No provider login, order action, private endpoint inspection or production-code change. Shared Babylon instructions revision `912f3bb`.

### Independent three-market daily holdout (December 8)

The user returned a read-only comparison from the existing authenticated TopstepX session against the local report from deployed `fb548ae`. MES holdout falsified exact parity: all five pre-September-cutover checks had +2 ticks across OHLC, the September crossover had mixed field deltas, and a later October sample was exact. This suggests (does not establish) a shared rollover-reference discrepancy rather than a global price correction. Older MGC transitions had constant and nonconstant deltas; on one March session MGC and on the March index coverage edge MNQ displayed flat bars at the candidate close. These are observations of chart presentation, not proof of a provider algorithm. Several later MNQ/MGC daily samples matched. November Thanksgiving split again combined exactly to the native combined candle. H26 March overlap is missing for both indices; no fallback approval. The new check supplied one MGC incoming hourly chart sample and coverage metadata, not paired native hourly values; it does not broaden or independently revalidate the earlier narrowly scoped November experiment. Automatic discovery remains diagnostics-only, with no generic continuous chart activation or new intraday scope. Use paired native hour evidence for reference-price and session reconciliation, followed by independent holdout checks. See [architecture decision](HISTORICAL-MARKET-DATA-ARCHITECTURE.md#independent-holdout-verdict--activation-remains-blocked-2026-12-08). No raw data from this user report in Git.

### December 8 independent hourly and daily reconciliation

The user's second Work investigation confirmed the deployed revision `6f18acc` and all 15 completed hourly collection jobs through read-only local SQLite (clipboard report access did not return its body). All nine observed final paired hourly close gaps match the corresponding native daily gaps. MES's clean June post-roll and September pre-roll hours support a two-tick higher cumulative offset on earlier legs; the inferred June increment is unchanged, while the September increment differs by two ticks. Nonuniform residuals on neighboring hours and the unadjusted current leg show that a constant adjustment alone cannot reproduce every candle. Clean hourly and daily observations agree about the earlier price-level difference; they do not establish separate adjustment constants by timeframe.

The official [CME equity settlement method](https://cmegroupclientsite.atlassian.net/wiki/spaces/EPICSANDBOX/pages/457418067/E-Mini%2BStandard%2Band%2BPoors%2B500%2BFutures) provides a plausible alternate reference: MES follows ES settlement and the next-month price may be derived from the spread. Official June 12 and September 11 contract-level settlement values remain unverified; the [CME settlement data FAQ](https://www.cmegroup.com/articles/faqs/access-to-cme-group-settlement-data-faq.html) describes DataMine access, and an additional public search did not obtain either record. The third-party roll table agrees with the inferred September offset but not the independently inferred June increment, so do not adopt it or label it official settlement evidence.

The native hourly aggregation used Chicago 17:00 session starts, first open, maximum high, minimum low, last close. It reproduced both separate MGC Thanksgiving sessions, and merging those sessions reproduced the single native daily row. It also resolved the MGC May 26 opening-only discrepancy, with all four fields matching TopstepX. On MGC March 27 and MNQ March 16 the TopstepX daily legends again displayed four equal prices at the adjusted candidate close on the selected dates, although the corresponding 23 native hours had substantial ranges. This confirms the observation, not its source (daily data vs chart rendering). No valid earlier March paired crossover for the indices was found. Keep automatic activation and new intraday stitching off; do not mimic flat bars or apply a fitted MES correction. Preserve previous narrow verified scopes. No new collection or deployment indicated. See the latest architecture checkpoint; raw rows and exact user-local price samples remain outside Git.
