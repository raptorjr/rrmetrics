import type { Db } from './connection';
import { randomUUID } from 'node:crypto';
import { createReplaySession, getReplaySession, propAccountHasPosition, propAccountTotals } from './replay-sessions';

// Simulated prop firm accounts (docs/VIRTUAL-PROP-ACCOUNTS.md). Firm rules
// are data, never hard-coded behaviour: built-in templates are immutable
// snapshots of a firm's published rules on a stated date, and edits create a
// new immutable version. A journey pins a full copy of the version it used.

type Json = Record<string, any>;
const record = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const money = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1e7 && Math.abs(x * 100 - Math.round(x * 100)) < 1e-6;
const positiveMoney = (x: unknown) => money(x) && (x as number) > 0;
const whole = (x: unknown, min = 0, max = 1e6) => Number.isSafeInteger(x) && (x as number) >= min && (x as number) <= max;
const clock = (x: unknown) => typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const text = (x: unknown, max: number) => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= max;
const cents = (x: number) => Math.round(x * 100);

export type PropXfaSize = { scaling: { from: number; minis: number }[]; payoutCaps: { standard: number; standardWithDll: number; consistency: number; consistencyWithDll: number };
  // Price of reactivating a lost XFA of this size; missing means no Back2Funded.
  back2FundedFee?: number | null };
export type PropXfaRules = { payoutMinimum: number; profitSplit: number; payoutPercent: number;
  standard: { winningDays: number; minDayProfit: number }; consistency: { tradingDays: number; bestDayPercent: number };
  // Most XFAs open at once in one journey, and days without a trade after
  // which an XFA closes. Missing means no limit.
  maxActive?: number | null; inactivityDays?: number | null;
  // Back2Funded: reactivations per lost XFA (missing means none) and the
  // discount when the journey has the Daily Loss Limit.
  back2FundedMax?: number | null; back2FundedDllDiscount?: number | null };
export type PropSize = {
  key: string; label: string; startingBalance: number; profitTarget: number; maxLossLimit: number;
  maxMinis: number; dailyLossLimit: number | null;
  fees: { price: number | null; reset: number | null; activation: number | null };
  xfa?: PropXfaSize;
};
export type PropRules = {
  format: 1; firm: string; product: string; checkedOn: string | null; sourceUrl: string | null;
  mllType: 'trailing_eod' | 'static'; consistencyPercent: number | null; minTradingDays: number;
  microsPerMini: number; timeZone: 'America/Chicago'; lastEntryTime: string; closeTime: string;
  priceModel: 'monthly' | 'one_time'; resetsAllowed: boolean; sizes: PropSize[];
  // Express Funded Account rules; a rule set without them has no XFA stage.
  xfa?: PropXfaRules;
};
export type PropRuleSet = { id: string; name: string; version: number; builtIn: boolean; rules: PropRules };

