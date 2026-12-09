import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { DeviceAccessRequests, ACCESS_REQUEST_MS, MAX_CODE_FAILURES } from './device-access-requests';
import { DeviceAuthStore } from './device-auth-store';

const owner='owner',site={origin:'https://rr.example',rpId:'rr.example'},now=1000000;
function fixture(){
  const db=new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'),('other')");
  const store=new DeviceAuthStore(db),requests=new DeviceAccessRequests(db);
  const device={id:'desktop',name:'Desktop',publicKey:Uint8Array.of(1),counter:0,...site};
  store.registerVerified(owner,device,now);
  const generation=store.getCredential(owner,device.id)!.generation;
  const create=(name='Laptop',at=now)=>{const r=requests.create(owner,site,name,null,at);assert.ok(r);return r;};
  const approve=(r:ReturnType<typeof create>,at=now)=>requests.approve(owner,site,r.request.id,r.request.code,device.id,generation,at);
  return {db,store,requests,device,generation,create,approve};
}

test('request ownership, browser binding, code, state, origin and expiry are enforced',()=>{
 const f=fixture();
 try{
  const r=f.create(),other=f.create('Other browser');
  assert.match(r.request.code,/^\d{6}$/);
  assert.notEqual(r.request.code,other.request.code);
  assert.equal(f.requests.create(owner,site,'duplicate',r.browser,now),null);
  assert.equal(f.requests.browserRequest(owner,site,'wrong',now),null);
  assert.equal(f.requests.browserRequest('other',site,r.browser,now),null);
  assert.equal(f.requests.browserRequest(owner,{...site,origin:'https://rr.example:444'},r.browser,now),null);
  assert.equal(f.requests.consume(owner,site,r.browser,r.request.id,now),false);
  assert.equal(f.requests.approve(owner,site,r.request.id,other.request.code,f.device.id,f.generation,now),false);
  assert.equal(f.requests.approve(owner,site,r.request.id,r.request.code,f.device.id,'wrong-generation',now),false);
  assert.equal(f.approve(r),true);
  assert.equal(f.approve(r),false);
  assert.equal(f.requests.consume(owner,site,other.browser,r.request.id,now),false);
  assert.equal(f.requests.consume(owner,site,r.browser,other.request.id,now),false);
  assert.equal(f.requests.consume(owner,site,r.browser,r.request.id,now),true);
  assert.equal(f.requests.consume(owner,site,r.browser,r.request.id,now),false);
  assert.equal(f.requests.browserRequest(owner,site,r.browser,now)?.state,'consumed');
  assert.equal('code' in f.requests.list(owner,site,now).find(x=>x.id===r.request.id)!,false);
  assert.equal(f.approve(other,now+ACCESS_REQUEST_MS),false);
  assert.equal(f.requests.browserRequest(owner,site,other.browser,now+ACCESS_REQUEST_MS)?.state,'expired');
  const a=f.create('Late enrollment',now+ACCESS_REQUEST_MS+1);
  assert.equal(f.approve(a,now+ACCESS_REQUEST_MS+2),true);
  assert.equal(f.requests.consume(owner,site,a.browser,a.request.id,now+2*ACCESS_REQUEST_MS+1),false);
 }finally{f.db.close();}
});

test('deny, cancel, and revocation or re-enrollment of approver invalidate grants',()=>{
 const f=fixture();
 try{
  const a=f.create('Denied');assert.ok(f.approve(a));
  assert.equal(f.requests.deny(owner,site,a.request.id,f.device.id,now),true);
  assert.equal(f.requests.consume(owner,site,a.browser,a.request.id,now),false);
  const b=f.create('Cancelled');assert.ok(f.approve(b));
  assert.equal(f.requests.cancel(owner,site,b.browser,now),true);
  assert.equal(f.requests.consume(owner,site,b.browser,b.request.id,now),false);
  const c=f.create('Revoked approver');assert.ok(f.approve(c));
  f.store.revokeCredential(owner,f.device.id);
  f.store.registerVerified(owner,f.device,now);
  assert.equal(f.requests.consume(owner,site,c.browser,c.request.id,now),false);
  assert.equal(f.requests.browserRequest(owner,site,c.browser,now)?.state,'revoked');
  assert.equal(f.requests.list(owner,site,now).length,3);
 }finally{f.db.close();}
});

