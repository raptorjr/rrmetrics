module.exports=async({page,T,orders,shot,assert})=>{
 const cdp=await page.context().newCDPSession(page);
 const wait=async(f,what)=>{try{await page.waitForFunction(f,null,{timeout:12000});}catch{await shot('stuck');throw Error('Never happened: '+what+' '+JSON.stringify([await orders(),await T(()=>[window.T.sent,window.T.orders,window.T.prefs.waitingEntries]),(await page.locator('body').innerText()).match(/[^\n]*(Nothing|could not|unavailable|locked)[^\n]*/g)]));}await page.waitForTimeout(400);};
 const button=(type,extra={})=>page.evaluate(([type,extra])=>{const c=window.chart(),m=c.tradingManager,b=m.buttons.find(b=>b.action.type===type&&Object.entries(extra).every(([k,v])=>String(b.action[k]).includes(v))),box=[...document.querySelectorAll('[data-live-workspace] canvas')].map(e=>e.getBoundingClientRect()).find(r=>r.width>250&&r.height>150);return b&&{x:box.x+b.x+(b.width??b.size)/2,y:box.y+b.y+b.size/2,top:box.y};},[type,extra]);
 const yOf=price=>page.evaluate(price=>{const c=window.chart(),box=[...document.querySelectorAll('[data-live-workspace] canvas')].map(e=>e.getBoundingClientRect()).find(r=>r.width>250&&r.height>150),v=c.viewport?.getState?.()??c.getViewport?.()??c.viewportManager?.getState?.();const {chartRect,priceRange}=v;return box.y+chartRect.y+chartRect.height*(1-(price-priceRange.min)/(priceRange.max-priceRange.min));},price);
 const drag=async(from,toY)=>{const p=(x,y)=>[{x,y,id:1}];await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:p(from.x,from.y)});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:p(from.x,from.y+(toY-from.y)*i/8)});await page.waitForTimeout(25);}await shot('dragging');await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(500);};
 const place=async(type,price,side)=>{await page.getByLabel('Order type').selectOption(type);await page.getByLabel('Order price').fill(String(price));await page.getByRole('button',{name:new RegExp('^'+side+' 2')}).click();};
 const waiting=()=>T(()=>window.T.orders.filter(o=>/^rrp-en/.test(o.customTag??'')).length);
 const find=async(type)=>(await orders()).find(o=>o[0]===type);
 await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))if(getComputedStyle(e).overflowY==='auto')e.scrollTop=0;});
 // Ordinary orders on this device never show a text about background work.
 await page.evaluate(()=>{const seen=window.seenTexts=new Set(),look=()=>{for(const m of document.body.innerText.matchAll(/Working…|Another device[^\n]*|[^\n]*awaiting release[^\n]*|[^\n]*has not confirmed[^\n]*|Waiting for TopstepX[^\n]*|Waiting for the provider[^\n]*/g))seen.add(m[0]);};new MutationObserver(look).observe(document.body,{subtree:true,childList:true,characterData:true});});
 // 1. A buy limit with the ticket's SL of 40 ticks and no TP.
 await place('limit',3639,'BUY');await wait(()=>window.chart().getOrders().length===2,'buy limit with a planned SL');
 assert.deepEqual(await orders(),[['limit',3639,2,['takeProfit'],true],['SL',3635,2,[],true]]);
 // 2. A sell stop at the same time.
 await place('stop_market',3637,'SELL');await wait(()=>window.chart().getOrders().length===4,'sell stop beside it');
 await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))e.scrollTop=0;});await page.waitForTimeout(500);await shot('two-waiting');
 // 3. Drag a TP out of the buy limit.
 const id=await T(()=>String(window.T.orders[0].id));
 await drag(await button('addOrderStop',{which:'takeProfit',orderId:id}),await yOf(3646));
 await wait(()=>window.T.prefs.waitingEntries.some(p=>p.target?.price>3644),'planned TP saved');await shot('tp-dragged');
 assert.equal(await T(()=>window.T.sent.length),2,'a planned line sends nothing');
 const tp=(await orders()).find(o=>o[0]==='TP');assert.ok(Math.abs(tp[1]-3646)<=.3,String(tp));
 // 4. It fills: SL 40 ticks from the fill, TP at the dragged price.
 await T(()=>window.T.fill(0));await wait(()=>window.T.position&&window.T.prefs.waitingEntries.length===1&&window.T.prefs.waitingEntries[0].seen==='against','lines set after the fill');
 const native=await T(()=>window.T.orders.filter(o=>!o.customTag).map(o=>o.stopPrice??o.limitPrice));assert.deepEqual(native,[3635,tp[1]]);
 await page.waitForTimeout(600);await shot('filled');assert.equal(await waiting(),1);
 // 5. Stopped out: the sell stop stays.
 await T(()=>window.T.stopOut());await wait(()=>window.T.prefs.waitingEntries[0]?.seen===null&&window.chart().getPositions().length===0,'closed');await page.waitForTimeout(400);await shot('after-close');
 assert.equal(await waiting(),1);
 // 6. The X cancels it with its plan.
 const x=await button('cancelOrder',{orderId:':order:'});await page.touchscreen.tap(x.x,x.y);await wait(()=>window.T.orders.length===0&&window.T.prefs.waitingEntries.length===0,'cancelled');assert.deepEqual(await orders(),[]);
 // 6b. A buy limit dragged above the price waits there as a buy stop, with its plan.
 await place('limit',3639,'BUY');await wait(()=>window.T.prefs.waitingEntries[0]?.orderId,'buy limit to drag');
 await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))e.scrollTop=0;});await page.waitForTimeout(500);
 {const mid=await page.evaluate(()=>{const r=[...document.querySelectorAll('[data-live-workspace] canvas')].map(e=>e.getBoundingClientRect()).find(r=>r.width>250&&r.height>150);return r.x+r.width*.45;});
  await drag({x:mid,y:await yOf(3639)},await yOf(3646));}
 await wait(()=>window.T.orders.length===1&&window.T.orders[0].type===4&&window.T.orders[0].stopPrice>=3645.5&&window.T.prefs.waitingEntries.length===1&&window.T.prefs.waitingEntries[0].type==='stop'&&window.T.prefs.waitingEntries[0].orderId===window.T.orders[0].id,'buy stop where the limit was dropped');
 await page.waitForTimeout(500);await shot('limit-became-stop');
 {const x=await button('cancelOrder',{orderId:':order:'});await page.touchscreen.tap(x.x,x.y);await wait(()=>window.T.orders.length===0&&window.T.prefs.waitingEntries.length===0,'cancelled again');}
 // 6c. Join: a limit at the bid or ask with the ticket's SL, no price to type.
 //     Then the same against the position: its TP line at the ask.
 {
  const top=()=>page.evaluate(()=>{for(const e of document.querySelectorAll('*'))e.scrollTop=0;}),mark=await T(()=>window.T.mark),r=v=>Number(v.toFixed(1));
  await page.getByLabel('Order type').selectOption('join');assert.equal(await page.getByLabel('Order price').count(),0);
  await page.getByRole('button',{name:/^BUY 2 @ BID/}).click();await wait(()=>window.T.prefs.waitingEntries[0]?.orderId&&window.chart().getOrders().length===2,'joined the bid');
  const sent=await T(()=>window.T.sent.filter(s=>s[0]==='Order/place').at(-1)[1]);assert.deepEqual([sent.type,sent.limitPrice,sent.stopPrice],[6,null,null]);
  assert.deepEqual((await orders()).map(o=>[o[0],r(o[1]),o[2]]),[['limit',r(mark-.2),2],['SL',r(mark-4.2),2]]);await top();await page.waitForTimeout(400);await shot('join-waiting');
  await T(()=>window.T.fill(0));await wait(()=>window.T.position?.size===2&&window.T.prefs.waitingEntries.length===0,'join filled');
  await page.getByRole('button',{name:/^SELL 2 @ ASK/}).click();await wait(()=>window.T.orders.some(o=>o.type===1&&Math.abs(o.limitPrice-window.T.mark-.2)<.01),'TP at the ask');
  assert.equal(await waiting(),0);assert.equal(await T(()=>window.T.position.size),2);await top();await page.waitForTimeout(400);await shot('join-exit');
  const x=await button('closePosition');await page.touchscreen.tap(x.x,x.y);await wait(()=>!window.T.position&&!window.T.orders.length,'closed after join');await page.evaluate(m=>{window.T.mark=m;},mark);await page.waitForTimeout(600);
 }
 // 7. In a position a limit against it is a TP line; one with it waits, and the
 //    X on the position takes that one along.
 await page.getByLabel('Order type').selectOption('market');await page.getByRole('button',{name:/^BUY 2/}).click();await wait(()=>window.T.position?.size===2&&window.T.orders.length===2&&window.T.orders[0].stopPrice===3635,'market entry');
 await place('limit',3648,'SELL');await wait(()=>window.T.orders.some(o=>o.limitPrice===3648),'TP line');assert.equal(await waiting(),0);
 await place('limit',3640,'BUY');await wait(()=>window.T.prefs.waitingEntries[0]?.orderId,'order that adds');await page.evaluate(()=>{for(const e of document.querySelectorAll('*'))e.scrollTop=0;});await page.waitForTimeout(700);await shot('adding');
 const close=await button('closePosition');await page.touchscreen.tap(close.x,close.y);await wait(()=>!window.T.position&&window.T.orders.length===0&&window.T.prefs.waitingEntries.length===0,'closed with its waiting order');
 // 7b. Buy and Sell stay lit while an order is handled, and a tap waits its turn.
 {
  await page.getByLabel('Order type').selectOption('market');await page.waitForTimeout(1500);
  const tapOn=side=>page.evaluate(side=>[...document.querySelectorAll('button')].find(b=>new RegExp('^'+side+' 2').test(b.innerText)).click(),side),places=()=>T(()=>window.T.sent.filter(s=>s[0]==='Order/place').length);
  await page.evaluate(()=>{window.dimmed=[];window.dimWatch=setInterval(()=>{for(const b of document.querySelectorAll('button'))if(/^(BUY|SELL) 2/.test(b.innerText)&&(b.disabled||/opacity-40( |$)/.test(b.className.replace(/disabled:\S+/g,''))))window.dimmed.push(b.innerText);},16);});
  let n=await places();const q0=performance.now();
  // An accidental double tap is one order. A Sell right behind it closes.
  await tapOn('BUY');await page.waitForTimeout(120);await tapOn('BUY');await page.waitForTimeout(150);await tapOn('SELL');
  await wait(()=>window.T.position?.size===2,'bought once');
  await wait(()=>!window.T.position,'the waiting Sell closed it');console.log('Buy, then a waiting Sell: '+Math.round(performance.now()-q0)+' ms');
  await page.waitForTimeout(800);assert.equal(await places()-n,1,'one Buy, and a close that is no new order');
  // A second Buy later than half a second adds.
  await tapOn('BUY');await page.waitForTimeout(620);await tapOn('BUY');await wait(()=>window.T.position?.size===4,'second Buy added');
  await page.waitForTimeout(800);await tapOn('SELL');await wait(()=>window.T.position?.size===2,'reduced');await page.waitForTimeout(800);await tapOn('SELL');await wait(()=>!window.T.position,'flat again');await page.waitForTimeout(1200);
  assert.deepEqual(await page.evaluate(()=>window.dimmed),[],'the buttons never grey out for routine work');await page.evaluate(()=>clearInterval(window.dimWatch));
  // The Buy is refused: the Sell behind it must not open a short.
  n=await places();await T(()=>{window.T.refuse=true;});await tapOn('BUY');await page.waitForTimeout(150);await tapOn('SELL');
  await page.getByText(/refused the order.*Sell 2 was not sent because of this/).first().waitFor({timeout:8000});await page.waitForTimeout(800);await shot('second-tap-dropped');
  assert.equal(await places()-n,1);assert.equal(await T(()=>window.T.position),null);
  // Not ready in time: the tap expires, whatever becomes of the first order.
  n=await places();await T(()=>{window.T.slowPlace=4200;});await tapOn('BUY');await page.waitForTimeout(150);await tapOn('SELL');
  await page.getByText(/Sell 2 was not sent: RR was still busy/).first().waitFor({timeout:8000});await shot('tap-expired');await T(()=>{window.T.slowPlace=0;});
  await wait(()=>window.T.position?.size===2&&window.T.orders.length===2,'the first order arrived');await page.waitForTimeout(1500);assert.equal(await places()-n,1);
  await tapOn('SELL');await wait(()=>!window.T.position,'closed at the end');await page.waitForTimeout(1500);
 }
 // 8. The Practice tests for the phone, one of them run through the panel.
 await page.getByRole('button',{name:/Independent order tests/}).click();
 await page.getByLabel(/^16\./).uncheck();await page.getByLabel(/^9\./).check();
 await page.getByLabel(/TopstepX is set to/).check();await page.getByRole('button',{name:/Independent order tests/}).evaluate(e=>e.scrollIntoView({block:'start'}));await page.waitForTimeout(300);await shot('tests');
 await page.getByRole('button',{name:'Run selected tests'}).click();
 for(let i=0;i<2;i++){await page.waitForFunction(()=>window.T.orders.some(o=>/^rrp-en/.test(o.customTag??'')),null,{timeout:20000});await page.waitForTimeout(1200);await T(()=>window.T.fill(0));if(!i)await page.waitForFunction(()=>!window.T.orders.some(o=>/^rrp-en/.test(o.customTag??''))&&window.T.position?.type===1,null,{timeout:10000});await page.waitForTimeout(500);}
 await page.getByText(/All tests answered/).waitFor({timeout:40000});await page.getByText(/Works as intended/).evaluate(e=>e.scrollIntoView({block:'center'}));await page.waitForTimeout(300);await shot('tests-result');
 assert.deepEqual(await T(()=>[window.T.orders.length,window.T.position]),[0,null]);
 assert.deepEqual(await T(()=>[...window.seenTexts]),[],'no text for routine work');
};
