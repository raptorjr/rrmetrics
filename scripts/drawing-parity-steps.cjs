module.exports=async({page,shot})=>{
 const names=sel=>page.evaluate(sel=>[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length).map(e=>(e.dataset.role||e.dataset.action||'')+':'+(e.getAttribute('aria-label')||e.title||e.textContent).trim().slice(0,40)),sel);
 const out={};
 if(process.env.CHARTS){await page.locator('.tcw-toolbar button[aria-label^="Chart layout"]:visible').first().click();await page.waitForTimeout(400);out.layouts=await names('[role=menu] button,[role=dialog] button,[role=menuitemradio],.tcw-grid-layouts button');const c=page.getByRole('menuitemradio').nth(Number(process.env.CHARTS));if(await c.count())await c.click();await page.waitForTimeout(3000);out.count=await page.locator('.tcw-grid-cell').count();}
 out.toolbar=await names('.tcw-toolbar button');out.sidebar=await names('.tcw-sidebar button');
 out.status=await names('.tcw-statusbar button');
 out.classes=await page.evaluate(()=>[...new Set([...document.querySelectorAll('[class*="tcw-"]')].flatMap(e=>[...e.classList]).filter(c=>/^tcw-[a-z]+$/.test(c)))]);
 await shot('1-start');
 const box=await page.evaluate(()=>{const r=[...document.querySelectorAll('canvas')].map(e=>e.getBoundingClientRect()).find(r=>r.width>250&&r.height>150);return {x:r.x,y:r.y,width:r.width,height:r.height};});
 const mid={x:box.x+box.width*.4,y:box.y+box.height*.4};
 await page.evaluate(()=>{window.chart().setDrawingTool('horizontalLine');});await page.mouse.move(mid.x,mid.y);await page.mouse.click(mid.x,mid.y);await page.waitForTimeout(400);
 out.drawings=await page.evaluate(()=>window.chart().getDrawings().map(d=>d.type));
 await page.mouse.click(mid.x+60,mid.y);await page.waitForTimeout(400);
 out.selection=await names('.tcw-sel-toolbar button');
 out.size=await page.evaluate(()=>{const q=s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r&&[r.x,r.y,r.width,r.height].map(Math.round);};return {gap:[...document.querySelectorAll('.tcw-toolbar-spacer')].map(e=>Math.round(e.getBoundingClientRect().width)),tool:q('.tcw-sel-toolbar'),bar:q('.tcw-toolbar')};});
 await shot('2-selected');
 const grip=page.locator('.tcw-sel-grip:visible').first();
 if(await grip.count()&&await grip.isVisible()){const g=await grip.boundingBox(),b=await page.evaluate(()=>{const r=[...document.querySelectorAll('.tcw-toolbar-spacer')].map(e=>e.getBoundingClientRect()).find(r=>r.width);return r&&{x:r.x,y:r.y,w:r.width,h:r.height};});
  if(b){await page.mouse.move(g.x+3,g.y+8);await page.mouse.down();await page.mouse.move(b.x+20,out.size.bar[1]+out.size.bar[3]/2,{steps:8});await page.mouse.up();await page.waitForTimeout(400);}}
 out.docked=await page.locator('.tcw-sel-toolbar--docked').count();await shot('3-docked');
 const gear=page.locator('.tcw-sel-toolbar:visible [data-action="settings"]');
 if(await gear.count()){await gear.click();await page.waitForTimeout(500);await shot('4-settings');out.settings=await names('[role=dialog] button, [role=dialog] label, [role=dialog] [role=tab]');await page.getByRole('tab',{name:'Coordinates'}).click();await page.waitForTimeout(300);await shot('4b-coordinates');out.fields=await page.evaluate(()=>[...document.querySelectorAll('.tcw-draw-point input')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('aria-label').split(': ')[1]));out.text=await page.locator('body').innerText();await page.keyboard.press('Escape');await page.waitForTimeout(300);}
 const more=page.locator('.tcw-sel-toolbar:visible [data-action="more"]');
 if(await more.count()){await more.click();await page.waitForTimeout(400);await shot('5-more');out.more=await page.evaluate(()=>[...document.querySelectorAll('[role=menuitem],[role=menuitemcheckbox]')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim()));await page.keyboard.press('Escape');await page.waitForTimeout(300);}
 await page.keyboard.press('Escape');
 await page.mouse.click(mid.x,mid.y+120,{button:'right'});await page.waitForTimeout(400);out.menu=await page.evaluate(()=>[...document.querySelectorAll('[role=menuitem],[role=menuitemcheckbox]')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim()));await shot('6-menu');
 await page.keyboard.press('Escape');await page.waitForTimeout(300);
 // The range presets move the view.
 const bars=()=>page.evaluate(()=>{const v=window.chart().viewport?.getState?.()??window.chart().getViewport?.();return v&&v.barWidth;});
 const press=page.locator('.tcw-range-bar button:visible').filter({hasText:/^1D$/});await press.click();await page.waitForTimeout(400);out.width=await bars();
 return out;
};
