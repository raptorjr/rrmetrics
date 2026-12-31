import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getReplaySession, saveMultiMarketReplaySession, createReplaySession, requestPropPayout, replayAnalytics } from '../db/replay-sessions';
import { createPropJourney, writePropRuleSet, listPropRuleSets, getPropJourney, resetPropCombine, depositPropBudget, startPropXfa } from '../db/prop-accounts';
import { writeOhlcvBarsToParquet } from './market-data-parquet';
import { selectPagedReplayDatasets, pagedReplayFingerprint } from './replay-source-validation';
const { createMergedReplayCursor } = require('../../../client/utils/mergedReplayCursor');
const { createMultiMarketReplay, closeMarketReplayPosition, marketBook } = require('../../../client/utils/multiMarketReplay');
const { advanceLifecycleFrame, submitLifecycleOrder } = require('../../../client/utils/multiMarketLifecycle');
const { createMarketExecutionCheckpoint } = require('../../../client/utils/multiMarketCheckpoint');
const { MLL_EXIT, chicagoMinutes } = require('../../../client/utils/propCombineRules');

// Each 2025 month: boundary bars, a midday move on the 2nd (Central time)
// and one candle after the 15:10 Central close. MNQ is $2 a point.
const MOVE = [20000, 20000, 20150, 20150, 20150];
async function setup(lows: (m: number) => number[], closes = MOVE) {
  const db = new Database(':memory:');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-prop-'));
  db.pragma('foreign_keys=ON'); db.exec(fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@example.test','')").run();
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  const bars = Array.from({ length: 12 }, (_, m) => {
    // The same move on the 2nd and the 9th, so a journey can continue in the month.
    const flat = (time: number) => ({ time, open: 20150, high: 20150, low: 20150, close: 20150, volume: 1 });
    const moveOn = (d: number) => {
      const day = (h: number, min: number) => Date.UTC(2025, m, d, h, min) / 1000;
      return [...closes.map((p, i) => ({ time: day(18, i), open: p, high: Math.max(p, 20150), low: Math.min(lows(m)[i] ?? p, p), close: p, volume: 1 })), flat(day(21, 15))];
    };
    return [flat(Date.UTC(2025, m, 1) / 1000), ...moveOn(2), ...moveOn(9), flat(Date.UTC(2025, m + 1, 1) / 1000 - 60)];
  }).flat();
  await writeOhlcvBarsToParquet(path.join(dir, 'MNQ.parquet'), bars.map(b => ({ ...b, timestamp: b.time * 1000 })));
  db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES('MNQ','owner','p','MNQ.parquet','parquet',1,'hash','ready','originals/MNQ.parquet')").run();
  db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES('MNQ','owner','MNQ','ohlcv','MNQ','1m','ms',?,?,?,'normalized/MNQ.parquet')")
    .run(bars.length, new Date(Date.UTC(2025, 0, 1)).toISOString(), new Date(Date.UTC(2026, 0, 1) - 60000).toISOString());
  return { db, dir, bars };
}
async function openCombine(db: Database.Database, bars: any[], ruleSet: { id: string; version: number }, budget = 500, shift = false) {
  const created = createPropJourney(db as any, 'owner', { name: 'J', ruleSet, sizeKey: '50k', budget, fees: { price: 49, reset: 49, activation: 149 }, practice: { requiredMarkets: ['MNQ'], ...(shift ? { mask: { version: 1, hideDates: false, shiftPrices: true } } : {}) } });
  assert.ok(!('error' in created));
  const session = getReplaySession(db as any, 'owner', (created as any).session.id)!;
  const a = Date.parse(session.startTime), b = Date.parse(session.endTime);
  const inRange = bars.filter(c => c.time * 1000 >= a && c.time * 1000 <= b);
  const datasets = selectPagedReplayDatasets(db as any, 'owner', 'MNQ', '1m', null, a, b);
  const sources = [{ key: 'MNQ::', instrument: 'MNQ', intervalSeconds: 60, loader: { fingerprint: pagedReplayFingerprint(a, b, datasets), totalBars: inRange.length, firstTime: inRange[0].time, lastTime: inRange.at(-1).time, readPageAt: async (i: number) => ({ firstIndex: i, bars: [inRange[i]] }) } }];
  const merged = createMergedReplayCursor(sources);
  const ctx = { profile: null, events: [] as any[], session: { ...session, prop: session.prop } };
  const r = await advanceLifecycleFrame(merged, createMultiMarketReplay(sources, { multipleOrders: true }), merged.initial(), ctx);
  return { session, merged, ctx, r, journeyId: (created as any).journey.id };
}
const payload = (state: any, cursor: any, revision: number, events: any[] = [], masked = false) => ({ revision, checkpoint: { ...createMarketExecutionCheckpoint(state, cursor), ...(masked ? { maskVersion: 1 } : {}), speedMode: 'time', speed: 83, quantity: 1, quantityPresets: [1, 2, 3, 5, 10], orderType: 'market', orderPrice: '',
  layout: { kind: 'grid', v: 1, layout: '1x1', rrMultiSymbol: true, rrContextSources: { MNQ: { marketKey: 'MNQ::' } }, cells: [{ symbol: 'MNQ', timeframe: '1m' }] }, riskEvents: events }, trades: state.trades });
async function step(merged: any, r: any, ctx: any, until: (r: any) => boolean) {
  while (!until(r)) { r = await advanceLifecycleFrame(merged, r.state, r.cursor, ctx); assert.equal(r.error, undefined); }
  return r;
}
const atMove = (session: any, i: number, day = 2) => { const m = new Date(session.startTime).getUTCMonth(); return Date.UTC(2025, m, day, 18, i) / 1000 + 60; };

test('a wick through the MLL fails the Combine on the server', async () => {
  // A low of 19800 on the third move candle: long 10 MNQ from 20000 touches -$4,000 at the worst price.
  const { db, dir, bars } = await setup(() => [20000, 20000, 19800, 20150, 20150]);
  try {
    const { session, merged, ctx, r: first, journeyId } = await openCombine(db, bars, { id: 'topstep-standard', version: 1 });
    const link = session.prop as any;
    assert.equal(link.stage, 'combine'); assert.equal(link.size.maxLossLimit, 2000); assert.deepEqual(link.history, []);
    let r = await step(merged, first, ctx, x => x.state.clock >= atMove(session, 1));
    r = { ...r, state: (await submitLifecycleOrder(merged, r.state, r.cursor, 'MNQ::', { type: 'market', direction: 'long', quantity: 10 }, ctx)).state };
    const save = (data: unknown) => saveMultiMarketReplaySession(db as any, 'owner', session.id, data, dir);
    r = await step(merged, r, ctx, x => x.state.clock >= atMove(session, 2));
    assert.ok(r.state.capitalFailureClock, 'failed on the wick');
    assert.equal(r.state.trades.at(-1).reason, MLL_EXIT);
    assert.deepEqual(await save(payload(r.state, r.cursor, 0)), { revision: 1 });
    assert.equal(getPropJourney(db as any, 'owner', journeyId)!.accounts[0].status, 'failed');
    const view = getReplaySession(db as any, 'owner', session.id)!;
    assert.equal(view.accountStatus, 'depleted'); assert.equal(view.canContinue, false);
    // Reset: pays the reset fee and opens Combine 2 with the same markets.
    assert.equal((resetPropCombine(db as any, 'owner', 'missing') as any).status, 404);
    const reset = resetPropCombine(db as any, 'owner', journeyId) as any;
    assert.equal(reset.session.startingBalance, 50000); assert.deepEqual(reset.session.requiredMarkets, ['MNQ']);
    // The reset continues the timeline: the next trading day's open, same month, same price shift seed.
    const resetStart = Date.parse(reset.session.startTime) / 1000;
    assert.equal(chicagoMinutes(resetStart), 17 * 60); assert.ok(resetStart > r.state.clock && resetStart < r.state.clock + 86400);
    assert.equal(reset.session.endTime, session.endTime);

    assert.deepEqual(reset.journey.accounts.map((a: any) => [a.attempt, a.status]), [[1, 'failed'], [2, 'active']]);
    assert.deepEqual(reset.journey.ledger.map((l: any) => [l.kind, l.amount]), [['subscription', -49], ['reset', -49]]);
    assert.equal(reset.journey.budgetLeft, 402); assert.equal(reset.journey.canReset, false);
    assert.equal((resetPropCombine(db as any, 'owner', journeyId) as any).status, 409, 'only after a failure');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a realized loss through the MLL without a failure cannot be saved', async () => {
  const { db, dir, bars } = await setup(() => [20000, 20000, 19790, 19790, 20150], [20000, 20000, 19790, 19790, 20150]);
  try {
    const { session, merged, ctx, r: first } = await openCombine(db, bars, { id: 'topstep-standard', version: 1 });
    const plain = { ...ctx, session: { ...ctx.session, prop: null } };
    let r = await step(merged, first, plain, x => x.state.clock >= atMove(session, 1));
    r = { ...r, state: (await submitLifecycleOrder(merged, r.state, r.cursor, 'MNQ::', { type: 'market', direction: 'long', quantity: 10 }, plain)).state };
    r = await step(merged, r, plain, x => x.state.clock >= atMove(session, 3));
    const closed = closeMarketReplayPosition(r.state, 'MNQ::', marketBook(r.state, 'MNQ::').position.id);
    assert.equal(closed.trade.pnl, -4200);
    const result = await saveMultiMarketReplaySession(db as any, 'owner', session.id, payload(closed.state, r.cursor, 0), dir) as any;
    assert.equal(result.status, 400); assert.match(result.error, /Maximum Loss Limit/);
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a Combine passes at the day end, becomes read-only and cannot continue to another month', async () => {
  const { db, dir, bars } = await setup(() => MOVE);
  try {
    const template = listPropRuleSets(db as any, 'owner')[0];
    const own = writePropRuleSet(db as any, 'owner', null, { name: 'One day', rules: { ...template.rules, consistencyPercent: null, minTradingDays: 1 } }) as any;
    const { session, merged, ctx, r: first, journeyId } = await openCombine(db, bars, { id: own.ruleSet.id, version: 1 });
    let r = await step(merged, first, ctx, x => x.state.clock >= atMove(session, 1));
    r = { ...r, state: (await submitLifecycleOrder(merged, r.state, r.cursor, 'MNQ::', { type: 'market', direction: 'long', quantity: 10 }, ctx)).state };
    r = await step(merged, r, ctx, x => x.state.clock >= atMove(session, 2));
    const closed = closeMarketReplayPosition(r.state, 'MNQ::', marketBook(r.state, 'MNQ::').position.id);
    assert.equal(closed.trade.pnl, 3000);
    r = { ...r, state: closed.state };
    const save = (data: unknown) => saveMultiMarketReplaySession(db as any, 'owner', session.id, data, dir);
    assert.deepEqual(await save(payload(r.state, r.cursor, 0)), { revision: 1 });
    assert.equal(getPropJourney(db as any, 'owner', journeyId)!.accounts[0].status, 'active', 'the day has not ended');
    assert.equal((await submitLifecycleOrder(merged, r.state, r.cursor, 'MNQ::', { type: 'market', direction: 'long', quantity: 1 }, ctx)).error, undefined, 'still open before the day ends');
    r = await step(merged, r, ctx, x => x.state.clock > atMove(session, 4) + 3 * 3600);
    assert.deepEqual(await save(payload(r.state, r.cursor, 1)), { revision: 2 });
    assert.equal(getPropJourney(db as any, 'owner', journeyId)!.accounts[0].status, 'passed');
    assert.match((await submitLifecycleOrder(merged, r.state, r.cursor, 'MNQ::', { type: 'market', direction: 'long', quantity: 1 }, ctx)).error, /passed/);
    r = await step(merged, r, ctx, x => x.finished);
    assert.deepEqual(await save(payload(r.state, r.cursor, 2)), { revision: 3 });
    const view = getReplaySession(db as any, 'owner', session.id)!;
    assert.equal(view.canContinue, false);
    assert.equal(createReplaySession(db as any, 'owner', { name: 'Next', mode: 'practice', accountId: session.accountId, previousSessionId: session.id, previousRevision: 3 }), null);
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('each new virtual month of a Combine is paid from the budget; an empty budget stops it, a deposit refills it', async () => {
  const { db, dir, bars } = await setup(() => MOVE);
  try {
    const { session, merged, ctx, r: first, journeyId } = await openCombine(db, bars, { id: 'topstep-standard', version: 1 }, 100);
    const r = await step(merged, first, ctx, x => x.finished);
    assert.deepEqual(await saveMultiMarketReplaySession(db as any, 'owner', session.id, payload(r.state, r.cursor, 0), dir), { revision: 1 });
    const next = (id: string, revision: number) => createReplaySession(db as any, 'owner', { name: 'Next', mode: 'practice', accountId: session.accountId, previousSessionId: id, previousRevision: revision });
    const month2 = next(session.id, 1)!;
    assert.ok(month2); assert.equal(month2.sequence, 2); assert.deepEqual((month2.prop as any).history, []);
    let journey = getPropJourney(db as any, 'owner', journeyId)!;
    assert.deepEqual(journey.ledger.map(l => [l.kind, l.amount, l.note]), [['subscription', -49, 'Combine 1, first month'], ['subscription', -49, 'Combine 1, month 2']]);
    assert.equal(journey.budgetLeft, 2);
    const s2 = getReplaySession(db as any, 'owner', month2.id)!;
    const a = Date.parse(s2.startTime), b = Date.parse(s2.endTime);
    const inRange = bars.filter(c => c.time * 1000 >= a && c.time * 1000 <= b);
    const { selectPagedReplayDatasets: sel, pagedReplayFingerprint: fp } = require('./replay-source-validation');
    const sources = [{ key: 'MNQ::', instrument: 'MNQ', intervalSeconds: 60, loader: { fingerprint: fp(a, b, sel(db, 'owner', 'MNQ', '1m', null, a, b)), totalBars: inRange.length, firstTime: inRange[0].time, lastTime: inRange.at(-1)!.time, readPageAt: async (i: number) => ({ firstIndex: i, bars: [inRange[i]] }) } }];
    const m2 = createMergedReplayCursor(sources), ctx2 = { profile: null, events: [] as any[], session: s2 };
    let r2 = await advanceLifecycleFrame(m2, createMultiMarketReplay(sources, { multipleOrders: true }), m2.initial(), ctx2);
    r2 = await step(m2, r2, ctx2, x => x.finished);
    assert.deepEqual(await saveMultiMarketReplaySession(db as any, 'owner', s2.id, payload(r2.state, r2.cursor, 0), dir), { revision: 1 });
    assert.equal(next(s2.id, 1), null, 'the budget cannot pay month 3');
    assert.equal(getPropJourney(db as any, 'owner', journeyId)!.ledger.length, 2, 'nothing charged');
    assert.equal((depositPropBudget(db as any, 'owner', journeyId, { amount: 0 }) as any).status, 400);
    journey = (depositPropBudget(db as any, 'owner', journeyId, { amount: 100 }) as any).journey;
    assert.equal(journey.budgetLeft, 102); assert.equal(journey.feesPaid, 98);
    assert.ok(next(s2.id, 1), 'month 3 after the deposit');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// Open the latest account of a journey in the engine, like the workspace does.
async function openSession(db: Database.Database, bars: any[], sessionId: string) {
  const session = getReplaySession(db as any, 'owner', sessionId)!;
  const a = Date.parse(session.startTime), b = Date.parse(session.endTime);
  const inRange = bars.filter(c => c.time * 1000 >= a && c.time * 1000 <= b);
  const sources = [{ key: 'MNQ::', instrument: 'MNQ', intervalSeconds: 60, loader: { fingerprint: pagedReplayFingerprint(a, b, selectPagedReplayDatasets(db as any, 'owner', 'MNQ', '1m', null, a, b)), totalBars: inRange.length, firstTime: inRange[0].time, lastTime: inRange.at(-1)!.time, readPageAt: async (i: number) => ({ firstIndex: i, bars: [inRange[i]] }) } }];
  const merged = createMergedReplayCursor(sources), ctx = { profile: null, events: [] as any[], session };
  const r = await advanceLifecycleFrame(merged, createMultiMarketReplay(sources, { multipleOrders: true }), merged.initial(), ctx);
  return { session, merged, ctx, r };
}
async function winDay(merged: any, r: any, ctx: any, session: any, day = 2, quantity = 10) {
  r = await step(merged, r, ctx, (x: any) => x.state.clock >= atMove(session, 1, day));
  r = { ...r, state: (await submitLifecycleOrder(merged, r.state, r.cursor, 'MNQ::', { type: 'market', direction: 'long', quantity }, ctx)).state };
  r = await step(merged, r, ctx, (x: any) => x.state.clock >= atMove(session, 2, day));
  r = { ...r, state: closeMarketReplayPosition(r.state, 'MNQ::', marketBook(r.state, 'MNQ::').position.id).state };
  return step(merged, r, ctx, (x: any) => x.state.clock > atMove(session, 4, day) + 3 * 3600);
}

test('a passed Combine activates an XFA at $0; a payout pays the trader share into the budget and moves the MLL to $0', async () => {
  const { db, dir, bars } = await setup(() => MOVE);
  try {
    const template = listPropRuleSets(db as any, 'owner')[0];
    const quick = { ...template.rules, consistencyPercent: null, minTradingDays: 1, xfa: { ...template.rules.xfa!, standard: { winningDays: 1, minDayProfit: 150 } } };
    const own = writePropRuleSet(db as any, 'owner', null, { name: 'Quick', rules: quick }) as any;
    const combine = await openCombine(db, bars, { id: own.ruleSet.id, version: 1 });
    assert.equal((startPropXfa(db as any, 'owner', combine.journeyId, { payoutPath: 'standard' }) as any).status, 409, 'not passed yet');
    let r = await winDay(combine.merged, combine.r, combine.ctx, combine.session);
    // A level drawn in the Combine comes along to the XFA in the same month.
    const drawn = payload(r.state, r.cursor, 0) as any;
    const level = { id: 'level-1', type: 'horizontalLine', points: [{ time: atMove(combine.session, 1), price: 20100 }] };
    drawn.checkpoint.layout = { ...drawn.checkpoint.layout, rrDrawings: { MNQ: [level] } };
    assert.deepEqual(await saveMultiMarketReplaySession(db as any, 'owner', combine.session.id, drawn, dir), { revision: 1 });
    assert.equal((startPropXfa(db as any, 'owner', combine.journeyId, { payoutPath: 'weekly' }) as any).status, 400);
    const started = startPropXfa(db as any, 'owner', combine.journeyId, { payoutPath: 'standard' }) as any;
    assert.equal(started.session.startingBalance, 50000);
    assert.equal(started.session.prop.stage, 'xfa'); assert.equal(started.session.prop.payoutPath, 'standard'); assert.deepEqual(started.session.prop.payouts, []);
    assert.deepEqual(started.journey.accounts.map((a: any) => [a.stage, a.attempt, a.status]), [['combine', 1, 'passed'], ['xfa', 1, 'active']]);
    assert.equal(started.journey.accounts[1].parentAccountId, combine.session.accountId);
    assert.deepEqual(started.journey.ledger.map((l: any) => [l.kind, l.amount]), [['subscription', -49], ['activation', -149]]);
    assert.equal((startPropXfa(db as any, 'owner', combine.journeyId, { payoutPath: 'standard' }) as any).status, 409, 'only once');
    assert.equal(getPropJourney(db as any, 'owner', combine.journeyId)!.canNewCombine, true, 'the next Combine may run beside the XFA');
    // The XFA continues the journey's timeline: same month, from the next trading day's open.
    const x = await openSession(db, bars, started.session.id);
    assert.equal(new Date(x.session.startTime).getUTCMonth(), new Date(combine.session.startTime).getUTCMonth());
    const xStart = Date.parse(x.session.startTime) / 1000;
    assert.equal(chicagoMinutes(xStart), 17 * 60, '17:00 Central'); assert.ok(xStart > atMove(combine.session, 4) && xStart < atMove(combine.session, 0) + 86400, 'the same evening');
    assert.equal(x.session.endTime, combine.session.endTime);
    assert.deepEqual((x.session.priorSetup as any).drawingsByMarket, { 'MNQ::': [level] });
    // It starts on the Scaling Plan's lowest tier: 2 minis = 20 micros.
    let xr = await step(x.merged, x.r, x.ctx, (v: any) => v.state.clock >= atMove(x.session, 1, 9));
    assert.match((await submitLifecycleOrder(x.merged, xr.state, xr.cursor, 'MNQ::', { type: 'market', direction: 'long', quantity: 21 }, x.ctx)).error, /Max 2 contracts/);
    xr = await winDay(x.merged, x.r, x.ctx, x.session, 9);
    assert.deepEqual(await saveMultiMarketReplaySession(db as any, 'owner', x.session.id, payload(xr.state, xr.cursor, 0), dir), { revision: 1 });
    const pay = (amount: number, revision = 1) => requestPropPayout(db as any, 'owner', x.session.id, { amount, revision }) as any;
    assert.equal(pay(1000, 0).status, 409, 'save first');
    assert.match(pay(1600).error, /between \$125 and \$1500/);
    assert.equal(pay(100).status, 400);
    const paid = pay(1000);
    assert.deepEqual(paid.prop.payouts, [{ clock: xr.state.clock, amount: 1000 }]);
    const journey = getPropJourney(db as any, 'owner', combine.journeyId)!;
    assert.deepEqual(journey.ledger.at(-1)!.amount, 900); assert.equal(journey.payoutsReceived, 900); assert.equal(journey.net, 900 - 49 - 149);
    assert.equal(pay(500).status, 409, 'the winning-day count restarted');
    const after = getReplaySession(db as any, 'owner', x.session.id)!;
    assert.deepEqual((after.prop as any).payouts, paid.prop.payouts);
    // Analytics offers the whole journey as one virtual account: Combine then XFA, renumbered.
    const analytics = replayAnalytics(db as any, 'owner') as any;
    const journeyAccount = analytics.accounts.find((a: any) => a.id === 'journey:' + combine.journeyId);
    assert.equal(journeyAccount.name, 'J · journey'); assert.equal(journeyAccount.tradeCount, 2);
    assert.equal(journeyAccount.propJourneyId, undefined, 'the journey is not one of its own accounts'); assert.equal(journeyAccount.mode, 'practice');
    const periods = analytics.practicePeriods.filter((p: any) => p.accountId === journeyAccount.id);
    assert.deepEqual(periods.map((p: any) => [p.id, p.sequence]), [[combine.session.id, 1], [x.session.id, 2]]);
    assert.equal(analytics.practicePeriods.filter((p: any) => p.accountId === combine.session.accountId).length, 1, 'the accounts stay as they are');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('blind practice: a journey keeps one price shift per month across its accounts', async () => {
  const { db, dir, bars } = await setup(() => MOVE);
  try {
    const { session, journeyId } = await openCombine(db, bars, { id: 'topstep-standard', version: 1 }, 500, true);
    const seed = (id: string) => (getReplaySession(db as any, 'owner', id)!.mask as any)?.seed;
    assert.equal(seed(session.id), journeyId + '|' + session.startTime);
    db.prepare("UPDATE prop_accounts SET status='failed' WHERE account_id=?").run(session.accountId);
    const reset = resetPropCombine(db as any, 'owner', journeyId) as any;
    assert.notEqual(reset.session.startTime, session.startTime, 'starts inside the month');
    assert.equal(seed(reset.session.id), seed(session.id));
    const { priceMaskOffset } = require('../../../client/utils/replayPracticeMask');
    assert.equal(priceMaskOffset(getReplaySession(db as any, 'owner', reset.session.id), 'MNQ'), priceMaskOffset(getReplaySession(db as any, 'owner', session.id), 'MNQ'));
    assert.ok(priceMaskOffset(getReplaySession(db as any, 'owner', session.id), 'MNQ') > 0);
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
