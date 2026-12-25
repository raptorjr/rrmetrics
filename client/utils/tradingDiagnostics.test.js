const {test}=require('node:test');const assert=require('node:assert/strict');const {createTradingRecorder}=require('./tradingDiagnostics');
test('recording retains prehistory, chronology, aliases and a frozen bounded export without arbitrary payloads',()=>{
 let at=100000;const r=createTradingRecorder({wall:()=>at,mono:()=>at,preLimit:3,max:5,preMs:100});
 r.record('action',{action:'modify',order:987654321,secret:'do-not-copy',accountId:7777777});at+=10;r.record('request-start',{request:r.nextRequest(),route:'Order/modify'});r.start();
 at+=10;r.record('order-event',{order:987654321,linked:87654321,statusCode:2});at+=10;r.record('verify-end',{outcome:'native-target-filled',locked:false});r.record('verify-failure',{reason:'secret-token'});r.stop();r.record('controls',{available:true});
 const report=r.report();assert.equal(report.recording,false);assert.equal(report.events.length,5);assert.equal(report.events[0].order,report.events[3].order);assert.equal(report.events[4].outcome,'native-target-filled');assert.ok(report.dropped>0);assert.ok(!/987654321|87654321|7777777|secret|do-not-copy/.test(JSON.stringify(report)));assert.deepEqual(report.events.map(e=>e.seq),[1,2,3,4,5]);r.start();assert.equal(r.status().recording,true);
});
test('ring expires old events and only accepts fixed vocabulary',()=>{let at=100000;const r=createTradingRecorder({wall:()=>at,mono:()=>at,preMs:10});r.record('action',{action:'place'});at+=20;r.record('secret-event',{action:'place'});r.record('request-end',{route:'https://private',statusCode:200});assert.equal(r.report().events.length,1);assert.equal(r.report().events[0].route,undefined);});

test('normalized relay envelopes preserve terminal lifecycle and position removal while omitting real identifiers',()=>{
 const {recordUserBatchRows}=require('./tradingDiagnostics');const r=createTradingRecorder();
 recordUserBatchRows(r,{orders:[{id:987654321,accountId:9999999,status:1,updatedAt:100,order:{id:987654321,type:1,side:'Sell',size:1,fillVolume:0,parentOrderId:8888888,linkedOrderId:7777777,limitPrice:3780}},{id:987654321,status:2,updatedAt:200,order:null,terminalDetails:{type:1,side:'Sell',size:1,fillVolume:1,limitPrice:3779}}],positions:[{id:6666666,createdAt:100,position:{side:'Long',size:2,averagePrice:3780}},{id:6666666,createdAt:100,position:null}]});
 const [a,b,c,d]=r.report().events;assert.equal(a.order,b.order);assert.equal(a.statusCode,1);assert.equal(b.fillVolume,1);assert.equal(b.terminal,true);assert.equal(c.size,2);assert.equal(d.position,c.position);assert.equal(d.size,0);assert.ok(!/987654321|9999999|8888888|7777777|6666666/.test(JSON.stringify(r.report())));
});

test('diagnostic reasons are allowlisted, never arbitrary provider text',()=>{
 const r=createTradingRecorder();r.record('order-rejection',{reasons:['ambiguousEnvelope','status','private-account-token'],rejectedOrders:2});r.record('stream-comparison',{status:'stream incomplete',reasons:['provider-order-rejections','order-link-fields','secret']});r.record('verify-end',{reason:'target-not-known-working'});
 const [a,b,c]=r.report().events;assert.deepEqual(a.reasons,['ambiguousEnvelope','status']);assert.deepEqual(b.reasons,['provider-order-rejections','order-link-fields']);assert.equal(c.reason,'target-not-known-working');
});

test('rejected price field diagnostics retain only type vocabulary and enum numbers',()=>{const r=createTradingRecorder();r.record('order-rejection',{orderStatus:8,orderType:1,limitPriceKind:'null',parentOrderIdKind:'number',stopPriceKind:'secret'});const e=r.report().events[0];assert.equal(e.orderStatus,8);assert.equal(e.limitPriceKind,'null');assert.equal(e.parentOrderIdKind,'number');assert.equal(e.stopPriceKind,undefined);});

