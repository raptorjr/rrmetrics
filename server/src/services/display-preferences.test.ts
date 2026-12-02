import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {readDisplayPreferences,initializeDisplayPreferences,updateDisplayPreference} from '../db/display-preferences';
test('display preferences initialize once, update field-wise and remain profile scoped',()=>{
 const db=new Database(':memory:');
 try{
  db.exec('CREATE TABLE display_preferences(user_id TEXT PRIMARY KEY,settings_json TEXT NOT NULL,updated_at TEXT NOT NULL)');
  const original={dateFormat:'dmy-dot',timeFormat:'24h',timeZone:'Europe/Stockholm'};
  assert.equal(readDisplayPreferences(db,'first'),null);
  assert.deepEqual(initializeDisplayPreferences(db,'first',original),original);
  assert.deepEqual(initializeDisplayPreferences(db,'first',{dateFormat:'auto',timeFormat:'12h',timeZone:'auto'}),original);
  assert.equal(readDisplayPreferences(db,'second'),null);
  assert.deepEqual(updateDisplayPreference(db,'first','dateFormat','ymd-dash'),{...original,dateFormat:'ymd-dash'});
  assert.equal(updateDisplayPreference(db,'first','timeZone','invalid'),null);
  assert.equal(updateDisplayPreference(db,'first','__proto__','bad'),null);
  assert.deepEqual(readDisplayPreferences(db,'first'),{...original,dateFormat:'ymd-dash'});
 }finally{db.close();}
});
