import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';

const WS=createRequire(import.meta.url)('ws');
test('headerless account WebSocket traverses actual device and Live gates; HTTP and trading stay strict',async()=>{
 const data=mkdtempSync(join(tmpdir(),'rr-user-relay-passkey-'));
 const previousData=process.env.DATA_DIR,previousSite=process.env.RR_DEVICE_ORIGIN;
 const site={origin:'https://rr.example',rpId:'rr.example'};
 process.env.DATA_DIR=data;process.env.RR_DEVICE_ORIGIN=site.origin;
 const db=new Database(':memory:');const server=createServer();
 let wss:any;
 try{
  // Load config after isolating the test data directory; never write the real Live key file.
  const {liveAccessPath}=await import('./live-access');
  assert.equal(liveAccessPath,join(data,'live-access.sha256'));
  writeFileSync(liveAccessPath,'a'.repeat(64),{mode:0o600});
  const {deviceStore,createDeviceGate,DEVICE_COOKIE}=await import('../middleware/device-auth');
  const {liveRequestAuthorized,liveTradingExpiresAt}=await import('./device-live-access');
  const {installUserRelaySocket,USER_RELAY_PATH}=await import('./UserRelaySocket');
  const {createUserRelayRequest,matchesInternalUserRelayOrigin}=await import('./user-relay-request');
  db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner')");
  const store=deviceStore(db);
  store.registerVerified('owner',{id:'fixture',publicKey:Uint8Array.from([1,2,3]),counter:0,name:'Fixture',...site});
  const session=store.issueSession('owner','fixture');assert.ok(session);
  const cookie=DEVICE_COOKIE+'='+session.token;
  const headers=new Headers({Origin:site.origin,Host:site.rpId,Cookie:cookie,'Content-Type':'application/json'});
  const controller=new AbortController();
  const marked=createUserRelayRequest({origin:site.origin,headers},controller.signal);
  assert.equal(matchesInternalUserRelayOrigin(marked,site),true);
  assert.equal(matchesInternalUserRelayOrigin(marked.clone(),site),false);
  assert.equal(matchesInternalUserRelayOrigin(marked,{origin:'https://other.example',rpId:'other.example'}),false);
  controller.abort();assert.equal(matchesInternalUserRelayOrigin(marked,site),false);
  let authorized=0,reads=0;
  const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
  app.use('*',async(c,next)=>{c.set('db',db as AuthContext['db']);c.set('user',{id:'owner'} as AuthContext['user']);await next();});
  app.use('*',createDeviceGate(()=>site));
  app.post('/api/live/relay-probe-authorize',c=>{
   if(!liveRequestAuthorized(c))return c.body(null,403);
   assert.equal(c.req.header('Sec-Fetch-Site'),undefined);
   assert.equal(liveTradingExpiresAt(c),null);
   authorized++;return c.body(null,204);
  });
  app.post('/api/live/mirror-events',async c=>{
   if(!liveRequestAuthorized(c))return c.body(null,403);
   assert.equal(liveTradingExpiresAt(c),null);
   assert.deepEqual(await c.req.json(),{connectionId:'fixture',transport:'websocket'});
   reads++;return new Response('data: {"status":"connecting"}\n\ndata: {"status":"connected"}\n\n',{headers:{'content-type':'text/event-stream'}});
  });
  app.post('/api/live/trading-fixture',c=>c.body(null,liveTradingExpiresAt(c)?204:403));
  const fetchRoute=async(req:Request)=>app.fetch(req,{} as Env);
  for(const path of ['/api/live/relay-probe-authorize','/api/live/mirror-events','/api/live/trading-fixture']){
   const raw=new Request(site.origin+path,{method:'POST',headers});
   assert.equal((await fetchRoute(raw)).status,403);
  }
  const forged=new Headers(headers);forged.set('X-RR-Internal-Relay','true');
  assert.equal((await fetchRoute(new Request(site.origin+'/api/live/relay-probe-authorize',{method:'POST',headers:forged}))).status,403);
  const normal=new Headers(headers);normal.set('Sec-Fetch-Site','same-origin');
  assert.equal((await fetchRoute(new Request(site.origin+'/api/live/trading-fixture',{method:'POST',headers:normal}))).status,204);
  wss=installUserRelaySocket(server,fetchRoute,()=>{});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const a=server.address();assert.ok(a&&typeof a!=='string');
  const url='ws://127.0.0.1:'+a.port+USER_RELAY_PATH;
  const denied=async(origin:string,requestHeaders:Record<string,string>)=>new Promise<void>((resolve,reject)=>{
   const ws=new WS(url,{origin,headers:requestHeaders});
   ws.on('unexpected-response',(_r:any,res:any)=>{assert.equal(res.statusCode,403);res.resume();resolve();});
   ws.on('open',()=>{ws.terminate();reject(Error('Unexpected upgrade'));});ws.on('error',reject);
  });
  await denied(site.origin,{Host:site.rpId});
  await denied('https://other.example',{Host:site.rpId,Cookie:cookie});
  await denied(site.origin,{Host:site.rpId,Cookie:cookie,'Sec-Fetch-Site':'cross-site'});
  const seen:any[]=[];
  await new Promise<void>((resolve,reject)=>{
   const ws=new WS(url,{origin:site.origin,headers:{Host:site.rpId,Cookie:cookie}});
   ws.on('open',()=>ws.send('{"connectionId":"fixture"}'));
   ws.on('message',(b:Buffer)=>seen.push(JSON.parse(b.toString())));ws.on('close',()=>resolve());ws.on('error',reject);
  });
  assert.deepEqual(seen,[{status:'connecting'},{status:'connected'}]);assert.equal(authorized,1);assert.equal(reads,1);
  store.revokeSession('owner',session.token);
  await denied(site.origin,{Host:site.rpId,Cookie:cookie});
  assert.equal(authorized,1);assert.equal(reads,1);
 }finally{
  wss?.close();if(server.listening)await new Promise<void>(resolve=>server.close(()=>resolve()));db.close();
  if(previousData===undefined)delete process.env.DATA_DIR;else process.env.DATA_DIR=previousData;
  if(previousSite===undefined)delete process.env.RR_DEVICE_ORIGIN;else process.env.RR_DEVICE_ORIGIN=previousSite;
  rmSync(data,{recursive:true,force:true});
 }
});
