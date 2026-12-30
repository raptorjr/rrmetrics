const {test}=require('node:test');
const assert=require('node:assert/strict');
const {suggestSize,xfaMinis,dayStart,settleDayStart,sizeLimit,sizeText,accountLabel}=require('./topstepSizePlan');
test('the Scaling Plan steps, exact at each boundary and lowest below zero',()=>{
 const steps=(size,...b)=>b.map(x=>xfaMinis(size,x));
 assert.deepEqual(steps('50k',-1900,0,1499.99,1500,1999.99,2000,90000),[2,2,2,3,3,5,5]);
 assert.deepEqual(steps('100k',0,1500,2000,2999.99,3000,9000),[3,4,5,5,10,10]);
 assert.deepEqual(steps('150k',0,1500,2000,3000,4499.99,4500),[3,4,5,10,10,15]);
});
test("today's limit: a Combine is fixed, an XFA follows the last close, an own limit only lowers it",()=>{
 assert.deepEqual(sizeLimit({type:'evaluation',size:'100k'}),{minis:10,source:'combine',known:true});
 assert.deepEqual(sizeLimit({type:'xfa',size:'50k',start:1700}),{minis:3,source:'plan',known:true});
 assert.deepEqual(sizeLimit({type:'xfa',size:'50k',start:null}),{minis:2,source:'plan',known:false});
 assert.deepEqual(sizeLimit({type:'xfa',size:'50k',start:1700,own:1}),{minis:1,source:'own',known:true});
 assert.equal(sizeLimit({type:'xfa',size:'50k',start:1700,own:8}).minis,3);
 assert.deepEqual(sizeLimit({type:'xfa',size:null,own:8}),{minis:8,source:'own',known:true});
 assert.equal(sizeLimit({type:'xfa',size:null}),null);
});
const at=Date.parse('2026-12-29T19:00:00Z'),account={id:2,currencyCode:'USD',balance:1650};
const trade=(id,iso,profitAndLoss)=>({id,accountId:2,creationTimestamp:iso,profitAndLoss,fees:1,commissions:.5,voided:false});
const history=trades=>({accountId:2,error:null,truncated:false,trades,startAt:at-86400000,endAt:at,receivedAt:at});
test('the balance at the last close leaves out everything made or lost today, fees included',()=>{
 // 18:00 New York on the 28th starts the 29th: the first trade is yesterday's.
 const h=history([trade(1,'2026-12-28T20:00:00Z',500),trade(2,'2026-12-28T23:30:00Z',null),trade(3,'2026-12-29T15:00:00Z',203)]);
 assert.equal(dayStart(account,h,at,60000).balance,1450);
 assert.equal(dayStart(account,{...h,truncated:true},at,60000),null);assert.equal(dayStart(account,undefined,at,60000),null);assert.equal(dayStart(account,h,at+120000,60000),null);
});
test('a balance that runs ahead of the trades changes the limit only when a second read agrees',()=>{
 const day='2026-12-29',v=(balance,seen,d=day)=>({day:d,balance,seen});
 let s=settleDayStart(null,v(1450,1));assert.equal(s.balance,1450);
 s=settleDayStart(s,v(1650,2));assert.equal(s.balance,1450);s=settleDayStart(s,v(1650,2));assert.equal(s.balance,1450,'the same read twice');
 s=settleDayStart(s,v(1450,3));s=settleDayStart(s,v(1650,4));assert.equal(s.balance,1450,'in between it was back');
 s=settleDayStart(s,v(1650,5));assert.equal(s.balance,1650);assert.equal(settleDayStart(s,null),s);
 assert.equal(settleDayStart(s,v(2100,6,'2026-12-30')).balance,2100);
});
test('texts and size suggestions',()=>{
 assert.deepEqual([2,1,1.5,.4,.1].map(sizeText),['2 minis / 20 micros','1 mini / 10 micros','1.5 minis / 15 micros','4 micros','1 micro']);
 assert.deepEqual([suggestSize('50KTC-V2-1'),suggestSize('EXPRESS-V2-1','$150k Express'),suggestSize('EXPRESS-V2-150123'),suggestSize('250K'),suggestSize('$500K')],['50k','150k',null,null,null]);
});
test('the account list says type and size once',()=>{
 const l=(displayName,tradingType,accountSize,name='EXPRESS-V2-1')=>accountLabel({name,displayName,tradingType,accountSize});
 assert.equal(l('Main','xfa','50k'),'Main (XFA $50k)');assert.equal(l('$50k Express','xfa','50k'),'$50k Express (XFA)');
 assert.equal(l('Second','evaluation',null,'150KTC-V2-1'),'Second (Combine $150k)');assert.equal(l('Combine 100K','evaluation','100k'),'Combine 100K');
 assert.equal(l('Main','xfa',null),'Main (XFA)');assert.equal(l('Old 50k','xfa','150k'),'Old 50k (XFA $150k)');
 assert.equal(l('Practice',null,null,'PRAC-V2-1'),'Practice');assert.equal(accountLabel({name:'50KTC-1',tradingType:'evaluation'}),'50KTC-1 (Combine)');
});
