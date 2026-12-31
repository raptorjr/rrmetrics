import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import prop from '../routes/prop-accounts';
import backtesting from '../routes/backtesting';
import { validatePropRules, listPropRuleSets, propAccountFor } from '../db/prop-accounts';

function setup() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  const schema = fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8');
  db.exec(schema);
  db.exec(schema); // additive and safe to run twice
  for (const id of ['owner', 'other']) db.prepare('INSERT INTO profiles(id,email,password_hash,created_at) VALUES(?,?,?,?)').run(id, id + '@example.test', '', '2026-01-01');
  // Metadata-only coverage: twelve full months of MNQ for the practice pool.
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES('f','owner','p','MNQ.parquet','parquet',1,'hash','ready','originals/mnq.parquet')").run();
  db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES('d','owner','f','ohlcv','MNQ','1m','ms',100,?,?,'normalized/mnq.parquet')")
    .run(new Date(Date.UTC(2025, 0, 1)).toISOString(), new Date(Date.UTC(2026, 0, 1) - 60000).toISOString());
  const app = (id: string) => { const a = new Hono<{ Bindings: Env; Variables: AuthContext }>(); a.use('*', async (c, next) => { c.set('db', db); c.set('user', { id, email: id + '@example.test' }); await next(); }); a.route('/', prop); a.route('/', backtesting); return a; };
  const call = async (a: ReturnType<typeof app>, url: string, method = 'GET', data?: unknown) => {
    const r = await a.request(url, method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { status: r.status, body: await r.json() as any };
  };
  return { db, owner: app('owner'), other: app('other'), call };
}

test('built-in Topstep templates are valid, immutable and ship both payment paths', async () => {
  const { db, owner, call } = setup();
  const sets = (await call(owner, '/api/prop/rule-sets')).body.ruleSets;
  assert.deepEqual(sets.map((s: any) => s.id), ['topstep-standard', 'topstep-no-activation-fee']);
  for (const s of sets) {
    assert.ok(s.builtIn); assert.ok(validatePropRules(s.rules));
    assert.equal(s.rules.consistencyPercent, 55); assert.equal(s.rules.mllType, 'trailing_eod'); assert.equal(s.rules.closeTime, '15:10');
    assert.deepEqual(s.rules.sizes.map((z: any) => [z.key, z.startingBalance, z.profitTarget, z.maxLossLimit, z.maxMinis]),
      [['50k', 50000, 3000, 2000, 5], ['100k', 100000, 6000, 3000, 10], ['150k', 150000, 9000, 4500, 15]]);
  }
  assert.deepEqual(sets[0].rules.sizes.map((z: any) => z.fees), [{ price: 49, reset: 49, activation: 149 }, { price: 99, reset: 99, activation: 149 }, { price: 199, reset: 199, activation: 149 }]);
  assert.deepEqual(sets[1].rules.sizes.map((z: any) => z.fees), [{ price: 85, reset: 85, activation: 0 }, { price: 129, reset: 129, activation: 0 }, { price: 199, reset: 199, activation: 0 }]);
  assert.deepEqual(sets[0].rules.sizes.map((z: any) => z.dailyLossLimit), [1000, 2000, 3000]);
  assert.equal((await call(owner, '/api/prop/rule-sets/topstep-standard', 'PUT', { name: 'x', version: 1, rules: sets[0].rules })).status, 400);
  assert.equal((await call(owner, '/api/prop/rule-sets/topstep-standard', 'DELETE', { version: 1 })).status, 400);
  assert.equal(listPropRuleSets(db, 'owner').length, 2);
});

