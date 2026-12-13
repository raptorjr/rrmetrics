const test=require('node:test'),assert=require('node:assert/strict');
const {readMobileChartPreferences,availableFavorites,toggleFavorite,availableToolFavorites,toggleToolFavorite,supportedToolGroups,TOOLS,TOOL_GROUPS}=require('./mobileChartControls');
test('mobile preferences default safely, independent of desktop keys',()=>{
 assert.deepEqual(readMobileChartPreferences('invalid'),{favorites:['1m','5m','15m','30m','1h'],favoriteTools:TOOLS.map(([id])=>id),tool:'horizontalLine'});
 assert.deepEqual(readMobileChartPreferences({favorites:['1m','bad','1m'],tool:'rectangle'}),{favorites:['1m'],favoriteTools:TOOLS.map(([id])=>id),tool:'rectangle'});
});
test('favourites only show supported timeframes, retain other markets, never leave picker empty',()=>{
 let p=readMobileChartPreferences({favorites:['1m','5m'],tool:'ray'});
 assert.deepEqual(availableFavorites(p,['5m','15m']),['5m']);
 assert.equal(toggleFavorite(p,'5m',['5m','15m']),p);
 p=toggleFavorite(p,'15m',['5m','15m']);
 p=toggleFavorite(p,'5m',['5m','15m']);
 assert.deepEqual(p.favorites,['1m','15m']);
 assert.deepEqual(availableFavorites(p,['1h','4h']),['1h','4h']);
 assert.deepEqual(availableFavorites(p,[]),[]);
});
test('tool favourites migrate safely, reject duplicates and unknown IDs, and retain the last used tool independently',()=>{
 const p=readMobileChartPreferences({favorites:['5m'],favoriteTools:['rectangle','rectangle','bad','anchoredVWAP'],tool:'trendLine'});
 assert.deepEqual(p.favoriteTools,['rectangle','anchoredVWAP']);
 const next=toggleToolFavorite(p,'rectangle',['rectangle','anchoredVWAP']);
 assert.deepEqual(next.favoriteTools,['anchoredVWAP']);
 assert.equal(next.tool,'trendLine');
 assert.equal(toggleToolFavorite(next,'anchoredVWAP',['rectangle','anchoredVWAP']),next);
 assert.deepEqual(availableToolFavorites(next,['rectangle','eraser']),['rectangle','eraser']);
 assert.deepEqual(readMobileChartPreferences(JSON.stringify(next)),next);
});
test('drawing catalogue uses real descriptors and filters unsupported tools',()=>{
 assert.equal(TOOL_GROUPS.flatMap(g=>g.tools).length,77);
 const chart={getFeatures:()=>({drawings:true,drawingTools:['rectangle','anchoredVWAP','fake']}),getDrawingToolDescriptor:id=>id==='rectangle'?{}:null};
 assert.deepEqual(supportedToolGroups(chart).flatMap(g=>g.tools.map(([id])=>id)),['rectangle','eraser']);
 assert.deepEqual(supportedToolGroups({...chart,getFeatures:()=>({drawings:false})}),[]);
});
