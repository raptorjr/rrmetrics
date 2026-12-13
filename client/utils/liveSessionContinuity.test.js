const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
test('Live has one stable host outside page switching and display preference loading',()=>{
 const app=read('../trades.jsx'),page=read('../components/pages/LivePage.jsx'),workspace=read('../components/pages/LiveChartWorkspace.jsx');
 assert.equal((app.match(/<LivePage\b/g)||[]).length,1);
 assert.match(app,/const \[liveVisited,setLiveVisited\]=useState\(currentPage==='live'\)/);
 assert.match(app,/if\(page==='live'\)setLiveVisited\(true\)/);
 assert.match(app,/case 'live':\s*return null/);
 assert.match(app,/\{liveVisited&&<div hidden=\{currentPage!=='live'\|\|displayPreferences\.loading\}><LivePage/);
 assert.doesNotMatch(app,/liveLeaveGuard/);
 assert.match(page,/<LiveAccountMirror [^>]*visible=\{visible\} onActivity=\{noopActivity\}\/>/);
 assert.doesNotMatch(page,/<LiveChartWorkspace|<Diagnostics/);
 const mirror=read('../components/pages/LiveAccountMirror.jsx');
 assert.doesNotMatch(mirror,/if\(!visible\)return null/);
 assert.ok(mirror.includes('sessions.current.get(s.id)!==s||s.running'));
 assert.match(workspace,/const paper=usePaperTrading\(\)/);
 assert.match(workspace,/if\(!visible\)return null/);
 assert.match(workspace,/captureRef=\{captureRef\} restoreLayout=\{saved\.current\}/);
 assert.match(workspace,/layoutCache\.current\?\.generation===generation&&layoutCache\.current\?\.contractId===contractId/);
});
test('tab visibility is not an execution guard; actual interruptions and tab-close protection remain',()=>{
 const hook=read('usePaperTrading.js'),panel=read('../components/shared/TradingOrderPanel.jsx');
 assert.doesNotMatch(hook,/visibilityState|visibilitychange|Browser was hidden|leaveGuard/);
 assert.match(hook,/now-last\.receivedAt>=FRESH_MS/);
 assert.match(hook,/checkPaperStream\(stateRef\.current,previous,t,now\)/);
 assert.match(hook,/beforeunload/);
 assert.match(panel,/suspension&&<div className="absolute inset-0/);
 assert.match(panel,/disabled=\{!canResume\}[\s\S]*?onClick=\{resume\}/);
 assert.match(panel,/suspension[\s\S]*?Cancel pending order/);
});
test('continuous fresh transactions execute entry and protection with no mounted chart; actual gap still suspends',()=>{
 const {createPaperSession,submitPaperOrder,modifyPaperLevels,checkPaperStream,advancePaperTrade}=require('./paperExecution');
 const base=Date.parse('2026-12-02T12:00:00Z'),contractId='RR-DEMO:MNQ';
 const tick=(offset,price)=>({ms:base+offset,receivedAt:base+offset,price,contractId});
 let previous=tick(0,100),s=createPaperSession(contractId,{tickSize:.25,pointValue:2,decimals:2});
 s=submitPaperOrder(s,{type:'market',direction:'long',quantity:1},previous,base+1).state;
 const receive=t=>{
  const result=checkPaperStream(s,previous,t,t.receivedAt);s=result.state;
  if(result.accepted){previous=t;s=advancePaperTrade(s,t,t.receivedAt);}
 };
 receive(tick(250,100));
 assert.equal(s.position.entryPrice,100);
 s=modifyPaperLevels(s,s.position.id,{stopPrice:98,targetPrice:102},previous,base+251).state;
 // Navigation is not an event in the execution engine. Stream continues.
 receive(tick(500,101));receive(tick(750,102));
 assert.equal(s.position,null);assert.equal(s.trades.length,1);assert.equal(s.trades[0].pnl,4);
 s=submitPaperOrder(s,{type:'market',direction:'long',quantity:1},previous,base+751).state;
 receive(tick(17000,103));
 assert.ok(s.pausedReason);assert.equal(s.position,null);assert.ok(s.pendingOrder);
});
