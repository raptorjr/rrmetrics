import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {migrateCsvFolderMonitoring} from './CsvFolderModeMigration';

const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
const legacyWatch=`CREATE TABLE IF NOT EXISTS csv_folder_watches (
 user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(length(provider)>0),
 source_account_key TEXT NOT NULL CHECK(length(source_account_key) BETWEEN 1 AND 250),
 folder_key TEXT NOT NULL CHECK(length(folder_key) BETWEEN 1 AND 100 AND folder_key NOT GLOB '*[^a-zA-Z0-9_-]*'),
 root_key TEXT NOT NULL CHECK(length(root_key)=64 AND root_key NOT GLOB '*[^0-9a-f]*'),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 last_scan_at TEXT,
 last_error TEXT CHECK(last_error IS NULL OR length(last_error)<=500),
 PRIMARY KEY(user_id,provider,source_account_key),
 UNIQUE(user_id,folder_key)
);`;
const legacySchema=schema.replace(/CREATE TABLE IF NOT EXISTS csv_folder_watches \([\s\S]*?\n\);/,legacyWatch);
test('approved folder mode migration preserves every existing watch, pending snapshot, ignored tombstone and journal',()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');db.exec(legacySchema);
  for(const user of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(user,user+'@fixture.invalid','fixture');
  db.exec(`INSERT INTO topstep_csv_journals(user_id,source_name,records_json,settings_json,links_json,updated_at)
    VALUES('owner','A','[]','{}','{}','fixture')`);
  const watch=db.prepare(`INSERT INTO csv_folder_watches(user_id,provider,source_account_key,folder_key,root_key,enabled,last_scan_at,last_error) VALUES(?,?,?,?,?,?,?,?)`);
  watch.run('owner','topstepx','A','account-a','a'.repeat(64),1,'2026-07-01T00:00:00Z',null);
  watch.run('other','topstepx','B','account-b','b'.repeat(64),0,'2026-07-01T00:00:00Z','Fixture warning');
  const pending=db.prepare(`INSERT INTO csv_folder_pending_files(user_id,provider,source_account_key,content_sha256,filename,byte_count,payload,kind,status,message,attempt_key) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  const bytes=Buffer.from('csv bytes');
  pending.run('owner','topstepx','A','c'.repeat(64),'pending.csv',bytes.length,bytes,'candidate','review','Review','e'.repeat(64));
  pending.run('other','topstepx','B','d'.repeat(64),'ignored.csv',3,null,'manual','ignored',null,null);
  const previous=db.prepare('SELECT * FROM csv_folder_watches ORDER BY user_id').all();
  const files=db.prepare('SELECT * FROM csv_folder_pending_files ORDER BY user_id').all();
  const journals=db.prepare('SELECT * FROM topstep_csv_journals').all();
  db.exec(schema);migrateCsvFolderMonitoring(db,schema);migrateCsvFolderMonitoring(db,schema);
  assert.deepEqual(db.prepare('SELECT * FROM csv_folder_watches ORDER BY user_id').all(),previous.map((row:any)=>({...row,mode:'background',browser_owner:null})));
  assert.deepEqual(db.prepare('SELECT * FROM csv_folder_pending_files ORDER BY user_id').all(),files);
  assert.deepEqual(db.prepare('SELECT * FROM topstep_csv_journals').all(),journals);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(db.pragma('foreign_keys',{simple:true}),1);
  const add=db.prepare("INSERT INTO csv_folder_watches(user_id,provider,source_account_key,mode,enabled,browser_owner) VALUES('owner','topstepx',?,?,?,?)");
  add.run('Browser','browser',1,'f'.repeat(32));add.run('Manual','manual',0,null);
  assert.throws(()=>add.run('Bad browser','browser',1,null));
  assert.throws(()=>add.run('Bad backend','background',1,null));
  assert.throws(()=>add.run('Bad manual','manual',1,null));
  assert.throws(()=>db.prepare("UPDATE csv_folder_watches SET folder_key='escape' WHERE source_account_key='Manual'").run());
  db.prepare("UPDATE csv_folder_watches SET enabled=0,folder_key=NULL,root_key=NULL,mode='manual' WHERE source_account_key='A'").run();
  assert.deepEqual(db.prepare('SELECT * FROM csv_folder_pending_files ORDER BY user_id').all(),files,'Disconnect preserves pending evidence');
 }finally{db.close();}
});
