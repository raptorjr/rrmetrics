import {joinMovedTradeZella} from './TradeZellaMove';
import {syncTopstepCsv,hasCsvBinding,linkedMessage} from './TopstepJournal';
import {readTopstepPositionAliases,missingAliasMessage,staleAliasMessage} from './TopstepPositionAliases';
import type { Db } from '../db/connection';
import type { ProjectXTradeLeg, ReconstructedPosition } from './ProjectXReconstruction';
import { reconstructProjectXPositions } from './ProjectXReconstruction';

export interface ProjectXRawTrade extends ProjectXTradeLeg {}

export interface ProjectXSyncResult {
  rawLegs: number;
  positions: number;
  newTradesImported: number;
  openPositions: number;
  warnings: string[];
  reinstatedVoidedOrders: number;
}

/**
 * Persist the latest complete broker history and rebuild this connection's
 * imported positions. Raw trade IDs are the source of truth; position rows
 * are a replaceable projection of that source.
 */
export function reconcileProjectXHistory(
  db: Db,
  userId: string,
  connectionId: string,
  trades: ProjectXRawTrade[],
  accountNames: Map<number, string>,
  contractNames: Record<string, string>,
  multiplier: number,
  connectionIsEval: boolean,
  selectedAccountIds: number[],
  reinstatedVoidedOrderKeys: Set<string> = new Set(),
  accountSettings: Record<string, { type: 'evaluation' | 'xfa' | 'live_funded' | 'other'; displayName: string; currencyCode?: string }> = {},
  appendOnly = false,
): ProjectXSyncResult {
  const now = new Date().toISOString();

  const upsertLeg = db.prepare(`
    INSERT INTO projectx_trade_legs (
      broker_connection_id, account_id, trade_id, contract_id,
      creation_timestamp, voided, raw_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(broker_connection_id, account_id, trade_id) DO UPDATE SET
      contract_id = excluded.contract_id,
      creation_timestamp = excluded.creation_timestamp,
      voided = excluded.voided,
      raw_json = excluded.raw_json,
      updated_at = excluded.updated_at
  `);

  const readLegs = db.prepare(`
    SELECT raw_json FROM projectx_trade_legs
    WHERE broker_connection_id = ?
    ORDER BY creation_timestamp, trade_id
  `);

  // Track the current projection IDs so unchanged positions can be updated
  // in place. This preserves tags, rule checks and other journal metadata.
  db.exec('CREATE TEMP TABLE IF NOT EXISTS projectx_current_position_ids (id TEXT PRIMARY KEY)');
  const clearCurrentIds = db.prepare('DELETE FROM projectx_current_position_ids');
  const rememberCurrentId = db.prepare('INSERT OR IGNORE INTO projectx_current_position_ids (id) VALUES (?)');
  const deleteStaleProjectionById = db.prepare(`
    DELETE FROM trades
    WHERE id = ? AND user_id = ? AND broker_connection_id = ? AND projectx_source = 'projectx'
  `);

  const insertPosition = db.prepare(`
    INSERT INTO trades (
      id, user_id, ticker, enter_time, exit_time, enter_price, exit_price,
      quantity, manual_pl, gross_pl, fees, commissions, currency_code, comments,
      projectx_trade_id, projectx_source, broker_connection_id, account,
      is_eval, created_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'projectx', ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      ticker = excluded.ticker,
      enter_time = excluded.enter_time,
      exit_time = excluded.exit_time,
      enter_price = excluded.enter_price,
      exit_price = excluded.exit_price,
      quantity = excluded.quantity,
      manual_pl = excluded.manual_pl,
      gross_pl = excluded.gross_pl,
      fees = excluded.fees,
      commissions = excluded.commissions,
      currency_code = excluded.currency_code,
      projectx_trade_id = excluded.projectx_trade_id,
      broker_connection_id = excluded.broker_connection_id,
      account = excluded.account,
      is_eval = excluded.is_eval
  `);

  const result = db.transaction(() => {
    for (const leg of trades) {
      upsertLeg.run(
        connectionId,
        leg.accountId,
        leg.id,
        leg.contractId,
        leg.creationTimestamp,
        leg.voided ? 1 : 0,
        JSON.stringify(leg),
        now,
      );
    }

    // Keep raw execution history for previously imported accounts, even when
    // they are later deselected or disappear from the broker's current account
    // list. Account selection controls future downloads, not historical retention.

    const stored = readLegs.all(connectionId) as Array<{ raw_json: string }>;
    const allLegs = stored.map(row => JSON.parse(row.raw_json) as ProjectXRawTrade);
    const reconstruction = reconstructProjectXPositions(allLegs, reinstatedVoidedOrderKeys);

    const csv = appendOnly?{ids:new Set<string>(),matched:new Set<string>(),warnings:[] as string[]}:syncTopstepCsv(db,userId,connectionId,allLegs,reinstatedVoidedOrderKeys,multiplier);
    if(appendOnly&&reconstruction.warnings.length)throw Error('Incomplete stream reconstruction');
    reconstruction.warnings.push(...csv.warnings);
    // Resolve aliases only after CSV reconciliation has had a chance to record
    // a freshly verified exact match. The canonical provider key stays unchanged.
    const aliases=readTopstepPositionAliases(db,userId,connectionId);
    const aliasByJournalId=new Map([...aliases.values()].map(a=>[a.journalTradeId,a]));
    const existingRows=db.prepare(`SELECT id,projectx_trade_id FROM trades WHERE user_id = ? AND broker_connection_id = ? AND projectx_source = 'projectx'`)
      .all(userId,connectionId) as Array<{id:string;projectx_trade_id:string|null}>;
    const existingPositionIds = new Set(existingRows.map(row=>row.id));
    // Older CSV-first rows may already carry an exact API key but lack the
    // newly introduced alias. Do not infer a match or generate a duplicate:
    // a complete reconciliation must prove the match and record the alias.
    const unaliasedKeys=new Set(existingRows.filter(r=>r.id.startsWith('tsx:')&&r.projectx_trade_id&&!aliasByJournalId.has(r.id))
      .map(r=>r.projectx_trade_id));
    let newTradesImported = 0;
    const currentPositionIds = new Set(csv.ids);
    clearCurrentIds.run();

    for (const position of reconstruction.positions) {
      const projectionId = `px:${connectionId}:${position.positionKey}`;
      const alias=aliases.get(projectionId);
      if(unaliasedKeys.has(projectionId))throw Error(missingAliasMessage);
      if (csv.matched.has(position.positionKey)) {
        if(alias&&!csv.ids.has(alias.journalTradeId))throw Error(missingAliasMessage);
        continue;
      }
      const rowId=alias?.journalTradeId??projectionId;
      const accountName = accountNames.get(position.accountId) || `ProjectX ${position.accountId}`;
      const ticker = contractNames[position.contractId] || position.contractId;
      const scaled: ReconstructedPosition = {
        ...position,
        quantity: position.quantity * multiplier,
        grossPL: position.grossPL * multiplier,
        fees: position.fees * multiplier,
        commissions: position.commissions * multiplier,
        netPL: position.netPL * multiplier,
      };

      rememberCurrentId.run(rowId);
      currentPositionIds.add(rowId);
      if(appendOnly&&existingPositionIds.has(rowId)){
        const old=db.prepare('SELECT enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,fees,commissions FROM trades WHERE id=?').get(rowId) as Record<string,unknown>;
        const expected={enter_time:position.enterTime,exit_time:position.exitTime,enter_price:position.enterPrice,exit_price:position.exitPrice,quantity:scaled.quantity,manual_pl:scaled.netPL,gross_pl:scaled.grossPL,fees:scaled.fees,commissions:scaled.commissions};
        if(Object.entries(expected).some(([k,v])=>old[k]!==v))throw Error('Stream event would revise existing journal position');
        continue;
      }
      if(appendOnly&&!trades.some(leg=>leg.accountId===position.accountId&&position.tradeIds.includes(leg.id)))throw Error('Stream event would backfill unrelated history');
      if (!existingPositionIds.has(rowId)) newTradesImported += 1;
      insertPosition.run(
        rowId,
        userId,
        ticker,
        position.enterTime,
        position.exitTime,
        position.enterPrice,
        position.exitPrice,
        scaled.quantity,
        scaled.netPL,
        scaled.grossPL,
        scaled.fees,
        scaled.commissions,
        (accountSettings[String(position.accountId)]?.currencyCode || 'USD').toUpperCase(),
        '',
        projectionId,
        connectionId,
        accountName,
        accountSettings[String(position.accountId)]
          ? (accountSettings[String(position.accountId)].type === 'evaluation' ? 1 : 0)
          : (Object.keys(accountSettings).length === 0 && (connectionIsEval || /EV/i.test(accountName)) ? 1 : 0),
        now,
      );
    }

    // Delete stale projections for instruments reconstructed successfully,
    // while retaining the previous snapshot only for instruments quarantined
    // by reconstruction warnings. A warning in one contract must not leave
    // unrelated contracts with stale rows indefinitely.
    const unsafePrefixes = reconstruction.unsafeInstrumentKeys.map(
      key => `px:${connectionId}:px:${key}:`,
    );
    for (const existingId of existingPositionIds) {
      if (currentPositionIds.has(existingId)) continue;
      if(appendOnly)throw Error('Stream event would remove existing journal position');
      const alias=aliasByJournalId.get(existingId);
      if (unsafePrefixes.some(prefix => (alias?.apiProjectionId??existingId).startsWith(prefix))) continue;
      if(alias)throw Error(staleAliasMessage);
      deleteStaleProjectionById.run(existingId, userId, connectionId);
    }
    if(newTradesImported)joinMovedTradeZella(db,userId);
    return { ...reconstruction, newTradesImported, rawLegCount: allLegs.length };
  })();

  return {
    rawLegs: result.rawLegCount,
    positions: result.positions.length,
    newTradesImported: result.newTradesImported,
    // The provider is only asked about the chosen accounts.
    openPositions: result.openPositions.filter(p => selectedAccountIds.includes(p.accountId)).length,
    warnings: result.warnings,
    reinstatedVoidedOrders: reinstatedVoidedOrderKeys.size,
  };
}


