const {test}=require('node:test');
const assert=require('node:assert/strict');
const {drawingReadEligible,recordDrawingReadFailure,clearDrawingReadFailure,chartStatusReadCurrent}=require('./chartReadRecovery');
test('iOS Load failed on shared drawing read recovers on bounded polling, even with a retained draft',()=>{
 const s={server:{revision:2},pending:null,error:'',conflict:false};
 recordDrawingReadFailure(s,new TypeError('Load failed'),1000);
 assert.match(s.error,/Shared drawings.*retrying automatically/);
 s.pending=[{id:'draft'}];
 assert.equal(drawingReadEligible(s,3999),false);
 assert.equal(drawingReadEligible(s,4000),true);
 assert.deepEqual(s.pending,[{id:'draft'}]);
 recordDrawingReadFailure(s,new TypeError('Load failed'),4000);
 assert.equal(s.readRetryAt,10000);
 clearDrawingReadFailure(s);s.error='';
 assert.equal(drawingReadEligible(s,10000),false); // pending write handled separately after revision check
 assert.equal(s.readFailures,0);
});
test('drawing polling never replays an ambiguous write or resolves a conflict; access errors require explicit retry',()=>{
 const s={server:{revision:2},pending:[{}],error:'write failed'};
 assert.equal(drawingReadEligible(s,100000),false);
 recordDrawingReadFailure(s,{status:403},1000);
 assert.equal(drawingReadEligible(s,100000),false);
 assert.equal(drawingReadEligible(s,100000,true),true);
 s.conflict=true;assert.equal(drawingReadEligible(s,100000,true),false);
});
test('scanner status read cannot publish or replace a mutation error after its generation changes',()=>{
 const current={aborted:false,live:true,readRevision:2,revision:2,pending:0,failed:null};
 assert.equal(chartStatusReadCurrent(current),true);
 for(const patch of [{aborted:true},{live:false},{revision:3},{pending:1},{failed:{action:'update-row'}}])assert.equal(chartStatusReadCurrent({...current,...patch}),false);
});
