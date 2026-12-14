const test=require('node:test'),assert=require('node:assert/strict');
const {readMobileChartPreferences,widgetTimeframeFavorites,toggleWidgetTimeframeFavorite,availableToolFavorites,toggleToolFavorite,supportedToolGroups,TOOLS,TOOL_GROUPS}=require('./mobileChartControls');
test('old mobile timeframe preferences are ignored without losing drawing preferences',()=>{
 assert.deepEqual(readMobileChartPreferences('invalid'),{favoriteTools:TOOLS.map(([id])=>id),tool:'horizontalLine'});
 assert.deepEqual(readMobileChartPreferences({favorites:['1m','bad','1m'],tool:'rectangle'}),{favoriteTools:TOOLS.map(([id])=>id),tool:'rectangle'});
});
test('phone picker reads current native pins, edits the same list, and filters only unsupported intervals',()=>{
 const allowed=['1m','3m','5m','15m','30m','1h','2h','4h','1d'];
 let pins=['1m','5m','15m','1h','4h','1d','1w'];
 const widget={getTimeframeFavorites:()=>pins.slice(),setTimeframeFavorite:(tf,on)=>{pins=on?[...pins,tf]:pins.filter(x=>x!==tf);}};
 assert.deepEqual(widgetTimeframeFavorites(widget,allowed),['1m','5m','15m','1h','4h','1d']);
 pins=pins.filter(tf=>tf!=='15m');
 assert.deepEqual(widgetTimeframeFavorites(widget,allowed),['1m','5m','1h','4h','1d']);
 assert.equal(toggleWidgetTimeframeFavorite(widget,'15m',allowed),true);
 assert.ok(pins.includes('15m'));
 assert.equal(toggleWidgetTimeframeFavorite(widget,'1w',allowed),false);
 assert.ok(pins.includes('1w'));
 pins=['1m'];assert.equal(toggleWidgetTimeframeFavorite(widget,'1m',allowed),false);
 assert.deepEqual(widgetTimeframeFavorites(widget,[]),[]);
 assert.deepEqual(widgetTimeframeFavorites(null,allowed),[]);
 pins=[];assert.deepEqual(widgetTimeframeFavorites(widget,allowed),[]);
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
