const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'../components/',p),'utf8');
test('both replay versions share the Today panel; only practice offers Month and Account scopes',()=>{
 const panel=read('shared/ReplayStatisticsPanel.jsx'),legacy=read('pages/BacktestingReplayWorkspace.jsx'),multi=read('pages/PersistentMultiMarketWorkspace.jsx');
 assert.ok(panel.includes("const statsScope=practice?chosenScope:'today'"));
 assert.ok(panel.includes('{practice&&<div'));
 assert.ok(panel.includes("practice?'Practice statistics':'Backtest statistics'"));
 assert.ok(!panel.includes('Backtest statistics · Today'));
 for(const label of ['Closed trades','Win rate','Profit factor','Average win','Average loss','Wins / losses / BE'])assert.ok(panel.includes(label));
 assert.ok(legacy.includes('<ReplayStatisticsPanel session={session}'));
 assert.ok(multi.includes('<ReplayStatisticsPanel session={session} closedTrades={state.trades} openBooks={state.books} replayTime={state.clock-1}'));
});
