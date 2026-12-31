const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'../components/',p),'utf8');
test('both replay versions share the same Today, Month and Account controls and metric cards',()=>{
 const panel=read('shared/ReplayStatisticsPanel.jsx'),legacy=read('pages/BacktestingReplayWorkspace.jsx'),multi=read('pages/PersistentMultiMarketWorkspace.jsx');
 assert.ok(panel.includes("const [localScope,setLocalScope]=useState('today')"));
 assert.ok(panel.includes('const statsScope=period??localScope'));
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

test('Live statistics source details stay in the label tooltip and scope switches reserve the same optional metric row',()=>{
 const panel=read('shared/ReplayStatisticsPanel.jsx');
 assert.ok(panel.includes('const liveSourceTooltip=[liveLabel,'));
 assert.ok(panel.includes('Stored executions only; new trades appear after import.'));
 assert.ok(panel.includes("title={liveSourceTooltip}"));
 assert.ok(!panel.includes('rollover\'?') && panel.includes('{sourceProblem&&<p'),'only a problem with the figures is spelled out');
 assert.ok(!panel.includes('{monitorOnly&&imported&&<p'));
 assert.ok(panel.includes('const reserveLiveClosedPnl=monitorOnly&&views.some(liveNeedsClosedPnl);'));
 assert.ok(panel.includes('(reserveClosedPnl||reserveLiveClosedPnl)'));
 assert.ok(panel.includes("aria-hidden={!showClosedPnl}"));
 assert.ok(panel.includes("(showClosedPnl?'':'invisible')"));
 assert.ok(panel.includes('Partial imported history'));
 assert.ok(panel.includes('costs incomplete'));
});
