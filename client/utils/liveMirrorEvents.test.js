const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readMirrorEvents,mergeStreamTrades,userStreamDiagnostics}=require('./liveMirrorEvents');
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

test('User hub diagnostics distinguish heartbeat receipts from new events and expose only allowlisted metadata',()=>{
 const batch={count:2,lastEventAt:1000,rejectedTrades:0,diagnostics:{counts:{account:0,order:2,position:0,trade:0,secret:99},lastEventKind:'order',unrecognizedCount:1,subscribedAccountCount:2,secret:'private'}};
 const first=userStreamDiagnostics(null,batch,1100);
 assert.deepEqual(first,{count:2,counts:{account:0,order:2,position:0,trade:0},lastEventKind:'order',lastEventAt:1000,lastEventReceivedAt:1100,lastRelayAt:1100,unrecognizedCount:1,subscribedAccountCount:2,rejectedTrades:0,rejectedOrders:null,orderRejectionSamples:null});
 const heartbeat=userStreamDiagnostics(first,batch,1200);assert.equal(heartbeat.lastRelayAt,1200);assert.equal(heartbeat.lastEventReceivedAt,1100);
 assert.equal(userStreamDiagnostics(heartbeat,{...batch,count:3},1300),heartbeat);
 assert.equal(userStreamDiagnostics(heartbeat,{...batch,diagnostics:{...batch.diagnostics,lastEventKind:'secret'}},1300),heartbeat);
 assert.equal(userStreamDiagnostics(null,{status:'connected',dirty:false,trades:[]},1200),null);
 const empty={count:0,lastEventAt:null,rejectedTrades:0,diagnostics:{counts:{account:0,order:0,position:0,trade:0},lastEventKind:null,unrecognizedCount:0,subscribedAccountCount:2}};
 assert.equal(userStreamDiagnostics(null,empty,1400).lastEventReceivedAt,null);
 assert.equal(userStreamDiagnostics(heartbeat,empty,1400),heartbeat);
});

test('diagnostic rejection shapes allow only fixed names and type labels',()=>{
 const batch={count:1,lastEventAt:1000,rejectedTrades:0,rejectedOrders:1,diagnostics:{counts:{account:0,order:1,position:0,trade:0},lastEventKind:'order',unrecognizedCount:0,subscribedAccountCount:2},orderRejectionSamples:[{reasons:['updateTimestamp','private'],argumentKind:'array',argumentCount:1,arguments:[{kind:'object',fields:{updateTimestamp:'missing',id:'private',secret:'private'},wrappers:{data:'object'},unknownFieldCount:1}],nested:{secret:{kind:'object'},data:{kind:'object',fields:{id:'number'}}}}]};
 const report=userStreamDiagnostics(null,batch,1100);assert.deepEqual(report.orderRejectionSamples[0].reasons,['updateTimestamp']);assert.equal(report.orderRejectionSamples[0].arguments[0].fields.id,'other');assert.equal(report.orderRejectionSamples[0].nested.data.fields.id,'number');assert.ok(!JSON.stringify(report).includes('private'));assert.ok(!JSON.stringify(report).includes('secret'));
});

test('market relay carries structured replacement and rate limiting without raw provider text',async()=>{
 const {readMarketEvents}=require('./liveMirrorEvents');
 const frames=[{status:'replaced',revoked:false,overflow:false,replaced:true,events:[]},{status:'rate-limited',revoked:false,overflow:false,replaced:false,retryAfterMs:90000,events:[]}];
 const seen=[];
 await readMarketEvents(null,'fixture',['A'],new AbortController().signal,b=>seen.push(b),async()=>new Response(frames.map(b=>'data: '+JSON.stringify(b)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}}));
 assert.deepEqual(seen,frames);
 await assert.rejects(readMarketEvents(null,'fixture',['A'],new AbortController().signal,()=>{},async()=>new Response(JSON.stringify({retryAfterMs:120000}),{status:429})),e=>e.status===429&&e.retryAfterMs===120000);
});