test('whole native close trace distinguishes verified full close from stopped partial progress',()=>{const r=createTradingRecorder();r.record('verify-end',{outcome:'native-position-closed',completedSteps:2,totalSteps:2,currentQuantity:0});r.record('verify-end',{completedSteps:1,totalSteps:2,reason:'unverified-step',locked:true});const [a,b]=r.report().events;assert.equal(a.outcome,'native-position-closed');assert.equal(a.currentQuantity,0);assert.equal(b.completedSteps,1);assert.equal(b.reason,'unverified-step');assert.equal(b.currentQuantity,undefined);});

test('recording indicators observe only start and stop; closing a view does not stop or reset recording',()=>{
 const r=createTradingRecorder(),states=[],second=[];
 const unsubscribe=r.subscribeRecording(()=>states.push(r.isRecording()));
 const off=r.subscribeRecording(()=>second.push(r.isRecording()));
 const broken=r.subscribeRecording(()=>{throw Error('observer');});
 r.start();r.start();r.record('action',{action:'place'});assert.deepEqual(states,[true]);assert.deepEqual(second,[true]);
 unsubscribe();r.record('controls',{available:true});assert.equal(r.isRecording(),true);
 r.stop();r.stop();assert.deepEqual(second,[true,false]);assert.deepEqual(states,[true]);
 assert.equal(r.report().events.some(e=>e.event==='action'),true);
 r.record('market',{marketPrice:100});assert.equal(r.report().events.at(-1).event,'recording-stop');
 off();broken();r.start();assert.deepEqual(second,[true,false]);
});


test('bounded diagnostic tail captures delayed evidence and cannot stop a newer capture',()=>{
 let at=0,timer=null,delay=null;const r=createTradingRecorder({wall:()=>at,mono:()=>at,setTimer:(fn,ms)=>{timer=fn;delay=ms;return 1;},clearTimer:()=>{timer=null;}});
 r.start();const finish=r.deferStop(90000);assert.equal(delay,60000);assert.equal(r.isRecording(),true);
 at=5000;r.record('late-verify-end',{operation:2,outcome:'native-target-filled',locked:false,targetRepricedWorking:true});finish();
 assert.equal(r.isRecording(),false);assert.equal(timer,null);assert.equal(r.report().events.at(-2).targetRepricedWorking,true);
 r.start();finish();assert.equal(r.isRecording(),true);r.deferStop(1000);const expire=timer;at+=1000;expire();assert.equal(r.isRecording(),false);
 r.start();expire();assert.equal(r.isRecording(),true);r.stop();
});

test('native preflight diagnostics expose fixed reason and comparison vocabulary only',()=>{
 const r=createTradingRecorder();r.record('native-preflight',{operation:2,status:'different',reason:'native-order-event',reasons:['missing-linked-field','secret'],accountId:12345678});
 r.record('native-preflight',{status:'matched',reason:'native-direct-null-link'});
 const [a,b]=r.report().events;assert.equal(a.reason,'native-order-event');assert.deepEqual(a.reasons,['missing-linked-field']);assert.equal(a.accountId,undefined);assert.equal(b.reason,'native-direct-null-link');
});


test('relay diagnostic timings are bounded numeric fields and never expose raw identities',()=>{
 const {relayTimingFields}=require('./userRelayTiming'),r=createTradingRecorder();const t={version:1,sequence:2,emittedAt:1200,eventCount:2,firstHubAt:1000,lastHubAt:1100,observerMaxMs:5,fanoutMaxMs:8};
 r.record('relay-frame',{...relayTimingFields(t,1190,2),secret:'private',accountId:987654321});r.record('relay-projected',{relaySequence:2,durationMs:3});r.record('local-request',{localAction:'reserve',durationMs:4,status:'ok'});
 const [a,b,c]=r.report().events;assert.equal(a.serverQueueMaxMs,200);assert.equal(a.serverQueueLastMs,100);assert.equal(a.relayWallDeltaMs,-10);assert.equal(b.durationMs,3);assert.equal(c.localAction,'reserve');assert.ok(!/private|987654321/.test(JSON.stringify(r.report())));
});


