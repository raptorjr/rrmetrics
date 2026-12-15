import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { clearProjectXImport, reconcileProjectXHistory } from './ProjectXSync';
import type { ProjectXRawTrade } from './ProjectXSync';

function createDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE broker_connections (id TEXT PRIMARY KEY, owner TEXT NOT NULL, last_sync_time TEXT, updated_at TEXT);
    CREATE TABLE trades (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      ticker TEXT NOT NULL,
      enter_time TEXT NOT NULL,
      exit_time TEXT NOT NULL,
      enter_price REAL NOT NULL,
      exit_price REAL NOT NULL,
      quantity REAL NOT NULL,
      manual_pl REAL,
      gross_pl REAL,
      fees REAL NOT NULL DEFAULT 0,
      commissions REAL NOT NULL DEFAULT 0,
      currency_code TEXT NOT NULL DEFAULT 'USD',
      comments TEXT NOT NULL DEFAULT '',
      projectx_trade_id TEXT,
      projectx_source TEXT,
      broker_connection_id TEXT,
      account TEXT,
      is_eval INTEGER NOT NULL DEFAULT 0,
      created_date TEXT NOT NULL
    );
    CREATE TABLE trade_tags (trade_id TEXT NOT NULL, tag_id TEXT NOT NULL, PRIMARY KEY (trade_id, tag_id));
    CREATE TABLE projectx_trade_legs (
      broker_connection_id TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      trade_id INTEGER NOT NULL,
      contract_id TEXT NOT NULL,
      creation_timestamp TEXT NOT NULL,
      voided INTEGER NOT NULL DEFAULT 0,
      raw_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (broker_connection_id, account_id, trade_id)
    );
  `);
  return db;
}

const legs: ProjectXRawTrade[] = [
  {
    id: 1, accountId: 7, contractId: 'CON.F.US.MGC.Z6',
    creationTimestamp: '2026-11-02T10:00:00Z', price: 4000,
    profitAndLoss: null, fees: 1.42, commissions: 0.5,
    side: 0, size: 2, voided: false, orderId: 10, fillId: null,
  },
  {
    id: 2, accountId: 7, contractId: 'CON.F.US.MGC.Z6',
    creationTimestamp: '2026-11-02T10:05:00Z', price: 4001,
    profitAndLoss: 10, fees: 1.42, commissions: 0.5,
    side: 1, size: 2, voided: false, orderId: 11, fillId: null,
  },
];

test('reconciles raw ProjectX legs into a net-P&L trade and is idempotent', () => {
  const db = createDb();
  const args: Parameters<typeof reconcileProjectXHistory> = [
    db, 'user-1', 'connection-1', legs,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' },
    1, false, [7],
  ];

  const first = reconcileProjectXHistory(...args);
  assert.equal(first.rawLegs, 2);
  assert.equal(first.positions, 1);
  assert.equal(first.newTradesImported, 1);
  assert.equal(first.openPositions, 0);

  const row = db.prepare('SELECT * FROM trades').get() as any;
  assert.equal(row.ticker, 'MGC');
  assert.equal(row.quantity, 2);
  assert.equal(row.gross_pl, 10);
  assert.equal(row.fees, 2.84);
  assert.equal(row.commissions, 1);
  assert.equal(row.manual_pl, 6.16);
  assert.equal(row.projectx_source, 'projectx');
  assert.equal(row.currency_code, 'USD');

  db.prepare('INSERT INTO trade_tags (trade_id, tag_id) VALUES (?, ?)').run(row.id, 'strategy-tag');
  const repeated = reconcileProjectXHistory(...args);
  assert.equal(repeated.newTradesImported, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades').get() as { count: number }).count, 1);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trade_tags WHERE trade_id = ?').get(row.id) as { count: number }).count, 1);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs').get() as { count: number }).count, 2);
  db.close();
});

test('rebuilds an existing position when a broker leg is corrected or voided', () => {
  const db = createDb();
  const args: Parameters<typeof reconcileProjectXHistory> = [
    db, 'user-1', 'connection-1', legs,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' },
    1, false, [7],
  ];

  reconcileProjectXHistory(...args);
  const corrected = legs.map(leg => leg.id === 2
    ? { ...leg, profitAndLoss: 8, fees: 2, voided: false }
    : leg);
  const result = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', corrected,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7],
  );
  const row = db.prepare('SELECT * FROM trades').get() as any;
  assert.equal(result.positions, 1);
  assert.equal(row.gross_pl, 8);
  assert.equal(row.manual_pl, 3.58);

  const voided = corrected.map(leg => leg.id === 2 ? { ...leg, voided: true } : leg);
  const voidedResult = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', voided,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7],
  );
  assert.equal(voidedResult.positions, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades').get() as { count: number }).count, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs').get() as { count: number }).count, 2);
  db.close();
});


test('commits safe positions and raw legs when later history has warnings', () => {
  const db = createDb();
  const mixedHistory: ProjectXRawTrade[] = [
    ...legs,
    {
      id: 3, accountId: 7, contractId: 'CON.F.US.MGC.Z6',
      creationTimestamp: '2026-11-02T10:06:00Z', price: 4002,
      profitAndLoss: 10, fees: 1.42, commissions: 0.5,
      side: 1, size: 2, voided: false, orderId: 12, fillId: null,
    },
    {
      id: 4, accountId: 7, contractId: 'CON.F.US.MGC.Z6',
      creationTimestamp: '2026-11-02T10:07:00Z', price: 4003,
      profitAndLoss: null, fees: 1.42, commissions: 0.5,
      side: 0, size: 1, voided: false, orderId: 13, fillId: null,
    },
    {
      id: 5, accountId: 7, contractId: 'CON.F.US.MGC.Z6',
      creationTimestamp: '2026-11-02T10:08:00Z', price: 4004,
      profitAndLoss: 10, fees: 1.42, commissions: 0.5,
      side: 1, size: 1, voided: false, orderId: 14, fillId: null,
    },
  ];

  const result = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', mixedHistory,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7],
  );

  assert.equal(result.positions, 1);
  assert.equal(result.warnings.length, 1);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades').get() as { count: number }).count, 1);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs').get() as { count: number }).count, 5);
  db.close();
});

test('cleans stale safe instruments while preserving the previous projection for a quarantined instrument', () => {
  const db = createDb();
  const mnq: ProjectXRawTrade[] = [
    { ...legs[0], id: 3, contractId: 'CON.F.US.MNQ.Z6', orderId: 13 },
    { ...legs[1], id: 4, contractId: 'CON.F.US.MNQ.Z6', orderId: 14 },
  ];
  const all = [...legs, ...mnq];
  reconcileProjectXHistory(
    db, 'user-1', 'connection-1', all,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC', 'CON.F.US.MNQ.Z6': 'MNQ' }, 1, false, [7],
  );
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades').get() as { count: number }).count, 2);

  const changed = [
    { ...legs[0], voided: true },
    legs[1],
    mnq[0],
    { ...mnq[1], voided: true },
  ];
  const result = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', changed,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC', 'CON.F.US.MNQ.Z6': 'MNQ' }, 1, false, [7],
  );

  assert.equal(result.warnings.length, 1);
  const retained = db.prepare('SELECT ticker FROM trades ORDER BY ticker').all() as Array<{ ticker: string }>;
  assert.deepEqual(retained, [{ ticker: 'MGC' }]);
  db.close();
});

test('clears only the selected connection ProjectX import and keeps connection', () => {
  const db = createDb();
  db.prepare('INSERT INTO broker_connections (id, owner, last_sync_time, updated_at) VALUES (?, ?, ?, ?)').run(
    'connection-1', 'user-1', '2026-11-18T10:00:00Z', '2026-11-18T10:00:00Z',
  );
  db.prepare('INSERT INTO broker_connections (id, owner, last_sync_time, updated_at) VALUES (?, ?, ?, ?)').run(
    'connection-2', 'user-1', '2026-11-18T10:00:00Z', '2026-11-18T10:00:00Z',
  );
  reconcileProjectXHistory(
    db, 'user-1', 'connection-1', legs,
    new Map([[7, 'Topstep Practice']]), { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7],
  );
  db.prepare(`INSERT INTO projectx_trade_legs
    (broker_connection_id, account_id, trade_id, contract_id, creation_timestamp, voided, raw_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      'connection-2', 8, 99, 'CON.F.US.MGC.Z6', '2026-11-02T10:00:00Z', 0, '{}', '2026-11-18T10:00:00Z',
    );

  const result = clearProjectXImport(db, 'user-1', 'connection-1');
  assert.deepEqual(result, { deletedPositions: 1, deletedRawLegs: 2 });
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades WHERE broker_connection_id = ?').get('connection-1') as { count: number }).count, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs WHERE broker_connection_id = ?').get('connection-1') as { count: number }).count, 0);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs WHERE broker_connection_id = ?').get('connection-2') as { count: number }).count, 1);
  assert.equal((db.prepare('SELECT last_sync_time FROM broker_connections WHERE id = ?').get('connection-1') as { last_sync_time: string | null }).last_sync_time, null);
  assert.notEqual((db.prepare('SELECT last_sync_time FROM broker_connections WHERE id = ?').get('connection-2') as { last_sync_time: string | null }).last_sync_time, null);
  db.close();
});


