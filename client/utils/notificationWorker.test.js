const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function fixture(windows=[]){
 const handlers={},shown=[],opened=[];
 const self={location:{origin:'https://rr.babylon.home'},addEventListener:(type,fn)=>{handlers[type]=fn;},
  registration:{showNotification:async(title,options)=>shown.push({title,options})},
  clients:{matchAll:async()=>windows,openWindow:async url=>opened.push(url)}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../public/sw.js'),'utf8'),{self,URL});
 const emit=async(type,event)=>{let work;handlers[type]({...event,waitUntil:value=>{work=value;}});await work;};
 return {emit,shown,opened};
}
test('service worker fallback displays and opens responsive Live, never an arbitrary destination',async()=>{
 const f=fixture();
 await f.emit('push',{data:{json:()=>({web_push:8030,notification:{title:'RR Metrics',body:'Test',navigate:'https://unrelated.example'}})}});
 assert.equal(f.shown[0].options.data.target,'https://rr.babylon.home/trades?tab=live');
 let closed=false;
 await f.emit('notificationclick',{notification:{close:()=>{closed=true;},data:{target:'https://unrelated.example'}}});
 assert.ok(closed);assert.deepEqual(f.opened,['https://rr.babylon.home/trades?tab=live']);
});
test('service worker focuses an already-open matching Live window without navigating it',async()=>{
 let focused=0;
 const f=fixture([{url:'https://rr.babylon.home/trades?tab=live',focus:async()=>{focused++;}}]);
 await f.emit('notificationclick',{notification:{close:()=>{}}});
 assert.equal(focused,1);assert.deepEqual(f.opened,[]);
});
