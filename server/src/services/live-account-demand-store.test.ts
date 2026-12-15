import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {DeviceAuthStore} from './device-auth-store';
import {LiveAccountDemandStore,type StoredAccountDemand} from './live-account-demand-store';

test('restart restores only an original, still-valid device authorization, not a bearer',()=>{
 const dir=mkdtempSync(join(tmpdir(),'rr-account-demand-')),path=join(dir,'test.db');
 let db=new Database(path);
 try{
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES('owner'),('other')");
  const auth=new DeviceAuthStore(db),site={origin:'https://rr.example.test',rpId:'rr.example.test'},now=100000;
  const session=auth.registerVerifiedAndIssueSession('owner',{...site,id:'fixture',name:'Fixture',publicKey:Uint8Array.from([1]),counter:0},now);
  const d:StoredAccountDemand={owner:'owner',sourceId:'source',device:createHash('sha256').update(session.token).digest('hex'),identity:'provider',accessRevision:'revision',expiresAt:session.expiresAt,websocket:true};
  const store=new LiveAccountDemandStore(db);
  assert.equal(store.save(d),true);
  assert.equal(store.sessionValid(d,site,now),true);
  assert.equal(JSON.stringify(store.list()).includes(session.token),false);
  db.close();db=new Database(path);
  const restored=new LiveAccountDemandStore(db);
  assert.deepEqual(restored.list(),[d]);
  assert.equal(restored.matches(d),true);
  assert.equal(restored.sessionValid(d,site,now+3600000),true);
  assert.equal(restored.sessionValid(d,site,d.expiresAt),false);
  assert.equal(restored.sessionValid({...d,expiresAt:d.expiresAt+1},site,now),false);
  assert.equal(restored.sessionValid({...d,owner:'other'},site,now),false);
  assert.equal(restored.sessionValid(d,{...site,origin:'https://other.example.test'},now),false);
  assert.equal(restored.matches({...d,identity:'other'}),false);
  assert.equal(restored.matches({...d,accessRevision:'changed'}),false);
  new DeviceAuthStore(db).revokeSession('owner',session.token);
  assert.equal(restored.sessionValid(d,site,now),false);
  restored.remove(d,d.device);
  assert.equal(restored.matches(d),false);
  assert.deepEqual(restored.list(),[]);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});

test('explicit disconnect and device lock remove only their own persisted monitoring grants',()=>{
 const db=new Database(':memory:');
 try{
  const store=new LiveAccountDemandStore(db),d:StoredAccountDemand={owner:'owner',sourceId:'source',device:'digest',identity:'provider',accessRevision:'revision',expiresAt:200000,websocket:true};
  const others=[{...d,sourceId:'second'},{...d,device:'other-device'},{...d,owner:'other'}];
  for(const row of [d,...others])assert.equal(store.save(row),true);
  store.remove(d,d.device);
  assert.equal(store.matches(d),false);
  for(const row of others)assert.equal(store.matches(row),true);
  store.removeDevice(d.owner,d.device);
  assert.equal(store.matches(others[0]),false);
  assert.equal(store.matches(others[1]),true);
  assert.equal(store.matches(others[2]),true);
 }finally{db.close();}
});
