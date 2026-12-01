import type { Db } from './connection';
import { generateId } from '../utils/id';

interface StrategyRuleAPI {
  _id: string;
  label: string;
  type: 'trade' | 'day';
  sortOrder: number;
  createdAt: string;
  archived: boolean;
  hasChecks: boolean;
}

interface RuleCheckAPI {
  _id: string;
  ruleId: string;
  followed: boolean;
}

interface TradeRuleCheckAPI extends RuleCheckAPI {
  tradeId: string;
}

interface DailyRuleCheckAPI extends RuleCheckAPI {
  checkDate: string;
}

function ruleRowToAPI(row: any): StrategyRuleAPI {
  return {
    _id: row.id,
    label: row.label,
    type: row.type,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    archived: !!row.archived,
    hasChecks: !!row.has_checks,
  };
}

function tradeCheckRowToAPI(row: any): TradeRuleCheckAPI {
  return {
    _id: row.id,
    ruleId: row.rule_id,
    tradeId: row.trade_id,
    followed: !!row.followed,
  };
}

function dailyCheckRowToAPI(row: any): DailyRuleCheckAPI {
  return {
    _id: row.id,
    ruleId: row.rule_id,
    checkDate: row.check_date,
    followed: !!row.followed,
  };
}

// --- Strategy Rules ---
// Retiring a general rule must not delete existing assessments.
const ruleProjection=`SELECT r.*, a.rule_id IS NOT NULL AS archived,
 (EXISTS(SELECT 1 FROM trade_rule_checks t WHERE t.rule_id=r.id) OR EXISTS(SELECT 1 FROM daily_rule_checks d WHERE d.rule_id=r.id)) AS has_checks
 FROM strategy_rules r LEFT JOIN archived_strategy_rules a ON a.rule_id=r.id`;
export class StrategyRuleConflict extends Error {}
function ownedRule(db:Db,userId:string,ruleId:string){
 return db.prepare(ruleProjection+' WHERE r.id=? AND r.user_id=?').get(ruleId,userId) as any;
}
function assertRule(db:Db,userId:string,ruleId:string,type:'trade'|'day'){
 const rule=ownedRule(db,userId,ruleId);
 if(!rule||rule.type!==type||rule.archived)throw new StrategyRuleConflict('Rule unavailable or archived.');
}

export async function getRules(
  db: Db,
  userId: string,
  includeArchived=false,
): Promise<StrategyRuleAPI[]> {
  const rows = db
    .prepare(ruleProjection+' WHERE r.user_id=?'+(includeArchived?'':' AND a.rule_id IS NULL')+' ORDER BY r.sort_order ASC,r.id')
    .all(userId);
  return rows.map(ruleRowToAPI);
}

