import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runMarketRelayLoop} from './MarketRelayLoop';
import {createUserRelayWake} from './ProjectXUserMirror';

// Virtual clock: sleep/wait advance time; wake.notify resolves wait early.
function harness(){
 let t=0;const timers:{at:number;fn:()=>void}[]=[];
 const now=()=>t;
 const later=(ms:number,fn:()=>void)=>{timers.push({at:t+ms,fn});};
 const advance=async(ms:number)=>{
  const end=t+ms;
  for(;;){
   await new Promise(r=>setImmediate(r));
   timers.sort((a,b)=>a.at-b.at);
   const next=timers[0];
   if(!next||next.at>end)break;
   timers.shift();t=next.at;next.fn();
  }
  t=end;await new Promise(r=>setImmediate(r));
 };
 return {now,later,advance};
}
function loop(h:ReturnType<typeof harness>,opts:{minFrameMs?:number}={}){
 const controller=new AbortController();
 let notified=false,pending:unknown[]=[];
 const frames:{at:number;events:unknown[]}[]=[];
 const wait=(ms:number)=>new Promise<void>(resolve=>{
  if(notified){notified=false;resolve();return;}
  let done=false;const finish=()=>{if(!done){done=true;wake=null;resolve();}};
  wake=finish;h.later(ms,finish);
 });
 let wake:(()=>void)|null=null;
 const notify=(event:unknown)=>{pending.push(event);if(wake)wake();else notified=true;};
 const run=runMarketRelayLoop({wait,sleep:ms=>new Promise(r=>h.later(ms,r)),active:()=>!controller.signal.aborted,next:()=>{const events=pending;pending=[];return {events};},write:async batch=>{frames.push({at:h.now(),events:batch.events});},now:h.now,...opts});
 return {controller,notify,frames,run};
}

test('a tick is relayed when it arrives, not on the next 200 ms poll',async()=>{
 const h=harness(),l=loop(h);
 await h.advance(1000);
 l.notify('t1');await h.advance(1);
 assert.deepEqual(l.frames.map(f=>[f.at,f.events]),[[1000,['t1']]]);
 l.controller.abort();await h.advance(300);await l.run;
});
test('a burst is coalesced into frames at most minFrameMs apart',async()=>{
 const h=harness(),l=loop(h);
 await h.advance(500);
 for(let i=0;i<10;i++){l.notify('t'+i);await h.advance(10);}
 await h.advance(100);
 assert.ok(l.frames.length>=2&&l.frames.length<=3,'frames '+l.frames.length);
 for(let i=1;i<l.frames.length;i++)assert.ok(l.frames[i].at-l.frames[i-1].at>=50);
 assert.deepEqual(l.frames.flatMap(f=>f.events),Array.from({length:10},(_,i)=>'t'+i));
 l.controller.abort();await h.advance(300);await l.run;
});
test('first frame keeps minimum spacing from the connected baseline',async()=>{
 const h=harness(),l=loop(h);
 l.notify('early');await h.advance(5);
 assert.equal(l.frames.length,0);
 await h.advance(50);
 assert.deepEqual(l.frames.map(f=>[f.at,f.events]),[[50,['early']]]);
 l.controller.abort();await h.advance(300);await l.run;
});
test('an idle stream sends a heartbeat every 10 s and nothing in between',async()=>{
 const h=harness(),l=loop(h);
 await h.advance(9900);
 assert.equal(l.frames.length,0);
 await h.advance(400);
 assert.equal(l.frames.length,1);assert.deepEqual(l.frames[0].events,[]);
 assert.ok(l.frames[0].at>=10000&&l.frames[0].at<=10250);
 l.controller.abort();await h.advance(300);await l.run;
});
test('stops within one check interval after the stream becomes inactive',async()=>{
 const h=harness(),l=loop(h);
 let finished=false;void l.run.then(()=>{finished=true;});
 await h.advance(100);l.controller.abort();
 await h.advance(260);
 assert.equal(finished,true);
});
test('the shared relay wake resolves a waiting loop immediately on notify',async()=>{
 const controller=new AbortController(),wake=createUserRelayWake(controller.signal);
 const started=performance.now();const waiting=wake.wait(5000);
 setTimeout(()=>wake.notify(),5);await waiting;
 assert.ok(performance.now()-started<1000);
 controller.abort();
});
