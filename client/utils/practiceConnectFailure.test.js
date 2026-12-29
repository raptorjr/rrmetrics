const test=require('node:test'),assert=require('node:assert/strict');
const {connectFailureReason}=require('./practiceConnectFailure');
const err=(message,extra={})=>Object.assign(Error(message),extra);
test('a failed connection says why',()=>{
 assert.equal(connectFailureReason(err('Practice account unavailable.',{accountState:{canTrade:false,visible:true,simulated:true}})),'TopstepX says this account cannot trade right now.');
 assert.equal(connectFailureReason(err('Practice account unavailable.',{accountState:{found:false}})),'TopstepX did not return this account as active.');
 assert.equal(connectFailureReason(err('Provider authentication unavailable.')),'TopstepX sign-in failed.');
 assert.equal(connectFailureReason(Object.assign(Error('x'),{name:'AbortError'})),'The unlock was cancelled.');
 assert.equal(connectFailureReason(err('Something odd happened.')),'Something odd happened.');
 assert.equal(connectFailureReason(null),'Unknown reason.');
 assert.equal(connectFailureReason(err('a'.repeat(300))).length,140);
});
