const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createLiveConnectionIntent}=require('./liveConnectionIntent');
function fixture(){const values=new Map();return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k),values};}
test('after a discarded phone page, restore only previously enabled providers after fresh credential authorization',()=>{
 const storage=fixture(),scope='a'.repeat(64),available=[{id:'gold'},{id:'other'}];
 const before=createLiveConnectionIntent(storage,scope);before.connect('gold','websocket');before.connect('removed','rest');
 const after=createLiveConnectionIntent(storage,scope);
 assert.deepEqual(after.restore(available),[{id:'gold',mode:'websocket'}]);
 assert.deepEqual(createLiveConnectionIntent(storage,'b'.repeat(64)).restore(available),[]);
 assert.deepEqual(createLiveConnectionIntent(storage,null).restore(available),[]);
 after.disconnect('gold');assert.deepEqual(createLiveConnectionIntent(storage,scope).restore(available),[]);
 before.connect('other','rest');before.clear();assert.equal(storage.values.size,0);
});
test('storage unavailable, corrupt, or unknown mode fails safely without granting access',()=>{
 const storage=fixture(),scope='a'.repeat(64),intent=createLiveConnectionIntent(storage,scope);
 intent.connect('provider','invalid');assert.deepEqual(intent.restore([{id:'provider'}]),[]);
 storage.setItem('rr.live.connectionIntent.v1','{invalid');
 assert.deepEqual(intent.restore([{id:'provider'}]),[]);
 const blocked=createLiveConnectionIntent({getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}},scope);
 blocked.connect('provider','websocket');assert.deepEqual(blocked.restore([{id:'provider'}]),[]);
});

test('paused provider recovers only on newly available stored-token evidence, never same rejected revision',()=>{
 const {providerResumeReady}=require('./liveConnectionIntent'),version='b'.repeat(64),prior={mode:'websocket',version};
 assert.equal(providerResumeReady(prior,{sessionAvailable:true,sessionVersion:version}),false);
 assert.equal(providerResumeReady(prior,{sessionAvailable:false,sessionVersion:'c'.repeat(64)}),false);
 assert.equal(providerResumeReady(prior,{sessionAvailable:true,sessionVersion:'c'.repeat(64)}),true);
 assert.equal(providerResumeReady({mode:'websocket',version:null},{sessionAvailable:true,sessionVersion:version}),true);
 assert.equal(providerResumeReady(prior,{sessionAvailable:true}),false);
});
