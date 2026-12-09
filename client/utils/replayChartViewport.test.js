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

test('live viewport anchors preserve zoom and latest candle position despite a different history prefix',()=>{
 const {captureLiveViewAnchor,resolveLiveView,captureLiveGridViews}=require('./replayChartViewport');
 const view={barWidth:6,barSpacing:2,offset:700,plotWidth:300,priceRange:{min:90,max:110},autoScale:false};
 let bars=Array.from({length:120},(_,i)=>({time:1000+i*1000}));
 const chart={getData:()=>bars,isTimeAligned:()=>true,captureHostReplayView:()=>view};
 const widget={getChart:()=>chart,getSymbol:()=>'MGC',getTimeframe:()=>'1m'};
 const layout={cells:[{symbol:'MGC',timeframe:'1m',chart:{}}]};
 const captured=captureLiveGridViews(layout,[widget],new Map()),cell=captured.cells[0];
 assert.deepEqual(captureLiveViewAnchor(chart,view),{mode:'latest',index:119});
 bars=bars.slice(80);
 assert.deepEqual(resolveLiveView(chart,cell),{...view,offset:60});
 bars=Array.from({length:300},(_,i)=>({time:1000+i*1000}));
 assert.deepEqual(resolveLiveView(chart,cell),{...view,offset:2140});
});
test('live historical view waits for its timestamp and preserves saved view while loading',()=>{
 const {captureLiveViewAnchor,resolveLiveView,captureLiveGridViews}=require('./replayChartViewport');
 const view={barWidth:6,barSpacing:2,offset:240,plotWidth:160,priceRange:{min:90,max:110},autoScale:true};
 let bars=Array.from({length:120},(_,i)=>({time:1000+i*1000}));
 const chart={getData:()=>bars,isTimeAligned:()=>true,captureHostReplayView:()=>view};
 const widget={getChart:()=>chart,getSymbol:()=>'MGC',getTimeframe:()=>'5m'};
 const anchor=captureLiveViewAnchor(chart,view);assert.deepEqual(anchor,{mode:'time',index:40,time:41000});
 const cell={symbol:'MGC',timeframe:'5m',chart:{hostReplayView:view,rrLiveViewAnchor:anchor}};
 bars=bars.slice(80);assert.equal(resolveLiveView(chart,cell),null);
 assert.deepEqual(captureLiveGridViews({cells:[{...cell,chart:{}}]},[widget],new Map([[widget,cell]])).cells[0].chart,cell.chart);
 bars=Array.from({length:100},(_,i)=>({time:21000+i*1000}));
 assert.deepEqual(resolveLiveView(chart,cell),{...view,offset:80});
});
