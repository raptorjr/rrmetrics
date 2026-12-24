import type { Db } from '../db/connection';
import { generateId } from '../utils/id';
import { contractRoot, matchTradeZellaRows, type ExistingTrade, type MatchResult, type TradeZellaRow } from './TradeZellaImport';

// TradeZella is a one-time move into RR. Its history can join the account the
// owner keeps using. The account's saved destination is the only thing that
// changes for trades only TradeZella has, so separating it again is exact.
// Where the provider has the same trade, the provider's trade stays and takes
// over the notes, tags, pictures and rule checks.

export class TradeZellaMoveError extends Error {}
export interface MoveTarget { key: string; provider: string; name: string; currencyCode: string }
type TargetRow = MoveTarget & { where: string; params: unknown[] };
export type MoveDecision = { action: 'keep' } | { action: 'link'; tradeIds: string[] };
type StoredTrade = ExistingTrade & { comments: string; image_attachments: string; screenshot: string | null };

const parse = <T>(value: unknown, fallback: T): T => { try { return JSON.parse(String(value)) ?? fallback; } catch { return fallback; } };

/** Every provider account the owner can move history into, under the key the account selector uses. */
function targetRows(db: Db, userId: string): TargetRow[] {
  const result: TargetRow[] = [];
  const connections = db.prepare(`SELECT bc.id, pc.account_settings, pc.selected_accounts
    FROM broker_connections bc JOIN projectx_connections pc ON pc.broker_connection_id = bc.id
    WHERE bc.owner = ? AND bc.broker = 'projectx'`).all(userId) as Array<{ id: string; account_settings: string | null; selected_accounts: string | null }>;
  for (const connection of connections) {
    const settings = parse<Record<string, any>>(connection.account_settings, {});
    const legs = db.prepare('SELECT DISTINCT account_id FROM projectx_trade_legs WHERE broker_connection_id = ?').pluck().all(connection.id) as number[];
    for (const id of new Set([...Object.keys(settings), ...parse<number[]>(connection.selected_accounts, []).map(String), ...legs.map(String)])) {
      const where = "broker_connection_id = ? AND projectx_source = 'projectx' AND substr(projectx_trade_id, 1, ?) = ?";
      const prefix = `px:${connection.id}:px:${id}:`;
      const params = [connection.id, prefix.length, prefix];
      const setting = settings[id] || {};
      const stored = db.prepare(`SELECT account FROM trades WHERE user_id = ? AND ${where} LIMIT 1`).pluck().get(userId, ...params) as string | undefined;
      result.push({ key: `projectx::${connection.id}::${id}`, provider: 'projectx', where, params,
        name: setting.displayName?.trim() || setting.accountName || stored || `Topstep account ${id}`,
        currencyCode: String(setting.currencyCode || 'USD').toUpperCase() });
    }
  }
  for (const name of db.prepare('SELECT source_name FROM topstep_csv_journals WHERE user_id = ? AND connection_id IS NULL').pluck().all(userId) as string[]) {
    result.push({ key: `topstep-csv::${name}`, provider: 'projectx', name, currencyCode: 'USD',
      where: "projectx_source = 'topstep-csv' AND account = ?", params: [name] });
  }
  for (const account of db.prepare('SELECT id, name, provider_key, currency_code FROM csv_generic_accounts WHERE user_id = ?').all(userId) as Array<{ id: string; name: string; provider_key: string; currency_code: string }>) {
    const prefix = `gcsv:${account.id}:`;
    result.push({ key: `generic-csv::${account.id}`, provider: account.provider_key === 'generic' ? 'generic-csv' : account.provider_key,
      name: account.name, currencyCode: account.currency_code,
      where: "tradovate_source = 'generic-csv' AND substr(id, 1, ?) = ?", params: [prefix.length, prefix] });
  }
  for (const row of db.prepare(`SELECT t.broker_connection_id AS id, t.account, bc.broker, MAX(t.currency_code) AS currency
    FROM trades t JOIN broker_connections bc ON bc.id = t.broker_connection_id
    WHERE t.user_id = ? AND bc.owner = ? AND (t.projectx_source IS NULL OR t.projectx_source != 'projectx') AND t.account IS NOT NULL AND t.account != ''
    GROUP BY t.broker_connection_id, t.account, bc.broker`).all(userId, userId) as Array<{ id: string; account: string; broker: string; currency: string }>) {
    result.push({ key: `broker::${row.id}::${row.account}`, provider: row.broker, name: row.account, currencyCode: row.currency,
      where: "broker_connection_id = ? AND account = ? AND (projectx_source IS NULL OR projectx_source != 'projectx')", params: [row.id, row.account] });
  }
  return result;
}
const shown = ({ key, provider, name, currencyCode }: TargetRow): MoveTarget => ({ key, provider, name, currencyCode });
export const listMoveTargets = (db: Db, userId: string) => targetRows(db, userId).map(shown).sort((a, b) => a.name.localeCompare(b.name));

