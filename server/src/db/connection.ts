import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DB_PATH, ensureDataDirs } from '../config';
import {migrateGenericCsvProvider} from './GenericCsvProviderMigration';
import {migrateGenericCsvSourceName} from './GenericCsvSourceNameMigration';
import {migrateGenericCsvMarketRates} from './GenericCsvMarketRatesMigration';
import {migrateGenericCsvFixedValues} from './GenericCsvFixedValuesMigration';
import {migrateProjectXSymbols} from './ProjectXSymbolMigration';
import {migrateTopstepXLabels} from './TopstepXLabelMigration';
import {migrateCsvFolderMonitoring} from './CsvFolderModeMigration';
import {migrateLiveTradingSize} from './LiveTradingSizeMigration';

/** The better-sqlite3 database handle type used across the db layer. */
export type Db = Database.Database;

let instance: Db | null = null;

/**
 * Returns the process-wide SQLite connection, creating the data directory,
 * database file, and schema on first use.
 */
export function getDb(): Db {
  if (instance) return instance;

  ensureDataDirs();
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema=fs.readFileSync(schemaPath, 'utf8');
  db.exec(schema);
  migrateCsvFolderMonitoring(db,schema);
  migrateLiveTradingSize(db,schema);
  migrateGenericCsvFixedValues(db);
  migrateGenericCsvMarketRates(db);
  migrateGenericCsvSourceName(db);
  migrateGenericCsvProvider(db);

  const calendarColumns=new Set((db.prepare('PRAGMA table_info(economic_calendar_events)').all() as {name:string}[]).map(c=>c.name));
  if(!calendarColumns.has('weekly_seen'))db.transaction(()=>{
    db.exec('ALTER TABLE economic_calendar_events ADD COLUMN weekly_seen INTEGER NOT NULL DEFAULT 0');
    db.exec("UPDATE economic_calendar_events SET weekly_seen=1 WHERE source='weekly'");
  })();

  // CREATE TABLE IF NOT EXISTS does not add columns to existing databases.
  // Apply additive, idempotent migrations before the DB is exposed to routes.
  const tradeColumns = new Set(
    (db.prepare('PRAGMA table_info(trades)').all() as Array<{ name: string }>).map(column => column.name),
  );
  if (!tradeColumns.has('gross_pl')) db.exec('ALTER TABLE trades ADD COLUMN gross_pl REAL');
  if (!tradeColumns.has('fees')) db.exec('ALTER TABLE trades ADD COLUMN fees REAL NOT NULL DEFAULT 0');
  if (!tradeColumns.has('commissions')) db.exec('ALTER TABLE trades ADD COLUMN commissions REAL NOT NULL DEFAULT 0');
  if (!tradeColumns.has('currency_code')) db.exec("ALTER TABLE trades ADD COLUMN currency_code TEXT NOT NULL DEFAULT 'USD'");
  if (!tradeColumns.has('csv_test_account_id')) db.exec('ALTER TABLE trades ADD COLUMN csv_test_account_id TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_csv_test_trades ON trades(user_id,csv_test_account_id) WHERE csv_test_account_id IS NOT NULL');

  const projectxColumns = new Set((db.prepare('PRAGMA table_info(projectx_connections)').all() as Array<{ name: string }>).map(column => column.name));
  if (!projectxColumns.has('account_settings')) db.exec('ALTER TABLE projectx_connections ADD COLUMN account_settings TEXT');
  if (!projectxColumns.has('last_full_sync_time')) db.exec('ALTER TABLE projectx_connections ADD COLUMN last_full_sync_time TEXT');
  if (!projectxColumns.has('reinstated_order_keys')) db.exec('ALTER TABLE projectx_connections ADD COLUMN reinstated_order_keys TEXT');
  if (!projectxColumns.has('auto_sync_enabled')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_enabled INTEGER NOT NULL DEFAULT 0');
  if (!projectxColumns.has('auto_sync_events_enabled')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_events_enabled INTEGER NOT NULL DEFAULT 0');
  if (!projectxColumns.has('auto_sync_interval_minutes')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_interval_minutes INTEGER NOT NULL DEFAULT 5');
  if (!projectxColumns.has('auto_sync_next_at')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_next_at TEXT');
  if (!projectxColumns.has('auto_sync_started_at')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_started_at TEXT');
  if (!projectxColumns.has('auto_sync_last_attempt_at')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_last_attempt_at TEXT');
  if (!projectxColumns.has('auto_sync_last_error')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_last_error TEXT');
  if (!projectxColumns.has('auto_sync_last_result')) db.exec('ALTER TABLE projectx_connections ADD COLUMN auto_sync_last_result TEXT');
  if (!projectxColumns.has('full_sync_enabled')) db.exec('ALTER TABLE projectx_connections ADD COLUMN full_sync_enabled INTEGER NOT NULL DEFAULT 0');
  if (!projectxColumns.has('setup_completed')) db.exec('ALTER TABLE projectx_connections ADD COLUMN setup_completed INTEGER NOT NULL DEFAULT 0');
  db.exec("UPDATE projectx_connections SET setup_completed = 1 WHERE setup_completed = 0 AND selected_accounts IS NOT NULL AND selected_accounts != '[]' AND EXISTS (SELECT 1 FROM broker_connections bc WHERE bc.id = projectx_connections.broker_connection_id AND bc.last_sync_time IS NOT NULL)");

  // Automatic import is one choice (2026-12-25): it always follows the live
  // connection, with the timed check as its fallback.
  db.exec('UPDATE projectx_connections SET auto_sync_events_enabled = 1 WHERE auto_sync_enabled = 1 AND auto_sync_events_enabled = 0');

  const wakeColumns = new Set((db.prepare('PRAGMA table_info(projectx_import_wake)').all() as Array<{name:string}>).map(c=>c.name));
  if (!wakeColumns.has('full_retry_after_ms')) db.exec('ALTER TABLE projectx_import_wake ADD COLUMN full_retry_after_ms INTEGER NOT NULL DEFAULT 0');

  const tradezellaAccountColumns = new Set((db.prepare('PRAGMA table_info(tradezella_accounts)').all() as Array<{ name: string }>).map(column => column.name));
  if (!tradezellaAccountColumns.has('match_account')) db.exec('ALTER TABLE tradezella_accounts ADD COLUMN match_account TEXT');
  if (!tradezellaAccountColumns.has('moved_to')) db.exec('ALTER TABLE tradezella_accounts ADD COLUMN moved_to TEXT');

  // TradeZella source rows can map to multiple RR partial-exit trades.
  // Rebuild older versions of this table whose UNIQUE key allowed only one trade_id.
  const tradezellaIndexes = db.prepare('PRAGMA index_list(tradezella_imported_trades)').all() as Array<{ name: string; unique: number }>;
  const hasLegacyTradeZellaUnique = tradezellaIndexes.some(index => {
    if (!index.unique) return false;
    const columns = (db.prepare(`PRAGMA index_info("${index.name}")`).all() as Array<{ name: string }>).map(column => column.name);
    return columns.join(',') === 'user_id,source_account_name,source_fingerprint';
  });
  if (hasLegacyTradeZellaUnique) {
    db.transaction(() => db.exec(`
      CREATE TABLE tradezella_imported_trades_new (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        source_account_name TEXT NOT NULL,
        source_fingerprint TEXT NOT NULL,
        source_row INTEGER,
        trade_id TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
        imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        UNIQUE(user_id, source_account_name, source_fingerprint, trade_id)
      );
      INSERT INTO tradezella_imported_trades_new
        (id, user_id, source_account_name, source_fingerprint, source_row, trade_id, imported_at)
      SELECT id, user_id, source_account_name, source_fingerprint, source_row, trade_id, imported_at
      FROM tradezella_imported_trades;
      DROP TABLE tradezella_imported_trades;
      ALTER TABLE tradezella_imported_trades_new RENAME TO tradezella_imported_trades;
      CREATE INDEX IF NOT EXISTS idx_tradezella_imported_trades_user_id
        ON tradezella_imported_trades(user_id);
    `))();
  }

  migrateProjectXSymbols(db);
  migrateTopstepXLabels(db);

  instance = db;
  return db;
}

/** Explicit boot-time initialization (schema creation happens here). */
export function initDb(): Db {
  return getDb();
}
