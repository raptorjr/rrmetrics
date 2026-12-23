import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {migrateGenericCsvSourceName} from './GenericCsvSourceNameMigration';
import {migrateGenericCsvProvider} from './GenericCsvProviderMigration';
import {migrateGenericCsvMarketRates} from './GenericCsvMarketRatesMigration';
import {migrateGenericCsvFixedValues} from './GenericCsvFixedValuesMigration';

test('generic CSV account storage is additive, owner-scoped and pins an exact format revision',()=>{
 const db=new Database(':memory:');
 const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
 try{
  db.pragma('foreign_keys = ON');
  // Simulate the previous schema, including pre-existing journal and format data.
  const prior=schema.replace(/-- CSV-only account identity\.[\s\S]*?(?=CREATE TABLE IF NOT EXISTS csv_provider_settings)/,'');
  assert.notEqual(prior,schema);
  db.exec(prior);
  const profile=db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES(?,?, 'fixture')");
  for(const id of ['owner','other'])profile.run(id,id+'@fixture.invalid');
  const format='10000000-0000-4000-8000-000000000001';
  const account='20000000-0000-4000-8000-000000000001';
  const addFormat=db.prepare("INSERT INTO csv_generic_formats(user_id,format_id,version,name,definition_json) VALUES(?,?,?,'Fixture','{}')");
  addFormat.run('owner',format,1);
  addFormat.run('owner',format,2);
  db.exec("INSERT INTO topstep_csv_journals(user_id,source_name,records_json,settings_json,links_json,updated_at) VALUES('owner','Existing','[]','{}','{}','fixture')");
  const journals=db.prepare('SELECT * FROM topstep_csv_journals').all();
  db.exec(schema);
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_generic_accounts').pluck().get(),0);
  const insert=db.prepare('INSERT INTO csv_generic_accounts(id,user_id,name,currency_code,format_id,format_version) VALUES(?,?,?,?,?,?)');
  insert.run(account,'owner','CSV account','NOK',format,1);
  const stored=db.prepare('SELECT * FROM csv_generic_accounts WHERE user_id=? AND id=?').get('owner',account);
  assert.ok(stored);
  assert.equal(db.prepare('SELECT * FROM csv_generic_accounts WHERE user_id=? AND id=?').get('other',account),undefined);
  assert.throws(()=>insert.run(account,'owner','Duplicate ID','NOK',format,1));
  const next='20000000-0000-4000-8000-000000000002';
  assert.throws(()=>insert.run(next,'other','Foreign format','NOK',format,1),/FOREIGN KEY/);
  assert.throws(()=>insert.run(next,'owner','Missing revision','NOK',format,3),/FOREIGN KEY/);
  assert.throws(()=>insert.run(next,'owner','Invalid currency','nok',format,1),/CHECK/);
  assert.throws(()=>insert.run(next,'owner',' ','USD',format,1),/CHECK/);
  assert.throws(()=>db.prepare('DELETE FROM csv_generic_formats WHERE user_id=? AND format_id=? AND version=?').run('owner',format,1),/FOREIGN KEY/);
  addFormat.run('owner',format,3);
  db.exec(schema);
  assert.deepEqual(db.prepare('SELECT * FROM csv_generic_accounts WHERE id=?').get(account),stored);
  assert.deepEqual(db.prepare('SELECT * FROM topstep_csv_journals').all(),journals);
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_import_batches').pluck().get(),0);
  assert.equal(db.prepare('SELECT COUNT(*) FROM trades').pluck().get(),0);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
  db.prepare("DELETE FROM profiles WHERE id='owner'").run();
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_generic_accounts').pluck().get(),0);
  assert.equal(db.prepare('SELECT COUNT(*) FROM csv_generic_formats').pluck().get(),0);
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});

test('fixed values migration preserves existing Generic CSV accounts and historical data, defaults empty and is idempotent',()=>{
 const db=new Database(':memory:');
 try{
  const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
  const prior=schema.replace(/^ fixed_values_json TEXT.*\n/m,'');
  assert.notEqual(prior,schema);db.pragma('foreign_keys=ON');db.exec(prior);
  const id='20000000-0000-4000-8000-000000000001',format='10000000-0000-4000-8000-000000000001';
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@fixture.invalid','fixture')").run();
  db.prepare("INSERT INTO csv_generic_formats(user_id,format_id,version,name,definition_json) VALUES('owner',?,1,'Fixture','{}')").run(format);
  db.prepare("INSERT INTO csv_generic_accounts(id,user_id,name,currency_code,format_id,format_version) VALUES(?,'owner','Existing','USD',?,1)").run(id,format);
  const before=db.prepare('SELECT * FROM csv_generic_accounts').get() as object;
  db.exec(schema);migrateGenericCsvFixedValues(db);
  assert.deepEqual(db.prepare('SELECT * FROM csv_generic_accounts').get(),{...before,fixed_values_json:'{}'});
  db.prepare("UPDATE csv_generic_accounts SET fixed_values_json=?").run('{"fees":"1.20"}');
  migrateGenericCsvFixedValues(db);db.exec(schema);
  assert.equal(db.prepare('SELECT fixed_values_json FROM csv_generic_accounts').pluck().get(),'{"fees":"1.20"}');
  assert.throws(()=>db.prepare("UPDATE csv_generic_accounts SET fixed_values_json='[]'").run());
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});


test('market rate migration is additive and idempotent for existing accounts',()=>{
 const db=new Database(':memory:');
 try{
  const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
  db.exec(schema.replace(/^ market_rates_json TEXT.*\n/m,''));
  const id='20000000-0000-4000-8000-000000000001',format='10000000-0000-4000-8000-000000000001';
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@fixture.invalid','fixture')").run();
  db.prepare("INSERT INTO csv_generic_formats(user_id,format_id,version,name,definition_json) VALUES('owner',?,1,'Fixture','{}')").run(format);
  db.prepare("INSERT INTO csv_generic_accounts(id,user_id,name,currency_code,format_id,format_version,fixed_values_json) VALUES(?,'owner','Existing','USD',?,1,?)").run(id,format,'{"fees":"1"}');
  const before=db.prepare('SELECT * FROM csv_generic_accounts').get() as object;
  db.exec(schema);migrateGenericCsvMarketRates(db);
  assert.deepEqual(db.prepare('SELECT * FROM csv_generic_accounts').get(),{...before,market_rates_json:'{}'});
  const rates='{"MGC":{"fees":"0.25"}}';
  db.prepare("UPDATE csv_generic_accounts SET market_rates_json=?").run(rates);
  migrateGenericCsvMarketRates(db);db.exec(schema);
  assert.equal(db.prepare('SELECT market_rates_json FROM csv_generic_accounts').pluck().get(),rates);
  assert.throws(()=>db.prepare("UPDATE csv_generic_accounts SET market_rates_json='[]'").run());
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});


test('source account name migration leaves old matching behavior and historical account settings intact',()=>{
 const db=new Database(':memory:');
 try{
  const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
  db.exec(schema.replace(/^ source_account_name TEXT CHECK.*\n/m,''));
  const id='20000000-0000-4000-8000-000000000001',format='10000000-0000-4000-8000-000000000001';
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@fixture.invalid','fixture')").run();
  db.prepare("INSERT INTO csv_generic_formats(user_id,format_id,version,name,definition_json) VALUES('owner',?,1,'Fixture','{}')").run(format);
  db.prepare("INSERT INTO csv_generic_accounts(id,user_id,name,currency_code,format_id,format_version) VALUES(?,'owner','Existing','USD',?,1)").run(id,format);
  const before=db.prepare('SELECT * FROM csv_generic_accounts').get() as object;
  db.exec(schema);migrateGenericCsvSourceName(db);
  assert.deepEqual(db.prepare('SELECT * FROM csv_generic_accounts').get(),{...before,source_account_name:null});
  db.prepare("UPDATE csv_generic_accounts SET source_account_name='Broker account'").run();
  migrateGenericCsvSourceName(db);db.exec(schema);
  assert.equal(db.prepare('SELECT source_account_name FROM csv_generic_accounts').pluck().get(),'Broker account');
  assert.throws(()=>db.prepare("UPDATE csv_generic_accounts SET source_account_name=''").run());
  assert.deepEqual(db.pragma('foreign_key_check'),[]);
 }finally{db.close();}
});

test('provider migration keeps existing accounts under Generic CSV and is idempotent',()=>{
 const db=new Database(':memory:');
 try{
  const schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
  db.exec(schema.replace(/^ provider_key TEXT NOT NULL DEFAULT 'generic'.*\n/m,''));
  const id='20000000-0000-4000-8000-000000000001',format='10000000-0000-4000-8000-000000000001';
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@fixture.invalid','fixture')").run();
  db.prepare("INSERT INTO csv_generic_formats(user_id,format_id,version,name,definition_json) VALUES('owner',?,1,'Fixture','{}')").run(format);
  db.prepare("INSERT INTO csv_generic_accounts(id,user_id,name,currency_code,format_id,format_version) VALUES(?,'owner','Existing','USD',?,1)").run(id,format);
  const before=db.prepare('SELECT * FROM csv_generic_accounts').get() as object;
  assert.equal('provider_key' in before,false);
  db.exec(schema);migrateGenericCsvProvider(db);migrateGenericCsvProvider(db);
  assert.deepEqual(db.prepare('SELECT * FROM csv_generic_accounts').get(),{...before,provider_key:'generic'});
 }finally{db.close();}
});
