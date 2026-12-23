import type {Db} from './connection';

// Which provider the user filed this CSV account under. Existing accounts stay
// under Generic CSV; no journal, format or import evidence changes.
export function migrateGenericCsvProvider(db:Db){
 const columns=db.prepare('PRAGMA table_info(csv_generic_accounts)').all() as {name:string}[];
 if(!columns.some(c=>c.name==='provider_key'))db.exec("ALTER TABLE csv_generic_accounts ADD COLUMN provider_key TEXT NOT NULL DEFAULT 'generic' CHECK(length(provider_key) BETWEEN 1 AND 50)");
}
