const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createChartLoadDiagnostics,chartRequestDetails,safeChartServerTiming}=require('./liveChartLoadDiagnostics');
test('chart timing records relative clock, active requests and bounded records',()=>{
 let now=100;const d=createChartLoadDiagnostics(()=>now);
 const finish=d.start('REST queued request',{timeframe:'1d'});now=200;
 assert.equal(d.snapshot().pending[0].elapsedMs,100);
 now=600;finish({outcome:'ok',count:12});finish();
 assert.equal(d.snapshot().events[0].durationMs,500);assert.equal(d.snapshot().pending.length,0);
 for(let i=0;i<210;i++)d.mark('test');
 assert.equal(d.snapshot().events.length,200);assert.equal(d.snapshot().dropped,11);
});
test('request details and server timing expose only market metadata and safe timing fields',()=>{
 assert.deepEqual(chartRequestDetails('market-bars',{contractId:'MGC',history:{timeframe:'1d',dailyMode:'initial',before:100},token:'secret',connectionId:'secret'}),{operation:'history-page',contract:'MGC',timeframe:'1d',dailyMode:'initial'});
 assert.deepEqual(safeChartServerTiming({source:'provider',serverMs:510,providerMs:480,normalizeMs:2,secret:'x'}),{source:'provider',serverMs:510,providerMs:480,normalizeMs:2});
 assert.equal(safeChartServerTiming({source:'other'}),null);
});
