const {test}=require('node:test');
const assert=require('node:assert/strict');
const {toDraft,fromDraft,blankSize}=require('./propRuleSetDraft');
const rules={format:1,firm:'Topstep',product:'Trading Combine, Standard',checkedOn:'2026-12-29',sourceUrl:'https://www.topstep.com/',mllType:'trailing_eod',consistencyPercent:55,minTradingDays:2,microsPerMini:10,
 timeZone:'America/Chicago',lastEntryTime:'15:08',closeTime:'15:10',priceModel:'monthly',resetsAllowed:true,
 sizes:[{xfa:{scaling:[{from:0,minis:2},{from:1500,minis:3},{from:2000,minis:5}],payoutCaps:{standard:2000,standardWithDll:4000,consistency:3000,consistencyWithDll:6000},back2FundedFee:599},key:'50k',label:'50K',startingBalance:50000,profitTarget:3000,maxLossLimit:2000,maxMinis:5,dailyLossLimit:1000,fees:{price:49,reset:49,activation:149}}],
 xfa:{payoutMinimum:125,profitSplit:90,payoutPercent:50,standard:{winningDays:5,minDayProfit:150},consistency:{tradingDays:3,bestDayPercent:40},maxActive:5,inactivityDays:30,back2FundedMax:2,back2FundedDllDiscount:50}};

test('a rule set survives the form unchanged',()=>{
 assert.deepEqual(fromDraft(toDraft(rules,'Mine')),{name:'Mine',rules});
});

test('the form names the fields that are wrong',()=>{
 const d=toDraft(rules,'');
 d.sizes[0].maxLossLimit='60000';d.consistencyPercent='abc';d.sizes[0].scaling='1500:3';d.closeTime='15:00';
 const {errors}=fromDraft(d);
 assert.deepEqual(errors,['Name is missing.','50K: Maximum Loss Limit must be below the starting balance.','50K: Scaling Plan must read like "0:2, 1500:3, 2000:5" (balance from : contracts), starting at 0 and rising.','The last entry time must be before the close time.','Consistency Target must be a whole number of at least 1.']);
});

test('optional rules can be left empty, new sizes get a key, and the XFA can be switched off',()=>{
 const d=toDraft(rules,'No frills');
 d.consistencyPercent='';d.sizes[0].dailyLossLimit='';d.hasXfa=false;
 d.sizes.push({...blankSize(2),label:'25K Pro',startingBalance:'25000',profitTarget:'1500',maxLossLimit:'1000',maxMinis:'2'});
 const out=fromDraft(d);
 assert.equal(out.rules.consistencyPercent,null);assert.equal(out.rules.sizes[0].dailyLossLimit,null);assert.equal(out.rules.xfa,undefined);
 assert.equal(out.rules.sizes[1].key,'25k-pro');assert.equal(out.rules.sizes[1].xfa,undefined);assert.deepEqual(out.rules.sizes[1].fees,{price:null,reset:null,activation:null});
});
