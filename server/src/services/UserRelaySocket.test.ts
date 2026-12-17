import {test} from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';import {createRequire} from 'node:module';import {forwardUserRelay,installUserRelaySocket,userRelayHeaders,userRelayUpgradeRejection,USER_RELAY_PATH} from './UserRelaySocket';
const WS=createRequire(import.meta.url)('ws'),enc=new TextEncoder();
test('account socket validates exact same origin and never forwards arbitrary headers',()=>{
 const req={method:'GET',url:USER_RELAY_PATH,headers:{origin:'https://rr.example',host:'rr.example','sec-fetch-site':'same-origin',cookie:'fixture','x-rr-live-key':'private'}};
 assert.equal(userRelayHeaders(req)?.headers.get('Cookie'),'fixture');assert.equal(userRelayHeaders(req)?.headers.has('x-rr-live-key'),false);
 for(const r of [{...req,url:USER_RELAY_PATH+'?x=1'},{...req,headers:{...req.headers,origin:'https://other.example'}},{...req,headers:{...req.headers,'sec-fetch-site':'cross-site'}}])assert.equal(userRelayHeaders(r),null);
});
test('local adapter preserves exact data frames, fragmented reads, denial and cancellation',async()=>{
 const seen:string[]=[];const c=new AbortController();const response=new Response(new ReadableStream({start(s){s.enqueue(enc.encode('data: {"a"'));s.enqueue(enc.encode(':1}\n\ndata: {"b":2}\n\n'));s.close();}}),{headers:{'content-type':'text/event-stream'}});
 await forwardUserRelay(response,c.signal,async data=>{seen.push(data);});assert.deepEqual(seen,['{"a":1}','{"b":2}']);
 await forwardUserRelay(new Response('secret',{status:401,headers:{'X-RR-Device-Auth':'required'}}),c.signal,async data=>{seen.push(data);});
 assert.deepEqual(JSON.parse(seen.at(-1)!),{relayError:401,deviceAuthRequired:true});
 let cancelled=false;const pending=forwardUserRelay(new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'content-type':'text/event-stream'}}),c.signal,async()=>assert.fail());c.abort();await pending;assert.equal(cancelled,true);
});
test('actual upgrade uses existing gate and exactly one scoped internal relay, closes without a second subscription',async()=>{
 const server=createServer();let calls=0,permit=false;const wss=installUserRelaySocket(server,async req=>{
  calls++;assert.equal(req.headers.get('sec-fetch-site'),'same-origin');
  if(req.url.endsWith('relay-probe-authorize'))return new Response(null,{status:permit?204:403});
  assert.ok(req.url.endsWith('/mirror-events'));assert.deepEqual(await req.json(),{connectionId:'fixture',transport:'websocket'});
  return new Response('data: {"status":"connecting"}\n\ndata: {"status":"connected"}\n\n',{headers:{'content-type':'text/event-stream'}});
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const a=server.address();assert.ok(a&&typeof a!=='string');const origin='http://127.0.0.1:'+a.port,url=origin.replace('http:','ws:')+USER_RELAY_PATH;
 try{
  await new Promise<void>((resolve,reject)=>{const ws=new WS(url,{origin,headers:{'Sec-Fetch-Site':'same-origin'}});ws.on('unexpected-response',(_r:any,res:any)=>{assert.equal(res.statusCode,403);res.resume();resolve();});ws.on('error',reject);});
  permit=true;const seen:any[]=[];
  await new Promise<void>((resolve,reject)=>{const ws=new WS(url,{origin,headers:{'Sec-Fetch-Site':'same-origin'}});ws.on('open',()=>ws.send('{"connectionId":"fixture"}'));ws.on('message',(data:Buffer)=>seen.push(JSON.parse(data.toString())));ws.on('close',()=>resolve());ws.on('error',reject);});
  assert.deepEqual(seen,[{status:'connecting'},{status:'connected'}]);assert.equal(calls,3);
 }finally{wss.close();await new Promise<void>(r=>server.close(()=>r()));}
});

test('same-origin upgrade allows absent Fetch Metadata but rejects explicit wrong site and invalid origin',()=>{
 const req={method:'GET',url:USER_RELAY_PATH,headers:{origin:'https://rr.example',host:'rr.example','sec-fetch-site':'same-origin'}};
 assert.equal(userRelayUpgradeRejection(req),null);
 const absent={...req,headers:{...req.headers,'sec-fetch-site':undefined}};
 assert.equal(userRelayUpgradeRejection(absent),null);assert.equal(userRelayHeaders(absent)?.headers.has('sec-fetch-site'),false);
 for(const [changes,reason] of [[{'sec-fetch-site':'cross-site'},'invalid-fetch-site'],[{'sec-fetch-site':'same-site'},'invalid-fetch-site'],[{'sec-fetch-site':'none'},'invalid-fetch-site'],[{'sec-fetch-site':''},'invalid-fetch-site'],[{origin:'https://other.example'},'invalid-origin'],[{origin:'null'},'invalid-origin'],[{origin:undefined},'invalid-origin'],[{origin:'http://rr.example'},'invalid-origin'],[{host:'other.example'},'invalid-origin']] as const){
  const row={...req,headers:{...req.headers,...changes}};assert.equal(userRelayUpgradeRejection(row),reason);assert.equal(userRelayHeaders(row),null);
 }
});

test('actual headerless WebSocket upgrade still requires existing authorization and exact scoped route',async()=>{
 const server=createServer();let calls=0,reads=0;const wss=installUserRelaySocket(server,async req=>{
  calls++;assert.equal(req.headers.has('sec-fetch-site'),false);
  if(req.url.endsWith('relay-probe-authorize'))return new Response(null,{status:req.headers.get('cookie')==='fixture=authorized'?204:403});
  reads++;assert.equal(req.headers.get('cookie'),'fixture=authorized');assert.ok(req.url.endsWith('/mirror-events'));assert.deepEqual(await req.json(),{connectionId:'fixture',transport:'websocket'});
  return new Response('data: {"status":"connecting"}\n\ndata: {"status":"connected"}\n\n',{headers:{'content-type':'text/event-stream'}});
 },()=>{});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const a=server.address();assert.ok(a&&typeof a!=='string');const origin='http://127.0.0.1:'+a.port,url=origin.replace('http:','ws:')+USER_RELAY_PATH;
 try{
  for(const options of [{origin},{origin:'https://other.example',headers:{Cookie:'fixture=authorized'}},{origin,headers:{Cookie:'fixture=authorized','Sec-Fetch-Site':'cross-site'}}]){
   await new Promise<void>((resolve,reject)=>{const ws=new WS(url,options);ws.on('unexpected-response',(_r:any,res:any)=>{assert.equal(res.statusCode,403);res.resume();resolve();});ws.on('open',()=>reject(Error('Unauthorized upgrade')));ws.on('error',reject);});
  }
  assert.equal(calls,1);assert.equal(reads,0);
  const seen:any[]=[];
  await new Promise<void>((resolve,reject)=>{const ws=new WS(url,{origin,headers:{Cookie:'fixture=authorized'}});ws.on('open',()=>ws.send('{"connectionId":"fixture"}'));ws.on('message',(data:Buffer)=>seen.push(JSON.parse(data.toString())));ws.on('close',()=>resolve());ws.on('error',reject);});
  assert.deepEqual(seen,[{status:'connecting'},{status:'connected'}]);assert.equal(calls,3);assert.equal(reads,1);
 }finally{wss.close();await new Promise<void>(r=>server.close(()=>r()));}
});