test('reference quote is validated separately from the actual market tick',async()=>{
 const {readMarketEvents}=require('./liveMirrorEvents'),referenceQuote={ms:100,price:100,previousClose:98};
 const event={contractId:'A',trades:[{ms:200,price:101,volume:1}],quote:null,referenceQuote};
 const frame={status:'connected',revoked:false,overflow:false,events:[event]};
 const fetchFrame=async data=>new Response('data: '+JSON.stringify(data)+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
 const seen=[];
 await readMarketEvents(null,'fixture',['A'],new AbortController().signal,b=>seen.push(b),()=>fetchFrame(frame));
 assert.deepEqual(seen,[frame]);
 await assert.rejects(readMarketEvents(null,'fixture',['A'],new AbortController().signal,()=>{},()=>fetchFrame({...frame,events:[{...event,referenceQuote:{...referenceQuote,previousClose:-1}}]})),/Invalid event relay batch/);
});

test('versioned market relay validates baseline, sequenced continuation and exact contract scope',async()=>{
 const {readMarketEvents}=require('./liveMirrorEvents'),epoch='12345678-1234-4234-8234-123456789abc';
 const snapshot={epoch,sequence:2,observedSinceMs:61000,retainedFromMs:60000,candidateFromMs:120000,capturedAtMs:125000,lastTradeMs:124000,invalid:false,bars:[{time:120,open:100,high:102,low:99,close:101,volume:2}]};
 const base={status:'connected',revoked:false,overflow:false,events:[],continuity:1,snapshots:[{contractId:'A',snapshot}]};
 const next={status:'connected',revoked:false,overflow:false,events:[{contractId:'A',trades:[{ms:126000,price:103,volume:1,epoch,sequence:3}],quote:null}],updates:[{contractId:'A',update:{epoch,sequence:3,invalid:false,bars:[{time:120,open:100,high:103,low:99,close:103,volume:3}]}}]};
 const fetchFrames=frames=>async(_url,options)=>{
  assert.equal(JSON.parse(options.body).continuity,1);
  return new Response(frames.map(b=>'data: '+JSON.stringify(b)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
 };
 const seen=[],read=(frames)=>readMarketEvents(null,'fixture',['A'],new AbortController().signal,b=>seen.push(b),fetchFrames(frames),{continuity:true});
 await read([base,next]);assert.deepEqual(seen,[base,next]);
 for(const bad of [
  [next],
  [{...base,snapshots:[{contractId:'B',snapshot}]}],
  [{...base,snapshots:[{contractId:'A',snapshot:{...snapshot,bars:[...snapshot.bars,...snapshot.bars]}}]}],
  [base,{...next,events:[{...next.events[0],trades:[{ms:126000,price:103,volume:1}]}]}],
  [base,{...next,updates:[]}],
  [base,{...next,updates:[{contractId:'B',update:next.updates[0].update}]}],
  [base,base]
 ])await assert.rejects(read(bad),/Invalid event relay batch/);
});

test('automatic chart view identity and release are scoped same-origin requests',async()=>{
 const {readMarketEvents,releaseMarketView}=require('./liveMirrorEvents'),view={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',revision:1};
 await readMarketEvents(null,'fixture',['MGC'],new AbortController().signal,()=>{},async(url,options)=>{
  assert.equal(url,'/api/live/market-events');assert.deepEqual(JSON.parse(options.body),{connectionId:'fixture',contractIds:['MGC'],continuity:1,view,transport:'websocket'});
  return new Response('data: '+JSON.stringify({status:'connected',revoked:false,overflow:false,events:[],continuity:1,snapshots:[{contractId:'MGC',snapshot:null}]})+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
 },{continuity:true,view});
 await releaseMarketView('fixture',{...view,revision:2},async(url,options)=>{
  assert.equal(url,'/api/live/market-view-release');assert.equal(options.keepalive,true);assert.equal(options.credentials,'same-origin');
  assert.deepEqual(JSON.parse(options.body),{connectionId:'fixture',view:{...view,revision:2}});
  return new Response('{}');
 });
});


test('full-day relay is negotiated explicitly and legacy readers keep the two-hour bound',async()=>{
 const {readMarketEvents}=require('./liveMirrorEvents'),epoch='12345678-1234-4234-8234-123456789abc',capturedAtMs=1440*60000-1;
 const snapshot={epoch,sequence:1440,observedSinceMs:0,retainedFromMs:0,candidateFromMs:60000,capturedAtMs,lastTradeMs:capturedAtMs,invalid:false,bars:Array.from({length:1440},(_,i)=>({time:i*60,open:100,high:100,low:100,close:100,volume:1}))};
 const frame={status:'connected',revoked:false,overflow:false,events:[],continuity:1,snapshots:[{contractId:'A',snapshot}]};
 let seen;
 const fetcher=async(_url,options)=>{assert.equal(JSON.parse(options.body).snapshotMinutes,1440);return new Response('data: '+JSON.stringify(frame)+'\n\n',{headers:{'Content-Type':'text/event-stream'}});};
 await readMarketEvents(null,'fixture',['A'],new AbortController().signal,b=>seen=b,fetcher,{continuity:true,snapshotMinutes:1440});
 assert.equal(seen.snapshots[0].snapshot.bars.length,1440);
 await assert.rejects(readMarketEvents(null,'fixture',['A'],new AbortController().signal,()=>{},async()=>new Response('data: '+JSON.stringify(frame)+'\n\n',{headers:{'Content-Type':'text/event-stream'}}),{continuity:true}),/Invalid event relay batch/);
});


test('versioned account frames reject gaps, duplicates, mixed legacy frames and invalid timings; new connection restarts sequence',async()=>{
 const base={status:'connected',dirty:true,trades:[]},frame=n=>({...base,relayTiming:{version:1,sequence:n,emittedAt:1020,eventCount:1,firstHubAt:1000,lastHubAt:1000,observerMaxMs:2,fanoutMaxMs:4}});
 const read=(frames,seen=[])=>readMirrorEvents(null,'fixture',new AbortController().signal,b=>seen.push(b),async()=>new Response(frames.map(b=>'data: '+JSON.stringify(b)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}}));
 const seen=[];await read([frame(1),frame(2)],seen);assert.equal(seen.length,2);await read([frame(1)]);
 for(const rows of [[frame(2)],[frame(1),frame(3)],[frame(1),frame(1)],[base,frame(1)],[frame(1),base],[{...frame(1),relayTiming:{...frame(1).relayTiming,fanoutMaxMs:-1}}]])await assert.rejects(read(rows),/Invalid event relay batch/);
 await read([base,base]);
});
