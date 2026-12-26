const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {liveStartupStep,chartProblem,reportStartup}=require('./liveStartup');
const base={visible:true,restoring:false,locked:false,unlocking:false,connected:true,error:'',snapshot:{},chart:{chartReady:false,gridReady:false,problem:false}};
const step=changes=>liveStartupStep({...base,...changes});
test('the start screen follows the real steps of Live',()=>{
 assert.deepEqual([step({restoring:true,locked:true,connected:false}),step({snapshot:null}),step({}),step({chart:{chartReady:true}}),step({chart:{chartReady:true,gridReady:true}})],[2,3,4,5,'done']);
 assert.equal(step({snapshot:null,chart:{chartReady:true,gridReady:true}}),'done');assert.equal(step({chart:null}),4);
});
test('it never hides something the user must see or do',()=>{
 for(const changes of [{locked:true},{connected:false},{error:'Reconnecting to the server…'},{restoring:true,error:'x'},{unlocking:true},{chart:{problem:true}}])assert.equal(step(changes),'done');
 for(const text of ['Loading Topstep markets…','REST history ready','WebSocket market stream · REST history','Charts disconnected','Market closed · waiting for scheduled reopening'])assert.equal(chartProblem(text),false,text);
 for(const text of ['No contracts returned by Topstep.','Live request failed.','WebSocket unavailable',undefined])assert.equal(chartProblem(text),true,text);
});
test('it says nothing while Live is not shown',()=>{
 for(const changes of [{},{restoring:true},{error:'x'}])assert.equal(step({...changes,visible:false}),null);
 const calls=[];reportStartup(null,{rrStartup:{step:n=>calls.push(n),finish:()=>calls.push('done')}});assert.deepEqual(calls,[]);
});
test('reporting works with and without the start screen',()=>{
 const calls=[],target={rrStartup:{step:n=>calls.push(n),finish:()=>calls.push('done')}};
 reportStartup(3,target);reportStartup('done',target);assert.deepEqual(calls,[3,'done']);reportStartup(3,{});reportStartup('done',undefined);
});
test('nothing outside RR and no app file is waited for before the start screen is drawn',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../../public/trades.html'),'utf8'),before=html.slice(0,html.indexOf('id="rr-startup"'));
 for(const link of before.match(/<link[^>]*rel="stylesheet"[^>]*>/g)??[])assert.match(link,/media="print" onload=/);
 assert.doesNotMatch(before,/<script[^>]*src=/);assert.ok(html.indexOf('/assets/app.css')>html.indexOf('window.rrStartup='));assert.ok(html.indexOf('/assets/app.css')<html.indexOf('/assets/appBundle.js'));
});
