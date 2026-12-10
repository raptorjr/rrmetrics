const {INSTRUMENT_SPECS}=require('./backtestingReplay');
const {getSessionMarkets,timeframeSeconds}=require('./historicalReplay');
const {createReplayPageLoader}=require('./replayPageLoader');
const {practiceMarkets,practiceBarTransform}=require('./replayPracticeMask');
const {replayMarketSymbol,carryPracticeLayout}=require('./replayChartMarkets');
const {createMergedReplayCursor}=require('./mergedReplayCursor');
const {createMultiMarketReplay}=require('./multiMarketReplay');
const {createMarketExecutionCheckpoint,restoreMarketExecution,upgradeMarketExecutionCheckpoint}=require('./multiMarketCheckpoint');
const {advanceLifecycleFrame,capitalExhausted,enforceCapital}=require('./multiMarketLifecycle');
const {RULES}=require('./personalRisk');
const {syncMarketRisk}=require('./multiMarketRisk');
const {workingOrders}=require('./replayOrderQueue');

function availableExecutionMarkets(datasets,session){
 return getSessionMarkets(datasets,Date.parse(session.startTime),Date.parse(session.endTime)).filter(m=>Object.hasOwn(INSTRUMENT_SPECS,m.instrument));
}
// The same execution host supports one to six markets. Saved V1 periods
// retain their exact execution format until a verified migration exists.
// Practice development accounts have always been restricted to MNQ.
function requiredPracticeRoots(session){
 return session.developmentTest?['MNQ']:(session.requiredMarkets??[]);
}
function usePersistentMultiMarket(datasets,session){
 if(session.checkpoint)return [2,3].includes(session.checkpoint.version);
 if([2,3].includes(session.priorSetup?.executionVersion))return true;
 const all=availableExecutionMarkets(datasets,session);
 if(session.mode==='practice'){
  const required=requiredPracticeRoots(session);
  if(!required.length)return false;
  // A sealed V1 period may adopt V3 at the next month, without touching
  // its evidence, only if the existing required set is the same one root.
  if(session.sequence!==1&&(required.length!==1||session.priorSetup?.marketKey?.split('::')[0]!==required[0]))return false;
  // Keep the existing multi-market ambiguity error. A single-root account
  // with multiple possible contracts retains its legacy explicit picker.
  return required.length>1||all.filter(m=>m.instrument===required[0]).length===1;
 }
 const unambiguous=all.filter(m=>all.filter(n=>n.instrument===m.instrument).length===1);
 return unambiguous.length>=2||(all.length===1&&unambiguous.length===1);
}
function executionMarkets(datasets,session){
 const all=availableExecutionMarkets(datasets,session),saved=session.checkpoint;
 if([2,3].includes(saved?.version)){
  return saved.cursor.sources.map(source=>{
   const market=all.find(m=>m.key===source.key&&m.instrument===source.instrument&&timeframeSeconds(m.baseTimeframe)===source.intervalSeconds);
   if(!market)throw Error('Original saved execution source is unavailable. Saved trades are preserved.');
   return market;
  });
 }
 if(saved)throw Error('An existing single-market checkpoint cannot be converted.');
 if(session.mode==='practice'){
  return requiredPracticeRoots(session).map(root=>{
   const matching=all.filter(m=>m.instrument===root);
   if(matching.length!==1)throw Error('Practice requires one unambiguous historical source for '+root+'.');
   return matching[0];
  });
 }
 return all.filter(m=>all.filter(n=>n.instrument===m.instrument).length===1).sort((a,b)=>a.key.localeCompare(b.key));
}
async function loadPersistentMarketReplay(datasets,session,request,signal){
 const markets=practiceMarkets(executionMarkets(datasets,session),session);
 // Other covered symbols remain chart-only in a single-book account.
 // Development accounts still expose MNQ only.
 const chartMarkets=markets.length===1?practiceMarkets(availableExecutionMarkets(datasets,session).filter(m=>!session.developmentTest||m.instrument==='MNQ'),session):markets;
 if(markets.length<1||markets.length>6)throw Error('Replay requires one to six unambiguous execution markets.');
 const loaders=await Promise.all(markets.map(m=>createReplayPageLoader(m,session.startTime,session.endTime,request,signal,2,practiceBarTransform(session,m.instrument))));
 const sources=markets.map((m,i)=>({key:m.key,instrument:m.instrument,intervalSeconds:timeframeSeconds(m.baseTimeframe),loader:loaders[i]}));
 const merged=createMergedReplayCursor(sources),saved=session.checkpoint;
 const series=Object.fromEntries(markets.map((m,i)=>[replayMarketSymbol(m),{market:m,loader:loaders[i],baseTimeframe:m.baseTimeframe,fingerprint:loaders[i].fingerprint,sourceMode:'paged-v1'}]));
 let state,cursor,risk,endedMarkets;
 if(saved){
  ({state,cursor}=await restoreMarketExecution(merged,upgradeMarketExecutionCheckpoint(saved,session.trades??[]),session.trades??[]));
  const context={profile:session.riskProfile,session,events:saved.riskEvents??[]};
  ({state,risk}=enforceCapital(syncMarketRisk(state,context),context));
  endedMarkets=await merged.endedMarkets(cursor);
 }else{
  state=createMultiMarketReplay(sources,{multipleOrders:true});cursor=merged.initial();
  do{
   if(signal?.aborted)throw Error('Historical loading cancelled.');
   const result=await advanceLifecycleFrame(merged,state,cursor,{profile:session.riskProfile,session,events:risk?.events??[]});
   if(result.error)throw Error(result.error);
   ({state,cursor,risk,endedMarkets}=result);
  }while(cursor.clock<merged.firstClock);
  if(endedMarkets.length===markets.length)throw Error('No usable overlapping trading period.');
 }
 if(state.books.some(b=>endedMarkets.includes(b.key)&&(b.position||workingOrders(b).length)))throw Error('Saved market exposure was not settled.');
 return {markets,chartMarkets,sources,series,merged,state,cursor,risk,endedMarkets,restoreLayout:saved?.layout??carryPracticeLayout(session.priorSetup,chartMarkets,markets[0]),freshLayout:!saved};
}
function workspaceSnapshot({state,cursor,session,layout,ticket,riskEvents,selection,unavailable,management}){
 const checkpoint={...createMarketExecutionCheckpoint(state,cursor),layout,...ticket,speedMode:'time',...(session.mask?{maskVersion:session.mask.version}:{}),
  ...(riskEvents.length?{riskEvents}:{}),...(management.length?{managementObservations:management}:{}),
  ...(selection.strategy?{strategyChecklist:{strategyId:selection.strategy.id,version:selection.strategy.version,...(selection.policy!=='fixed'?{policy:selection.policy}:{}),answers:selection.answers}}:unavailable&&session.checkpoint?.strategyChecklist?{strategyChecklist:session.checkpoint.strategyChecklist}:{})};
 return {checkpoint,trades:state.trades};
}
// One writer per mounted workspace. Never retry a stale revision, or mark
// the current snapshot saved merely because an older request succeeded.
function createCheckpointWriter(revision,request){
 let saved=null,conflict=false,busy=false;
 return {
  get revision(){return revision;},get conflict(){return conflict;},get busy(){return busy;},
  async save(payload,observations=[],drawingSnapshots=[]){
   if(conflict)throw Error('Session changed on another device. Reopen before saving.');
   if(busy)throw Error('A checkpoint save is already in progress.');
   const key=JSON.stringify(payload);
   if(key===saved&&!observations.length&&!drawingSnapshots.length)return {revision};
   busy=true;
   try{
    const response=await request({...payload,revision,...(observations.length?{concentrationObservations:observations}:{}),...(drawingSnapshots.length?{drawingSnapshots}:{})});
    if(response.status===409)conflict=true;
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Save failed.');
    if(!Number.isSafeInteger(data.revision)||data.revision!==revision+1){conflict=true;throw Error('Unexpected checkpoint revision. Reopen before saving.');}
    revision=data.revision;saved=key;return data;
   }finally{busy=false;}
  },
  markConflict(){conflict=true;},
  assigned(next){if(!Number.isSafeInteger(next)||next!==revision+1||busy){conflict=true;throw Error('Unexpected risk assignment revision. Reopen session.');}revision=next;saved=null;}
 };
}
function canNavigateBacktest(session,state,riskEvents,management){
 return session.mode==='backtest'&&state.capitalFailureClock==null&&!state.trades.length&&!state.books.some(b=>b.position||workingOrders(b).length)&&!riskEvents.length&&!management.length;
}
async function emptyNavigationState(loaded,state,target,session,profile,action){
 if(state.capitalFailureClock!=null)throw Error('Account capital exhausted.');
 if(!['seek','restart'].includes(action)||session.mode!=='backtest')throw Error('Virtual practice is forward-only.');
 if(action==='seek'&&(state.trades.length||state.books.some(b=>b.position||workingOrders(b).length)))throw Error('Cannot seek after execution or while orders are working.');
 if(action==='restart'&&target!==loaded.merged.firstClock)throw Error('Restart requires the first common frame.');
 const {checkpoint:cursor,marks}=await loaded.merged.seek(target);
 const fresh=createMultiMarketReplay(loaded.sources,{multipleOrders:true});
 const empty={...fresh,clock:cursor.clock,sequence:state.sequence,books:fresh.books.map((b,i)=>({...b,lastBar:marks[i].bar}))};
 const result=syncMarketRisk(empty,{profile,session,events:[]});
 if(result.risk.events.length)throw Error('Navigation cannot create risk evidence.');
 return {...result,cursor,endedMarkets:await loaded.merged.endedMarkets(cursor)};
}
// A flat unrestricted account cannot generate fills or new risk evidence
// between these clocks. Preserve all prior trades, masks, order IDs and
// evidence, and advance through the ordinary monotonic checkpoint path.
function canSkipIdleFrames(state,session,profile,overridePending=false){
 return !overridePending&&!capitalExhausted(state,session)&&!state.books.some(b=>b.position||workingOrders(b).length)&&
  (!profile||RULES.every(([id])=>profile.rules?.[id]?.mode==='off'));
}
async function advanceIdleToClock(loaded,state,target,session,profile,events,overridePending=false){
 if(!canSkipIdleFrames(state,session,profile,overridePending)||target<state.clock)throw Error('Idle forward seek is not allowed.');
 const {checkpoint:cursor,marks}=await loaded.merged.seek(target);
 if(cursor.clock<state.clock)throw Error('Idle forward seek cannot rewind.');
 const next={...state,clock:cursor.clock,books:state.books.map((b,i)=>({...b,lastBar:marks[i].bar}))};
 const result=syncMarketRisk(next,{profile,session,events});
 if(result.risk.events.length!==events.length)throw Error('Idle forward seek cannot create risk evidence.');
 return {...result,cursor,endedMarkets:await loaded.merged.endedMarkets(cursor)};
}
module.exports={canSkipIdleFrames,advanceIdleToClock,usePersistentMultiMarket,executionMarkets,loadPersistentMarketReplay,workspaceSnapshot,createCheckpointWriter,canNavigateBacktest,emptyNavigationState};
