import {hasCsvBinding,linkedMessage} from '../services/TopstepJournal';
import { recordProviderActiveAccounts } from '../services/account-inactivity';
import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import * as brokerDb from '../db/broker-connections';
import * as pxConnDb from '../db/projectx-connections';
import * as tradesDb from '../db/trades';
import { encrypt, decrypt } from '../utils/crypto';
import { ProjectXAPI } from '../services/ProjectXAPI';
import {ProjectXBudgetError,projectXGeneralBudget} from '../services/ProjectXRequestBudget';
import { findFullyFilledVoidedOrderOverrides, mergeVoidedOrderOverrides, reconstructProjectXPositions } from '../services/ProjectXReconstruction';
import { clearProjectXImport, reconcileProjectXHistory } from '../services/ProjectXSync';
import { requiresLogin } from '../middleware/auth';
import { getDb } from '../db/connection';
import {liveProviderEnabled,setLiveProviderEnabled} from '../db/live-preferences';
import {backgroundProjectXImports} from '../services/ProjectXBackgroundImport';
import {readImportWake} from '../services/ProjectXImportWake';
import {projectXContractTicker} from '../services/ProjectXTradeIdentity';
import {chooseJournalAccounts,historyFetched,historyPlan,journalAccountNames,lastJournalTrade,listJournalAccounts,rememberAccounts,type AccountSettings,type ProviderAccount} from '../services/ProjectXJournalAccounts';
import {streamImportRevision,verifyStreamLegs,clearStreamImport,invalidateStreamImport} from '../services/ProjectXStreamImport';

type HonoEnv = {
  Bindings: Env;
  Variables: AuthContext;
};

const projectx = new Hono<HonoEnv>();
const activeSyncs = new Set<string>();

/**
 * POST /api/projectx/connect
 * Authenticate with ProjectX, create broker_connection + projectx_connection,
 * store encrypted credentials.
 */
projectx.post(
  '/api/projectx/connect',
  requiresLogin,
  async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const { username, apiKey } = body as { username?: string; apiKey?: string };

    if (!username || !apiKey) {
      return c.json({ error: 'Username and API key are required' }, 400);
    }

    const serviceClient = getDb();

    const limit = Infinity;

    try {
      const api = new ProjectXAPI();
      const token = await api.authenticate(username, apiKey);

      // Fetch accounts to return to client
      const accounts = await api.getAccounts(token);

      // Create parent broker_connection with limit check (returns UUID string)
      const connectionId = await brokerDb.createWithLimitCheck(
        serviceClient,
        user.id,
        'projectx',
        'live', // ProjectX is always live
        `TopstepX — ${username}`,
        limit,
      );

      // Create child projectx_connection with encrypted credentials
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      await pxConnDb.create(serviceClient, connectionId, {
        username,
        api_key: await encrypt(apiKey, c.env.ENCRYPTION_KEY),
        access_token: await encrypt(token, c.env.ENCRYPTION_KEY),
        token_expires_at: expiresAt,
      });

      return c.json({ message: 'Connected successfully', accounts, connectionId });
    } catch (err: any) {
      console.error('ProjectX connect error:', err.message);
      return c.json({ error: `Failed to connect: ${err.message}` }, 400);
    }
  },
);

// Local-only journal observer. No account API, token renewal or broker request.
projectx.get('/api/projectx/journal-status',requiresLogin,async c=>{
 const db=getDb(),owner=c.get('user').id;
 const connections=[];
 for(const bc of await brokerDb.findByOwnerAndBroker(db,owner,'projectx')){
  const px=await pxConnDb.findByBrokerConnectionId(db,bc.id);
  connections.push({connectionId:bc.id,lastSyncTime:bc.last_sync_time,streamJournalRevision:streamImportRevision(db,bc.id),autoSyncLastAttemptAt:px?.auto_sync_last_attempt_at??null,autoSyncStartedAt:px?.auto_sync_started_at??null,autoSyncLastResult:px?.auto_sync_last_result??null});
 }
 return c.json({connections});
});