test('rule set validation rejects inconsistent firm rules', () => {
  const { db } = setup();
  const rules = listPropRuleSets(db, 'owner')[0].rules;
  const bad = (change: (r: any) => void) => { const r = JSON.parse(JSON.stringify(rules)); change(r); return validatePropRules(r); };
  assert.ok(bad(() => {}));
  assert.equal(bad(r => { r.sizes[0].maxLossLimit = 50000; }), null);
  assert.equal(bad(r => { r.sizes[1].key = '50k'; }), null);
  assert.equal(bad(r => { r.consistencyPercent = 0; }), null);
  assert.equal(bad(r => { r.lastEntryTime = '15:20'; }), null);
  assert.equal(bad(r => { r.sizes[0].fees.price = -1; }), null);
  assert.equal(bad(r => { r.sizes[0].profitTarget = 10.001; }), null);
  assert.equal(bad(r => { r.mllType = 'intraday'; }), null);
  assert.equal(bad(r => { r.sourceUrl = 'http://example.test'; }), null);
  assert.ok(bad(r => { r.consistencyPercent = null; r.mllType = 'static'; r.priceModel = 'one_time'; r.resetsAllowed = false; }));
});

test('own rule sets are versioned, owner-scoped and archived on delete', async () => {
  const { owner, other, call } = setup();
  const template = (await call(owner, '/api/prop/rule-sets')).body.ruleSets[0];
  const rules = { ...template.rules, consistencyPercent: 50 };
  const created = await call(owner, '/api/prop/rule-sets', 'POST', { name: 'My Topstep', rules });
  assert.equal(created.status, 201);
  const id = created.body.ruleSet.id;
  assert.equal(created.body.ruleSet.rules.consistencyPercent, 50);
  assert.equal((await call(other, '/api/prop/rule-sets/' + id, 'PUT', { name: 'stolen', version: 1, rules })).status, 404);
  assert.equal((await call(owner, '/api/prop/rule-sets/' + id, 'PUT', { name: 'My Topstep', version: 2, rules })).status, 409);
  const edited = await call(owner, '/api/prop/rule-sets/' + id, 'PUT', { name: 'My Topstep 2', version: 1, rules: { ...rules, minTradingDays: 3 } });
  assert.equal(edited.body.ruleSet.version, 2); assert.equal(edited.body.ruleSet.rules.minTradingDays, 3);
  assert.equal((await call(other, '/api/prop/rule-sets')).body.ruleSets.length, 2);
  assert.equal((await call(owner, '/api/prop/rule-sets/' + id, 'DELETE', { version: 1 })).status, 409);
  assert.equal((await call(owner, '/api/prop/rule-sets/' + id, 'DELETE', { version: 2 })).status, 200);
  assert.equal((await call(owner, '/api/prop/rule-sets')).body.ruleSets.length, 2);
});

