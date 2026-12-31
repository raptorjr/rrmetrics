// Trail steps for trail-preview.cjs --virtual (V3 Virtual Trading): a long
// with SL split by the real hold-and-drag gesture into three lines, Trail
// candle by candle, a line dragged while trailing, playback until the trailed
// stops close the position (never back, Trail off), then the short side and
// turning Trail off from the chart menu.
module.exports=async({page,T,shot,assert,phone})=>{
 const canvas=()=>page.evaluate(()=>{const r=[...document.querySelectorAll('[data-replay-workspace] canvas')].map(e=>e.getBoundingClientRect()).sort((a,b)=>b.width*b.height-a.width*a.height)[0];return {x:r.x,y:r.y,width:r.width,height:r.height};});
 const yOf=price=>page.evaluate(price=>{const c=window.chart(),box=[...document.querySelectorAll('[data-replay-workspace] canvas')].map(e=>e.getBoundingClientRect()).sort((a,b)=>b.width*b.height-a.width*a.height)[0],v=c.viewport?.getState?.()??c.getViewport?.();const {chartRect,priceRange}=v;return box.y+chartRect.y+chartRect.height*(1-(price-priceRange.min)/(priceRange.max-priceRange.min));},price);
 const lines=kind=>T(`window.chart().getOrders().filter(o=>o.meta?.bracketLine===("${kind}"==='SL'?'stop':'target')).map(o=>[o.price,o.quantity]).sort((a,b)=>b[0]-a[0])`);
 const last=()=>T(()=>window.chart().getData().at(-1).close);
 const trail=()=>page.getByRole('button',{name:/^Trail$/});
 const pressed=async()=>(await trail().count())?(await trail().getAttribute('aria-pressed'))==='true':null;
 const next=async n=>{for(let i=0;i<n;i++){await page.getByRole('button',{name:'Next candle'}).click();await page.waitForFunction(()=>!document.querySelector('[aria-label="Next candle"]')?.disabled,null,{timeout:8000});await page.waitForTimeout(150);}await page.waitForTimeout(500);};
 const shown=()=>page.evaluate(()=>{for(const e of document.querySelectorAll('*'))if(getComputedStyle(e).overflowY==='auto')e.scrollTop=0;});
 const menu=async price=>{const b=await canvas();await page.mouse.click(b.x+b.width*.4,await yOf(price),{button:'right'});await page.waitForTimeout(400);return page.evaluate(()=>[...document.querySelectorAll('[role="menuitem"]')].map(e=>e.innerText.trim().split('\n')[0]));};
 // A limit or stop against the position is its TP or SL, as in Live.
 const exitOrder=async(type,price,button)=>{await page.getByLabel('Order type').selectOption(type);await page.getByLabel('Order price').fill(String(price));await page.getByRole('button',{name:button}).click();await page.waitForTimeout(800);await page.getByLabel('Order type').selectOption('market');};
 const pick=async label=>{await page.getByRole('menuitem',{name:label}).first().click();await page.waitForTimeout(800);};
 const closeMenu=async()=>{await page.keyboard.press('Escape');await page.waitForTimeout(300);};
 const qty=price=>page.evaluate(price=>{const c=window.chart(),b=c.tradingManager.buttons.find(b=>b.action.type==='editOrderQuantity'&&b.action.orderId.endsWith(':stop:'+Math.round(price*10))),r=[...document.querySelectorAll('[data-replay-workspace] canvas')].map(e=>e.getBoundingClientRect()).sort((a,b)=>b.width*b.height-a.width*a.height)[0];return b&&{x:r.x+b.x+(b.width??b.size)/2,y:r.y+b.y+b.size/2};},price);
 const cdp=phone?await page.context().newCDPSession(page):null;
 const gesture=async(from,toY,hold)=>{
  if(phone){const p=(x,y)=>[{x,y,id:1}];await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:p(from.x,from.y)});await page.waitForTimeout(hold);for(let i=1;i<=10;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:p(from.x,from.y+(toY-from.y)*i/10)});await page.waitForTimeout(30);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  else{await page.mouse.move(from.x,from.y);await page.mouse.down();await page.waitForTimeout(hold);for(let i=1;i<=10;i++){await page.mouse.move(from.x,from.y+(toY-from.y)*i/10);await page.waitForTimeout(30);}await page.mouse.up();}
  await page.waitForTimeout(900);};
 // The price scale glides after a line is added; aim only when it rests.
 const settled=async price=>{let was=null;for(let i=0;i<40;i++){const y=await yOf(price);if(was!==null&&Math.abs(y-was)<.05)return;was=y;await page.waitForTimeout(150);}throw Error('The price scale never settled');};
 // Hold the number on the SL line and drag: one contract moves.
 const split=async(from,to)=>{await settled(from);await gesture(await qty(from),await yOf(to),450);};
 // On the narrow screen the labels reach far left: grab the text, not the X.
 const dragLine=async(from,to)=>{await settled(from);const b=await canvas();await gesture({x:b.x+b.width*(phone?.2:.3),y:await yOf(from)},await yOf(to),0);};
 const r=v=>Number(v.toFixed(1));
 const noRemoved=async where=>assert.ok(!/Trailing stop…|Bracket order…/.test(await page.locator('body').innerText()),where+': removed button shown');

 await page.waitForFunction(()=>window.chart?.()?.getData?.()?.length>0,null,{timeout:20000});
 await next(40);assert.equal(await last(),3600.1);
 await shot('start');await noRemoved('flat');
 {const items=await menu(3600);await closeMenu();assert.ok(!items.some(t=>/Trail|Bracket order/.test(t)),'flat menu '+JSON.stringify(items));}

 // 1. Long 3 at 3600.1. Without an SL there is nothing to trail.
 await page.locator('button').filter({hasText:/^3$/}).first().click();
 await page.getByRole('button',{name:/^BUY 3/}).click();
 await page.waitForFunction(()=>window.chart().getPositions().length===1,null,{timeout:8000});await page.waitForTimeout(600);
 assert.equal(await trail().isDisabled(),true,'Trail needs an SL');
 {const items=await menu(3598);assert.ok(!items.includes('Trail the stop-loss'),'no Trail without an SL');assert.ok(!items.some(t=>/^Set /.test(t)),'the menu is Live\'s: '+JSON.stringify(items));await closeMenu();}
 await exitOrder('stop_market',3598,/^SELL 3[\s\S]*SL line/);await exitOrder('limit',3603.8,/^SELL 3[\s\S]*TP line/);
 const tp=await lines('TP');assert.equal(tp.length,1);
 const sl0=(await lines('SL'))[0][0];
 await split(sl0,r(sl0+1.6));await split(sl0,r(sl0+1.0));
 const placed=await lines('SL');
 // One tick is under two pixels on the phone.
 assert.deepEqual(placed.map(l=>l[1]),[1,1,1]);[sl0+1.6,sl0+1.0,sl0].forEach((want,i)=>assert.ok(Math.abs(placed[i][0]-want)<(phone?.15:.05),'split '+JSON.stringify(placed)));
 {const items=await menu(r(sl0+.5));await closeMenu();assert.ok(items.includes('Trail the stop-loss'),'menu '+JSON.stringify(items));assert.ok(!items.some(t=>/Trailing stop|Bracket order/.test(t)));}
 await noRemoved('long');await shown();await shot('long-split');

 // 2. Trail on at 3600.1; five candles up to 3600.6: every SL +0.5, TP kept.
 await trail().click();assert.equal(await pressed(),true);
 await next(5);assert.equal(await last(),3600.6);
 assert.deepEqual(await lines('SL'),placed.map(([p,q])=>[r(p+.5),q]));
 assert.deepEqual(await lines('TP'),tp,'TP untouched');
 await shown();await shot('long-trailed');

 // 3. Drag the middle line down while trailing; it trails on from there.
 const middle=r(placed[1][0]+.5);
 await dragLine(middle,r(middle-.6));
 const dragged=await lines('SL');assert.equal(dragged.length,3);assert.ok(dragged.every(([p])=>p!==middle),'dragged '+JSON.stringify(dragged));
 assert.equal(await pressed(),true,'Trail stays on after a drag');await shot('dragged-while-trailing');
 await next(2);assert.equal(await last(),3600.8);
 assert.deepEqual(await lines('SL'),dragged.map(([p,q])=>[r(p+.2),q]),'all lines +2 ticks after the drag');
 await shot('trailed-after-drag');

 // 4. Play: up to 3603.0, then down. The lines only ever rise, then the
 //    trailed stops close the position in profit and Trail turns off.
 const before=await lines('SL');
 await page.getByRole('button',{name:'Play replay'}).click();
 const seen=[];
 for(let i=0;i<280&&(await T(()=>window.chart().getPositions().length));i++){const l=await lines('SL');if(l.length===3)seen.push(l.map(x=>x[0]));await page.waitForTimeout(250);}
 await page.getByRole('button',{name:'Pause replay'}).click().catch(()=>{});await page.waitForTimeout(800);
 for(let i=1;i<seen.length;i++)seen[i].forEach((p,j)=>assert.ok(p>=seen[i-1][j]-1e-9,'an SL moved back: '+JSON.stringify([seen[i-1],seen[i]])));
 assert.ok(seen.length>3&&seen.at(-1)[0]>before[0][0],'the lines followed the rally during playback');
 // The best close was 3603.0, 22 ticks above 3600.8: every line got there.
 assert.deepEqual(before.map((_,j)=>Math.max(...seen.map(x=>x[j]))),before.map(([p])=>r(p+2.2)),'every line 22 ticks higher at the top');
 assert.equal(await T(()=>window.chart().getPositions().length),0,'stopped out');
 assert.equal(await trail().count(),0,'no Trail button when flat');
 const pnl=await page.locator('body').innerText();assert.match(pnl,/Realized P\/L\s*\$\d/,'closed in profit');
 await shown();await shot('stopped-out');

 // 5. Short 3 in the fall, SL above split, Trail moves the lines down.
 await page.getByRole('button',{name:/^SELL 3/}).click();
 await page.waitForFunction(()=>window.chart().getPositions().length===1,null,{timeout:8000});await page.waitForTimeout(600);
 assert.equal(await pressed(),false,'Trail starts off on a new position');
 const mark=await last();
 // Levels inside what the chart shows at this size.
 const range=await T(()=>{const v=window.chart().viewport?.getState?.()??window.chart().getViewport?.();return v.priceRange;});
 const room=Math.min(2.4,(range.max-mark)*.85);
 await exitOrder('stop_market',r(mark+room),/^BUY 3[\s\S]*SL line/);await exitOrder('limit',r(mark-Math.min(1.5,(mark-range.min)*.8)),/^BUY 3[\s\S]*TP line/);
 const sl=(await lines('SL'))[0][0],gap=r(Math.max(.4,(sl-mark)/3));
 await split(sl,r(sl-2*gap));await split(sl,r(sl-gap));
 const start=await lines('SL');assert.equal(start.length,3);
 await trail().click();assert.equal(await pressed(),true);
 await next(3);
 assert.deepEqual(await lines('SL'),start.map(([p,q])=>[r(p-.6),q]),'short: every SL 6 ticks down');
 await shown();await shot('short-trailed');
 // Off from the chart menu; the lines stay.
 {const items=await menu(mark);assert.ok(items.includes('Stop trailing the stop-loss'),JSON.stringify(items));await pick('Stop trailing the stop-loss');}
 assert.equal(await pressed(),false);const kept=await lines('SL');
 await next(2);assert.deepEqual(await lines('SL'),kept,'off: nothing moves');
 await page.getByRole('button',{name:/^Close position/}).first().click();
 await page.waitForFunction(()=>window.chart().getPositions().length===0,null,{timeout:8000});
 assert.deepEqual(await T(()=>window.T.misses),[]);
};
