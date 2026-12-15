// Loopback-only lifecycle probe. Browser runs the same read, intent and
// lifecycle modules as Live. Authenticated React coverage lives in device-auth-preview.
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {chromium,webkit}=require('playwright');

const modules=['recovery','liveResume','projectxMarketEvents','liveDiagnostics','liveAccess','liveMirrorEvents','liveConnectionIntent'];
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
  if(engine===chromium){
   const desktop=await open(context);
   await desktop.setViewportSize({width:1440,height:900});
   const sessions=await Promise.all([phone,desktop].map(p=>context.newCDPSession(p)));
   // Playwright emulates focus for every page. Chromium otherwise keeps
   // the target visible and silently ignores a freeze request.
   const state=async(i,state)=>{
    const session=sessions[i];
    if(state==='frozen')await session.send('Emulation.setFocusEmulationEnabled',{enabled:false});
    await session.send('Page.setWebLifecycleState',{state});
    if(state==='active')await session.send('Emulation.setFocusEmulationEnabled',{enabled:true});
   };
   for(let cycle=1;cycle<=3;cycle++){
    await phone.bringToFront();
    const before=await phone.evaluate(()=>window.wakes);
    await desktop.bringToFront();
    // The second target also needs a background tab for an all-client freeze.
    await state(0,'frozen');
    if(cycle===1)assert.equal(await desktop.evaluate(()=>window.probe()),'ok');
    if(cycle===2){await context.pages()[0].bringToFront();await state(1,'frozen');}
    if(cycle===3)await context.setOffline(true);
    // Deliberate wall-time freeze. No evaluation in a frozen renderer.
    await new Promise(resolve=>setTimeout(resolve,550));
    if(cycle===2)await state(1,'active');
    await state(0,'active');await phone.bringToFront();
    console.log('CDP',cycle,before,await phone.evaluate(()=>[document.visibilityState,window.freezes,window.atFreeze,window.atResume,window.wakes]));
    await phone.waitForFunction(n=>window.wakes>n,before);
    const evidence=await phone.evaluate(()=>[window.freezes,window.atFreeze,window.atResume]);
    assert.equal(evidence[0],cycle);assert.equal(evidence[1],evidence[2]);
    if(cycle===3){
     assert.notEqual(await phone.evaluate(()=>window.lastProbe),'ok');
     await context.setOffline(false);
     await phone.waitForFunction(n=>window.wakes>=n+2,before);
    }
    assert.equal(await phone.evaluate(()=>window.lastProbe),'ok');
   }
  }
  await context.close();context=await launch();
  const reopened=await open(context);
  assert.deepEqual(await reopened.evaluate(()=>window.restored()),[{id:'fixture',mode:'websocket'}]);
  assert.equal(await reopened.evaluate(()=>window.probe()),'ok');
  console.log('RECOVERY_RESULT',engine.name(),'HTTP interruptions, independent SSE, offline, loopback restart, browser relaunch',engine===chromium?'three real freezes':'');
 }finally{
  await context?.close();if(server.listening)await stop();
  fs.rmSync(dir,{recursive:true,force:true});
 }
}
run(process.argv.includes('--webkit')?webkit:chromium).catch(e=>{console.error(e);process.exitCode=1;});
