const test=require('node:test'),assert=require('node:assert/strict');
const {mobileTradingView,initialTradingPage,mobileSections,mobileCameraSide}=require('./mobileTrading');
test('phone starts in Live; desktop remains dashboard; explicit routes preserved',()=>{
 assert.equal(initialTradingPage('',mobileTradingView('',true)),'live');
 assert.equal(initialTradingPage('',mobileTradingView('',false)),'dashboard');
 assert.equal(initialTradingPage('?view=desktop',mobileTradingView('?view=desktop',true)),'dashboard');
 assert.equal(initialTradingPage('?view=mobile&tab=settings',true),'settings');
 assert.equal(initialTradingPage('?tv_code=fixture',true),'settings');
 assert.deepEqual(mobileSections,['trade','positions','history','stats']);
});
test('only known iPhone landscape rotation relaxes the non-camera safe inset',()=>{
 const iphone={userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)'};
 for(const [legacyAngle,side] of [[90,'left'],[-90,'right'],[270,'right'],[0,null],[180,null],[undefined,null]]){
  assert.equal(mobileCameraSide({...iphone,legacyAngle}),side);
 }
 assert.equal(mobileCameraSide({...iphone,screenAngle:90,screenType:'landscape-primary'}),'left');
 assert.equal(mobileCameraSide({...iphone,screenAngle:270,screenType:'landscape-secondary'}),'right');
 assert.equal(mobileCameraSide({...iphone,screenAngle:90,screenType:'portrait-primary'}),null);
 assert.equal(mobileCameraSide({...iphone,legacyAngle:0,screenAngle:90,screenType:'landscape-primary'}),null);
 assert.equal(mobileCameraSide({userAgent:'Android',legacyAngle:90}),null);
});
test('notification destination selects Live while retaining automatic mobile/desktop presentation',()=>{
 const query='?tab=live';
 for(const narrow of [true,false]){assert.equal(mobileTradingView(query,narrow),narrow);assert.equal(initialTradingPage(query,mobileTradingView(query,narrow)),'live');}
});
