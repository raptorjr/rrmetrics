const {test}=require('node:test');
const assert=require('node:assert/strict');
const {defaultExecutionHistory,validExecutionCount,normalizeExecutionHistory,replayExecutionHistory}=require('./replayExecutionHistory');
const time=1767625200;
const trade=(id)=>({id,fills:[{time,price:98,direction:'long',quantity:1,kind:'entry'},{time:time+10,price:99,direction:'long',quantity:2,kind:'entry'},{time:time+10,price:101,direction:'short',quantity:1,kind:'exit',reason:'Partial exit'},{time:time+20,price:102,direction:'short',quantity:2,kind:'exit'}]});
test('completed trade limit selects whole round trips and includes the open position',()=>{
 const completed=[trade('1'),trade('2'),trade('3')],open={id:'4',fills:trade('4').fills.slice(0,3)};
 const p=defaultExecutionHistory();
 const last=replayExecutionHistory(completed,open,{...p,mode:'last'});
 assert.deepEqual(last.map(t=>t.id),['3','4']);
 assert.equal(last[0].executions.length,4);assert.equal(last[1].executions.length,3);
 assert.deepEqual(last[0].executions[2],{time:(time+10)*1000,price:101,side:'sell',quantity:1,kind:'exit',reason:'Partial exit'});
 assert.equal(last[0].executions[1].time,last[0].executions[2].time);
 assert.deepEqual(replayExecutionHistory(completed,null,{...p,count:2}).map(t=>t.id),['2','3']);
 assert.deepEqual(replayExecutionHistory(completed,open,{...p,mode:'all'}).map(t=>t.id),['1','2','3','4']);
 assert.deepEqual(replayExecutionHistory(completed,open,{...p,enabled:false}),[]);
 assert.deepEqual(replayExecutionHistory([],open,p).map(t=>t.id),['4']);
});
test('custom history count is bounded and malformed preferences fall back safely',()=>{
 for(const bad of ['',0,1.5,20001,NaN,undefined])assert.equal(validExecutionCount(bad),false);
 assert.equal(validExecutionCount('17'),true);assert.equal(validExecutionCount(20000),true);
 assert.deepEqual(normalizeExecutionHistory({mode:'bad',count:0}),defaultExecutionHistory());
});
