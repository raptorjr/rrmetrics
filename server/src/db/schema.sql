-- ============================================================================
-- RR Metrics — SQLite schema (self-hosted).
-- Conventions: TEXT UUIDs, INTEGER 0/1 booleans, TEXT ISO-8601 timestamps,
-- TEXT JSON for former jsonb columns. No RLS — the application db layer
-- owner-scopes every query explicitly.
-- Executed on boot with CREATE TABLE IF NOT EXISTS semantics.
-- ============================================================================

-- ─── profiles (users table with local password auth) ────────────────────────
CREATE TABLE IF NOT EXISTS profiles (
  id                        TEXT PRIMARY KEY,             -- uuid
  email                     TEXT UNIQUE NOT NULL,
  password_hash             TEXT NOT NULL,                -- bcrypt
  theme                     TEXT NOT NULL DEFAULT 'dark',
  custom_colors_bg_page     TEXT,
  custom_colors_bg_surface  TEXT,
  custom_colors_text_primary TEXT,
  custom_colors_accent      TEXT,
  custom_colors_positive    TEXT,
  custom_colors_negative    TEXT,
  registration_ip           TEXT,
  role                      TEXT NOT NULL DEFAULT 'user',
  onboarding_completed      INTEGER NOT NULL DEFAULT 0,   -- boolean
  created_at                TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ─── trades ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS trades (
  id                   TEXT PRIMARY KEY,                  -- uuid
  user_id              TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  ticker               TEXT NOT NULL,
  enter_time           TEXT NOT NULL,                     -- ISO timestamp
  exit_time            TEXT NOT NULL,                     -- ISO timestamp
  enter_price          REAL NOT NULL,
  exit_price           REAL NOT NULL,
  quantity             REAL NOT NULL,
  manual_pl            REAL,
  gross_pl             REAL,
  fees                 REAL NOT NULL DEFAULT 0,
  commissions          REAL NOT NULL DEFAULT 0,
  currency_code        TEXT NOT NULL DEFAULT 'USD',
  image_attachments    TEXT NOT NULL DEFAULT '[]',        -- JSON string[]
  screenshot           TEXT,
  comments             TEXT NOT NULL DEFAULT '',
  is_eval              INTEGER NOT NULL DEFAULT 0,        -- boolean
  tradovate_order_id   TEXT,
  tradovate_source     TEXT NOT NULL DEFAULT 'manual',
  projectx_trade_id    TEXT,
  projectx_source      TEXT,
  csv_test_account_id  TEXT,
  broker_connection_id TEXT,
  account              TEXT,
  created_date         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_trades_user_id ON trades(user_id);
CREATE INDEX IF NOT EXISTS idx_trades_tradovate_order_id ON trades(tradovate_order_id);
CREATE INDEX IF NOT EXISTS idx_trades_projectx_trade_id ON trades(projectx_trade_id)
  WHERE projectx_trade_id IS NOT NULL;

-- ─── TradeZella imported account configuration and source mapping ────────────
CREATE TABLE IF NOT EXISTS tradezella_accounts (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_account_name TEXT NOT NULL,
  display_name        TEXT NOT NULL,
  currency_code       TEXT NOT NULL DEFAULT 'USD',
  is_eval             INTEGER NOT NULL DEFAULT 0,
  match_account       TEXT,
  moved_to            TEXT, -- provider account this history joined, as an account selector key
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, source_account_name)
);

CREATE INDEX IF NOT EXISTS idx_tradezella_accounts_user_id
  ON tradezella_accounts(user_id);

CREATE TABLE IF NOT EXISTS tradezella_imported_trades (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_account_name TEXT NOT NULL,
  source_fingerprint  TEXT NOT NULL,
  source_row          INTEGER,
  trade_id            TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  imported_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, source_account_name, source_fingerprint, trade_id)
);

CREATE INDEX IF NOT EXISTS idx_tradezella_imported_trades_user_id
  ON tradezella_imported_trades(user_id);

-- Source-row tombstones keep cleared TradeZella imports from being recreated
-- when the same CSV is uploaded again. They are removed only when the account
-- itself is deleted.
CREATE TABLE IF NOT EXISTS tradezella_cleared_trades (
  user_id             TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_account_name TEXT NOT NULL,
  source_fingerprint  TEXT NOT NULL,
  cleared_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, source_account_name, source_fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_tradezella_cleared_trades_user_id
  ON tradezella_cleared_trades(user_id);

-- Moved trades the owner confirmed are not the provider's similar trade.
CREATE TABLE IF NOT EXISTS tradezella_kept_trades (
  trade_id TEXT PRIMARY KEY REFERENCES trades(id) ON DELETE CASCADE
);

-- ─── durable account registry for connected broker accounts ────────────────
-- Keeps account identities available in Settings even after their trade history
-- is cleared or the broker stops returning them in its live account list.
CREATE TABLE IF NOT EXISTS managed_accounts (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider            TEXT NOT NULL,
  source_key          TEXT NOT NULL,
  connection_id       TEXT,
  source_account_id   TEXT,
  source_name         TEXT NOT NULL,
  display_name        TEXT NOT NULL,
  currency_code       TEXT NOT NULL DEFAULT 'USD',
  account_type        TEXT NOT NULL DEFAULT 'other',
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, provider, source_key)
);
CREATE INDEX IF NOT EXISTS idx_managed_accounts_user_id ON managed_accounts(user_id);

