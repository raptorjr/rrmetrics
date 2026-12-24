import type { Db } from '../db/connection';
import { generateId } from '../utils/id';
import { joinMovedTradeZella } from './TradeZellaMove';
import {
  contractRoot,
  matchTradeZellaRowsAcrossAccounts,
  readTradeZellaFile,
  summarizeTradeZellaAccounts,
  type ExistingTrade,
  type MatchResult,
  type TradeZellaRow,
} from './TradeZellaImport';

export interface TradeZellaAccountSetting {
  sourceAccountName: string;
  displayName: string;
  currencyCode: string;
  isEval: boolean;
  matchAccount: string | null;
}
/** The owner's answer for one row that RR could not match with certainty. */
export type TradeZellaDecision = { action: 'add' } | { action: 'skip' } | { action: 'link'; tradeIds: string[] };

const MAX_ROWS = 10_000;
const MAX_REPORTED_ROWS = 200;
const currencies = new Set(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY']);
export class TradeZellaInputError extends Error {}

export function readAccountSettings(value: unknown): TradeZellaAccountSetting[] | null {
  if (!Array.isArray(value)) return null;
  const result: TradeZellaAccountSetting[] = [];
  for (const item of value) {
    if (!item || typeof item.sourceAccountName !== 'string' || !item.sourceAccountName.trim()
      || typeof item.displayName !== 'string' || !item.displayName.trim()
      || typeof item.currencyCode !== 'string' || !currencies.has(item.currencyCode.toUpperCase())
      || typeof item.isEval !== 'boolean'
      || (item.matchAccount != null && typeof item.matchAccount !== 'string')) return null;
    result.push({
      sourceAccountName: item.sourceAccountName.trim(),
      displayName: item.displayName.trim(),
      currencyCode: item.currencyCode.toUpperCase(),
      isEval: item.isEval,
      matchAccount: typeof item.matchAccount === 'string' && item.matchAccount.trim() ? item.matchAccount.trim() : null,
    });
  }
  return result;
}

function readFile(rows: unknown, timeZone: unknown) {
  if (!Array.isArray(rows) || !rows.length) throw new TradeZellaInputError('This file has no rows.');
  if (rows.length > MAX_ROWS) throw new TradeZellaInputError(`This file has ${rows.length} rows. RR reads up to ${MAX_ROWS} at a time, so export a shorter period.`);
  const zone = typeof timeZone === 'string' ? timeZone.trim() : '';
  if (zone) {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { throw new TradeZellaInputError('Choose a valid time zone, such as America/New_York.'); }
  }
  return readTradeZellaFile(rows, zone);
}

function readDecisions(value: unknown): Map<number, TradeZellaDecision> {
  const result = new Map<number, TradeZellaDecision>();
  if (value == null) return result;
  if (typeof value !== 'object' || Array.isArray(value)) throw new TradeZellaInputError('The choices for uncertain trades are not valid.');
  for (const [row, item] of Object.entries(value as Record<string, any>)) {
    const link = item?.action === 'link' && Array.isArray(item.tradeIds) && item.tradeIds.length > 0
      && item.tradeIds.every((id: unknown) => typeof id === 'string');
    if (!link && item?.action !== 'add' && item?.action !== 'skip') throw new TradeZellaInputError('The choices for uncertain trades are not valid.');
    result.set(Number(row), link ? { action: 'link', tradeIds: [...new Set<string>(item.tradeIds)] } : { action: item.action });
  }
  return result;
}

function existingTrades(db: Db, userId: string): ExistingTrade[] {
  return (db.prepare(
    `SELECT id, ticker, enter_time, exit_time, enter_price, exit_price, quantity, manual_pl, gross_pl, fees, commissions, account
     FROM trades WHERE user_id = ? AND tradovate_source != 'csv-test'`,
  ).all(userId) as ExistingTrade[]).map(trade => ({ ...trade, ticker: contractRoot(trade.ticker) }));
}

const rowKey = (row: TradeZellaRow) => row.sourceAccount + '|' + row.sourceFingerprint;

/** Rows already imported, linked or cleared, under their current or original fingerprint. */
function recordedRows(db: Db, userId: string, rows: TradeZellaRow[]) {
  const result = new Map<string, string[]>();
  const mapped = db.prepare(`SELECT trade_id FROM tradezella_imported_trades
    WHERE user_id = ? AND source_account_name = ? AND source_fingerprint = ?`);
  const cleared = db.prepare(`SELECT 1 FROM tradezella_cleared_trades
    WHERE user_id = ? AND source_account_name = ? AND source_fingerprint = ?`);
  for (const row of rows) {
    for (const fingerprint of [row.sourceFingerprint, row.legacyFingerprint]) {
      if (!fingerprint || result.has(rowKey(row))) continue;
      const matches = mapped.all(userId, row.sourceAccount, fingerprint) as Array<{ trade_id: string }>;
      if (matches.length) result.set(rowKey(row), matches.map(match => match.trade_id));
      else if (cleared.get(userId, row.sourceAccount, fingerprint)) result.set(rowKey(row), []);
    }
  }
  return result;
}

const inferredMatchAccount = (name: string) =>
  name === '150k XFA' ? '$150k Express' : name === '50k XFA' ? '$50k Express' : name === 'Practice' ? 'Practice' : null;

/**
 * One matching pass shared by preview and import, so the owner decides on
 * exactly the rows the import will hold back. Accounts left out of the import
 * are still compared with the selected ones, but never the other way round.
 */
function matchFile(db: Db, userId: string, rows: TradeZellaRow[], selected: string[], matchAccountFor: (name: string) => string | null) {
  const recorded = recordedRows(db, userId, rows);
  const unrecorded = rows.filter(row => !recorded.has(rowKey(row)));
  const all = existingTrades(db, userId);
  const reserved = new Set((db.prepare('SELECT DISTINCT trade_id FROM tradezella_imported_trades WHERE user_id = ?')
    .all(userId) as Array<{ trade_id: string }>).map(row => row.trade_id));
  const available = all.filter(trade => !reserved.has(trade.id));
  const matches: MatchResult[] = [];
  for (const name of new Set(unrecorded.map(row => row.sourceAccount))) {
    matches.push(...matchTradeZellaRowsAcrossAccounts(
      unrecorded.filter(row => row.sourceAccount === name), available, matchAccountFor(name), all,
      unrecorded.filter(row => row.sourceAccount !== name && selected.includes(row.sourceAccount)),
    ));
  }
  return { recorded, matches, trades: new Map(all.map(trade => [trade.id, trade])) };
}

export function previewTradeZella(db: Db, userId: string, input: {
  rows: unknown; timeZone?: unknown; accounts?: unknown; selectedAccounts?: unknown;
}) {
  const file = readFile(input.rows, input.timeZone);
  const totalRows = (input.rows as unknown[]).length;
  const report = {
    source: 'TradeZella', totalRows, validTrades: file.rows.length,
    skippedRows: file.skipped.length, skipped: file.skipped.slice(0, MAX_REPORTED_ROWS),
    missingCosts: file.missingCosts, needsTimeZone: file.needsTimeZone,
  };
  if (file.needsTimeZone) return { ...report, accounts: [], matches: [], candidates: {} };
  if (!file.rows.length) throw new TradeZellaInputError(`None of the ${totalRows} rows can be imported. Row ${file.skipped[0].sourceRow}: ${file.skipped[0].reason}.`);

  const saved = new Map((db.prepare(
    `SELECT source_account_name, display_name, currency_code, is_eval, match_account
     FROM tradezella_accounts WHERE user_id = ?`,
  ).all(userId) as any[]).map(row => [row.source_account_name, row]));
  const settings = new Map((readAccountSettings(input.accounts) || []).map(item => [item.sourceAccountName, item]));
  const matchAccountFor = (name: string): string | null => settings.has(name)
    ? settings.get(name)!.matchAccount : saved.get(name)?.match_account ?? inferredMatchAccount(name);
  const summaries = summarizeTradeZellaAccounts(file.rows);
  const selected = Array.isArray(input.selectedAccounts)
    ? input.selectedAccounts.filter((name): name is string => typeof name === 'string')
    : summaries.map(account => account.accountName);
  const { recorded, matches, trades } = matchFile(db, userId, file.rows, selected, matchAccountFor);

  const statusByRow = new Map<number, MatchResult['status']>();
  for (const match of matches) for (const row of match.sourceRows) statusByRow.set(row, match.status);
  const accounts = summaries.map(account => {
    const rows = file.rows.filter(row => row.sourceAccount === account.accountName);
    const count = (status: MatchResult['status']) => rows.filter(row => statusByRow.get(row.sourceRow) === status).length;
    const alreadyImported = rows.filter(row => recorded.has(rowKey(row))).length;
    const old = saved.get(account.accountName);
    return {
      ...account, alreadyImported, matchedTrades: count('matched'),
      alreadyInRR: alreadyImported + count('matched'), newTrades: count('new'), needsReview: count('review'),
      displayName: old?.display_name || account.accountName, currencyCode: old?.currency_code || 'USD',
      isEval: old ? !!old.is_eval : /eval|combine/i.test(account.accountName),
      matchAccount: matchAccountFor(account.accountName) || '',
    };
  });

  // Only the trades named by an uncertain match are described to the client.
  const candidates: Record<string, object> = {};
  for (const match of matches) {
    if (match.status !== 'review') continue;
    for (const id of match.existingTradeIds) {
      const trade = trades.get(id);
      if (trade) candidates[id] = {
        account: trade.account, ticker: trade.ticker, enterTime: trade.enter_time, exitTime: trade.exit_time,
        enterPrice: trade.enter_price, exitPrice: trade.exit_price, quantity: trade.quantity, netPL: trade.manual_pl,
      };
    }
  }
  const rowByNumber = new Map(file.rows.map(row => [row.sourceRow, row]));
  return {
    ...report, accounts, candidates,
    matches: matches.map(match => ({ ...match, rows: match.status === 'review'
      ? match.sourceRows.map(number => rowByNumber.get(number)!) : undefined })),
  };
}

export function importTradeZella(db: Db, userId: string, input: {
  rows: unknown; timeZone?: unknown; accounts?: unknown; selectedAccounts?: unknown; decisions?: unknown;
}) {
  const file = readFile(input.rows, input.timeZone);
  const settings = new Map((readAccountSettings(input.accounts) || []).map(item => [item.sourceAccountName, item]));
  const selected = Array.isArray(input.selectedAccounts)
    ? [...new Set(input.selectedAccounts.filter((name): name is string => typeof name === 'string'))] : [];
  if (!selected.length || selected.some(name => !settings.has(name))) {
    throw new TradeZellaInputError('Select at least one account and provide its account settings.');
  }
  if (file.needsTimeZone) throw new TradeZellaInputError('Choose the time zone of the times in this file.');
  const rows = file.rows.filter(row => selected.includes(row.sourceAccount));
  if (!rows.length) throw new TradeZellaInputError('No valid trades found for the selected accounts.');
  const targets = selected.map(name => settings.get(name)!.matchAccount).filter(Boolean);
  if (new Set(targets).size !== targets.length) throw new TradeZellaInputError('Two selected TradeZella accounts cannot be matched against the same RR account.');
  const decisions = readDecisions(input.decisions);

  return db.transaction(() => {
    const { recorded, matches, trades } = matchFile(db, userId, rows, selected, name => settings.get(name)!.matchAccount);
    const rowByNumber = new Map(rows.map(row => [row.sourceRow, row]));
    const upsertAccount = db.prepare(
      `INSERT INTO tradezella_accounts (id, user_id, source_account_name, display_name, currency_code, is_eval, match_account)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, source_account_name) DO UPDATE SET
         display_name = excluded.display_name, currency_code = excluded.currency_code, is_eval = excluded.is_eval, match_account = excluded.match_account`,
    );
    const insertTrade = db.prepare(
      `INSERT INTO trades (id, user_id, ticker, enter_time, exit_time, enter_price, exit_price,
        quantity, manual_pl, gross_pl, fees, commissions, currency_code, is_eval, account,
        tradovate_source, created_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'tradezella', ?)`,
    );
    const insertMapping = db.prepare(
      `INSERT OR IGNORE INTO tradezella_imported_trades
       (id, user_id, source_account_name, source_fingerprint, source_row, trade_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const counts = { imported: 0, linked: 0, needsReview: 0, skipped: 0 };
    const link = (row: TradeZellaRow, tradeIds: string[]) => {
      for (const id of tradeIds) insertMapping.run(generateId(), userId, row.sourceAccount, row.sourceFingerprint, row.sourceRow, id);
      counts.linked += 1;
    };
    const add = (row: TradeZellaRow) => {
      const account = settings.get(row.sourceAccount)!;
      const id = generateId();
      insertTrade.run(id, userId, row.ticker, row.enterTime, row.exitTime, row.enterPrice, row.exitPrice, row.quantity,
        row.manualPL, row.grossPL, row.fees, row.commissions, account.currencyCode, account.isEval ? 1 : 0,
        account.displayName, new Date().toISOString());
      insertMapping.run(generateId(), userId, row.sourceAccount, row.sourceFingerprint, row.sourceRow, id);
      counts.imported += 1;
    };
    for (const name of selected) {
      const account = settings.get(name)!;
      upsertAccount.run(generateId(), userId, name, account.displayName, account.currencyCode, account.isEval ? 1 : 0, account.matchAccount);
    }
    for (const match of matches) {
      for (const number of match.sourceRows) {
        const row = rowByNumber.get(number)!;
        if (match.status === 'matched') link(row, match.existingTradeIds);
        else if (match.status === 'new') add(row);
        else {
          const decision = decisions.get(number);
          if (!decision) counts.needsReview += 1;
          else if (decision.action === 'skip') counts.skipped += 1;
          else if (decision.action === 'add') add(row);
          else {
            if (decision.tradeIds.some(id => !match.existingTradeIds.includes(id) || !trades.has(id))) {
              throw new TradeZellaInputError('A trade you chose to link has changed. Scan the file again.');
            }
            link(row, decision.tradeIds);
          }
        }
      }
    }
    joinMovedTradeZella(db, userId);
    return { ...counts, alreadyImported: recorded.size, unreadable: file.skipped.length, selectedAccounts: selected };
  })();
}
