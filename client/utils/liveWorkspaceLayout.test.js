const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compatibleLiveLayout,loadLiveWorkspaceLayout,saveLiveWorkspaceLayout}=require('./liveWorkspaceLayout');
test('Live layout restores only exact subscribed symbols and uses a separate profile endpoint',async()=>{
 const layout={cells:[{symbol:'DEMO ES'},{symbol:'DEMO MNQ'}]};
 assert.equal(compatibleLiveLayout(layout,[{displaySymbol:'DEMO ES'}]),null);
 assert.equal(compatibleLiveLayout(layout,[{displaySymbol:'DEMO ES'},{displaySymbol:'DEMO MNQ'}]),layout);
 const calls=[],request=async(url,options)=>{calls.push([url,options]);return {ok:true,json:async()=>({layout})};};
 await loadLiveWorkspaceLayout(request,'demo');await saveLiveWorkspaceLayout(request,'provider',layout);
 assert.equal(calls[0][0],'/api/backtesting/live-layout/demo');
 assert.equal(calls[1][0],'/api/backtesting/live-layout/provider');
 assert.equal(calls[1][1].method,'PUT');
});

test('layout autosave skips unchanged state, retries failure, and serializes writes',async()=>{
 const {createLiveLayoutSaver}=require('./liveWorkspaceLayout');
 const calls=[];let fail=true;const saver=createLiveLayoutSaver(async value=>{calls.push(value);if(fail)throw Error('offline');});
 const a={cells:[{symbol:'MNQZ6'}]},b={cells:[{symbol:'MGCG7'}]};
 saver.seed(a);assert.equal(await saver.save(a),true);assert.equal(calls.length,0);
 await assert.rejects(saver.save(b),/offline/);fail=false;
 await Promise.all([saver.save(b),saver.save(b)]);assert.equal(calls.length,2);
 assert.equal(await saver.save(b),true);assert.equal(calls.length,2);
});

test('provider chart grid remains mounted and measurable, but invisible and inert until layout restore completes',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/LiveMirrorWorkspace.jsx'),'utf8');
 assert.match(source,/\{chartReady\?<div[^>]*aria-busy=\{!gridReady\}/);
 assert.match(source,/<div inert=\{!gridReady\}[^>]*opacity-0 pointer-events-none[^>]*>\s*<ChartGrid/);
 assert.match(source,/onReady=\{setGridReady\}/);
 assert.match(source,/\{!gridReady&&<div[\s\S]*?Retry chart layout[\s\S]*?Restoring chart layout/);
});


test('startup prefers an exact saved symbol, skips unused MNQ and falls back for unavailable layouts',()=>{
 const {selectLiveStartupMarket}=require('./liveWorkspaceLayout');
 const mnq={displaySymbol:'MNQZ6',instrument:'MNQ',contract:{activeContract:true}};
 const mgc={displaySymbol:'MGCG7',instrument:'MGC',contract:{activeContract:true}};
 assert.equal(selectLiveStartupMarket([mnq,mgc],{cells:[{symbol:'MGCG7'},{symbol:'MGCG7'}]}),mgc);
 assert.equal(selectLiveStartupMarket([mnq,mgc],{cells:[{symbol:'MGCG7'},{symbol:'MGCM7'}]}),mnq);
 assert.equal(selectLiveStartupMarket([mnq,mgc],null),mnq);
 assert.equal(selectLiveStartupMarket([],null),undefined);
});

 test('mobile layout keeps active chart visual state and never duplicates shared drawings',()=>{
 const {mobileLiveLayout}=require('./liveWorkspaceLayout');
 const a={symbol:'MNQ',timeframe:'1m',chart:{drawings:[{id:'x'}]}},b={symbol:'MGC',timeframe:'15m',indicatorLegendCollapsed:true,chart:{indicators:[{id:'ema'}],drawings:[{id:'y'}],hostReplayView:{offset:20}}};
 const mobile=mobileLiveLayout({layout:'1x2',active:1,cells:[a,b],rrDrawings:{MNQ:a.chart.drawings}});
 assert.equal(mobile.layout,'1x1');assert.equal(mobile.active,0);assert.equal(mobile.cells.length,1);assert.equal(mobile.cells[0].timeframe,'15m');assert.equal(mobile.cells[0].indicatorLegendCollapsed,true);assert.deepEqual(mobile.cells[0].chart.indicators,[{id:'ema'}]);assert.deepEqual(mobile.cells[0].chart.drawings,[]);assert.deepEqual(mobile.rrDrawings,{});assert.equal(b.chart.drawings.length,1);
 });
 test('mobile Live uses profile persistence instead of skipping load/save',()=>{
 const fs=require('node:fs'),path=require('node:path'),source=fs.readFileSync(path.join(__dirname,'../components/pages/LiveMirrorWorkspace.jsx'),'utf8');
 assert.match(source,/layoutKind=mobile\?'provider-mobile':'provider'/);assert.match(source,/loadLiveWorkspaceLayout\(authFetch,layoutKind/);assert.match(source,/saveLiveWorkspaceLayout\(authFetch,layoutKind/);assert.doesNotMatch(source,/if\(mobile\)return;|if\(mobile\)\{setLayout\(null\)/);
 });