test('a journey pins its rules, charges the first Combine from its budget and opens a practice account', async () => {
  const { db, owner, other, call } = setup();
  const journey = { name: 'Topstep 50K', ruleSet: { id: 'topstep-standard', version: 1 }, sizeKey: '50k', budget: 1000,
    fees: { price: 49, reset: 49, activation: 149 }, practice: { requiredMarkets: ['MNQ'] } };
  assert.equal((await call(owner, '/api/prop/journeys', 'POST', { ...journey, budget: 40 })).status, 400, 'budget must cover the first Combine');
  assert.equal((await call(owner, '/api/prop/journeys', 'POST', { ...journey, sizeKey: '75k' })).status, 400);
  assert.equal((await call(owner, '/api/prop/journeys', 'POST', { ...journey, fees: { price: 49, activation: 149 } })).status, 400, 'resets need a fee');
  assert.equal((await call(owner, '/api/prop/journeys', 'POST', { ...journey, practice: { startingBalance: 1 } })).status, 400);
  assert.equal((await call(other, '/api/prop/journeys', 'POST', journey)).status, 409, 'no practice data for this owner');
  assert.equal((db.prepare('SELECT COUNT(*) n FROM prop_journeys').get() as { n: number }).n, 0, 'failed creation leaves nothing behind');
  const created = await call(owner, '/api/prop/journeys', 'POST', { ...journey, dailyLossLimit: true });
  assert.equal(created.status, 201);
  const { journey: j, session } = created.body;
  assert.equal(session.mode, 'practice'); assert.equal(session.startingBalance, 50000); assert.deepEqual(session.requiredMarkets, ['MNQ']);
  assert.equal(j.budget, 1000); assert.equal(j.budgetLeft, 951); assert.equal(j.feesPaid, 49); assert.equal(j.net, -49);
  assert.deepEqual(j.options, { dailyLossLimit: true, practice: { requiredMarkets: ['MNQ'] } });
  assert.deepEqual(j.accounts.map((a: any) => [a.stage, a.attempt, a.status, a.accountId]), [['combine', 1, 'active', session.accountId]]);
  assert.deepEqual(j.ledger.map((l: any) => [l.kind, l.amount, l.accountId]), [['subscription', -49, session.accountId]]);
  assert.equal(j.rules.consistencyPercent, 55); assert.equal(j.size.key, '50k');
  assert.equal((await call(other, '/api/prop/journeys/' + j.id)).status, 404);
  assert.equal((await call(other, '/api/prop/journeys')).body.journeys.length, 0);
  assert.equal((await call(owner, '/api/prop/journeys')).body.journeys.length, 1);
  const link = propAccountFor(db, 'owner', session.accountId)!;
  assert.equal(link.stage, 'combine'); assert.equal(link.rules.sizes[0].maxLossLimit, 2000);
  assert.equal(propAccountFor(db, 'other', session.accountId), null);
  // Deleting the practice account through the normal path removes its prop link, not the journey or its ledger.
  const del = await call(owner, '/api/backtesting/replay-accounts/' + session.accountId, 'DELETE', { sessions: [{ id: session.id, revision: session.revision }] });
  assert.equal(del.status, 200);
  const after = (await call(owner, '/api/prop/journeys/' + j.id)).body.journey;
  assert.equal(after.accounts.length, 0); assert.equal(after.ledger.length, 1); assert.equal(after.ledger[0].accountId, null); assert.equal(after.budgetLeft, 951);
});

test('a rule set edit does not change a journey that already pinned it', async () => {
  const { owner, call } = setup();
  const template = (await call(owner, '/api/prop/rule-sets')).body.ruleSets[1];
  const own = (await call(owner, '/api/prop/rule-sets', 'POST', { name: 'Mine', rules: template.rules })).body.ruleSet;
  const j = (await call(owner, '/api/prop/journeys', 'POST', { name: 'J', ruleSet: { id: own.id, version: 1 }, sizeKey: '50k', budget: 500,
    fees: { price: 0, reset: 95, activation: 0 }, practice: { requiredMarkets: ['MNQ'] } })).body.journey;
  assert.equal(j.ledger.length, 0, 'a zero price is not charged');
  await call(owner, '/api/prop/rule-sets/' + own.id, 'PUT', { name: 'Mine', version: 1, rules: { ...template.rules, consistencyPercent: 30 } });
  assert.equal((await call(owner, '/api/prop/journeys/' + j.id)).body.journey.rules.consistencyPercent, 55);
  assert.equal((await call(owner, '/api/prop/journeys', 'POST', { name: 'Old', ruleSet: { id: own.id, version: 1 }, sizeKey: '50k', budget: 500,
    fees: { price: 0, reset: 95, activation: 0 }, practice: { requiredMarkets: ['MNQ'] } })).status, 404, 'only the current version starts new journeys');
});

