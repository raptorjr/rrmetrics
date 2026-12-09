import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const WS=require('ws');
const {openHub,safeHubFailure}=require('../../../client/utils/liveDiagnostics.js');
test('real server websocket transport observes HTTP 429 without exposing bearer or provider body',async()=>{
 const server=createServer();
 server.on('upgrade',(_request,socket)=>{
  socket.end('HTTP/1.1 429 Too Many Requests\r\nRetry-After: 95\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();assert.ok(address&&typeof address!=='string');
 const port=address.port;
 class LocalSocket extends WS{constructor(_url:string){super('ws://127.0.0.1:'+port,{handshakeTimeout:3000});}}
 try{
  await assert.rejects(openHub('market','fixture-bearer',new AbortController().signal,()=>{},LocalSocket),(error:Error)=>{
   assert.deepEqual(safeHubFailure(error),{code:'rate-limited',retryAfterMs:95000});assert.ok(!error.message.includes('fixture-bearer'));return true;
  });
 }finally{server.close();await once(server,'close');}
});
