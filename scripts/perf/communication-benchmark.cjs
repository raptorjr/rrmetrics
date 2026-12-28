#!/usr/bin/env node
// Provider and client communication benchmark.
//
// Runs the real RR Metrics server of one or more checkouts against a fake
// TopstepX on loopback, drives it like an open Live tab (account mirror,
// fast-baseline loop, user relay, chart loads, market stream), then like a
// closed tab, and reports provider calls, readiness waits, tick latency and
// client traffic. Comparing two checkouts gives a before/after measurement
// with identical, repeatable conditions. No real provider, no credentials,
// no orders: order routes are counted and the run fails if any is called.
//
// Usage:
//   node scripts/perf/communication-benchmark.cjs \
//     --checkout before=/path/to/base --checkout after=/path/to/head \
//     [--active-seconds 120] [--idle-seconds 90] [--out results.json] [--markdown report.md]
//     [--quiet-accounts 0]   extra accounts with nothing on them
'use strict';
const {spawn,spawnSync}=require('node:child_process');
const fs=require('node:fs');
const zlib=require('node:zlib');
const http=require('node:http');
const net=require('node:net');
const os=require('node:os');
const path=require('node:path');
const {startFakeTopstepX,CONTRACTS,ACCOUNT}=require('./fake-topstepx.cjs');
const ACCOUNT_ID=ACCOUNT.id;

const MIRROR_ROUTES=['Account/search','Position/searchOpen','Order/searchOpen','Order/v2/query','Trade/search'];
const SITE={origin:'https://rr.bench',host:'rr.bench'};
const HERE=__dirname;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function parseArgs(argv){
 const args={checkouts:[],active:120,idle:90,out:null,markdown:null,tradeLegs:200,quietAccounts:0};
 for(let i=0;i<argv.length;i++){
  const a=argv[i],v=argv[i+1];
  if(a==='--checkout'){const [label,dir]=v.split('=');if(!label||!dir)throw Error('--checkout label=path');args.checkouts.push({label,dir:path.resolve(dir)});i++;}
  else if(a==='--active-seconds'){args.active=Number(v);i++;}
  else if(a==='--idle-seconds'){args.idle=Number(v);i++;}
  else if(a==='--trade-legs'){args.tradeLegs=Number(v);i++;}
  else if(a==='--quiet-accounts'){args.quietAccounts=Number(v);i++;}
  else if(a==='--out'){args.out=v;i++;}
  else if(a==='--markdown'){args.markdown=v;i++;}
  else throw Error('Unknown argument '+a);
 }
 if(!args.checkouts.length)throw Error('At least one --checkout label=path is required.');
 return args;
}
const freePort=()=>new Promise((resolve,reject)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});s.on('error',reject);});
const quantile=(values,q)=>{if(!values.length)return null;const s=[...values].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.max(0,Math.ceil(q*s.length)-1))];};
const round=v=>v==null?null:Math.round(v*10)/10;

