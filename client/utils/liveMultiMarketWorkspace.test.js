const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
test('Live grid uses supplied live series, not historical replay, and keeps paper scoped to its contract',()=>{
 const grid=read('../components/pages/ReplayTradeCanvasGrid.jsx'),workspace=read('../components/pages/LiveChartWorkspace.jsx');
 assert.match(grid,/if\(liveMode\)\{if\(supplied\?\.market&&Array\.isArray\(supplied\.candles\)\)return supplied;throw Error/);
 assert.match(grid,/for\(const symbol of liveMode\?\[\]:layoutSymbols/);
 assert.match(grid,/if\(!liveMode&&!freshLayout\)/);
 assert.match(grid,/gridRevision,liveMode\?marketSeries:null\]/);
 assert.match(workspace,/marketSeries=\{marketSeries\} onMarketFocus=\{setFocusedKey\}/);
 assert.match(workspace,/onTrade:\(t,root\)=>\{if\(session\.current===controller&&root===symbol\)paper\.onTrade\(t\)/);
 assert.match(workspace,/paperFocused\?<TradingOrderPanel/);
 assert.match(workspace,/focused\?\.key!==market\?\.key/);
});
