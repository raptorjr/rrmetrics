const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'../components/',p),'utf8');
test('both replay versions share the same Today, Month and Account controls and metric cards',()=>{
 const panel=read('shared/ReplayStatisticsPanel.jsx'),legacy=read('pages/BacktestingReplayWorkspace.jsx'),multi=read('pages/PersistentMultiMarketWorkspace.jsx');
 assert.ok(panel.includes("const [statsScope,setStatsScope]=useState('today')"));
 assert.ok(panel.includes("['today','month','account']"));
 assert.ok(panel.includes('month:practice?scopedStats.session:scopedStats.month(tradingDay)'));
 assert.ok(!panel.includes('{practice&&<div'));
 assert.ok(panel.includes('const views=Object.values(statisticsViews)'));
 assert.ok(panel.includes("practice?'Practice statistics':'Backtest statistics'"));
 assert.ok(!panel.includes('Backtest statistics · Today'));
 for(const label of ['Closed trades','Win rate','Profit factor','Average win','Average loss','Wins / losses / BE'])assert.ok(panel.includes(label));
 assert.ok(legacy.includes('<ReplayStatisticsPanel session={session}'));
 assert.ok(multi.includes('<ReplayStatisticsPanel session={session} closedTrades={state.trades} openBooks={state.books} replayTime={state.clock-1}'));
});
