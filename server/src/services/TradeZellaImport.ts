const { dateParser } = require('../../../client/utils/genericCsvPreview.js') as {
  dateParser: (settings: { zone: string; dateFormat?: string }) => (value: string) => string;
};

export interface TradeZellaRow {
  sourceRow: number;
  sourceAccount: string;
  ticker: string;
  enterTime: string;
  exitTime: string;
  enterPrice: number;
  exitPrice: number;
  quantity: number;
  manualPL: number | null;
  grossPL: number | null;
  fees: number;
  commissions: number;
  sourceFingerprint: string;
  legacyFingerprint?: string;
}

export interface ExistingTrade {
  id: string;
  ticker: string;
  enter_time: string;
  exit_time: string;
  enter_price: number;
  exit_price: number;
  quantity: number;
  manual_pl: number | null;
  gross_pl?: number | null;
  fees?: number;
  commissions?: number;
  account?: string | null;
}

export interface MatchResult {
  status: 'matched' | 'new' | 'review';
  sourceRows: number[];
  existingTradeIds: string[];
  reason: string;
}

const legacyNum = (value: unknown): number | null => {
  if (value == null || String(value).trim() === '') return null;
  const parsed = Number(String(value).replace(/[$,]/g, '').trim());
  return Number.isFinite(parsed) ? parsed : null;
};
/** Also reads accounting negatives such as ($12.50). */
const num = (value: unknown): number | null => {
  const text = String(value ?? '').trim();
  const negative = text.match(/^\((.*)\)$/);
  const parsed = legacyNum(negative ? negative[1] : text);
  return negative && parsed != null ? -Math.abs(parsed) : parsed;
};
const BLANK = /^(?:|-|--|—|n\/a)$/i;
/** Instrument without its contract month, so MESZ6 and MES are the same market. */
export const contractRoot = (value: unknown) => String(value || '').trim().toUpperCase().replace(/[FGHJKMNQUVXZ]\d{1,2}$/, '');
const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;
const epoch = (value: string) => new Date(value).getTime() / 1000;

// Offsets for the abbreviations a TradeZella export can carry. CST, IST and
// similar names mean different zones in different countries, so rows using them
// need the owner's chosen zone instead of a guess.
const ZONE_OFFSETS: Record<string, string> = {
  UTC: 'Z', GMT: 'Z', Z: 'Z', WET: 'Z', WEST: '+01:00', BST: '+01:00', CET: '+01:00', CEST: '+02:00',
  EET: '+02:00', EEST: '+03:00', EST: '-05:00', EDT: '-04:00', CDT: '-05:00', MST: '-07:00', MDT: '-06:00',
  PST: '-08:00', PDT: '-07:00', AKST: '-09:00', AKDT: '-08:00', HST: '-10:00', JST: '+09:00', KST: '+09:00',
  SGT: '+08:00', HKT: '+08:00', AEST: '+10:00', AEDT: '+11:00', NZST: '+12:00', NZDT: '+13:00',
};
const TIME = /^(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)\s*(.*)$/i;
class NeedsTimeZone extends Error {}

/** The original importer's reading: only CET/CEST, and CET when the file names no zone. */
function legacyTimestamp(dateValue: unknown, timeValue: unknown): string | null {
  const date = String(dateValue || '').trim();
  const match = String(timeValue || '').trim().match(/^(\d{1,2}:\d{2}:\d{2})(?:\s+(CET|CEST))?$/i);
  if (!date || !match) return null;
  const [hour, minute, second] = match[1].split(':').map(Number);
  const [year, month, day] = date.split('-').map(Number);
  if (![year, month, day, hour, minute, second].every(Number.isFinite)) return null;
  const offset = (match[2] || 'CET').toUpperCase() === 'CEST' ? 120 : 60;
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second) - offset * 60_000).toISOString();
}

function readTimestamp(dateValue: unknown, timeValue: unknown, parse: ((text: string) => string) | null): string {
  const date = String(dateValue ?? '').trim();
  const match = String(timeValue ?? '').trim().match(TIME);
  if (!date || !match) throw Error('is missing or not a time RR can read');
  const zone = match[2].trim().replace(/^(?:UTC|GMT)\s*(?=[+-])/i, '');
  const numeric = zone.match(/^([+-])(\d{1,2})(?::?(\d{2}))?$/);
  const offset = numeric ? `${numeric[1]}${numeric[2].padStart(2, '0')}:${numeric[3] || '00'}` : ZONE_OFFSETS[zone.toUpperCase()];
  if (zone && !offset && !/^[A-Z]{2,5}$/i.test(zone)) throw Error('is missing or not a time RR can read');
  if (!offset && !parse) throw new NeedsTimeZone();
  return (offset ? offsetParser : parse!)(`${date} ${match[1]}${offset || ''}`);
}
const offsetParser = dateParser({ zone: '' });

