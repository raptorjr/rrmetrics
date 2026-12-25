// The TopstepX tile through all its stages, with made-up accounts and no network.
const assert=require('node:assert/strict');
const {mkdtemp,rm,mkdir}=require('node:fs/promises');
const {existsSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const webpack=require('webpack');
const {chromium}=require('playwright');
const account=(id,name,type,extra)=>({id,name,providerName:name,type,balance:50000,selected:false,trades:0,active:true,isNew:false,importing:false,...extra});
async function run(){
 const output=await mkdtemp(path.join(tmpdir(),'rr-topstepx-tile-')),pictures=process.env.RR_TILE_SCREENSHOTS;
 if(pictures)await mkdir(pictures,{recursive:true});
 let browser;
 try{
  const config=require('../webpack.config');
  await new Promise((resolve,reject)=>webpack({...config,entry:{preview:'./scripts/topstepx-tile-preview.fixture.jsx'},output:{...config.output,path:output},optimization:{minimize:false}},(error,stats)=>error||stats.hasErrors()?reject(error||Error(stats.toString('errors-only'))):resolve()));
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  for(const [name,viewport] of [['desktop',{width:1100,height:900}],['mobile',{width:390,height:844}]]){
   const context=await browser.newContext({viewport,locale:'en-US',serviceWorkers:'block',deviceScaleFactor:2}),page=await context.newPage(),errors=[],calls=[];
   page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
   const state={connections:[],syncFails:false};
   await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin!=='http://preview.test'){errors.push('Unexpected network request: '+url.origin+p);return route.abort();}
    if(p==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html data-theme="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>'});
    if(['/preview.css','/previewBundle.js'].includes(p))return route.fulfill({path:path.join(output,p.slice(1))});
    if(p.startsWith('/assets/')){const file=['public','client/public','client'].map(d=>d+p).find(existsSync);return file?route.fulfill({path:file}):route.fulfill({status:404,body:''});}
    const conn=state.connections[0],body=request.method()==='POST'?request.postDataJSON():null;
    if(p==='/api/projectx/status')return route.fulfill({json:{connections:state.connections}});
    if(request.method()!=='GET')calls.push([p.replace('/api/projectx/',''),body]);
    if(p.endsWith('/connect')){
     if(body.apiKey==='wrong')return route.fulfill({status:401,json:{error:'TopstepX did not accept this username and API key.'}});
     state.connections=[{connectionId:'c1',label:'TopstepX — example',configured:true,expired:false,setupCompleted:false,liveEnabled:true,autoSyncEnabled:false,lastSyncTime:null,lastTradeTime:null,
      accounts:[account(1,'50KTC-V2-100001','evaluation',{selected:true}),account(2,'EXPRESS-V2-100002','xfa'),account(3,'PRAC-V2-100003','other')]}];
     return route.fulfill({json:{connectionId:'c1'}});
    }
    if(p.endsWith('/accounts')){
     const types=new Map(body.accounts.map(a=>[a.id,a.type]));
     Object.assign(conn,{setupCompleted:true,autoSyncEnabled:conn.setupCompleted?conn.autoSyncEnabled:true,accounts:conn.accounts.map(a=>({...a,selected:types.has(a.id),type:types.get(a.id)??a.type,isNew:a.isNew&&!types.has(a.id),importing:types.has(a.id)&&!a.trades}))});
     return route.fulfill({json:{message:'Accounts saved'}});
    }
    if(p.endsWith('/sync')){
     if(state.syncFails)return route.fulfill({status:502,json:{error:'TopstepX did not answer.'}});
     const fresh=conn.accounts.filter(a=>a.importing);
     Object.assign(conn,{lastSyncTime:new Date().toISOString(),lastTradeTime:new Date(Date.now()-3600000).toISOString(),accounts:conn.accounts.map(a=>a.importing?{...a,importing:false,trades:a.id*100}:a)});
     return route.fulfill({json:{newTradesImported:fresh.reduce((n,a)=>n+a.id*100,0),warnings:[]}});
    }
    if(p.endsWith('/auto-sync')){conn.autoSyncEnabled=body.enabled;return route.fulfill({json:{}});}
    if(p.endsWith('/live-settings')){conn.liveEnabled=body.enabled;return route.fulfill({json:{}});}
    if(request.method()==='DELETE'){state.connections=[];return route.fulfill({json:{message:'Connection deleted'}});}
    if(p.endsWith('/availability')){if(body)state.csv=body.enabled;return route.fulfill({json:{profile:'p',enabled:state.csv===true}});}
    if(p.endsWith('/market-archive-step'))return route.fulfill({json:{asOf:Date.now(),collectionEnabled:true,marketCount:0,markets:[],truncated:false}});
    return route.fulfill({json:{}});
   });
   const tile=page.locator('[data-topstepx-tile]'),row=id=>tile.locator('[data-journal-account="'+id+'"]'),tick=id=>row(id).getByRole('checkbox');
   const last=action=>calls.filter(c=>c[0]===action).at(-1)?.[1];
   const shot=async n=>{if(pictures)await tile.screenshot({path:path.join(pictures,name+'-'+n+'.png')});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' '+n+' fits the width');};
   await page.goto('http://preview.test/');
   // Before connecting.
   await tile.getByText('Not connected').waitFor();
   assert.equal(await tile.getByRole('button',{name:'Connect',exact:true}).isDisabled(),true);
   await shot('1-connect');
   // CSV import needs no connection.
   const csv=tile.locator('[data-topstepx-csv]').getByRole('checkbox',{name:/Enable CSV import/});
   await csv.click();await page.waitForFunction(()=>document.querySelector('[data-topstepx-csv] input[type=checkbox]').checked);
   assert.equal(state.csv,true);assert.equal(state.connections.length,0);await tile.getByText('Not connected').waitFor();
   await shot('1b-csv-on');
   await tile.getByLabel('Username').fill('example');await tile.getByLabel('API key').fill('wrong');
   await tile.getByRole('button',{name:'Connect',exact:true}).click();
   await tile.getByRole('alert').getByText('did not accept').waitFor();
   await tile.getByLabel('API key').fill('made-up');await tile.getByRole('button',{name:'Connect',exact:true}).click();
   // First time: nothing is sent until the button.
   const importButton=n=>tile.getByRole('button',{name:'Import '+n,exact:true});
   await importButton('1 account').waitFor();
   await tick(2).check();await tile.getByLabel('Type of 50KTC-V2-100001').selectOption('other');await tile.getByLabel('Type of 50KTC-V2-100001').selectOption('evaluation');
   await importButton('2 accounts').waitFor();
   await shot('2-accounts');
   assert.equal(last('accounts'),undefined);
   await importButton('2 accounts').click();
   await tile.getByText('300 new trades imported.').waitFor();
   assert.deepEqual(last('accounts'),{connectionId:'c1',accounts:[{id:1,type:'evaluation'},{id:2,type:'xfa'}]});
   assert.deepEqual(last('sync'),{connectionId:'c1'});
   // Daily use, with an account that appeared later.
   state.connections[0].accounts.push(account(4,'50KTC-V2-100004','evaluation',{isNew:true}));
   await page.evaluate(()=>window.refreshTile());
   await row(4).getByText('Tick to import its trades').waitFor();
   await tile.getByText(/^Up to date · last trade/).waitFor();
   await shot('3-daily');
   await tick(4).click();
   await row(4).getByText('400 trades').waitFor();
   assert.deepEqual(last('accounts').accounts.map(a=>a.id),[1,2,4]);
   // Unticking keeps the trades.
   await tick(2).click();
   await row(2).getByText('200 trades · import stopped').waitFor();
   assert.deepEqual(last('accounts').accounts.map(a=>a.id),[1,4]);
   // The last account cannot be unticked by accident.
   await tick(4).click();await row(4).getByText('import stopped').waitFor();
   const choices=()=>calls.filter(c=>c[0]==='accounts').length,sent=choices();await tick(1).click();
   await tile.getByRole('alert').getByText('Keep at least one account').waitFor();
   assert.equal(choices(),sent);assert.equal(await tick(1).isChecked(),true);
   // A failed check says so and leaves the choice alone.
   state.syncFails=true;await tile.getByRole('button',{name:'Check for new trades now'}).click();
   await tile.getByRole('alert').getByText('TopstepX did not answer.').waitFor();state.syncFails=false;
   await tile.getByRole('button',{name:'Check for new trades now'}).click();await tile.getByText('No new trades.').waitFor();
   const auto=tile.getByRole('switch',{name:'Import trades automatically'});await auto.click();
   await page.waitForFunction(()=>document.querySelector('[role=switch][aria-label="Import trades automatically"]').getAttribute('aria-checked')==='false');
   assert.deepEqual(last('auto-sync'),{connectionId:'c1',enabled:false});
   // More.
   await tile.getByRole('button',{name:'More',exact:true}).click();
   await tile.getByRole('button',{name:'Import everything again'}).click();
   await page.getByRole('button',{name:'Import again',exact:true}).click();
   await tile.getByText('No new trades.').waitFor();
   assert.deepEqual(last('sync'),{connectionId:'c1',fullHistory:true});
   await shot('4-more');
   await tile.getByRole('button',{name:'Disconnect',exact:true}).click();
   await page.getByRole('dialog').getByRole('button',{name:'Disconnect',exact:true}).click();
   await tile.getByText('Not connected').waitFor();
   assert.deepEqual(errors,[]);
   console.log('PASS '+name);await context.close();
  }
 }finally{try{await browser?.close();}finally{await rm(output,{recursive:true,force:true});}}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