function validXfaRules(x: unknown): PropXfaRules | null {
  if (!record(x) || !positiveMoney(x.payoutMinimum) || !whole(x.profitSplit, 1, 100) || !whole(x.payoutPercent, 1, 100)
    || !record(x.standard) || !whole(x.standard.winningDays, 1, 100) || !money(x.standard.minDayProfit)
    || !record(x.consistency) || !whole(x.consistency.tradingDays, 1, 100) || !whole(x.consistency.bestDayPercent, 1, 100)
    || (x.maxActive != null && !whole(x.maxActive, 1, 20)) || (x.inactivityDays != null && !whole(x.inactivityDays, 1, 365))
    || (x.back2FundedMax != null && !whole(x.back2FundedMax, 1, 20)) || (x.back2FundedDllDiscount != null && !money(x.back2FundedDllDiscount))) return null;
  return { payoutMinimum: x.payoutMinimum, profitSplit: x.profitSplit, payoutPercent: x.payoutPercent,
    standard: { winningDays: x.standard.winningDays, minDayProfit: x.standard.minDayProfit },
    consistency: { tradingDays: x.consistency.tradingDays, bestDayPercent: x.consistency.bestDayPercent },
    maxActive: (x.maxActive as number | null | undefined) ?? null, inactivityDays: (x.inactivityDays as number | null | undefined) ?? null,
    back2FundedMax: (x.back2FundedMax as number | null | undefined) ?? null, back2FundedDllDiscount: (x.back2FundedDllDiscount as number | null | undefined) ?? null };
}
function validXfaSize(x: unknown, maxMinis: number): PropXfaSize | null {
  if (!record(x) || !Array.isArray(x.scaling) || !x.scaling.length || x.scaling.length > 20 || !record(x.payoutCaps)) return null;
  const scaling = x.scaling.map((t: unknown) => record(t) && money(t.from) && whole(t.minis, 1, maxMinis) ? { from: t.from as number, minis: t.minis as number } : null);
  if (scaling.some(t => !t) || scaling[0]!.from !== 0 || scaling.some((t, i) => i && t!.from <= scaling[i - 1]!.from)) return null;
  const caps = x.payoutCaps;
  if (!['standard', 'standardWithDll', 'consistency', 'consistencyWithDll'].every(k => positiveMoney(caps[k]))) return null;
  if (x.back2FundedFee != null && !money(x.back2FundedFee)) return null;
  return { scaling: scaling as PropXfaSize['scaling'], payoutCaps: { standard: caps.standard, standardWithDll: caps.standardWithDll, consistency: caps.consistency, consistencyWithDll: caps.consistencyWithDll },
    back2FundedFee: (x.back2FundedFee as number | null | undefined) ?? null };
}
export function validatePropRules(raw: unknown): PropRules | null {
  if (!record(raw) || raw.format !== 1 || !text(raw.firm, 80) || !text(raw.product, 120)
    || (raw.checkedOn != null && (typeof raw.checkedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.checkedOn)))
    || (raw.sourceUrl != null && (typeof raw.sourceUrl !== 'string' || !/^https:\/\/\S{1,500}$/.test(raw.sourceUrl)))
    || !['trailing_eod', 'static'].includes(raw.mllType)
    || (raw.consistencyPercent != null && (!whole(raw.consistencyPercent, 1, 100)))
    || !whole(raw.minTradingDays, 0, 365) || !whole(raw.microsPerMini, 1, 100) || raw.timeZone !== 'America/Chicago'
    || !clock(raw.lastEntryTime) || !clock(raw.closeTime) || raw.lastEntryTime > raw.closeTime
    || !['monthly', 'one_time'].includes(raw.priceModel) || typeof raw.resetsAllowed !== 'boolean'
    || !Array.isArray(raw.sizes) || !raw.sizes.length || raw.sizes.length > 12) return null;
  const xfa = raw.xfa == null ? null : validXfaRules(raw.xfa);
  if (raw.xfa != null && !xfa) return null;
  const keys = new Set<string>(), sizes: PropSize[] = [];
  for (const s of raw.sizes) {
    if (!record(s) || typeof s.key !== 'string' || !/^[a-z0-9-]{1,20}$/.test(s.key) || keys.has(s.key) || !text(s.label, 40)
      || !positiveMoney(s.startingBalance) || !positiveMoney(s.profitTarget) || !positiveMoney(s.maxLossLimit)
      || s.maxLossLimit >= s.startingBalance || !whole(s.maxMinis, 1, 100)
      || (s.dailyLossLimit != null && !positiveMoney(s.dailyLossLimit))
      || !record(s.fees) || ['price', 'reset', 'activation'].some(k => s.fees[k] != null && !money(s.fees[k]))) return null;
    const xfaSize = xfa ? validXfaSize(s.xfa, s.maxMinis) : null;
    if (xfa && !xfaSize) return null;
    keys.add(s.key);
    sizes.push({ ...(xfaSize ? { xfa: xfaSize } : {}), key: s.key, label: s.label.trim(), startingBalance: s.startingBalance, profitTarget: s.profitTarget,
      maxLossLimit: s.maxLossLimit, maxMinis: s.maxMinis, dailyLossLimit: s.dailyLossLimit ?? null,
      fees: { price: s.fees.price ?? null, reset: s.fees.reset ?? null, activation: s.fees.activation ?? null } });
  }
  return { format: 1, firm: raw.firm.trim(), product: raw.product.trim(), checkedOn: raw.checkedOn ?? null, sourceUrl: raw.sourceUrl ?? null,
    mllType: raw.mllType, consistencyPercent: raw.consistencyPercent ?? null, minTradingDays: raw.minTradingDays,
    microsPerMini: raw.microsPerMini, timeZone: 'America/Chicago', lastEntryTime: raw.lastEntryTime, closeTime: raw.closeTime,
    priceModel: raw.priceModel, resetsAllowed: raw.resetsAllowed, sizes, ...(xfa ? { xfa } : {}) };
}