export function parseTradeZellaTimestamp(dateValue: unknown, timeValue: unknown, timeZone = ''): string | null {
  try { return readTimestamp(dateValue, timeValue, timeZone ? dateParser({ zone: timeZone }) : null); } catch { return null; }
}

export interface TradeZellaFile {
  rows: TradeZellaRow[];
  skipped: Array<{ sourceRow: number; sourceAccount: string; reason: string }>;
  /** Rows whose time zone the file does not say; nothing is imported until the owner chooses it. */
  needsTimeZone: number;
  /** Rows without a fee or commission value, saved as 0. */
  missingCosts: number;
}

export function readTradeZellaFile(rows: Array<Record<string, unknown>>, timeZone = ''): TradeZellaFile {
  const result: TradeZellaFile = { rows: [], skipped: [], needsTimeZone: 0, missingCosts: 0 };
  const parse = timeZone ? dateParser({ zone: timeZone }) : null;
  const occurrences = new Map<string, number>();
  const legacyOccurrences = new Map<string, number>();
  const fingerprint = (seen: Map<string, number>, account: string, parts: unknown[]) => {
    const base = parts.join('|');
    // Identical fills can legitimately appear more than once in an export.
    // Preserve each occurrence while keeping the fingerprint stable on re-export.
    const count = (seen.get(account + '|' + base) || 0) + 1;
    seen.set(account + '|' + base, count);
    return base + '#' + count;
  };
  rows.forEach((row, index) => {
    const sourceRow = index + 2;
    const sourceAccount = String(row['Account Name'] || '').trim();
    const problems: string[] = [];
    let zoneNeeded = false;
    const required = (key: string) => {
      const value = num(row[key]);
      if (value == null) problems.push(`${key} is missing or not a number`);
      return value;
    };
    const amount = (key: string) => {
      const value = num(row[key]);
      if (value == null && !BLANK.test(String(row[key] ?? '').trim())) problems.push(`${key} is not a number`);
      return value;
    };
    const time = (name: 'Open' | 'Close') => {
      try { return readTimestamp(row[name + ' Date'], row[name + ' Time'], parse); } catch (error) {
        if (error instanceof NeedsTimeZone) zoneNeeded = true;
        else {
          const text = (error as Error).message;
          problems.push(text.startsWith('is ') ? `${name} time ${text}` : `${name} time: ${text}`);
        }
        return '';
      }
    };
    if (!sourceAccount) problems.push('Account Name is missing');
    const symbol = contractRoot(row.Instrument || row.Symbol);
    if (!symbol) problems.push('Instrument is missing');
    const side = String(row.Side || '').toLowerCase().trim();
    if (!['long', 'short'].includes(side)) problems.push('Side is not long or short');
    const quantity = required('Quantity');
    if (quantity != null && quantity <= 0) problems.push('Quantity is not above 0');
    const enterPrice = required('Entry Price');
    const exitPrice = required('Exit Price');
    const enterTime = time('Open');
    const exitTime = time('Close');
    const manualPL = amount('Net P&L');
    const grossPL = amount('Gross P&L');
    const fees = amount('Fee');
    const commissions = amount('Commission');
    if (problems.length) { result.skipped.push({ sourceRow, sourceAccount, reason: problems.join('. ') }); return; }
    if (zoneNeeded) { result.needsTimeZone += 1; return; }
    if (fees == null || commissions == null) result.missingCosts += 1;
    const signedQuantity = side === 'short' ? -quantity! : quantity!;
    const parts = (open: string, close: string, net: number | null) => [
      symbol, open, close, enterPrice!.toFixed(6), exitPrice!.toFixed(6), signedQuantity.toFixed(6),
      net == null ? '' : net.toFixed(2),
    ];
    const sourceFingerprint = fingerprint(occurrences, sourceAccount, parts(enterTime, exitTime, manualPL));
    // A row imported before time zones could be chosen was stored under the
    // original reading. Keep that name so it is still recognised.
    const oldOpen = legacyTimestamp(row['Open Date'], row['Open Time']);
    const oldClose = legacyTimestamp(row['Close Date'], row['Close Time']);
    const legacyFingerprint = oldOpen && oldClose
      ? fingerprint(legacyOccurrences, sourceAccount, parts(oldOpen, oldClose, legacyNum(row['Net P&L']))) : sourceFingerprint;
    result.rows.push({
      sourceRow, sourceAccount, ticker: symbol, enterTime, exitTime,
      enterPrice: enterPrice!, exitPrice: exitPrice!, quantity: signedQuantity,
      manualPL, grossPL, fees: fees || 0, commissions: commissions || 0,
      sourceFingerprint,
      ...(legacyFingerprint === sourceFingerprint ? {} : { legacyFingerprint }),
    });
  });
  return result;
}

