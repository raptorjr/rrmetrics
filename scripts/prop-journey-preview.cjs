// Prop journey dialog, journey list and Combine rules card in Chromium, with made-up data and no network.
const assert=require('node:assert/strict');
const {mkdtemp,rm,mkdir}=require('node:fs/promises');
const {existsSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const webpack=require('webpack');
const {chromium}=require('playwright');
const sizes=(price,activation)=>[['50k','50K',50000,3000,2000,5,1000],['100k','100K',100000,6000,3000,10,2000],['150k','150K',150000,9000,4500,15,3000]].map(([key,label,startingBalance,profitTarget,maxLossLimit,maxMinis,dailyLossLimit],i)=>({key,label,startingBalance,profitTarget,maxLossLimit,maxMinis,dailyLossLimit,fees:{price:price[i],reset:price[i],activation}}));
const rules=(product,price,activation)=>({format:1,firm:'Topstep',product,checkedOn:'2026-12-29',sourceUrl:null,mllType:'trailing_eod',consistencyPercent:55,minTradingDays:2,microsPerMini:10,timeZone:'America/Chicago',lastEntryTime:'15:08',closeTime:'15:10',priceModel:'monthly',resetsAllowed:true,sizes:sizes(price,activation)});
const ruleSets=[{id:'topstep-standard',version:1,builtIn:true,name:'Topstep Standard',rules:rules('Trading Combine, Standard',[49,99,199],149)},
 {id:'topstep-no-activation-fee',version:1,builtIn:true,name:'Topstep No activation fee',rules:rules('Trading Combine, No activation fee',[85,129,199],0)}];
async function run(){
 const output=await mkdtemp(path.join(tmpdir(),'rr-prop-preview-')),pictures=process.env.RR_PROP_SCREENSHOTS;
 if(pictures)await mkdir(pictures,{recursive:true});
 let browser;
 try{
  const config=require('../webpack.config');
  await new Promise((resolve,reject)=>webpack({...config,entry:{preview:'./scripts/prop-journey-preview.fixture.jsx'},output:{...config.output,path:output},optimization:{minimize:false}},(error,stats)=>error||stats.hasErrors()?reject(error||Error(stats.toString('errors-only'))):resolve()));
  browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
  for(const [name,viewport] of [['desktop',{width:1100,height:900}],['mobile',{width:390,height:844}]]){
   const context=await browser.newContext({viewport,locale:'en-US',serviceWorkers:'block',deviceScaleFactor:2}),page=await context.newPage(),errors=[],posts=[];
   page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
   const state={journeys:[]};
   const journey=(over={})=>({id:'j1',name:'Topstep 50K',rules:ruleSets[0].rules,size:ruleSets[0].rules.sizes[0],fees:{price:49,reset:49,activation:149},budget:1000,budgetLeft:951,feesPaid:49,payoutsReceived:0,net:-49,canReset:false,over:false,ledger:[{id:1,kind:'subscription',amount:-49,note:'Combine 1, first month',accountId:'a1'}],
    accounts:[{accountId:'a1',stage:'combine',attempt:1,status:'active',tradingDays:3,tradeCount:5,winningTradeCount:3,decisiveTradeCount:5}],...over});
   await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin!=='http://preview.test'){errors.push('Unexpected network request: '+url.origin+p);return route.abort();}
    if(p==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html data-theme="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/preview.css"><div id="root"></div><script src="/previewBundle.js"></script>'});
    if(['/preview.css','/previewBundle.js'].includes(p))return route.fulfill({path:path.join(output,p.slice(1))});
    if(p.startsWith('/assets/')){const file=['public','client/public','client'].map(d=>d+p).find(existsSync);return file?route.fulfill({path:file}):route.fulfill({status:404,body:''});}
    const body=request.method()==='POST'?request.postDataJSON():null;
    if(body)posts.push([p,body]);
    if(p==='/api/prop/rule-sets'&&request.method()==='POST'){const created={id:'own-1',version:1,builtIn:false,name:body.name,rules:body.rules};state.own=[created];return route.fulfill({status:201,json:{ruleSet:created}});}
    if(p==='/api/prop/rule-sets')return route.fulfill({json:{ruleSets:[...ruleSets,...(state.own??[])]}});
    if(p==='/api/prop/journeys'&&request.method()==='GET')return route.fulfill({json:{journeys:state.journeys}});
    if(request.method()==='DELETE'&&p==='/api/prop/journeys/j1'){posts.push([p,'DELETE']);state.journeys=[];return route.fulfill({json:{deleted:true,accounts:3}});}
    if(p==='/api/prop/journeys'){state.journeys=[journey({name:body.name})];return route.fulfill({status:201,json:{journey:state.journeys[0],session:{id:'s1',name:body.name+' · Combine 1'}}});}
    if(p.endsWith('/reset')){state.journeys=[journey({canReset:false,budgetLeft:902,accounts:[{accountId:'a1',stage:'combine',attempt:1,status:'failed',tradingDays:4},{accountId:'a2',stage:'combine',attempt:2,status:'active',tradingDays:0}]})];return route.fulfill({status:201,json:{journey:state.journeys[0],session:{id:'s2',name:'Topstep 50K · Combine 2'}}});}
    if(p.endsWith('/xfa')){state.journeys=[journey({xfaPending:false,canStartXfa:false,accounts:[{accountId:'a1',stage:'combine',attempt:1,status:'passed'},{accountId:'x1',stage:'xfa',attempt:1,status:'active',payoutPath:body.payoutPath}]})];return route.fulfill({status:201,json:{journey:state.journeys[0],session:{id:'x1',name:'Topstep 50K · XFA 1'}}});}
    if(p.endsWith('/back2funded')){state.journeys=[{...state.journeys[0],accounts:[...state.journeys[0].accounts.map(a=>a.accountId===body.accountId?{...a,back2Funded:null}:a),{accountId:'x2',stage:'xfa',attempt:2,rootAttempt:1,reactivation:1,parentAccountId:body.accountId,status:'active',payoutPath:'consistency',tradingDays:0}]}];return route.fulfill({status:201,json:{journey:state.journeys[0],session:{id:'x2',name:'Topstep 50K · XFA 1 · Back2Funded 1'}}});}
    if(p.endsWith('/close-xfa')){state.journeys=[{...state.journeys[0],accounts:state.journeys[0].accounts.map(a=>a.accountId===body.accountId?{...a,status:'closed'}:a)}];return route.fulfill({json:{journey:state.journeys[0]}});}
    if(p.endsWith('/deposit')){state.journeys=[{...state.journeys[0],budgetLeft:state.journeys[0].budgetLeft+body.amount}];return route.fulfill({json:{journey:state.journeys[0]}});}
    return route.fulfill({status:404,json:{error:'Not found'}});
   });
   const shot=async n=>{if(pictures)await page.screenshot({path:path.join(pictures,name+'-'+n+'.png'),fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' '+n+' fits the width');};
   await page.goto('http://preview.test/');
   const dialog=page.getByRole('dialog');
   // The name and fees are filled in after the rule sets load: wait for them.
   await dialog.getByRole('button',{name:'Buy Combine · $49'}).waitFor();
   for(let i=0;i<100&&await dialog.getByLabel('Journey name').inputValue()!=='Topstep 50K';i++)await page.waitForTimeout(100);
   assert.equal(await dialog.getByLabel('Journey name').inputValue(),'Topstep 50K');
   assert.equal(await dialog.getByLabel('Monthly price ($)').inputValue(),'49');
   await shot('1-dialog');
   // Own rules: copy the Standard path, change it, and see it offered as a choice.
   await dialog.getByRole('button',{name:'Copy and change…'}).click();
   const editor=page.getByRole('dialog').getByRole('form',{name:'Edit rules'});
   await editor.getByLabel('Rule set name').fill('My rules');
   await editor.getByLabel(/^Consistency Target/).fill('50');
   const firstSize=editor.getByRole('group').first();
   await editor.getByLabel('Profit Target ($)').first().fill('');
   await editor.getByRole('button',{name:'Save rules'}).click();
   await editor.getByText('50K: Profit Target is missing.').waitFor();
   await editor.getByLabel('Profit Target ($)').first().fill('3500');
   await shot('1c-rule-editor');
   await editor.getByRole('button',{name:'Save rules'}).click();
   await dialog.getByRole('radio',{name:/^My rules/}).waitFor();
   assert.equal(await dialog.getByRole('radio',{name:/^My rules/}).getAttribute('aria-checked'),'true');
   const saved=posts.find(([p])=>p==='/api/prop/rule-sets')[1];
   assert.equal(saved.name,'My rules');assert.equal(saved.rules.consistencyPercent,50);assert.equal(saved.rules.sizes[0].profitTarget,3500);assert.equal(saved.rules.sizes[1].profitTarget,6000);
   await dialog.getByRole('button',{name:'Edit rules…'}).waitFor();
   void firstSize;
   await dialog.getByRole('radio',{name:/^Standard/}).click();
   // Payment path and size as on Topstep's comparison page.
   const paths=dialog.getByRole('radiogroup',{name:'Payment path'}),size=dialog.getByRole('radiogroup',{name:'Account size'});
   assert.equal(await paths.getByRole('radio',{name:/^Standard/}).getAttribute('aria-checked'),'true');
   await size.getByText('$99 /month').waitFor();await size.getByText('$199 /month').waitFor();
   await dialog.getByLabel('Combine rules').getByText('5 mini / 50 micro').waitFor();
   await paths.getByRole('radio',{name:/^No activation fee/}).click();
   await size.getByText('$85 /month').waitFor();
   // The fees follow the chosen path just after the prices do.
   for(let i=0;i<40&&await dialog.getByLabel('XFA activation ($)').inputValue()!=='0';i++)await page.waitForTimeout(50);
   assert.equal(await dialog.getByLabel('XFA activation ($)').inputValue(),'0');
   await size.getByRole('radio',{name:'100K',exact:true}).click();
   await dialog.getByRole('button',{name:'Buy Combine · $129'}).waitFor();
   await dialog.getByLabel('Combine rules').getByText('10 mini / 100 micro').waitFor();
   await shot('1b-no-activation-fee');
   await dialog.getByLabel('Monthly price ($)').fill('');
   await dialog.getByText('Enter every fee').waitFor();
   assert.equal(await dialog.getByRole('button',{name:'Start journey'}).isDisabled(),true);
   await paths.getByRole('radio',{name:/^Standard/}).click();
   await size.getByRole('radio',{name:'50K',exact:true}).click();
   await dialog.getByRole('button',{name:'Buy Combine · $49'}).waitFor();
   await dialog.getByLabel('Budget ($)').fill('40');
   await dialog.getByText('does not cover the first Combine').waitFor();
   await dialog.getByLabel('Budget ($)').fill('500');
   await dialog.getByLabel(/Daily Loss Limit/).check();
   await dialog.getByRole('button',{name:'Buy Combine · $49'}).click();
   await page.locator('[data-created]').getByText('Topstep 50K · Combine 1').waitFor();
   const sent=posts.find(([p])=>p==='/api/prop/journeys')[1];
   assert.deepEqual(sent,{name:'Topstep 50K',ruleSet:{id:'topstep-standard',version:1},sizeKey:'50k',budget:500,dailyLossLimit:true,fees:{price:49,reset:49,activation:149},
    practice:{developmentTest:false,mask:{version:1,hideDates:true,shiftPrices:true},requiredMarkets:['MNQ']}});
   const list=page.getByRole('table',{name:'Virtual accounts'});
   await list.getByText('$951').waitFor();
   await list.getByText('Prop journey · Topstep Standard · 50K').waitFor();
   await list.getByText('Combine 1 · day 3').waitFor();
   await list.getByText('Active · 3 trading days').waitFor();
   // Rules card: closed -300 today, long 3 MNQ from 19950 at 20000 (+300 open).
   const card=page.locator('[data-rules]');
   await card.getByText('Maximum Loss Limit').waitFor();
   for(const text of ['Combine 2','$53,700','closed $53,400','$50,000','$3,700 away','$300 left','raised to $4,000','$2,200','3 of 2 min','0.3 of 5','limit -$1,000'])await card.getByText(text,{exact:false}).first().waitFor();
   await shot('2-list-and-card');
   // Reset after a failure and add money.
   state.journeys=[journey({canReset:true,accounts:[{accountId:'a1',stage:'combine',attempt:1,status:'failed'}]})];
   await page.evaluate(()=>{});await page.reload();await page.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
   await list.getByRole('button',{name:'Reset · $49'}).click();
   await page.locator('[data-created]').getByText('Combine 2').waitFor();
   await list.getByText('$902').waitFor();
   await list.getByText('Failed after 4 trading days · Maximum Loss Limit').waitFor();
   // Scroll first: the menu closes when its row scrolls, as it should for a person.
   const openMenu=async name=>{const b=list.getByRole('button',{name});await b.scrollIntoViewIfNeeded();await page.waitForTimeout(150);await b.click();};
   const journeyMenu=async item=>{await openMenu('Actions for Topstep 50K');await page.getByRole('group',{name:'Journey actions'}).getByRole('button',{name:item}).click();};
   await journeyMenu('Add money');
   await page.getByRole('dialog').getByLabel('Amount ($)').fill('100');
   await page.getByRole('dialog').getByRole('button',{name:'Add',exact:true}).click();
   await list.getByText('$1,002').waitFor();
   assert.deepEqual(posts.at(-1),['/api/prop/journeys/j1/deposit',{amount:100}]);
   await journeyMenu('Summary');
   const summary=page.getByRole('dialog');
   await summary.getByText('Pass rate').waitFor();await summary.getByText('Combine 1, first month').waitFor();
   await summary.getByRole('region',{name:'Combines'}).getByText('0 passed · 1 failed').waitFor();
   await shot('3b-summary');
   await summary.getByRole('button',{name:'Close'}).click();
   await shot('3-after-reset');
   // XFA card: history of four winning days; today -300 closed. Standard needs five.
   const xfa=page.locator('[data-xfa]');
   for(const text of ['XFA 1','$2,000','$0','0 of 5','4 of 5','$150+'])await xfa.getByText(text,{exact:false}).first().waitFor();
   assert.equal(await xfa.getByRole('button',{name:'Request payout'}).count(),0,'not ready yet');
   // A passed Combine: start the XFA with the Consistency path.
   state.journeys=[journey({xfaPending:true,canStartXfa:true,options:{dailyLossLimit:false},rules:{...ruleSets[0].rules,xfa:{payoutMinimum:125,profitSplit:90,payoutPercent:50,standard:{winningDays:5,minDayProfit:150},consistency:{tradingDays:3,bestDayPercent:40}}},
    size:{...ruleSets[0].rules.sizes[0],xfa:{scaling:[{from:0,minis:2}],payoutCaps:{standard:2000,standardWithDll:4000,consistency:3000,consistencyWithDll:6000}}},accounts:[{accountId:'a1',stage:'combine',attempt:1,status:'passed'}]})];
   await page.reload();await page.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
   await list.getByRole('button',{name:'Start XFA · $149'}).click();
   const start=page.getByRole('dialog');
   await start.getByText('Up to $3,000 per payout').waitFor();
   await start.getByRole('radio',{name:/^Consistency/}).click();
   await shot('4-start-xfa');
   await start.getByRole('button',{name:'Activate · $149'}).click();
   await page.locator('[data-created]').getByText('XFA 1').waitFor();
   assert.deepEqual(posts.at(-1),['/api/prop/journeys/j1/xfa',{payoutPath:'consistency'}]);
   await list.getByText('XFA 1 · Consistency').waitFor();
   // Close the XFA by hand, after a confirmation.
   await openMenu(/^Actions for XFA 1/);
   await page.getByRole('group',{name:'Actions'}).getByRole('button',{name:'Close XFA'}).click();
   await page.getByRole('dialog').getByRole('button',{name:'Close XFA'}).click();
   await list.getByText(/^Closed after/).waitFor();
   assert.deepEqual(posts.at(-1),['/api/prop/journeys/j1/close-xfa',{accountId:'x1'}]);
   assert.equal(await list.getByRole('button',{name:/^Actions for XFA 1 · Consistency/}).count(),0,'no menu items left for a closed XFA');
   // A lost XFA without a payout offers Back2Funded.
   state.journeys=[{...state.journeys[0],accounts:state.journeys[0].accounts.map(a=>a.accountId==='x1'?{...a,status:'failed',back2Funded:{fee:599,ready:true,left:2}}:a)}];
   await page.evaluate(()=>window.dispatchEvent(new Event('prop-reload')));
   await list.getByRole('button',{name:'Back2Funded · $599'}).click();
   await page.getByRole('dialog').getByText('1 more after this one.',{exact:false}).waitFor();
   await page.getByRole('dialog').getByRole('button',{name:'Reactivate · $599'}).click();
   await list.getByText('XFA 1 · Back2Funded 1 · Consistency').waitFor();
   assert.deepEqual(posts.at(-1),['/api/prop/journeys/j1/back2funded',{accountId:'x1'}]);
   // Delete the whole journey from its menu, after a confirmation naming what goes.
   await journeyMenu('Delete journey');
   await page.getByRole('dialog').getByText(/This deletes the whole journey: \d+ Combines? and \d+ XFAs? with their trades/).waitFor();
   await shot('7-delete-journey');
   await page.getByRole('dialog').getByRole('button',{name:'Delete journey'}).click();
   await list.locator('[data-prop-journey]').waitFor({state:'detached'});
   assert.deepEqual(posts.at(-1),['/api/prop/journeys/j1','DELETE']);
   // Account switcher in the Virtual view (desktop only, like Virtual Trading).
   if(name==='desktop'){
   const selection=async()=>JSON.parse(await page.locator('[data-selection]').textContent());
   await page.getByRole('button',{name:/Select accounts · Virtual/}).click();
   const groups=page.locator('[data-account-group]');
   assert.deepEqual(await groups.evaluateAll(n=>n.map(e=>e.getAttribute('data-account-group'))),['journey','practice','backtests']);
   assert.equal(await page.getByRole('button',{name:'Combine 1',exact:true}).count(),0,'groups start collapsed');
   await shot('8-switcher');
   await page.getByRole('button',{name:'Expand Topstep 50K'}).click();
   await page.getByRole('button',{name:'Combine 1',exact:true}).click();
   assert.deepEqual((await selection()).selected.sort(),['replay::b1','replay::b2','replay::c2','replay::p1'],'from All: one Combine off, the journey as a whole off');
   await page.locator('[data-account-group="journey"]').getByRole('button',{name:/^Topstep 50K/}).click();
   assert.deepEqual((await selection()).selected.sort(),['replay::b1','replay::b2','replay::journey:j1','replay::p1'],'the journey replaces its Combines');
   await page.getByRole('button',{name:'Expand Practice account'}).click();
   await page.getByRole('button',{name:'Year 2',exact:true}).click();
   assert.equal((await selection()).period,'year:2');
   if(pictures)await page.locator('[data-account-group]').first().locator('xpath=..').screenshot({path:path.join(pictures,name+'-9-switcher-year.png')});
   await page.getByRole('button',{name:'Year 2',exact:true}).click();
   assert.equal((await selection()).period,'all');
   await page.locator('[data-account-group="backtests"]').getByRole('button',{name:/^Backtesting/}).click();
   assert.deepEqual((await selection()).selected.sort(),['replay::journey:j1','replay::p1']);
   await page.getByPlaceholder('Search accounts...').fill('Test 3');
   await page.getByRole('button',{name:'Test 3',exact:true}).waitFor();
   assert.equal(await groups.count(),1,'search opens matching groups only');
   await page.keyboard.press('Escape');
   }
   assert.deepEqual(errors,[]);
   console.log('PASS '+name);await context.close();
  }
 }finally{try{await browser?.close();}finally{await rm(output,{recursive:true,force:true});}}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
