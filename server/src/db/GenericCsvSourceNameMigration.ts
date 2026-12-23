import type {Db} from './connection';

// NULL retains the original display-name matching behavior on old accounts.
// A later rename freezes that previous source name without historical edits.
export function migrateGenericCsvSourceName(db:Db){
 const columns=db.prepare('PRAGMA table_info(csv_generic_accounts)').all() as {name:string}[];
 if(!columns.some(c=>c.name==='source_account_name'))db.exec("ALTER TABLE csv_generic_accounts ADD COLUMN source_account_name TEXT CHECK(source_account_name IS NULL OR (length(source_account_name) BETWEEN 1 AND 250 AND source_account_name=trim(source_account_name)))");
}