export function parseTradeZellaRows(rows: Array<Record<string, unknown>>, timeZone = ''): TradeZellaRow[] {
  return readTradeZellaFile(rows, timeZone).rows;
}

export function summarizeTradeZellaAccounts(rows: TradeZellaRow[]) {
  const accounts = new Map<string, { accountName: string; tradeCount: number; firstTrade: string; lastTrade: string }>();
  for (const row of rows) {
    const item = accounts.get(row.sourceAccount);
    if (!item) accounts.set(row.sourceAccount, { accountName: row.sourceAccount, tradeCount: 1, firstTrade: row.enterTime, lastTrade: row.exitTime });
    else {
      item.tradeCount += 1;
      if (row.enterTime < item.firstTrade) item.firstTrade = row.enterTime;
      if (row.exitTime > item.lastTrade) item.lastTrade = row.exitTime;
    }
  }
  return [...accounts.values()].sort((a, b) => a.accountName.localeCompare(b.accountName));
}

function strongPositionMatch(source: TradeZellaRow, existing: ExistingTrade): boolean {
  return source.ticker === existing.ticker.toUpperCase()
    && Math.sign(source.quantity) === Math.sign(existing.quantity)
    && near(Math.abs(source.quantity), Math.abs(existing.quantity), 0.0001)
    && near(epoch(source.enterTime), epoch(existing.enter_time), 2)
    // ProjectX execution reconstruction can produce a different average exit
    // price/time from TradeZella. Require all financial totals to agree instead.
    && source.manualPL != null && existing.manual_pl != null
    && near(source.manualPL, existing.manual_pl, 0.03)
    && source.grossPL != null && existing.gross_pl != null
    && near(source.grossPL, existing.gross_pl, 0.03)
    && near(source.fees, existing.fees ?? 0, 0.03)
    && near(source.commissions, existing.commissions ?? 0, 0.03);
}

function exactMatch(source: TradeZellaRow, existing: ExistingTrade): boolean {
  return source.ticker === existing.ticker.toUpperCase()
    && Math.sign(source.quantity) === Math.sign(existing.quantity)
    && near(Math.abs(source.quantity), Math.abs(existing.quantity), 0.0001)
    && near(epoch(source.enterTime), epoch(existing.enter_time), 2)
    && near(epoch(source.exitTime), epoch(existing.exit_time), 2)
    && near(source.exitPrice, existing.exit_price, 0.01)
    // TradeZella and ProjectX can calculate different average entry prices from
    // the same fills. Exact timestamps, size, exit and net P&L are stronger evidence.
    && (near(source.enterPrice, existing.enter_price, 0.01)
      || (source.manualPL != null && existing.manual_pl != null && near(source.manualPL, existing.manual_pl, 0.03)))
    && (source.manualPL == null || existing.manual_pl == null || near(source.manualPL, existing.manual_pl, 0.03));
}