test('XFAs run side by side up to the rule set limit; the trader can close one to free a place', async () => {
  const { db, owner, other, call } = setup();
  const template = (await call(owner, '/api/prop/rule-sets')).body.ruleSets[0];
  assert.equal(template.rules.xfa.maxActive, 5); assert.equal(template.rules.xfa.inactivityDays, 30);
  const own = await call(owner, '/api/prop/rule-sets', 'POST', { name: 'Two XFAs', rules: { ...template.rules, xfa: { ...template.rules.xfa, maxActive: 2 } } });
  assert.equal(own.status, 201);
  const created = await call(owner, '/api/prop/journeys', 'POST', { name: 'Side by side', ruleSet: { id: own.body.ruleSet.id, version: 1 }, sizeKey: '50k', budget: 2000,
    fees: { price: 49, reset: 49, activation: 149 }, practice: { requiredMarkets: ['MNQ'] } });
  assert.equal(created.status, 201);
  const id = created.body.journey.id, url = '/api/prop/journeys/' + id;
  const pass = (accountId: string) => db.prepare("UPDATE prop_accounts SET status='passed' WHERE account_id=?").run(accountId);
  const combine = (j: any) => j.accounts.filter((a: any) => a.stage === 'combine').at(-1);
  let j = created.body.journey;
  assert.equal(j.canNewCombine, false, 'one Combine at a time');
  pass(combine(j).accountId);
  j = (await call(owner, url)).body.journey;
  assert.equal(j.xfaPending, true); assert.equal(j.canNewCombine, false, 'activate the passed Combine first');
  assert.equal((await call(owner, url + '/new-combine', 'POST')).status, 409);
  j = (await call(owner, url + '/xfa', 'POST', { payoutPath: 'standard' })).body.journey;
  assert.equal(j.activeXfas, 1); assert.equal(j.canNewCombine, true, 'a new Combine runs beside the active XFA');
  j = (await call(owner, url + '/new-combine', 'POST')).body.journey;
  assert.deepEqual(j.accounts.map((a: any) => [a.stage, a.attempt, a.status]), [['combine', 1, 'passed'], ['xfa', 1, 'active'], ['combine', 2, 'active']]);
  pass(combine(j).accountId);
  j = (await call(owner, url + '/xfa', 'POST', { payoutPath: 'consistency' })).body.journey;
  assert.equal(j.activeXfas, 2); assert.equal(j.xfaLimitReached, true); assert.equal(j.canNewCombine, false);
  assert.equal((await call(owner, url + '/new-combine', 'POST')).status, 409, 'no Combine while every XFA place is taken');
  assert.equal(j.over, false);
  // Closing by hand: owner only, active XFAs only.
  const first = j.accounts.find((a: any) => a.stage === 'xfa' && a.attempt === 1);
  assert.equal((await call(other, url + '/close-xfa', 'POST', { accountId: first.accountId })).status, 404);
  assert.equal((await call(owner, url + '/close-xfa', 'POST', { accountId: combine(j).accountId })).status, 404, 'only XFAs close by hand');
  const closed = await call(owner, url + '/close-xfa', 'POST', { accountId: first.accountId });
  assert.equal(closed.status, 200);
  j = closed.body.journey;
  assert.equal(j.accounts.find((a: any) => a.accountId === first.accountId).status, 'closed');
  assert.equal(j.activeXfas, 1); assert.equal(j.canNewCombine, true);
  assert.equal((await call(owner, url + '/close-xfa', 'POST', { accountId: first.accountId })).status, 409);
  assert.equal(propAccountFor(db, 'owner', first.accountId)!.status, 'closed');
});

