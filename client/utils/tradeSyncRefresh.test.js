const {test}=require('node:test');
const assert=require('node:assert/strict');
const {nextReloadRevision,syncRefreshState}=require('./tradeSyncRefresh');
test('the same scheduled reload callback advances the revision every time',()=>{
 const update=nextReloadRevision;
 let revision=0;
 for(let i=1;i<=5;i++){revision=update(revision);assert.equal(revision,i);}
});
test('sync observer refreshes on first snapshot and every changed completion including zero imports',()=>{
 const connection=(attempt,synced,count)=>({connectionId:'topstep',autoSyncLastAttemptAt:attempt,lastSyncTime:synced,autoSyncLastResult:{newTradesImported:count}});
 let state=syncRefreshState(null,[connection(null,null,0)]);
 assert.equal(state.refresh,true);assert.deepEqual(state.notifications,[]);
 state=syncRefreshState(state.next,[connection('a','s1',1)]);
 assert.equal(state.refresh,true);assert.equal(state.notifications[0].newTradesImported,1);
 state=syncRefreshState(state.next,[connection('b','s2',0)]);
 assert.equal(state.refresh,true);assert.equal(state.notifications[0].newTradesImported,0);
 state=syncRefreshState(state.next,[connection('b','s2',0)]);
 assert.equal(state.refresh,false);assert.deepEqual(state.notifications,[]);
 // Manual reconciliation or an import on another browser can change last sync
 // without changing the last automatic attempt.
 state=syncRefreshState(state.next,[connection('b','s3',0)]);
 assert.equal(state.refresh,true);assert.deepEqual(state.notifications,[]);
 state=syncRefreshState(state.next,[]);
 assert.equal(state.refresh,true);
});
const {createSyncNotice,selectSyncNotice}=require('./tradeSyncRefresh');
test('manual in-flight sync remains visible over scheduled results, with busy and error states distinct',()=>{
 const running=createSyncNotice('Manual sync',{busy:true});
 const automatic=createSyncNotice('Topstep complete',{duration:6000});
 assert.equal(selectSyncNotice(automatic,running),running);
 assert.equal(selectSyncNotice(automatic,null),automatic);
 assert.equal(automatic.busy,false);
 assert.equal(automatic.duration,6000);
 const failure=createSyncNotice('Sync failed',{error:true});
 assert.equal(selectSyncNotice(automatic,failure),failure);
 assert.equal(failure.error,true);
 assert.equal(failure.busy,false);
 assert.equal(selectSyncNotice(null,null),null);
});