// Topstep Trading Combines as shown on Topstep's "Compare all Trading
// Combines" page on 2026-12-29 (the owner's screenshots), with the
// Responsible Trading Advantage prices shown there. A starting point, not a
// promise: traders copy and correct it when Topstep changes. Never edit a
// released built-in: add a new built-in version so pinned journeys keep theirs.
type Fee3 = [number, number, number];
// XFA from Topstep's help center and comparison page on 2026-12-29: the
// Scaling Plan in mini lots by balance, payout caps per request (doubled when
// the optional Daily Loss Limit was chosen), 50% of balance, $125 minimum, 90/10.
const XFA_SIZES: PropXfaSize[] = [
  { scaling: [{ from: 0, minis: 2 }, { from: 1500, minis: 3 }, { from: 2000, minis: 5 }], payoutCaps: { standard: 2000, standardWithDll: 4000, consistency: 3000, consistencyWithDll: 6000 }, back2FundedFee: 599 },
  { scaling: [{ from: 0, minis: 3 }, { from: 1500, minis: 4 }, { from: 2000, minis: 5 }, { from: 3000, minis: 10 }], payoutCaps: { standard: 3000, standardWithDll: 6000, consistency: 4000, consistencyWithDll: 8000 }, back2FundedFee: 699 },
  { scaling: [{ from: 0, minis: 3 }, { from: 1500, minis: 4 }, { from: 2000, minis: 5 }, { from: 3000, minis: 10 }, { from: 4500, minis: 15 }], payoutCaps: { standard: 5000, standardWithDll: 10000, consistency: 6000, consistencyWithDll: 12000 } },
];
const TOPSTEP_XFA: PropXfaRules = { payoutMinimum: 125, profitSplit: 90, payoutPercent: 50,
  standard: { winningDays: 5, minDayProfit: 150 }, consistency: { tradingDays: 3, bestDayPercent: 40 }, maxActive: 5, inactivityDays: 30,
  back2FundedMax: 2, back2FundedDllDiscount: 50 };
const topstep = (product: string, price: Fee3, reset: Fee3, activation: number): PropRules => {
  const size = (i: number, key: string, label: string, start: number, target: number, mll: number, minis: number, dll: number): PropSize =>
    ({ key, label, startingBalance: start, profitTarget: target, maxLossLimit: mll, maxMinis: minis, dailyLossLimit: dll, fees: { price: price[i], reset: reset[i], activation }, xfa: XFA_SIZES[i] });
  return {
    format: 1, firm: 'Topstep', product, checkedOn: '2026-12-29', sourceUrl: 'https://www.topstep.com/',
    mllType: 'trailing_eod', consistencyPercent: 55, minTradingDays: 2, microsPerMini: 10, timeZone: 'America/Chicago',
    lastEntryTime: '15:08', closeTime: '15:10', priceModel: 'monthly', resetsAllowed: true,
    sizes: [size(0, '50k', '50K', 50000, 3000, 2000, 5, 1000), size(1, '100k', '100K', 100000, 6000, 3000, 10, 2000), size(2, '150k', '150K', 150000, 9000, 4500, 15, 3000)],
    xfa: TOPSTEP_XFA,
  };
};
const BUILT_INS: PropRuleSet[] = [
  { id: 'topstep-standard', name: 'Topstep Standard', version: 1, builtIn: true,
    rules: topstep('Trading Combine, Standard', [49, 99, 199], [49, 99, 199], 149) },
  { id: 'topstep-no-activation-fee', name: 'Topstep No activation fee', version: 1, builtIn: true,
    rules: topstep('Trading Combine, No activation fee', [85, 129, 199], [85, 129, 199], 0) },
];
for (const b of BUILT_INS) if (!validatePropRules(b.rules)) throw Error('Invalid built-in prop rule set ' + b.id);