/** Conservative one-to-one and many-CSV-rows-to-one-position duplicate detection. */
export function matchTradeZellaRows(rows: TradeZellaRow[], existing: ExistingTrade[]): MatchResult[] {
  const available = new Set(existing.map((trade) => trade.id));
  const processed = new Set<number>();
  const results: MatchResult[] = [];
  const ordered = [...rows].sort((a, b) => epoch(a.exitTime) - epoch(b.exitTime));

  for (const source of ordered) {
    if (processed.has(source.sourceRow)) continue;
    const strongCandidates = existing.filter(trade => available.has(trade.id) && strongPositionMatch(source, trade));
    if (strongCandidates.length === 1) {
      available.delete(strongCandidates[0].id);
      processed.add(source.sourceRow);
      results.push({ status: 'matched', sourceRows: [source.sourceRow], existingTradeIds: [strongCandidates[0].id], reason: 'Entry time, quantity, gross/net P&L and trading costs match; exit execution details differ' });
      continue;
    }
    const directCandidates = existing.filter((trade) => available.has(trade.id) && exactMatch(source, trade));
    if (directCandidates.length === 1) {
      available.delete(directCandidates[0].id);
      processed.add(source.sourceRow);
      results.push({ status: 'matched', sourceRows: [source.sourceRow], existingTradeIds: [directCandidates[0].id], reason: 'Exact trade match' });
      continue;
    }
    if (directCandidates.length > 1 || strongCandidates.length > 1) {
      const ambiguousIds = directCandidates.length > 1
        ? directCandidates.map(trade => trade.id)
        : strongCandidates.map(trade => trade.id);
      processed.add(source.sourceRow);
      results.push({
        status: 'review',
        sourceRows: [source.sourceRow],
        existingTradeIds: ambiguousIds,
        reason: 'Multiple existing positions satisfy the automatic matching rules; manual review is required',
      });
      continue;
    }

    const candidates = existing.filter((trade) => available.has(trade.id)
      && trade.ticker.toUpperCase() === source.ticker
      && Math.sign(trade.quantity) === Math.sign(source.quantity)
      && near(epoch(trade.exit_time), epoch(source.exitTime), 2)
      && Math.abs(trade.quantity) >= Math.abs(source.quantity));
    const aggregateMatches: Array<{ trade: ExistingTrade; group: TradeZellaRow[] }> = [];

    for (const candidate of candidates) {
      const group = ordered.filter((row) => !processed.has(row.sourceRow)
        && row.sourceAccount === source.sourceAccount
        && row.ticker === source.ticker
        && Math.sign(row.quantity) === Math.sign(source.quantity)
        && near(epoch(row.exitTime), epoch(source.exitTime), 2));
      // Keep subset search bounded; unusually large clusters require manual review.
      if (group.length > 12) continue;
      const limit = Math.min(group.length, 6);
      const subsets: TradeZellaRow[][] = [];
      const visit = (start: number, selected: TradeZellaRow[]) => {
        if (selected.length >= 2) subsets.push(selected);
        if (selected.length === limit) return;
        for (let i = start; i < group.length; i += 1) visit(i + 1, [...selected, group[i]]);
      };
      visit(0, []);
      const found = subsets.find((subset) => {
        const qty = subset.reduce((sum, row) => sum + Math.abs(row.quantity), 0);
        const avgEntry = subset.reduce((sum, row) => sum + row.enterPrice * Math.abs(row.quantity), 0) / qty;
        const netValues = subset.map((row) => row.manualPL);
        const net = netValues.every((value) => value != null) ? netValues.reduce((sum, value) => sum + (value || 0), 0) : null;
        return near(qty, Math.abs(candidate.quantity), 0.0001)
          && near(avgEntry, candidate.enter_price, 0.01)
          && subset.every((row) => near(row.exitPrice, candidate.exit_price, 0.01))
          && (net == null || candidate.manual_pl == null || near(net, candidate.manual_pl, 0.03));
      });
      if (found) aggregateMatches.push({ trade: candidate, group: found });
    }

    if (aggregateMatches.length > 1) {
      const relatedIds = [...new Set(aggregateMatches.map(match => match.trade.id))];
      const sourceRows = [...new Set(aggregateMatches.flatMap(match => match.group.map(row => row.sourceRow)))];
      sourceRows.forEach(rowNumber => processed.add(rowNumber));
      results.push({ status: 'review', sourceRows, existingTradeIds: relatedIds, reason: 'Multiple RR positions satisfy the aggregated CSV-row match; manual review is required' });
      continue;
    }
    const matched = aggregateMatches[0];
    if (matched) {
      available.delete(matched.trade.id);
      matched.group.forEach((row) => processed.add(row.sourceRow));
      results.push({ status: 'matched', sourceRows: matched.group.map((row) => row.sourceRow), existingTradeIds: [matched.trade.id], reason: 'Aggregated position match' });
      continue;
    }

    // The reverse shape also occurs: TradeZella may export one consolidated
    // position while RR contains several partial-exit trades for that entry.
    const existingGroupCandidates = existing.filter((trade) => available.has(trade.id)
      && trade.ticker.toUpperCase() === source.ticker
      && Math.sign(trade.quantity) === Math.sign(source.quantity)
      && near(epoch(trade.enter_time), epoch(source.enterTime), 2)
      && epoch(trade.exit_time) >= epoch(source.enterTime) - 2
      && epoch(trade.exit_time) <= epoch(source.exitTime) + 2);
    let existingGroupMatch: ExistingTrade[] | undefined;
    const groupLimit = Math.min(existingGroupCandidates.length, 6);
    const existingSubsets: ExistingTrade[][] = [];
    const visitExisting = (start: number, selected: ExistingTrade[]) => {
      if (selected.length >= 2) existingSubsets.push(selected);
      if (selected.length === groupLimit) return;
      for (let i = start; i < existingGroupCandidates.length; i += 1) {
        visitExisting(i + 1, [...selected, existingGroupCandidates[i]]);
      }
    };
    if (groupLimit >= 2 && existingGroupCandidates.length <= 12) visitExisting(0, []);
    const validExistingGroups = existingSubsets.filter((subset) => {
      const qty = subset.reduce((sum, trade) => sum + Math.abs(trade.quantity), 0);
      const entry = subset.reduce((sum, trade) => sum + trade.enter_price * Math.abs(trade.quantity), 0) / qty;
      const exit = subset.reduce((sum, trade) => sum + trade.exit_price * Math.abs(trade.quantity), 0) / qty;
      const netValues = subset.map((trade) => trade.manual_pl);
      const net = netValues.every((value) => value != null)
        ? netValues.reduce((sum, value) => sum + (value || 0), 0)
        : null;
      const finalExit = Math.max(...subset.map((trade) => epoch(trade.exit_time)));
      return near(qty, Math.abs(source.quantity), 0.0001)
        && (near(entry, source.enterPrice, 0.01)
          || (source.manualPL != null && net != null && near(net, source.manualPL, 0.03)))
        && near(exit, source.exitPrice, 0.01)
        && near(finalExit, epoch(source.exitTime), 2)
        && (source.manualPL == null || net == null || near(net, source.manualPL, 0.03));
    });
    existingGroupMatch = validExistingGroups.length === 1 ? validExistingGroups[0] : undefined;

    // TradeZella can merge a sequence of RR position episodes into one
    // journal row (including a reversal). Its Side reflects the initial
    // direction, while Quantity can reflect the absolute final net exposure.
    // Match only when the first entry, final exit, absolute net size, and
    // every financial total reconcile.
    const episodeCandidates = existing.filter((trade) => available.has(trade.id)
      && trade.ticker.toUpperCase() === source.ticker
      && epoch(trade.enter_time) >= epoch(source.enterTime) - 2
      && epoch(trade.enter_time) <= epoch(source.exitTime) + 2
      && epoch(trade.exit_time) >= epoch(source.enterTime) - 2
      && epoch(trade.exit_time) <= epoch(source.exitTime) + 2);
    const episodeSubsets: ExistingTrade[][] = [];
    const episodeLimit = Math.min(episodeCandidates.length, 6);
    const visitEpisodes = (start: number, selected: ExistingTrade[]) => {
      if (selected.length >= 2) episodeSubsets.push(selected);
      if (selected.length === episodeLimit) return;
      for (let i = start; i < episodeCandidates.length; i += 1) {
        visitEpisodes(i + 1, [...selected, episodeCandidates[i]]);
      }
    };
    if (episodeCandidates.length <= 12 && episodeLimit >= 2) visitEpisodes(0, []);
    const validEpisodes = episodeSubsets.filter((subset) => {
      const firstEntry = Math.min(...subset.map((trade) => epoch(trade.enter_time)));
      const lastExit = Math.max(...subset.map((trade) => epoch(trade.exit_time)));
      const firstTrade = subset.find((trade) => near(epoch(trade.enter_time), firstEntry, 0.001));
      const lastTrade = subset.find((trade) => near(epoch(trade.exit_time), lastExit, 0.001));
      const signedNetQuantity = subset.reduce((sum, trade) => sum + trade.quantity, 0);
      const net = subset.every((trade) => trade.manual_pl != null)
        ? subset.reduce((sum, trade) => sum + (trade.manual_pl || 0), 0) : null;
      const gross = subset.every((trade) => trade.gross_pl != null)
        ? subset.reduce((sum, trade) => sum + (trade.gross_pl || 0), 0) : null;
      const fees = subset.reduce((sum, trade) => sum + (trade.fees || 0), 0);
      const commissions = subset.reduce((sum, trade) => sum + (trade.commissions || 0), 0);
      return !!firstTrade && !!lastTrade
        && near(firstEntry, epoch(source.enterTime), 2)
        && near(lastExit, epoch(source.exitTime), 2)
        && Math.sign(firstTrade.quantity) === Math.sign(source.quantity)
        && near(Math.abs(signedNetQuantity), Math.abs(source.quantity), 0.0001)
        && near(firstTrade.enter_price, source.enterPrice, 0.01)
        && near(lastTrade.exit_price, source.exitPrice, 0.01)
        && source.manualPL != null && net != null && near(net, source.manualPL, 0.03)
        && source.grossPL != null && gross != null && near(gross, source.grossPL, 0.03)
        && near(fees, source.fees, 0.03)
        && near(commissions, source.commissions, 0.03);
    });
    const episodeMatch = validEpisodes.length === 1 ? validEpisodes[0] : undefined;

    if (episodeMatch) {
      episodeMatch.forEach((trade) => available.delete(trade.id));
      processed.add(source.sourceRow);
      results.push({
        status: 'matched',
        sourceRows: [source.sourceRow],
        existingTradeIds: episodeMatch.map((trade) => trade.id),
        reason: 'Merged trading episode matches initial direction, first entry, final exit, absolute net size and all financial totals',
      });
    } else if (validEpisodes.length > 1) {
      processed.add(source.sourceRow);
      results.push({
        status: 'review',
        sourceRows: [source.sourceRow],
        existingTradeIds: [...new Set(validEpisodes.flatMap((subset) => subset.map((trade) => trade.id)))],
        reason: 'Multiple merged trading episodes have matching totals; automatic linking would be ambiguous',
      });
    } else if (validExistingGroups.length > 1) {
      processed.add(source.sourceRow);
      results.push({
        status: 'review',
        sourceRows: [source.sourceRow],
        existingTradeIds: [...new Set(validExistingGroups.flatMap((subset) => subset.map((trade) => trade.id)))],
        reason: 'Multiple groups of RR partial positions satisfy the consolidated trade; manual review is required',
      });
    } else if (existingGroupMatch) {
      existingGroupMatch.forEach((trade) => available.delete(trade.id));
      processed.add(source.sourceRow);
      results.push({
        status: 'matched',
        sourceRows: [source.sourceRow],
        existingTradeIds: existingGroupMatch.map((trade) => trade.id),
        reason: 'Consolidated trade matches multiple partial-exit positions',
      });
    } else if (candidates.length || existingGroupCandidates.length || episodeCandidates.length) {
      processed.add(source.sourceRow);
      const relatedIds = [...new Set([
        ...candidates.map((trade) => trade.id),
        ...existingGroupCandidates.map((trade) => trade.id),
        ...episodeCandidates.map((trade) => trade.id),
      ])];
      results.push({ status: 'review', sourceRows: [source.sourceRow], existingTradeIds: relatedIds, reason: 'Similar position found; signed direction, quantity or financial totals do not agree closely enough for automatic matching' });
    } else {
      processed.add(source.sourceRow);
      results.push({ status: 'new', sourceRows: [source.sourceRow], existingTradeIds: [], reason: 'No existing position match' });
    }
  }
  return results;
}

