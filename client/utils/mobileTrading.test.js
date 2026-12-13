const test=require('node:test'),assert=require('node:assert/strict');
const {mobileTradingView,initialTradingPage,mobileSections}=require('./mobileTrading');
test('phone starts in Live; desktop remains dashboard; explicit routes preserved',()=>{
 assert.equal(initialTradingPage('',mobileTradingView('',true)),'live');
 assert.equal(initialTradingPage('',mobileTradingView('',false)),'dashboard');
 assert.equal(initialTradingPage('?view=desktop',mobileTradingView('?view=desktop',true)),'dashboard');
 assert.equal(initialTradingPage('?view=mobile&tab=settings',true),'settings');
 assert.equal(initialTradingPage('?tv_code=fixture',true),'settings');
 assert.deepEqual(mobileSections,['trade','positions','history','stats']);
});