const {test}=require('node:test');
const assert=require('node:assert/strict');
const {afterTicketSubmission,MARKET_DRAFT}=require('./orderTicketDraft');
test('chart order and close actions never replace selected ticket draft',()=>{
 for(const type of ['limit','stop_market','market']){
  assert.equal(afterTicketSubmission({options:{type,quantity:3,price:100},type,previous:{type:'market',price:''}}),null);
 }
});
test('successful one-shot pending ticket orders restore previous explicit selection',()=>{
 assert.deepEqual(afterTicketSubmission({type:'limit',previous:MARKET_DRAFT}),{type:'market',price:''});
 assert.deepEqual(afterTicketSubmission({type:'stop_market',previous:{type:'limit',price:'100.25'}}),{type:'limit',price:'100.25'});
 assert.deepEqual(afterTicketSubmission({type:'limit',previous:{type:'limit',price:'99'}}),MARKET_DRAFT);
 assert.equal(afterTicketSubmission({type:'market',previous:{type:'limit',price:'100'}}),null);
});
test('both workspaces restore ticket only after successful pending submission and do not overwrite it on drag',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const paper=fs.readFileSync(path.join(__dirname,'usePaperTrading.js'),'utf8');
 const virtual=fs.readFileSync(path.join(__dirname,'../components/pages/BacktestingReplayWorkspace.jsx'),'utf8');
 assert.match(paper,/if\(apply\(submitPaperOrder[\s\S]*?afterTicketSubmission/);
 assert.match(virtual,/pendingOrderRef\.current = order; setPendingOrder\(order\);\s*if\(restore\)/);
 assert.doesNotMatch(virtual,/setOrderPrice\(String\(price\)\); setError/);
});
