import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { importTradeZella } from './TradeZellaJournal';
import { joinMovedTradeZella, listMoveTargets, movedAccounts, movedTradeTargets, moveTradeZella, previewMove, separateTradeZella } from './TradeZellaMove';
import { reconcileProjectXHistory } from './ProjectXSync';
import { importGenericFile } from './GenericCsvImport';
import { bulkInsertTrades } from '../db/trades';
const { parseGenericCsv, suggestedMapping } = require('../../../client/utils/genericCsvPreview.js');
const { createDefinition } = require('../../../client/utils/genericCsvFormats.js');

const schema = fs.readFileSync(path.join(__dirname, '../db/schema.sql'), 'utf8');
const TOPSTEP = 'projectx::conn::7';
function database(): any {
  const db = new Database(':memory:');
  db.pragma('foreign_keys=ON');
  db.exec(schema);
  for (const id of ['owner', 'other']) db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES(?,?,'x')").run(id, id + '@example.invalid');
  db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES('conn','owner','projectx')").run();
  db.prepare("INSERT INTO projectx_connections(id,broker_connection_id,username,api_key,account_settings) VALUES('px','conn','u','k',?)")
    .run(JSON.stringify({ 7: { type: 'xfa', displayName: 'My XFA', currencyCode: 'USD' } }));
  for (const tag of ['a', 'b']) db.prepare("INSERT INTO tags(id,user_id,name,color) VALUES(?,'owner',?,'#fff')").run(tag, tag);
  return db;
}
const clock = (minute: number) => `${String(12 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00`;
// One contract long, 2 points, at 12:00 UTC plus a number of minutes.
const tz = (day: string, minute = 0, over: Record<string, string> = {}) => ({
  'Account Name': 'XFA', Instrument: 'MES', Side: 'long', Quantity: '1', 'Open Date': day, 'Open Time': clock(minute) + ' UTC',
  'Close Date': day, 'Close Time': clock(minute + 5) + ' UTC', 'Entry Price': '6000', 'Exit Price': '6002', 'Net P&L': '8.76', 'Gross P&L': '10', Fee: '0.74', Commission: '0.5', ...over });
const load = (db: any, rows: object[]) => importTradeZella(db, 'owner', { rows, selectedAccounts: ['XFA'],
  accounts: [{ sourceAccountName: 'XFA', displayName: 'Old XFA', currencyCode: 'USD', isEval: false, matchAccount: null }] });
let legId = 0;
const legs = (day: string, minute = 0) => {
  const leg = (at: number, side: number, price: number, profitAndLoss: number | null) => ({ id: ++legId, accountId: 7, contractId: 'CON.F.US.MES.U26', creationTimestamp: `${day}T${clock(at)}+00:00`,
    price, profitAndLoss, fees: 0.37, commissions: 0.25, side, size: 1, voided: false, orderId: legId });
  return [leg(minute, 0, 6000, null), leg(minute + 5, 1, 6002, 10)];
};
const sync = (db: any, trades: object[], append = false) => reconcileProjectXHistory(db, 'owner', 'conn', trades as any, new Map([[7, 'My XFA']]), { 'CON.F.US.MES.U26': 'MES' }, 1, false, [7], new Set(),
  { 7: { type: 'xfa', displayName: 'My XFA', currencyCode: 'USD' } }, append);
const all = (db: any) => db.prepare('SELECT * FROM trades ORDER BY enter_time, id').all() as any[];
const move = (db: any, decisions?: object, target = TOPSTEP) => moveTradeZella(db, 'owner', { sourceAccountName: 'XFA', target, decisions });
const annotate = (db: any, id: string, note: string) => {
  db.prepare('UPDATE trades SET comments=?, screenshot=?, image_attachments=? WHERE id=?').run(note, 'shot.png', '["one.png"]', id);
  db.prepare("INSERT INTO trade_tags(trade_id,tag_id) VALUES(?,'a')").run(id);
};

test('the fixtures of both sources describe the same trade', () => {
  const db = database();
  sync(db, legs('2026-07-15'));
  const t = all(db)[0];
  assert.deepEqual([t.ticker, t.quantity, t.manual_pl, t.fees, t.commissions], ['MES', 1, 8.76, 0.74, 0.5]);
});

