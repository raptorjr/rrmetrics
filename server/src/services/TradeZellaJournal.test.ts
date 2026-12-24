import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { importTradeZella, previewTradeZella } from './TradeZellaJournal';
import { readTradeZellaFile } from './TradeZellaImport';

const schema = fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8');
function database() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  db.exec(schema);
  for (const id of ['owner', 'other']) db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES(?,?,'x')").run(id, id + '@example.invalid');
  return db;
}
const row = (over: Record<string, string> = {}) => ({
  'Account Name': 'Live', Instrument: 'MESU6', Side: 'long', Quantity: '1',
  'Open Date': '2026-07-15', 'Open Time': '14:00:00 CEST', 'Close Date': '2026-07-15', 'Close Time': '14:05:00 CEST',
  'Entry Price': '6000', 'Exit Price': '6002', 'Net P&L': '8.76', 'Gross P&L': '10', Fee: '0.74', Commission: '0.5', ...over,
});
const settings = (name = 'Live', matchAccount: string | null = null) =>
  ({ sourceAccountName: name, displayName: name, currencyCode: 'USD', isEval: false, matchAccount });
const run = (db: any, rows: object[], extra: object = {}) =>
  importTradeZella(db, 'owner', { rows, accounts: [settings()], selectedAccounts: ['Live'], ...extra });
const trades = (db: any) => db.prepare('SELECT * FROM trades ORDER BY enter_time').all() as any[];
const addTrade = (db: any, id: string, over: Record<string, unknown> = {}) => {
  const t = { user_id: 'owner', ticker: 'MES', enter_time: '2026-07-15T12:00:00.000Z', exit_time: '2026-07-15T12:05:00.000Z',
    enter_price: 6000, exit_price: 6002, quantity: 1, manual_pl: 8.76, gross_pl: 10, fees: 0.74, commissions: 0.5, account: 'Topstep', ...over };
  db.prepare(`INSERT INTO trades(id,${Object.keys(t).join(',')}) VALUES(?,${Object.keys(t).map(() => '?').join(',')})`).run(id, ...Object.values(t));
};

test('reads the same moment in every way a file can write it', () => {
  const same = [
    ['14:00:00 CEST', '14:05:00 CEST'], ['08:00:00 EDT', '08:05:00 EDT'], ['8:00:00 AM EDT', '8:05:00 AM EDT'],
    ['7:00 AM CDT', '7:05 AM CDT'], ['12:00:00 UTC', '12:05:00 UTC'], ['17:30:00 GMT+5:30', '17:35:00 GMT+5:30'], ['05:00:00 -0700', '05:05:00 -0700'],
  ].map(([open, close]) => readTradeZellaFile([row({ 'Open Time': open, 'Close Time': close })]));
  for (const file of same) {
    assert.deepEqual(file.skipped, []);
    assert.equal(file.rows[0].enterTime, '2026-07-15T12:00:00.000Z');
    assert.equal(file.rows[0].sourceFingerprint, same[0].rows[0].sourceFingerprint);
  }
});

test('asks for the time zone instead of guessing, also for an ambiguous abbreviation', () => {
  const db = database();
  for (const [open, close] of [['08:00:00', '08:05:00'], ['8:00 AM', '8:05 AM'], ['08:00:00 IST', '08:05:00 IST']]) {
    const rows = [row({ 'Open Time': open, 'Close Time': close })];
    assert.equal(previewTradeZella(db, 'owner', { rows }).needsTimeZone, 1);
    assert.throws(() => run(db, rows), /time zone/);
    assert.equal((previewTradeZella(db, 'owner', { rows, timeZone: 'America/New_York' }) as any).accounts[0].firstTrade, '2026-07-15T12:00:00.000Z');
  }
  assert.throws(() => run(db, [row()], { timeZone: 'Nowhere/Here' }), /valid time zone/);
  assert.equal(trades(db).length, 0);
});

test('handles winter and summer in one file with one chosen zone', () => {
  const file = readTradeZellaFile([
    row({ 'Open Time': '14:00:00', 'Close Time': '14:05:00' }),
    row({ 'Open Date': '2026-01-15', 'Close Date': '2026-01-15', 'Open Time': '14:00:00', 'Close Time': '14:05:00' }),
  ], 'Europe/Oslo');
  assert.deepEqual(file.rows.map(r => r.enterTime), ['2026-07-15T12:00:00.000Z', '2026-01-15T13:00:00.000Z']);
});