function client(port,cookie){
 // Like a browser: offer compression; byte counts are what travels on the wire.
 const headers=extra=>({Origin:SITE.origin,Host:SITE.host,'Sec-Fetch-Site':'same-origin',Cookie:cookie,'Content-Type':'application/json','Accept-Encoding':'gzip, deflate, br',...extra});
 let requests=0,bytes=0;const byPath={};
 const count=(pathname,n,request)=>{const e=byPath[pathname]??={requests:0,bytes:0};e.bytes+=n;bytes+=n;if(request){e.requests++;requests++;}};
 function post(pathname,body,{signal}={}){
  return new Promise((resolve,reject)=>{
   const started=performance.now(),payload=JSON.stringify(body);
   const req=http.request({host:'127.0.0.1',port,path:pathname,method:'POST',headers:headers({'Content-Length':Buffer.byteLength(payload)}),signal},res=>{
    const chunks=[];res.on('data',c=>chunks.push(c));
    res.on('end',()=>{const buf=Buffer.concat(chunks);count(pathname,buf.length,true);const enc=res.headers['content-encoding'];let json=null;try{const text=(enc==='br'?zlib.brotliDecompressSync(buf):enc==='gzip'?zlib.gunzipSync(buf):buf).toString('utf8');json=JSON.parse(text);}catch{}resolve({status:res.statusCode,json,bytes:buf.length,ms:performance.now()-started});});
    res.on('error',reject);
   });
   req.on('error',reject);req.end(payload);
  });
 }
 // Server-sent events over POST, as the browser uses them.
 function stream(pathname,body,onFrame,signal){
  return new Promise((resolve)=>{
   const payload=JSON.stringify(body);
   const req=http.request({host:'127.0.0.1',port,path:pathname,method:'POST',headers:headers({'Content-Length':Buffer.byteLength(payload)}),signal},res=>{
    count(pathname,0,true);let buffer='';
    res.setEncoding('utf8');
    res.on('data',chunk=>{
     count(pathname,Buffer.byteLength(chunk),false);buffer+=chunk;let end;
     while((end=buffer.indexOf('\n\n'))>=0){
      const block=buffer.slice(0,end);buffer=buffer.slice(end+2);
      const data=block.split('\n').filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
      if(data){let json=null;try{json=JSON.parse(data);}catch{}onFrame(json,performance.now());}
     }
    });
    res.on('end',()=>resolve(res.statusCode));res.on('error',()=>resolve(res.statusCode));
   });
   req.on('error',()=>resolve(null));req.end(payload);
  });
 }
 // WebSocket relay (as the client prefers it); resolves 'unavailable' if the
 // upgrade or subscription fails before the first frame, so the caller can fall back.
 function socket(pathname,body,onFrame,signal){
  const WS=require('ws');
  return new Promise(resolve=>{
   let frames=0,done=false;const finish=v=>{if(!done){done=true;resolve(v);}};
   const ws=new WS('ws://127.0.0.1:'+port+pathname,{origin:SITE.origin,headers:{Host:SITE.host,Cookie:cookie}});
   const abort=()=>{try{ws.close();}catch{}finish(frames?'closed':'aborted');};
   signal.addEventListener('abort',abort,{once:true});
   ws.on('open',()=>{count(pathname,0,true);ws.send(JSON.stringify(body));});
   ws.on('message',data=>{frames++;count(pathname,data.length,false);let json=null;try{json=JSON.parse(data.toString());}catch{}onFrame(json,performance.now());});
   ws.on('unexpected-response',(_q,res)=>{if(process.env.RR_BENCH_TRACE)process.stderr.write('market socket HTTP '+res.statusCode+'\n');res.resume();finish('unavailable');});
   ws.on('close',(code)=>{if(process.env.RR_BENCH_TRACE)process.stderr.write('market socket close '+code+' frames '+frames+'\n');});
   ws.on('error',()=>finish(frames?'closed':'unavailable'));
   ws.on('close',()=>finish(frames?'closed':'unavailable'));
  });
 }
 return {post,stream,socket,stats:()=>({requests,bytes,byPath})};
}
function tradePrices(value,contractId,out=[]){
 if(Array.isArray(value)){for(const v of value)tradePrices(v,contractId,out);return out;}
 if(!value||typeof value!=='object')return out;
 if(value.contractId===contractId&&Array.isArray(value.trades))for(const t of value.trades)if(t&&typeof t.price==='number')out.push(t.price);
 for(const [k,v] of Object.entries(value))if(k!=='trades'&&v&&typeof v==='object')tradePrices(v,contractId,out);
 return out;
}
function restCalls(calls,from,to){
 const byRoute={};let total=0;
 for(const c of calls){if(c.at<from||c.at>=to||c.route.startsWith('hub/')||c.route.startsWith('invoke/'))continue;byRoute[c.route]=(byRoute[c.route]??0)+1;total++;}
 const minutes=(to-from)/60000,sum=routes=>routes.reduce((n,r)=>n+(byRoute[r]??0),0);
 return {total,perMinute:round(total/minutes),accountMirrorPerMinute:round(sum(MIRROR_ROUTES)/minutes),chartPerMinute:round(sum(['History/retrieveBars','Contract/available','Contract/searchById'])/minutes),byRoute:Object.fromEntries(Object.entries(byRoute).sort().map(([k,v])=>[k,round(v/minutes)]))};
}

