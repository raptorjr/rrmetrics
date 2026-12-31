// The same real workspace and ticket on an XFA: its own size, the largest
// size, an opposite position in another XFA, and no splits.
module.exports=async({page,T,shot,assert})=>{
 const wait=async(f,what)=>{try{await page.waitForFunction(f,null,{timeout:12000});}catch{await shot('stuck');throw Error('Never happened: '+what+' '+JSON.stringify([await T(()=>[window.T.sent,window.T.orders,window.T.prefs]),(await page.locator('body').innerText()).slice(0,1500)]));}};
 const toast=()=>page.locator('[data-rr-ticket-toast]'),buy=n=>page.getByRole('button',{name:new RegExp('^BUY '+n+' ')}),sent=()=>T(()=>window.T.sent.length);
 // The account list names the account; the ticket does not repeat it.
 const list=page.getByLabel('Provider account');assert.equal(await list.evaluate(e=>e.selectedOptions[0].textContent),'$50k Express (XFA)');
 assert.equal(await page.getByText('Max today').count(),0);
 // $1,700 at the last close is step two of a 50K XFA: 30 micros. The engine's
 // own ceiling of 20 per market is lower, so an own limit makes it visible.
 const ten=page.getByRole('button',{name:'10',exact:true});await buy(1).waitFor();assert.equal(await ten.isDisabled(),false);await shot('xfa-plan');
 await T(()=>{window.T.trading.maxMinis=.4;});await page.waitForFunction(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='10')?.disabled,null,{timeout:12000});
 // Practice was used with 10 contracts; an XFA starts at 1, at most 0.4 minis.
 await buy(1).waitFor();
 assert.equal(await page.getByRole('button',{name:'5',exact:true}).isDisabled(),true);
 await page.getByRole('button',{name:'3',exact:true}).click();await buy(3).waitFor();
 assert.equal(await page.getByText('Practice experiment').count(),0);assert.equal(await page.getByText('Close all',{exact:true}).count(),1);
 await shot('xfa-ticket');
 // Short GC in the other XFA stops a long MGC, and nothing is sent.
 await T(()=>{window.T.other='short';});await page.waitForTimeout(4500);
 await buy(3).click();await toast().filter({hasText:'You are short GC in $150k Express'}).waitFor();assert.equal(await sent(),0);await shot('xfa-opposite');
 // The same rule stops a Join. Without it, Join waits, fills with SL and TP,
 // and against the position it is the TP at the ask.
 const type=page.getByLabel('Order type');await type.selectOption('join');await page.waitForTimeout(6500);assert.equal(await toast().count(),0);
 await buy(3).click();await toast().filter({hasText:'You are short GC in $150k Express'}).waitFor();assert.equal(await sent(),0);
 await T(()=>{window.T.other='long';});await page.waitForTimeout(4500);
 await buy(3).click();await wait(()=>window.T.prefs.waitingEntries?.[0]?.orderId,'joined the bid');assert.deepEqual(await T(()=>{const o=window.T.sent[0];return [o[0],o[1].type,o[1].size,o[1].limitPrice];}),['Order/place',6,3,null]);
 await T(()=>window.T.fill(0));await wait(()=>window.T.position?.size===3&&window.T.orders.length===2&&!window.T.prefs.waitingEntries.length,'join filled');
 await page.getByRole('button',{name:/^SELL 3 @ ASK/}).click();await wait(()=>window.T.orders.some(o=>o.type===1&&Math.abs(o.limitPrice-window.T.mark-.2)<.01),'TP at the ask');assert.equal(await T(()=>window.T.position.size),3);await shot('xfa-join');
 await page.getByRole('button',{name:'Close position'}).first().click();await wait(()=>!window.T.position&&!window.T.orders.length,'closed after join');await type.selectOption('market');await page.waitForTimeout(1500);
 await buy(3).click();await wait(()=>window.T.position?.size===3&&window.T.orders.length===2,'three contracts with SL and TP');
 // Full screen keeps its room for the position; the account is not named there.
 await page.getByRole('button',{name:'Full screen chart',exact:true}).click();const info=page.locator('[data-rr-chart-info]').filter({hasText:'Long 3'});await info.waitFor({timeout:12000});
 assert.doesNotMatch(await info.innerText()+await info.getAttribute('aria-label'),/Express|XFA/);await shot('xfa-full');
 await page.getByRole('button',{name:'Exit full screen chart'}).click();await buy(3).waitFor();
 // Two more would be 0.5 minis.
 await page.waitForTimeout(1500);const before=await sent();
 await page.getByRole('button',{name:'2',exact:true}).click();
 await page.waitForTimeout(500);const add=buy(2);
 if(!await add.isDisabled())await add.click();
 await page.waitForTimeout(1500);assert.equal(await sent(),before,'over the largest size: nothing sent');assert.equal(await T(()=>window.T.position.size),3);await shot('xfa-over');
 // Out again, whatever the other account holds.
 await T(()=>{window.T.other='short';});await page.waitForTimeout(4500);
 await page.getByRole('button',{name:'Close position'}).first().click();await wait(()=>!window.T.position&&!window.T.orders.length,'closed');
 assert.deepEqual(await T(()=>window.T.prefs.live.MGC.quantity),10);assert.equal(await T(()=>window.T.prefs.liveAccounts[7].MGC.quantity),2);
 // Turned off: read-only at once, with a way to turn it on.
 await T(()=>{window.T.trading.enabled=false;});await page.getByRole('button',{name:'Turn on trading for this XFA'}).waitFor({timeout:12000});await shot('xfa-off');
};