/**
 * GET /api/projectx/status
 * Returns all ProjectX connections for the user with their status,
 * plus overall connection usage and limits.
 */
projectx.get(
  '/api/projectx/status',
  requiresLogin,
  async (c) => {
    const user = c.get('user');
    const serviceClient = getDb();

    try {
      // Fetch all ProjectX connections for user
      const brokerConns = await brokerDb.findByOwnerAndBroker(serviceClient, user.id, 'projectx');

      // Total count across ALL brokers for limit tracking
      const totalCount = await brokerDb.countByOwner(serviceClient, user.id);


      // Build status for each connection
      const connections = [];
      for (const bc of brokerConns) {
        const pxConn = await pxConnDb.findByBrokerConnectionId(serviceClient, bc.id);
        const hasToken = !!pxConn?.access_token;

        let tokenExpired = false;
        if (hasToken && pxConn?.token_expires_at) {
          tokenExpired = new Date(pxConn.token_expires_at) < new Date();
        }

        let accounts: ProviderAccount[] | null = null;

        // If connected (or expired but has credentials), try to fetch accounts
        if (hasToken && pxConn) {
          try {
            const api = new ProjectXAPI();
            let token = await decrypt(pxConn.access_token!, c.env.ENCRYPTION_KEY);

            // Re-auth if expired and we have stored credentials
            if (tokenExpired && pxConn.username && pxConn.api_key) {
              const apiKey = await decrypt(pxConn.api_key, c.env.ENCRYPTION_KEY);
              token = await api.authenticate(pxConn.username, apiKey);
              const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
              await pxConnDb.updateByBrokerConnectionId(serviceClient, bc.id, {
                access_token: await encrypt(token, c.env.ENCRYPTION_KEY),
                token_expires_at: expiresAt,
              });
              tokenExpired = false;
            }

            accounts = await api.getAccounts(token);
            recordProviderActiveAccounts(serviceClient, user.id, bc.id, Object.keys(pxConn.account_settings ?? {}), accounts.map(a => a.id));
          } catch {
            // If fetching accounts fails, still return status
          }
        }

        connections.push({
          connectionId: bc.id,
          environment: bc.environment,
          label: bc.label,
          configured: hasToken && !tokenExpired,
          expired: hasToken && tokenExpired,
          liveEnabled: liveProviderEnabled(serviceClient,bc.id),
          setupCompleted: !!(pxConn as any)?.setup_completed,
          lastSyncTime: bc.last_sync_time,
          autoSyncEnabled: pxConn?.auto_sync_enabled || false,
          autoSyncEventsEnabled: !!pxConn?.auto_sync_events_enabled,
          autoSyncEventPending: !!pxConn?.auto_sync_events_enabled&&!!readImportWake(serviceClient,bc.id)?.pending,
          autoSyncEventState: pxConn?.auto_sync_events_enabled?backgroundProjectXImports(serviceClient,c.env.ENCRYPTION_KEY).status(bc.id):'disabled',
          autoSyncStartedAt: pxConn?.auto_sync_started_at || null,
          autoSyncLastAttemptAt: pxConn?.auto_sync_last_attempt_at || null,
          autoSyncLastError: pxConn?.auto_sync_last_error || null,
          autoSyncLastResult: pxConn?.auto_sync_last_result || null,
          lastTradeTime: lastJournalTrade(serviceClient, user.id, bc.id),
          accounts: listJournalAccounts(serviceClient, user.id, bc.id, { selected: pxConn?.selected_accounts ?? [], settings: (pxConn?.account_settings ?? {}) as AccountSettings, setupCompleted: !!(pxConn as any)?.setup_completed }, accounts),
        });
      }

      return c.json({
        connections,
        connectionsUsed: totalCount,
        connectionLimit: null,
        canUseBrokerSync: true,
      });
    } catch (err: any) {
      console.error('ProjectX status error:', err.message);
      return c.json({ error: 'Failed to get TopstepX status' }, 500);
    }
  },
);

/**
 * POST /api/projectx/accounts
 * Choose which accounts the journal follows, at setup or later. Unticking an
 * account only stops new imports; its trades stay.
 */
