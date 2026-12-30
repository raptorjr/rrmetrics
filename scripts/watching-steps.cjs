// The Live screen tells the server which account it shows, only while visible.
module.exports=async({page,T,shot,assert})=>{
 const reports=()=>T(()=>window.T.watching.map(w=>w.accounts.join()));
 const show=v=>page.evaluate(v=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>v});document.dispatchEvent(new Event('visibilitychange'));},v);
 await page.waitForFunction(()=>window.T.watching.length>=2,null,{timeout:12000});
 const first=await T(()=>window.T.watching[0]);
 assert.equal(first.sourceId,'c1');assert.deepEqual(first.accounts,[7]);assert.equal(first.endpoint,'https://push.example/phone');assert.match(first.view,/^[a-f0-9-]{36}$/);
 // Account data arrives every few seconds; it must not cause extra reports.
 const before=(await reports()).length;await page.waitForTimeout(9000);const more=(await reports()).length-before;assert.ok(more>=1&&more<=3,'reports in 9 s: '+more);
 await show('hidden');await page.waitForTimeout(300);assert.equal((await reports()).at(-1),'');
 const hidden=(await reports()).length;await page.waitForTimeout(6000);assert.equal((await reports()).length,hidden);
 await show('visible');await page.waitForTimeout(500);assert.equal((await reports()).at(-1),'7');await shot('watching');
};
