// The sections below the phone's order ticket: short when there is nothing to show.
module.exports=async({page,shot,assert})=>{
 const scroll=page.locator('.rr-mobile-scroll'),text=()=>scroll.innerText(),has=async(re,why)=>assert.match(await text(),re,why),not=async(re,why)=>assert.doesNotMatch(await text(),re,why);
 const to=async name=>{await page.evaluate(name=>{const e=[...document.querySelectorAll('.rr-mobile-scroll h3')].find(h=>h.textContent.startsWith(name));e.scrollIntoView({block:'start'});},name);await page.waitForTimeout(300);};
 const set=async change=>{await page.evaluate(change);await page.waitForTimeout(500);};
 const row=async name=>{const h=await scroll.getByRole('heading',{name,exact:true}).boundingBox();return h;};
 await page.waitForFunction(()=>/2 closed/.test(document.querySelector('.rr-mobile-scroll').innerText));
 // Empty: heading and text on one line, no count.
 for(const [name,empty] of [['Open positions','No open positions'],['Working orders','No working orders']]){const h=await row(name),t=await scroll.getByText(empty,{exact:true}).boundingBox();assert.ok(Math.abs(h.y+h.height/2-t.y-t.height/2)<5&&t.x>h.x+h.width-1,name+' and its text share a line');}
 assert.equal(await scroll.getByRole('button',{name:'Choose',exact:true}).count(),2);
 await has(/No profile selected/);await has(/No strategy selected/);
 for(const gone of [/No active rules/,/Advisory only/,/manual checklist/,/rollover/,/Imported history/,/Completed round trips/])await not(gone);
 // The ? is round, no taller than its heading, and still easy to hit.
 for(const name of ['Personal risk','Strategy']){const h=await row(name),q=scroll.locator('div',{has:page.getByRole('heading',{name,exact:true})}).last().getByRole('button'),b=await q.boundingBox();
  assert.ok(b.height<=h.height+.5&&Math.abs(b.height-b.width)<.5,name+' ? is '+b.width+' x '+b.height);
  await q.scrollIntoViewIfNeeded();const c=await q.boundingBox();await page.touchscreen.tap(c.x+c.width/2,c.y-8);await page.getByRole('note').waitFor();await page.keyboard.press('Escape');await page.getByRole('note').waitFor({state:'detached'});}
 await to('Open positions');await shot('sections-empty');await to('Trade history');await shot('sections-history');
 // Every trade has an arrow that turns when it unfolds.
 {const trade=scroll.locator('.rr-mobile-history details').first(),angle=()=>trade.locator('.rr-fold-arrow').evaluate(e=>getComputedStyle(e).transform+getComputedStyle(e).rotate);
  assert.equal(await scroll.locator('.rr-mobile-history details .rr-fold-arrow').count(),2);const before=await angle();await trade.locator('summary').click();assert.notEqual(await angle(),before);await trade.getByText(/^Executions/).waitFor();await shot('trade-open');await trade.locator('summary').click();}
 // Problems still say so.
 await set(()=>{window.T.partial=true;window.T.refresh();});await scroll.getByRole('button',{name:'Month',exact:true}).click();await page.waitForTimeout(500);await has(/Partial imported history/);
 await set(()=>{window.T.partial=false;window.T.historyFails=true;window.T.refresh();});await scroll.getByRole('button',{name:'Account',exact:true}).click();await page.waitForTimeout(700);await has(/History refresh failed/);
 await set(()=>{window.T.historyFails=false;});await scroll.getByRole('button',{name:'Today',exact:true}).click();await page.waitForTimeout(700);await not(/History refresh failed|Imported history/);
 // A chosen profile and strategy, and an open position with its order.
 await set(()=>{window.T.advisories={'c1:7':{profile:{id:'p',version:1,name:'My limits',builtIn:false,rules:Object.fromEntries(['dailyLoss','dailyProfit','trades','wins','losses','streak'].map(id=>[id,{mode:'off',unit:'count',value:1}]))},selection:{strategy:{id:'s',version:1,definition:{name:'Breakout',enforcement:'off',minimumOptionalPercent:0,conditions:[]}},answers:[],policy:'fixed'}}};window.T.advisories['7']=window.T.advisories['c1:7'];window.T.refresh();});
 await has(/My limits/);await has(/Breakout/);assert.equal(await scroll.getByRole('button',{name:'Change',exact:true}).count(),2);await not(/External orders are not recorded/);
 await scroll.evaluate(e=>{e.scrollTop=0;});
 // SL and TP stay on the heading's line, up to the largest distances.
 const line=page.locator('[data-rr-exit-summary]'),fold=page.locator('button[aria-expanded]',{has:line});await fold.click();
 for(const [sl,tp,name] of [['3000','3000','largest'],['120','240','both'],['','','none'],['40','','sl']]){
  await page.getByLabel('SL (ticks)').fill(sl);await page.getByLabel('TP (ticks)').fill(tp);await page.getByLabel('TP (ticks)').blur();await fold.click();
  const h=(await line.boundingBox()).height;assert.ok(h<=20,'SL / TP wraps with '+name+': '+h);await shot('exits-'+name);await fold.click();}
 await fold.click();await page.getByRole('button',{name:/^BUY 2/}).click();await page.waitForFunction(()=>window.T.position?.size===2);await page.waitForTimeout(2500);
 await has(/Open positions\s*1/);await has(/Working orders\s*1/);await not(/No open positions|No working orders/);
 await to('Open positions');await shot('sections-filled');
};