function resolveTarget(db: Db, userId: string, key: string, targets: TargetRow[]) {
  const found = targets.find(target => target.key === key);
  if (found || !key.startsWith('topstep-csv::')) return found;
  // A file-only Topstep account keeps its identity when it is connected later.
  const linked = db.prepare('SELECT connection_id, account_id FROM topstep_csv_journals WHERE user_id = ? AND source_name = ? AND connection_id IS NOT NULL')
    .get(userId, key.slice('topstep-csv::'.length)) as { connection_id: string; account_id: number } | undefined;
  return linked && targets.find(target => target.key === `projectx::${linked.connection_id}::${linked.account_id}`);
}

function movedRows(db: Db, userId: string) {
  const rows = db.prepare('SELECT source_account_name AS source, moved_to AS movedTo FROM tradezella_accounts WHERE user_id = ? AND moved_to IS NOT NULL')
    .all(userId) as Array<{ source: string; movedTo: string }>;
  if (!rows.length) return [];
  const targets = targetRows(db, userId);
  // An account whose destination was deleted simply shows up as TradeZella again.
  return rows.flatMap(row => { const target = resolveTarget(db, userId, row.movedTo, targets); return target ? [{ source: row.source, target }] : []; });
}

/** Destination of each moved TradeZella trade, for showing it in the provider's account. */
export function movedTradeTargets(db: Db, userId: string): Map<string, MoveTarget & { isEval: boolean | null }> {
  const result = new Map<string, MoveTarget & { isEval: boolean | null }>();
  for (const { source, target } of movedRows(db, userId)) {
    // One account is evaluation or not as a whole, so statistics never split it.
    const flag = db.prepare(`SELECT is_eval FROM trades WHERE user_id = ? AND tradovate_source != 'tradezella' AND ${target.where} ORDER BY exit_time DESC LIMIT 1`)
      .pluck().get(userId, ...target.params) as number | undefined;
    const destination = { ...shown(target), isEval: flag == null ? null : !!flag };
    for (const trade of sourceTrades(db, userId, source)) result.set(trade.id, destination);
  }
  return result;
}
export function movedAccounts(db: Db, userId: string) {
  return new Map(movedRows(db, userId).map(({ source, target }) => [source, {
    ...shown(target), uncertain: plan(db, userId, source, target).matches.filter(match => match.status === 'review').reduce((sum, match) => sum + match.sourceRows.length, 0),
  }]));
}

const FIELDS = 'id, ticker, enter_time, exit_time, enter_price, exit_price, quantity, manual_pl, gross_pl, fees, commissions, account, comments, image_attachments, screenshot';
function sourceTrades(db: Db, userId: string, source: string, openOnly = false): StoredTrade[] {
  return db.prepare(`SELECT ${FIELDS} FROM trades t WHERE user_id = ? AND tradovate_source = 'tradezella'
    AND EXISTS (SELECT 1 FROM tradezella_imported_trades m WHERE m.trade_id = t.id AND m.user_id = t.user_id AND m.source_account_name = ?)
    ${openOnly ? 'AND NOT EXISTS (SELECT 1 FROM tradezella_kept_trades k WHERE k.trade_id = t.id)' : ''}
    ORDER BY enter_time, id`).all(userId, source) as StoredTrade[];
}