test('Back2Funded reactivates an XFA lost before any payout, up to twice, as a fresh XFA of the same path', async () => {
  const { db, owner, call } = setup();
  const created = await call(owner, '/api/prop/journeys', 'POST', { name: 'B2F', ruleSet: { id: 'topstep-standard', version: 1 }, sizeKey: '50k', budget: 3000,
    fees: { price: 49, reset: 49, activation: 149 }, practice: { requiredMarkets: ['MNQ'] } });
  const id = created.body.journey.id, url = '/api/prop/journeys/' + id;
  const set = (accountId: string, status: string) => db.prepare('UPDATE prop_accounts SET status=? WHERE account_id=?').run(status, accountId);
  set(created.body.journey.accounts[0].accountId, 'passed');
  let j = (await call(owner, url + '/xfa', 'POST', { payoutPath: 'consistency' })).body.journey;
  const xfa1 = () => j.accounts.filter((a: any) => a.stage === 'xfa').at(-1);
  assert.equal(xfa1().back2Funded, null, 'only a lost XFA');
  assert.equal((await call(owner, url + '/back2funded', 'POST', { accountId: xfa1().accountId })).status, 409);
  set(xfa1().accountId, 'failed');
  j = (await call(owner, url)).body.journey;
  assert.deepEqual(xfa1().back2Funded, { fee: 599, ready: true, left: 2 });
  assert.equal(j.over, false);
  const lostId = xfa1().accountId;
  const first = await call(owner, url + '/back2funded', 'POST', { accountId: lostId });
  assert.equal(first.status, 201);
  j = first.body.journey;
  assert.equal(first.body.session.prop.label, 'XFA 1 · Back2Funded 1'); assert.equal(first.body.session.prop.payoutPath, 'consistency');
  assert.deepEqual([xfa1().reactivation, xfa1().rootAttempt, xfa1().parentAccountId, xfa1().status], [1, 1, lostId, 'active']);
  assert.deepEqual(j.ledger.at(-1).kind, 'reactivation'); assert.equal(j.ledger.at(-1).amount, -599);
  assert.equal(j.accounts.find((a: any) => a.accountId === lostId).back2Funded, null, 'once per lost XFA');
  assert.equal((await call(owner, url + '/back2funded', 'POST', { accountId: lostId })).status, 409);
  set(xfa1().accountId, 'failed');
  j = (await call(owner, url + '/back2funded', 'POST', { accountId: xfa1().accountId })).body.journey;
  assert.equal(xfa1().reactivation, 2);
  set(xfa1().accountId, 'failed');
  j = (await call(owner, url)).body.journey;
  assert.equal(xfa1().back2Funded, null, 'two reactivations per XFA');
  assert.equal(j.budgetLeft, 3000 - 49 - 149 - 599 * 2);
});

test('Back2Funded costs less with the Daily Loss Limit and needs a free XFA place and the budget', async () => {
  const { db, owner, call } = setup();
  const created = await call(owner, '/api/prop/journeys', 'POST', { name: 'DLL', ruleSet: { id: 'topstep-standard', version: 1 }, sizeKey: '50k', budget: 600,
    dailyLossLimit: true, fees: { price: 49, reset: 49, activation: 149 }, practice: { requiredMarkets: ['MNQ'] } });
  const url = '/api/prop/journeys/' + created.body.journey.id;
  db.prepare("UPDATE prop_accounts SET status='passed'").run();
  let j = (await call(owner, url + '/xfa', 'POST', { payoutPath: 'standard' })).body.journey;
  const xfa = j.accounts.find((a: any) => a.stage === 'xfa');
  db.prepare("UPDATE prop_accounts SET status='closed' WHERE account_id=?").run(xfa.accountId);
  assert.equal((await call(owner, url)).body.journey.accounts.find((a: any) => a.stage === 'xfa').back2Funded, null, 'closed, not lost');
  db.prepare("UPDATE prop_accounts SET status='failed' WHERE account_id=?").run(xfa.accountId);
  db.prepare('INSERT INTO prop_payouts(account_id,clock,amount_cents,created_at) VALUES(?,1,10000,?)').run(xfa.accountId, '2026-01-01');
  assert.equal((await call(owner, url)).body.journey.accounts.find((a: any) => a.stage === 'xfa').back2Funded, null, 'not after a payout');
  db.prepare('DELETE FROM prop_payouts WHERE account_id=?').run(xfa.accountId);
  j = (await call(owner, url)).body.journey;
  assert.deepEqual(j.accounts.find((a: any) => a.stage === 'xfa').back2Funded, { fee: 549, ready: false, left: 2 }, '$402 left of $600');
  assert.equal((await call(owner, url + '/back2funded', 'POST', { accountId: xfa.accountId })).status, 409);
  assert.equal(j.over, false, 'a deposit can still pay for it');
  await call(owner, url + '/deposit', 'POST', { amount: 200 });
  assert.equal((await call(owner, url + '/back2funded', 'POST', { accountId: xfa.accountId })).status, 201);
});

