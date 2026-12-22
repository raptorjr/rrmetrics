import type {Db} from './connection';

// Use the canonical schema for both fresh installs and this narrow rebuild.
// Keep foreign keys enabled, copy the child first, and never drop the old
// parent while its original pending rows still reference it.
export function migrateCsvFolderMonitoring(db:Db,schema:string){
 const columns=(db.prepare('PRAGMA table_info(csv_folder_watches)').all() as {name:string}[]).map(c=>c.name);
 if(columns.includes('mode')&&columns.includes('browser_owner'))return;
 if(columns.includes('mode')||columns.includes('browser_owner'))throw Error('Unexpected CSV folder schema. Migration halted.');
 const definition=(name:string)=>{
  const prefix='CREATE TABLE IF NOT EXISTS '+name+' (',start=schema.indexOf(prefix),end=schema.indexOf('\n);',start);
  if(start<0||end<0)throw Error('CSV folder schema definition missing.');
  return schema.slice(start,end+3);
 };
 const watches=definition('csv_folder_watches').replace('CREATE TABLE IF NOT EXISTS csv_folder_watches','CREATE TABLE csv_folder_watches_next');
 const pending=definition('csv_folder_pending_files').replace('CREATE TABLE IF NOT EXISTS csv_folder_pending_files','CREATE TABLE csv_folder_pending_files_next')
  .replace('REFERENCES csv_folder_watches(','REFERENCES csv_folder_watches_next(');
 db.transaction(()=>{
  // Refuse an unknown local custom trigger/index rather than discard it.
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE tbl_name IN ('csv_folder_watches','csv_folder_pending_files') AND type IN ('index','trigger') AND sql IS NOT NULL").get())
   throw Error('Unexpected CSV folder schema extension. Migration halted.');
  db.exec(watches);db.exec(pending);
  const watchFields='user_id,provider,source_account_key,folder_key,root_key,enabled,last_scan_at,last_error';
  const pendingFields='user_id,provider,source_account_key,content_sha256,filename,byte_count,payload,kind,status,message,attempt_key,first_seen_at,updated_at';
  db.exec(`INSERT INTO csv_folder_watches_next(${watchFields},mode) SELECT ${watchFields},'background' FROM csv_folder_watches;
    INSERT INTO csv_folder_pending_files_next(${pendingFields}) SELECT ${pendingFields} FROM csv_folder_pending_files;`);
  for(const name of ['csv_folder_watches','csv_folder_pending_files']){
   const count=(table:string)=>db.prepare('SELECT COUNT(*) FROM '+table).pluck().get();
   if(count(name)!==count(name+'_next'))throw Error('CSV folder migration row count differs.');
  }
  if(db.prepare('PRAGMA foreign_key_check(csv_folder_pending_files_next)').all().length)throw Error('CSV folder pending references differ.');
  db.exec(`DROP TABLE csv_folder_pending_files;
    DROP TABLE csv_folder_watches;
    ALTER TABLE csv_folder_watches_next RENAME TO csv_folder_watches;
    ALTER TABLE csv_folder_pending_files_next RENAME TO csv_folder_pending_files;`);
  if(db.prepare('PRAGMA foreign_key_check(csv_folder_pending_files)').all().length||
     db.prepare('PRAGMA foreign_key_check(csv_folder_watches)').all().length)throw Error('CSV folder migration foreign key check failed.');
 }).immediate();
}
