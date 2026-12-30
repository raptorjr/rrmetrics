// Loopback-only lifecycle probe. Browser runs the same read, intent and
// lifecycle modules as Live. Authenticated React coverage lives in device-auth-preview.
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {chromium,webkit}=require('playwright');

const modules=['tradingDiagnostics','connectionTrace','recovery','liveResume','projectxMarketEvents','liveDiagnostics','liveAccess','userRelayTiming','userRelaySocket','liveMirrorEvents','liveConnectionIntent'];
const scripts=modules.map(name=>{
 const source=fs.readFileSync(path.join(__dirname,'../client/utils/'+name+'.js'),'utf8');
 return '(()=>{const module={exports:{}};\n'+source+'\nwindow.modules["./'+name+'"]=module.exports;})();';
}).join('\n');
const app='window.modules={};window.require=name=>window.modules[name];\n'+scripts+String.raw`
 const {readLiveConnections}=require('./liveAccess');
 const {observeLiveResume}=require('./liveResume');
 const {readMirrorEvents}=require('./liveMirrorEvents');
 const intent=require('./liveConnectionIntent').browserLiveConnectionIntent('b'.repeat(64));
 window.ticks=0;window.wakes=0;window.freezes=0;
 setInterval(()=>window.ticks++,20);
 document.addEventListener('freeze',()=>{window.freezes++;window.atFreeze=window.ticks;});
 document.addEventListener('resume',()=>{window.atResume=window.ticks;});
 window.probe=async()=>{
  try{await readLiveConnections(null,fetch,650);return 'ok';}
  catch(e){return e.code||e.status||'offline';}
 };
 observeLiveResume(document,window,()=>{window.wakes++;window.lastProbe=window.probe();});
 window.remember=()=>intent.connect('fixture','websocket');
 window.restored=()=>intent.restore([{id:'fixture'}]);
 window.events=0;
 window.listen=()=>{
  const controller=new AbortController();
  window.stopStream=()=>controller.abort();
  window.stream=readMirrorEvents(null,'fixture',controller.signal,()=>window.events++).catch(()=>{});
 };
 window.ready=true;
`;
// An independent CDP pipe avoids Playwright's per-target focus emulation,
// which can keep document.visibilityState visible even behind another tab.
// Only the disposable loopback fixture is loaded. No debugging port.
async function freezeProbe(url,disconnect,reconnect){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'rr-freeze-'));
 const chrome=require('node:child_process').spawn(process.env.CHROMIUM_PATH||chromium.executablePath(),
  // Chromium refuses to start as root without --no-sandbox (Playwright's launch adds it itself;
  // this direct spawn must too). Only applies in root containers such as the server runner.
  ['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-pipe','--user-data-dir='+profile,...(process.getuid?.()===0?['--no-sandbox']:[]),'about:blank'],
  {stdio:['ignore','ignore','inherit','pipe','pipe']});
 let seq=0,buffer='';
 const pending=new Map();
 chrome.stdio[4].setEncoding('utf8').on('data',chunk=>{
  const frames=(buffer+chunk).split('\0');buffer=frames.pop();
  for(const frame of frames){
   const data=JSON.parse(frame);pending.get(data.id)?.(data);
  }
 });
 function send(method,params={},sessionId){
  return new Promise((resolve,reject)=>{
   const id=++seq;
   const timeout=setTimeout(()=>{pending.delete(id);reject(Error(method+' timed out'));},8000);
   pending.set(id,data=>{
    clearTimeout(timeout);pending.delete(id);
    if(data.error)reject(Error(method+' '+data.error.message));else resolve(data.result);
   });
   chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
 }
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function target(width){
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  const call=(name,params)=>send(name,params,sessionId);
  const evaluate=async expression=>{
   const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
   if(r.exceptionDetails)throw Error('Fixture evaluation failed: '+expression);
   return r.result.value;
  };
  const until=async expression=>{
   for(let i=0;i<80;i++){if(await evaluate(expression))return;await sleep(50);}
   throw Error('Condition failed: '+expression+' '+JSON.stringify(await evaluate('[document.visibilityState,window.freezes,window.wakes,window.atFreeze,window.atResume]')));
  };
  await call('Network.enable');
  if(width){
   await call('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:width<600,deviceScaleFactor:1});
   await call('Page.navigate',{url});await until('window.ready');
  }
  return {evaluate,until,front:()=>call('Page.bringToFront'),state:state=>call('Page.setWebLifecycleState',{state}),
   offline:async offline=>{
    const network={offline,latency:0,downloadThroughput:-1,uploadThroughput:-1};
    await call('Network.emulateNetworkConditions',network);
    await call('Network.overrideNetworkState',network);
   }};
 }
 try{
  const phone=await target(393),desktop=await target(1440),blank=await target();
  for(let cycle=1;cycle<=3;cycle++){
   await phone.front();await phone.until("document.visibilityState==='visible'");
   const before=await phone.evaluate('window.wakes');
   await desktop.front();await phone.until("document.visibilityState==='hidden'");
   await phone.state('frozen');
   if(cycle===1)assert.equal(await desktop.evaluate('window.probe()'),'ok');
   if(cycle===2){await blank.front();await desktop.until("document.visibilityState==='hidden'");await desktop.state('frozen');}
   if(cycle===3){await disconnect();await phone.offline(true);}
   await sleep(1100);
   if(cycle===2){
    await desktop.state('active');await desktop.front();
    await desktop.until('window.freezes===1 && window.atFreeze===window.atResume');
   }
   await phone.state('active');await phone.front();
   await phone.until('window.wakes>'+before+' && window.freezes==='+cycle+' && window.atFreeze===window.atResume');
   if(cycle===3){
    await phone.until('navigator.onLine===false');
    assert.notEqual(await phone.evaluate('window.lastProbe'),'ok');
    await reconnect();
    await phone.offline(false);
    await phone.until('window.wakes>='+(before+2));
   }
   assert.equal(await phone.evaluate('window.lastProbe'),'ok');
   console.log('RECOVERY_RESULT frozen cycle',cycle,'zero timer ticks during freeze');
  }
 }finally{
  if(chrome.exitCode===null&&chrome.signalCode===null){
   const exit=new Promise(resolve=>chrome.once('exit',resolve));
   const fallback=setTimeout(()=>chrome.kill(),4000);
   try{await send('Browser.close').catch(()=>{});await exit;}
   finally{clearTimeout(fallback);}
  }
  await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:200});
 }
}

