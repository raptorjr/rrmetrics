const {test}=require('node:test');
const assert=require('node:assert/strict');
const {marketSymbol,familySymbol,learnMarketSymbol}=require('./marketSymbols');
const {friendlyContract}=require('./liveTradeHistory');
const {marketOptionLabel}=require('./marketNames');
const {marketDecimals}=require('./marketPriceFormat');
const {mirrorMarkets}=require('./liveMirrorView');
test("TopstepX's internal codes are shown as the common symbols",()=>{
 // Pairs from ProjectX's own example list of contracts.
 for(const [root,name] of [['EP','ES'],['ENQ','NQ'],['BP6','6B'],['CA6','6C'],['DA6','6A'],['EU6','6E'],['JY6','6J'],['MX6','6M'],['NE6','6N'],['SF6','6S'],['EEU','E7'],['GLE','LE'],['GMET','MET'],['GMCD','MCD'],['MES','MES'],['MGC','MGC'],['HE','HE'],['NEW','NEW']])
  assert.equal(marketSymbol(root),name);
 assert.equal(friendlyContract('CON.F.US.EP.H27'),'ESH27');assert.equal(familySymbol('CON.F.US.CLE'),'CL');
 assert.equal(marketDecimals('CON.F.US.EP.H27'),2);assert.equal(friendlyContract('unknown'),'unknown');
 for(const none of [null,undefined,'','constructor'])assert.equal(marketSymbol(none),none);
});
test("the provider's own contract name wins, but only for the same delivery month",()=>{
 learnMarketSymbol('CON.F.US.QQA.H27','QZZM7');assert.equal(marketSymbol('QQA'),'QQA');
 learnMarketSymbol('CON.F.US.QQA.H27','QZH7');assert.equal(marketSymbol('QQA'),'QZ');
 learnMarketSymbol('CON.F.US.EP.H27','EPH7');learnMarketSymbol('CON.F.US.EP.H27',null);assert.equal(marketSymbol('EP'),'ES');
});
test('every product on Topstep\'s list has a description',()=>{
 for(const root of 'ES MES NQ MNQ RTY M2K NKD MBT MET 6A 6B 6C 6E 6J 6S E7 M6E M6A 6M 6N M6B HE LE CL QM MCL NG QG MNG RB HO PL ZC ZW ZS ZM ZL YM MYM ZT ZF ZN TN ZB UB GC SI HG MGC SIL MHG'.split(' '))
  assert.match(marketOptionLabel({contract_id:'CON.F.US.'+root+'.H27',name:root+'H7'}),/^\S+H27 · [A-Z0-9]/,root);
 assert.equal(marketOptionLabel({contract_id:'CON.F.US.EP.H27',name:'ESH7'}),'ESH27 · E-mini S&P 500');
});
test('the market list before the charts are ready says ES, with the exact contract as key',()=>{
 const view={marketIds:['CON.F.US.EP.H27'],positions:[],orders:[],trades:[]};
 assert.deepEqual(mirrorMarkets(view),[{id:'CON.F.US.EP.H27',label:'ES · H27',root:'ES'}]);
});
