// Draws in the real Live and Virtual workspaces and compares the drawing tools:
// Virtual must offer what Live offers. SHOTS=<dir> keeps screenshots.
const assert=require('node:assert/strict');
const fsp=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const webpack=require('webpack');
const {chromium}=require('playwright');
const shots=process.env.SHOTS;
(async()=>{
 const output=await fsp.mkdtemp(path.join(tmpdir(),'rr-draw-'));let browser;
 try{
  const config=require('../webpack.config');
  const always=path.join(output,'ready.js');require('node:fs').writeFileSync(always,"const ready=()=>({ready:true,reason:null});module.exports={livePriceReadiness:ready,practiceMarketReadiness:ready,freshExecutableQuote:()=>null,closedTicketText:()=>null};");
  await new Promise((resolve,reject)=>webpack({...config,mode:'development',devtool:false,entry:{live:'./scripts/waiting-entries-preview.fixture.jsx',virtual:'./scripts/trail-virtual-preview.fixture.jsx'},output:{...config.output,path:output},plugins:[...config.plugins,new webpack.NormalModuleReplacementPlugin(/practiceMarketReadiness$/,always)]},(e,s)=>e||s.hasErrors()?reject(e||Error(s.toString('errors-only'))):resolve()));
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  const found={};
  // Live's fixture has a 333 px notice column beside the chart; 1536 is a
  // 1920 screen at 125% scaling.
  for(const [name,entry,query] of [['live','live',''],['virtual','virtual',''],['masked','virtual','?masked']]){
   const context=await browser.newContext({viewport:{width:(Number(process.env.WIDTH)||1536)+(entry==='live'?333:0),height:900}}),page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{const u=new URL(route.request().url());
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/'+entry+'.css"><div id="root"></div><script src="/'+entry+'Bundle.js"></script>'});
    return u.pathname==='/'+entry+'.css'||u.pathname==='/'+entry+'Bundle.js'?route.fulfill({path:path.join(output,u.pathname.slice(1))}):route.abort();});
   await page.goto('https://preview.test/'+query);
   const shot=async s=>{if(shots)await page.screenshot({path:path.join(shots,name+'-'+s+'.png')});};
   if(process.env.VERBOSE){page.on('console',m=>console.error('>',m.text().slice(0,300)));await page.waitForTimeout(4000);console.error(name,errors,(await page.locator('body').innerText()).slice(0,400));await shot('0');}
   await page.waitForFunction(()=>window.chart?.()?.getData?.()?.length>0,{timeout:30000});await page.waitForTimeout(2500);
   found[name]=await require('./drawing-parity-steps.cjs')({page,shot,assert,name});
   assert.deepEqual(errors,[]);await context.close();
   if(name!=='live')assert.doesNotMatch(name==='masked'?found[name].text:'',/20\d\d|Dec\b/,'no real date is shown');
  }
  const {live}=found,without=(list,...drop)=>list.filter(x=>!drop.some(d=>x.startsWith(d)));
  for(const name of ['virtual','masked']){
   const v=found[name];
   assert.deepEqual(v.toolbar,live.toolbar,name+' toolbar');assert.deepEqual(v.sidebar,live.sidebar,name+' drawing tools');
   assert.deepEqual(without(v.selection,'alert:'),without(live.selection,'alert:'),name+' selection toolbar');
   assert.deepEqual(v.settings,live.settings,name+' drawing settings');
   assert.equal(v.docked,1,name+' docks');assert.equal(v.status.filter(x=>/Go to/.test(x)).length,1,name+' has one Go to');assert.ok(v.status.includes(':1M'));
   assert.deepEqual(v.goTo,[true],name+' Go to opens above its button');
   assert.deepEqual(v.fields,name==='masked'?['Price','Time']:live.fields,name+' coordinates');
  }
  assert.equal(live.docked,1);
  if(process.env.PRINT)console.log(JSON.stringify(found,null,1));
  console.log('Drawing tools check passed.');
 }finally{await browser?.close();await fsp.rm(output,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
