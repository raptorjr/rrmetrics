// The same real workspace and ticket on an XFA: its own size, the largest
// size, an opposite position in another XFA, and no splits.
module.exports=async({page,T,shot,assert})=>{
 const wait=async(f,what)=>{try{await page.waitForFunction(f,null,{timeout:12000});}catch{await shot('stuck');throw Error('Never happened: '+what+' '+JSON.stringify([await T(()=>[window.T.sent,window.T.orders,window.T.prefs]),(await page.locator('body').innerText()).slice(0,1500)]));}};
 const toast=()=>page.locator('[data-rr-ticket-toast]'),buy=n=>page.getByRole('button',{name:new RegExp('^BUY '+n+' ')}),sent=()=>T(()=>window.T.sent.length);
 assert.match(await page.locator('[data-rr-ticket-account]').innerText(),/XFA · \$50k Express/);
 // $1,700 at the last close is step two of a 50K XFA. Today's profit does not
 // raise it, and an own limit lowers it.
 const line=page.locator('[data-rr-ticket-account]'),says=t=>line.filter({hasText:t}).waitFor({timeout:15000});
 await says('Max today: 3 minis / 30 micros');
 await T(()=>{window.T.pnl=900;window.T.balance=2600;});await page.waitForTimeout(9000);await says('Max today: 3 minis / 30 micros');await shot('xfa-plan');
 await T(()=>{window.T.trading.maxMinis=.4;});await says('Your limit: 4 micros');
 // Practice was used with 10 contracts; an XFA starts at 1, at most 0.4 minis.
 await buy(1).waitFor();
 assert.equal(await page.getByRole('button',{name:'5',exact:true}).isDisabled(),true);
 await page.getByRole('button',{name:'3',exact:true}).click();await buy(3).waitFor();
 assert.equal(await page.getByText('Practice experiment').count(),0);assert.equal(await page.getByText('Close all',{exact:true}).count(),1);
 await shot('xfa-ticket');
 // Short GC in the other XFA stops a long MGC, and nothing is sent.
 await T(()=>{window.T.other='short';});await page.waitForTimeout(4500);
 await buy(3).click();await toast().filter({hasText:'You are short GC in $150k Express'}).waitFor();assert.equal(await sent(),0);await shot('xfa-opposite');
 await T(()=>{window.T.other='long';});await page.waitForTimeout(4500);
 await buy(3).click();await wait(()=>window.T.position?.size===3&&window.T.orders.length===2,'three contracts with SL and TP');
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
 assert.equal(await page.locator('[data-rr-ticket-account]').count(),0);
};
