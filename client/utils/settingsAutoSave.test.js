const test=require('node:test'),assert=require('node:assert/strict');
const {createSettingsAutoSave}=require('./settingsAutoSave');
function setup(){
 const s={screen:{a:1},kept:{a:1},calls:[],failed:0,answer:null};
 s.auto=createSettingsAutoSave({read:()=>s.screen,save:v=>{s.calls.push(v);return new Promise((resolve,reject)=>{s.answer=ok=>ok?resolve(v):reject(Error('offline'));});},
  onSaved:v=>{s.kept=v;},onFailed:()=>{s.failed++;s.screen=s.kept;s.auto.settled(s.kept);}});
 s.auto.settled(s.kept);return s;
}
const turn=()=>new Promise(r=>setImmediate(r));
test('a change is saved at once, and changes made meanwhile go out together after it',async()=>{
 const s=setup();
 await s.auto.changed();assert.equal(s.calls.length,0);
 s.screen={a:2};const done=s.auto.changed();
 s.screen={a:3};void s.auto.changed();s.screen={a:4};void s.auto.changed();
 assert.deepEqual(s.calls,[{a:2}]);
 s.answer(true);await turn();assert.deepEqual(s.calls,[{a:2},{a:4}]);
 s.answer(true);assert.equal(await done,true);assert.deepEqual(s.kept,{a:4});
});
test('a failed save puts back what is kept, and the next change is tried again',async()=>{
 const s=setup();
 s.screen={a:2};const done=s.auto.changed();s.answer(false);
 assert.equal(await done,false);assert.deepEqual([s.failed,s.screen],[1,{a:1}]);
 s.screen={a:2};const again=s.auto.changed();assert.equal(s.calls.length,2);s.answer(true);await again;
 assert.deepEqual(s.kept,{a:2});
});
test('nothing is saved while a value cannot be read',async()=>{const s=setup();s.screen=null;assert.equal(await s.auto.changed(),true);assert.equal(s.calls.length,0);});
