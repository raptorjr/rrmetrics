import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {topstepAvailability,saveTopstepAvailability,genericAvailability,saveGenericAvailability} from './CsvImportAvailability';

test('CSV preferences default safely, persist by owner/provider, and do not change journal evidence',()=>{
 const db=new Database(':memory:');
 const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
 try{
  db.pragma('foreign_keys = ON');db.exec(schema);
  const profile=db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES(?,?, 'fixture')");
  for(const id of ['established','guided','other','new'])profile.run(id,id+'@fixture.invalid');
  db.exec(`INSERT INTO topstep_csv_journals(user_id,source_name,records_json,settings_json,links_json,updated_at)
   VALUES('established','Account','[]','{}','{}','fixture');
   INSERT INTO csv_provider_help(user_id,provider) VALUES('guided','topstepx'),('other','other-provider');
   INSERT INTO csv_provider_settings(user_id,provider,enabled) VALUES('other','other-provider',1);`);
  const before=db.prepare('SELECT * FROM topstep_csv_journals').all();
  assert.equal(topstepAvailability(db,'established').enabled,true);
  assert.equal(topstepAvailability(db,'guided').enabled,true);
  assert.equal(topstepAvailability(db,'other').enabled,false);
  assert.equal(topstepAvailability(db,'new').enabled,false);
  assert.equal(saveTopstepAvailability(db,'established',{profile:'established',enabled:false}).enabled,false);
  assert.equal(topstepAvailability(db,'established').enabled,false);
  assert.equal(saveTopstepAvailability(db,'new',{profile:'new',enabled:true}).enabled,true);
  assert.equal(topstepAvailability(db,'new').enabled,true);
  assert.throws(()=>saveTopstepAvailability(db,'other',{profile:'new',enabled:false}),/Invalid/);
  assert.throws(()=>saveTopstepAvailability(db,'new',{profile:'new',enabled:'false'}),/Invalid/);
  assert.throws(()=>saveTopstepAvailability(db,'new',null),/Invalid/);
  assert.equal(topstepAvailability(db,'new').enabled,true);
  assert.equal(topstepAvailability(db,'other').enabled,false);
  assert.deepEqual(db.prepare('SELECT * FROM topstep_csv_journals').all(),before);
  assert.equal(db.prepare("SELECT enabled FROM csv_provider_settings WHERE user_id='other' AND provider='other-provider'").pluck().get(),1);
  // Boot schema is idempotent and explicit false survives restart.
  db.exec(schema);
  assert.equal(topstepAvailability(db,'established').enabled,false);
  assert.equal(saveTopstepAvailability(db,'established',{profile:'established',enabled:true}).enabled,true);
  db.prepare("DELETE FROM profiles WHERE id='new'").run();
  assert.equal(db.prepare("SELECT COUNT(*) FROM csv_provider_settings WHERE user_id='new'").pluck().get(),0);
 }finally{db.close();}
});

test('Generic CSV preference is independently opted in and never pauses Topstep watches',()=>{
 const db=new Database(':memory:');
 const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
 try{
  db.pragma('foreign_keys = ON');db.exec(schema);
  const profile=db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES(?,?, 'fixture')");
  for(const id of ['owner','other'])profile.run(id,id+'@fixture.invalid');
  db.exec(`INSERT INTO topstep_csv_journals(user_id,source_name,records_json,settings_json,links_json,updated_at)
   VALUES('owner','Account','[]','{}','{}','fixture');
   INSERT INTO csv_folder_watches(user_id,provider,source_account_key,mode,enabled,browser_owner)
   VALUES('owner','topstepx','Account','browser',1,'0123456789abcdef0123456789abcdef');`);
  const watch=()=>db.prepare("SELECT enabled,browser_owner FROM csv_folder_watches WHERE user_id='owner' AND provider='topstepx'").get();
  const before=watch();
  assert.equal(topstepAvailability(db,'owner').enabled,true);
  assert.deepEqual(genericAvailability(db,'owner'),{profile:'owner',enabled:false});
  assert.equal(saveGenericAvailability(db,'owner',{profile:'owner',enabled:true}).enabled,true);
  assert.equal(genericAvailability(db,'other').enabled,false);
  assert.throws(()=>saveGenericAvailability(db,'other',{profile:'owner',enabled:false}),/Invalid/);
  assert.throws(()=>saveGenericAvailability(db,'owner',{profile:'owner',enabled:1}),/Invalid/);
  assert.throws(()=>saveGenericAvailability(db,'owner',null),/Invalid/);
  assert.equal(saveGenericAvailability(db,'owner',{profile:'owner',enabled:false}).enabled,false);
  assert.deepEqual(watch(),before);
  assert.equal(topstepAvailability(db,'owner').enabled,true);
  saveGenericAvailability(db,'owner',{profile:'owner',enabled:true});
  saveTopstepAvailability(db,'owner',{profile:'owner',enabled:false});
  assert.equal(topstepAvailability(db,'owner').enabled,false);
  assert.deepEqual(watch(),{enabled:0,browser_owner:null});
  assert.equal(genericAvailability(db,'owner').enabled,true);
  db.exec(schema);
  assert.equal(genericAvailability(db,'owner').enabled,true);
  assert.equal(topstepAvailability(db,'owner').enabled,false);
  assert.equal(genericAvailability(db,'other').enabled,false);
  assert.equal(db.prepare('SELECT COUNT(*) FROM topstep_csv_journals').pluck().get(),1);
  db.prepare("DELETE FROM profiles WHERE id='owner'").run();
  assert.equal(db.prepare("SELECT COUNT(*) FROM csv_provider_settings WHERE user_id='owner'").pluck().get(),0);
 }finally{db.close();}
});