test('applies per-account Topstep type and friendly display name', () => {
  const db = createDb();
  const evalLegs = legs.map(leg => ({ ...leg, accountId: 7 }));
  const xfaLegs = legs.map(leg => ({ ...leg, id: leg.id + 100, accountId: 8, orderId: leg.orderId + 100 }));
  reconcileProjectXHistory(
    db, 'user-1', 'connection-1', [...evalLegs, ...xfaLegs],
    new Map([[7, 'Gold Evaluation'], [8, 'Main XFA']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7, 8], new Set(),
    {
      '7': { type: 'evaluation', displayName: 'Gold Evaluation' },
      '8': { type: 'xfa', displayName: 'Main XFA' },
    },
  );
  const rows = db.prepare('SELECT account, is_eval FROM trades ORDER BY account').all() as Array<{ account: string; is_eval: number }>;
  assert.deepEqual(rows, [
    { account: 'Gold Evaluation', is_eval: 1 },
    { account: 'Main XFA', is_eval: 0 },
  ]);
  db.close();
});


test('incremental updates retain older locally stored executions when rebuilding positions', () => {
  const db = createDb();
  reconcileProjectXHistory(
    db, 'user-1', 'connection-1', legs,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7],
  );

  const correctedRecentLeg = { ...legs[1], profitAndLoss: 12 };
  const result = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', [correctedRecentLeg],
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7],
  );

  assert.equal(result.rawLegs, 2, 'reports all locally retained raw legs used for reconstruction');
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs').get() as { count: number }).count, 2);
  assert.equal(result.positions, 1);
  assert.equal((db.prepare('SELECT gross_pl FROM trades').get() as { gross_pl: number }).gross_pl, 12);
  db.close();
});