type RuleRow = { id: string; name: string; version: number; rules_json: string };
const materialize = (row: RuleRow): PropRuleSet => {
  const rules = validatePropRules(JSON.parse(row.rules_json));
  if (!rules) throw Error('Invalid stored prop rule set.');
  return { id: row.id, name: row.name, version: row.version, builtIn: false, rules };
};
export function listPropRuleSets(db: Db, owner: string): PropRuleSet[] {
  const rows = db.prepare(`SELECT r.id,v.name,v.version,v.rules_json FROM prop_rule_sets r JOIN prop_rule_set_versions v
    ON v.rule_set_id=r.id AND v.version=r.current_version WHERE r.user_id=? AND r.archived=0 ORDER BY v.name COLLATE NOCASE,r.id`).all(owner) as RuleRow[];
  return [...BUILT_INS, ...rows.map(materialize)];
}
export function findPropRuleSet(db: Db, owner: string, id: unknown, version: unknown): PropRuleSet | null {
  if (typeof id !== 'string' || !Number.isSafeInteger(version)) return null;
  const built = BUILT_INS.find(r => r.id === id && r.version === version);
  if (built) return built;
  const row = db.prepare(`SELECT r.id,v.name,v.version,v.rules_json FROM prop_rule_sets r JOIN prop_rule_set_versions v ON v.rule_set_id=r.id
    WHERE r.user_id=? AND r.id=? AND v.version=? AND v.version=r.current_version AND r.archived=0`).get(owner, id, version) as RuleRow | undefined;
  return row ? materialize(row) : null;
}
export function writePropRuleSet(db: Db, owner: string, id: string | null, raw: unknown) {
  if (!record(raw) || !text(raw.name, 120)) return { error: 'Enter a rule set name of up to 120 characters.', status: 400 } as const;
  const rules = validatePropRules(raw.rules);
  if (!rules) return { error: 'Enter valid firm rules.', status: 400 } as const;
  return db.transaction(() => {
    let ruleSetId = id ?? randomUUID(), version = 1;
    if (id) {
      if (BUILT_INS.some(r => r.id === id)) return { error: 'Built-in rule sets cannot be changed. Copy one instead.', status: 400 } as const;
      const row = db.prepare('SELECT current_version FROM prop_rule_sets WHERE user_id=? AND id=? AND archived=0').get(owner, id) as { current_version: number } | undefined;
      if (!row) return { error: 'Rule set not found.', status: 404 } as const;
      if (row.current_version !== raw.version) return { error: 'Rule set changed. Reload before editing.', status: 409 } as const;
      version = row.current_version + 1;
      db.prepare('UPDATE prop_rule_sets SET current_version=? WHERE id=? AND user_id=?').run(version, id, owner);
    } else {
      if (listPropRuleSets(db, owner).filter(r => !r.builtIn).length >= 100) return { error: 'Rule set limit reached.', status: 400 } as const;
      db.prepare('INSERT INTO prop_rule_sets(id,user_id,current_version,archived) VALUES(?,?,1,0)').run(ruleSetId, owner);
    }
    db.prepare('INSERT INTO prop_rule_set_versions(rule_set_id,version,name,rules_json,created_at) VALUES(?,?,?,?,?)')
      .run(ruleSetId, version, (raw.name as string).trim(), JSON.stringify(rules), new Date().toISOString());
    return { ruleSet: findPropRuleSet(db, owner, ruleSetId, version)! };
  })();
}
// Archive only: journeys keep their own pinned copy of the rules.
export function deletePropRuleSet(db: Db, owner: string, id: string, raw: unknown) {
  if (BUILT_INS.some(r => r.id === id)) return { error: 'Built-in rule sets cannot be deleted.', status: 400 } as const;
  const row = db.prepare('SELECT current_version FROM prop_rule_sets WHERE id=? AND user_id=? AND archived=0').get(id, owner) as { current_version: number } | undefined;
  if (!row) return { error: 'Rule set not found.', status: 404 } as const;
  if (!record(raw) || raw.version !== row.current_version) return { error: 'Rule set changed. Reload before deleting.', status: 409 } as const;
  db.prepare('UPDATE prop_rule_sets SET archived=1 WHERE id=? AND user_id=?').run(id, owner);
  return { deleted: true as const };
}

type JourneyRow = { id: string; user_id: string; name: string; rule_set_id: string; rule_set_version: number; rules_json: string; size_key: string;
  budget_cents: number; fees_json: string; options_json: string; created_at: string; ended_at: string | null };
