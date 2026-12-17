const {test}=require('node:test');
const assert=require('node:assert/strict');
const {waitForPracticeBinding}=require('./practiceBinding');
function fixture(){
 const controller=new AbortController(),listeners=new Set();let valid=true,ready=false;
 const wait=()=>waitForPracticeBinding({signal:controller.signal,valid:()=>valid,ready:()=>ready,subscribe:listener=>{listeners.add(listener);return()=>listeners.delete(listener);}});
 const update=()=>{for(const listener of [...listeners])listener();};
 return {controller,listeners,wait,ready:()=>{ready=true;update();},invalidate:()=>{valid=false;update();},update};
}
test('early device authentication waits for the existing account gate before any independent read',async()=>{
 const f=fixture();let logins=0,reads=0;
 const bind=async()=>{logins++;await f.wait();reads++;};
 const task=bind();await Promise.resolve();assert.equal(logins,1);assert.equal(reads,0);assert.equal(f.listeners.size,1);
 f.update();await Promise.resolve();assert.equal(reads,0);
 f.ready();await task;assert.equal(logins,1);assert.equal(reads,1);assert.equal(f.listeners.size,0);
});
test('invalid scope or abort prevents a late ready state from starting the read',async()=>{
 for(const mode of ['scope','abort']){
  const f=fixture();let reads=0;
  const task=f.wait().then(()=>reads++);
  if(mode==='scope')f.invalidate();else f.controller.abort();
  f.ready();await assert.rejects(task,/binding unavailable/);assert.equal(reads,0);assert.equal(f.listeners.size,0);
 }
});
test('already current account does not add a timer or further waiting',async()=>{
 const f=fixture();f.ready();await f.wait();assert.equal(f.listeners.size,0);
 const g=fixture();g.controller.abort();await assert.rejects(g.wait(),/binding unavailable/);assert.equal(g.listeners.size,0);
});
