const test=require('node:test'),assert=require('node:assert/strict');
const {importStatus,accountNote,resultText}=require('./topstepxTile');
const now=Date.parse('2026-12-28T15:00:00Z'),ago=m=>new Date(now-m*60000).toISOString(),time=iso=>iso.slice(11,16);
const ok={configured:true,autoSyncEnabled:true,lastSyncTime:ago(10),lastTradeTime:'2026-12-28T14:32:00Z'};
test('the status line is calm unless something needs attention',()=>{
 assert.deepEqual(importStatus(ok,false,time,now),{tone:'ok',text:'Up to date · last trade 14:32'});
 assert.equal(importStatus({...ok,lastTradeTime:null},false,time,now).text,'Up to date · no trades yet');
 assert.equal(importStatus({...ok,autoSyncEnabled:false},false,time,now).text,'Last checked 14:50 · last trade 14:32');
 assert.equal(importStatus({...ok,lastSyncTime:ago(600)},false,time,now).text,'Last checked 05:00 · last trade 14:32');
 assert.equal(importStatus(ok,true,time,now).tone,'busy');
 assert.deepEqual(importStatus({...ok,autoSyncLastError:'TopstepX did not answer.'},false,time,now),{tone:'warning',text:'Last import failed: TopstepX did not answer. RR tries again by itself.'});
 assert.equal(importStatus({...ok,expired:true},false,time,now).tone,'warning');
 assert.equal(importStatus({...ok,lastSyncTime:null},false,time,now).text,'Nothing imported yet');
});
test('an account row says what will happen with it',()=>{
 const a={name:'50KTC-1',providerName:'50KTC-1',selected:true,trades:1204,active:true,isNew:false,importing:false};
 assert.equal(accountNote(a,true),'1,204 trades');
 assert.equal(accountNote({...a,selected:false,trades:1},true),'1 trade · import stopped');
 assert.equal(accountNote({...a,importing:true},true),'Importing its trades…');
 assert.equal(accountNote({...a,active:false},true),'No longer active at TopstepX · 1,204 trades');
 assert.equal(accountNote({...a,selected:false,trades:0,isNew:true},true),'Tick to import its trades');
 assert.equal(accountNote({...a,trades:0},true),'No trades yet');
 assert.equal(accountNote({...a,trades:0,name:'Main'},false),'50KTC-1');
});
test('the result of a check',()=>{assert.equal(resultText({newTradesImported:0}),'No new trades.');assert.equal(resultText({newTradesImported:1}),'1 new trade imported.');assert.equal(resultText({newTradesImported:12}),'12 new trades imported.');});