test('a file imported before time zones could be chosen is still recognised', () => {
  const db = database();
  const old = 'MES|2026-07-15T13:00:00.000Z|2026-07-15T13:05:00.000Z|6000.000000|6002.000000|1.000000|#1';
  addTrade(db, 'old', { tradovate_source: 'tradezella', account: 'Live', enter_time: '2026-07-15T13:00:00.000Z', exit_time: '2026-07-15T13:05:00.000Z', manual_pl: null });
  db.prepare("INSERT INTO tradezella_imported_trades(id,user_id,source_account_name,source_fingerprint,trade_id) VALUES('m','owner','Live',?,'old')").run(old);
  const result = run(db, [row({ 'Open Time': '14:00:00', 'Close Time': '14:05:00', 'Net P&L': '($12.50)' })], { timeZone: 'Europe/Oslo' });
  assert.equal(result.alreadyImported, 1);
  assert.equal(trades(db).length, 1);
});

test('lists every unreadable row with its reason and imports the rest', () => {
  const db = database();
  const rows = [row(), row({ Quantity: 'many' }), row({ 'Open Date': '2026-02-30' }), row({ 'Open Time': 'noon' }), row({ Side: '' }), row({ 'Net P&L': 'abc' })];
  const preview = previewTradeZella(db, 'owner', { rows });
  assert.deepEqual(preview.skipped.map(s => s.sourceRow), [3, 4, 5, 6, 7]);
  assert.match(preview.skipped[0].reason, /Quantity/);
  assert.match(preview.skipped[1].reason, /Open time/);
  assert.equal(run(db, rows).imported, 1);
  assert.throws(() => previewTradeZella(db, 'owner', { rows: rows.slice(1, 2) }), /Row 2: Quantity/);
});

test('reads bracketed losses and reports missing costs', () => {
  const db = database();
  const { Fee, Commission, ...bare } = row({ 'Net P&L': '($1,012.50)', 'Gross P&L': '($1,010.00)' });
  assert.equal(previewTradeZella(db, 'owner', { rows: [bare] }).missingCosts, 1);
  run(db, [bare]);
  assert.equal(trades(db)[0].manual_pl, -1012.5);
  assert.equal(trades(db)[0].gross_pl, -1010);
});

test('an uncertain trade follows the owner: undecided, skip, add or link', () => {
  const cases: Array<[object | undefined, number, number]> = [[undefined, 1, 0], [{ action: 'skip' }, 1, 0], [{ action: 'add' }, 2, 1], [{ action: 'link', tradeIds: ['mine'] }, 1, 1]];
  for (const [decision, tradeCount, mappings] of cases) {
    const db = database();
    addTrade(db, 'mine');
    const preview = previewTradeZella(db, 'owner', { rows: [row()] }) as any;
    assert.equal(preview.matches[0].status, 'review');
    assert.equal(preview.candidates.mine.account, 'Topstep');
    run(db, [row()], { decisions: decision ? { 2: decision } : {} });
    assert.equal(trades(db).length, tradeCount);
    assert.equal((db.prepare('SELECT count(*) n FROM tradezella_imported_trades').get() as any).n, mappings);
    // A decision is remembered through its link, so the file is not asked about again.
    if (mappings) assert.equal(run(db, [row()]).alreadyImported, 1);
  }
});

test('a link must name a trade offered for that row', () => {
  const db = database();
  addTrade(db, 'mine');
  addTrade(db, 'unrelated', { enter_time: '2026-05-01T12:00:00.000Z', exit_time: '2026-05-01T12:05:00.000Z' });
  addTrade(db, 'foreign', { user_id: 'other' });
  for (const id of ['unrelated', 'foreign', 'missing']) {
    assert.throws(() => run(db, [row()], { decisions: { 2: { action: 'link', tradeIds: [id] } } }), /Scan the file again/);
  }
  assert.throws(() => run(db, [row()], { decisions: { 2: { action: 'delete' } } }), /not valid/);
  assert.equal((db.prepare('SELECT count(*) n FROM tradezella_accounts').get() as any).n, 0);
});

test('preview and import agree when accounts are left out or matched elsewhere', () => {
  const db = database();
  addTrade(db, 'mine');
  const rows = [row(), row({ 'Account Name': 'Practice' })];
  const both = previewTradeZella(db, 'owner', { rows }) as any;
  assert.equal(both.matches.filter((m: any) => m.status === 'review').length, 2);
  const chosen = { rows, accounts: [settings('Live', 'Topstep')], selectedAccounts: ['Live'] };
  assert.equal((previewTradeZella(db, 'owner', chosen) as any).accounts.find((a: any) => a.accountName === 'Live').matchedTrades, 1);
  const result = importTradeZella(db, 'owner', chosen);
  assert.deepEqual([result.linked, result.imported, result.needsReview], [1, 0, 0]);
});