test('local timing only accepts bounded numeric headers; absent instrumentation is harmless',()=>{
 const {localTimingFields}=require('./tradingDiagnostics');
 assert.deepEqual(localTimingFields(new Response('{}',{headers:{'X-RR-Server-Ms':'3.125','X-RR-Handler-Ms':'1.000'}})),{serverMs:3.125,handlerMs:1});
 assert.deepEqual(localTimingFields({headers:{get:()=>null}}),{});
 for(const value of ['-1','Infinity','0x10','private','1e3','999999999',''])assert.deepEqual(localTimingFields({headers:{get:()=>value}}),{});
 const r=createTradingRecorder();r.record('local-request',{localAction:'reserve',serverMs:3,handlerMs:1});assert.equal(r.report().events[0].serverMs,3);
});

test('local phase diagnostics retain only bounded timing, status, and enumerated gesture origin',()=>{
 const r=createTradingRecorder();
 r.record('browser-lock',{durationMs:83,status:'ok',stage:'mutation-lock',secret:'private'});
 r.record('preview-core',{durationMs:1,stage:'native-preview-core',operation:7,source:'reviewed-rest'});
 r.record('action',{action:'close',gesture:'chart-position-x',operation:8});
 r.record('action',{gesture:'private'});
 r.record('recovery',{component:'managed-poll-wake',status:'wake'});
 const [a,b,c,d,e]=r.report().events;assert.equal(a.durationMs,83);assert.equal(a.stage,'mutation-lock');assert.equal(b.stage,'native-preview-core');assert.equal(b.source,'reviewed-rest');assert.equal(c.gesture,'chart-position-x');assert.equal(d.gesture,undefined);assert.equal(e.component,'managed-poll-wake');assert.doesNotMatch(JSON.stringify(r.report()),/private/);
});

test('relay transport and market gate diagnostics omit arbitrary error messages and identity fields',()=>{
 const r=createTradingRecorder();
 r.record('relay-transport',{transport:'websocket',stage:'socket-upgrade',reason:'socket-network',status:'unavailable',closeCode:1006,durationMs:27,message:'private'});
 r.record('controls',{reason:'market-no-observation',marketReady:false});
 r.record('relay-transport',{stage:'private',reason:'private'});
 const [a,b,c]=r.report().events;assert.equal(a.closeCode,1006);assert.equal(a.reason,'socket-network');assert.equal(b.reason,'market-no-observation');assert.equal(c.reason,undefined);assert.doesNotMatch(JSON.stringify(r.report()),/private/);
});

test('managed account readiness diagnostics retain fixed fault categories only',()=>{
 const r=createTradingRecorder();
 for(const reason of ['managed-revision','managed-age','managed-expired','managed-provider-cooldown','managed-clock','managed-invalid-observation','managed-no-observation','managed-not-current','private'])r.record('managed-account',{ready:false,reason,accountId:12345678});
 assert.deepEqual(r.report().events.map(e=>e.reason),['managed-revision','managed-age','managed-expired','managed-provider-cooldown','managed-clock','managed-invalid-observation','managed-no-observation','managed-not-current',undefined]);
 assert.doesNotMatch(JSON.stringify(r.report()),/private|12345678/);
});

test('manual trading phase timings are exported without journal observation contents',()=>{
 const r=createTradingRecorder();
 r.record('ack',{operation:1,actionToAckMs:420,submitToAckMs:300,drawingCaptureMs:12,drawings:[{text:'private'}],strategy:{name:'private'}});
 r.record('verify-end',{operation:1,actionToVerificationMs:680,submitToVerificationMs:560});
 const [ack,verified]=r.report().events;
 assert.equal(ack.actionToAckMs,420);assert.equal(ack.submitToAckMs,300);assert.equal(ack.drawingCaptureMs,12);
 assert.equal(verified.actionToVerificationMs,680);assert.equal(verified.submitToVerificationMs,560);
 assert.doesNotMatch(JSON.stringify(r.report()),/private|drawings|strategy/);
});
test('what just happened is never replaced by an older recording',()=>{
 let ms=0;const trace=createTradingRecorder({wall:()=>1000+ms,mono:()=>ms,preMs:1000});
 assert.equal(trace.status().recorded,false);trace.start();trace.record('submit-start');trace.stop();assert.equal(trace.status().recorded,true);
 ms=5000;trace.record('submit-error');
 assert.deepEqual(trace.report({recent:true}).events.map(e=>e.event),['submit-error']);assert.ok(trace.report().events.some(e=>e.event==='submit-start'));
});
