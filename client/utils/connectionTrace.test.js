const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createConnectionTrace}=require('./connectionTrace');
const {createTradingRecorder}=require('./tradingDiagnostics');
test('the report shows the first request after a wake and slow ones, without addresses',()=>{
 const r=createTradingRecorder(),t=createConnectionTrace({origin:'https://rr.test',record:r.record});
 const entry=(duration,over={})=>({name:'https://rr.test/api/live/mirror?x=1',nextHopProtocol:'h2',connectStart:5,connectEnd:5,duration,...over});
 t.see(entry(100,{name:'https://other.test/api/x'}));t.see(entry(100,{name:'https://rr.test/assets/a.js'}));
 t.see(entry(120));t.see(entry(90));t.see(entry(26000));t.wake();t.see(entry(80,{nextHopProtocol:'http/1.1',connectEnd:9}));t.wake();t.see(entry(70,{nextHopProtocol:''}));
 const events=r.report().events;
 assert.deepEqual(events.map(e=>[e.httpVersion,e.connectionReused,e.durationMs]),[['h2',true,120],['h2',true,26000],['http/1.1',false,80],[undefined,undefined,70]]);
 assert.doesNotMatch(JSON.stringify(events),/rr\.test|mirror/);
});