type Fees = { price: number; reset: number | null; activation: number };
type Options = { dailyLossLimit: boolean; practice?: Json };
function journeyView(db: Db, row: JourneyRow) {
  const rules = JSON.parse(row.rules_json) as PropRules;
  const ledger = (db.prepare('SELECT id,account_id,kind,amount_cents,note,created_at FROM prop_ledger WHERE journey_id=? ORDER BY id').all(row.id) as
    { id: number; account_id: string | null; kind: string; amount_cents: number; note: string; created_at: string }[])
    .map(l => ({ id: l.id, accountId: l.account_id, kind: l.kind, amount: l.amount_cents / 100, note: l.note, createdAt: l.created_at }));
  const accounts = (db.prepare(`SELECT p.account_id,p.stage,p.attempt,p.parent_account_id,p.status,p.started_at,p.ended_at,a.name,x.payout_path
    FROM prop_accounts p JOIN replay_accounts a ON a.id=p.account_id LEFT JOIN prop_xfa_accounts x ON x.account_id=p.account_id
    WHERE p.journey_id=? ORDER BY p.started_at,p.rowid`).all(row.id) as Json[])
    .map(a => ({ accountId: a.account_id, name: a.name, stage: a.stage, attempt: a.attempt, parentAccountId: a.parent_account_id,
      status: a.status, startedAt: a.started_at, endedAt: a.ended_at, ...(a.stage === 'xfa' ? { payoutPath: a.payout_path } : {}),
      ...propAccountTotals(db, row.user_id, a.account_id) }));
  const spent = ledger.filter(l => l.amount < 0).reduce((s, l) => s + cents(-l.amount), 0);
  const received = ledger.filter(l => l.kind === 'payout').reduce((s, l) => s + cents(l.amount), 0);
  const balance = row.budget_cents + ledger.reduce((s, l) => s + cents(l.amount), 0);
  const fees = JSON.parse(row.fees_json) as Fees;
  const size = rules.sizes.find(s => s.key === row.size_key)!, options = JSON.parse(row.options_json) as Options;
  // What the journey can do next. One Combine runs at a time; each passed
  // Combine can activate one XFA, and XFAs may run side by side up to the
  // rule set's limit. Reset a failed Combine, activate the XFA of a passed
  // one, or buy a new Combine once the latest Combine has its XFA.
  const latest = accounts.filter(a => a.stage === 'combine').at(-1);
  const xfas = accounts.filter(a => a.stage === 'xfa');
  const activeXfas = xfas.filter(a => a.status === 'active').length;
  const maxXfas = rules.xfa?.maxActive ?? null;
  const xfaRoom = maxXfas == null || activeXfas < maxXfas;
  const latestUsed = latest?.status === 'passed' && xfas.some(x => x.parentAccountId === latest.accountId);
  const canReset = latest?.status === 'failed' && rules.resetsAllowed && fees.reset != null && balance >= cents(fees.reset);
  const xfaPending = latest?.status === 'passed' && !latestUsed && !!rules.xfa;
  const canStartXfa = xfaPending && xfaRoom && balance >= cents(fees.activation);
  const newCombineReady = latestUsed && xfaRoom;
  const canNewCombine = newCombineReady && balance >= cents(fees.price);
  // Back2Funded: a lost XFA (MLL) without a payout may be reactivated up to
  // the rule set's number of times, as a fresh XFA of the same size and path.
  const b2fFee = size.xfa?.back2FundedFee == null || rules.xfa?.back2FundedMax == null ? null
    : Math.max(0, size.xfa.back2FundedFee - (options.dailyLossLimit ? rules.xfa.back2FundedDllDiscount ?? 0 : 0));
  const byId = new Map(accounts.map(a => [a.accountId, a]));
  const chain = (a: typeof accounts[number]) => { let depth = 0, root = a;
    while (root.parentAccountId && byId.get(root.parentAccountId)?.stage === 'xfa') { root = byId.get(root.parentAccountId)!; depth++; }
    return { depth, root }; };
  const withB2f = accounts.map(a => {
    if (a.stage !== 'xfa') return a;
    const { depth, root } = chain(a);
    const eligible = b2fFee != null && a.status === 'failed' && !a.payouts && depth < rules.xfa!.back2FundedMax!
      && !accounts.some(c => c.parentAccountId === a.accountId);
    return { ...a, reactivation: depth, rootAttempt: root.attempt,
      back2Funded: eligible ? { fee: b2fFee, ready: xfaRoom && balance >= cents(b2fFee!), left: rules.xfa!.back2FundedMax! - depth } : null };
  });
  const anyActive = accounts.some(a => a.status === 'active');
  const over = !!latest && !anyActive && !xfaPending && !canReset && !canNewCombine && !withB2f.some(a => (a as any).back2Funded);
  const xfaLimitReached = !xfaRoom && (xfaPending || latestUsed);
  return { id: row.id, name: row.name, ruleSet: { id: row.rule_set_id, version: row.rule_set_version }, rules, canReset, canStartXfa, xfaPending, canNewCombine, newCombineReady, over,
    activeXfas, maxXfas, xfaLimitReached,
    size, fees, options,
    budget: row.budget_cents / 100, budgetLeft: balance / 100, feesPaid: spent / 100, payoutsReceived: received / 100,
    net: (received - spent) / 100, createdAt: row.created_at, endedAt: row.ended_at, accounts: withB2f, ledger };
}
export function listPropJourneys(db: Db, owner: string) {
  return (db.prepare('SELECT * FROM prop_journeys WHERE user_id=? ORDER BY created_at DESC,id').all(owner) as JourneyRow[]).map(r => journeyView(db, r));
}
export function getPropJourney(db: Db, owner: string, id: string) {
  const row = db.prepare('SELECT * FROM prop_journeys WHERE id=? AND user_id=?').get(id, owner) as JourneyRow | undefined;
  return row ? journeyView(db, row) : null;
}
// The prop journey owning a replay account, or null for ordinary accounts.
export function propAccountFor(db: Db, owner: string, accountId: string) {
  const row = db.prepare(`SELECT p.journey_id,p.stage,p.attempt,p.status FROM prop_accounts p JOIN prop_journeys j ON j.id=p.journey_id
    WHERE p.account_id=? AND j.user_id=?`).get(accountId, owner) as { journey_id: string; stage: string; attempt: number; status: string } | undefined;
  if (!row) return null;
  const journey = getPropJourney(db, owner, row.journey_id)!;
  return { journeyId: row.journey_id, stage: row.stage, attempt: row.attempt, status: row.status, rules: journey.rules, size: journey.size, options: journey.options };
}

