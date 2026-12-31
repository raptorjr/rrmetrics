const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../components/pages/PersistentMultiMarketWorkspace.jsx'),'utf8');
test('scheduled jump and next candle commit one final clock, not a series of intermediate chart renders',()=>{
 const block=source.slice(source.indexOf('const advanceToClock='),source.indexOf('const alignPausedMarket='));
 assert.ok(block.includes('await advanceLifecycleFrame('));
 assert.ok(block.includes('stopGoTo.current'));
 assert.ok(block.includes('!noticeRef.current?.pause'));
 assert.equal((block.match(/commit\(\{/g)||[]).length,1);
 assert.ok(block.indexOf('commit({...modelRef.current')>block.indexOf('if(!mounted.current)return false;'));
 assert.ok(source.includes("await selectedStepClock(m,'previous')"));
 assert.ok(source.includes("await selectedStepClock(m,'next')"));
 assert.ok(source.includes('practiceTimeLabel(seekDraft??state.clock,session)'));
 assert.ok(source.includes("await navigate('seek',target,{snap:true});}finally{setSeekDraft(null);}"));
});

test('Go to status cannot resize charts and Previous never requests scroll-to-end',()=>{
 assert.ok(source.includes('role="status" className="absolute z-40 top-12 right-3'));
 assert.ok(source.includes("return await navigateInside('seek',target,false)"));
 assert.ok(source.includes('}else if(scroll)setJumpRevision(n=>n+1)'));
 assert.ok(source.includes('scroll?clearReplayChartViewport(oldLayout):oldLayout'));
 assert.ok(source.includes('canSkipIdleFrames(m.state,session,m.profile,m.overridePending)'));
});

test('persistent jumps translate the saved frontier position rather than scrolling to the default end',()=>{
 const grid=fs.readFileSync(path.join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
 assert.ok(grid.includes('if(jumped&&liveRef.current.marketSeries)'));
 assert.ok(grid.includes('syncReplayJumpViews(widgets,()=>syncShared(false)'));
 assert.ok(grid.includes("widget=>historyStatus(widget,clock)==='ready'"));
});

test('transient market freshness warning is only shown at a paused actionable frame',()=>{
 assert.ok(source.includes('{!playing&&!busy&&!finished&&!failed&&!fresh(state,active)&&!m.endedMarkets.includes(active?.key)&&<p'));
 assert.ok(source.includes('blocked:direction=>failed||writer.current.conflict||savingExit||finished||!(fresh(state,active)||playing&&hasShortActionGap(state,active))'));
 assert.ok(source.includes('closeDisabled:failed||!ready||!(fresh(state,active)||playing&&hasShortActionGap(state,active))'));
 assert.ok(source.includes('const canAct=(key,m=modelRef.current)=>readyNow(m)&&!done(m)&&!capitalFailed(m.state,session)&&fresh(m.state,marketBook(m.state,key))'));
 assert.ok(source.includes('Selected market has reached its final eligible candle.'));
 assert.ok(source.includes('if(!canAct(key,m))m=await prepareAction(key,m,attemptId)'));
 assert.ok(source.includes('if(needsFresh&&!canAct(key,m))m=await prepareAction(key,m,attemptId)'));
 assert.ok(source.includes('const canRequest=(key,m=modelRef.current)=>visibleRef.current&&readyNow(m)&&!done(m)&&!capitalFailed(m.state,session)&&!m.endedMarkets.includes(key)'));
});

test('manual pause and paused market changes request bounded forward alignment, not an implicit rewind',()=>{
 assert.ok(source.includes('setPlay(false);void alignPausedMarket();return;'));
 assert.ok(source.includes('if(!playingRef.current&&chartReadyRef.current)void alignPausedMarket(key)'));
 const align=source.slice(source.indexOf('const alignPausedMarket='),source.indexOf('const next=async()=>'));
 assert.ok(align.includes('if(lock.current)await lock.current.done'));
 assert.ok(align.includes('noticeRef.current?.pause'));
 assert.ok(align.includes("nearbyTradeableClock(m.activeKey,m.state.clock,{forwardOnly:true})"));
 assert.ok(align.includes('return await advanceToClock(m,target,false)'));
 assert.ok(!align.includes('navigateInside('));
 assert.ok(source.includes('target=await m.loaded.merged.nearbyTradeableClock(m.activeKey,target)??target'));
});

test('order and risk/strategy appearance is independent of temporary locks but execution guards remain',()=>{
 assert.ok(source.includes('displayBlocked:direction=>failed||!displayReady||!presentation.marketReady(fresh(state,active))'));
 assert.ok(source.includes('blocked:direction=>failed||writer.current.conflict||savingExit||finished||!(fresh(state,active)||playing&&hasShortActionGap(state,active))'));
 assert.ok(source.includes('ready={ready&&!finished} displayReady={displayReady} canAssign={canChange} displayCanAssign={displayCanChange}'));
 assert.ok(source.includes('canChange={canChange} displayCanChange={displayCanChange} canEdit={canEdit} displayCanEdit={displayCanEdit}'));
 const shared=name=>fs.readFileSync(path.join(__dirname,'../components/shared/'+name+'.jsx'),'utf8');
 const ticket=shared('TradingOrderPanel'),risk=shared('ReplayRiskPanel'),strategy=shared('ReplayStrategyPanel'),answer=shared('ReviewAnswer');
 assert.ok(ticket.includes('const disabled = readOnly || !!pendingOrder || !!draftError || blocked(direction)'));
 assert.ok(ticket.includes('(displayBlocked??blocked)(direction)'));
 assert.ok(ticket.includes('disabled={disabled}'));
 assert.ok(risk.includes("!displayReady?(liveMode?'Waiting for account':'Waiting for replay')"));
 assert.ok(risk.includes('liveMode=false'));
 assert.ok(risk.includes('disabled={!canAssign}'));
 assert.ok(strategy.includes('disabled={!canChange}'));
 assert.ok(strategy.includes('disabled={!canEdit} displayDisabled={!displayCanEdit}'));
 assert.ok(answer.includes('disabled={disabled}'));
});


test('replay position details use a fixed header tooltip and never insert a stale-mark footnote or asterisk',()=>{
 assert.ok(source.includes('stale:!fresh(state,b)'));
 assert.ok(source.includes('<OpenTradingPositions positions={positions} orders={orders} onClose={close} onCancel={cancel} compactMarkDetails/>'));
 assert.ok(source.includes('closeDisabled:failed||!ready||!(fresh(state,b)||playing&&hasShortActionGap(state,b))'));
 const panel=fs.readFileSync(path.join(__dirname,'../components/shared/OpenTradingPositions.jsx'),'utf8');
 // Compact replay renders one stable header control, no conditionally
 // inserted explanation row, and truthful per-position hover details.
 assert.ok(panel.includes('compactMarkDetails=false'));
 assert.ok(panel.includes('{compactMarkDetails&&!readOnly&&<InfoTooltip label="About open-position prices"'));
 assert.ok(panel.includes("{!compactMarkDetails&&p.stale?'*':''}"));
 assert.ok(panel.includes('{!compactMarkDetails&&positions.some(p=>p.stale)&&<p'));
 assert.ok(panel.includes("title={p.stale?(liveMarks?'No fresh market transaction.':'Last completed price; no current candle.')"));
 assert.ok(panel.includes("liveMarks=false"));
 assert.ok(panel.includes('disabled={(!manageProvider&&readOnly)||p.closeDisabled}'));
});


test('automatic replay saves are silent on success but retain failure and partial-save warnings',()=>{
 assert.doesNotMatch(source,/savedStatus|setSavedStatus/);
 assert.ok(source.includes("setSaveError(result.concentrationIgnored||result.drawingSnapshotsIgnored||drawingQueue.current.omitted?'Session saved, but some optional review evidence could not be recorded.':'')"));
 assert.ok(source.includes('setSaveError(e.message);if(writer.current.conflict)setPlay(false);throw e;'));
 assert.ok(source.includes('{saveError&&<div role="alert"'));
 assert.ok(source.includes('if(await save(true)){await leaveFullscreen();onExit();}'));
 assert.ok(source.includes("savingExit?'Saving…':'Save & exit'"));
});


test('Virtual workspace stays mounted independently of page selection and pauses while hidden',()=>{
 const app=fs.readFileSync(path.join(__dirname,'../trades.jsx'),'utf8');
 const legacy=fs.readFileSync(path.join(__dirname,'../components/pages/BacktestingReplayWorkspace.jsx'),'utf8');
 const preview=fs.readFileSync(path.join(__dirname,'../components/pages/MultiMarketPreviewWorkspace.jsx'),'utf8');
 const sessions=fs.readFileSync(path.join(__dirname,'../components/pages/ReplaySessionsPage.jsx'),'utf8');
 assert.ok(app.includes("return null; // Stable Virtual host is rendered independently below."));
 assert.ok(app.includes("(virtualVisited||currentPage==='backtesting')&&<div data-virtual-host hidden="));
 assert.ok(app.includes("inert={currentPage!=='backtesting'||displayPreferences.loading?true:undefined}"));
 for(const workspace of [source,legacy,preview]){
  assert.ok(workspace.includes('visible=true'));
  assert.ok(workspace.includes('visibleRef.current=visible'));
  assert.ok(workspace.includes('data-replay-workspace="true" className="relative min-w-0'));
  assert.ok(!workspace.includes('data-replay-workspace="true" className="fixed inset-0'));
 }
 assert.ok(sessions.includes('<PersistentMultiMarketWorkspace visible={visible} key={active.id}'));
 assert.ok(sessions.includes('<Workspace visible={visible} key={active.id}'));
 assert.ok(source.includes('stopGoTo.current=true;seekDraftRef.current=null;setSeekDraft(null);setPlay(false)'));
 assert.ok(source.includes('canContinue:()=>mounted.current&&visibleRef.current'));
 assert.ok(source.includes('if(visibleRef.current&&!closing.current&&readyNow()&&!lock.current)void saveRef.current(false)'));
 assert.ok(legacy.includes('if(!visible){setIsPlaying(false)'));
 assert.ok(preview.includes('if(!visible)setPlaying(false)'));
});
