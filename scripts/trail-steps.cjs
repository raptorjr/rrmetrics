// Trail steps for trail-preview.cjs: long with three split SL lines, a line
// dragged while trailing, no move back, off when the position closes, the
// short side, and the removed buttons and chart menu entries.
module.exports=async({page,T,shot,assert,phone})=>{
 const cdp=phone?await page.context().newCDPSession(page):null;
 const state=()=>T(()=>({position:window.T.position,orders:window.T.orders.map(o=>[o.type,o.size,o.stopPrice??o.limitPrice,o.customTag]),sent:window.T.sent.length}));
 const wait=async(f,what,arg=null,timeout=15000)=>{try{await page.waitForFunction(f,arg,{timeout});}catch{await shot('stuck');throw Error('Never happened: '+what+' '+JSON.stringify(await state())+' '+((await page.locator('body').innerText()).match(/[^\n]*(Nothing|could not|unavailable|SL would)[^\n]*/g)??[]).join(' | '));}await page.waitForTimeout(300);};
 // SL lines as TopstepX has them: [price, contracts], best first.
 const stops=()=>T(()=>{const p=window.T.position;if(!p)return [];const exit=p.type===1?1:0,m=new Map();for(const o of window.T.orders)if(o.type===4&&o.side===exit){const own=/^rrp-in-/.test(o.customTag??'');m.set(o.stopPrice,(m.get(o.stopPrice)??0)+(own?o.size:0));}
  // The native SL covers what the inner lines do not.
  const native=window.T.orders.find(o=>o.type===4&&o.side===exit&&!o.customTag);const inner=window.T.orders.filter(o=>o.type===4&&o.side===exit&&/^rrp-in-/.test(o.customTag??'')).reduce((a,o)=>a+o.size,0);
  if(native)m.set(native.stopPrice,(m.get(native.stopPrice)??0)+p.size-inner);
  return [...m].sort((a,b)=>p.type===1?b[0]-a[0]:a[0]-b[0]);});
 // SL lines as the chart draws them.
 const chartStops=()=>T(()=>window.chart().getOrders().filter(o=>/SL|stop/i.test(o.label??o.type??'')).map(o=>[o.price,o.quantity]).sort((a,b)=>b[0]-a[0]));
 const r=v=>Number(v.toFixed(1));
 const trailButton=()=>page.getByRole('button',{name:/^Trail$/});
 const pressed=async()=>{const b=trailButton();if(!await b.count())return null;return (await b.getAttribute('aria-pressed'))==='true';};
 const setMark=async price=>{await T(`window.T.mark=${price}`);};
 const removedGone=async where=>{const text=await page.locator('body').innerText();assert.ok(!/Trailing stop…|Bracket order…/.test(text),where+': a removed button is still shown');};
 const top=()=>page.evaluate(()=>{for(const e of document.querySelectorAll('*'))if(getComputedStyle(e).overflowY==='auto')e.scrollTop=0;});
 const box=()=>page.evaluate(()=>{const r=[...document.querySelectorAll('[data-live-workspace] canvas')].map(e=>e.getBoundingClientRect()).find(r=>r.width>250&&r.height>150);return {x:r.x,y:r.y,width:r.width,height:r.height};});
 const yOf=price=>page.evaluate(price=>{const c=window.chart(),box=[...document.querySelectorAll('[data-live-workspace] canvas')].map(e=>e.getBoundingClientRect()).find(r=>r.width>250&&r.height>150),v=c.viewport?.getState?.()??c.getViewport?.()??c.viewportManager?.getState?.();const {chartRect,priceRange}=v;return box.y+chartRect.y+chartRect.height*(1-(price-priceRange.min)/(priceRange.max-priceRange.min));},price);
 const drag=async(x,fromY,toY)=>{
  if(phone){const p=(x,y)=>[{x,y,id:1}];await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:p(x,fromY)});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:p(x,fromY+(toY-fromY)*i/8)});await page.waitForTimeout(25);}await shot('dragging');await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  else{await page.mouse.move(x,fromY);await page.mouse.down();for(let i=1;i<=8;i++){await page.mouse.move(x,fromY+(toY-fromY)*i/8);await page.waitForTimeout(25);}await shot('dragging');await page.mouse.up();}
  await page.waitForTimeout(500);};
 // Opens the chart's own menu
 // and returns its entries.
 const chartMenu=async()=>{const b=await box(),x=b.x+b.width*.4,y=b.y+b.height*.35;
  // A phone's long press reaches the chart as the browser's contextmenu event.
  await page.mouse.click(x,y,{button:'right'});
  await page.waitForTimeout(500);
  return page.evaluate(()=>[...document.querySelectorAll('[role="menuitem"],[class*="menu"] button,[class*="menu-item"],[class*="context"] li,[class*="context"] button')].map(e=>e.innerText.trim()).filter(Boolean));};
 const closeMenu=async()=>{await page.keyboard.press('Escape');await page.waitForTimeout(300);};
 const enter=async side=>{await page.getByLabel('Order type').selectOption('market');await page.locator('button').filter({hasText:/^3$/}).first().click();await page.getByRole('button',{name:new RegExp('^'+side+' 3')}).click();
  await wait(side=>window.T.position?.size===3&&window.T.position.type===(side==='BUY'?1:2)&&window.T.orders.some(o=>o.type===4&&Math.abs(o.stopPrice-window.T.position.averagePrice)>3.9&&Math.abs(o.stopPrice-window.T.position.averagePrice)<4.1),side+' 3 with its SL',side);};
 // Two inner split SL lines of 1 contract each, as RR places them; with the
 // native SL that makes three lines of 1.
 const split=async(a,b)=>{await T(`(()=>{const T=window.T,p=T.position,exit=p.type===1?1:0;for(const [price,i] of [[${a},1],[${b},2]])T.orders.push({id:T.next++,accountId:7,contractId:p.contractId,symbolId:'F.US.MGC',creationTimestamp:new Date().toISOString(),updateTimestamp:new Date().toISOString(),status:1,type:4,side:exit,size:1,limitPrice:null,stopPrice:price,trailPrice:null,filledPrice:null,fillVolume:0,customTag:'rrp-in-preview'+i,parentOrderId:null,linkedOrderId:null});})()`);};

 await top();await shot('start');await removedGone('flat');
 const flatMenu=await chartMenu();await shot('menu-flat');await closeMenu();
 assert.ok(!flatMenu.some(t=>/Trailing stop|Bracket order/.test(t)),'flat chart menu: '+JSON.stringify(flatMenu));

 // 1. Long 3 at 3642.4, SL split into 3640.4, 3639.4 and 3638.4.
 await enter('BUY');
 assert.equal(await pressed(),false,'Trail starts off');await removedGone('long');
 await split(3640.4,3639.4);await T(()=>{window.T.live=true;});
 await wait(()=>window.chart().getOrders().filter(o=>/SL|stop/i.test(o.label??o.type??'')).length===3,'three SL lines on the chart');
 assert.deepEqual(await stops(),[[3640.4,1],[3639.4,1],[3638.4,1]]);
 await top();await page.waitForTimeout(400);await shot('long-split');
 const menu=await chartMenu();await shot('menu-position');await closeMenu();
 assert.ok(menu.some(t=>t==='Trail the stop-loss'),'chart menu has Trail: '+JSON.stringify(menu));
 assert.ok(!menu.some(t=>/Trailing stop|Bracket order/.test(t)),'removed entries in chart menu: '+JSON.stringify(menu));

 // 2. Trail on, market +1.0 (10 ticks): all three lines +1.0, gaps kept.
 await trailButton().click();await wait(()=>[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Trail'&&b.getAttribute('aria-pressed')==='true'),'Trail pressed');
 assert.equal(await pressed(),true);const sentBefore=(await state()).sent;
 await page.waitForTimeout(3000);assert.equal((await state()).sent,sentBefore,'nothing is sent before the market moves');
 await setMark(3643.4);
 await wait(()=>{const s=window.T.orders.filter(o=>o.type===4).map(o=>o.stopPrice).sort((a,b)=>b-a);return s.join()==='3641.4,3640.4,3639.4';},'all SL lines up 10 ticks');
 assert.deepEqual(await stops(),[[3641.4,1],[3640.4,1],[3639.4,1]]);
 await page.waitForTimeout(800);assert.deepEqual((await chartStops()).map(([p,q])=>[r(p),q]),[[3641.4,1],[3640.4,1],[3639.4,1]],'chart shows the moved lines');
 await top();await shot('long-trailed');

 // 3. Back down: nothing moves back.
 await setMark(3642.0);await page.waitForTimeout(7000);
 assert.deepEqual(await stops(),[[3641.4,1],[3640.4,1],[3639.4,1]],'never back');

 // 4. Drag the middle line down while Trail is on; it keeps trailing from there.
 {const b=await box();await drag(b.x+b.width*.45,await yOf(3640.4),await yOf(3637.5));}
 await wait(()=>window.T.orders.filter(o=>o.type===4).some(o=>o.stopPrice<3638.5),'dragged SL line',null,12000);
 const dragged=await stops();assert.equal(dragged.length,3,'still three lines: '+JSON.stringify(dragged));
 assert.equal(await pressed(),true,'Trail stays on after a drag');
 await top();await shot('dragged-while-trailing');
 // The market's best was 3643.4; +1.0 beyond it moves every line +1.0.
 await setMark(3644.4);
 const want=dragged.map(([p,q])=>[r(p+1),q]);
 await wait(want=>{const s=window.T.orders.filter(o=>o.type===4).map(o=>o.stopPrice).sort((a,b)=>b-a);return s.join()===want.map(w=>w[0]).join();},'every line +10 after the drag',want);
 assert.deepEqual(await stops(),want);await top();await shot('trailed-after-drag');

 // 5. The position closes: Trail goes off, and a new position starts off.
 await page.getByRole('button',{name:'Close position'}).click();
 await wait(()=>!window.T.position&&!window.T.orders.some(o=>/^rrp-in-/.test(o.customTag??'')),'closed, split lines gone');
 assert.equal(await pressed(),null,'no Trail button when flat');await top();await shot('closed');
 await T(()=>{window.T.live=false;window.T.mark=3642.4;});await page.waitForTimeout(3000);

 // 6. Short 3: SL above, Trail moves the lines down with the market.
 await enter('SELL');
 assert.equal(await pressed(),false,'Trail is off on a new position');
 await split(3644.4,3645.4);await T(()=>{window.T.live=true;});
 await wait(()=>window.chart().getOrders().filter(o=>/SL|stop/i.test(o.label??o.type??'')).length===3,'three short SL lines');
 assert.deepEqual(await stops(),[[3644.4,1],[3645.4,1],[3646.4,1]]);
 await trailButton().click();await wait(()=>[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Trail'&&b.getAttribute('aria-pressed')==='true'),'Trail pressed (short)');
 await setMark(3641.4);
 await wait(()=>{const s=window.T.orders.filter(o=>o.type===4).map(o=>o.stopPrice).sort((a,b)=>a-b);return s.join()==='3643.4,3644.4,3645.4';},'short SL lines down 10 ticks');
 await top();await shot('short-trailed');
 await setMark(3643.0);await page.waitForTimeout(7000);
 assert.deepEqual(await stops(),[[3643.4,1],[3644.4,1],[3645.4,1]],'short: never back');
 // Pressing Trail again turns it off; the lines stay.
 await trailButton().click();await wait(()=>[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==='Trail'&&b.getAttribute('aria-pressed')==='false'),'Trail off');
 await setMark(3640.0);await page.waitForTimeout(7000);
 assert.deepEqual(await stops(),[[3643.4,1],[3644.4,1],[3645.4,1]],'off: nothing moves');
 await page.getByRole('button',{name:'Close position'}).click();await wait(()=>!window.T.position,'short closed');
 await T(()=>{window.T.live=false;});
};