projectx.post(
  '/api/projectx/accounts',
  requiresLogin,
  async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const { connectionId } = (body ?? {}) as { connectionId?: string };
    if (!connectionId) return c.json({ error: 'Missing connectionId' }, 400);
    try {
      const db = getDb();
      const connection = await brokerDb.findById(db, connectionId);
      if (!connection || connection.owner !== user.id || connection.broker !== 'projectx') return c.json({ error: 'TopstepX connection not found' }, 404);
      const before = await pxConnDb.findByBrokerConnectionId(db, connectionId);
      if (!before?.access_token) return c.json({ error: 'TopstepX is not connected' }, 400);
      // Names of accounts RR has not seen before come from TopstepX itself.
      let provider: ProviderAccount[] = [];
      try { provider = await new ProjectXAPI().getAccounts(await decrypt(before.access_token, c.env.ENCRYPTION_KEY)); } catch {/* known accounts can still be changed */}
      // A running import works with the previous choice; let it finish first.
      for (let i = 0; i < 40 && activeSyncs.has(connectionId); i++) await new Promise(resolve => setTimeout(resolve, 500));
      if (activeSyncs.has(connectionId)) return c.json({ error: 'An import is running. Try again when it is finished.' }, 409);
      const px = await pxConnDb.findByBrokerConnectionId(db, connectionId);
      if (!px) return c.json({ error: 'TopstepX connection not found' }, 404);
      const setupCompleted = !!(px as any).setup_completed;
      const next = chooseJournalAccounts({ selected: px.selected_accounts ?? [], settings: (px.account_settings ?? {}) as AccountSettings, setupCompleted }, body, provider);
      if (!next) return c.json({ error: 'Choose at least one of your TopstepX accounts.' }, 400);
      invalidateStreamImport(db, connectionId);
      // Accounts the user saw here and left out are not "new" later.
      const settings = rememberAccounts(next.settings, provider, false);
      await pxConnDb.updateByBrokerConnectionId(db, connectionId, {
        selected_accounts: next.selected, account_settings: settings, setup_completed: true,
        // The first choice also starts automatic imports; they can be turned off.
        ...(setupCompleted ? {} : { auto_sync_enabled: true, auto_sync_events_enabled: true, auto_sync_interval_minutes: 5, auto_sync_next_at: new Date(Date.now() + 10 * 60_000).toISOString(), last_full_sync_time: null }),
      });
      return c.json({ message: 'Accounts saved', pending: next.selected.filter(id => next.settings[id]?.historyPending) });
    } catch (err: any) {
      console.error('ProjectX accounts save error:', err.message);
      return c.json({ error: 'Failed to save account settings' }, 500);
    }
  },
);

/**
 * POST /api/projectx/eval
 * Toggle the is_eval flag on a ProjectX broker connection.
 */
projectx.post(
  '/api/projectx/eval',
  requiresLogin,
  async (c) => {
    const user = c.get('user');
    const body = await c.req.json();
    const { connectionId, isEval } = body as {
      connectionId?: string;
      isEval?: boolean;
    };

    if (!connectionId || typeof isEval !== 'boolean') {
      return c.json({ error: 'Missing connectionId or isEval' }, 400);
    }

    const serviceClient = getDb();
    const connection = await brokerDb.findById(serviceClient, connectionId);
    if (!connection || connection.owner !== user.id) {
      return c.json({ error: 'Connection not found' }, 404);
    }

    await brokerDb.updateById(serviceClient, connectionId, { is_eval: isEval });

    return c.json({ message: `Eval ${isEval ? 'enabled' : 'disabled'}` });
  },
);