test('moving keeps the provider trade, carries the notes over and keeps older history', () => {
  const db = database();
  load(db, [tz('2026-05-01'), tz('2026-07-15')]);
  const [old, shared] = all(db);
  annotate(db, old.id, 'old note'); annotate(db, shared.id, 'my note');
  sync(db, legs('2026-07-15'));
  const api = all(db).find(t => t.projectx_source === 'projectx');
  db.prepare("UPDATE trades SET comments='api note', screenshot='api.png' WHERE id=?").run(api.id);
  db.prepare("INSERT INTO trade_tags(trade_id,tag_id) VALUES(?,'b')").run(api.id);
  assert.equal(all(db).length, 3);
  const before = JSON.stringify(all(db));
  const preview = previewMove(db, 'owner', { sourceAccountName: 'XFA', target: TOPSTEP });
  assert.deepEqual([preview.matched, preview.historyOnly, preview.uncertain], [1, 1, 0]);
  assert.equal(JSON.stringify(all(db)), before);
  move(db);
  const [history, joined, ...rest] = all(db);
  assert.equal(rest.length, 0);
  assert.equal(JSON.stringify(history), JSON.stringify(JSON.parse(before)[0]));
  assert.equal(joined.id, api.id);
  assert.equal(joined.comments, 'api note\n\nmy note');
  assert.equal(joined.screenshot, 'api.png');
  assert.deepEqual(JSON.parse(joined.image_attachments), ['one.png', 'shot.png']);
  assert.deepEqual(db.prepare('SELECT tag_id FROM trade_tags WHERE trade_id=? ORDER BY tag_id').pluck().all(api.id), ['a', 'b']);
  assert.equal(movedTradeTargets(db, 'owner').get(old.id)!.key, TOPSTEP);
  assert.equal(movedTradeTargets(db, 'owner').get(old.id)!.isEval, false);
  // The original file is still recognised in full.
  assert.equal(load(db, [tz('2026-05-01'), tz('2026-07-15')]).alreadyImported, 2);
  assert.equal(all(db).length, 2);
});

test('a later sync or live update does not add moved trades again', () => {
  for (const append of [false, true]) {
    const db = database();
    sync(db, legs('2026-07-01'));
    load(db, [tz('2026-07-15')]);
    annotate(db, all(db).find(t => t.tradovate_source === 'tradezella').id, 'my note');
    move(db);
    const next = legs('2026-07-15');
    if (append) for (const leg of next) sync(db, [leg], true); else sync(db, next);
    const rows = all(db);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].projectx_source, 'projectx');
    assert.equal(rows[1].comments, 'my note');
    sync(db, next);
    assert.equal(all(db).length, 2);
    assert.equal(all(db)[1].comments, 'my note');
  }
});

test('an uncertain trade is never merged by itself, and "keep both" is remembered', () => {
  const setup = () => {
    const db = database();
    load(db, [tz('2026-07-15', 0, { 'Net P&L': '1.00', 'Exit Price': '6003', 'Close Time': '12:05:01 UTC' })]);
    sync(db, legs('2026-07-15'));
    return db;
  };
  const undecided = setup();
  assert.equal(move(undecided).uncertain, 1);
  assert.equal(movedAccounts(undecided, 'owner').get('XFA')!.uncertain, 1);
  assert.equal(joinMovedTradeZella(undecided, 'owner'), 0);
  assert.equal(all(undecided).length, 2);
  const review = previewMove(undecided, 'owner', { sourceAccountName: 'XFA', target: TOPSTEP }).reviews[0];
  move(undecided, { [review.row.key]: { action: 'link', tradeIds: review.match.existingTradeIds } });
  assert.equal(all(undecided).length, 1);

  const kept = setup();
  const own = all(kept).find(t => t.tradovate_source === 'tradezella').id;
  move(kept, { [own]: { action: 'keep' } });
  assert.equal(movedAccounts(kept, 'owner').get('XFA')!.uncertain, 0);
  sync(kept, legs('2026-07-20'));
  assert.equal(all(kept).filter(t => t.id === own).length, 1);

  const invalid = setup(), snapshot = JSON.stringify(all(invalid));
  for (const decisions of [{ nothing: { action: 'keep' } }, { [all(invalid).find(t => t.tradovate_source === 'tradezella').id]: { action: 'link', tradeIds: ['x'] } }]) assert.throws(() => move(invalid, decisions));
  assert.equal(JSON.stringify(all(invalid)), snapshot);
  assert.equal(movedAccounts(invalid, 'owner').size, 0);
});

test('separating returns the history exactly, and a deleted destination hides nothing', () => {
  const db = database();
  load(db, [tz('2026-05-01'), tz('2026-05-02')]);
  const before = JSON.stringify(all(db));
  move(db);
  assert.equal(JSON.stringify(all(db)), before);
  db.prepare("UPDATE trades SET account='My XFA', is_eval=1").run(); // what saving the edit form does
  separateTradeZella(db, 'owner', { sourceAccountName: 'XFA' });
  assert.equal(JSON.stringify(all(db)), before);
  assert.equal(movedTradeTargets(db, 'owner').size, 0);
  move(db);
  db.prepare("DELETE FROM broker_connections WHERE id='conn'").run();
  assert.equal(movedTradeTargets(db, 'owner').size, 0);
  assert.equal(all(db).length, 2);
});

