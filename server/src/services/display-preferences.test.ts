import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {readDisplayPreferences,initializeDisplayPreferences,updateDisplayPreference} from '../db/display-preferences';
test('display preferences initialize once, update field-wise and remain profile scoped',()=>{
 const db=new Database(':memory:');
 try{
  db.exec('CREATE TABLE display_preferences(user_id TEXT PRIMARY KEY,settings_json TEXT NOT NULL,updated_at TEXT NOT NULL)');
  const input={dateFormat:'dmy-dot',timeFormat:'24h',timeZone:'Europe/Stockholm'};
  // developerTools is optional and defaults to off, also for rows saved before it existed.
  const original={...input,developerTools:false,streamVerifiedSince:null};
  assert.equal(readDisplayPreferences(db,'first'),null);
  assert.deepEqual(initializeDisplayPreferences(db,'first',input),original);
  assert.deepEqual(initializeDisplayPreferences(db,'first',{dateFormat:'auto',timeFormat:'12h',timeZone:'auto'}),original);
  assert.equal(readDisplayPreferences(db,'second'),null);
  assert.deepEqual(updateDisplayPreference(db,'first','dateFormat','ymd-dash'),{...original,dateFormat:'ymd-dash'});
  assert.equal(updateDisplayPreference(db,'first','timeZone','invalid'),null);
  assert.equal(updateDisplayPreference(db,'first','__proto__','bad'),null);
  assert.deepEqual(readDisplayPreferences(db,'first'),{...original,dateFormat:'ymd-dash'});
  assert.deepEqual(updateDisplayPreference(db,'first','developerTools',true),{...original,dateFormat:'ymd-dash',developerTools:true});
  for(const bad of ['yes',1,null])assert.equal(updateDisplayPreference(db,'first','developerTools',bad),null);
  db.prepare('INSERT INTO display_preferences VALUES (?,?,?)').run('legacy',JSON.stringify(input),new Date().toISOString());
  assert.deepEqual(readDisplayPreferences(db,'legacy'),original);
  db.prepare('INSERT INTO display_preferences VALUES (?,?,?)').run('broken',JSON.stringify({...input,developerTools:'on'}),new Date().toISOString());
  assert.throws(()=>readDisplayPreferences(db,'broken'));
 }finally{db.close();}
});

test('stream verification start is optional, server-stamped and clearable',()=>{
 const db=new Database(':memory:');db.exec('CREATE TABLE display_preferences(user_id TEXT PRIMARY KEY,settings_json TEXT NOT NULL,updated_at TEXT NOT NULL)');
 const before=Date.now();
 const on=updateDisplayPreference(db,'owner','streamVerifiedSince',1);
 assert.ok(on&&on.streamVerifiedSince!==null&&on.streamVerifiedSince>=before);
 assert.equal(updateDisplayPreference(db,'owner','streamVerifiedSince',null)?.streamVerifiedSince,null);
 for(const bad of [0,-5,1.5,'now',true])assert.equal(updateDisplayPreference(db,'owner','streamVerifiedSince',bad),null);
});