test('Deleting a journey removes its Combines and XFAs with their months, and the journey with its ledger; nothing else', async () => {
  const { db, owner, other, call } = setup();
  const made = async (name: string) => (await call(owner, '/api/prop/journeys', 'POST', { name, ruleSet: { id: 'topstep-standard', version: 1 }, sizeKey: '50k', budget: 1000,
    fees: { price: 49, reset: 49, activation: 149 }, practice: { requiredMarkets: ['MNQ'] } })).body.journey;
  const gone = await made('Gone'), kept = await made('Kept');
  db.prepare("UPDATE prop_accounts SET status='passed' WHERE journey_id=?").run(gone.id);
  await call(owner, '/api/prop/journeys/' + gone.id + '/xfa', 'POST', { payoutPath: 'standard' });
  const accounts = (db.prepare('SELECT account_id FROM prop_accounts WHERE journey_id=?').all(gone.id) as { account_id: string }[]).map(r => r.account_id);
  assert.equal(accounts.length, 2);
  assert.equal((await call(other, '/api/prop/journeys/' + gone.id, 'DELETE')).status, 404, 'owner only');
  const deleted = await call(owner, '/api/prop/journeys/' + gone.id, 'DELETE');
  assert.equal(deleted.status, 200); assert.equal(deleted.body.accounts, 2);
  const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { n: number }).n;
  for (const id of accounts) {
    assert.equal(count('SELECT COUNT(*) n FROM replay_accounts WHERE id=?', id), 0);
    assert.equal(count('SELECT COUNT(*) n FROM replay_sessions s JOIN replay_account_sessions m ON m.session_id=s.id WHERE m.account_id=?', id), 0);
  }
  assert.equal(count('SELECT COUNT(*) n FROM prop_ledger WHERE journey_id=?', gone.id), 0);
  assert.equal((await call(owner, '/api/prop/journeys/' + gone.id)).status, 404);
  assert.deepEqual((await call(owner, '/api/prop/journeys')).body.journeys.map((j: any) => j.name), ['Kept']);
  assert.equal((await call(owner, '/api/prop/journeys/' + kept.id)).body.journey.accounts.length, 1);
  assert.equal((await call(owner, '/api/prop/journeys/' + gone.id, 'DELETE')).status, 404);
});

test('Every journey action returns its new session already linked: prop rules, journey mask and the same view as reopening it', async () => {
  const { db, owner, call } = setup();
  const created = await call(owner, '/api/prop/journeys', 'POST', { name: 'Linked', ruleSet: { id: 'topstep-standard', version: 1 }, sizeKey: '50k', budget: 2000,
    fees: { price: 49, reset: 49, activation: 149 }, practice: { requiredMarkets: ['MNQ'], mask: { version: 1, hideDates: true, shiftPrices: true } } });
  const url = '/api/prop/journeys/' + created.body.journey.id;
  const check = async (label: string, session: any, stage: string) => {
    assert.equal(session.prop?.stage, stage, label + ': prop on the returned session');
    assert.ok(session.prop.rules.sizes.length, label + ': rules');
    assert.match(session.mask.seed, new RegExp('^' + created.body.journey.id + '\\|'), label + ': journey price mask');
    const reopened = (await call(owner, '/api/backtesting/replay-sessions/' + session.id)).body.session;
    assert.deepEqual({ prop: session.prop, mask: session.mask }, { prop: reopened.prop, mask: reopened.mask }, label + ': same as reopening');
  };
  await check('create', created.body.session, 'combine');
  const last = () => (db.prepare('SELECT account_id FROM prop_accounts ORDER BY rowid DESC LIMIT 1').get() as { account_id: string }).account_id;
  db.prepare("UPDATE prop_accounts SET status='failed' WHERE account_id=?").run(last());
  await check('reset', (await call(owner, url + '/reset', 'POST')).body.session, 'combine');
  db.prepare("UPDATE prop_accounts SET status='passed' WHERE account_id=?").run(last());
  await check('start XFA', (await call(owner, url + '/xfa', 'POST', { payoutPath: 'standard' })).body.session, 'xfa');
  await check('new Combine', (await call(owner, url + '/new-combine', 'POST')).body.session, 'combine');
});
