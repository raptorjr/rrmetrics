import type {Db} from './connection';
// Adds the account size and makes the trader's own limit optional (owner
// approval 2026-12-29). SQLite cannot relax a CHECK in place, so this one small
// table is rebuilt from the canonical schema and every row is copied.
export function migrateLiveTradingSize(db:Db,schema:string){
 const columns=(db.prepare('PRAGMA table_info(live_trading_accounts)').all() as {name:string}[]).map(c=>c.name);
 if(!columns.length||columns.includes('account_size'))return;
 const prefix='CREATE TABLE IF NOT EXISTS live_trading_accounts (',start=schema.indexOf(prefix),end=schema.indexOf('\n);',start);
 if(start<0||end<0)throw Error('Live trading accounts schema definition missing.');
 const next=schema.slice(start,end+3).replace(prefix,'CREATE TABLE live_trading_accounts_next (');
 db.transaction(()=>{
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE tbl_name='live_trading_accounts' AND type IN ('index','trigger') AND sql IS NOT NULL").get())throw Error('Unexpected live trading accounts extension. Migration halted.');
  db.exec(next);
  db.exec('INSERT INTO live_trading_accounts_next(broker_connection_id,account_id,enabled,max_tenths) SELECT broker_connection_id,account_id,enabled,max_tenths FROM live_trading_accounts');
  const count=(table:string)=>db.prepare('SELECT COUNT(*) FROM '+table).pluck().get();
  if(count('live_trading_accounts')!==count('live_trading_accounts_next'))throw Error('Live trading accounts row count differs.');
  db.exec('DROP TABLE live_trading_accounts;ALTER TABLE live_trading_accounts_next RENAME TO live_trading_accounts;');
 }).immediate();
}
