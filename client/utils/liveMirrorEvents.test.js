const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readMirrorEvents,mergeStreamTrades}=require('./liveMirrorEvents');
test('relay decodes split SSE frames with same origin and no provider token',async()=>{
 const batch={status:'connected',dirty:true,trades:[]};
 const raw='data: '+JSON.stringify(batch)+'\n\n',encoder=new TextEncoder(),seen=[];
 await readMirrorEvents('a'.repeat(64),'fixture',new AbortController().signal,b=>seen.push(b),async(url,options)=>{
  assert.equal(url,'/api/live/mirror-events');assert.equal(options.headers['X-RR-Live-Key'],'a'.repeat(64));assert.deepEqual(JSON.parse(options.body),{connectionId:'fixture',transport:'websocket'});
  return new Response(new ReadableStream({start(c){c.enqueue(encoder.encode(raw.slice(0,12)));c.enqueue(encoder.encode(raw.slice(12)));c.close();}}),{headers:{'Content-Type':'text/event-stream'}});
 });
 assert.deepEqual(seen,[batch]);
});
test('recent execution legs update in place by account and trade ID, preserving voids and excluding unmonitored accounts',()=>{
 const t={id:1,accountId:7,price:100,creationTimestamp:'2026-12-04T13:00:00Z',voided:false};
 const result=mergeStreamTrades([t],[{...t,voided:true},{...t,accountId:8},{...t,accountId:9}],new Set([7,8]));
 assert.equal(result.rows.length,2);assert.equal(result.rows[0].voided,true);
 assert.equal(mergeStreamTrades(result.rows,[],new Set([8])).rows.length,1);
});

test('stream failure text is allowlisted and never renders raw provider messages',()=>{
 const {streamReason}=require('./liveMirrorEvents');
 assert.equal(streamReason('WebSocket closed (code 1008)'),'WebSocket closed (code 1008)');
 assert.equal(streamReason('WebSocket stream unavailable (HTTP 409)'),'WebSocket stream unavailable (HTTP 409)');
 assert.equal(streamReason('https://secret?access_token=secret'),'Provider stream unavailable (details withheld)');
});
