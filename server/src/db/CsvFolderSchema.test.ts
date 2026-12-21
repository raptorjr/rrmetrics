import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

test('approved CSV folder schema adds empty isolated tables and respects byte/owner constraints',()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
  db.exec(schema.replace(/-- CSV FOLDER MONITORING SCHEMA BEGIN[\s\S]*?-- CSV FOLDER MONITORING SCHEMA END/,''));
  for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@fixture.invalid','fixture');
  db.exec(`INSERT INTO topstep_csv_journals(user_id,source_name,records_json,settings_json,links_json,updated_at)
   VALUES('owner','Account','[]','{}','{}','fixture');
   INSERT INTO csv_provider_settings(user_id,provider,enabled) VALUES('owner','topstepx',1);`);
  const before=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all() as {name:string;sql:string}[];
  const snapshot=before.map(t=>[t.name,db.prepare('SELECT * FROM "'+t.name.replace(/"/g,'""')+'"').all()]);
  db.exec(schema);db.exec(schema);
  for(const entry of before)assert.deepEqual(db.prepare('SELECT sql FROM sqlite_master WHERE name=?').get(entry.name),{sql:entry.sql});
  for(const [name,rows] of snapshot)assert.deepEqual(db.prepare('SELECT * FROM "'+String(name).replace(/"/g,'""')+'"').all(),rows);
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_folder_watches').pluck().get(),0);
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_folder_pending_files').pluck().get(),0);
  const watch=db.prepare('INSERT INTO csv_folder_watches(user_id,provider,source_account_key,folder_key,root_key) VALUES(?,?,?,?,?)');
  const hash='a'.repeat(64),payload=Buffer.from('csv');
  watch.run('owner','topstepx','Account','account-one',hash);
  assert.equal(db.prepare('SELECT enabled FROM csv_folder_watches').pluck().get(),0);
  assert.throws(()=>watch.run('owner','topstepx','Other','../escape',hash));
  assert.throws(()=>watch.run('owner','topstepx','Other','account-one',hash));
  watch.run('other','topstepx','Account','account-one',hash);
  const insert=db.prepare(`INSERT INTO csv_folder_pending_files(user_id,provider,source_account_key,content_sha256,filename,byte_count,payload,kind,status)
   VALUES(?,?,?,?,?,?,?,?,?)`);
  insert.run('owner','topstepx','Account',hash,'test.csv',payload.length,payload,'candidate','queued');
  assert.throws(()=>insert.run('other','topstepx','Missing',hash,'test.csv',payload.length,payload,'candidate','queued'));
  assert.throws(()=>insert.run('other','topstepx','Account',hash,'../test.csv',payload.length,payload,'candidate','queued'));
  assert.throws(()=>insert.run('other','topstepx','Account',hash,'test.csv',payload.length+1,payload,'candidate','queued'));
  assert.throws(()=>insert.run('other','topstepx','Account',hash,'test.csv',payload.length,null,'candidate','review'));
  insert.run('other','topstepx','Account',hash,'test.csv',payload.length,null,'candidate','ignored');
  db.exec("DELETE FROM csv_folder_watches WHERE user_id='other'");
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_folder_pending_files').pluck().get(),1);
  assert.equal(db.prepare('SELECT COUNT(*) FROM topstep_csv_journals').pluck().get(),1);
  db.exec(schema);
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_folder_pending_files').pluck().get(),1);
 }finally{db.close();}
});
