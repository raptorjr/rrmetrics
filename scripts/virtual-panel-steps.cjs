// trail-preview.cjs --virtual --panel: the Virtual order panel has Live's design
// and functions. SL/TP set in the ticket, listed and removed under Working
// orders, dragged on a waiting order, Close all, and never a flipped position.
module.exports=async({page,T,shot,assert,phone})=>{
 // The price scale glides after a line is added; aim only when it rests.
 const settled=async price=>{let was=null;for(let i=0;i<40;i++){const y=await yOf(price);if(was!==null&&Math.abs(y-was)<.05)return;was=y;await page.waitForTimeout(150);}throw Error('The price scale never settled');};
 const box=()=>page.evaluate(()=>{const r=[...document.querySelectorAll('[data-replay-workspace] canvas')].map(e=>e.getBoundingClientRect()).sort((a,b)=>b.width*b.height-a.width*a.height)[0];return {x:r.x,y:r.y,width:r.width,height:r.height};});
 const yOf=async price=>{const b=await box();return b.y+await page.evaluate(price=>{const c=window.chart(),{chartRect,priceRange}=c.viewport?.getState?.()??c.getViewport();return chartRect.y+chartRect.height*(1-(price-priceRange.min)/(priceRange.max-priceRange.min));},price);};
 const lines=()=>T(()=>window.chart().getOrders().map(o=>[({stop:'SL',target:'TP'})[o.meta?.bracketLine]??(/^(SL|TP)/.exec(o.label??'')?.[1])??o.type,o.price,o.quantity]).sort((a,b)=>b[1]-a[1]));
 const next=async n=>{for(let i=0;i<n;i++){await page.getByRole('button',{name:'Next candle'}).click();await page.waitForFunction(()=>!document.querySelector('[aria-label="Next candle"]')?.disabled,null,{timeout:8000});await page.waitForTimeout(120);}await page.waitForTimeout(500);};
 const side=page.locator('.rr-desktop-ticket'),panel=side.locator('[data-rr-order-panel]'),has=async re=>assert.match(await side.innerText(),re),not=async re=>assert.doesNotMatch(await side.innerText(),re);
 const cdp=phone?await page.context().newCDPSession(page):null;
 const drag=async(from,to,at=.3)=>{await settled(from);
  // Wherever the line may be, the chart has to be on screen first.
  await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))if(getComputedStyle(e).overflowY==='auto')e.scrollTop=0;});await page.waitForTimeout(200);
  const b=await box(),x=b.x+b.width*at,y0=await yOf(from),y1=await yOf(to);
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
 await drag(3599.6,3600.6,.45);now=await lines();const entry=now.find(l=>l[0]==='stop');assert.ok(entry,'a buy above the market waits as a stop '+JSON.stringify(now));near(entry[1],3600.6,'entry dropped');
 assert.equal(now.find(l=>l[0]==='SL')[1],sl,'an exact SL stays');await shot('waiting-dragged');
 await next(8);assert.deepEqual(await positions(),[['buy',3]]);now=await lines();assert.equal(now.find(l=>l[0]==='SL')[1],sl);assert.ok(now.some(l=>l[0]==='TP'));await shot('filled');
 // Selling more than is held closes; it never turns the position around.
 await panel.getByLabel('Order type').selectOption('market');await panel.locator('button').filter({hasText:/^10$/}).first().click();
 const sell=panel.getByRole('button',{name:/^SELL 3/});assert.match(await sell.innerText(),/Close 3/);await sell.click();await page.waitForTimeout(900);assert.deepEqual(await positions(),[]);
 // Everything below is Live's behaviour in Virtual.
 const type=v=>panel.getByLabel('Order type').selectOption(v),price=v=>panel.getByLabel('Order price').fill(String(v)),size=n=>panel.locator('button').filter({hasText:new RegExp('^'+n+'$')}).first().click(),press=async re=>{await panel.getByRole('button',{name:re}).click();await page.waitForTimeout(900);};
 const last=()=>T(()=>window.chart().getData().at(-1).close);
 await fold.click();await page.getByLabel('SL (ticks)').fill('');await page.getByLabel('TP (ticks)').fill('');await page.getByLabel('TP (ticks)').blur();await fold.click();
 // Join waits one tick from the last price, and stays the chosen type.
 await size(3);await type('join');await press(/^BUY 3/);near((await lines())[0][1],await last()-.1,'Join');assert.equal(await panel.getByLabel('Order type').inputValue(),'join');
 await side.getByRole('button',{name:/^Cancel /}).first().click();await page.waitForTimeout(700);assert.deepEqual(await lines(),[]);
 // A double press is one order.
 await type('market');await panel.getByRole('button',{name:/^BUY 3/}).dblclick();await page.waitForTimeout(1200);assert.deepEqual(await positions(),[['buy',3]]);
 // A stop of 1 covers one contract, the rest has none.
 const mark=await last(),sl1=Number((mark-1).toFixed(1));await size(1);await type('stop_market');await price(sl1);await press(/^SELL 1/);now=await lines();assert.deepEqual(now,[['SL',sl1,1]]);await shot('partial-sl');
 // Dropped above the market it closes that contract; the others stay.
 await drag(sl1,mark+.8);assert.deepEqual(await positions(),[['buy',2]]);assert.deepEqual(await lines(),[]);await shot('dropped-past-price');
 // Edit a waiting order by typing, from the chart menu.
 await press(/^Close position$/);assert.deepEqual(await positions(),[]);
 const low=Number((await last()-1).toFixed(1)),high=Number((await last()+3).toFixed(1));
 await size(2);await type('limit');await price(low);await press(/^BUY 2/);
 await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))if(getComputedStyle(e).overflowY==='auto')e.scrollTop=0;});await page.waitForTimeout(800);
 {const b=await box();await page.mouse.click(b.x+b.width*.2,b.y+b.height*.3,{button:'right'});await page.getByRole('menuitem',{name:/^Edit Buy 2 limit/}).click();}
 const dialog=page.getByRole('dialog');await dialog.getByLabel('Contracts',{exact:true}).fill('5');await shot('edit-order');await dialog.getByRole('button',{name:'Apply'}).click();await page.waitForTimeout(900);
 assert.deepEqual((await lines()).map(l=>l.slice(1)),[[low,5]]);
 // The menu's other entries act on that order too.
 const menuOn=async(at,...names)=>{const b=await box();await page.mouse.click(b.x+b.width*.2,b.y+b.height*at,{button:'right'});for(const name of names){await page.getByRole('menuitem',{name}).first().click();await page.waitForTimeout(300);}await page.waitForTimeout(700);};
 await menuOn(.3,/^Change contracts/,/^2 contracts/);assert.deepEqual((await lines()).map(l=>l.slice(1)),[[low,2]]);
 await menuOn(.3,/^Cancel Buy 2 limit/);assert.deepEqual(await lines(),[]);
 await page.waitForTimeout(600);await press(/^BUY 2/);assert.equal((await lines()).length,1);
 // A sell order waiting above stays when a buy fills.
 await size(1);await price(high);await press(/^SELL 1/);assert.equal((await lines()).length,2);
 await type('market');await press(/^BUY 1/);assert.deepEqual(await positions(),[['buy',1]]);assert.equal((await lines()).length,2);await shot('opposite-waits');
 await press(/^SELL 1/);await size(1);assert.deepEqual(await positions(),[]);
 // Menu entries on a position's own line: move the SL, then cancel it.
 await press(/^BUY 1/);const m2=await last(),sl2=Number((m2-.6).toFixed(1));await type('stop_market');await price(sl2);await press(/^SELL 1/);
 const own=async()=>(await lines()).filter(l=>l[0]==='SL');assert.deepEqual(await own(),[['SL',sl2,1]]);
 await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))if(getComputedStyle(e).overflowY==='auto')e.scrollTop=0;});await page.waitForTimeout(800);
 {const b=await box();await menuOn(((await yOf(sl2-.6))-b.y)/b.height,/^Move stop-loss to/);}
 const moved=await own();assert.equal(moved.length,1);assert.ok(moved[0][1]<sl2,'moved '+JSON.stringify(moved));
 await menuOn(.3,/^Cancel stop-loss/);assert.deepEqual(await own(),[]);
 assert.deepEqual(await T(()=>window.T.misses),[]);
};
