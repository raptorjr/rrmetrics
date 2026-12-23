import type {Db} from './connection';

// Explicit account rates only; no trade or historical evidence changes.
export function migrateGenericCsvMarketRates(db:Db){
 const columns=db.prepare('PRAGMA table_info(csv_generic_accounts)').all() as {name:string}[];
 if(!columns.some(c=>c.name==='market_rates_json'))db.exec("ALTER TABLE csv_generic_accounts ADD COLUMN market_rates_json TEXT NOT NULL DEFAULT '{}' CHECK(length(market_rates_json)<=65536 AND json_valid(market_rates_json) AND json_type(market_rates_json)='object')");
}
