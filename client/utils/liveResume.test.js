const {test}=require('node:test');
const assert=require('node:assert/strict');
const {resumeMirrorSession,observeLiveResume}=require('./liveResume');
test('foreground recovery invalidates old fast baseline and stream, preserves retry deadline and in-flight ownership',()=>{
 let aborted=0,resets=0,readAborted=0;
 const session={fast:{baselineReady:true},stream:{abort:()=>aborted++},streamKey:'7',mirrorRead:{abort:()=>readAborted++},orderProjection:{reset:()=>resets++},positionProjection:{reset:()=>resets++},earliest:20000,running:true};
 const prior=session.fast;
 assert.equal(resumeMirrorSession(session,10000),20000);
 assert.equal(prior.baselineReady,false);assert.equal(session.fastStale,true);assert.equal(session.fast,null);
 assert.equal(session.dirty,true);assert.equal(session.resumeGeneration,1);assert.equal(aborted,1);assert.equal(readAborted,1);assert.equal(resets,2);assert.equal(session.running,true);assert.equal(session.streamKey,null);
});
test('only real hidden-to-visible transitions and restored pages resume',()=>{
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='visible';let calls=0;
 const stop=observeLiveResume(doc,win,()=>calls++);
 doc.dispatchEvent(new Event('visibilitychange'));assert.equal(calls,0);
 doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));
 doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));assert.equal(calls,1);
 const e=new Event('pageshow');e.persisted=true;win.dispatchEvent(e);assert.equal(calls,1);
 stop();doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));assert.equal(calls,1);
});

test('network restoration resumes foreground Live even without a visibility transition',()=>{
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='visible';let calls=0;
 const stop=observeLiveResume(doc,win,()=>calls++);win.dispatchEvent(new Event('online'));assert.equal(calls,1);stop();win.dispatchEvent(new Event('online'));assert.equal(calls,1);
});


test('shared account display needs a newer bounded observation; independent execution gate stays closed',()=>{
 const {accountDisplayRecovered,markMirrorStale}=require('./liveResume');
 const session={snapshot:{accountReceivedAt:100000}};markMirrorStale(session);
 assert.equal(session.fastStale,true);assert.equal(session.displayStale,true);assert.equal(session.staleAccountAt,100000);
 const shared=accountReceivedAt=>({sharedSnapshot:true,accountReceivedAt});
 assert.equal(accountDisplayRecovered(shared(100000),session.staleAccountAt,110000),false);
 assert.equal(accountDisplayRecovered(shared(101000),session.staleAccountAt,110000),true);
 assert.equal(accountDisplayRecovered(shared(101000),session.staleAccountAt,230000),false);
 assert.equal(accountDisplayRecovered(shared(120000),session.staleAccountAt,110000),false);
 assert.equal(accountDisplayRecovered({accountReceivedAt:100000},session.staleAccountAt,110000),true);
 assert.equal(session.fastStale,true);
});


test('managed resume requests the local snapshot immediately without moving any provider budget',()=>{
 const session={managed:true,earliest:30000,orderProjection:{reset(){}},positionProjection:{reset(){}}};
 assert.equal(resumeMirrorSession(session,10000),10000);assert.equal(session.earliest,10000);assert.equal(session.fastStale,true);assert.equal(session.dirty,true);
});

test('a tab that kept running behind another one is a continuous wake; any doubt rebuilds as before',()=>{
 const {markLiveFrame}=require('./recovery');
 const setup=()=>{
  const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='visible';let now=1000000;const wakes=[];
  const stop=observeLiveResume(doc,win,w=>wakes.push(w),()=>now);
  const hide=()=>{doc.visibilityState='hidden';doc.dispatchEvent(new Event('visibilitychange'));};
  const show=()=>{doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));};
  const frames=(ms,step=500)=>{for(let t=0;t<ms;t+=step){now+=step;markLiveFrame();}};
  return {doc,win,wakes,stop,hide,show,frames,advance:ms=>{now+=ms;}};
 };
 // One second behind another tab while prices keep arriving.
 let t=setup();t.frames(2000);t.hide();t.frames(1000);t.show();
 assert.deepEqual(t.wakes,[{continuous:true,hiddenMs:1000}]);
 // Ten minutes behind another tab, kept alive by the relay heartbeat.
 t.hide();t.frames(600000,10000);t.show();assert.equal(t.wakes.at(-1).continuous,true);t.stop();
 // Focus reported before the visibility change is the same return.
 t=setup();t.frames(1000);t.hide();t.frames(1000);t.doc.visibilityState='visible';t.win.dispatchEvent(new Event('focus'));t.doc.dispatchEvent(new Event('visibilitychange'));
 assert.deepEqual(t.wakes.map(w=>w.continuous),[true]);t.stop();
 // A laptop that slept while the page was in front is not continuous.
 t=setup();t.frames(1000);t.advance(60000);t.win.dispatchEvent(new Event('focus'));
 assert.deepEqual(t.wakes.map(w=>w.continuous),[false]);t.stop();
 // Frozen by the browser, or a phone that stopped the page: no proof it ran.
 t=setup();t.frames(1000);t.hide();t.doc.dispatchEvent(new Event('freeze'));t.frames(1000);t.show();
 assert.equal(t.wakes.at(-1).continuous,false);t.stop();
 t=setup();t.frames(1000);t.hide();t.advance(20000);t.frames(500);t.show();
 assert.equal(t.wakes.at(-1).continuous,false);t.stop();
 // The page ran but the price feed went quiet.
 t=setup();t.frames(1000);t.hide();t.advance(13000);t.show();
 assert.equal(t.wakes.at(-1).continuous,false);t.stop();
 // The network changed while away.
 t=setup();t.frames(1000);t.hide();t.win.dispatchEvent(new Event('offline'));t.frames(1000);t.show();
 assert.equal(t.wakes.at(-1).continuous,false);t.stop();
 // A page restored from the browser's cache, and a page that opened hidden.
 t=setup();t.frames(1000);const e=new Event('pageshow');e.persisted=true;t.win.dispatchEvent(e);
 assert.equal(t.wakes.at(-1).continuous,false);t.stop();
 const doc=new EventTarget(),win=new EventTarget();doc.visibilityState='hidden';const wakes=[];
 const stop=observeLiveResume(doc,win,w=>wakes.push(w));markLiveFrame();doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'));
 assert.equal(wakes[0].continuous,false);stop();
});

test('only a connected, sound and verified account stream is kept across a wake',()=>{
 const {liveAccountCurrent}=require('./liveResume');
 const good={mode:'websocket',stream:new AbortController(),fast:{connected:true,unsafe:false,baselineReady:true},fastStale:false,displayStale:false};
 assert.equal(liveAccountCurrent(good),true);
 const aborted=new AbortController();aborted.abort();
 for(const bad of [{mode:'rest'},{stream:aborted},{stream:null},{fast:null},{fast:{...good.fast,connected:false}},{fast:{...good.fast,unsafe:true}},{fast:{...good.fast,baselineReady:false}},{fastStale:true},{fastStale:undefined},{displayStale:true}])
  assert.equal(liveAccountCurrent({...good,...bad}),false,JSON.stringify(bad));
});
