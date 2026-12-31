// Browser check of Dynamic OCO's waiting entries: real workspace, ticket,
// order engine and chart at phone size, against an offline TopstepX.
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const webpack=require('webpack');
const {chromium}=require('playwright');
const shots=process.env.SHOTS;
(async()=>{
 const output=await mkdtemp(path.join(tmpdir(),'rr-waiting-'));let browser;
 try{
  const config=require('../webpack.config');
  // Market hours and the live stream are not what is tested here.
  const always=path.join(output,'ready.js');require('node:fs').writeFileSync(always,"const ready=()=>({ready:true,reason:null});module.exports={livePriceReadiness:ready,practiceMarketReadiness:ready,freshExecutableQuote:()=>({bid:window.T.mark-.2,ask:window.T.mark+.2,ageMs:1}),closedTicketText:()=>null};");
  await new Promise((resolve,reject)=>webpack({...config,mode:'development',devtool:false,entry:{preview:'./scripts/waiting-entries-preview.fixture.jsx'},output:{...config.output,path:output},plugins:[...config.plugins,new webpack.NormalModuleReplacementPlugin(/practiceMarketReadiness$/,always)]},(e,s)=>e||s.hasErrors()?reject(e||Error(s.toString('errors-only'))):resolve()));
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,isMobile:true}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));if(process.env.VERBOSE)page.on('console',m=>console.log('>',m.text().slice(0,300)));
  await page.route('**/*',route=>{const u=new URL(route.request().url());
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>'});
   return ['/preview.css','/previewBundle.js'].includes(u.pathname)?route.fulfill({path:path.join(output,u.pathname.slice(1))}):route.abort();});
  const xfa=process.argv.includes('--xfa'),watching=process.argv.includes('--watching'),fit=process.argv.includes('--fit');await page.goto('https://preview.test/'+(xfa?'?xfa':watching?'?watching':fit?'?fit':''));
  let n=0;const shot=async name=>{if(shots)await page.screenshot({path:path.join(shots,(++n)+'-'+name+'.png')});};
  const T=f=>page.evaluate(f),orders=()=>T(()=>window.chart().getOrders().map(o=>[o.id.startsWith('rr-plan')?o.label:o.type,o.price,o.quantity,o.addStops??[],o.draggable]));
  await page.waitForFunction(()=>window.chart?.()?.getData?.()?.length>0||window.chart?.(),{timeout:30000});await page.waitForTimeout(2500);await shot('start');
  await require(xfa?'./xfa-steps.cjs':watching?'./watching-steps.cjs':fit?'./ticket-fit-steps.cjs':'./waiting-entries-steps.cjs')({page,T,orders,shot,assert});
  assert.deepEqual(errors,[]);console.log((xfa?'XFA':watching?'Watching':fit?'Phone ticket fit':'Waiting entries')+' browser check passed.');
 }finally{await browser?.close();await rm(output,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
