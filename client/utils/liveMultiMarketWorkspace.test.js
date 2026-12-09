const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
test('Live grid uses supplied live series, not historical replay, and keeps paper scoped to its contract',()=>{
 const grid=read('../components/pages/ReplayTradeCanvasGrid.jsx'),workspace=read('../components/pages/LiveChartWorkspace.jsx');
 assert.match(grid,/if\(liveMode\)\{if\(supplied\?\.market&&Array\.isArray\(supplied\.candles\)\)return supplied;[\s\S]*?loadLiveSeries[\s\S]*?throw Error/);
 assert.match(grid,/for\(const symbol of liveMode\?\[\]:layoutSymbols/);
 assert.match(grid,/if\(!liveMode&&!freshLayout\)/);
 assert.match(grid,/gridRevision,liveMode\?marketSeries:null\]/);
 assert.match(workspace,/marketSeries=\{marketSeries\} providerOverlays=\{providerProjection\.bySymbol\} demoProviderMode=\{demoProviderMode\} onMarketFocus=\{setFocusedKey\}/);
 assert.match(workspace,/onTrade:\(t,root\)=>\{if\(session\.current!==controller\)return;if\(demo\)accountSelection\.current\.trade\(t\);if\(root===symbol\)paper\.onTrade\(t\)/);
 assert.match(workspace,/paperFocused\?<TradingOrderPanel/);
 assert.match(workspace,/focused\?\.key!==market\?\.key/);
});

test('provider overlays never expand host execution permission',()=>{
 const grid=read('../components/pages/ReplayTradeCanvasGrid.jsx');
 assert.match(grid,/const canInteract=widget=>\(isExecution\(widget\)\|\|\(liveMode&&\(liveRef\.current\.demoProviderMode/);
 assert.match(grid,/liveRef.current.practiceProviderMode&&liveRef.current.providerOverlays\?\.\[widget.getSymbol\(\)\]\?\.practiceEditable/);
 assert.match(grid,/if\(liveMode&&!paperMode\)\{[\s\S]*?applyReadOnlyAccountOverlay[\s\S]*?return;/);
 assert.match(grid,/if\(allowed\)interactionRef\.current\[/);
 assert.match(grid,/if\(liveMode\)\{chart\.setFeatures\(\{trading:true\}\);chart\.setTradingLocked\(false\);\}/);
});

test('Demo uses the shared account-wide panels and per-contract fill history',()=>{
 const workspace=read('../components/pages/LiveChartWorkspace.jsx'),grid=read('../components/pages/ReplayTradeCanvasGrid.jsx');
 assert.match(workspace,/<OpenTradingPositions positions=\{providerTicket.positions\} orders=\{providerTicket.orders\}/);
 assert.match(workspace,/demoExecutionHistory=\{demoHistory\}/);
 assert.match(workspace,/actionTrace=\{demo\?actionTraceRef.current:null\}/);
 assert.match(grid,/demoHistory\?replayExecutionHistory\(demoHistory.trades,demoHistory.position,executionHistory\)/);
});
