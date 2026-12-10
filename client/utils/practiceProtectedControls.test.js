const {test}=require('node:test');
const assert=require('node:assert/strict');
const {protectedControlCandidate,protectedMarketAction,protectedCloseAvailable,protectedReviewKey}=require('./practiceProtectedControls');
const fixture=(quantity=1,direction='long')=>{
 const position={providerId:1,marketKey:'MGC',direction,quantity,entryPrice:3780};
 const row={providerId:2,marketKey:'MGC',direction:direction==='long'?'short':'long',quantity,providerStatus:1,fillVolume:0};
 return {position,orders:[{...row,providerType:4,exitRole:'SL',rawPrice:3770},{...row,providerId:3,providerType:1,exitRole:'TP',rawPrice:3790}]};
};
test('protected controls support bounded market quantities without reversal',()=>{
 for(const direction of ['long','short']){
  const opposite=direction==='long'?'short':'long',one=fixture(1,direction),two=fixture(2,direction);
  assert.equal(protectedMarketAction(one.position,one.orders,direction,1,'market'),'protectedAdd');
  assert.equal(protectedMarketAction(one.position,one.orders,opposite,1,'market'),'protectedClose');
  assert.equal(protectedMarketAction(two.position,two.orders,opposite,1,'market'),'protectedReduce');
  assert.equal(protectedMarketAction(two.position,two.orders,direction,1,'market'),'protectedAdd');
  assert.equal(protectedMarketAction(two.position,two.orders,opposite,2,'market'),'protectedClose');
  const six=fixture(6,direction);
  assert.equal(protectedMarketAction(six.position,six.orders,direction,9,'market'),'protectedAdd');
  assert.equal(protectedMarketAction(six.position,six.orders,direction,10,'market'),null);
  assert.equal(protectedMarketAction(six.position,six.orders,opposite,4,'market'),'protectedReduce');
  assert.equal(protectedMarketAction(six.position,six.orders,opposite,7,'market'),null);
  assert.equal(protectedMarketAction(one.position,one.orders,direction,1,'limit'),null);
  assert.equal(protectedCloseAvailable(one.position,one.orders),true);
  assert.equal(protectedCloseAvailable(two.position,two.orders),true);
 }
});
test('ambiguous orders remain ineligible and review invalidates on changed projected identity, price or quantity',()=>{
 const {position,orders}=fixture(),key=protectedReviewKey(position,orders);
 assert.ok(key);assert.equal(protectedReviewKey(position,[...orders].reverse()),key);
 for(const invalid of [[orders[0]],[...orders,{...orders[0],providerId:9}],[orders[0],{...orders[1],fillVolume:1}],[orders[0],{...orders[1],providerId:2}],[orders[0],{...orders[1],marketKey:'MNQ'}],[orders[0],{...orders[1],quantity:2}]]){
  assert.equal(protectedControlCandidate(position,invalid),false);
  assert.equal(protectedMarketAction(position,invalid,'long',1,'market'),null);
 }
 assert.notEqual(protectedReviewKey(position,[orders[0],{...orders[1],rawPrice:3791}]),key);
 assert.notEqual(protectedReviewKey({...position,providerId:5},orders),key);
});


test('protected controls use exact micro delivery quantity ceiling',()=>{
 const {position,orders}=fixture(149);
 const marketKey='CON.F.US.MGC.G27',p={...position,marketKey},o=orders.map(row=>({...row,marketKey}));
 assert.equal(protectedMarketAction(p,o,'long',1,'market'),'protectedAdd');
 assert.equal(protectedMarketAction(p,o,'long',2,'market'),null);
 assert.equal(protectedMarketAction(p,o,'short',148,'market'),'protectedReduce');
 assert.equal(protectedMarketAction(p,o,'short',149,'market'),'protectedClose');
 assert.equal(protectedCloseAvailable(p,o),true);
});

test('explicitly parent-linked Auto OCO exits cannot use position-bracket resizing or closing',()=>{
 const {position,orders}=fixture();
 assert.equal(protectedControlCandidate(position,orders.map(o=>({...o,parentOrderId:99}))),false);
});
