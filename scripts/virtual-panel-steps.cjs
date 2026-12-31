// trail-preview.cjs --virtual --panel: the Virtual order panel has Live's design
// and functions. SL/TP set in the ticket, listed and removed under Working
// orders, dragged on a waiting order, Close all, and never a flipped position.
module.exports=async({page,T,shot,assert,phone})=>{
 const box=()=>page.evaluate(()=>{const r=[...document.querySelectorAll('[data-replay-workspace] canvas')].map(e=>e.getBoundingClientRect()).sort((a,b)=>b.width*b.height-a.width*a.height)[0];return {x:r.x,y:r.y,width:r.width,height:r.height};});
 const yOf=async price=>{const b=await box();return b.y+await page.evaluate(price=>{const c=window.chart(),{chartRect,priceRange}=c.viewport?.getState?.()??c.getViewport();return chartRect.y+chartRect.height*(1-(price-priceRange.min)/(priceRange.max-priceRange.min));},price);};
 const lines=()=>T(()=>window.chart().getOrders().map(o=>[o.label??o.type,o.price,o.quantity]).sort((a,b)=>b[1]-a[1]));
 const next=async n=>{for(let i=0;i<n;i++){await page.getByRole('button',{name:'Next candle'}).click();await page.waitForFunction(()=>!document.querySelector('[aria-label="Next candle"]')?.disabled,null,{timeout:8000});await page.waitForTimeout(120);}await page.waitForTimeout(500);};
 const side=page.locator('.rr-desktop-ticket'),panel=side.locator('[data-rr-order-panel]'),has=async re=>assert.match(await side.innerText(),re),not=async re=>assert.doesNotMatch(await side.innerText(),re);
 const cdp=phone?await page.context().newCDPSession(page):null;
 const drag=async(from,to)=>{
  // Wherever the line may be, the chart has to be on screen first.
  await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))if(getComputedStyle(e).overflowY==='auto')e.scrollTop=0;});await page.waitForTimeout(200);
  const b=await box(),x=b.x+b.width*.3,y0=await yOf(from),y1=await yOf(to);
  if(phone){const p=y=>[{x,y,id:1}];await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:p(y0)});for(let i=1;i<=10;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:p(y0+(y1-y0)*i/10)});await page.waitForTimeout(30);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  else{await page.mouse.move(x,y0);await page.mouse.down();for(let i=1;i<=10;i++){await page.mouse.move(x,y0+(y1-y0)*i/10);await page.waitForTimeout(30);}await page.mouse.up();}
  await page.waitForTimeout(900);};
 const positions=()=>T(()=>window.chart().getPositions().map(p=>[p.side,p.quantity]));
 const near=(a,b,why)=>assert.ok(Math.abs(a-b)<.25,why+': '+a+' vs '+b);
 await next(40);
 // Same design as Live: market in the title, one-line empties, no info texts.
 assert.match(await panel.locator('h3').innerText(),/^Order entry\s*\S*(MGC|Gold)/);
 await has(/Open positions\s*– No open positions/);await has(/Working orders\s*– No working orders/);await has(/No profile selected/);await has(/No strategy selected/);
 assert.equal(await side.getByRole('button',{name:'Choose',exact:true}).count(),2);await not(/No personal restrictions|unrestricted by checklist|rollover/);
 assert.equal(await panel.getByRole('button',{name:'Close all',exact:true}).isDisabled(),true,'nothing to close');await shot('flat');

 // SL and TP from the ticket.
 const fold=panel.locator('button[aria-expanded]',{has:page.locator('[data-rr-exit-summary]')});await fold.click();
 await page.getByLabel('SL (ticks)').fill('10');await page.getByLabel('TP (ticks)').fill('30');await page.getByLabel('TP (ticks)').blur();await fold.click();
 assert.match(await fold.innerText(),/SL 10 · TP 30 ticks/);
 await page.waitForFunction(()=>window.T.prefs.virtualExits?.MGC?.stopTicks===10);assert.equal(await T(()=>window.T.prefs.live),undefined,'Live keeps its own SL and TP');
 await panel.locator('button').filter({hasText:/^3$/}).first().click();await panel.getByRole('button',{name:/^BUY 3/}).click();await page.waitForTimeout(900);
 assert.deepEqual(await positions(),[['buy',3]]);await has(/Working orders\s*2/);await has(/TP × 3[\s\S]*3603\.1|TP × 3[\s\S]*3,603\.1/);await has(/SL × 3[\s\S]*3,?599\.1/);await has(/Avg 3,?600\.1/);await shot('long');
 // The X on a row takes that line away.
 await side.getByRole('button',{name:/^Cancel TP/}).click();await page.waitForTimeout(700);await has(/Working orders\s*1/);await not(/TP × 3/);
 // Close all needs a second press and empties everything.
 await panel.getByRole('button',{name:'Close all',exact:true}).click();assert.deepEqual(await positions(),[['buy',3]]);await shot('close-all-armed');
 await panel.getByRole('button',{name:'Tap again to close all'}).click();await page.waitForTimeout(1200);assert.deepEqual(await positions(),[]);assert.deepEqual(await lines(),[]);

 // A waiting order carries its SL and TP; drag one, then the order over the market.
 await panel.getByLabel('Order type').selectOption('limit');await panel.getByLabel('Order price').fill('3599.6');await panel.getByRole('button',{name:/^BUY 3/}).click();await page.waitForTimeout(900);
 assert.deepEqual(await lines(),[['TP',3602.6,3],['limit',3599.6,3],['SL',3598.6,3]]);await shot('waiting');
 await drag(3598.6,3597.9);let now=await lines();near(now.find(l=>l[0]==='SL')[1],3597.9,'SL dragged');const sl=now.find(l=>l[0]==='SL')[1];
 await drag(3599.6,3600.6);now=await lines();const entry=now.find(l=>l[0]==='stop');assert.ok(entry,'a buy above the market waits as a stop '+JSON.stringify(now));near(entry[1],3600.6,'entry dropped');
 assert.equal(now.find(l=>l[0]==='SL')[1],sl,'an exact SL stays');await shot('waiting-dragged');
 await next(8);assert.deepEqual(await positions(),[['buy',3]]);now=await lines();assert.equal(now.find(l=>l[0]==='SL')[1],sl);assert.ok(now.some(l=>l[0]==='TP'));await shot('filled');
 // Selling more than is held closes; it never turns the position around.
 await panel.getByLabel('Order type').selectOption('market');await panel.locator('button').filter({hasText:/^10$/}).first().click();
 const sell=panel.getByRole('button',{name:/^SELL 3/});assert.match(await sell.innerText(),/Close 3/);await sell.click();await page.waitForTimeout(900);assert.deepEqual(await positions(),[]);
 assert.deepEqual(await T(()=>window.T.misses),[]);
};
