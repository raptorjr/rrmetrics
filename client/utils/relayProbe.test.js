const {test}=require('node:test'),assert=require('node:assert/strict');
const {createProbeDecoder,runRelayProbe,FRAMES}=require('./relayProbe');
const enc=new TextEncoder(),frame=(n,at)=>({version:1,sequence:n,kind:n===FRAMES+1?'complete':'sample',preparedAt:100000+at,elapsedMs:at,scheduleLateMs:0,previousWriteMs:n===1?null:2,padding:n<=FRAMES&&n%2===0?'x'.repeat(2048):''});
const s=f=>'data: '+JSON.stringify(f)+'\n\n';
test('probe distinguishes split chunks and delayed coalesced frames without clock synchronization',()=>{
 let at=0;const d=createProbeDecoder({mono:()=>at,wall:()=>200000+at});
 const first=s(frame(1,0));d.push(enc.encode(first.slice(0,8)));d.push(enc.encode(first.slice(8)));
 at=1100;d.push(enc.encode(s(frame(2,25))+s(frame(3,1100))),{loopLagMs:5});
 const r=d.finish();assert.equal(r.complete,false);assert.equal(r.frames.length,3);assert.equal(r.frames[1].relativeDelayMs,1075);assert.equal(r.frames[2].relativeDelayMs,0);assert.equal(r.frames[1].chunkSequence,r.frames[2].chunkSequence);assert.equal(r.frames[2].intervalDifferenceMs,-1075);
});
test('invalid sequence, oversize, malformed timings and truncated stream cannot report success',()=>{
 for(const bad of [frame(2,0),{...frame(1,0),previousWriteMs:3},{...frame(1,0),padding:'secret'},{...frame(1,0),scheduleLateMs:-1}]){
  assert.throws(()=>createProbeDecoder().push(enc.encode(s(bad))));
 }
 assert.throws(()=>createProbeDecoder().push(enc.encode('x'.repeat(262145))));
});
test('complete probe is a single bounded same-origin read, denial stays denial',async()=>{
 let calls=0;
 const r=await runRelayProbe({fetcher:async(url,opts)=>{calls++;assert.equal(url,'/api/live/relay-probe');assert.equal(opts.credentials,'same-origin');assert.equal(opts.body,'{}');return new Response(Array.from({length:FRAMES+1},(_,i)=>s(frame(i+1,i*25))).join(''),{headers:{'Content-Type':'text/event-stream'}});}});
 assert.equal(calls,1);assert.equal(r.complete,true);assert.equal(r.frames.length,FRAMES+1);
 const denied=await runRelayProbe({fetcher:async()=>new Response('private',{status:403})});assert.equal(denied.status,'denied');assert.deepEqual(denied.frames,[]);
 const incomplete=await runRelayProbe({fetcher:async()=>new Response(s(frame(1,0)),{headers:{'Content-Type':'text/event-stream'}})});assert.equal(incomplete.status,'incomplete');
});