/**
 * Clear only this user's imported ProjectX projection and raw broker history.
 * The connection and encrypted credentials remain intact so it can be synced
 * again without reconnecting. All deletes and the sync timestamp reset are
 * committed atomically.
 */
export function clearProjectXImport(
  db: Db,
  userId: string,
  connectionId: string,
): { deletedPositions: number; deletedRawLegs: number } {
  const run = db.transaction(() => {
    if (!db.prepare('SELECT 1 FROM broker_connections WHERE id=? AND owner=?').get(connectionId,userId)) throw Error('Connection not found.');
    if (hasCsvBinding(db,userId,connectionId)) throw Error(linkedMessage);
    const deletedPositions = db.prepare(`
      DELETE FROM trades
      WHERE user_id = ? AND broker_connection_id = ? AND projectx_source = 'projectx'
    `).run(userId, connectionId).changes;

    const deletedRawLegs = db.prepare(`
      DELETE FROM projectx_trade_legs WHERE broker_connection_id = ?
    `).run(connectionId).changes;

    db.prepare(`
      UPDATE broker_connections SET last_sync_time = NULL, updated_at = ?
      WHERE id = ? AND owner = ?
    `).run(new Date().toISOString(), connectionId, userId);

    return { deletedPositions, deletedRawLegs };
  });

  return run();
}
