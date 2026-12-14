// Browser acceptance against the actual Live history/review components.
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const webpack=require('webpack');
const {chromium}=require('playwright');
const start=Date.UTC(2026,11,7,10)/1000,contractId='CON.F.US.MGC.Z6',positionKey='px:7:'+contractId+':1',fingerprint='a'.repeat(64);
const virtual={id:'replay-1',instrument:'MNQ',marketKey:'MNQ::',direction:'long',entryTime:start+3600,exitTime:start+4020,entryPrice:100,exitPrice:110,quantity:1,pnl:20,fills:[{kind:'entry',time:start+3600,price:100,direction:'long',quantity:1},{kind:'exit',time:start+4020,price:110,direction:'short',quantity:1}]};
const virtualSession={id:'virtual-fixture',startTime:new Date(start*1000).toISOString(),endTime:new Date((start+79*60)*1000).toISOString(),checkpoint:{version:1,marketKey:'MNQ::',timeframe:'1m',fingerprint:'b'.repeat(64),index:79,barCount:80,time:start+79*60},trades:[virtual]};
const virtualBars=Array.from({length:80},(_,i)=>({timestamp:(start+i*60)*1000,open:100+i*.1,high:102+i*.1,low:99+i*.1,close:101+i*.1,volume:10}));
const originalChartSetup={timeframe:'1m',indicators:[{id:'ema',instanceId:'original-ema',params:{period:17}}]};
const originalDrawing={id:'original-line',type:'horizontalLine',anchors:[{time:(start+3600)*1000,price:101}],style:{color:'#e8d24c',lineWidth:2,lineStyle:'solid'},visible:true,locked:false};
const definition={name:'Fixture strategy',minimumOptionalPercent:0,enforcement:'lock',conditions:[{id:'entry',section:'entry',kind:'required',label:'Entry signal',notes:''},{id:'manage',section:'management',kind:'required',label:'Management signal',notes:''}]};
async function run(){
 const output=await mkdtemp(path.join(tmpdir(),'rr-live-review-'));let browser;
 try{
  const config=require('../webpack.config');
  await new Promise((resolve,reject)=>webpack({...config,entry:{preview:'./scripts/live-review-preview.fixture.jsx'},output:{...config.output,path:output},optimization:{minimize:false}},(error,stats)=>error||stats.hasErrors()?reject(error||Error(stats.toString('errors-only'))):resolve()));
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],archives=[];
  page.on('pageerror',e=>errors.push(e.message));
  let saved={fingerprint,revision:0,notes:'',completed:false,strategyRef:null,answers:[],updatedAt:null},failArchive=false,conflict=false;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!=='http://preview.test')return route.abort();
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>'});
   if(['/preview.css','/previewBundle.js'].includes(url.pathname))return route.fulfill({path:path.join(output,url.pathname.slice(1))});
   if(url.pathname==='/api/backtesting/replay-sessions/virtual-fixture')return route.fulfill({json:{session:virtualSession}});
   if(url.pathname==='/api/backtesting/replay-sessions/virtual-fixture/reviews')return route.fulfill({json:{reviews:[]}});
   if(url.pathname==='/api/backtesting/replay-sessions/virtual-fixture/reviews/replay-1/drawings')return route.fulfill({json:{snapshots:[{tradeId:'replay-1',fillIndex:0,marketKey:'MNQ::',time:virtual.entryTime,drawings:[originalDrawing],chartSetup:originalChartSetup}]}});
   if(url.pathname==='/api/market-data/datasets')return route.fulfill({json:{datasets:[{instrument:'MNQ',source_symbol:'',data_kind:'ohlcv',timeframe:'1m'}]}});
   if(url.pathname==='/api/market-data/query')return route.fulfill({json:{fingerprint:'b'.repeat(64),bars:virtualBars}});
   if(url.pathname==='/api/strategies/published')return route.fulfill({json:{strategies:[{id:'s',version:1,name:definition.name}]}});
   if(url.pathname==='/api/strategies/s/versions/1')return route.fulfill({json:{strategy:{id:'s',version:1,definition}}});
   if(url.pathname==='/api/live/journal-drawing-evidence'){
    assert.deepEqual(route.request().postDataJSON(),{connectionId:'fixture',accountId:7,positionKey,fingerprint});
    return route.fulfill({json:{positionKey,contractId,fingerprint,observations:[{orderId:8,observedAt:(start+10)*1000,tradeIds:[1],drawings:[]}],strategyObservations:[{orderId:8,observedAt:(start+10)*1000,tradeIds:[1],strategy:{strategyId:'s',version:1,answers:[{id:'entry',answer:'no'}]},definition}],managementObservations:[{id:'obs',observedAt:(start+60)*1000,tradeIds:[1],strategyId:'s',version:1,conditionId:'manage',condition:definition.conditions[1],strategyName:definition.name,section:'management',answer:'yes'}]}});
   }
   if(url.pathname==='/api/live/market-archive-range'){
    const req=route.request().postDataJSON();assert.equal(req.connectionId,'fixture');assert.equal(req.contractId,contractId);assert.equal(req.timeframe,'1m');assert.equal(req.end-req.start,86400);assert.equal(req.limit,1440);archives.push(req.end);
    if(failArchive)return route.fulfill({status:503,json:{error:'Fixture unavailable'}});
    const bars=Array.from({length:80},(_,i)=>{const open=3990+i*.1,close=open+(i%2?.2:-.2);return {time:req.end-(80-i)*60,open,close,high:Math.max(open,close)+.3,low:Math.min(open,close)-.3,volume:10};});
    return route.fulfill({json:{source:'local-native-archive',contractId,timeframe:'1m',start:req.start,end:req.end,nextAfter:null,bars}});
   }
   if(url.pathname==='/api/live/journal-review'){
    const req=route.request().postDataJSON();assert.equal(req.connectionId,'fixture');assert.equal(req.accountId,7);assert.equal(req.positionKey,positionKey);assert.equal(req.fingerprint,fingerprint);
    if(req.action==='read')return route.fulfill({json:{positionKey,review:saved,previousReview:null}});
    assert.equal(req.action,'save');assert.equal(req.review.revision,saved.revision);
    if(conflict)return route.fulfill({status:409,json:{error:'Review changed on another device.'}});
    saved={...req.review,revision:saved.revision+1,updatedAt:new Date().toISOString()};return route.fulfill({json:{positionKey,review:saved}});
   }
   errors.push('Unexpected request: '+url.pathname);return route.fulfill({status:404,json:{}});
  });
  await page.goto('http://preview.test/?pnl');
  const bars=page.locator('[data-replay-account-group]');
  await bars.nth(1).waitFor();
  const checkPnl=async expected=>{
   for(const panel of await bars.all()){
    const value=panel.getByText('Unrealized P/L',{exact:true}).locator('..').locator('strong');
    await value.filter({hasText:expected}).waitFor();
    assert.equal(await value.innerText(),expected);
   }
  };
  assert.equal(await bars.count(),2);
  await checkPnl('$15.00');
  await page.getByRole('button',{name:'Next trade'}).click();
  await checkPnl('$21.00');
  console.log('PNL-01: desktop and compact account bars updated on a price change.');
  await page.goto('http://preview.test/');
  await page.getByRole('button',{name:'Review',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Live trade review'}),decision=dialog.getByRole('combobox',{name:'Review decision'});
  const notes=dialog.getByRole('textbox',{name:'Live review notes'});
  await dialog.getByText('Original advisory checklist',{exact:true}).waitFor();
  await notes.waitFor();
  assert.equal(await decision.inputValue(),'submission-0');
  await page.waitForFunction(()=>[...document.querySelectorAll('dialog canvas')].some(c=>c.width>300&&c.height>150));
  assert.equal(archives.at(-1),start);
  await dialog.getByRole('button',{name:'Next decision'}).click();
  assert.equal(await decision.inputValue(),'fill-0');
  await dialog.getByRole('button',{name:'Next decision'}).click();
  await dialog.getByText('Original management observation',{exact:true}).waitFor();
  assert.equal(await decision.inputValue(),'observation-obs');
  await page.waitForFunction(()=>[...document.querySelectorAll('dialog canvas')].some(c=>c.width>300&&c.height>150));
  assert.equal(archives.at(-1),start+60);
  failArchive=true;
  await decision.selectOption('full');
  await dialog.getByText('Exact local archive unavailable.',{exact:false}).waitFor();
  await notes.fill('Fixture notes');
  await dialog.getByRole('combobox',{name:'Retrospective strategy version'}).selectOption(JSON.stringify(['s',1]));
  const answer=dialog.getByRole('group',{name:'Entry signal'});
  await answer.getByRole('button',{name:'Yes',exact:true}).click();
  await dialog.getByRole('button',{name:'Save draft'}).click();
  await dialog.getByText('Draft saved',{exact:true}).waitFor();
  assert.equal(saved.notes,'Fixture notes');assert.deepEqual(saved.answers,[{id:'entry',answer:'yes'}]);assert.equal(saved.completed,false);
  await dialog.getByRole('button',{name:'Close review'}).click();await dialog.waitFor({state:'detached'});
  await page.getByRole('button',{name:'Draft',exact:true}).click();
  await notes.waitFor();assert.equal(await notes.inputValue(),'Fixture notes');
  await notes.fill('Not saved');
  await dialog.getByRole('button',{name:'Close review'}).click();
  const confirmDialog=page.getByRole('dialog',{name:'Discard unsaved Live review changes?'});
  await confirmDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await notes.inputValue(),'Not saved');
  conflict=true;
  await dialog.getByRole('button',{name:'Mark reviewed'}).click();
  await dialog.getByText('Review changed on another device.',{exact:false}).waitFor();
  assert.equal(await notes.inputValue(),'Not saved');
  conflict=false;
  await dialog.getByRole('button',{name:'Mark reviewed'}).click();
  await dialog.getByText('Reviewed',{exact:true}).waitFor();
  assert.equal(saved.completed,true);assert.equal(saved.notes,'Not saved');assert.equal(saved.revision,2);
  await dialog.getByRole('button',{name:'Close review'}).click();await dialog.waitFor({state:'detached'});
  await page.getByRole('button',{name:'Reviewed',exact:true}).waitFor();
  // Actual Virtual review: original indicators and drawings survive scrub
  // updates; backwards clipping never leaves a later bar in the chart.
  await page.evaluate(()=>{localStorage.removeItem('rr:replay-chart-theme');window.applyReviewFixtureTheme('dark');localStorage.setItem('rr:shared-chart-settings:v1:look:dark',JSON.stringify({'series.candlestick.upColor':'#123456'}));});
  await page.getByRole('button',{name:'Open Virtual review'}).click();
  const virtualDialog=page.getByRole('dialog',{name:'Trade review',exact:true});
  const readChart=()=>page.evaluate(()=>window.reviewChart?.());
  const readyAt=({time,excludeWidget})=>{const s=window.reviewChart?.();return s&&s.widgetId!==excludeWidget&&s.bars.at(-1)?.time===time&&s.indicators.some(i=>i.id==='ema'&&i.params.period===17)&&s.drawings.some(d=>d.id==='original-line');};
  await page.waitForFunction(readyAt,{time:virtual.entryTime*1000,excludeWidget:null});
  const entryWidget=(await readChart()).widgetId;
  await virtualDialog.getByRole('button',{name:'Management',exact:true}).click();
  // Changing decision stages intentionally mounts another chart. Do not use
  // the destroyed entry-stage widget as the baseline for management scrubbing.
  await page.waitForFunction(readyAt,{time:virtual.entryTime*1000,excludeWidget:entryWidget});
  const initial=await readChart();assert.equal(initial.theme.name,'dark');assert.equal(initial.theme.background,'#1c2732');
  assert.equal(initial.overrides['series.candlestick.upColor'],'#123456');
  const chartRoot=virtualDialog.locator('[data-review-workspace] .tcw-root:not(.tcw-portal)');
  const chrome=await chartRoot.evaluate(el=>getComputedStyle(el).getPropertyValue('--tcw-bg').trim());
  assert.equal(chrome,'rgb(28 39 50)');
  const emaId=initial.indicators.find(i=>i.id==='ema').instanceId;
  const slider=virtualDialog.getByRole('slider',{name:'Management review time'});
  const panel=virtualDialog.getByRole('region',{name:'Trade progression',exact:true});
  const toggle=panel.getByRole('button',{name:'Trade progression'});
  const height=()=>chartRoot.evaluate(el=>el.getBoundingClientRect().height);
  const beforeHeight=await height();
  await toggle.click();await panel.getByText('Total P/L',{exact:true}).waitFor();
  assert.equal(await height(),beforeHeight);
  // The first forward request waits for its coalesced historical read.
  // Observe DOM text changes, not just the final render: the old complete
  // values must remain until the new complete values replace them.
  const beforeProgress=await panel.evaluate(el=>el.textContent);
  assert.match(beforeProgress,/Long × 1/);
  await panel.evaluate(el=>{
    window.progressTexts=[];
    window.progressObserver=new MutationObserver(()=>window.progressTexts.push(el.textContent));
    window.progressObserver.observe(el,{subtree:true,childList:true,characterData:true});
  });
  await slider.fill(String(virtual.exitTime-60));
  assert.equal(await height(),beforeHeight);
  await page.waitForFunction(t=>window.reviewChart?.()?.bars.at(-1)?.time===t, (virtual.exitTime-60)*1000);
  await page.waitForFunction(before=>document.querySelector('[aria-label="Trade progression"]').textContent!==before,beforeProgress);
  const afterProgress=await panel.evaluate(el=>el.textContent);
  const progressTexts=await page.evaluate(()=>{window.progressObserver.disconnect();return window.progressTexts;});
  assert.notEqual(afterProgress,beforeProgress);
  assert.ok(progressTexts.length>0);
  assert.ok(progressTexts.every(text=>text===beforeProgress||text===afterProgress),JSON.stringify(progressTexts));
  const forward=await readChart();assert.equal(forward.widgetId,initial.widgetId);assert.equal(forward.indicators.find(i=>i.id==='ema').instanceId,emaId);
  assert.equal(await height(),beforeHeight);
  await slider.fill(String(virtual.entryTime+60));
  await page.waitForFunction(t=>window.reviewChart?.()?.bars.at(-1)?.time===t,(virtual.entryTime+60)*1000);
  const earlier=await readChart();assert.notEqual(await panel.evaluate(el=>el.textContent),afterProgress);assert.equal(earlier.widgetId,initial.widgetId);assert.equal(earlier.indicators.find(i=>i.id==='ema').instanceId,emaId);assert.deepEqual(earlier.drawings,initial.drawings);
  assert.equal(await virtualDialog.getByText('Loading historical context…',{exact:true}).count(),0);
  assert.equal(await height(),beforeHeight);
  await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await panel.getByText('Total P/L',{exact:true}).count(),0);assert.equal(await height(),beforeHeight);
  await page.evaluate(()=>window.applyReviewFixtureTheme('light'));
  await page.waitForFunction(()=>window.reviewChart?.()?.theme.name==='light');
  assert.equal((await readChart()).theme.background,'#ffffff');
  await virtualDialog.getByRole('button',{name:'Close',exact:true}).click();await virtualDialog.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('Virtual review: theme, original indicator/drawing restoration, scrub identity and P/L visibility passed.');
  console.log('Live review: history, original stages, chart failure, retrospective draft/reopen/conflict/completion passed.');
 }finally{await browser?.close();await rm(output,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