projectx.post('/api/projectx/live-settings', requiresLogin, async c=>{
 const body=await c.req.json().catch(()=>null),id=body?.connectionId,enabled=body?.enabled;
 if(typeof id!=='string'||!id||id.length>128||typeof enabled!=='boolean')return c.json({error:'Invalid Live preference.'},400);
 const db=getDb(),connection=await brokerDb.findById(db,id);
 if(!connection||connection.owner!==c.get('user').id||connection.broker!=='projectx')return c.json({error:'TopstepX connection not found.'},404);
 setLiveProviderEnabled(db,id,enabled);
 return c.json({enabled});
});
projectx.post('/api/projectx/auto-sync', requiresLogin, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { connectionId, enabled } = body as { connectionId?: string; enabled?: boolean };
  if (!connectionId || typeof enabled !== 'boolean') return c.json({ error: 'Missing connectionId or enabled' }, 400);
  const db = getDb();
  const connection = await brokerDb.findById(db, connectionId);
  if (!connection || connection.owner !== user.id || connection.broker !== 'projectx') return c.json({ error: 'TopstepX connection not found' }, 404);
  const pxConn = await pxConnDb.findByBrokerConnectionId(db, connectionId);
  if (!pxConn?.access_token) return c.json({ error: 'TopstepX is not connected' }, 400);
  // One choice: import when a trade happens. RR checks every 5 minutes by
  // itself while the live connection is down.
  await pxConnDb.updateByBrokerConnectionId(db, connectionId, { auto_sync_enabled: enabled, auto_sync_events_enabled: enabled, auto_sync_interval_minutes: 5, auto_sync_next_at: enabled ? new Date().toISOString() : null, auto_sync_last_error: null });
  return c.json({ message: enabled ? 'Trades are imported automatically' : 'Automatic import is off' });
});

/**
 * POST /api/projectx/sync
 * Import trades. The first import, a newly chosen account and an explicit request
 * fetch all history; other imports go back 24 hours before the last successful one.
 */
