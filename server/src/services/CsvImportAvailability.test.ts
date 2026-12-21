import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {topstepAvailability} from './CsvImportAvailability';

test('CSV visibility defaults are owner-scoped and preserve existing workspaces',()=>{
 const db=new Database(':memory:');
 try{
  db.exec(`CREATE TABLE topstep_csv_journals(user_id TEXT,source_name TEXT);
   CREATE TABLE csv_provider_help(user_id TEXT,provider TEXT);
   INSERT INTO topstep_csv_journals VALUES('established','Account');
   INSERT INTO csv_provider_help VALUES('guided','topstepx'),('other','other-provider');`);
  assert.deepEqual(topstepAvailability(db,'established'),{profile:'established',enabled:true});
  assert.deepEqual(topstepAvailability(db,'guided'),{profile:'guided',enabled:true});
  assert.deepEqual(topstepAvailability(db,'other'),{profile:'other',enabled:false});
  assert.deepEqual(topstepAvailability(db,'new'),{profile:'new',enabled:false});
 }finally{db.close();}
});
