import type {Db} from './connection';
// Inactivity alerts, per user and RR account key (the account selector's key).
// NULL settings mean the defaults. Additive and safe to run twice.
export function ensureInactivityTable(db:Db){
 db.exec(`CREATE TABLE IF NOT EXISTS rr_account_inactivity(
  owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  account_key TEXT NOT NULL CHECK(length(account_key) BETWEEN 1 AND 300),
  enabled INTEGER CHECK(enabled IS NULL OR enabled IN (0,1)),
  limit_days INTEGER CHECK(limit_days IS NULL OR limit_days BETWEEN 1 AND 365),
  warn_days INTEGER CHECK(warn_days IS NULL OR warn_days BETWEEN 1 AND 60),
  provider_active INTEGER CHECK(provider_active IS NULL OR provider_active IN (0,1)),
  active_checked_at TEXT,
  warned TEXT,
  PRIMARY KEY(owner,account_key));`);
}