// Start a journey: pin the rules, check the budget, charge the first Combine
// and open it as an ordinary practice account with the size's balance.
export function createPropJourney(db: Db, owner: string, raw: unknown) {
  if (!record(raw) || !text(raw.name, 120) || !record(raw.ruleSet) || typeof raw.sizeKey !== 'string' || !positiveMoney(raw.budget)
    || !record(raw.fees) || !money(raw.fees.price) || !money(raw.fees.activation) || (raw.fees.reset != null && !money(raw.fees.reset))
    || (raw.dailyLossLimit != null && typeof raw.dailyLossLimit !== 'boolean')
    || (raw.practice != null && !record(raw.practice))) return { error: 'Enter a name, rule set, size, budget and fees.', status: 400 } as const;
  const ruleSet = findPropRuleSet(db, owner, raw.ruleSet.id, raw.ruleSet.version);
  if (!ruleSet) return { error: 'Rule set not found.', status: 404 } as const;
  const size = ruleSet.rules.sizes.find(s => s.key === raw.sizeKey);
  if (!size) return { error: 'Choose an account size from the rule set.', status: 400 } as const;
  if (ruleSet.rules.resetsAllowed && raw.fees.reset == null) return { error: 'Enter the reset fee.', status: 400 } as const;
  const fees: Fees = { price: raw.fees.price, reset: ruleSet.rules.resetsAllowed ? raw.fees.reset : null, activation: raw.fees.activation };
  if (cents(fees.price) > cents(raw.budget)) return { error: 'The budget does not cover the first Combine.', status: 400 } as const;
  if (raw.dailyLossLimit === true && size.dailyLossLimit == null) return { error: 'This size has no Daily Loss Limit.', status: 400 } as const;
  const practice = (raw.practice ?? {}) as Json;
  // Kept so a reset opens the next Combine with the same markets and masking.
  const options: Options = { dailyLossLimit: raw.dailyLossLimit === true, practice };
  // Only the practice-account options pass through; balance and mode are the journey's.
  const allowed = ['requiredMarkets', 'mask', 'riskProfile', 'developmentTest'];
  if (Object.keys(practice).some(k => !allowed.includes(k))) return { error: 'Invalid practice account options.', status: 400 } as const;
  const name = (raw.name as string).trim();
  return db.transaction(() => {
    const id = randomUUID(), now = new Date().toISOString();
    db.prepare(`INSERT INTO prop_journeys(id,user_id,name,rule_set_id,rule_set_version,rules_json,size_key,budget_cents,fees_json,options_json,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(id, owner, name, ruleSet.id, ruleSet.version, JSON.stringify(ruleSet.rules), size.key,
      cents(raw.budget as number), JSON.stringify(fees), JSON.stringify(options), now);
    const session = createReplaySession(db, owner, { ...practice, name: name + ' · Combine 1', accountName: name + ' · Combine 1',
      mode: 'practice', startingBalance: size.startingBalance });
    if (!session) throw new NoPracticeData();
    db.prepare(`INSERT INTO prop_accounts(account_id,journey_id,stage,attempt,parent_account_id,status,started_at) VALUES(?,?,'combine',1,NULL,'active',?)`)
      .run(session.accountId, id, now);
    if (fees.price > 0) db.prepare(`INSERT INTO prop_ledger(journey_id,account_id,kind,amount_cents,note,created_at) VALUES(?,?,?,?,?,?)`)
      .run(id, session.accountId, 'subscription', -cents(fees.price), ruleSet.rules.priceModel === 'monthly' ? 'Combine 1, first month' : 'Combine 1', now);
    // Read the session again now that it is linked to the journey (see openNext).
    return { journey: getPropJourney(db, owner, id)!, session: getReplaySession(db, owner, session.id)! };
  })();
}
class NoPracticeData extends Error {}
export function createPropJourneySafely(db: Db, owner: string, raw: unknown) {
  try { return createPropJourney(db, owner, raw); }
  catch (e) {
    if (e instanceof NoPracticeData) return { error: 'Not enough historical data for a practice account with these markets.', status: 409 } as const;
    throw e;
  }
}

// Open the journey's next prop account as an ordinary practice account
// with the size's starting balance and the journey's practice options.
function openNext(db: Db, owner: string, journey: NonNullable<ReturnType<typeof getPropJourney>>, stage: 'combine' | 'xfa', parent: string | null, name?: string) {
  const attempt = Math.max(0, ...db.prepare('SELECT attempt FROM prop_accounts WHERE journey_id=? AND stage=?').all(journey.id, stage).map((r: any) => r.attempt as number)) + 1;
  const label = journey.name + ' · ' + (name ?? (stage === 'combine' ? 'Combine ' : 'XFA ') + attempt);
  // Continue the journey's timeline: the next trading day after the previous account.
  const previous = journey.accounts.at(-1)?.accountId ?? null;
  const session = createReplaySession(db, owner, { ...(journey.options.practice ?? {}), name: label, accountName: label, mode: 'practice', startingBalance: journey.size.startingBalance }, previous);
  if (!session) throw new NoPracticeData();
  db.prepare(`INSERT INTO prop_accounts(account_id,journey_id,stage,attempt,parent_account_id,status,started_at) VALUES(?,?,?,?,?,'active',?)`)
    .run(session.accountId, journey.id, stage, attempt, parent, new Date().toISOString());
  // Read the session again now that it is linked to the journey: its prop
  // rules, journey price mask and the layout carried from the previous
  // account all depend on that link, and the browser opens it straight away.
  return { session: getReplaySession(db, owner, session.id)!, attempt };
}
const charge = (db: Db, journeyId: string, accountId: string, kind: string, amount: number, note: string) => {
  if (amount > 0) db.prepare('INSERT INTO prop_ledger(journey_id,account_id,kind,amount_cents,note,created_at) VALUES(?,?,?,?,?,?)')
    .run(journeyId, accountId, kind, -cents(amount), note, new Date().toISOString());
};
// After a failed Combine: pay the reset fee and open the next attempt.
export function resetPropCombine(db: Db, owner: string, journeyId: string) {
  return db.transaction(() => {
    const journey = getPropJourney(db, owner, journeyId);
    if (!journey) return { error: 'Journey not found.', status: 404 } as const;
    const last = journey.accounts.filter(a => a.stage === 'combine').at(-1);
    if (last?.status !== 'failed') return { error: 'Only a failed Combine can be reset.', status: 409 } as const;
    if (!journey.rules.resetsAllowed || journey.fees.reset == null) return { error: 'This rule set has no resets.', status: 409 } as const;
    if (!journey.canReset) return { error: 'The budget does not cover the reset.', status: 409 } as const;
    const { session, attempt } = openNext(db, owner, journey, 'combine', null);
    charge(db, journeyId, session.accountId, 'reset', journey.fees.reset, 'Reset: Combine ' + attempt);
    return { journey: getPropJourney(db, owner, journeyId)!, session };
  })();
}
// After a passed Combine: pay the activation fee and open the XFA with the
// chosen payout path.
export function startPropXfa(db: Db, owner: string, journeyId: string, raw: unknown) {
  return db.transaction(() => {
    const journey = getPropJourney(db, owner, journeyId);
    if (!journey) return { error: 'Journey not found.', status: 404 } as const;
    const path = record(raw) ? raw.payoutPath : null;
    if (path !== 'standard' && path !== 'consistency') return { error: 'Choose a payout path.', status: 400 } as const;
    if (!journey.xfaPending) return { error: 'Only a passed Combine can start an XFA.', status: 409 } as const;
    if (journey.xfaLimitReached) return { error: 'Most XFAs at once reached. Close an XFA first.', status: 409 } as const;
    if (!journey.canStartXfa) return { error: 'The budget does not cover the activation fee.', status: 409 } as const;
    const combine = journey.accounts.filter(a => a.stage === 'combine').at(-1)!;
    const { session, attempt } = openNext(db, owner, journey, 'xfa', combine.accountId);
    db.prepare('INSERT INTO prop_xfa_accounts(account_id,payout_path) VALUES(?,?)').run(session.accountId, path);
    charge(db, journeyId, session.accountId, 'activation', journey.fees.activation, 'XFA ' + attempt + ' activation');
    return { journey: getPropJourney(db, owner, journeyId)!, session: getReplaySession(db, owner, session.id)! };
  })();
}
// After a lost XFA: buy a new Combine at the journey's price.
export function newPropCombine(db: Db, owner: string, journeyId: string) {
  return db.transaction(() => {
    const journey = getPropJourney(db, owner, journeyId);
    if (!journey) return { error: 'Journey not found.', status: 404 } as const;
    if (journey.xfaLimitReached) return { error: 'Most XFAs at once reached. Close an XFA first.', status: 409 } as const;
    if (!journey.newCombineReady) return { error: 'A new Combine follows the XFA of the latest Combine.', status: 409 } as const;
    if (!journey.canNewCombine) return { error: 'The budget does not cover a new Combine.', status: 409 } as const;
    const { session, attempt } = openNext(db, owner, journey, 'combine', null);
    charge(db, journeyId, session.accountId, 'subscription', journey.fees.price, 'Combine ' + attempt + (journey.rules.priceModel === 'monthly' ? ', first month' : ''));
    return { journey: getPropJourney(db, owner, journeyId)!, session };
  })();
}
// The trader may close an active XFA, for example to free a place. The
// account becomes read-only; its trades and payouts stay.
// Back2Funded: pay the fee and open a fresh XFA of the same size and payout
// path in place of the lost one. It starts at the next trading day.
export function back2FundedPropXfa(db: Db, owner: string, journeyId: string, raw: unknown) {
  const accountId = record(raw) && typeof raw.accountId === 'string' ? raw.accountId : null;
  if (!accountId) return { error: 'Choose an XFA.', status: 400 } as const;
  return db.transaction(() => {
    const journey = getPropJourney(db, owner, journeyId);
    if (!journey) return { error: 'Journey not found.', status: 404 } as const;
    const lost = journey.accounts.find(a => a.accountId === accountId && a.stage === 'xfa') as any;
    if (!lost) return { error: 'XFA not found.', status: 404 } as const;
    if (!lost.back2Funded) return { error: 'Back2Funded is for an XFA lost to the Maximum Loss Limit before any payout, within the rule set\'s limit.', status: 409 } as const;
    if (journey.activeXfas >= (journey.maxXfas ?? Infinity)) return { error: 'Most XFAs at once reached. Close an XFA first.', status: 409 } as const;
    if (!lost.back2Funded.ready) return { error: 'The budget does not cover Back2Funded.', status: 409 } as const;
    const n = lost.reactivation + 1, label = 'XFA ' + lost.rootAttempt + ' · Back2Funded ' + n;
    const { session } = openNext(db, owner, journey, 'xfa', lost.accountId, label);
    db.prepare('INSERT INTO prop_xfa_accounts(account_id,payout_path) VALUES(?,?)').run(session.accountId, lost.payoutPath);
    charge(db, journeyId, session.accountId, 'reactivation', lost.back2Funded.fee, label);
    return { journey: getPropJourney(db, owner, journeyId)!, session: getReplaySession(db, owner, session.id)! };
  })();
}
export function closePropXfa(db: Db, owner: string, journeyId: string, raw: unknown) {
  const accountId = record(raw) && typeof raw.accountId === 'string' ? raw.accountId : null;
  if (!accountId) return { error: 'Choose an XFA.', status: 400 } as const;
  const journey = getPropJourney(db, owner, journeyId);
  if (!journey) return { error: 'Journey not found.', status: 404 } as const;
  const xfa = journey.accounts.find(a => a.accountId === accountId && a.stage === 'xfa');
  if (!xfa) return { error: 'XFA not found.', status: 404 } as const;
  if (xfa.status !== 'active') return { error: 'This XFA is already closed.', status: 409 } as const;
  if (propAccountHasPosition(db, owner, accountId)) return { error: 'Close the open positions first.', status: 409 } as const;
  db.prepare("UPDATE prop_accounts SET status='closed',ended_at=? WHERE account_id=? AND status='active'").run(new Date().toISOString(), accountId);
  return { journey: getPropJourney(db, owner, journeyId)! };
}
export function safely<T>(run: () => T) {
  try { return run(); }
  catch (e) {
    if (e instanceof NoPracticeData) return { error: 'Not enough historical data for a practice account with these markets.', status: 409 } as const;
    throw e;
  }
}
export function resetPropCombineSafely(db: Db, owner: string, journeyId: string) {
  try { return resetPropCombine(db, owner, journeyId); }
  catch (e) {
    if (e instanceof NoPracticeData) return { error: 'Not enough historical data for a practice account with these markets.', status: 409 } as const;
    throw e;
  }
}
// The trader may add money to a journey's budget; it shows in the ledger.
export function depositPropBudget(db: Db, owner: string, journeyId: string, raw: unknown) {
  if (!record(raw) || !positiveMoney(raw.amount)) return { error: 'Enter an amount.', status: 400 } as const;
  const journey = getPropJourney(db, owner, journeyId);
  if (!journey) return { error: 'Journey not found.', status: 404 } as const;
  db.prepare("INSERT INTO prop_ledger(journey_id,account_id,kind,amount_cents,note,created_at) VALUES(?,NULL,'deposit',?,'Added to budget',?)")
    .run(journeyId, cents(raw.amount as number), new Date().toISOString());
  return { journey: getPropJourney(db, owner, journeyId)! };
}
