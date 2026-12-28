// Actual shared React component in a synthetic, network-blocked browser.
const assert=require('node:assert/strict');
const {mkdtemp,rm,mkdir,writeFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const webpack=require('webpack');
const {chromium}=require('playwright');

async function run(){
 const output=await mkdtemp(path.join(tmpdir(),'rr-notification-preview-'));
 const diagnostics=process.env.RR_BROWSER_DIAGNOSTICS;
 let browser;
 try{
  const config=require('../webpack.config');
  await new Promise((resolve,reject)=>webpack({...config,entry:{preview:'./scripts/notification-preview.fixture.jsx'},output:{...config.output,path:output},optimization:{minimize:false}},(error,stats)=>error||stats.hasErrors()?reject(error||Error(stats.toString('errors-only'))):resolve()));
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  for(const [name,viewport] of [['desktop',{width:1440,height:900}],['mobile',{width:390,height:844}]]){
   const context=await browser.newContext({viewport,locale:'en-US',serviceWorkers:'block'});
   const errors=[];
   const page=await context.newPage();
   page.setDefaultTimeout(10000);
   page.on('pageerror',error=>errors.push(error.message));
   page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='http://preview.test'){
     if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>'});
     if(['/preview.css','/previewBundle.js'].includes(url.pathname))return route.fulfill({path:path.join(output,url.pathname.slice(1))});
    }
    errors.push('Unexpected network request: '+url.origin+url.pathname);
    return route.abort();
   });
   if(diagnostics){await mkdir(diagnostics,{recursive:true});await context.tracing.start({screenshots:true,snapshots:true,sources:false});}
   try{
    await page.goto('http://preview.test/');
    const dialog=page.getByRole('dialog',{name:'Alerts'});
    const manual=dialog.locator('[data-notification-id="manual"]');
    const linked=dialog.locator('[data-notification-id="linked"]');
    const price=manual.getByRole('button',{name:/Edit price MGC/});
    await price.waitFor();
    // Opening starts on the first alert, never on the gear or a row's buttons.
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.notificationId),'manual');
    if(diagnostics)await page.screenshot({path:path.join(diagnostics,name+'-first-alert.png')});
    await dialog.getByRole('button',{name:'+ Add alert',exact:true}).click();
    const marketSelect=dialog.getByRole('combobox',{name:'Market',exact:true});
    await marketSelect.locator('option').first().waitFor({state:'attached'});
    assert.deepEqual(await marketSelect.locator('option').allTextContents(),['MGCZ6 · Micro Gold','MNQH27 · Micro Nasdaq','ZZH27 · Provider instrument']);
    await marketSelect.selectOption({label:'MNQH27 · Micro Nasdaq'});
    assert.equal(await marketSelect.inputValue(),'CON.F.US.MNQ.H27');
    await dialog.getByLabel('Price level',{exact:true}).fill('21000.25');
    await dialog.getByRole('button',{name:'Add alert',exact:true}).click();
    await marketSelect.waitFor({state:'detached'});
    assert.equal(await price.innerText(),'4,000.0');
    assert.equal(await linked.getByRole('button',{name:/Edit price/}).count(),0);
    await manual.getByRole('button',{name:/Timeframe MGC/}).click();
    const picker=page.getByRole('dialog',{name:'Timeframe',exact:true});
    await picker.getByRole('button',{name:'15m',exact:true}).click();
    await picker.waitFor({state:'detached'});
    assert.equal(await manual.getByRole('button',{name:/Timeframe MGC/}).innerText(),'15m');
    await price.click();
    const editor=manual.getByRole('spinbutton',{name:'Price level'});
    await editor.fill('4002.3');
    await manual.getByRole('button',{name:'Save price'}).click();
    await editor.waitFor({state:'detached'});
    assert.equal(await price.innerText(),'4,002.3');
    await manual.getByRole('button',{name:/Disarm MGC/}).click();
    await manual.getByRole('button',{name:/Arm MGC/}).click();
    await price.click();
    await editor.fill('4999');
    await editor.press('Escape');
    await editor.waitFor({state:'detached'});
    assert.equal(await price.innerText(),'4,002.3');
    await price.click();
    await editor.fill('5000');
    await manual.getByRole('button',{name:/Delete MGC/}).click();
    await manual.waitFor({state:'detached'});
    // React must clear stale inline edit state, while leaving the other row
    // and list dialog intact. Cancellation and deletion must not save a price.
    await linked.waitFor();
    assert.equal(await dialog.getByRole('spinbutton',{name:'Price level'}).count(),0);
    // Close above/below: chosen when adding, or switched on an existing row.
    await dialog.getByRole('button',{name:'+ Add alert',exact:true}).click();
    const when=dialog.getByRole('combobox',{name:'When',exact:true});
    assert.deepEqual(await when.locator('option').allTextContents(),['Touch','Close above','Close below']);
    await when.selectOption('close-above');
    await dialog.getByLabel('Price level',{exact:true}).fill('4010');
    await dialog.getByRole('button',{name:'Add alert',exact:true}).click();
    await when.waitFor({state:'detached'});
    const kind=linked.getByRole('combobox',{name:/Alert type MGC/});
    assert.equal(await kind.inputValue(),'touch');
    await kind.selectOption('close-below');
    assert.equal(await kind.inputValue(),'close-below');
    // A close alert only offers timeframes with a fixed candle.
    await linked.getByRole('button',{name:/Timeframe MGC/}).click();
    await picker.getByRole('button',{name:'15m',exact:true}).waitFor();
    assert.equal(await picker.getByRole('button',{name:'30s',exact:true}).count(),0);
    await picker.getByRole('button',{name:'15m',exact:true}).click();
    await picker.waitFor({state:'detached'});
    assert.equal(await linked.getByRole('button',{name:/Timeframe MGC/}).innerText(),'15m');
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    await dialog.waitFor({state:'detached'});
    await page.getByRole('button',{name:'Open notifications'}).click();
    await linked.waitFor();
    assert.equal(await manual.count(),0);
    assert.deepEqual(await page.evaluate(()=>window.fixtureCalls),[
     {action:'create',body:{sourceId:'fixture',contractId:'CON.F.US.MNQ.H27',name:'MNQ @ 21,000.25',level:21000.25,timeframe:'1m'}},
     {action:'edit',id:'manual',patch:{timeframe:'15m'}},
     {action:'edit',id:'manual',patch:{level:4002.3}},
     {action:'disarm',id:'manual'},{action:'arm',id:'manual'},
     {action:'remove',id:'manual'},
     {action:'create',body:{sourceId:'fixture',contractId:'CON.F.US.MGC.Z6',name:'MGC @ 4,010.0',level:4010,timeframe:'1m',kind:'close-above'}},
     {action:'edit',id:'linked',patch:{kind:'close-below'}},
     {action:'edit',id:'linked',patch:{timeframe:'15m'}},
    ]);
    // Lists that load after opening: focus waits, then goes to the first alert,
    // the account alert, or Add alert, and never takes over from the user.
    const reopen=async(mode)=>{
     await dialog.getByRole('button',{name:'Close',exact:true}).click();
     await page.evaluate(value=>window.showFixture(value),mode);
     await dialog.waitFor();
    };
    const focused=()=>page.evaluate(()=>{const e=document.activeElement;return e.dataset.notificationId||('accountAlert' in e.dataset?'account':e.getAttribute('aria-label')||('chartNotifications' in e.dataset?'waiting':e.textContent));});
    for(const [mode,expected] of [['empty','+ Add alert'],['account','account'],['highlight','linked']]){
     await reopen(mode);
     assert.equal(await focused(),'waiting');
     await page.evaluate(()=>window.loadFixture());
     await page.waitForFunction(()=>!('chartNotifications' in document.activeElement.dataset));
     assert.equal(await focused(),expected);
     if(diagnostics)await page.screenshot({path:path.join(diagnostics,name+'-'+mode+'.png')});
    }
    await reopen('empty');
    await dialog.getByRole('button',{name:'Close',exact:true}).focus();
    await page.evaluate(()=>window.loadFixture());
    await dialog.getByText('No alerts yet.').waitFor();
    assert.equal(await focused(),'Close');
    assert.deepEqual(errors,[]);
    if(diagnostics){
     await writeFile(path.join(diagnostics,name+'-result.json'),JSON.stringify({status:'passed',browser:browser.version(),viewport,checks:'friendly market options, exact delivery creation, price precision, linked price, timeframe, arm/disarm, cancellation, deletion, reopen'},null,2));
     await context.tracing.stop();
    }
    console.log('PASS notification component '+name+' Chrome '+browser.version());
   }catch(error){
    if(diagnostics){
     await page.screenshot({path:path.join(diagnostics,name+'-failure.png')}).catch(()=>{});
     await writeFile(path.join(diagnostics,name+'-failure.json'),JSON.stringify({error:String(error),errors,viewport},null,2));
     await context.tracing.stop({path:path.join(diagnostics,name+'-trace.zip')}).catch(()=>{});
    }
    throw error;
   }finally{await context.close();}
  }
 }finally{try{await browser?.close();}finally{await rm(output,{recursive:true,force:true});}}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
