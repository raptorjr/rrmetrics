import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import { requiresLogin } from '../middleware/auth';
import { generateId } from '../utils/id';
import {
  importTradeZella,
  previewTradeZella,
  readAccountSettings,
  TradeZellaInputError,
} from '../services/TradeZellaJournal';

import { listMoveTargets, moveTradeZella, previewMove, separateTradeZella, TradeZellaMoveError } from '../services/TradeZellaMove';

type HonoEnv = { Bindings: Env; Variables: AuthContext };
const tradezella = new Hono<HonoEnv>();

tradezella.get('/api/tradezella/accounts', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const accounts = db.prepare(
    `SELECT a.source_account_name AS sourceAccountName, a.display_name AS displayName,
            a.currency_code AS currencyCode, a.is_eval AS isEval, a.match_account AS matchAccount,
            (SELECT COUNT(DISTINCT m.trade_id) FROM tradezella_imported_trades m
             JOIN trades t ON t.id = m.trade_id
             WHERE m.user_id = a.user_id AND m.source_account_name = a.source_account_name
               AND t.tradovate_source = 'tradezella') AS importedTrades,
            (SELECT COUNT(DISTINCT m.trade_id) FROM tradezella_imported_trades m
             JOIN trades t ON t.id = m.trade_id
             WHERE m.user_id = a.user_id AND m.source_account_name = a.source_account_name
               AND t.tradovate_source != 'tradezella') AS linkedTrades
     FROM tradezella_accounts a WHERE a.user_id = ? ORDER BY a.source_account_name`,
  ).all(user.id);
  const rrAccounts = db.prepare('SELECT DISTINCT account FROM trades WHERE user_id = ? AND tradovate_source != \'csv-test\' AND account IS NOT NULL AND account != \'\' ORDER BY account').all(user.id).map((row: any) => row.account);
  return c.json({ accounts, rrAccounts });
});

tradezella.post('/api/tradezella/accounts', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const body = await c.req.json();
  const accounts = readAccountSettings(body.accounts);
  if (!accounts) return c.json({ error: 'Account names, display names, supported currencies and Eval settings are required.' }, 400);

  const upsert = db.prepare(
    `INSERT INTO tradezella_accounts (id, user_id, source_account_name, display_name, currency_code, is_eval, match_account)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, source_account_name) DO UPDATE SET
       display_name = excluded.display_name,
       currency_code = excluded.currency_code,
       is_eval = excluded.is_eval,
       match_account = excluded.match_account`,
  );
  const save = db.transaction(() => {
    for (const account of accounts) upsert.run(
      generateId(), user.id, account.sourceAccountName, account.displayName,
      account.currencyCode, account.isEval ? 1 : 0, account.matchAccount,
    );
  });
  save();
  return c.json({ saved: accounts.length });
});

for (const [path, run] of [['preview', previewTradeZella], ['import', importTradeZella]] as const) {
  tradezella.post(`/api/tradezella/${path}`, requiresLogin, async (c) => {
    try {
      return c.json(run(c.get('db'), c.get('user').id, await c.req.json()));
    } catch (error: any) {
      if (error instanceof TradeZellaInputError) return c.json({ error: error.message }, 400);
      console.error(`TradeZella ${path} error:`, error);
      return c.json({ error: `The TradeZella ${path} failed.` }, 500);
    }
  });
}

const moves = [['preview', previewMove], ['apply', moveTradeZella], ['separate', separateTradeZella]] as const;
tradezella.get('/api/tradezella/move/targets', requiresLogin, c => c.json({ targets: listMoveTargets(c.get('db'), c.get('user').id) }));
for (const [step, run] of moves) {
  tradezella.post(`/api/tradezella/move/${step}`, requiresLogin, async (c) => {
    try {
      return c.json(run(c.get('db'), c.get('user').id, await c.req.json()));
    } catch (error: any) {
      if (error instanceof TradeZellaMoveError) return c.json({ error: error.message }, 400);
      console.error(`TradeZella move ${step} error:`, error);
      return c.json({ error: 'The account could not be moved. Nothing was changed.' }, 500);
    }
  });
}

export default tradezella;