test('retains deselected accounts raw history and projections during another account sync', () => {
  const db = createDb();
  const account7 = legs;
  const account8 = legs.map(leg => ({
    ...leg, id: leg.id + 100, accountId: 8, orderId: leg.orderId + 100,
  }));
  const names = new Map([[7, 'Practice'], [8, 'Historical XFA']]);
  reconcileProjectXHistory(
    db, 'user-1', 'connection-1', [...account7, ...account8],
    names, { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7, 8],
  );

  const updatedAccount7 = account7.map(leg => leg.id === 2
    ? { ...leg, profitAndLoss: 12 }
    : leg);
  const result = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', updatedAccount7,
    names, { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7],
  );

  assert.equal(result.rawLegs, 4);
  assert.equal(result.positions, 2);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs WHERE broker_connection_id = ?').get('connection-1') as { count: number }).count, 4);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades WHERE broker_connection_id = ?').get('connection-1') as { count: number }).count, 2);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades WHERE account = ?').get('Historical XFA') as { count: number }).count, 1);
  db.close();
});

test('verified voided-order overrides remain effective during incremental reconstruction', () => {
  const db = createDb();
  const voidedLegs = legs.map(leg => ({ ...leg, voided: true }));
  const verifiedOverride = new Set(['7:10', '7:11']);
  reconcileProjectXHistory(
    db, 'user-1', 'connection-1', voidedLegs,
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7], verifiedOverride,
  );

  const result = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', [],
    new Map([[7, 'Topstep Practice']]),
    { 'CON.F.US.MGC.Z6': 'MGC' }, 1, false, [7], verifiedOverride,
  );
  assert.equal(result.positions, 1);
  db.close();
});


test('applies the configured currency to reconstructed account trades', () => {
  const db = createDb();
  const result = reconcileProjectXHistory(
    db, 'user-1', 'connection-1', legs,
    new Map([[7, 'Topstep Europe']]),
    { 'CON.F.US.MGC.Z6': 'MGC' },
    1, false, [7], new Set(),
    { '7': { type: 'other', displayName: 'European account', currencyCode: 'EUR' } },
  );
  assert.equal(result.positions, 1);
  const row = db.prepare('SELECT currency_code FROM trades').get() as { currency_code: string };
  assert.equal(row.currency_code, 'EUR');
  db.close();
});

test('normalized stream executions and subsequent history use the same canonical import identity',()=>{
 const db=createDb();
 const reconcile=(input:ProjectXRawTrade[])=>reconcileProjectXHistory(db,'user-1','connection-1',input,new Map([[7,'Practice']]),{'CON.F.US.MGC.Z6':'MGC'},1,false,[7]);
 try{
  // Exercise the common UPSERT in both arrival orders; live persistence is deliberately not wired yet.
  assert.equal(reconcile([legs[0]]).positions,0);
  assert.equal(reconcile(legs).newTradesImported,1);
  assert.equal(reconcile([legs[1]]).newTradesImported,0);
  assert.equal(reconcile(legs).newTradesImported,0);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM projectx_trade_legs').get() as {count:number}).count,2);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM trades').get() as {count:number}).count,1);
 }finally{db.close();}
});