function rawGet(port,pathname,headers){
 return new Promise((resolve,reject)=>{const q=http.get({host:'127.0.0.1',port,path:pathname,headers},res=>{const chunks=[];res.on('data',d=>chunks.push(d));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));});q.on('error',reject);});
}
async function appLoad(port,cookie){
 const base={Host:SITE.host,Cookie:cookie,'Accept-Encoding':'gzip, deflate, br'};
 const page=await rawGet(port,'/trades',base);
 if(page.status!==200)return null;
 const enc=page.headers['content-encoding'],html=(enc==='br'?zlib.brotliDecompressSync(page.body):enc==='gzip'?zlib.gunzipSync(page.body):page.body).toString();
 const urls=[...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map(m=>m[1]))];
 const first=[];
 for(const url of urls){const r=await rawGet(port,url,base);if(r.status!==200)return null;first.push({url,bytes:r.body.length,cache:r.headers['cache-control']??'',etag:r.headers.etag??null,lastModified:r.headers['last-modified']??null});}
 let reload=page.body.length;
 for(const f of first){
  // As a browser: no-store = download again, no revalidation.
  if(/\bno-store\b/.test(f.cache)){const r=await rawGet(port,f.url,base);reload+=r.body.length;continue;}
  if(/\bimmutable\b/.test(f.cache)||/max-age=(\d+)/.test(f.cache)&&Number(/max-age=(\d+)/.exec(f.cache)[1])>0)continue;
  const cond=f.etag?{'If-None-Match':f.etag}:f.lastModified?{'If-Modified-Since':f.lastModified}:{};
  const r=await rawGet(port,f.url,{...base,...cond});reload+=r.body.length;
 }
 const kb=n=>Math.round(n/102.4)/10;
 return {firstKB:kb(page.body.length+first.reduce((n,f)=>n+f.bytes,0)),reloadKB:kb(reload),assets:first.map(f=>({url:f.url.replace(/\?.*$/,''),kb:kb(f.bytes),cache:f.cache||'none'}))};
}
async function runCheckout({label,dir},{active,idle,tradeLegs,quietAccounts}){
 if(!fs.existsSync(path.join(dir,'server/src/node.ts')))throw Error(label+': not an RR Metrics checkout: '+dir);
 const fake=await startFakeTopstepX({tradeLegs,quietAccounts});
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-bench-'));
 const env={...process.env,DATA_DIR:dataDir,RR_DEVICE_ORIGIN:SITE.origin,RR_BENCH_PROVIDER:fake.origin,NODE_ENV:'production'};
 let server=null;
 const log=fs.createWriteStream(path.join(os.tmpdir(),'rr-bench-'+label+'-server.log'));
 try{
  const seeded=spawnSync(process.execPath,['--import','tsx',path.join(HERE,'seed-benchmark.mts'),dir],{cwd:dir,env,encoding:'utf8'});
  if(seeded.status!==0)throw Error(label+': seed failed\n'+seeded.stderr);
  const {cookie,connectionId}=JSON.parse(seeded.stdout.trim().split('\n').pop());
  const port=await freePort();
  server=spawn(process.execPath,['--require',path.join(HERE,'redirect-provider.cjs'),'--import','tsx','server/src/node.ts'],{cwd:dir,env:{...env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
  server.stdout.pipe(log);server.stderr.pipe(log);
  for(let i=0;;i++){
   if(server.exitCode!==null)throw Error(label+': server exited early (see '+log.path+')');
   const ok=await new Promise(r=>{const q=http.get({host:'127.0.0.1',port,path:'/api/health',headers:{Host:SITE.host}},res=>{res.resume();r(res.statusCode===200);});q.on('error',()=>r(false));});
   if(ok)break;if(i>150)throw Error(label+': server did not start');await sleep(200);
  }
  const c=client(port,cookie),stop=new AbortController(),signal=stop.signal;

  const activeFrom=Date.now();
  const result={label,checkout:dir,activeSeconds:active,idleSeconds:idle,tradeLegs,quietAccounts};
  // 0. App load like a browser: first visit, then a reload that honours
  // Cache-Control and revalidates with ETag. Needs a built checkout.
  result.appLoad=await appLoad(port,cookie);
  // 1. Enroll the managed account mirror, as the Live page does on open.
  const enroll=await c.post('/api/live/mirror',{connectionId,managed:true,enroll:true,transport:'websocket'});
  result.enroll={status:enroll.status,ms:round(enroll.ms)};
  if(enroll.status!==200)throw Error(label+': mirror enroll failed with HTTP '+enroll.status+' '+JSON.stringify(enroll.json));
  let knownVersion=enroll.json?.managedVersion;
  const relayFrames={count:0};
  const relay=c.stream('/api/live/mirror-events',{connectionId,transport:'websocket'},()=>{relayFrames.count++;},signal);
  // 2. Ordinary managed poll loop (current browser cadence: 1 s after each response).
  const poll=(async()=>{
   let n=0,changed=0;
   while(!signal.aborted){
    const r=await c.post('/api/live/mirror',{connectionId,managed:true,transport:'websocket',...(knownVersion?{knownVersion}:{})},{signal}).catch(()=>null);
    if(!r)break;n++;
    if(r.json?.unchanged!==true&&r.json?.managedVersion){changed++;knownVersion=r.json.managedVersion;}
    if(process.env.RR_BENCH_DUMP&&r.json?.unchanged!==true&&r.json?.managedSnapshot)fs.writeFileSync(process.env.RR_BENCH_DUMP,JSON.stringify(r.json));
    await sleep(r.status===429?Math.max(1000,r.json?.retryAfterMs??1000):(r.json?.nextPollMs??1000));
   }
   return {requests:n,fullPayloads:changed};
  })();
  // 3. Fast-baseline loop, as maintainManagedBaseline runs it (1 s between
  // reads; `initial` until the first accepted baseline, as the client sends it).
  const baselines=[];
  const baselineLoop=(loopSignal,list)=>(async()=>{
   const started=performance.now();let first=null;
   while(!loopSignal.aborted){
    const r=await c.post('/api/live/mirror',{connectionId,managed:true,transport:'websocket',baseline:true,...(first===null?{initial:true}:{})},{signal:loopSignal}).catch(()=>null);
    if(!r)break;
    const accepted=r.status===200&&r.json?.sharedSnapshot===false&&r.json?.managedCurrent===true;
    list.push({ms:r.ms,accepted,status:r.status});
    if(accepted&&first===null)first=performance.now()-started;
    await sleep(1000);
   }
   return first;
  })();
  const baseline=baselineLoop(signal,baselines);
  // 4. Charts: catalogue, then three markets at once (a multi-market layout).
  const catalogue=await c.post('/api/live/market-catalogue',{connectionId});
  result.catalogue={status:catalogue.status,ms:round(catalogue.ms)};
  const chartStarted=performance.now();let throttled=0;
  const loads=await Promise.all(CONTRACTS.map(async contract=>{
   for(let attempt=0;attempt<4;attempt++){
    const r=await c.post('/api/live/market-bars',{connectionId,contractId:contract.id,initial:true});
    if(r.status!==429)return {status:r.status,doneAt:performance.now()};
    throttled++;await sleep(Math.min(5000,Math.max(250,r.json?.retryAfterMs??1500)));
   }
   return {status:429,doneAt:performance.now()};
  }));
  result.charts={markets:loads.length,allLoadedMs:round(Math.max(...loads.map(l=>l.doneAt))-chartStarted),throttled429:throttled,statuses:loads.map(l=>l.status)};
  // 5. Market stream for one contract: match unique trade prices to emission.
  const contractId=CONTRACTS[0].id,latencies=[];let connectedAt=null;const seen=new Set();
  const onMarketFrame=(frame,at)=>{
   if(frame?.status==='connected'&&connectedAt===null){connectedAt=at;return;}
   if(connectedAt===null)return;
   for(const price of tradePrices(frame,contractId)){
    if(seen.has(price))continue;seen.add(price);
    const emitted=fake.emitted.find(e=>e.contractId===contractId&&e.price===price);
    if(emitted&&emitted.at>=connectedAt)latencies.push(at-emitted.at);
   }
  };
  // Like the client: market WebSocket first, SSE when it is unavailable.
  let marketTransport='websocket';
  const market=c.socket('/api/live/market-events-ws',{connectionId,contractIds:[contractId]},onMarketFrame,signal).then(r=>{
   if(r!=='unavailable'||signal.aborted)return r;
   marketTransport='sse';connectedAt=null;
   return c.stream('/api/live/market-events',{connectionId,contractIds:[contractId],transport:'websocket'},onMarketFrame,signal);
  });
  // Stream shadow check: one fixture order announced on the User Hub, one
  // whose event is dropped. Only the dropped one may be reported as missed.
  let fixtures=null;
  if(active>=75){await sleep(Math.max(0,activeFrom+20_000-Date.now()));fixtures={announced:fake.fixtureOrder({announce:true}),dropped:fake.fixtureOrder({announce:false})};}
  await sleep(Math.max(0,activeFrom+active*1000-Date.now()));
  // Reload on a server that has been running a while (maximum brotli ready).
  const later=result.appLoad?await appLoad(port,cookie):null;if(later)result.appLoad.reloadKB=later.reloadKB;
  const activeTo=Date.now();
  stop.abort();
  const [pollStats,firstBaseline]=await Promise.all([poll,baseline,relay,market]);
  const clientStats=c.stats(),activeMinutes=(activeTo-activeFrom)/60000;
  result.providerActive=restCalls(fake.calls,activeFrom,activeTo);
  const accepted=baselines.filter(b=>b.accepted).map(b=>b.ms);
  result.baseline={firstMs:round(firstBaseline),reads:baselines.length,accepted:accepted.length,medianMs:round(quantile(accepted,0.5)),p95Ms:round(quantile(accepted,0.95)),maxMs:round(accepted.length?Math.max(...accepted):null)};
  result.marketTicks={transport:marketTransport,samples:latencies.length,medianMs:round(quantile(latencies,0.5)),p95Ms:round(quantile(latencies,0.95)),maxMs:round(latencies.length?Math.max(...latencies):null)};
  result.client={requestsPerMinute:round(clientStats.requests/activeMinutes),kilobytesPerMinute:round(clientStats.bytes/1024/activeMinutes),managedPolls:pollStats.requests,byPath:Object.fromEntries(Object.entries(clientStats.byPath).map(([k,v])=>[k,{requestsPerMinute:round(v.requests/activeMinutes),kilobytesPerMinute:round(v.bytes/1024/activeMinutes)}])),fullPayloads:pollStats.fullPayloads,relayFrames:relayFrames.count};
  // 6. Tab closed without an explicit stop: what keeps running on its own?
  const idleFrom=Date.now();
  await sleep(idle*1000);
  result.providerIdle=restCalls(fake.calls,idleFrom,Date.now());
  // 7. Tab reopened (phone wake): time until fast trading is ready again.
  const reopen=new AbortController(),reopenedAt=performance.now();
  await c.post('/api/live/mirror',{connectionId,managed:true,transport:'websocket'}).catch(()=>null);
  const reopenRelay=c.stream('/api/live/mirror-events',{connectionId,transport:'websocket'},()=>{},reopen.signal);
  const reopenBaselines=[];const reopenLoop=baselineLoop(reopen.signal,reopenBaselines);
  const deadline=performance.now()+25_000;
  while(performance.now()<deadline&&!reopenBaselines.some(b=>b.accepted))await sleep(100);
  const reopenReadyMs=reopenBaselines.some(b=>b.accepted)?performance.now()-reopenedAt:null;
  reopen.abort();await Promise.all([reopenLoop,reopenRelay]);
  result.reopen={readyMs:round(reopenReadyMs)};
  const shadow=await c.post('/api/live/stream-shadow',{}).catch(()=>null);
  if(shadow?.status===200&&shadow.json?.total){
   const findings=shadow.json.findings??[],is=(id,outcome)=>findings.some(f=>f.entity==='o:'+ACCOUNT_ID+':'+id&&(!outcome||f.outcome===outcome));
   result.streamShadow={checks:shadow.json.total.checks,missed:shadow.json.total.missed,late:shadow.json.total.late,droppedDetected:fixtures?(is(fixtures.dropped,'missed')?1:0):null,falseAlarms:fixtures?(is(fixtures.announced)?1:0)+findings.filter(f=>!String(f.entity).startsWith('o:'+ACCOUNT_ID+':')).length:null};
  }else result.streamShadow=null;
  result.orderRouteCalls=fake.orderAttempts();
  if(result.orderRouteCalls!==0)throw Error(label+': an order route was called during the benchmark');
  return result;
 }finally{
  if(server&&server.exitCode===null){server.kill('SIGTERM');await Promise.race([new Promise(r=>server.once('exit',r)),sleep(5000)]);if(server.exitCode===null)server.kill('SIGKILL');}
  await fake.close();log.end();
  fs.rmSync(dataDir,{recursive:true,force:true});
 }
}

const METRICS=[
 ['App first load (KB)','appLoad.firstKB','lower'],
 ['App reload, warm server (KB)','appLoad.reloadKB','lower'],
 ['Provider calls/min, tab open','providerActive.perMinute','lower'],
 ['… account mirror, tab open','providerActive.accountMirrorPerMinute','lower'],
 ['… charts/archive, tab open','providerActive.chartPerMinute','lower'],
 ['Provider calls/min, tab closed','providerIdle.perMinute','lower'],
 ['… account mirror, tab closed','providerIdle.accountMirrorPerMinute','lower'],
 ['Fast trading ready after open (ms)','baseline.firstMs','lower'],
 ['Fast trading ready after reopen (ms)','reopen.readyMs','lower'],
 ['Fast baseline median (ms)','baseline.medianMs','lower'],
 ['Fast baseline p95 (ms)','baseline.p95Ms','lower'],
 ['Fast baselines accepted','baseline.accepted','higher'],
 ['Market stream transport','marketTicks.transport','none'],
 ['Market tick median (ms)','marketTicks.medianMs','lower'],
 ['Market tick p95 (ms)','marketTicks.p95Ms','lower'],
 ['Three charts loaded (ms)','charts.allLoadedMs','lower'],
 ['Chart 429 retries','charts.throttled429','lower'],
 ['Stream checks (REST vs stream)','streamShadow.checks','higher'],
 ['Dropped stream event detected','streamShadow.droppedDetected','higher'],
 ['Stream false alarms','streamShadow.falseAlarms','lower'],
 ['Browser requests/min','client.requestsPerMinute','lower'],
 ['Browser KB/min received','client.kilobytesPerMinute','lower'],
];
const get=(o,p)=>p.split('.').reduce((v,k)=>v?.[k],o);
function markdown(results){
 const head='| Metric | '+results.map(r=>r.label).join(' | ')+(results.length===2?' | Change |':' |');
 const sep='| --- |'+results.map(()=>' ---: |').join('')+(results.length===2?' ---: |':'');
 const rows=METRICS.map(([name,key,better])=>{
  const vals=results.map(r=>get(r,key));
  let change='';
  if(results.length===2&&typeof vals[0]==='number'&&typeof vals[1]==='number'){
   const d=vals[1]-vals[0],pct=vals[0]?Math.round(d/vals[0]*100):null;
   // Up to ~5 % run-to-run noise was seen between identical commits; flag only >=10 %.
   // …and ignore tiny absolute moves (sub-5 ms timings, sub-100 ms load times).
   // Readiness depends on where the scheduled 10 s read falls: ±1 s between identical runs.
   const floor=/tick/i.test(name)?5:/ready after/i.test(name)?1000:/\(ms\)/.test(name)?100:/\(KB\)/.test(name)?10:0;
   const meaningful=(vals[0]?Math.abs(d/vals[0])>=0.10:d!==0)&&Math.abs(d)>=floor;
   const good=!meaningful?' ≈':(better==='lower'?d<0:d>0)?' ✅':' ⚠️';
   change=' | '+(d>0?'+':'')+round(d)+(pct===null?'':' ('+(pct>0?'+':'')+pct+'%)')+good;
  }else if(results.length===2)change=' | –';
  return '| '+name+' | '+vals.map(v=>v??'–').join(' | ')+change+' |';
 });
 const routes=results.map(r=>'**'+r.label+'** tab open: '+Object.entries(r.providerActive.byRoute).map(([k,v])=>k+' '+v).join(', ')+' · tab closed: '+(Object.entries(r.providerIdle.byRoute).map(([k,v])=>k+' '+v).join(', ')||'none'));
 const traffic=results.map(r=>'**'+r.label+'** '+Object.entries(r.client.byPath).map(([k,v])=>k.replace('/api/live/','')+' '+v.requestsPerMinute+' req, '+v.kilobytesPerMinute+' KB').join(' · '));
 return ['### RR Metrics communication benchmark','',`Fake TopstepX on loopback with ${results[0].tradeLegs} trade legs in the last 24 h${results[0].quietAccounts?` and ${results[0].quietAccounts} quiet accounts`:''}, ${results[0].activeSeconds} s with a Live tab open, then ${results[0].idleSeconds} s after it closed. Same scenario for every checkout.`,'',head,sep,...rows,'','Provider calls per minute by route:','',...routes.map(r=>'- '+r),'','Browser traffic per minute by endpoint:','',...traffic.map(r=>'- '+r),''].join('\n');
}

(async()=>{
 const args=parseArgs(process.argv.slice(2));
 const results=[];
 for(const checkout of args.checkouts){
  process.stderr.write('Benchmarking '+checkout.label+' ('+checkout.dir+')…\n');
  results.push(await runCheckout(checkout,args));
 }
 const report=markdown(results);
 if(args.out)fs.writeFileSync(args.out,JSON.stringify(results,null,2));
 if(args.markdown)fs.writeFileSync(args.markdown,report);
 process.stdout.write(report+'\n');
})().catch(error=>{console.error(error.stack||String(error));process.exit(1);});
