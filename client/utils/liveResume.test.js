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