import {appendStreamTrade,establishStreamBaseline,streamImportRevision,verifyStreamLegs,hasUnverifiedStreamLegs} from './ProjectXStreamImport';
import {recordImportWake,recordImportGap,readImportWake,confirmImportWake,decideImportWake} from './ProjectXImportWake';
test('stream-first journal appends complete executions, preserves journal metadata and requires independent REST evidence',()=>{
 const db=createDb(),now=Date.parse('2026-11-02T11:00Z');
 try{
 db.exec(`ALTER TABLE broker_connections ADD COLUMN broker TEXT;
 ALTER TABLE broker_connections ADD COLUMN is_eval INTEGER DEFAULT 0;
 CREATE TABLE projectx_connections(broker_connection_id TEXT PRIMARY KEY,auto_sync_enabled INTEGER,auto_sync_events_enabled INTEGER,selected_accounts TEXT,copytrade_config TEXT,access_token TEXT,token_expires_at TEXT,api_key TEXT,account_settings TEXT,reinstated_order_keys TEXT,auto_sync_last_result TEXT,auto_sync_started_at TEXT);
 CREATE TABLE projectx_import_wake(source_id TEXT PRIMARY KEY,generation INTEGER,pending INTEGER,due_ms INTEGER,earliest_trade_ms INTEGER,last_signature TEXT,full_retry_after_ms INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE projectx_import_evidence(source_id TEXT,account_id INTEGER,trade_id INTEGER,signature TEXT,PRIMARY KEY(source_id,account_id,trade_id));
 INSERT INTO broker_connections(id,owner,last_sync_time,broker) VALUES('one','user-1','2026-11-02T10:05:00Z','projectx');`);
 const settings={'7':{type:'other' as const,displayName:'Practice',accountName:'PRACTICE',currencyCode:'USD'}};
 db.prepare('INSERT INTO projectx_connections VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('one',1,1,'[7]',null,'fixture',new Date(now+3600000).toISOString(),'key',JSON.stringify(settings),'[]','{"partial":false}',null);
 reconcileProjectXHistory(db,'user-1','one',legs,new Map([[7,'Practice']]),{'CON.F.US.MGC.Z6':'MGC'},1,false,[7],new Set(),settings);
 const old=db.prepare('SELECT id FROM trades').get() as {id:string};
 db.prepare("UPDATE trades SET comments='Keep notes' WHERE id=?").run(old.id);
 establishStreamBaseline(db,'one');
 const entry={...legs[0],id:3,orderId:12,creationTimestamp:'2026-11-02T10:10:00Z'},exit={...legs[1],id:4,orderId:13,creationTimestamp:'2026-11-02T10:11:00Z'};
 const emit=(leg:ProjectXRawTrade)=>recordImportWake(db,'user-1','one','fixture',[7],'GatewayUserTrade',[leg],now);
 assert.ok(emit(entry));assert.equal(streamImportRevision(db,'one'),0);
 assert.ok(emit(exit));assert.equal(streamImportRevision(db,'one'),1);
 assert.equal((db.prepare('SELECT count(*) AS n FROM trades').get() as {n:number}).n,2);
 assert.equal((db.prepare('SELECT comments FROM trades WHERE id=?').get(old.id) as {comments:string}).comments,'Keep notes');
 assert.equal(emit(exit),false);
 const wake=readImportWake(db,'one')!;
 assert.equal(wake.streamOnly,true);assert.equal(hasUnverifiedStreamLegs(db,'one'),true);
 assert.equal(confirmImportWake(db,'one',wake.generation,false,now),false);
 const schedule={auto_sync_enabled:true,auto_sync_events_enabled:true,auto_sync_next_at:new Date(now+300000).toISOString(),auto_sync_last_attempt_at:new Date(now-1000).toISOString(),auto_sync_last_error:null,token_expires_at:new Date(now+7200000).toISOString()};
 assert.equal(decideImportWake(schedule,wake,now+300000,true).due,false);
 assert.equal(decideImportWake(schedule,wake,now+3600000,true).due,true);
 verifyStreamLegs(db,'one',[entry,exit]);assert.equal(confirmImportWake(db,'one',wake.generation,false,now),true);
 assert.equal(appendStreamTrade(db,'user-1','one',{...exit,profitAndLoss:999}),false);
 assert.equal(appendStreamTrade(db,'user-1','one',{...exit,id:5,creationTimestamp:'2026-11-02T10:12:00Z'}),false);
 recordImportGap(db,'one',now,now);
 assert.equal(appendStreamTrade(db,'user-1','one',{...entry,id:6,creationTimestamp:'2026-11-02T10:13:00Z'}),false);
 }finally{db.close();}
});
