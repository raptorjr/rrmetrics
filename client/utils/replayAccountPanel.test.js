const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'../components/',p),'utf8');
test('both persistent replay workspaces use the original grouped account selector without a separate manual Save button',()=>{
 const panel=read('shared/ReplayAccountPanel.jsx'),legacy=read('pages/BacktestingReplayWorkspace.jsx'),multi=read('pages/PersistentMultiMarketWorkspace.jsx');
 assert.match(panel,/data-replay-account-group="true"/);
 assert.ok(panel.indexOf('<select')<panel.indexOf("['Starting',startingBalance]"));
 assert.match(panel,/sessions.filter\(s=>s.id!==session.id\)/);
 for(const workspace of [legacy,multi])assert.match(workspace,/<ReplayAccountPanel session=\{session\}/);
 const header=multi.slice(multi.indexOf('<TradingWorkspaceHeader'),multi.indexOf('{saveError&&'));
 assert.match(read('shared/TradingWorkspaceLayout.jsx'),/<header className=/);
 assert.doesNotMatch(header,/>Save<\/button>/);
 assert.match(header,/onClick=\{exit\}/);
 assert.match(header,/totals.balance-accountStart/);
 assert.match(header,/onClick=\{toggleFullscreen\}/);
 assert.match(multi,/setInterval\(\(\)=>\{if\(visibleRef.current&&!closing.current&&readyNow\(\)&&!lock.current\)void saveRef.current\(false\);\},5000\)/);
 assert.match(multi,/if\(!await save\(true\)\)return;\s*await leaveFullscreen\(\);await onSwitchSession\(id\)/);
});