export async function createRule(
  db: Db,
  userId: string,
  label: string,
  type: 'trade' | 'day',
): Promise<StrategyRuleAPI> {
  // Get next sort_order
  const existing = db
    .prepare(
      `SELECT sort_order FROM strategy_rules
       WHERE user_id = ? AND type = ?
       ORDER BY sort_order DESC LIMIT 1`,
    )
    .get(userId, type) as { sort_order: number } | undefined;

  const nextOrder = existing ? existing.sort_order + 1 : 0;

  const id = generateId();
  db.prepare(
    `INSERT INTO strategy_rules (id, user_id, label, type, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, userId, label, type, nextOrder, new Date().toISOString());

  const row = ownedRule(db,userId,id);
  return ruleRowToAPI(row);
}

export async function updateRule(
  db: Db,
  userId: string,
  ruleId: string,
  updates: { label?: string; sortOrder?: number },
): Promise<StrategyRuleAPI> {
  const current=ownedRule(db,userId,ruleId);
  if(!current||current.archived)throw new StrategyRuleConflict('Rule unavailable or archived.');
  if(updates.label!==undefined&&updates.label!==current.label&&current.has_checks)throw new StrategyRuleConflict('This rule has recorded checks. Archive it and create a new rule to preserve history.');
  const columns: string[] = [];
  const values: unknown[] = [];
  if (updates.label !== undefined) {
    columns.push('label = ?');
    values.push(updates.label);
  }
  if (updates.sortOrder !== undefined) {
    columns.push('sort_order = ?');
    values.push(updates.sortOrder);
  }

  if (columns.length > 0) {
    const result = db
      .prepare(`UPDATE strategy_rules SET ${columns.join(', ')} WHERE id = ? AND user_id = ?`)
      .run(...values, ruleId, userId);
    if (result.changes === 0) throw new Error('Rule not found');
  }

  const row = ownedRule(db,userId,ruleId);
  if (!row) throw new Error('Rule not found');
  return ruleRowToAPI(row);
}

export async function deleteRule(
  db: Db,
  userId: string,
  ruleId: string,
): Promise<void> {
  if(!ownedRule(db,userId,ruleId))throw new StrategyRuleConflict('Rule not found.');
  db.prepare('INSERT OR IGNORE INTO archived_strategy_rules(rule_id,archived_at) VALUES(?,?)').run(ruleId,new Date().toISOString());
}
export async function restoreRule(db:Db,userId:string,ruleId:string):Promise<StrategyRuleAPI>{
 if(!ownedRule(db,userId,ruleId))throw new StrategyRuleConflict('Rule not found.');
 db.prepare('DELETE FROM archived_strategy_rules WHERE rule_id=?').run(ruleId);
 return ruleRowToAPI(ownedRule(db,userId,ruleId));
}

// --- Trade Rule Checks ---

export async function getTradeRuleChecks(
  db: Db,
  userId: string,
  tradeId: string,
): Promise<TradeRuleCheckAPI[]> {
  const rows = db
    .prepare('SELECT * FROM trade_rule_checks WHERE user_id = ? AND trade_id = ?')
    .all(userId, tradeId);
  return rows.map(tradeCheckRowToAPI);
}

export async function getAllTradeRuleChecks(
  db: Db,
  userId: string,
): Promise<TradeRuleCheckAPI[]> {
  const rows = db
    .prepare('SELECT * FROM trade_rule_checks WHERE user_id = ?')
    .all(userId);
  return rows.map(tradeCheckRowToAPI);
}

export async function upsertTradeRuleCheck(
  db: Db,
  userId: string,
  tradeId: string,
  ruleId: string,
  followed: boolean,
): Promise<TradeRuleCheckAPI> {
  assertRule(db,userId,ruleId,'trade');
  if(!db.prepare('SELECT 1 FROM trades WHERE id=? AND user_id=?').get(tradeId,userId))throw new StrategyRuleConflict('Trade not found.');
  db.prepare(
    `INSERT INTO trade_rule_checks (id, user_id, trade_id, rule_id, followed)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, trade_id, rule_id) DO UPDATE SET followed = excluded.followed`,
  ).run(generateId(), userId, tradeId, ruleId, followed ? 1 : 0);

  const row = db
    .prepare(
      'SELECT * FROM trade_rule_checks WHERE user_id = ? AND trade_id = ? AND rule_id = ?',
    )
    .get(userId, tradeId, ruleId);
  return tradeCheckRowToAPI(row);
}

// --- Daily Rule Checks ---

export async function getDailyRuleChecks(
  db: Db,
  userId: string,
  date: string,
): Promise<DailyRuleCheckAPI[]> {
  const rows = db
    .prepare('SELECT * FROM daily_rule_checks WHERE user_id = ? AND check_date = ?')
    .all(userId, date);
  return rows.map(dailyCheckRowToAPI);
}

export async function getAllDailyRuleChecks(
  db: Db,
  userId: string,
): Promise<DailyRuleCheckAPI[]> {
  const rows = db
    .prepare('SELECT * FROM daily_rule_checks WHERE user_id = ?')
    .all(userId);
  return rows.map(dailyCheckRowToAPI);
}

export async function upsertDailyRuleCheck(
  db: Db,
  userId: string,
  ruleId: string,
  date: string,
  followed: boolean,
): Promise<DailyRuleCheckAPI> {
  assertRule(db,userId,ruleId,'day');
  db.prepare(
    `INSERT INTO daily_rule_checks (id, user_id, rule_id, check_date, followed)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, rule_id, check_date) DO UPDATE SET followed = excluded.followed`,
  ).run(generateId(), userId, ruleId, date, followed ? 1 : 0);

  const row = db
    .prepare(
      'SELECT * FROM daily_rule_checks WHERE user_id = ? AND rule_id = ? AND check_date = ?',
    )
    .get(userId, ruleId, date);
  return dailyCheckRowToAPI(row);
}