async function run(engine){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-lifecycle-'));
 let context,mode='ok',relay;
 const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<script src="/fixture.js"></script>');}
  if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(app);}
  if(req.url==='/api/live/mirror-events'){
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   relay=res;return res.write('data: {"status":"connected","dirty":false,"trades":[]}\n\n');
  }
  if(req.url!=='/api/live/connections'){res.writeHead(404);return res.end();}
  if(mode==='headers')return;
  if(mode==='reset')return res.destroy();
  res.writeHead(mode==='down'?503:200,{'Content-Type':'application/json'});
  if(mode==='body'||mode==='truncate'){
   res.write('{"connections":');
   if(mode==='truncate')setTimeout(()=>res.destroy(),40);
   return;
  }
  res.end('{"connections":[{"id":"fixture"}]}');
 });
 const start=port=>new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
 const stop=()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
 const launch=()=>engine.launchPersistentContext(dir,{headless:true,viewport:{width:393,height:852},
  ...(engine===chromium&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 try{
  await start(0);
  const port=server.address().port,url='http://127.0.0.1:'+port;
  context=await launch();
  const open=async ctx=>{const p=await ctx.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>console.error(e.name,e.message.slice(0,100)));await p.goto(url);await p.waitForFunction(()=>window.ready);return p;};
  const phone=await open(context);
  await phone.evaluate(()=>window.remember());
  const probe=()=>phone.evaluate(()=>window.probe());
  assert.equal(await probe(),'ok');
  await phone.evaluate(()=>window.listen());await phone.waitForFunction(()=>window.events===1);
  for(const failure of ['headers','body','reset','truncate','down','down']){
   mode=failure;
   const result=await probe();
   if(['headers','body'].includes(mode))assert.equal(result,'RR_TIMEOUT');
   else assert.notEqual(result,'ok');
   relay.write('data: {"status":"connected","dirty":false,"trades":[]}\n\n');
  }
  await phone.waitForFunction(()=>window.events===7);
  mode='ok';relay.end();await phone.evaluate(()=>window.stream);
  assert.equal(await probe(),'ok');
  await phone.evaluate(()=>window.listen());await phone.waitForFunction(()=>window.events===8);
  await phone.evaluate(()=>window.stopStream());
  await context.setOffline(true);assert.notEqual(await probe(),'ok');
  await context.setOffline(false);assert.equal(await probe(),'ok');
  await stop();assert.notEqual(await probe(),'ok');
  await start(port);assert.equal(await probe(),'ok');
  await context.close();
  if(engine===chromium)await freezeProbe(url,stop,()=>start(port));
  context=await launch();
  const reopened=await open(context);
  assert.deepEqual(await reopened.evaluate(()=>window.restored()),[{id:'fixture',mode:'websocket'}]);
  assert.equal(await reopened.evaluate(()=>window.probe()),'ok');
  console.log('RECOVERY_RESULT',engine.name(),'HTTP interruptions, independent SSE, offline, loopback restart, browser relaunch',engine===chromium?'three real freezes':'');
 }finally{
  await context?.close();if(server.listening)await stop();
  await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:200});
 }
}
run(process.argv.includes('--webkit')?webkit:chromium).catch(e=>{console.error(e);process.exitCode=1;});
