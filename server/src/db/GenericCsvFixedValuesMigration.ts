import type {Db} from './connection';

// Additive, account-only storage; no historical evidence or journal updates.
export function migrateGenericCsvFixedValues(db:Db){
 const columns=db.prepare('PRAGMA table_info(csv_generic_accounts)').all() as {name:string}[];
 if(!columns.some(c=>c.name==='fixed_values_json'))db.exec("ALTER TABLE csv_generic_accounts ADD COLUMN fixed_values_json TEXT NOT NULL DEFAULT '{}' CHECK(length(fixed_values_json)<=65536 AND json_valid(fixed_values_json) AND json_type(fixed_values_json)='object')");
}
