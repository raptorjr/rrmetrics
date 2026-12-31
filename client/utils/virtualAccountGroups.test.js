const test=require('node:test');
const assert=require('node:assert/strict');
const {virtualAccountGroups,headerKeys}=require('./virtualAccountGroups');

const acc=(id,name,extra={})=>({id,key:'replay::'+id,name,mode:'practice',provider:'replay',...extra});
const accounts=[
 acc('p1','Practice account'),
 acc('x1','Topstep 50K · XFA 1',{propJourneyId:'j1',propOrder:1}),
 acc('c1','Topstep 50K · Combine 1',{propJourneyId:'j1',propOrder:0}),
 acc('b1','Test 2',{mode:'backtest'}),
 acc('b2','Test 3',{mode:'backtest'}),
 // The server builds the journey from its last account, so it may carry that account's marks.
 acc('journey:j1','Topstep 50K · journey',{journeyId:'j1',propJourneyId:'j1',propOrder:1}),
];
const periods=[1,2,12,13,25].map(sequence=>({accountId:'p1',sequence})).concat([{accountId:'c1',sequence:1},{accountId:'journey:j1',sequence:1}]);

test('Virtual account groups: a group per journey and per virtual account, one for backtests',()=>{
 const groups=virtualAccountGroups(accounts,periods);
 assert.deepEqual(groups.map(g=>[g.kind,g.label,g.key,g.children.map(c=>c.label)]),[
  ['journey','Topstep 50K','replay::journey:j1',['Combine 1','XFA 1']],
  ['practice','Practice account','replay::p1',['Year 1','Year 2','Year 3']],
  ['backtests','Backtesting',null,['Test 2','Test 3']],
 ]);
 assert.deepEqual(groups[1].children.map(c=>[c.key,c.year]),[['replay::p1',1],['replay::p1',2],['replay::p1',3]]);
 assert.deepEqual(headerKeys(groups[0]),['replay::journey:j1']);
 assert.deepEqual(headerKeys(groups[2]),['replay::b1','replay::b2']);
});

test('Virtual account groups: no backtest group without backtests; an account with no months has no years',()=>{
 const groups=virtualAccountGroups([acc('p2','Fresh')],[]);
 assert.deepEqual(groups.map(g=>[g.kind,g.children.length]),[['practice',0]]);
 assert.deepEqual(virtualAccountGroups(null),[]);
});
