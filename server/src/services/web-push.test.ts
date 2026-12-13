import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import Database from 'better-sqlite3';
import {DeviceAuthStore} from './device-auth-store';
import {PushStore,normalizeSubscription,pushEndpoint,PUSH_CONTACT,testPushPayload} from './web-push';
const origin='https://rr.example',secret='b'.repeat(64);
function subscription(endpoint='https://fcm.googleapis.com/fcm/send/fixture'){
 const e=createECDH('prime256v1');e.generateKeys();
 return {endpoint,keys:{p256dh:e.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
}
test('only known HTTPS browser push hosts and valid encryption keys are accepted',()=>{
 for(const endpoint of ['http://fcm.googleapis.com/x','https://127.0.0.1/x','https://web.push.apple.com.evil.example/x','https://fcm.googleapis.com:444/x','https://user@fcm.googleapis.com/x','https://fcm.googleapis.com/x#secret'])assert.equal(pushEndpoint(endpoint),null);
 assert.ok(normalizeSubscription(subscription('https://web.push.apple.com/fixture')));
 assert.ok(normalizeSubscription(subscription('https://updates.push.services.mozilla.com/wpush/v2/fixture')));
 assert.equal(normalizeSubscription({...subscription(),keys:{p256dh:'bad',auth:'bad'}}),null);
});
test('persistent encrypted keys, credential-bound registrations, scoped test delivery and revocation',async()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'),('other')");
 const auth=new DeviceAuthStore(db);
 auth.registerVerified('owner',{id:'phone',name:'Phone',origin,rpId:'rr.example',publicKey:Uint8Array.from([1]),counter:0});
 try{
 const store=new PushStore(db,secret),keys=await store.keys('owner');
 assert.deepEqual(await new PushStore(db,secret).keys('owner'),keys);
 const s=subscription(),id=await store.register('owner','phone',origin,'My phone',s,()=>true);
 assert.ok(id);
 assert.equal(store.list('owner',origin,s.endpoint).currentId,id);
 assert.deepEqual(store.list('other',origin).devices,[]);
 assert.deepEqual(store.list('owner','https://other.example').devices,[]);
 assert.ok(!JSON.stringify(store.list('owner',origin)).includes(s.endpoint));
 assert.ok(!JSON.stringify(db.prepare('SELECT * FROM rr_push_devices').all()).includes(s.endpoint));
 assert.ok(!JSON.stringify(db.prepare('SELECT * FROM rr_push_keys').all()).includes(keys.privateKey));
 let calls=0;
 const transport:typeof fetch=async(url,init)=>{calls++;assert.equal(url,s.endpoint);assert.equal(init?.redirect,'error');assert.equal(init?.method,'POST');assert.ok(init?.body);
 const jwt=new Headers(init?.headers).get('authorization')?.match(/\bt=([^, ]+)/)?.[1];assert.ok(jwt);
 const claim=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString('utf8'));assert.equal(claim.sub,PUSH_CONTACT);assert.equal(claim.aud,new URL(s.endpoint).origin);
 return new Response(null,{status:201});};
 assert.equal(await store.test('other',origin,id!,()=>true,transport,1000),'unavailable');
 assert.equal(await store.test('owner',origin,id!,()=>true,transport,1000),'accepted');
 assert.equal(await store.test('owner',origin,id!,()=>true,transport,1001),'rate-limited');
 assert.equal(calls,1);
 assert.equal(await store.register('owner','phone',origin,'My phone',s,()=>true),id);
 assert.equal(store.list('owner',origin).devices[0].lastDetail,'HTTP 201');
 assert.equal(await store.test('owner',origin,id!,()=>true,async()=>new Response(JSON.stringify({reason:'BadJwtToken',secret:'do-not-expose'}),{status:403}),17000),'failed');
 assert.equal(store.list('owner',origin).devices[0].lastDetail,'HTTP 403 · BadJwtToken');
 assert.equal(await store.test('owner',origin,id!,()=>true,async()=>new Response(JSON.stringify({reason:'private arbitrary response'}),{status:429,headers:{'Retry-After':'90'}}),33000),'provider-rate-limited');
 assert.equal(store.list('owner',origin).devices[0].lastDetail,'HTTP 429');
 assert.equal(store.list('owner',origin).devices[0].retryAt,123000);
 assert.equal(await store.test('owner',origin,id!,()=>true,transport,100000),'rate-limited');
 assert.equal(await store.test('owner',origin,id!,()=>true,async()=>{throw Object.assign(new TypeError('private endpoint'),{cause:{code:'ENOTFOUND'}})},124000),'failed');
 assert.equal(store.list('owner',origin).devices[0].lastDetail,'Network error: ENOTFOUND');
 assert.equal(await store.test('owner',origin,id!,()=>true,async()=>new Response(null,{status:410}),140000),'expired');
 assert.equal(store.list('owner',origin).devices[0].enabled,false);
 assert.equal(store.setEnabled('owner',origin,id!,true),true);
 assert.equal(await store.test('owner',origin,id!,()=>false,transport,156000),'unavailable');
 assert.equal(calls,1);
 auth.revokeCredential('owner','phone');
 assert.deepEqual(store.list('owner',origin).devices,[]);
 }finally{db.close();}
});

test('declarative test push opens the responsive Live workspace at the private origin',()=>{
 const payload=testPushPayload('https://rr.babylon.home:8443');
 assert.equal(payload.web_push,8030);
 assert.equal(payload.notification.navigate,'https://rr.babylon.home:8443/trades?tab=live');
});