-- ─── tags ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tags (
  id      TEXT PRIMARY KEY,                               -- uuid
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name    TEXT NOT NULL,
  color   TEXT NOT NULL,
  UNIQUE(user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_tags_user_id ON tags(user_id);

-- ─── trade_tags junction ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS trade_tags (
  trade_id TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  tag_id   TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (trade_id, tag_id)
);

-- ─── daily_notes ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS daily_notes (
  id      TEXT PRIMARY KEY,                               -- uuid
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  date    TEXT NOT NULL,                                  -- YYYY-MM-DD
  content TEXT NOT NULL,
  UNIQUE(user_id, date)
);

CREATE INDEX IF NOT EXISTS idx_daily_notes_user_id ON daily_notes(user_id);

-- ─── premarket_checklist_items ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS premarket_checklist_items (
  id         TEXT PRIMARY KEY,                            -- uuid
  user_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_premarket_checklist_items_user_id
  ON premarket_checklist_items(user_id);

-- ─── premarket_checklist_completions ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS premarket_checklist_completions (
  id             TEXT PRIMARY KEY,                        -- uuid
  user_id        TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  item_id        TEXT NOT NULL REFERENCES premarket_checklist_items(id) ON DELETE CASCADE,
  completed_date TEXT NOT NULL,                           -- YYYY-MM-DD
  completed_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, item_id, completed_date)
);

CREATE INDEX IF NOT EXISTS idx_premarket_completions_user_date
  ON premarket_checklist_completions(user_id, completed_date);

-- ─── premarket_settings ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS premarket_settings (
  id                  TEXT PRIMARY KEY,                   -- uuid
  user_id             TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  reset_time          TEXT NOT NULL DEFAULT '06:00',
  timezone            TEXT NOT NULL DEFAULT 'America/New_York',
  discord_webhook_url TEXT                                -- deprecated; kept for compat
);

-- ─── premarket_economic_events (global, not user-scoped) ─────────────────────
CREATE TABLE IF NOT EXISTS premarket_economic_events (
  id         TEXT PRIMARY KEY,                            -- uuid
  event_name TEXT NOT NULL,
  event_time TEXT,
  event_date TEXT NOT NULL,                               -- YYYY-MM-DD
  release_id INTEGER,
  fetched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_premarket_events_date
  ON premarket_economic_events(event_date);

-- ─── strategy_rules ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS strategy_rules (
  id         TEXT PRIMARY KEY,                            -- uuid
  user_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('trade', 'day')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_strategy_rules_user_id ON strategy_rules(user_id);

-- ─── trade_rule_checks ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS trade_rule_checks (
  id       TEXT PRIMARY KEY,                              -- uuid
  user_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  trade_id TEXT NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
  rule_id  TEXT NOT NULL REFERENCES strategy_rules(id) ON DELETE CASCADE,
  followed INTEGER NOT NULL DEFAULT 0,                    -- boolean
  UNIQUE(user_id, trade_id, rule_id)
);

CREATE INDEX IF NOT EXISTS idx_trade_rule_checks_user_id ON trade_rule_checks(user_id);
CREATE INDEX IF NOT EXISTS idx_trade_rule_checks_trade_id ON trade_rule_checks(trade_id);

-- ─── daily_rule_checks ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS daily_rule_checks (
  id         TEXT PRIMARY KEY,                            -- uuid
  user_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  rule_id    TEXT NOT NULL REFERENCES strategy_rules(id) ON DELETE CASCADE,
  check_date TEXT NOT NULL,                               -- YYYY-MM-DD
  followed   INTEGER NOT NULL DEFAULT 0,                  -- boolean
  UNIQUE(user_id, rule_id, check_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_rule_checks_user_id ON daily_rule_checks(user_id);
CREATE INDEX IF NOT EXISTS idx_daily_rule_checks_date ON daily_rule_checks(user_id, check_date);

-- ─── backtesting_sessions ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS backtesting_sessions (
  id         TEXT PRIMARY KEY,                            -- uuid
  user_id    TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name       TEXT,
  ticker     TEXT NOT NULL,
  start_date TEXT NOT NULL,                               -- YYYY-MM-DD
  end_date   TEXT,                                        -- YYYY-MM-DD
  is_active  INTEGER NOT NULL DEFAULT 1,                  -- boolean
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ─── backtesting_trades ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS backtesting_trades (
  id            TEXT PRIMARY KEY,                         -- uuid
  session_id    TEXT NOT NULL REFERENCES backtesting_sessions(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  result        TEXT NOT NULL CHECK (result IN ('win', 'loss')),
  profit_factor REAL NOT NULL,
  time_of_day   TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================================================
-- Broker sync tables
-- ============================================================================

-- ─── broker_connections ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS broker_connections (
  id             TEXT PRIMARY KEY,                        -- uuid
  owner          TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  broker         TEXT NOT NULL,                           -- 'tradovate' | 'projectx' | 'webull' | 'robinhood' | ...
  environment    TEXT NOT NULL DEFAULT 'live',            -- 'demo' | 'live'
  label          TEXT,
  is_eval        INTEGER NOT NULL DEFAULT 0,              -- boolean
  last_sync_time TEXT,                                    -- ISO timestamp
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_broker_connections_owner
  ON broker_connections(owner);
CREATE INDEX IF NOT EXISTS idx_broker_connections_owner_broker
  ON broker_connections(owner, broker);

-- ─── tradovate_connections ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tradovate_connections (
  id                   TEXT PRIMARY KEY,                  -- uuid
  broker_connection_id TEXT NOT NULL UNIQUE
                         REFERENCES broker_connections(id) ON DELETE CASCADE,
  access_token         TEXT,                              -- encrypted "iv:tag:cipher" hex; NULL = pending OAuth
  token_expires_at     TEXT,                              -- ISO timestamp
  oauth_nonce          TEXT,
  selected_accounts    TEXT,                              -- JSON number[]
  account_ids          TEXT,                              -- JSON number[]
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_tradovate_connections_expiry
  ON tradovate_connections(token_expires_at)
  WHERE access_token IS NOT NULL;

-- ─── projectx_connections ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS projectx_connections (
  id                   TEXT PRIMARY KEY,                  -- uuid
  broker_connection_id TEXT NOT NULL UNIQUE
                         REFERENCES broker_connections(id) ON DELETE CASCADE,
  username             TEXT,
  api_key              TEXT,                              -- encrypted "iv:tag:cipher" hex
  access_token         TEXT,                              -- encrypted "iv:tag:cipher" hex
  token_expires_at     TEXT,                              -- ISO timestamp
  selected_accounts    TEXT,                              -- JSON number[]
  account_settings     TEXT,                              -- JSON object keyed by Topstep account ID: { type, displayName }
  last_full_sync_time  TEXT,
  reinstated_order_keys TEXT,                             -- JSON string[] of broker-verified accountId:orderId keys
  copytrade_config     TEXT,                              -- JSON { leadAccountId, multiplier }
  auto_sync_enabled    INTEGER NOT NULL DEFAULT 0,
  auto_sync_events_enabled INTEGER NOT NULL DEFAULT 0,
  auto_sync_interval_minutes INTEGER NOT NULL DEFAULT 5,
  auto_sync_next_at    TEXT,
  auto_sync_last_attempt_at TEXT,
  auto_sync_last_error TEXT,
  auto_sync_last_result TEXT,
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_projectx_connections_expiry
  ON projectx_connections(token_expires_at)
  WHERE api_key IS NOT NULL;

-- One durable, bounded wake-up per source. The journal remains REST-authoritative.
CREATE TABLE IF NOT EXISTS projectx_import_wake (
  source_id TEXT PRIMARY KEY REFERENCES broker_connections(id) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  pending INTEGER NOT NULL,
  due_ms INTEGER NOT NULL,
  earliest_trade_ms INTEGER NOT NULL,
  last_signature TEXT NOT NULL,
  full_retry_after_ms INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS projectx_import_evidence (
  source_id TEXT NOT NULL REFERENCES projectx_import_wake(source_id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL,
  trade_id INTEGER NOT NULL,
  signature TEXT NOT NULL,
  PRIMARY KEY(source_id,account_id,trade_id)
);

-- ─── webull_connections ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS webull_connections (
  id                   TEXT PRIMARY KEY,                  -- uuid
  broker_connection_id TEXT NOT NULL UNIQUE
                         REFERENCES broker_connections(id) ON DELETE CASCADE,
  access_token         TEXT,                              -- encrypted "iv:tag:cipher" hex; NULL = pending OAuth
  refresh_token        TEXT,                              -- encrypted "iv:tag:cipher" hex
  token_expires_at     TEXT,                              -- ISO timestamp
  oauth_nonce          TEXT,
  account_id           TEXT,                              -- Webull accountId
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_webull_connections_expiry
  ON webull_connections(token_expires_at)
  WHERE access_token IS NOT NULL;

-- ─── robinhood_connections ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS robinhood_connections (
  id                   TEXT PRIMARY KEY,                  -- uuid
  broker_connection_id TEXT NOT NULL UNIQUE
                         REFERENCES broker_connections(id) ON DELETE CASCADE,
  access_token         TEXT,                              -- encrypted "iv:tag:cipher" hex
  refresh_token        TEXT,                              -- encrypted "iv:tag:cipher" hex
  token_expires_at     TEXT,                              -- ISO timestamp
  account_id           TEXT,                              -- Robinhood account_number
  device_token         TEXT,                              -- encrypted "iv:tag:cipher" hex
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_robinhood_connections_expiry
  ON robinhood_connections(token_expires_at)
  WHERE access_token IS NOT NULL;

-- ─── ProjectX raw execution legs ─────────────────────────────────────────────
-- Keep the broker's complete history (including voided/corrected records).
-- Reconstructed positions in trades are a replaceable projection of this data.
CREATE TABLE IF NOT EXISTS projectx_trade_legs (
  broker_connection_id TEXT NOT NULL
    REFERENCES broker_connections(id) ON DELETE CASCADE,
  account_id           INTEGER NOT NULL,
  trade_id             INTEGER NOT NULL,
  contract_id          TEXT NOT NULL,
  creation_timestamp   TEXT NOT NULL,
  voided               INTEGER NOT NULL DEFAULT 0,
  raw_json             TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  PRIMARY KEY (broker_connection_id, account_id, trade_id)
);

CREATE INDEX IF NOT EXISTS idx_projectx_trade_legs_connection_time
  ON projectx_trade_legs(broker_connection_id, creation_timestamp);


-- ─── replay chart preferences ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS replay_chart_settings (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Versioned first-visit introductions are acknowledged separately from other preferences.
CREATE TABLE IF NOT EXISTS display_preferences (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS appearance_settings (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feature_introductions (
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  dismissed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, feature_key)
);

CREATE TABLE IF NOT EXISTS replay_go_to_settings (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS account_view_settings (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ─── dashboard collections ──────────────────────────────────────────────────
-- One authoritative dashboard collection per local RR Metrics user/install.
CREATE TABLE IF NOT EXISTS dashboard_settings (
  user_id          TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  storage_key      TEXT NOT NULL,
  collection_json  TEXT NOT NULL,
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, storage_key)
);


-- ============================================================================
-- Historical market data catalogue
-- Source-owned datasets preserve provenance and make file-level deletion safe.
-- The actual bar data lives in per-source Parquet files, not SQLite rows.
-- ============================================================================

CREATE TABLE IF NOT EXISTS market_data_providers (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider_type TEXT NOT NULL CHECK (provider_type IN ('historical_futures')),
  display_name  TEXT NOT NULL,
  config_json   TEXT NOT NULL DEFAULT '{}',
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, provider_type, display_name),
  UNIQUE(id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_market_data_providers_user
  ON market_data_providers(user_id);

CREATE TABLE IF NOT EXISTS market_data_files (
  id                    TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  provider_id           TEXT NOT NULL,
  original_filename     TEXT NOT NULL,
  input_format          TEXT NOT NULL CHECK (input_format IN ('csv', 'parquet')),
  file_size_bytes       INTEGER NOT NULL CHECK (file_size_bytes >= 0),
  content_sha256        TEXT NOT NULL,
  import_status         TEXT NOT NULL CHECK (import_status IN ('uploaded', 'inspecting', 'needs_review', 'ready', 'failed', 'deleting')),
  detected_metadata_json TEXT NOT NULL DEFAULT '{}',
  confirmed_metadata_json TEXT NOT NULL DEFAULT '{}',
  original_storage_key  TEXT NOT NULL,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  imported_at           TEXT,
  last_error            TEXT,
  UNIQUE(user_id, provider_id, content_sha256),
  UNIQUE(id, user_id),
  FOREIGN KEY(provider_id, user_id) REFERENCES market_data_providers(id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_market_data_files_user_provider
  ON market_data_files(user_id, provider_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_market_data_files_status
  ON market_data_files(user_id, import_status);

CREATE TABLE IF NOT EXISTS market_data_file_datasets (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  file_id             TEXT NOT NULL,
  data_kind           TEXT NOT NULL CHECK (data_kind IN ('ohlcv')),
  instrument          TEXT NOT NULL,
  source_symbol       TEXT,
  timeframe           TEXT NOT NULL,
  timezone            TEXT,
  timestamp_unit      TEXT NOT NULL,
  row_count           INTEGER NOT NULL CHECK (row_count >= 0),
  start_time          TEXT NOT NULL,
  end_time            TEXT NOT NULL,
  schema_version      INTEGER NOT NULL DEFAULT 1,
  normalized_storage_key TEXT NOT NULL,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(file_id, user_id) REFERENCES market_data_files(id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_market_data_datasets_query
  ON market_data_file_datasets(user_id, instrument, timeframe, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_market_data_datasets_file
  ON market_data_file_datasets(file_id);


-- Tick trades are stored separately from OHLCV bars; event timestamps retain nanosecond precision.

CREATE TABLE IF NOT EXISTS market_data_file_tick_datasets (
  id                    TEXT PRIMARY KEY,
  user_id               TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  file_id               TEXT NOT NULL,
  instrument            TEXT NOT NULL,
  source_symbol         TEXT,
  exchange              TEXT,
  timestamp_unit        TEXT NOT NULL,
  timezone              TEXT,
  row_count             INTEGER NOT NULL CHECK (row_count >= 0),
  total_volume          REAL NOT NULL DEFAULT 0,
  total_trade_count     INTEGER,
  start_time            TEXT NOT NULL,
  end_time              TEXT NOT NULL,
  start_time_ns         TEXT NOT NULL,
  end_time_ns           TEXT NOT NULL,
  schema_version        INTEGER NOT NULL DEFAULT 1,
  normalized_storage_key TEXT NOT NULL,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY(file_id, user_id) REFERENCES market_data_files(id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_market_data_tick_datasets_query
  ON market_data_file_tick_datasets(user_id, instrument, source_symbol, start_time, end_time);
CREATE INDEX IF NOT EXISTS idx_market_data_tick_datasets_file
  ON market_data_file_tick_datasets(file_id, user_id);

-- Persistent chart-replay sessions are isolated from broker and legacy manual trades.
CREATE TABLE IF NOT EXISTS replay_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  starting_balance_cents INTEGER NOT NULL CHECK(starting_balance_cents > 0),
  revision INTEGER NOT NULL DEFAULT 0,
  checkpoint_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS replay_sessions_owner ON replay_sessions(user_id, updated_at);
CREATE TABLE IF NOT EXISTS replay_session_trades (
  session_id TEXT NOT NULL REFERENCES replay_sessions(id) ON DELETE CASCADE,
  trade_id TEXT NOT NULL,
  trade_json TEXT NOT NULL,
  PRIMARY KEY(session_id, trade_id)
);


-- Optional real-time concentration preferences and fill observations.
CREATE TABLE IF NOT EXISTS concentration_settings (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  settings_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- Entry observations may refer to a still-open position, so the session
-- is the foreign key. Explicit replay restart clears its observations.
CREATE TABLE IF NOT EXISTS replay_concentration_observations (
  session_id TEXT NOT NULL REFERENCES replay_sessions(id) ON DELETE CASCADE,
  trade_id TEXT NOT NULL,
  phase TEXT NOT NULL CHECK(phase IN ('entry','exit')),
  active_ms INTEGER NOT NULL CHECK(active_ms BETWEEN 0 AND 86400000),
  observed_at INTEGER NOT NULL,
  cycles INTEGER NOT NULL CHECK(cycles BETWEEN 0 AND 8),
  PRIMARY KEY(session_id,trade_id,phase)
);

-- A virtual account owns a chronological sequence of replay sessions.
-- Legacy sessions retain their IDs as account IDs, preserving saved selections.
CREATE TABLE IF NOT EXISTS replay_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  starting_balance_cents INTEGER NOT NULL CHECK(starting_balance_cents > 0),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS replay_account_sessions (
  account_id TEXT NOT NULL REFERENCES replay_accounts(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL UNIQUE REFERENCES replay_sessions(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL CHECK(sequence > 0),
  PRIMARY KEY(account_id, sequence)
);
CREATE INDEX IF NOT EXISTS replay_accounts_owner ON replay_accounts(user_id);
-- Backfill only sessions without an association; safe on every startup.
BEGIN;
INSERT OR IGNORE INTO replay_accounts(id,user_id,name,starting_balance_cents,created_at)
  SELECT s.id,s.user_id,s.name,s.starting_balance_cents,s.created_at FROM replay_sessions s
  WHERE NOT EXISTS (SELECT 1 FROM replay_account_sessions m WHERE m.session_id=s.id);
INSERT OR IGNORE INTO replay_account_sessions(account_id,session_id,sequence)
  SELECT s.id,s.id,1 FROM replay_sessions s
  WHERE NOT EXISTS (SELECT 1 FROM replay_account_sessions m WHERE m.session_id=s.id);
COMMIT;

-- Account mode is immutable; old replay accounts become finite backtests without
-- automatically deleting any user's data. New practice accounts own a fixed pool.
CREATE TABLE IF NOT EXISTS replay_account_modes (
  account_id TEXT PRIMARY KEY REFERENCES replay_accounts(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK(mode IN ('backtest','practice')),
  month_pool_json TEXT,
  CHECK((mode='backtest' AND month_pool_json IS NULL) OR (mode='practice' AND month_pool_json IS NOT NULL))
);
INSERT OR IGNORE INTO replay_account_modes(account_id,mode)
  SELECT id,'backtest' FROM replay_accounts;

-- Optional immutable practice masking, versioned independently of source data.
-- Existing accounts have no row and retain their original presentation/prices.
CREATE TABLE IF NOT EXISTS replay_practice_mask (
  account_id TEXT PRIMARY KEY REFERENCES replay_accounts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version=1),
  hide_dates INTEGER NOT NULL CHECK(hide_dates IN (0,1)),
  shift_prices INTEGER NOT NULL CHECK(shift_prices IN (0,1))
);

-- New normal practice accounts guarantee a fixed set of market roots. Legacy
-- and three-month development accounts retain their existing pool semantics.
CREATE TABLE IF NOT EXISTS replay_practice_markets (
  account_id TEXT PRIMARY KEY REFERENCES replay_accounts(id) ON DELETE CASCADE,
  instruments_json TEXT NOT NULL
);

-- Personal risk profiles: append-only versions and session assignment evidence.
CREATE TABLE IF NOT EXISTS risk_profiles (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 current_version INTEGER NOT NULL CHECK(current_version>0), archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
);
CREATE TABLE IF NOT EXISTS risk_profile_versions (
 profile_id TEXT NOT NULL REFERENCES risk_profiles(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, name TEXT NOT NULL, rules_json TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(profile_id,version)
);
CREATE TABLE IF NOT EXISTS replay_risk_assignments (
 account_id TEXT PRIMARY KEY REFERENCES replay_accounts(id) ON DELETE CASCADE,
 profile_id TEXT NOT NULL, profile_version INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS replay_risk_assignment_history (
 id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES replay_sessions(id) ON DELETE CASCADE,
 profile_json TEXT NOT NULL, replay_time INTEGER, trade_count INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS replay_risk_history_session ON replay_risk_assignment_history(session_id,id);

-- Shared strategy catalogue: one mutable draft and immutable published snapshots.
CREATE TABLE IF NOT EXISTS trading_strategies (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0), archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
 draft_json TEXT, draft_source_version INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS trading_strategies_owner ON trading_strategies(user_id,archived,updated_at);
CREATE TABLE IF NOT EXISTS trading_strategy_versions (
 strategy_id TEXT NOT NULL REFERENCES trading_strategies(id) ON DELETE CASCADE,
 version INTEGER NOT NULL CHECK(version>0), source_version INTEGER, definition_json TEXT NOT NULL, published_at TEXT NOT NULL,
 PRIMARY KEY(strategy_id,version),
 FOREIGN KEY(strategy_id,source_version) REFERENCES trading_strategy_versions(strategy_id,version)
);
-- Preferred version is independent of immutable published definitions.
CREATE TABLE IF NOT EXISTS trading_strategy_preferences (
 strategy_id TEXT PRIMARY KEY REFERENCES trading_strategies(id) ON DELETE CASCADE,
 preferred_version INTEGER NOT NULL,
 FOREIGN KEY(strategy_id,preferred_version) REFERENCES trading_strategy_versions(strategy_id,version)
);
-- Retired legacy general rules retain their original labels and all checks.
CREATE TABLE IF NOT EXISTS archived_strategy_rules (
 rule_id TEXT PRIMARY KEY REFERENCES strategy_rules(id) ON DELETE CASCADE, archived_at TEXT NOT NULL
);

-- Optional original drawing observations can also belong to an open trade.
CREATE TABLE IF NOT EXISTS replay_drawing_snapshots (
 session_id TEXT NOT NULL REFERENCES replay_sessions(id) ON DELETE CASCADE,
 trade_id TEXT NOT NULL, fill_index INTEGER NOT NULL CHECK(fill_index>=0),
 market_key TEXT NOT NULL, fill_time INTEGER NOT NULL, drawings_json TEXT NOT NULL,
 PRIMARY KEY(session_id,trade_id,fill_index)
);

-- Retrospective Live reviews bind to canonical execution identity, not
-- replaceable journal projections. A corrected execution set keeps its old
-- review separately and starts a new draft.
CREATE TABLE IF NOT EXISTS projectx_trade_reviews (
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL, position_key TEXT NOT NULL, execution_fingerprint TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0), review_json TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(broker_connection_id,account_id,position_key,execution_fingerprint)
);

-- Append-only manual management/exit-condition observations, anchored to
-- an exact nonvoid provider execution prefix of an open position.
CREATE TABLE IF NOT EXISTS projectx_management_evidence (
 id TEXT PRIMARY KEY, broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL, contract_id TEXT NOT NULL, position_key TEXT NOT NULL,
 observed_at INTEGER NOT NULL, prefix_json TEXT NOT NULL, observation_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS projectx_management_evidence_position ON projectx_management_evidence(broker_connection_id,account_id,contract_id,position_key,observed_at);

-- Original advisory checklist observations: separate from drawings and
-- retrospective reviews, so failure in either optional capture does not
-- erase or fabricate the other.
CREATE TABLE IF NOT EXISTS projectx_entry_strategy_evidence (
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL, contract_id TEXT NOT NULL, order_id INTEGER NOT NULL,
 observed_at INTEGER NOT NULL, side INTEGER NOT NULL CHECK(side IN (0,1)),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 150), strategy_json TEXT NOT NULL,
 PRIMARY KEY(broker_connection_id,account_id,contract_id,order_id)
);

-- Original RR-originated Practice entry observations, independent of journal projections.
CREATE TABLE IF NOT EXISTS projectx_entry_drawing_evidence (
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL, contract_id TEXT NOT NULL, order_id INTEGER NOT NULL,
 observed_at INTEGER NOT NULL, side INTEGER NOT NULL CHECK(side IN (0,1)),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 150), drawings_json TEXT NOT NULL,
 PRIMARY KEY(broker_connection_id,account_id,contract_id,order_id)
);

-- Original pending-entry observations survive checkpoint saves before fills.
CREATE TABLE IF NOT EXISTS replay_submission_drawings (
 session_id TEXT NOT NULL REFERENCES replay_sessions(id) ON DELETE CASCADE,
 order_id TEXT NOT NULL, market_key TEXT NOT NULL, submitted_at INTEGER NOT NULL, drawings_json TEXT NOT NULL,
 PRIMARY KEY(session_id,order_id)
);

-- Retrospective reviews are independent of immutable saved replay executions.
CREATE TABLE IF NOT EXISTS replay_trade_reviews (
 session_id TEXT NOT NULL, trade_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0), review_json TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(session_id,trade_id),
 FOREIGN KEY(session_id,trade_id) REFERENCES replay_session_trades(session_id,trade_id) ON DELETE CASCADE
);


-- Independent read-only Live monitoring preferences. Null / no row = all visible accounts.
CREATE TABLE IF NOT EXISTS projectx_monitor_settings (
  broker_connection_id TEXT PRIMARY KEY REFERENCES broker_connections(id) ON DELETE CASCADE,
  account_ids_json TEXT NOT NULL
);

-- Combine and XFA accounts the trader lets RR trade in Live. account_size
-- selects Topstep's own limits; max_tenths is the trader's own limit in tenths
-- of a mini. One of them is needed to turn trading on. No row = read-only.
CREATE TABLE IF NOT EXISTS live_trading_accounts (
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL CHECK(account_id>0),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 max_tenths INTEGER CHECK(max_tenths BETWEEN 1 AND 1500),
 account_size TEXT CHECK(account_size IN ('50k','100k','150k')),
 PRIMARY KEY(broker_connection_id,account_id),
 CHECK(enabled=0 OR max_tenths IS NOT NULL OR account_size IS NOT NULL)
);

-- Live configuration is independent of journal synchronization and orders.
CREATE TABLE IF NOT EXISTS live_provider_settings (
 broker_connection_id TEXT PRIMARY KEY REFERENCES broker_connections(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS live_workspace_selection (
 user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL CHECK(account_id>0)
);


-- ProjectX delivery metadata only. The exact provider identity is never
-- replaced by a continuous market alias. A missing catalogue row is not
-- evidence that a contract expired or became inactive.
CREATE TABLE IF NOT EXISTS projectx_market_contracts (
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 contract_id TEXT NOT NULL,
 market_key TEXT NOT NULL,
 name TEXT NOT NULL,
 symbol_id TEXT,
 tick_size REAL CHECK(tick_size IS NULL OR tick_size>0),
 tick_value REAL CHECK(tick_value IS NULL OR tick_value>0),
 last_active INTEGER NOT NULL CHECK(last_active IN (0,1)),
 first_seen_ms INTEGER NOT NULL CHECK(first_seen_ms>=0),
 last_seen_ms INTEGER NOT NULL CHECK(last_seen_ms>=first_seen_ms),
 observation_source TEXT NOT NULL CHECK(observation_source IN ('catalogue','exact-lookup')),
 PRIMARY KEY(broker_connection_id,contract_id),
 UNIQUE(broker_connection_id,market_key,contract_id)
);
CREATE INDEX IF NOT EXISTS idx_projectx_market_contracts_market
 ON projectx_market_contracts(broker_connection_id,market_key,last_seen_ms);
-- Append-only versioned roll-map metadata. No prices or historical bars
-- are archived here. Each segment starts at a UTC instant; daily labels
-- are explicit and separate. No implicit latest-version activation.
CREATE TABLE IF NOT EXISTS projectx_roll_map_versions (
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 market_key TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 evidence TEXT NOT NULL CHECK(evidence IN ('sample-verified','candidate')),
 method TEXT NOT NULL CHECK(method='prior-session-close-additive'),
 tick_size REAL NOT NULL CHECK(tick_size>0),
 recorded_at_ms INTEGER NOT NULL CHECK(recorded_at_ms>=0),
 PRIMARY KEY(broker_connection_id,market_key,version)
);
CREATE TABLE IF NOT EXISTS projectx_roll_map_segments (
 broker_connection_id TEXT NOT NULL,
 market_key TEXT NOT NULL,
 version INTEGER NOT NULL,
 ordinal INTEGER NOT NULL CHECK(ordinal>=0),
 contract_id TEXT NOT NULL,
 first_trading_date TEXT NOT NULL,
 first_hour_utc TEXT NOT NULL,
 adjustment_ticks INTEGER NOT NULL,
 PRIMARY KEY(broker_connection_id,market_key,version,ordinal),
 UNIQUE(broker_connection_id,market_key,version,contract_id),
 FOREIGN KEY(broker_connection_id,market_key,version) REFERENCES projectx_roll_map_versions(broker_connection_id,market_key,version) ON DELETE CASCADE,
 FOREIGN KEY(broker_connection_id,market_key,contract_id) REFERENCES projectx_market_contracts(broker_connection_id,market_key,contract_id) ON DELETE CASCADE
);

-- Bounded independent evidence for a specific immutable map version.
-- End bounds are exclusive; no coverage or current-anchor claim beyond them.
CREATE TABLE IF NOT EXISTS projectx_roll_map_evidence (
 broker_connection_id TEXT NOT NULL,
 market_key TEXT NOT NULL,
 version INTEGER NOT NULL,
 evidence_ref TEXT NOT NULL,
 end_trading_date_exclusive TEXT NOT NULL,
 end_hour_utc_exclusive TEXT NOT NULL,
 PRIMARY KEY(broker_connection_id,market_key,version),
 UNIQUE(broker_connection_id,market_key,evidence_ref),
 FOREIGN KEY(broker_connection_id,market_key,version) REFERENCES projectx_roll_map_versions(broker_connection_id,market_key,version) ON DELETE CASCADE
);

-- Disposable CSV development journals, separate from API account identities.
CREATE TABLE IF NOT EXISTS csv_test_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  source_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  fee_mode TEXT NOT NULL DEFAULT 'unknown',
  costs_json TEXT NOT NULL DEFAULT '{}',
  records_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL,
  UNIQUE(user_id,source_name)
);

-- Durable import evidence is independent of the disposable CSV sandbox.
CREATE TABLE IF NOT EXISTS topstep_csv_journals (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 source_name TEXT NOT NULL,
 connection_id TEXT REFERENCES broker_connections(id) ON DELETE RESTRICT,
 account_id INTEGER,
 records_json TEXT NOT NULL,
 settings_json TEXT NOT NULL,
 links_json TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(user_id,source_name),
 UNIQUE(connection_id,account_id),
 CHECK ((connection_id IS NULL) = (account_id IS NULL))
);
CREATE TABLE IF NOT EXISTS csv_provider_help (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 provider TEXT NOT NULL,
 PRIMARY KEY(user_id,provider)
);

-- Owner-approved provider visibility preferences. Separate from help
-- acknowledgment, journal data, connection settings and import evidence.
-- Profile-owned Generic CSV mapping definitions. Versions are immutable; the
-- latest revision is used for recognition and earlier revisions remain auditable.
CREATE TABLE IF NOT EXISTS csv_generic_formats (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 format_id TEXT NOT NULL CHECK(length(format_id)=36),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 100),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 definition_json TEXT NOT NULL CHECK(length(definition_json) BETWEEN 2 AND 65536),
 archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 PRIMARY KEY(user_id,format_id,version)
);

-- CSV-only account identity. Pin the precise reviewed format revision; the
-- stable account UUID, not its display name or format, will scope file evidence.
-- No existing journal or managed broker account is migrated/backfilled.
CREATE TABLE IF NOT EXISTS csv_generic_accounts (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 250 AND name=trim(name)),
 source_account_name TEXT CHECK(source_account_name IS NULL OR (length(source_account_name) BETWEEN 1 AND 250 AND source_account_name=trim(source_account_name))),
 currency_code TEXT NOT NULL CHECK(length(currency_code)=3 AND currency_code NOT GLOB '*[^A-Z]*'),
 provider_key TEXT NOT NULL DEFAULT 'generic' CHECK(length(provider_key) BETWEEN 1 AND 50),
 format_id TEXT NOT NULL,
 format_version INTEGER NOT NULL CHECK(typeof(format_version)='integer' AND format_version BETWEEN 1 AND 100),
 fixed_values_json TEXT NOT NULL DEFAULT '{}' CHECK(length(fixed_values_json)<=65536 AND json_valid(fixed_values_json) AND json_type(fixed_values_json)='object'),
 market_rates_json TEXT NOT NULL DEFAULT '{}' CHECK(length(market_rates_json)<=65536 AND json_valid(market_rates_json) AND json_type(market_rates_json)='object'),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(user_id,format_id,format_version)
   REFERENCES csv_generic_formats(user_id,format_id,version)
);
CREATE INDEX IF NOT EXISTS idx_csv_generic_accounts_user ON csv_generic_accounts(user_id,id);

CREATE TABLE IF NOT EXISTS csv_provider_settings (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 provider TEXT NOT NULL,
 enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
 PRIMARY KEY(user_id,provider)
);

-- CSV PROVENANCE SCHEMA BEGIN (TopstepX production, phase 1)
-- Storage only. Existing journals are not backfilled or modified here.
-- The source account key is the adapter's existing immutable source identity
-- (TopstepX: exact source_name, scoped to the profile). The importer must
-- validate/pin the current physical account using its existing binding rules.
CREATE TABLE IF NOT EXISTS csv_import_batches (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(length(provider)>0),
 source_account_key TEXT NOT NULL CHECK(length(source_account_key)>0),
 format TEXT NOT NULL CHECK(length(format)>0),
 filename TEXT NOT NULL CHECK(length(filename) BETWEEN 1 AND 255
   AND instr(filename,'/')=0 AND instr(filename,char(92))=0 AND instr(filename,char(0))=0),
 content_sha256 TEXT NOT NULL CHECK(length(content_sha256)=64 AND content_sha256 NOT GLOB '*[^0-9a-f]*'),
 byte_count INTEGER NOT NULL CHECK(typeof(byte_count)='integer' AND byte_count>0),
 normalized_sha256 TEXT NOT NULL CHECK(length(normalized_sha256)=64 AND normalized_sha256 NOT GLOB '*[^0-9a-f]*'),
 adapter_version TEXT NOT NULL CHECK(length(adapter_version)>0),
 mapping_sha256 TEXT NOT NULL CHECK(length(mapping_sha256)=64 AND mapping_sha256 NOT GLOB '*[^0-9a-f]*'),
 source_row_count INTEGER NOT NULL CHECK(typeof(source_row_count)='integer' AND source_row_count>0),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','excluded')),
 imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 excluded_at TEXT,
 CHECK((status='active' AND excluded_at IS NULL) OR (status='excluded' AND excluded_at IS NOT NULL)),
 -- Excluded files keep the same identity, so automatic scanning cannot create
 -- another batch for a removed file. A deliberate restore uses the same batch.
 UNIQUE(user_id,provider,source_account_key,content_sha256),
 UNIQUE(id,user_id,provider,source_account_key,format)
);
CREATE INDEX IF NOT EXISTS idx_csv_import_batches_scope
 ON csv_import_batches(user_id,provider,source_account_key,status,imported_at);

-- A provider record identity is not a file fingerprint or a new trade identity.
-- Retain distinct accepted observations (e.g. Working then Filled) so exclusion
-- can later replay the existing adapter precedence from surviving evidence.
-- A protected version represents pre-provenance history, not an invented file.
CREATE TABLE IF NOT EXISTS csv_source_record_versions (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(length(provider)>0),
 source_account_key TEXT NOT NULL CHECK(length(source_account_key)>0),
 format TEXT NOT NULL CHECK(length(format)>0),
 record_key TEXT NOT NULL CHECK(length(record_key)>0),
 payload_sha256 TEXT NOT NULL CHECK(length(payload_sha256)=64 AND payload_sha256 NOT GLOB '*[^0-9a-f]*'),
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json) AND json_type(payload_json)='object'),
 protected_pre_provenance INTEGER NOT NULL DEFAULT 0 CHECK(protected_pre_provenance IN (0,1)),
 UNIQUE(user_id,provider,source_account_key,format,record_key,payload_sha256),
 UNIQUE(id,user_id,provider,source_account_key,format)
);

-- Every logical source row (CSV header = row 1) has one normalized version.
-- The redundant scope columns enable composite foreign keys: an owner,
-- account, provider or format cannot borrow another scope's evidence.
CREATE TABLE IF NOT EXISTS csv_batch_records (
 batch_id TEXT NOT NULL,
 source_record_version_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 provider TEXT NOT NULL,
 source_account_key TEXT NOT NULL,
 format TEXT NOT NULL,
 source_row INTEGER NOT NULL CHECK(typeof(source_row)='integer' AND source_row>=2),
 PRIMARY KEY(batch_id,source_row),
 FOREIGN KEY(batch_id,user_id,provider,source_account_key,format)
   REFERENCES csv_import_batches(id,user_id,provider,source_account_key,format) ON DELETE CASCADE,
 FOREIGN KEY(source_record_version_id,user_id,provider,source_account_key,format)
   REFERENCES csv_source_record_versions(id,user_id,provider,source_account_key,format)
);
CREATE INDEX IF NOT EXISTS idx_csv_batch_records_version
 ON csv_batch_records(source_record_version_id);

-- Composite parent keys are required by SQLite to enforce alias ownership and
-- connection scoping. Both include an already-unique primary key, so no existing
-- row can conflict with these additive indexes.
CREATE UNIQUE INDEX IF NOT EXISTS idx_csv_alias_broker_owner
 ON broker_connections(owner,id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_csv_alias_trade_owner_connection
 ON trades(user_id,broker_connection_id,id,projectx_trade_id);

-- For a CSV-first journal row later matched with API evidence. The API key is
-- the exact existing ProjectXSync projectionId (px:<connection>:px:<account>:
-- <contract>:<first trade id>). Its FK also verifies the target row's stored
-- ProjectX ID, so an alias cannot claim a different matched account or position.
-- No new match is implied solely by an alias candidate. Future import/sync code
-- must verify existing reconciliation evidence before writing/using an alias.
-- Never cascade-delete a journal trade from an alias or a batch. An alias
-- cannot disappear just because a batch was excluded; deleting the referenced
-- trade or connection requires explicit resolution of the alias first.
CREATE TABLE IF NOT EXISTS csv_projectx_position_aliases (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 broker_connection_id TEXT NOT NULL,
 account_id INTEGER NOT NULL CHECK(typeof(account_id)='integer' AND account_id>0),
 api_projection_id TEXT NOT NULL CHECK(
   substr(api_projection_id,1,length('px:'||broker_connection_id||':px:'||account_id||':'))=
     'px:'||broker_connection_id||':px:'||account_id||':'
   AND length(api_projection_id)>length('px:'||broker_connection_id||':px:'||account_id||':')),
 journal_trade_id TEXT NOT NULL CHECK(substr(journal_trade_id,1,4)='tsx:' AND length(journal_trade_id)>4),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 PRIMARY KEY(user_id,broker_connection_id,account_id,api_projection_id),
 UNIQUE(journal_trade_id),
 FOREIGN KEY(user_id,broker_connection_id)
   REFERENCES broker_connections(owner,id),
 FOREIGN KEY(user_id,broker_connection_id,journal_trade_id,api_projection_id)
   REFERENCES trades(user_id,broker_connection_id,id,projectx_trade_id)
);
-- CSV PROVENANCE SCHEMA END

-- CSV FOLDER MONITORING SCHEMA BEGIN (owner-approved 2026-12-21)
-- Independent of saved import evidence. No enrollment/backfill on upgrade.
-- One configured method per account. Backend folder keys are restricted to the
-- approved profile root; browsers cannot supply arbitrary filesystem paths.
CREATE TABLE IF NOT EXISTS csv_folder_watches (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(length(provider)>0),
 source_account_key TEXT NOT NULL CHECK(length(source_account_key) BETWEEN 1 AND 250),
 folder_key TEXT CHECK(folder_key IS NULL OR (length(folder_key) BETWEEN 1 AND 100 AND folder_key NOT GLOB '*[^a-zA-Z0-9_-]*')),
 root_key TEXT CHECK(root_key IS NULL OR (length(root_key)=64 AND root_key NOT GLOB '*[^0-9a-f]*')),
 mode TEXT NOT NULL DEFAULT 'background' CHECK(mode IN ('manual','browser','background')),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 browser_owner TEXT CHECK(browser_owner IS NULL OR (length(browser_owner)=32 AND browser_owner NOT GLOB '*[^0-9a-f]*')),
 last_scan_at TEXT,
 last_error TEXT CHECK(last_error IS NULL OR length(last_error)<=500),
 CHECK((folder_key IS NULL) = (root_key IS NULL)),
 CHECK(mode<>'manual' OR enabled=0),
 CHECK(mode<>'background' OR enabled=0 OR folder_key IS NOT NULL),
 CHECK((browser_owner IS NOT NULL) = (mode='browser' AND enabled=1)),
 PRIMARY KEY(user_id,provider,source_account_key),
 UNIQUE(user_id,folder_key)
);
-- Keep only unresolved snapshots and explicit ignore tombstones here.
-- Successful imports are proved by the existing csv_import_batches table.
-- No file or journal row is cascade-deleted when pending evidence is cleared.
CREATE TABLE IF NOT EXISTS csv_folder_pending_files (
 user_id TEXT NOT NULL,
 provider TEXT NOT NULL,
 source_account_key TEXT NOT NULL,
 content_sha256 TEXT NOT NULL CHECK(length(content_sha256)=64 AND content_sha256 NOT GLOB '*[^0-9a-f]*'),
 filename TEXT NOT NULL CHECK(length(filename) BETWEEN 1 AND 255
  AND instr(filename,'/')=0 AND instr(filename,char(92))=0 AND instr(filename,char(0))=0),
 byte_count INTEGER NOT NULL CHECK(typeof(byte_count)='integer' AND byte_count BETWEEN 1 AND 8388608),
 payload BLOB,
 kind TEXT NOT NULL CHECK(kind IN ('candidate','manual','invalid')),
 status TEXT NOT NULL CHECK(status IN ('queued','review','ignored')),
 message TEXT CHECK(message IS NULL OR length(message)<=500),
 attempt_key TEXT CHECK(attempt_key IS NULL OR (length(attempt_key)=64 AND attempt_key NOT GLOB '*[^0-9a-f]*')),
 first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 CHECK((status='ignored' AND payload IS NULL) OR
       (status IN ('queued','review') AND typeof(payload)='blob' AND length(payload)=byte_count)),
 PRIMARY KEY(user_id,provider,source_account_key,content_sha256),
 FOREIGN KEY(user_id,provider,source_account_key)
  REFERENCES csv_folder_watches(user_id,provider,source_account_key) ON DELETE CASCADE
);
-- CSV FOLDER MONITORING SCHEMA END


CREATE TABLE IF NOT EXISTS economic_calendar_preferences (
 user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 filters_json TEXT NOT NULL, feed_enabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS economic_calendar_events (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 id TEXT NOT NULL, scheduled_ms INTEGER NOT NULL, title TEXT NOT NULL,
 currency TEXT NOT NULL, impact TEXT NOT NULL, category TEXT NOT NULL,
 forecast TEXT, previous TEXT, actual TEXT, source TEXT NOT NULL,
 archive_id TEXT, first_seen_ms INTEGER NOT NULL, last_seen_ms INTEGER NOT NULL,
 inactive INTEGER NOT NULL DEFAULT 0, weekly_seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id,id)
);
CREATE INDEX IF NOT EXISTS economic_calendar_range ON economic_calendar_events(user_id,scheduled_ms);
CREATE TABLE IF NOT EXISTS economic_calendar_source_state (
 user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 next_attempt_ms INTEGER NOT NULL DEFAULT 0, last_success_ms INTEGER, error TEXT
);

CREATE TABLE IF NOT EXISTS economic_calendar_archive_state (
 user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 last_import_ms INTEGER NOT NULL
);

-- Shadow measurement of Live User Hub stream reliability (observation only).
CREATE TABLE IF NOT EXISTS live_stream_shadow_daily (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 day TEXT NOT NULL,
 counts_json TEXT NOT NULL,
 PRIMARY KEY(user_id,connection_id,day)
);
CREATE TABLE IF NOT EXISTS live_stream_shadow_findings (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 detected_at INTEGER NOT NULL, kind TEXT NOT NULL, outcome TEXT NOT NULL,
 account_id INTEGER NOT NULL, entity TEXT NOT NULL,
 provider_at INTEGER, age_ms INTEGER, delay_ms INTEGER
);
CREATE INDEX IF NOT EXISTS live_stream_shadow_findings_recent ON live_stream_shadow_findings(user_id,connection_id,detected_at);

-- Simulated prop firm accounts in Virtual Trading (docs/VIRTUAL-PROP-ACCOUNTS.md).
-- Rule sets follow the risk profile pattern: append-only versions. Each
-- Combine/XFA is an ordinary practice replay account; these tables only add
-- the journey grouping and its money ledger. Additive and safe to rerun.
CREATE TABLE IF NOT EXISTS prop_rule_sets (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 current_version INTEGER NOT NULL CHECK(current_version>0), archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
);
CREATE TABLE IF NOT EXISTS prop_rule_set_versions (
 rule_set_id TEXT NOT NULL REFERENCES prop_rule_sets(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, name TEXT NOT NULL, rules_json TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(rule_set_id,version)
);
CREATE TABLE IF NOT EXISTS prop_journeys (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 name TEXT NOT NULL, rule_set_id TEXT NOT NULL, rule_set_version INTEGER NOT NULL,
 -- Pinned copy of the rule set version used for every attempt in the journey.
 rules_json TEXT NOT NULL, size_key TEXT NOT NULL,
 budget_cents INTEGER NOT NULL CHECK(budget_cents>=0), fees_json TEXT NOT NULL,
 -- Choices made at purchase, such as the optional Daily Loss Limit.
 options_json TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL, ended_at TEXT
);
CREATE INDEX IF NOT EXISTS prop_journeys_owner ON prop_journeys(user_id);
CREATE TABLE IF NOT EXISTS prop_accounts (
 account_id TEXT PRIMARY KEY REFERENCES replay_accounts(id) ON DELETE CASCADE,
 journey_id TEXT NOT NULL REFERENCES prop_journeys(id) ON DELETE CASCADE,
 stage TEXT NOT NULL CHECK(stage IN ('combine','xfa')), attempt INTEGER NOT NULL CHECK(attempt>0),
 parent_account_id TEXT,
 status TEXT NOT NULL CHECK(status IN ('active','passed','failed','closed')),
 started_at TEXT NOT NULL, ended_at TEXT,
 UNIQUE(journey_id,stage,attempt)
);
CREATE TABLE IF NOT EXISTS prop_ledger (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 journey_id TEXT NOT NULL REFERENCES prop_journeys(id) ON DELETE CASCADE,
 account_id TEXT REFERENCES replay_accounts(id) ON DELETE SET NULL,
 kind TEXT NOT NULL CHECK(kind IN ('subscription','reset','activation','reactivation','payout','deposit')),
 amount_cents INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prop_ledger_journey ON prop_ledger(journey_id,id);

-- Express Funded Accounts of prop journeys: the payout path chosen at
-- activation and each payout (gross amount at the replay clock it was taken).
CREATE TABLE IF NOT EXISTS prop_xfa_accounts (
 account_id TEXT PRIMARY KEY REFERENCES prop_accounts(account_id) ON DELETE CASCADE,
 payout_path TEXT NOT NULL CHECK(payout_path IN ('standard','consistency'))
);
CREATE TABLE IF NOT EXISTS prop_payouts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 account_id TEXT NOT NULL REFERENCES prop_accounts(account_id) ON DELETE CASCADE,
 clock INTEGER NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents>0), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prop_payouts_account ON prop_payouts(account_id,clock);
