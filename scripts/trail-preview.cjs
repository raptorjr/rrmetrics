// Browser check of Trail on a phone and on desktop. Live (default): the real
// Live workspace, ticket, order engine and chart against an offline TopstepX,
// steps in trail-steps.cjs. --virtual: the V3 Virtual Trading workspace with a
// scripted session, steps in trail-virtual-steps.cjs, or with
// --panel the Virtual order panel, steps in virtual-panel-steps.cjs. SHOTS=<dir> keeps
// screenshots. --phone or --desktop runs one size.
const assert=require('node:assert/strict');
const fsp=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const webpack=require('webpack');
const {chromium}=require('playwright');
const shots=process.env.SHOTS,virtual=process.argv.includes('--virtual');
(async()=>{
 const output=await fsp.mkdtemp(path.join(tmpdir(),'rr-trail-'));let browser;
 try{
  const config=require('../webpack.config');
  const always=path.join(output,'ready.js');require('node:fs').writeFileSync(always,"const ready=()=>({ready:true,reason:null});module.exports={livePriceReadiness:ready,practiceMarketReadiness:ready,freshExecutableQuote:()=>null,closedTicketText:()=>null};");
  await new Promise((resolve,reject)=>webpack({...config,mode:'development',devtool:false,entry:{preview:virtual?'./scripts/trail-virtual-preview.fixture.jsx':'./scripts/waiting-entries-preview.fixture.jsx'},output:{...config.output,path:output},plugins:[...config.plugins,new webpack.NormalModuleReplacementPlugin(/practiceMarketReadiness$/,always)]},(e,s)=>e||s.hasErrors()?reject(e||Error(s.toString('errors-only'))):resolve()));
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  // Virtual is a desktop workspace: its replay controls and status bar leave a
  // phone-sized chart too low to aim at a tick, so that window is taller.
  for(const phone of process.argv.includes('--desktop')?[false]:process.argv.includes('--phone')?[true]:[true,false]){
   const context=await browser.newContext(phone?{viewport:{width:390,height:virtual?924:844},deviceScaleFactor:2,hasTouch:true,isMobile:true}:{viewport:{width:1440,height:900}}),page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));if(process.env.VERBOSE)page.on('console',m=>console.log('>',m.text().slice(0,300)));
   await page.route('**/*',route=>{const u=new URL(route.request().url());
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>'});
    return ['/preview.css','/previewBundle.js'].includes(u.pathname)?route.fulfill({path:path.join(output,u.pathname.slice(1))}):route.abort();});
   await page.goto('https://preview.test/');
   let n=0;const tag=(virtual?'virtual-':'live-')+(phone?'phone':'desktop');const shot=async name=>{if(shots)await page.screenshot({path:path.join(shots,tag+'-'+String(++n).padStart(2,'0')+'-'+name+'.png')});};
   const T=f=>page.evaluate(f);
   await page.waitForFunction(()=>window.chart?.()?.getData?.()?.length>0,{timeout:30000});await page.waitForTimeout(2500);
   await require(virtual?process.argv.includes('--panel')?'./virtual-panel-steps.cjs':'./trail-virtual-steps.cjs':'./trail-steps.cjs')({page,T,shot,assert,phone});
   assert.deepEqual(errors,[]);await context.close();console.log('Trail browser check passed ('+tag+').');
  }
 }finally{await browser?.close();await fsp.rm(output,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