const TOLERANCE = 2000;
type Span = { root: string; from: number; to: number };
const span = (trade: ExistingTrade): Span => ({ root: contractRoot(trade.ticker), from: Date.parse(trade.enter_time) - TOLERANCE, to: Date.parse(trade.exit_time) + TOLERANCE });

/**
 * Matching rules only relate trades of one instrument that touch in time, so
 * each such cluster can be matched on its own. The result is the same and a
 * long history stays fast.
 */
function clusters(mine: StoredTrade[], theirs: StoredTrade[]) {
  const all = [...mine.map(trade => ({ trade, own: true, ...span(trade) })), ...theirs.map(trade => ({ trade, own: false, ...span(trade) }))]
    .sort((a, b) => a.root < b.root ? -1 : a.root > b.root ? 1 : a.from - b.from);
  const result: Array<{ mine: StoredTrade[]; theirs: StoredTrade[] }> = [];
  let root = '', end = -Infinity;
  for (const item of all) {
    if (item.root !== root || item.from > end) { result.push({ mine: [], theirs: [] }); root = item.root; end = -Infinity; }
    end = Math.max(end, item.to);
    result[result.length - 1][item.own ? 'mine' : 'theirs'].push(item.trade);
  }
  return result.filter(cluster => cluster.mine.length && cluster.theirs.length);
}

function plan(db: Db, userId: string, source: string, target: TargetRow) {
  const mine = sourceTrades(db, userId, source, true);
  const theirs = mine.length ? db.prepare(`SELECT ${FIELDS} FROM trades t WHERE user_id = ? AND tradovate_source != 'tradezella' AND ${target.where}
    AND NOT EXISTS (SELECT 1 FROM tradezella_imported_trades m WHERE m.trade_id = t.id)`).all(userId, ...target.params) as StoredTrade[] : [];
  const numbers = new Map(mine.map((trade, index) => [trade.id, index]));
  const matches: MatchResult[] = [];
  for (const cluster of clusters(mine, theirs)) {
    const rows: TradeZellaRow[] = cluster.mine.map(trade => ({
      sourceRow: numbers.get(trade.id)!, sourceAccount: source, ticker: contractRoot(trade.ticker), enterTime: trade.enter_time, exitTime: trade.exit_time,
      enterPrice: trade.enter_price, exitPrice: trade.exit_price, quantity: trade.quantity, manualPL: trade.manual_pl, grossPL: trade.gross_pl ?? null,
      fees: trade.fees ?? 0, commissions: trade.commissions ?? 0, sourceFingerprint: trade.id,
    }));
    matches.push(...matchTradeZellaRows(rows, cluster.theirs.map(trade => ({ ...trade, ticker: contractRoot(trade.ticker) }))));
  }
  return { mine, theirs: new Map(theirs.map(trade => [trade.id, trade])), matches: matches.filter(match => match.status !== 'new') };
}