projectx.post(
  '/api/projectx/sync',
  requiresLogin,
  async (c) => {
    const user = c.get('user');
    const db = c.get('db');
    const body = await c.req.json();
    const { connectionId, fullHistory: forceFullHistory, forceIncremental,eventTriggered } = body as {
      connectionId?: string;
      fullHistory?: boolean;
      forceIncremental?: boolean;
      eventTriggered?: boolean;
    };

    if (!connectionId) {
      return c.json({ error: 'Missing connectionId' }, 400);
    }

    if (activeSyncs.has(connectionId)) return c.json({ error: 'A sync is already running for this TopstepX connection' }, 409);
    activeSyncs.add(connectionId);
    try {
      const serviceClient = getDb();
      const brokerConn = await brokerDb.findById(serviceClient, connectionId);
      if (!brokerConn || brokerConn.owner !== user.id) {
        return c.json({ error: 'Connection not found' }, 404);
      }

      const pxConn = await pxConnDb.findByBrokerConnectionId(serviceClient, connectionId);
      if (!pxConn?.access_token) {
        return c.json({ error: 'TopstepX is not connected for this connection' }, 400);
      }

      const selectedAccounts: number[] = pxConn.selected_accounts || [];
      if (selectedAccounts.length === 0) {
        return c.json({ error: 'No accounts selected for sync' }, 400);
      }

      invalidateStreamImport(db,connectionId);
      // Import traffic yields to active trading. Do not start or commit
      // partial history when the shared budget defers provider traffic.
      const wait=projectXGeneralBudget.backgroundWait();
      if(wait.retryAfterMs>0)throw new ProjectXBudgetError(wait.source,'Trade/search',wait.retryAfterMs);
      const api = new ProjectXAPI('background');
      let token: string;
      try {
        token = await decrypt(pxConn.access_token, c.env.ENCRYPTION_KEY);
        if (
          pxConn.token_expires_at &&
          new Date(pxConn.token_expires_at) < new Date()
        ) {
          if (eventTriggered===true||!pxConn.username || !pxConn.api_key) {
            return c.json(
              { error: 'TopstepX session expired. Please reconnect your account.', expired: true },
              401,
            );
          }
          const apiKey = await decrypt(pxConn.api_key, c.env.ENCRYPTION_KEY);
          token = await api.authenticate(pxConn.username, apiKey);
          const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
          await pxConnDb.updateByBrokerConnectionId(serviceClient, connectionId, {
            access_token: await encrypt(token, c.env.ENCRYPTION_KEY),
            token_expires_at: expiresAt,
          });
        }
      } catch (error) {
        if(error instanceof ProjectXBudgetError)throw error;
        return c.json(
          { error: 'TopstepX session expired. Please reconnect your account.', expired: true },
          401,
        );
      }

      // A copytrade connection imports the configured lead account and applies
      // the multiplier to reconstructed position size and P&L.
      const accountsToSync = pxConn.copytrade_config
        ? [pxConn.copytrade_config.leadAccountId]
        : selectedAccounts;
      const firstImport = !brokerConn.last_sync_time;
      const isFullHistory = forceIncremental === true
        ? false
        : forceFullHistory === true || firstImport;
      const plan = historyPlan(accountsToSync, (pxConn.account_settings ?? {}) as AccountSettings, brokerConn.last_sync_time ?? null, isFullHistory);
      const multiplier = pxConn.copytrade_config?.multiplier || 1;

      const accounts = await api.getAccounts(token);
      // Persist the broker-provided name independently from the editable local display name.
      const settings = rememberAccounts((pxConn.account_settings ?? {}) as AccountSettings, accounts, !!(pxConn as any).setup_completed);
      await pxConnDb.updateByBrokerConnectionId(serviceClient, connectionId, { account_settings: settings });
      recordProviderActiveAccounts(serviceClient, user.id, connectionId, Object.keys(settings), accounts.map(a => a.id));
      const accountNames = journalAccountNames(settings, accounts);

      const allTrades: import('../services/ProjectXAPI').Trade[] = [];
      const allOrders: import('../services/ProjectXAPI').ProjectXOrder[] = [];
      const orderCheckErrors: string[] = [];
      const orderCheckSuccessfulAccountIds = new Set<number>();
      const brokerOpenPositions: Array<{
        accountId: number;
        accountName: string;
        contractId: string;
        type: number;
        size: number;
        averagePrice: number;
        creationTimestamp: string;
      }> = [];
      const positionCheckErrors: string[] = [];

      for (const accountId of accountsToSync) {
        const historyStart = plan.start(accountId);
        const history = await api.searchTrades(token, accountId, historyStart);
        allTrades.push(...history.map(trade => ({
          ...trade,
          commissions: trade.commissions ?? null,
          fillId: trade.fillId ?? null,
        })));

        // Orders are an independent cross-check. Only orders whose entire
        // trade-leg set is voided but whose filled quantity matches exactly
        // can qualify for the narrow simulated-history reconciliation.
        try {
          const orderHistory = await api.searchOrders(token, accountId, historyStart);
          allOrders.push(...orderHistory);
          orderCheckSuccessfulAccountIds.add(accountId);
        } catch (error: any) {
          if(error instanceof ProjectXBudgetError)throw error;
          // The normal trade import can still proceed safely without this
          // optional cross-check; anomalous voided legs remain quarantined.
          orderCheckErrors.push(`Account ${accountId}: ${error.message}`);
        }

        // Independently query the broker's live position snapshot. This helps
        // distinguish a reconstruction problem from a genuinely open position.
        try {
          const currentPositions = await api.searchOpenPositions(token, accountId);
          brokerOpenPositions.push(...currentPositions.map(position => ({
            ...position,
            accountName: accountNames.get(accountId) || `TopstepX ${accountId}`,
          })));
        } catch (error: any) {
          if(error instanceof ProjectXBudgetError)throw error;
          positionCheckErrors.push(`Account ${accountId}: ${error.message}`);
        }
      }

      // Rebuild from all locally stored legs, not just the incremental response.
      // This preserves complete position history while only downloading recent broker data.
      const storedLegRows = db.prepare('SELECT raw_json FROM projectx_trade_legs WHERE broker_connection_id = ?').all(connectionId) as Array<{ raw_json: string }>;
      const mergedTrades = new Map<string, import('../services/ProjectXAPI').Trade>();
      for (const row of storedLegRows) {
        const trade = JSON.parse(row.raw_json) as import('../services/ProjectXAPI').Trade;
        // Trades of an account that is no longer ticked are rebuilt too, and
        // keep their market names.
        mergedTrades.set(`${trade.accountId}:${trade.id}`, trade);
      }
      for (const trade of allTrades) mergedTrades.set(`${trade.accountId}:${trade.id}`, trade);

      const freshOrderOverrides = findFullyFilledVoidedOrderOverrides([...mergedTrades.values()], allOrders);
      // Refresh override evidence only for accounts whose Orders history was
      // successfully queried. A full sync still covers only selected accounts;
      // deselected historical accounts must retain their previously verified
      // overrides because their raw executions remain part of reconstruction.
      // An incremental Orders query covers only the recent window. Its
      // missing historical orders must not revoke previously verified
      // overrides. Only a full-history query can replace account-wide evidence.
      const fullyRefreshedOrderAccountIds = new Set([...orderCheckSuccessfulAccountIds].filter(id => plan.complete.has(id)));
      const reinstatedOrderKeys = mergeVoidedOrderOverrides(
        pxConn.reinstated_order_keys || [],
        freshOrderOverrides,
        fullyRefreshedOrderAccountIds,
      );

      // Tickers come from the contract ID (CON.F.US.MGC.G27 -> MGC), the same
      // root the stream import uses; no per-contract provider lookup.
      const contractNames: Record<string, string> = {};
      for (const contractId of new Set([...mergedTrades.values()].map(trade => trade.contractId))) {
        contractNames[contractId] = projectXContractTicker(contractId);
      }

      const result = reconcileProjectXHistory(
        db,
        user.id,
        connectionId,
        allTrades,
        accountNames,
        contractNames,
        multiplier,
        brokerConn.is_eval,
        accountsToSync,
        reinstatedOrderKeys,
        settings,
      );

      verifyStreamLegs(db,connectionId,allTrades);
      const syncedAt = new Date().toISOString();
      await brokerDb.updateById(serviceClient, connectionId, { last_sync_time: syncedAt });
      const fullReconciliationCompleted = isFullHistory;
      await pxConnDb.updateByBrokerConnectionId(serviceClient, connectionId, {
        reinstated_order_keys: [...reinstatedOrderKeys],
        ...(fullReconciliationCompleted ? { last_full_sync_time: syncedAt } : {}),
        auto_sync_last_error: null,
      });
      // Read again: a name may have been changed while this import ran.
      const latest = await pxConnDb.findByBrokerConnectionId(serviceClient, connectionId);
      if (latest) await pxConnDb.updateByBrokerConnectionId(serviceClient, connectionId, { account_settings: historyFetched((latest.account_settings ?? {}) as AccountSettings, plan.complete) });

      const openPositionMismatch = positionCheckErrors.length === 0
        && brokerOpenPositions.length !== result.openPositions;
      const positionSummary = positionCheckErrors.length > 0
        ? ` Broker open-position check unavailable: ${positionCheckErrors.join('; ')}.`
        : openPositionMismatch
          ? ` IMPORTANT: TopstepX currently reports ${brokerOpenPositions.length} open position(s), but trade-history reconstruction reports ${result.openPositions}.`
          : ` TopstepX and trade-history reconstruction both report ${result.openPositions} open position(s).`;

      return c.json({
        message: `${isFullHistory ? 'Full-history reconciliation' : 'Incremental sync'}: ` + (result.warnings.length > 0
          ? `Partially imported ${result.positions} safe positions from ${result.rawLegs} execution legs. ${result.warnings.length} reconstruction warning(s); affected instrument history was held back.`
          : `Reconciled ${result.positions} positions from ${result.rawLegs} raw execution legs`)
          + (result.reinstatedVoidedOrders > 0
            ? ` Reconciled ${result.reinstatedVoidedOrders} fully filled order(s) whose trade legs were marked voided, based on the Orders API.`
            : '')
          + (orderCheckErrors.length > 0
            ? ` Order-history cross-check unavailable: ${orderCheckErrors.join('; ')}.`
            : '')
          + positionSummary,
        partial: result.warnings.length > 0,
        synced: result.positions,
        newTradesImported: result.newTradesImported,
        rawLegs: result.rawLegs,
        openPositions: result.openPositions,
        brokerOpenPositions: brokerOpenPositions.length,
        brokerOpenPositionDetails: brokerOpenPositions,
        openPositionMismatch,
        positionCheckErrors,
        warnings: result.warnings,
        syncMode: isFullHistory ? 'full' : 'incremental',
        historyStart: isFullHistory ? '2020-01-01T00:00:00Z' : plan.recent,
        fullReconciliationCompleted,
        lastFullSyncTime: fullReconciliationCompleted ? syncedAt : pxConn.last_full_sync_time,
      });
    } catch (err: any) {
      if(err instanceof ProjectXBudgetError){c.header('Retry-After',String(Math.ceil(err.retryAfterMs/1000)));return c.json({error:err.message,code:err.source==='provider'?'provider_rate_limited':'projectx_budget_deferred',retryAfterMs:err.retryAfterMs},429);}
      console.error('ProjectX sync error:', err.message);
      return c.json({ error: `Sync failed: ${err.message}` }, 500);
    } finally {
      activeSyncs.delete(connectionId);
    }
  },
);