/**
 * Match against the explicitly selected RR account first. If a source row
 * appears new there, inspect other RR accounts separately and hold any
 * cross-account duplicate candidate for manual review rather than importing
 * another copy (important for umbrella exports such as Practice).
 */
// Cross-account checks must be stricter than same-account diagnostics. A shared
// instrument/side/exit timestamp is only a weak lead: different accounts can
// trade the same market at the same time. Preserve reviews for genuinely
// ambiguous exact, strong, aggregated, partial-exit, or merged-episode matches.
function isCredibleCrossAccountCandidate(match: MatchResult): boolean {
  return match.status === 'matched'
    || (match.status === 'review'
      && !match.reason.startsWith('Similar position found;'));
}

export function matchTradeZellaRowsAcrossAccounts(
  rows: TradeZellaRow[],
  existing: ExistingTrade[],
  targetAccount: string | null,
  crossAccountExisting: ExistingTrade[] = existing,
  otherSourceRows: TradeZellaRow[] = [],
): MatchResult[] {
  const primary = matchTradeZellaRows(
    rows,
    targetAccount ? existing.filter(trade => trade.account === targetAccount) : [],
  );
  const newRows = rows.filter(row =>
    primary.some(match => match.status === 'new' && match.sourceRows.includes(row.sourceRow))
  );
  if (!newRows.length) return primary;

  const possibleByRow = new Map<number, { ids: Set<string>; accounts: Set<string> }>();
  // TradeZella Practice exports can overlap the account-specific exports
  // from the same CSV. Compare each source account separately and hold overlaps
  // rather than importing two copies in one batch.
  const otherSourceAccounts = [...new Set(otherSourceRows
    .map(row => row.sourceAccount)
    .filter(account => account !== rows[0]?.sourceAccount))];
  for (const sourceAccount of otherSourceAccounts) {
    const sourceCandidates: ExistingTrade[] = otherSourceRows
      .filter(row => row.sourceAccount === sourceAccount)
      .map(row => ({
        id: `source-row:${row.sourceRow}`,
        ticker: row.ticker,
        enter_time: row.enterTime,
        exit_time: row.exitTime,
        enter_price: row.enterPrice,
        exit_price: row.exitPrice,
        quantity: row.quantity,
        manual_pl: row.manualPL,
        gross_pl: row.grossPL,
        fees: row.fees,
        commissions: row.commissions,
        account: sourceAccount,
      }));
    const sourceMatches = matchTradeZellaRows(newRows, sourceCandidates);
    for (const match of sourceMatches) {
      if (!isCredibleCrossAccountCandidate(match)) continue;
      for (const sourceRow of match.sourceRows) {
        const item = possibleByRow.get(sourceRow) || { ids: new Set<string>(), accounts: new Set<string>() };
        match.existingTradeIds.forEach(id => item.ids.add(id));
        item.accounts.add(`TradeZella account ${sourceAccount}`);
        possibleByRow.set(sourceRow, item);
      }
    }
  }

  const availableIds = new Set(existing.map(trade => trade.id));
  const alreadyLinkedInTarget = targetAccount
    ? crossAccountExisting.filter(trade => trade.account === targetAccount && !availableIds.has(trade.id))
    : [];
  if (alreadyLinkedInTarget.length) {
    const linkedMatches = matchTradeZellaRows(newRows, alreadyLinkedInTarget);
    for (const match of linkedMatches) {
      if (!isCredibleCrossAccountCandidate(match)) continue;
      for (const sourceRow of match.sourceRows) {
        const item = possibleByRow.get(sourceRow) || { ids: new Set<string>(), accounts: new Set<string>() };
        match.existingTradeIds.forEach(id => item.ids.add(id));
        item.accounts.add(`${targetAccount} (already linked to another source row)`);
        possibleByRow.set(sourceRow, item);
      }
    }
  }

  const otherAccounts = [...new Set(crossAccountExisting
    .map(trade => trade.account)
    .filter((account): account is string => !!account && account !== targetAccount))];

  for (const account of otherAccounts) {
    const crossMatches = matchTradeZellaRows(
      newRows,
      crossAccountExisting.filter(trade => trade.account === account),
    );
    for (const match of crossMatches) {
      if (!isCredibleCrossAccountCandidate(match)) continue;
      for (const sourceRow of match.sourceRows) {
        const item = possibleByRow.get(sourceRow) || { ids: new Set<string>(), accounts: new Set<string>() };
        match.existingTradeIds.forEach(id => item.ids.add(id));
        item.accounts.add(account);
        possibleByRow.set(sourceRow, item);
      }
    }
  }

  if (!possibleByRow.size) return primary;
  const result: MatchResult[] = [];
  for (const match of primary) {
    if (match.status !== 'new') {
      result.push(match);
      continue;
    }
    const remaining = match.sourceRows.filter(sourceRow => !possibleByRow.has(sourceRow));
    if (remaining.length) result.push({ ...match, sourceRows: remaining });
    for (const sourceRow of match.sourceRows) {
      const possible = possibleByRow.get(sourceRow);
      if (!possible) continue;
      result.push({
        status: 'review',
        sourceRows: [sourceRow],
        existingTradeIds: [...possible.ids],
        reason: `Possible duplicate in another RR account (${[...possible.accounts].join(', ')}); manual review is required`,
      });
    }
  }
  return result;
}