/** The provider's trade stays; everything the owner added to the TradeZella copy moves to it. */
function merge(db: Db, userId: string, mine: StoredTrade[], targetIds: string[]) {
  for (const old of mine) {
    const targets = targetIds.map(id => db.prepare(`SELECT ${FIELDS} FROM trades WHERE id = ? AND user_id = ?`).get(id, userId) as StoredTrade)
      .sort((a, b) => Date.parse(a.enter_time) - Date.parse(b.enter_time));
    const first = targets[0];
    const note = old.comments?.trim() && !(first.comments || '').includes(old.comments.trim())
      ? [first.comments, old.comments].filter(text => text?.trim()).join('\n\n') : first.comments;
    const images = [...new Set([...parse<string[]>(first.image_attachments, []), ...parse<string[]>(old.image_attachments, []),
      ...(old.screenshot && first.screenshot && old.screenshot !== first.screenshot ? [old.screenshot] : [])])];
    db.prepare('UPDATE trades SET comments = ?, image_attachments = ?, screenshot = ? WHERE id = ? AND user_id = ?')
      .run(note, JSON.stringify(images), first.screenshot || old.screenshot, first.id, userId);
    const mappings = db.prepare('SELECT source_account_name, source_fingerprint, source_row FROM tradezella_imported_trades WHERE trade_id = ? AND user_id = ?')
      .all(old.id, userId) as Array<{ source_account_name: string; source_fingerprint: string; source_row: number | null }>;
    for (const trade of targets) {
      db.prepare('INSERT OR IGNORE INTO trade_tags (trade_id, tag_id) SELECT ?, tag_id FROM trade_tags WHERE trade_id = ?').run(trade.id, old.id);
      for (const check of db.prepare('SELECT rule_id, followed FROM trade_rule_checks WHERE trade_id = ? AND user_id = ?').all(old.id, userId) as Array<{ rule_id: string; followed: number }>) {
        db.prepare('INSERT OR IGNORE INTO trade_rule_checks (id, user_id, trade_id, rule_id, followed) VALUES (?, ?, ?, ?, ?)')
          .run(generateId(), userId, trade.id, check.rule_id, check.followed);
      }
      // The same TradeZella file stays recognised.
      for (const row of mappings) db.prepare(`INSERT OR IGNORE INTO tradezella_imported_trades
        (id, user_id, source_account_name, source_fingerprint, source_row, trade_id) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(generateId(), userId, row.source_account_name, row.source_fingerprint, row.source_row, trade.id);
    }
    db.prepare("DELETE FROM trades WHERE id = ? AND user_id = ? AND tradovate_source = 'tradezella'").run(old.id, userId);
  }
}

function find(db: Db, userId: string, source: unknown, key: unknown) {
  const account = db.prepare('SELECT source_account_name AS source, currency_code AS currency, moved_to AS movedTo FROM tradezella_accounts WHERE user_id = ? AND source_account_name = ?')
    .get(userId, String(source ?? '')) as { source: string; currency: string; movedTo: string | null } | undefined;
  if (!account) throw new TradeZellaMoveError('TradeZella account not found.');
  const target = resolveTarget(db, userId, String(key ?? ''), targetRows(db, userId));
  if (!target) throw new TradeZellaMoveError('Choose the account to move this history to.');
  const current = account.movedTo && resolveTarget(db, userId, account.movedTo, targetRows(db, userId));
  if (current && current.key !== target.key) throw new TradeZellaMoveError(`This account is already part of ${current.name}. Separate it first.`);
  return { account, target };
}

export function previewMove(db: Db, userId: string, input: { sourceAccountName?: unknown; target?: unknown }) {
  const { account, target } = find(db, userId, input.sourceAccountName, input.target);
  const { mine, theirs, matches } = plan(db, userId, account.source, target);
  const total = sourceTrades(db, userId, account.source).length;
  const rows = (status: MatchResult['status']) => matches.filter(match => match.status === status).reduce((sum, match) => sum + match.sourceRows.length, 0);
  const candidates: Record<string, object> = {};
  const reviews = matches.filter(match => match.status === 'review').flatMap(match => {
    for (const id of match.existingTradeIds) {
      const trade = theirs.get(id)!;
      candidates[id] = { account: target.name, ticker: trade.ticker, enterTime: trade.enter_time, exitTime: trade.exit_time,
        enterPrice: trade.enter_price, exitPrice: trade.exit_price, quantity: trade.quantity, netPL: trade.manual_pl };
    }
    return match.sourceRows.map(number => {
      const trade = mine[number];
      return { row: { key: trade.id, sourceAccount: account.source, ticker: trade.ticker, enterTime: trade.enter_time, exitTime: trade.exit_time,
        enterPrice: trade.enter_price, exitPrice: trade.exit_price, quantity: trade.quantity, manualPL: trade.manual_pl },
        match: { existingTradeIds: match.existingTradeIds, reason: match.reason } };
    });
  });
  return { sourceAccountName: account.source, target: shown(target), total, matched: rows('matched'), uncertain: rows('review'),
    historyOnly: total - rows('matched') - rows('review'), currencyDiffers: account.currency !== target.currencyCode ? account.currency : null, reviews, candidates };
}

export function moveTradeZella(db: Db, userId: string, input: { sourceAccountName?: unknown; target?: unknown; decisions?: unknown }) {
  return db.transaction(() => {
    const { account, target } = find(db, userId, input.sourceAccountName, input.target);
    const { mine, matches } = plan(db, userId, account.source, target);
    const decisions = (input.decisions ?? {}) as Record<string, MoveDecision>;
    if (typeof decisions !== 'object' || Array.isArray(decisions)) throw new TradeZellaMoveError('The choices for uncertain trades are not valid.');
    const counts = { matched: 0, kept: 0, uncertain: 0 };
    const used = new Set<string>();
    for (const match of matches) {
      const trades = match.sourceRows.map(number => mine[number]);
      if (match.status === 'matched') { merge(db, userId, trades, match.existingTradeIds); counts.matched += trades.length; continue; }
      for (const trade of trades) {
        const decision = decisions[trade.id];
        if (!decision) { counts.uncertain += 1; continue; }
        used.add(trade.id);
        if (decision.action === 'keep') {
          db.prepare('INSERT OR IGNORE INTO tradezella_kept_trades (trade_id) VALUES (?)').run(trade.id);
          counts.kept += 1;
        } else if (decision.action === 'link' && Array.isArray(decision.tradeIds) && decision.tradeIds.length
          && decision.tradeIds.every(id => match.existingTradeIds.includes(id))) {
          merge(db, userId, [trade], [...new Set(decision.tradeIds)]);
          counts.matched += 1;
        } else throw new TradeZellaMoveError('The choices for uncertain trades are not valid.');
      }
    }
    if (Object.keys(decisions).some(id => !used.has(id))) throw new TradeZellaMoveError('The trades have changed since the preview. Open the review again. Nothing was moved.');
    db.prepare('UPDATE tradezella_accounts SET moved_to = ? WHERE user_id = ? AND source_account_name = ?').run(target.key, userId, account.source);
    return { ...counts, target: shown(target) };
  })();
}

/** Undo the move for trades only TradeZella has. Trades already replaced by the provider's stay with the provider. */
export function separateTradeZella(db: Db, userId: string, input: { sourceAccountName?: unknown }) {
  return db.transaction(() => {
    const source = String(input.sourceAccountName ?? '');
    if (!db.prepare('UPDATE tradezella_accounts SET moved_to = NULL WHERE user_id = ? AND source_account_name = ?').run(userId, source).changes) throw new TradeZellaMoveError('TradeZella account not found.');
    const trades = sourceTrades(db, userId, source);
    const own = db.prepare('SELECT display_name, is_eval FROM tradezella_accounts WHERE user_id = ? AND source_account_name = ?').get(userId, source) as { display_name: string; is_eval: number };
    for (const trade of trades) {
      db.prepare('DELETE FROM tradezella_kept_trades WHERE trade_id = ?').run(trade.id);
      // Editing a moved trade saves the provider's account name and evaluation setting with it.
      db.prepare('UPDATE trades SET account = ?, is_eval = ? WHERE id = ? AND user_id = ?').run(own.display_name, own.is_eval, trade.id, userId);
    }
    return { trades: trades.length };
  })();
}

/**
 * After a provider sync or import: trades that also exist in moved TradeZella
 * history become one again. Never fails the sync itself; it is repeated by the
 * next one.
 */
export function joinMovedTradeZella(db: Db, userId: string) {
  let joined = 0;
  try {
    db.transaction(() => {
      for (const { source, target } of movedRows(db, userId)) {
        const { mine, matches } = plan(db, userId, source, target);
        for (const match of matches) if (match.status === 'matched') {
          merge(db, userId, match.sourceRows.map(number => mine[number]), match.existingTradeIds);
          joined += match.sourceRows.length;
        }
      }
    })();
  } catch (error) { console.error('Joining moved TradeZella history failed:', error); return 0; }
  return joined;
}
