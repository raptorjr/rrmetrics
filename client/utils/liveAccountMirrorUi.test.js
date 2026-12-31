const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
test('normal Live has trusted access, independent provider connections and explicit read-only transports',()=>{
 const page=read('../components/pages/LivePage.jsx'),mirror=read('../components/pages/LiveAccountMirror.jsx'),routes=read('../../server/src/routes/live.ts');
 assert.match(page,/return <LiveAccountMirror [^>]*visible=\{visible\}/);
 assert.doesNotMatch(page,/<LiveChartWorkspace/);
 const access=read('liveAccess.js');
 assert.match(mirror,/await readLiveConnections\(controller.signal\)/);
 assert.match(mirror,/await readLiveConnections\(\)/);
 assert.ok(access.includes("boundedRead('connections',signal,timeoutMs,child=>liveRequest('connections',null,{},child,fetcher))"));
 assert.ok(mirror.includes("liveRequest('mirror',null,{connectionId:s.id,managed:true,enroll:!s.managed,transport:s.mode,knownVersion:s.managedVersion,...focusFor(s)}"));
 // The selected account goes with each account request, so the server reads it every time.
 assert.match(mirror,/const focusFor=s=>focusRef\.current\.connectionId===s\.id&&Number\.isSafeInteger\(focusRef\.current\.accountId\)\?\{focusAccountIds:\[focusRef\.current\.accountId\]\}:\{\};/);
 assert.ok(mirror.includes("liveRequest('selection',null,value)"));
 assert.ok(mirror.includes("if(s.mode!=='websocket'"));
 assert.ok(mirror.includes("readMirrorEvents(null,s.id"));
 assert.ok(mirror.includes("readMarketEvents(null,connectionId"));
 assert.ok(mirror.includes("sessions=useRef(new Map())"));
 assert.ok(mirror.includes("Connections{active"));
 assert.ok(mirror.includes("AppModal title=\"Unlock Live\""));
 assert.ok(routes.includes("body?.transport!=='websocket'"));
 assert.ok(routes.includes("httpOnly:true"));
 assert.doesNotMatch(mirror,/liveRequest\('session'|startDemoSession|startMarketSession|Order\/place|Order\/cancel/);
});
test('the phone ticket has no title; the desktop ticket keeps the market name',()=>{
 const ticket=read('../components/shared/TradingOrderPanel.jsx');
 assert.match(ticket,/\{phone\?headerAction&&<div className="rr-ticket-corner">\{headerAction\}<\/div>:<div [^>]*><h3 [^>]*>Order entry\{marketLabel/);
 assert.match(read('../components/pages/PracticeEntryTicket.jsx'),/<TradingOrderPanel phone=\{mobile\}/);
 assert.match(read('../components/pages/LiveMirrorWorkspace.jsx'),/<TradingOrderPanel readOnly phone=\{mobile\}/);
 assert.match(read('../components/pages/FrozenDemoWorkspace.jsx'),/<TradingOrderPanel phone=\{mobile\}/);
});
test('every trading panel has one design; only the order title depends on the phone',()=>{
 for(const name of ['OpenTradingPositions','ReplayRiskPanel','ReplayStrategyPanel','ReplayStatisticsPanel'])assert.doesNotMatch(read('../components/shared/'+name+'.jsx'),/\bphone\b[=&?)]/,name);
 for(const name of ['PersistentMultiMarketWorkspace','BacktestingReplayWorkspace'])assert.match(read('../components/pages/'+name+'.jsx'),/<TradingOrderPanel marketLabel=/,name);
 // Problems with the figures stay visible.
 assert.match(read('../components/shared/ReplayStatisticsPanel.jsx'),/\{sourceProblem&&<p/);
 assert.ok(read('../components/pages/LiveMirrorWorkspace.jsx').includes('{historyError&&historyKnown&&'));
});
test('Live and Virtual use the same workspace geometry and shared ticket/account/position components',()=>{
 const virtual=read('../components/pages/PersistentMultiMarketWorkspace.jsx'),live=read('../components/pages/LiveMirrorWorkspace.jsx'),ticket=read('../components/shared/TradingOrderPanel.jsx'),positions=read('../components/shared/OpenTradingPositions.jsx');
 for(const code of [virtual,live])for(const tag of ['TradingWorkspaceHeader','TradingWorkspaceBody','TradingWorkspaceHistory','ReplayAccountPanel','TradingOrderPanel','OpenTradingPositions'])assert.ok(code.includes('<'+tag),tag);
 assert.match(live,/const accountProps=\{[^\n]*providerAccounts:accounts/);
 assert.match(live,/<ReplayAccountPanel \{\.\.\.accountProps\} part="selector"\/>/);
 assert.match(live,/<ReplayAccountPanel \{\.\.\.accountProps\} part=\{mobile\?"summary":"all"\}\/>/);
 assert.match(live,/<TradingOrderPanel readOnly/);
 assert.match(live,/<OpenTradingPositions positions=\{positions\} orders=\{orders\} readOnly/);
 assert.match(live,/mirrorMarketRows\(view,focused\?\.id,chartReady&&activeMarket\?spec\.decimals:marketDecimals\(focused\?\.id\?\?focused\?\.root\)\)/);
 assert.match(ticket,/<fieldset disabled=\{readOnly\}/);
 assert.match(positions,/if\(!readOnly\|\|manageProvider\)onClose/);
 assert.match(positions,/if\(!readOnly\|\|manageProvider\)onCancel/);
 assert.doesNotMatch(live,/liveRequest\(|paperMode|demoProviderMode/);
 assert.ok(live.includes("onPositionModify={(p,k)=>chartAction('position',p,k)}"));
 assert.ok(live.includes("name==='position'&&grouped.nativeCompact"));
 assert.ok(live.includes('compactPositionMoveIntent(grouped,payload,currentSeries?.price)'));
 assert.match(live,/practiceProviderName\(account.name\)/);
 assert.match(live,/!practiceEditable\|\|a\?\.contractId!==key\|\|a.accountId!==account\?\.id/);
 assert.match(live,/practiceEnabled&&practiceAccess===practiceKey/);
 const practice=read('../components/pages/PracticeEntryTicket.jsx');
 assert.match(practice,/createGuardedPracticeEntry\(\{guard,management:true/);
 assert.match(practice,/manageProvider=\{connected\}/);
 assert.match(live,/<ChartGrid [\s\S]*?liveMode[\s\S]*?markets=\{chartData.markets\}/);
 assert.match(live,/onMarketFocus=\{setChartFocus\}/);
});

test('loading or disconnected Live chart has no fallback market selector or delivery label and fills available space',()=>{
 const live=read('../components/pages/LiveMirrorWorkspace.jsx');
 const fallback=live.slice(live.indexOf('</div>:<>'),live.indexOf('{chartReady&&gridReady&&'));
 assert.doesNotMatch(fallback,/Selected market|Delivery not yet observed|No observed contracts|<select/);
 assert.doesNotMatch(live,/Delivery not yet observed/);
 // "Unlock Live" only when access is known to be missing, not while checking.
 assert.match(fallback,/\{restoring\?'Checking access…':locked\?'Unlock Live':layoutError\|\|chartStatus\}/);
 assert.match(fallback,/Retry charts/);
 assert.match(fallback,/<div className="relative flex flex-1 min-w-0 min-h-0 items-center justify-center/);
});

test('provider live UI uses native chart status, with technical controls moved to Technical details',()=>{
 const live=read('../components/pages/LiveMirrorWorkspace.jsx'),mirror=read('../components/pages/LiveAccountMirror.jsx');
 assert.match(live,/liveMode hostStatus hostStatusAt/);
 assert.doesNotMatch(live,/>Save layout<|Bars received \{/);
 assert.match(mirror,/const technicalDetails=current&&/);assert.match(live,/technical=\{technicalDetails\}/);
 assert.match(mirror,/>Refresh accounts<\/button>/);
 assert.match(live,/>Replace saved layout<\/button>/);
 const {workspaceChartFeatures}=require('./workspaceChartFeatures');
 assert.equal(workspaceChartFeatures(false,false,true)['statusBar.connection'],false);
 assert.equal(workspaceChartFeatures(true,false,true)['statusBar.connection'],false);
 assert.equal(workspaceChartFeatures(true,false,true)['statusBar.market'],true);
});

test('technical history details are confined to Technical details; completed research controls are retired',()=>{
 const live=read('../components/pages/LiveMirrorWorkspace.jsx'),mirror=read('../components/pages/LiveAccountMirror.jsx');
 assert.match(live,/drawingDiagnosticsRef=\{drawingDiagnosticsRef\}/);
 assert.doesNotMatch(live,/Continuous 1D \/ 1h history from|Local history archive · Backfill cursor/);
 assert.match(mirror,/Historical data<\/p>/);
 assert.match(mirror,/chartDetails\.archiveProgress\.backfillBefore/);
 // Retired by the owner on 2026-12-18; the remaining diagnostics show only with developer tools on.
 assert.match(read('../components/shared/ChartOptionsMenu.jsx'),/developerTools&&technical&&<Row label="Technical details"/);
 assert.doesNotMatch(mirror,/device check|Practice execution/);
 assert.match(mirror,/>Copy chart loading timings<\/button>/);
 assert.match(mirror,/>Register verified MGC history<\/button>/);
 assert.match(mirror,/>Register verified MNQ history<\/button>/);
 assert.doesNotMatch(mirror,/>Copy User Hub diagnostics<|Compare daily session|>Check daily session<|>Copy drawing details<|>Check Thanksgiving candles<|>Compare MGC intraday rollover<|>Check intraday retention<|>Check MNQ March holdout</);
});

test('shared trading history header uses a leading stateful chevron and a single full-width disclosure button',()=>{
 const layout=read('../components/shared/TradingWorkspaceLayout.jsx');
 const history=layout.slice(layout.indexOf('function TradingWorkspaceHistory'),layout.indexOf('module.exports'));
 const button=history.match(/<button[^>]*>[\s\S]*?<\/button>/)?.[0];
 assert.ok(button);assert.match(button,/w-full/);assert.match(button,/aria-expanded=\{open\}/);assert.match(button,/aria-controls=\{id\}/);assert.match(button,/onClick=\{\(\)=>setOpen\(v=>!v\)\}/);
 assert.match(button,/<svg aria-hidden="true"[\s\S]*?open\?" rotate-90":""[\s\S]*?<\/svg><span>\{title\}<\/span>/);
 assert.doesNotMatch(button,/justify-between|Expand|Collapse/);
 assert.match(history,/<div id=\{id\} hidden=\{!open\}/);
});

test('Live journal statistics refresh is selected-account scoped and does not write provider history',()=>{
 const mirror=read('../components/pages/LiveAccountMirror.jsx'),workspace=read('../components/pages/LiveMirrorWorkspace.jsx'),routes=read('../../server/src/routes/live.ts');
 assert.match(mirror,/liveRequest\('journal-statistics',null,\{connectionId,accountId:Number\(selected\)\},controller.signal\)/);
 assert.match(mirror,/journalState\?\.key===selectedKey&&journalState\?\.session===currentSession/);
 assert.match(mirror,/sessions.current.get\(connectionId\)===currentSession/);
 assert.match(workspace,/liveJournalStats=\{journalStatistics\}/);
 const route=routes.slice(routes.indexOf("live.post('/api/live/journal-statistics'"),routes.indexOf('function monitorIds'));
 assert.match(route,/connection.owner!==user.id/);assert.match(route,/known.monitored.includes\(accountId\)/);assert.match(route,/readProjectXJournalStatistics\(db,user.id,id,accountId/);assert.doesNotMatch(route,/decrypt|fetch\(|authenticate|\.run\(/);
});

test('Live trade history queries only selected account local journal, filters periods, paginates and retains Live risk evidence',()=>{
 const mirror=read('../components/pages/LiveAccountMirror.jsx'),workspace=read('../components/pages/LiveMirrorWorkspace.jsx'),table=read('../components/shared/ReplayTradeHistory.jsx'),routes=read('../../server/src/routes/live.ts');
 assert.match(mirror,/liveRequest\('journal-history',null,\{\.\.\.body,connectionId\},signal\)/);
 assert.match(workspace,/scope:'today',page:0,otherPage:0/);
 assert.match(workspace,/requestJournalHistory\(\{accountId:Number\(selected\),scope:historyScope,page:historyPage,otherPage:historyOtherPage\},controller.signal\)/);
 assert.match(workspace,/historyResult\.key===historyKey/);
 assert.match(workspace,/liveTodayStatistics\(risk,rows\[0\]\?\.history,liveTrades\)/);
 assert.match(workspace,/liveHistoryRows\(history,chartData.markets\)/);
 assert.match(workspace,/providerPage=\{\{page:history.page,total:history.total/);
 assert.doesNotMatch(workspace,/Rolling 24 hours/);
 assert.match(table,/const pageRows=providerPage\?filtered:filtered.slice/);
 assert.match(table,/providerPage.onPage\(next\)/);
 const route=routes.slice(routes.indexOf("live.post('/api/live/journal-history'"),routes.indexOf('function monitorIds'));
 assert.match(route,/connection.owner!==user.id/);assert.match(route,/known.monitored.includes\(accountId\)/);assert.match(route,/readProjectXJournalHistory\(db,user.id,id,accountId,scope,page,otherPage/);assert.doesNotMatch(route,/decrypt|fetch\(|authenticate|\.run\(/);
});

test('Live history groups Month and Account only, with full-width date separators and unchanged trade pagination',()=>{
 const workspace=read('../components/pages/LiveMirrorWorkspace.jsx'),table=read('../components/shared/ReplayTradeHistory.jsx');
 assert.match(workspace,/groupByTradingDate=\{history\.scope!=='today'\}/);
 assert.match(table,/groupByTradingDate=false/);
 assert.match(table,/groupByTradingDate&&providerMode\?historyDateMarkers\(pageRows\):\[\]/);
 assert.match(table,/dateMarkers\[index\]&&<tr><td colSpan=\{columnCount\}/);
 assert.match(table,/historyDateLabel\(dateMarkers\[index\]\)/);
});


test('Live statistics and history share one period and keep prior same-account content during loading',()=>{
 const workspace=read('../components/pages/LiveMirrorWorkspace.jsx'),panel=read('../components/shared/ReplayStatisticsPanel.jsx');
 assert.match(workspace,/monitorOnly period=\{historyScope\} onPeriodChange=\{choosePeriod\}/);
 assert.match(workspace,/chooseHistory\(\{scope,page:0,otherPage:0\}\)/);
 assert.doesNotMatch(workspace,/aria-label="Trade history period"/);
 assert.match(workspace,/historyResult\?\.accountKey===selectedKey\?historyResult.data:null/);
 assert.match(workspace,/historyCurrent&&historyKnown\?/);
 assert.match(workspace,/historyRetained\?'Loading '/);
 assert.match(workspace,/inert=\{historyRetained\|\|historyError\}/);
 assert.ok(workspace.includes("key={selectedKey+':'+history.scope+':'+history.page}"));
 assert.match(workspace,/setHistoryFailure\(historyKey\)/);
 assert.match(panel,/const statsScope=period\?\?localScope/);
 assert.match(panel,/const setStatsScope=onPeriodChange\?\?setLocalScope/);
});

test('history collection is in Settings, away from Live, and refreshes locally while it is shown',()=>{
 const mirror=read('../components/settings/HistoryCollectionPanel.jsx'),panel=read('../components/pages/HistoricalDataProgress.jsx');
 assert.doesNotMatch(read('../components/pages/LiveAccountMirror.jsx'),/HistoricalDataProgress/);assert.match(read('../components/settings/TopstepXProvider.jsx'),/<HistoryCollectionPanel connectionId=/);
 assert.match(mirror,/progressOnly:true/);assert.match(mirror,/setTimeout\(refresh,10000\)/);
 assert.match(mirror,/controller.abort\(\);clearTimeout\(timer\)/);
 assert.match(panel,/Contract discovery/);assert.match(panel,/Minute history/);assert.match(panel,/Hourly history/);
 assert.match(panel,/role="progressbar"/);
});

test('Practice acknowledgment hands off read-only verification without retrying the mutation',()=>{
 const ticket=read('../components/pages/PracticeEntryTicket.jsx');
 const submit=ticket.slice(ticket.indexOf('async function submit(){'),ticket.indexOf('async function inspectProtection('));
 assert.equal((submit.match(/s\.confirmPracticeCommand\(/g)||[]).length,1);
 assert.equal((submit.match(/s\.submitDirect\(/g)||[]).length,1);
 assert.equal((submit.match(/s\.reconcile\(/g)||[]).length,1);
 assert.ok(submit.indexOf('await s.confirmPracticeCommand')<submit.indexOf('void settleAcknowledged'));
 assert.ok(submit.includes("verifyAcknowledgedInBackground({reconcile:async()=>{const result=await s.reconcile();if(result.outcome==='native-unit-filled'&&!result.locked)standbyRecord=result.standbyRecord??null;return result;},"));
 assert.ok(submit.includes("task.compactEntry&&verified.outcome==='native-unit-filled'&&standbyRecord?.parentId===task.compactEntry.parentId"));
 assert.ok(submit.includes("canRetry:()=>s.canRetryVerification()&&!s.requestReport?.()?.lastRateLimit,"));
 assert.ok(submit.includes("continuePending:()=>s.diagnostic()?.nativeTargetExit===true&&(s.diagnostic()?.targetStillWorking===true||s.diagnostic()?.targetRepricedWorking===true),active,wake:task.wake,operation:task.operation})"));
 assert.match(submit,/Verification unavailable/);
});

test('routine provider verification stays out of the trading panel; diagnostics retain opt-out',()=>{
 const p=read('../components/pages/PracticeEntryTicket.jsx');
 assert.match(p,/useState\(true\),fastEnabledRef=useRef\(true\)/);
 assert.match(p,/void settleAcknowledged\(s,c,task,measured,captureStarted\)/);
 assert.match(p,/blocked&&!settling&&/);assert.match(p,/workLong\?\{text:/);
 assert.match(p,/preflightSource:ack.preflightSource/);assert.match(p,/fastFallbackReason:ack.fastFallbackReason/);
 assert.doesNotMatch(p,/Submitting Practice order…|Provider acknowledged ·.*Verifying outcome/);
 assert.match(p,/if\(verified.problem\)setError\(verified.problem\)/);
});

test('only direct same-order continuations can proceed while quiet verification is active',()=>{
 const p=read('../components/pages/PracticeEntryTicket.jsx');
 assert.match(p,/allowChainedPending:true/);assert.match(p,/session.current\?\.canContinue\?\.\(\)/);
 assert.match(p,/!s.canContinue\?\.\(action\)\|\|!skipPracticeConfirmation/);
 assert.match(p,/continuationAllows\('modify'\)/);assert.match(p,/continuationAllows\('cancel'\)/);
 assert.match(p,/marketReady\|\|busy\|\|settling\|\|blocked/);
});

test('working-order list reserves cancel space and wraps details; edits are chart-only including native trailing stops',()=>{
 const panel=read('../components/shared/OpenTradingPositions.jsx'),ticket=read('../components/pages/PracticeEntryTicket.jsx'),menu=read('../utils/practiceChartMenu.js');
 const orders=panel.slice(panel.indexOf('Working orders'));
 assert.doesNotMatch(panel,/onModify|>Edit<|trailEditable/);
 assert.match(orders,/grid-cols-\[auto_minmax\(0,1fr\)_auto\]/);
 assert.match(orders,/flex-wrap.*min-w-0/);
 assert.match(orders,/min-w-0 break-words tabular-nums/);
 assert.match(orders,/shrink-0.*aria-label=\{'Cancel /);
 assert.match(orders,/if\(!readOnly\|\|manageProvider\)onCancel/);
 const row=ticket.split('\n').find(line=>line.includes('<OpenTradingPositions'));
 assert.ok(row);assert.doesNotMatch(row,/onModify|trailEditable/);
 assert.match(menu,/o.providerType===5&&opened.canEditTrail/);
 assert.match(menu,/onSelect:invoke\(s=>s.modify\(o.id\)/);
});

test('native Auto OCO is an explicit per-entry mode, not a position-bracket or saved preference override, and no longer offered from the chart menu',()=>{
 const ticket=read('../components/pages/PracticeEntryTicket.jsx'),menu=read('../utils/practiceChartMenu.js');
 assert.match(ticket,/I verified that this Practice account is in Auto OCO mode/);
 assert.match(ticket,/bracketDraft\?\.confirmed&&!!bracketFields/);
 assert.match(ticket,/void previewAction\(\{kind:'place'.*brackets\}\)/);
 assert.match(ticket,/bracketRequested\(ticket\)/);
 assert.match(ticket,/RR will not change your settings/);
 assert.doesNotMatch(menu,/Bracket order…|trailing stop…/);
});


test('partial Live recovery retries local access independently and separates shared display from execution',()=>{
 const mirror=read('../components/pages/LiveAccountMirror.jsx'),workspace=read('../components/pages/LiveMirrorWorkspace.jsx');
 assert.ok(mirror.includes('if(accessRetryPending.current)void refreshConnections()'));
 assert.ok(mirror.includes('if(recovered){setResumeRevision(n=>n+1)'));
 assert.ok(mirror.includes('if(accountDisplayRecovered(data,s.staleAccountAt,Date.now()))s.displayStale=false'));
 assert.ok(mirror.includes('stale:s.fastStale!==false'));
 assert.ok(workspace.includes('const ready=!stale&&!!account&&!!rows[0]?.available'));
 assert.ok(workspace.includes('liveAccountSummary(account,view,displayReady,displayRisk'));
 assert.ok(workspace.includes('ready={ready} prepareEligible={prepareEligible} series={currentSeries}'));
 assert.match(workspace,/const prepareEligible=practiceEnabled&&account\.practiceEligible===true&&account\.canTrade===true/);
 const ticket=read('../components/pages/PracticeEntryTicket.jsx');
 assert.match(ticket,/if\(early\)await waitForPracticeBinding\(/);
 assert.match(ticket,/ready:\(\)=>scope\.current\?\.ready===true/);
});


test('managed account cache readiness is separate from the independent fast trading barrier',()=>{
 const mirror=read('../components/pages/LiveAccountMirror.jsx'),routes=read('../../server/src/routes/live.ts');
 assert.ok(mirror.includes('const accountStale=s.managed?!serverCurrent:s.fastStale===true'));
 assert.ok(mirror.includes('stale:s.fastStale!==false'));
 assert.ok(mirror.includes('if(data.sharedSnapshot&&health&&(!s.managed||!sameShared))health.baselineReady=false'));
 assert.ok(mirror.includes('baseline:true'));
 assert.ok(routes.includes('s.startedAt>requestedAt'));
 assert.ok(mirror.includes("liveRequest('mirror-disconnect',null,{connectionId:c.id})"));
 assert.ok(routes.includes('if(managed&&matching&&cached){return managedResponse'));
});


test('account synchronization notice uses the existing chart status slot without inserting a row above ready charts',()=>{
 const mirror=read('../components/pages/LiveAccountMirror.jsx'),workspace=read('../components/pages/LiveMirrorWorkspace.jsx'),grid=read('../components/pages/ReplayTradeCanvasGrid.jsx');
 assert.match(mirror,/accountNotice=\{snapshot&&current\?\.stale/);
 assert.doesNotMatch(mirror,/notice=\{<>[^\n]*current\?\.stale/);
 assert.match(workspace,/accountNotice&&\(!chartReady\|\|!gridReady\)/);
 assert.match(workspace,/accountNotice=\{accountNotice\}/);
 assert.match(grid,/getSlot\('statusBar.right'\)/);
 assert.match(grid,/historySlot&&\(historySummary\.issues\.length>0\|\|accountNotice\|\|sessionRows\.length>0\|\|economicNewsNotice\)&&createPortal\(/);
 assert.match(grid,/historySlot,'live-status-group'/);
 assert.ok(grid.indexOf('data-rr-history-status')<grid.indexOf('data-rr-account-status')&&grid.indexOf('data-rr-account-status')<grid.indexOf('<LiveSessionIndicators rows='));
 assert.match(grid,/mobile\?'Account sync':'Account sync · trading paused'/);
 assert.match(grid,/aria-label=\{accountNotice\}/);
 assert.match(workspace,/staleSnapshot=\{stale\}/);
});

 test('owned acknowledged target reconciliation can read through stale mirror without relaxing mutation readiness',()=>{
  const p=fs.readFileSync(require('node:path').join(__dirname,'../components/pages/PracticeEntryTicket.jsx'),'utf8');
  assert.ok(p.includes('practiceMarketReadiness(s.ready,s.series,s.instrument,s.contractId).ready'));
  assert.ok(p.includes('return guard.owns()&&(record?.coordinatedClose||record?.acknowledged===true&&(record.command?.nativeTargetExit===true||record.command?.nativeUnitEntry===true))&&validRecoveryRecord(record,identity.accountId,identity.contractId)'));
  assert.ok(p.includes('if(settlingRef.current){settlingRef.current.wake?.notify();return;}'));
 });

test('normal native entry is mapped before ordinary placement and invalid protected drafts cannot fall through',()=>{const ticket=read('../components/pages/PracticeEntryTicket.jsx');assert.ok(ticket.includes('if(nativeConfig.enabled){const action=nativeEntryAction(draftState,draft);if(action)void previewAction(action,false,true);return;}'));assert.ok(ticket.includes('nativeEntry:nativeConfig,nativeEntryConfirmed'));});

test('normal native entry and explicit close-one bypass only the redundant UI modal and use guarded reviewed submission',()=>{const ticket=read('../components/pages/PracticeEntryTicket.jsx');assert.ok(ticket.includes("normalNative&&action.nativeBracketConfirmed===true"));assert.ok(ticket.includes('void closeNative(nativeCloseAction)'));assert.ok(ticket.includes('await s.closeNativePosition(request)'));});

test('Report a problem is always in the Live gear, without developer tools, navigation or remounting the workspace',()=>{
 const live=read('../components/pages/LiveMirrorWorkspace.jsx'),page=read('../components/pages/TradingDiagnosticsPage.jsx'),menu=read('../components/shared/ChartOptionsMenu.jsx');
 assert.ok(live.includes('liveSettingsOpen&&!chartMenuReady&&<ChartOptionsMenu'));
 assert.ok(menu.includes('{showReport&&<Row label="Report a problem"'));
 assert.ok(menu.includes("{page==='report'&&<TradingDiagnosticsControls/>}"));
 assert.ok(menu.includes('{developerTools&&<a className="rr-chart-option" href="/trades?tab=demo"'));
 assert.ok(live.includes('<TradingRecordingIndicator/>'));
 assert.ok(page.includes('useSyncExternalStore(trace.subscribeRecording,trace.isRecording,trace.isRecording)'));
 for(const text of ['Save what just happened','Start recording','Stop recording','Save recording','Copy recording'])assert.ok(page.includes(text));
 assert.ok(page.includes('<TradingDiagnosticsControls/>'));
});


test('managed baseline wait is scoped to the relay generation, with bounded local diagnostics',()=>{const mirror=read('../components/pages/LiveAccountMirror.jsx'),routes=read('../../server/src/routes/live.ts');assert.ok(mirror.includes('finally{cancelBaseline();controller.signal.removeEventListener'));assert.ok(mirror.includes('baselineController.signal'));assert.ok(routes.includes('baselineWaitMs,baselineCooldownMs'));});
test('a stream change asks the server again after 150 ms, but never inside an error wait',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/LiveAccountMirror.jsx'),'utf8');
 assert.match(source,/const MANAGED_EVENT_POLL_GAP_MS=150;/);
 assert.match(source,/const eventPollAt=s=>s\.managed&&s\.lastPollOk===true\?Math\.min\(s\.earliest,\(s\.polledAt\?\?0\)\+MANAGED_EVENT_POLL_GAP_MS\):s\.earliest;/);
 assert.match(source,/s\.dirty=true;if\(!s\.running\)schedule\(s,Math\.max\(Date\.now\(\),eventPollAt\(s\)\)\);/);
 assert.match(source,/\}catch\(e\)\{\n   s\.lastPollOk=false;/);
});
test('Close all: "everything is closed" goes by itself after 6 s, a problem stays',()=>{
 const p=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/PracticeEntryTicket.jsx'),'utf8');
 assert.match(p,/const CLOSE_ALL_DONE_MS=6000;/);
 assert.match(p,/useEffect\(\(\)=>\{if\(closeAllResult\?\.status!=='flat'\|\|blocked\)return;const t=setTimeout\(\(\)=>setCloseAllResult\(r=>r===closeAllResult\?null:r\),CLOSE_ALL_DONE_MS\);return\(\)=>clearTimeout\(t\);\},\[closeAllResult,blocked\]\);/);
});
test('ticket: messages float or cover the Buy/Sell row instead of pushing controls; no trading-closed line; hidden orders stay out of Working orders',()=>{
 const p=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/PracticeEntryTicket.jsx'),'utf8');
 assert.match(p,/pausedNow=connected&&!marketReady&&!ownedTarget&&!\['market-closed','market-checking'\]\.includes\(readiness\.code\)/);
 assert.match(p,/:pausedLong\?\{text:'Paused · '\+readiness\.reason\}/);
 // Routine work has a text only once it lasts, and never decides about trading.
 for(const name of ['otherOrder','work','connecting','prefs','release','account','paused'])assert.match(p,new RegExp(name+'Long=useLasting\\('));
 assert.match(p,/const unavailable=!!\(reservation\?\.busy&&!reservation\.owned\)\|\|/);
 assert.match(p,/ notice=\{ticketNotice\} toast=\{ticketToast\}/);
 assert.match(p,/<OpenTradingPositions [^\n]*orders=\{orders\.filter\(o=>!bracketHidden\(o\)\)\.map\(/);
 // Success receipts, the Close all note and the working-orders help line are gone.
 for(const gone of [/'hidden · no '/,/headerNote=/,/Closes every position and cancels every order/,/Edit working orders using the chart context menu/,/\{result&&!ownedTarget&&!blocked&&<p/,/\{trailWarning&&<p/,/\{drawingWarning&&<p/,/\{settling&&settlingSlow&&<p/])assert.doesNotMatch(p,gone);
 const panel=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/shared/TradingOrderPanel.jsx'),'utf8');
 assert.match(panel,/const covered=!!notice&&sides\.every\(side=>side\.disabled\);/);
 assert.match(panel,/absolute left-0 right-0 bottom-full/);
 assert.match(panel,/toastItem\.tone==='warning'&&toastItem\.onDismiss/);
 assert.doesNotMatch(panel,/\{error && <p role="alert"/);
});

test('ticket: a failed connection says why on top of Buy/Sell, with Retry; no connection row above the ticket',()=>{
 const p=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/PracticeEntryTicket.jsx'),'utf8');
 assert.match(p,/const reason=connectFailureReason\(e\);tradingTrace\.record\('connect-failed',\{reason\}\);setConnectError\(reason\);/);
 assert.match(p,/:!connected&&connectError\?\{text:'Could not connect · '\+connectError,action:<button/);
 assert.doesNotMatch(p,/Practice device execution|>Retry connection</);
 const panel=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/shared/TradingOrderPanel.jsx'),'utf8');
 assert.match(panel,/readOnly&&!notice&&<p/);
});

test('ticket: the whole ticket is covered while trading is closed, with a visible background',()=>{
 const p=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/PracticeEntryTicket.jsx'),'utf8');
 assert.match(p,/const ticketCover=\(connected\|\|!busy&&!connectError\)&&!ownedTarget\?closedTicketText\(readiness\):null;/);
 assert.match(p,/ cover=\{ticketCover\} notice=\{ticketNotice\}/);
 const panel=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/shared/TradingOrderPanel.jsx'),'utf8');
 assert.match(panel,/\{cover&&!suspension&&<div role="status" data-rr-ticket-cover className="absolute inset-0 z-20[^"]*" style=\{\{background:'rgb\(var\(--bg-surface\) \/ 0\.8\)'\}\}><p className="text-xl font-semibold/);
 // --bg-surface is an "r g b" triplet: color-mix() with it is invalid CSS.
 assert.doesNotMatch(panel,/color-mix\(in srgb, var\(--bg-surface\)/);
 assert.match(panel,/data-rr-ticket-notice [^>]*style=\{\{background:'rgb\(var\(--bg-surface\) \/ 0\.92\)'\}\}/);
});