test('moves only into the owner\'s own accounts and one at a time', () => {
  const db = database();
  load(db, [tz('2026-05-01')]);
  assert.throws(() => moveTradeZella(db, 'other', { sourceAccountName: 'XFA', target: TOPSTEP }), /not found/);
  assert.throws(() => move(db, undefined, 'projectx::conn::8'), /Choose the account/);
  assert.deepEqual(listMoveTargets(db, 'other'), []);
  move(db);
  db.prepare("INSERT INTO topstep_csv_journals(user_id,source_name,records_json,settings_json,links_json,updated_at) VALUES('owner','File only','[]','{}','{}','now')").run();
  assert.throws(() => move(db, undefined, 'topstep-csv::File only'), /already part of My XFA/);
});

test('a file-only Topstep account stays the destination when it is connected', () => {
  const db = database();
  load(db, [tz('2026-05-01')]);
  db.prepare("INSERT INTO topstep_csv_journals(user_id,source_name,records_json,settings_json,links_json,updated_at) VALUES('owner','File only','[]','{}','{}','now')").run();
  move(db, undefined, 'topstep-csv::File only');
  db.prepare("UPDATE topstep_csv_journals SET connection_id='conn', account_id=7").run();
  assert.equal(movedAccounts(db, 'owner').get('XFA')!.key, TOPSTEP);
});

test('a provider CSV import joins moved history, also with a contract month in its name', () => {
  const db = database();
  load(db, [tz('2026-05-01'), tz('2026-07-15')]);
  annotate(db, all(db)[1].id, 'my note');
  db.prepare("INSERT INTO csv_provider_settings(user_id,provider,enabled) VALUES('owner','tradovate',1)").run();
  const csv = (day: string) => ['symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration',
    `MESU6,-2,0,0.25,1${day.slice(3, 5)},2${day.slice(3, 5)},1,6000.00,6002.00,$10.00,${day} 12:00:00,${day} 12:05:00,5min`].join('\n');
  const id = '11111111-1111-4111-8111-111111111111';
  const request = (day: string, first: boolean) => {
    const table = parseGenericCsv(csv(day));
    const definition = createDefinition(table, suggestedMapping(table), { decimal: 'auto', dateFormat: 'auto', costSign: 'auto', zone: 'UTC' });
    return { profile: 'owner', file: { name: 'Performance.csv', base64: Buffer.from(csv(day)).toString('base64') }, marketRates: { MESU6: { fees: '0.74', commissions: '0.50' } },
      ...(first ? { newAccount: { id, name: 'Tradovate live', currency: 'USD', provider: 'tradovate' }, format: { definition } } : { accountId: id }) };
  };
  const run = (day: string, first: boolean) => { const body = request(day, first); const { token } = importGenericFile(db, 'owner', body) as any; return importGenericFile(db, 'owner', { ...body, token }, true); };
  run('07/16/2026', true);
  move(db, undefined, 'generic-csv::' + id);
  assert.equal(all(db).length, 3);
  run('07/15/2026', false);
  const rows = all(db);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].tradovate_source, 'generic-csv');
  assert.equal(rows[1].comments, 'my note');
  // The account's file evidence still verifies after the join.
  run('07/17/2026', false);
  assert.equal(all(db).length, 4);
});

test('an account connected through its broker joins too', async () => {
  const db = database();
  db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES('tv','owner','tradovate')").run();
  load(db, [tz('2026-07-15')]);
  const trade = (day: string) => ({ ticker: 'MES', enterTime: `${day}T12:00:00.000Z`, exitTime: `${day}T12:05:00.000Z`, enterPrice: 6000, exitPrice: 6002, quantity: 1, manualPL: 8.76, brokerConnectionId: 'tv', account: 'TV1' });
  await bulkInsertTrades(db, 'owner', [trade('2026-07-16')]);
  move(db, undefined, 'broker::tv::TV1');
  await bulkInsertTrades(db, 'owner', [trade('2026-07-15')]);
  assert.equal(all(db).length, 2);
});

test('a long history is compared quickly and completely', () => {
  const db = database();
  const days = Array.from({ length: 100 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  load(db, days.flatMap(day => Array.from({ length: 50 }, (_, i) => tz(day, i * 6))));
  sync(db, days.flatMap(day => Array.from({ length: 50 }, (_, i) => legs(day, i * 6))).flat());
  assert.equal(all(db).length, 10_000);
  const started = Date.now();
  assert.equal(move(db).matched, 5000);
  assert.equal(all(db).length, 5000);
  const elapsed = Date.now() - started;
  console.log(`# 5,000 matched trades moved in ${elapsed} ms`);
  assert.ok(elapsed < 20_000);
});
