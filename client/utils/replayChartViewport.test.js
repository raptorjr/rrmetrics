const {test}=require('node:test');
const assert=require('node:assert/strict');
const {restoreReplayGridViews}=require('./replayChartViewport');
function widget(symbol,timeframe,events){
 const chart={resize:()=>events.push(['resize',symbol]),restoreHostReplayView:view=>events.push(['restore',symbol,view.offset])};
 return {getChart:()=>chart,getSymbol:()=>symbol,getTimeframe:()=>timeframe};
}
test('each cell restores its own viewport after the entire grid has resized, including repeated symbols',async()=>{
 const events=[],widgets=[widget('NQ','1m',events),widget('GC','1m',events),widget('NQ','1m',events)];
 const layout={cells:[{symbol:'NQ',timeframe:'1m',chart:{hostReplayView:{offset:-30}}},{symbol:'GC',timeframe:'1m',chart:{hostReplayView:{offset:-180}}},{symbol:'NQ',timeframe:'1m',chart:{hostReplayView:{offset:-120}}}]};
 assert.equal(await restoreReplayGridViews({getWidgets:()=>widgets},layout,()=>true,async()=>events.push(['frame'])),true);
 assert.deepEqual(events,[['frame'],['frame'],['resize','NQ'],['resize','GC'],['resize','NQ'],['frame'],['restore','NQ',-30],['restore','GC',-180],['restore','NQ',-120]]);
});
test('legacy missing views and mismatched cells never apply a stale viewport',async()=>{
 const events=[],widgets=[widget('NQ','1m',events),widget('GC','5m',events),widget('NQ','1m',events)];
 const layout={cells:[{symbol:'NQ',timeframe:'1m',chart:{}},{symbol:'GC',timeframe:'1m',chart:{hostReplayView:{offset:2}}},{symbol:'GC',timeframe:'1m',chart:{hostReplayView:{offset:3}}}]};
 assert.equal(await restoreReplayGridViews({getWidgets:()=>widgets},layout,()=>true,async()=>{}),true);
 assert.ok(events.every(e=>e[0]==='resize'));
});
test('restoring a replaced or unmounted grid stops before applying views',async()=>{
 const events=[],widgets=[widget('NQ','1m',events)],layout={cells:[{symbol:'NQ',timeframe:'1m',chart:{hostReplayView:{offset:1}}}]};
 let frame=0;
 assert.equal(await restoreReplayGridViews({getWidgets:()=>widgets},layout,()=>frame<3,async()=>{frame++;}),false);
 assert.deepEqual(events,[['resize','NQ']]);
 frame=0;
 assert.equal(await restoreReplayGridViews({getWidgets:()=>widgets},layout,()=>false,async()=>{frame++;}),false);
 assert.deepEqual(events,[['resize','NQ']]);
});

test('explicit jumps preserve each chart frontier position, zoom and manual price range',async()=>{
 const {syncReplayJumpViews}=require('./replayChartViewport');
 const calls=[];
 function fixture(symbol,offset,count,autoScale){
  let length=count;
  const view={barWidth:6,barSpacing:2,offset,plotWidth:800,priceRange:{min:100,max:200},autoScale};
  const chart={captureHostReplayView:()=>view,getData:()=>({length}),restoreHostReplayView:next=>calls.push([symbol,next])};
  return {getChart:()=>chart,getSymbol:()=>symbol,getTimeframe:()=>'1h',setLength:n=>{length=n},view};
 }
 const a=fixture('GC',300,100,false),b=fixture('MNQ',-20,50,true);
 assert.equal(await syncReplayJumpViews([a,b],async()=>{a.setLength(250);b.setLength(20)},()=>true,()=>true),true);
 assert.deepEqual(calls,[['GC',{...a.view,offset:1500}],['MNQ',{...b.view,offset:-260}]]);
 calls.length=0;
 assert.equal(await syncReplayJumpViews([a,b],async()=>{},()=>false,()=>true),false);
 assert.deepEqual(calls,[]);
 assert.equal(await syncReplayJumpViews([a,b],async()=>{},()=>true,w=>w===a),true);
 assert.equal(calls.length,1);
});