/**
 * Read-only diagnostics for stored Topstep execution history.
 * Does not call the broker API or modify imported data.
 */
projectx.get('/api/projectx/reconstruction-diagnostics/:connectionId', requiresLogin, async (c) => {
  const user = c.get('user');
  const connectionId = c.req.param('connectionId');
  const db = getDb();
  const connection = await brokerDb.findById(db, connectionId);
  if (!connection || connection.owner !== user.id || connection.broker !== 'projectx') {
    return c.json({ error: 'TopstepX connection not found' }, 404);
  }

  try {
    const pxConn = await pxConnDb.findByBrokerConnectionId(db, connectionId);
    const rows = db.prepare(`
      SELECT account_id, trade_id, contract_id, creation_timestamp, raw_json
      FROM projectx_trade_legs
      WHERE broker_connection_id = ?
      ORDER BY account_id, contract_id, creation_timestamp, trade_id
    `).all(connectionId) as Array<{ account_id: number; trade_id: number; contract_id: string; creation_timestamp: string; raw_json: string }>;
    const legs = rows.map(row => JSON.parse(row.raw_json) as import('../services/ProjectXReconstruction').ProjectXTradeLeg);
    const reconstruction = reconstructProjectXPositions(legs, new Set(pxConn?.reinstated_order_keys || []));
    const legsById = new Map<number, typeof legs[number][]>();
    const legsByOrder = new Map<number, typeof legs[number][]>();
    for (const leg of legs) {
      legsById.set(leg.id, [...(legsById.get(leg.id) || []), leg]);
      legsByOrder.set(leg.orderId, [...(legsByOrder.get(leg.orderId) || []), leg]);
    }

    const groups = new Map<string, { accountId: number; contractId: string; type: string; count: number; examples: Array<{ warning: string; relatedLegs: Array<{ id: number; orderId: number; fillId: number | null; side: number; size: number; price: number; profitAndLoss: number | null; voided: boolean; time: string }> }> }>();
    for (const warning of reconstruction.warnings) {
      const legId = Number(warning.match(/leg (\d+)/i)?.[1]);
      const executionOrderId = Number(warning.match(/execution (\d+)/i)?.[1]);
      let related = Number.isFinite(legId) ? (legsById.get(legId) || []) : [];
      if (!related.length && Number.isFinite(executionOrderId)) related = legsByOrder.get(executionOrderId) || [];
      const leg = related[0];
      const accountId = leg?.accountId ?? 0;
      const contractId = leg?.contractId ?? 'unknown';
      const type = warning.startsWith('Unmatched closing') ? 'Unmatched closing leg'
        : warning.startsWith('Closing leg exceeds') ? 'Closing quantity exceeds open quantity'
        : warning.startsWith('Opening leg conflicts') ? 'Opening direction conflicts'
        : warning.startsWith('Mixed sides') ? 'Mixed sides in execution' : 'Other';
      const key = `${accountId}:${contractId}:${type}`;
      const group = groups.get(key) || { accountId, contractId, type, count: 0, examples: [] };
      group.count += 1;
      if (group.examples.length < 5) {
        const sample = related.length ? related : [];
        group.examples.push({
          warning,
          relatedLegs: sample.slice(0, 8).map(item => ({
            id: item.id, orderId: item.orderId, fillId: item.fillId, side: item.side,
            size: item.size, price: item.price, profitAndLoss: item.profitAndLoss,
            voided: item.voided, time: item.creationTimestamp,
          })),
        });
      }
      groups.set(key, group);
    }

    const accountSummary = new Map<number, { accountId: number; name: string; rawLegs: number; contracts: Set<string> }>();
    for (const leg of legs) {
      const entry = accountSummary.get(leg.accountId) || {
        accountId: leg.accountId,
        name: pxConn?.account_settings?.[String(leg.accountId)]?.displayName || `Topstep ${leg.accountId}`,
        rawLegs: 0,
        contracts: new Set<string>(),
      };
      entry.rawLegs += 1;
      entry.contracts.add(leg.contractId);
      accountSummary.set(leg.accountId, entry);
    }

    return c.json({
      readOnly: true,
      generatedAt: new Date().toISOString(),
      totalRawLegs: legs.length,
      uniqueAccounts: accountSummary.size,
      uniqueContracts: new Set(legs.map(leg => `${leg.accountId}:${leg.contractId}`)).size,
      reconstructedPositions: reconstruction.positions.length,
      openPositions: reconstruction.openPositions.length,
      warningCount: reconstruction.warnings.length,
      unsafeInstrumentCount: reconstruction.unsafeInstrumentKeys.length,
      accounts: [...accountSummary.values()].map(item => ({ ...item, contracts: item.contracts.size })),
      warningGroups: [...groups.values()].sort((a, b) => b.count - a.count),
      unsafeInstrumentKeys: reconstruction.unsafeInstrumentKeys,
    });
  } catch (error: any) {
    console.error('Topstep reconstruction diagnostics failed:', error);
    return c.json({ error: 'Could not analyse stored Topstep execution history' }, 500);
  }
});

