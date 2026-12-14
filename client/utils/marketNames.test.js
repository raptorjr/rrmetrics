const {test}=require('node:test');
const assert=require('node:assert/strict');
const {marketOptionLabel}=require('./marketNames');
test('notification market options show friendly names with exact delivery tickers',()=>{
 for(const [root,description] of [['MGC','Micro Gold'],['MNQ','Micro Nasdaq'],['MES','Micro S&P 500'],['GC','Gold'],['NQ','E-mini Nasdaq'],['ES','E-mini S&P 500']]){
  assert.equal(marketOptionLabel({contract_id:'CON.F.US.'+root+'.H27',name:root}),root+'H27 · '+description);
 }
 assert.notEqual(marketOptionLabel({contract_id:'CON.F.US.MGC.H27',name:'MGC'}),marketOptionLabel({contract_id:'CON.F.US.MGC.J27',name:'MGC'}));
});
test('unfamiliar instruments retain the delivery and existing provider name',()=>{
 assert.equal(marketOptionLabel({contract_id:'CON.F.US.ZZ.H27',name:'ZZH27'}),'ZZH27');
 assert.equal(marketOptionLabel({contract_id:'CON.F.US.ZZ.H27',name:'Provider instrument'}),'ZZH27 · Provider instrument');
});
