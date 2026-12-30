// The whole chart and Buy/Sell share the phone screen without scrolling.
module.exports=async({page,shot,assert})=>{
 // An iPhone 15/16 as a home screen app, less its status bar and home bar.
 await page.setViewportSize({width:393,height:759});await page.waitForTimeout(800);
 const root=page.locator('[data-live-workspace]'),panel=root.locator('[data-rr-order-panel]'),type=page.getByLabel('Order type');
 const fits=async name=>{
  await shot('fit-'+name);
  const at=await page.evaluate(()=>{const box=s=>document.querySelector(s).getBoundingClientRect(),buttons=[...document.querySelectorAll('[data-rr-order-panel] button')].filter(b=>/^(BUY|SELL) /.test(b.textContent.trim())).map(b=>b.getBoundingClientRect().bottom),area=box('.rr-mobile-scroll'),chart=box('.rr-mobile-chart');return {scroll:document.querySelector('.rr-mobile-scroll').scrollTop,chartTop:chart.top-area.top,buttons,end:area.bottom};});
  console.log(name,JSON.stringify(at));
  assert.equal(at.scroll,0);assert.ok(at.chartTop>=0);assert.equal(at.buttons.length,2);
  for(const bottom of at.buttons)assert.ok(bottom<=at.end,name+': Buy/Sell ends '+Math.round(bottom-at.end)+' px below the screen');
 };
 assert.equal(await panel.getByText('Order entry').count(),0,'The phone ticket has no title');
 await type.selectOption('market');await fits('market');
 await type.selectOption('join');assert.equal(await page.getByLabel('Order price').count(),0,'Join has no price');await panel.getByRole('button',{name:/^BUY \d+ @ BID/}).waitFor();await panel.getByRole('button',{name:/^SELL \d+ @ ASK/}).waitFor();await fits('join');
 await type.selectOption('limit');await fits('limit');
 // Close all: a full-size target that leaves the fields alone, also while armed.
 const close=panel.getByRole('button',{name:'Close all',exact:true}),a=await close.boundingBox(),field=await page.getByLabel('Order price').boundingBox();
 assert.ok(a.width>=44&&a.height>=36,'Close all is too small to tap: '+JSON.stringify(a));assert.ok(a.y+a.height<=field.y+1,'Close all covers the order price');
 await close.click();const armed=panel.getByRole('button',{name:'Tap again',exact:true});await armed.waitFor();await shot('fit-armed');
 const b=await armed.boundingBox(),label=await panel.getByText('Order price',{exact:true}).evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect().right;});
 assert.ok(b.y+b.height<=field.y+1&&b.x>=label,'The armed text covers the order price');
 await type.selectOption('market');
 await require('./phone-sections-steps.cjs')({page,shot,assert});
};