/**
 * POST /api/projectx/clear
 * Remove this connection's imported ProjectX trades and raw execution history,
 * while preserving the connection credentials and selected account settings.
 */
projectx.post('/api/projectx/clear', requiresLogin, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { connectionId } = body as { connectionId?: string };

  if (!connectionId) {
    return c.json({ error: 'Missing connectionId' }, 400);
  }

  const db = getDb();
  const connection = await brokerDb.findById(db, connectionId);
  if (!connection || connection.owner !== user.id || connection.broker !== 'projectx') {
    return c.json({ error: 'TopstepX connection not found' }, 404);
  }

  try {
    if(hasCsvBinding(db,user.id,connectionId))return c.json({error:linkedMessage},409);
    const result = clearProjectXImport(db, user.id, connectionId);
    clearStreamImport(db,connectionId);
    await pxConnDb.updateByBrokerConnectionId(db, connectionId, { last_full_sync_time: null, reinstated_order_keys: [] });
    return c.json({
      message: 'TopstepX imported data cleared. Your connection and account settings are unchanged.',
      deletedPositions: result.deletedPositions,
      deletedRawLegs: result.deletedRawLegs,
    });
  } catch (err: any) {
    console.error('ProjectX clear error:', err.message);
    return c.json({ error: 'Failed to clear TopstepX imported data' }, 500);
  }
});

/**
 * DELETE /api/projectx/connections/:connectionId
 * Deletes a broker connection and its child projectx_connection (cascade).
 */
projectx.delete('/api/projectx/connections/:connectionId', requiresLogin, async (c) => {
  const user = c.get('user');
  const connectionId = c.req.param('connectionId');
  const serviceClient = getDb();

  try {
    if(hasCsvBinding(serviceClient,user.id,connectionId))return c.json({error:linkedMessage},409);
    await brokerDb.deleteById(serviceClient, connectionId, user.id);
    return c.json({ message: 'Connection deleted' });
  } catch (err: any) {
    return c.json({ error: `Failed to delete connection: ${err.message}` }, 500);
  }
});

export default projectx;