test('grant consumption and enrollment are atomic; failed enrollment preserves grant',()=>{
 const f=fixture();
 try{
  const a=f.create();assert.ok(f.approve(a));
  const consume=()=>f.requests.consume(owner,site,a.browser,a.request.id,now);
  assert.throws(()=>f.store.registerVerifiedAndIssueSession(owner,f.device,now,consume));
  assert.equal(f.requests.browserRequest(owner,site,a.browser,now)?.state,'approved');
  const registered=f.store.registerVerifiedAndIssueSession(owner,{...f.device,id:'new',name:'Laptop'},now,consume);
  assert.equal(f.store.readSession(owner,registered.token,site,now)?.credentialId,'new');
  assert.equal(f.requests.browserRequest(owner,site,a.browser,now)?.state,'consumed');
  assert.throws(()=>f.store.registerVerifiedAndIssueSession(owner,{...f.device,id:'replay'},now,consume));
  assert.equal(f.store.getCredential(owner,'replay'),null);
 }finally{f.db.close();}
});

test('requests are bounded, require enrolled credentials, and history excludes browser secrets',()=>{
 const f=fixture();
 try{
  assert.equal(f.requests.create('other',site,'Other',null,now),null);
  assert.equal(f.requests.create(owner,site,'\x00',null,now),null);
  for(let i=0;i<10;i++)f.create('Browser '+i);
  assert.equal(f.requests.create(owner,site,'Extra',null,now),null);
  const rows=f.requests.list(owner,site,now);
  assert.equal(rows.length,10);
  assert.ok(rows.every(r=>!('browser' in r)&&!('browser_digest' in r)&&!('approverGeneration' in r)));
  assert.equal(f.requests.list(owner,site,now+31*86400000).length,10); // expiration recorded on first observation
  assert.equal(f.requests.list(owner,site,now+62*86400000).length,0);
 }finally{f.db.close();}
});

test('approval listing never contains codes; five wrong attempts persist and deny the request',()=>{
 const f=fixture();
 try{
  const r=f.create(),bad=r.request.code==='000000'?'000001':'000000';
  assert.equal('code' in f.requests.list(owner,site,now)[0],false);
  assert.equal(f.requests.browserRequest(owner,site,r.browser,now)?.code,r.request.code);
  for(let i=0;i<MAX_CODE_FAILURES-1;i++){
    assert.equal(f.requests.checkApprovalCode(owner,site,r.request.id,bad,now),false);
    assert.equal(f.requests.checkApprovalCode(owner,site,r.request.id,r.request.code,now),true);
  }
  const reopened=new DeviceAccessRequests(f.db);
  assert.equal(reopened.checkApprovalCode(owner,site,r.request.id,bad,now),false);
  assert.equal(reopened.checkApprovalCode(owner,site,r.request.id,r.request.code,now),false);
  assert.equal(f.requests.browserRequest(owner,site,r.browser,now)?.state,'denied');
  assert.equal(f.approve(r),false);
 }finally{f.db.close();}
});
test('migration expires old outstanding grants but preserves registered credentials and history',()=>{
 const f=fixture();
 try{
  const at=Date.now(),r=f.create('Pending',at),a=f.create('Approved',at),done=f.create('Cancelled',at);
  assert.ok(f.approve(a,at));assert.ok(f.requests.cancel(owner,site,done.browser,at));
  f.db.exec('ALTER TABLE device_access_requests DROP COLUMN code_failures');
  const migrated=new DeviceAccessRequests(f.db);
  assert.equal(migrated.browserRequest(owner,site,r.browser)?.state,'expired');
  assert.equal(migrated.browserRequest(owner,site,a.browser)?.state,'expired');
  assert.equal(migrated.browserRequest(owner,site,done.browser)?.state,'cancelled');
  assert.ok(f.store.getCredential(owner,f.device.id));
  const fresh=migrated.create(owner,site,'Fresh',null);assert.ok(fresh);
  assert.equal(new DeviceAccessRequests(f.db).browserRequest(owner,site,fresh.browser)?.state,'pending');
 }finally{f.db.close();}
});
