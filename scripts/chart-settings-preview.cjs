// The desktop chart Settings in the real Live workspace: groups, saving each
// change, a failed save and the way to TradeCanvas's settings and back.
// Synthetic account; every request is intercepted.
const assert=require('node:assert/strict');
const path=require('node:path');

module.exports=async function checkChartSettings(browser,output){
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],saves=[];
  let stored=null,fail=false;
  page.setDefaultTimeout(9000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{if(!crypto.randomUUID)crypto.randomUUID=()=>'12345678-1234-4234-9234-123456789abc';});
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!=='https://preview.test')return route.abort();
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html data-theme="dark"><meta charset=utf-8><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>'});
    if(['/preview.css','/previewBundle.js'].includes(url.pathname))return route.fulfill({path:path.join(output,url.pathname.slice(1))});
    if(url.pathname.includes('/live-layout/'))return route.fulfill({json:{layout:null}});
    if(url.pathname.includes('/live-drawings/'))return route.fulfill({json:{revision:0,drawings:[]}});
    if(url.pathname.includes('/level-alerts/'))return route.fulfill({json:{alerts:[],sources:[]}});
    if(url.pathname.endsWith('/chart-settings')){
      if(req.method()==='PUT'){if(fail)return route.fulfill({status:503,json:{error:'offline'}});stored={...stored,...req.postDataJSON()};saves.push(req.postDataJSON());}
      return route.fulfill({json:{settings:stored}});
    }
    return route.fulfill({json:{}});
  });
  const shot=async name=>{if(process.env.RR_CHART_SETTINGS_SHOTS)await page.screenshot({path:path.join(process.env.RR_CHART_SETTINGS_SHOTS,'settings-'+name+'.png')});};
  const until=async(check,what)=>{for(let i=0;i<80;i++){if(check())return;await page.waitForTimeout(50);}assert.fail(what);};
  try{
    await page.goto('https://preview.test/?full=desktop');
    await page.waitForFunction(()=>window.mobilePersistenceWidget?.()?.getChart().getData().length>20);
    // The app sets these from the chosen theme; TradeCanvas's popups use them.
    await page.evaluate(()=>{const r=document.documentElement,c=getComputedStyle(r);for(const n of ['bg-surface','bg-page','bg-input','border','text-primary','text-secondary','text-tertiary','text-muted','accent','accent-text','positive','negative','warning','info','bg-hover'])r.style.setProperty('--rr-dark-'+n,c.getPropertyValue('--'+n));});
    const root=page.locator('[data-live-workspace]'),menu=page.getByRole('dialog',{name:'Settings',exact:true}),group=name=>menu.getByRole('navigation').getByRole('button',{name,exact:true}).click();
    const open=()=>root.locator('.tcw-grid-active-toolbar').getByRole('button',{name:'Settings',exact:true}).click();
    assert.equal(await root.locator('[data-tcw-part~="toolbar.settings"]:visible').count(),0,'one settings button only');
    {
      const gear=await root.locator('.tcw-grid-active-toolbar').evaluate(wrap=>{const b=wrap.querySelector('[data-host-button="rr-trading-settings"]'),bar=b.closest('.tcw-toolbar'),shown=[...bar.children].filter(c=>c.getClientRects().length&&!c.matches('.tcw-toolbar-spacer,.tcw-toolbar-sep'));return {parent:b.parentElement===bar,last:shown.at(-1)===b,text:b.textContent.trim(),gap:Math.round(bar.getBoundingClientRect().right-b.getBoundingClientRect().right)};});
      assert.deepEqual([gear.parent,gear.last,gear.text],[true,true,''],'the gear alone, in the far right corner '+JSON.stringify(gear));
      assert.ok(gear.gap<=12,'the gear is at the right edge '+JSON.stringify(gear));
    }
    await shot('toolbar');await open();await menu.waitFor();
    assert.equal(await menu.getByRole('button',{name:/Save|Cancel/}).count(),0,'changes save themselves');
    const navigation=menu.getByRole('checkbox',{name:'Show chart navigation buttons'});
    await page.waitForFunction(()=>!document.querySelector('[data-chart-settings] input[type=checkbox]').disabled);
    const before=saves.length,size=await menu.boundingBox();
    await shot('chart');
    await navigation.uncheck();await until(()=>saves.length===before+1&&saves.at(-1).showNavigation===false,'navigation saved');
    await menu.getByRole('button',{name:'Time and price',exact:true}).click();await until(()=>saves.at(-1).crosshairSync==='both','crosshair saved');
    await group('Trades on chart');await shot('trades');
    const count=menu.getByLabel('Number of completed trades');
    await count.fill('12');await until(()=>saves.at(-1).executionHistory.count===12,'count saved');
    const valid=saves.length;
    await count.fill('0');await menu.getByRole('alert').waitFor();
    await group('Order labels');await group('Trades on chart');
    assert.equal(await count.inputValue(),'12','an invalid number goes back to the last valid one');
    assert.equal(saves.length,valid,'an invalid number is not saved');
    await group('Order labels');await shot('labels');
    await menu.getByRole('checkbox',{name:'Points',exact:true}).check();await until(()=>saves.at(-1).labelUnits.includes('points'),'units saved');
    fail=true;await menu.getByRole('checkbox',{name:'Ticks',exact:true}).click();
    await menu.getByRole('alert').getByText('Could not save.').waitFor();
    assert.equal(await menu.getByRole('checkbox',{name:'Ticks',exact:true}).isChecked(),false,'a failed change is put back');
    fail=false;
    await group('Order confirmations');assert.equal(await menu.getByRole('alert').count(),0,'the message stays with its group');await shot('confirmations');
    await group('Advanced');await shot('advanced');
    const now=await menu.boundingBox();
    assert.deepEqual([now.width,now.height],[size.width,size.height],'the menu keeps its size');
    await menu.getByLabel('Raw source page cache per market').selectOption('1');await until(()=>saves.at(-1).memory.rawPages===1,'cache saved');
    await group('Chart');await menu.getByRole('button',{name:/^More chart settings/}).click();
    const native=page.locator('.tcw-set[role="dialog"]');await native.waitFor();
    assert.equal(await menu.count(),0);
    assert.equal(await native.locator('[data-act="ok"],[data-act="cancel"]').count(),0);
    await page.waitForTimeout(400);await shot('more');
    await native.locator('.tcw-modal-back').click();await native.waitFor({state:'hidden'});await menu.waitFor();
    await page.waitForFunction(()=>!document.querySelector('[data-chart-settings] input[type=checkbox]').disabled);
    assert.equal(await navigation.isChecked(),false);
    await menu.getByRole('button',{name:'Reset defaults',exact:true}).click();
    const ask=page.getByRole('dialog',{name:'Reset chart settings?'});await ask.waitFor();await shot('reset');
    await ask.getByRole('button',{name:'Reset',exact:true}).click();
    await until(()=>saves.at(-1).showNavigation===true&&saves.at(-1).memory.rawPages===3&&saves.at(-1).executionHistory.count===5,'defaults saved');
    await page.mouse.click(5,5);await menu.waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
    console.log('Desktop chart settings verified');
  }catch(error){await shot('failure').catch(()=>{});throw error;}finally{await page.close();}
};
