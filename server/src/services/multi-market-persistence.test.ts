import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createReplaySession,getReplaySession,replayAnalytics,saveMultiMarketReplaySession,saveReplaySession,assignReplayRisk} from '../db/replay-sessions';
import {createStrategy,mutateStrategy} from '../db/strategy-catalogue';
import {writeReplayReview} from '../db/replay-reviews';
import {writeRiskProfile,findRiskProfile,deleteRiskProfile} from '../db/risk-profiles';
import {writeOhlcvBarsToParquet} from './market-data-parquet';
import {selectPagedReplayDatasets,pagedReplayFingerprint} from './replay-source-validation';
const {createMergedReplayCursor}=require('../../../client/utils/mergedReplayCursor');
const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder,marketBook,closeMarketReplayPosition}=require('../../../client/utils/multiMarketReplay');
const {createMarketExecutionCheckpoint,restoreMarketExecution,upgradeMarketExecutionCheckpoint}=require('../../../client/utils/multiMarketCheckpoint');
const {syncMarketRisk,submitRiskManagedMarketOrder,advanceRiskManagedMarketFrame}=require('../../../client/utils/multiMarketRisk');
const {overrideRisk}=require('../../../client/utils/personalRisk');
const clone=(x:any)=>JSON.parse(JSON.stringify(x));

test('internal V2 SQLite save is atomic, owner/revision scoped, source verified and instrument aware',async()=>{
 const db=new Database(':memory:');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-replay-v2-'));
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash,created_at) VALUES(?,?,?,?)').run(id,id+'@example.test','','2026-01-01');
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  const start=Date.parse('2026-01-01T00:00:00Z'),end=start+240000;
  const startTime=new Date(start).toISOString(),endTime=new Date(end).toISOString();
  const time=start/1000;
  const sources=[];
  for(const [instrument,basePrice] of [['MNQ',100],['MGC',200]] as const){
   const file=instrument+'.parquet';
   const bars=Array.from({length:5},(_,i)=>({time:time+i*60,open:basePrice+i,high:basePrice+i,low:basePrice+i,close:basePrice+i,volume:1}));
   await writeOhlcvBarsToParquet(path.join(dir,file),bars.map(b=>({...b,timestamp:b.time*1000})));
   db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES(?,'owner','p',?,'parquet',1,?,'ready',?)").run(instrument,file,instrument+'hash','originals/'+file);
   db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES(?,'owner',?,'ohlcv',?,'1m','ms',5,?,?,?)").run(instrument,instrument,instrument,startTime,endTime,'normalized/'+file);
   const datasets=selectPagedReplayDatasets(db,'owner',instrument,'1m',null,start,end);
   const fingerprint=pagedReplayFingerprint(start,end,datasets);
   sources.push({key:instrument+'::',instrument,intervalSeconds:60,loader:{fingerprint,totalBars:5,firstTime:time,lastTime:time+240,readPageAt:async(i:number)=>({firstIndex:i,bars:[bars[i]]})}});
  }
  // A single book uses the same source-verified V3 transaction, including
  // pending order queues, partial fills, final settlement and legacy rejection.
  const solo=createReplaySession(db,'owner',{name:'Single market V3',startingBalance:10000,startTime,endTime})!;
  const lcSolo=require('../../../client/utils/multiMarketLifecycle');
  const soloSources=sources.slice(0,1),soloMerged=createMergedReplayCursor(soloSources);
  const soloCtx={session:solo,profile:null,events:[]};
  let soloR=await lcSolo.advanceLifecycleFrame(soloMerged,createMultiMarketReplay(soloSources,{multipleOrders:true}),soloMerged.initial(),soloCtx);
  let soloState=soloR.state;
  for(const price of [101,102]){
   const order=await lcSolo.submitLifecycleOrder(soloMerged,soloState,soloR.cursor,'MNQ::',{type:'limit',direction:'short',quantity:1,price},soloCtx);
   assert.equal(order.error,undefined);soloState=order.state;
  }
  const soloPayload=(revision:number)=>({revision,checkpoint:{...createMarketExecutionCheckpoint(soloState,soloR.cursor),layout:{kind:'grid',v:1,cells:[{}]},speedMode:'time',speed:1200,quantity:1,quantityPresets:[1,2,3,4,5],orderType:'market',orderPrice:''},trades:soloState.trades});
  const saveSolo=(raw:unknown)=>saveMultiMarketReplaySession(db,'owner',solo.id,raw,dir);
  assert.deepEqual(await saveSolo(soloPayload(0)),{revision:1});
  const soloSaved=getReplaySession(db,'owner',solo.id)!;
  assert.equal(soloSaved.checkpoint.books[0].pendingOrders.length,2);
  assert.deepEqual((await restoreMarketExecution(soloMerged,soloSaved.checkpoint,soloSaved.trades)).state,clone(soloState));
  const soloBad=clone(soloPayload(1));soloBad.checkpoint.cursor.sources[0].nextIndex=2;
  assert.equal((await saveSolo(soloBad) as any).status,409);
  while(!soloR.finished){soloR=await lcSolo.advanceLifecycleFrame(soloMerged,soloState,soloR.cursor,soloCtx);assert.equal(soloR.error,undefined);soloState=soloR.state;}
  assert.deepEqual(await saveSolo(soloPayload(1)),{revision:2});
  const soloCompleted=getReplaySession(db,'owner',solo.id)!;
  assert.equal(soloCompleted.status,'completed');assert.equal(soloCompleted.tradeCount,1);
  assert.equal(soloCompleted.trades?.[0]?.instrument,'MNQ');
  // Keep the existing multi-market projection assertions isolated.
  db.prepare('DELETE FROM replay_sessions WHERE id=?').run(solo.id);
  db.prepare('DELETE FROM replay_accounts WHERE id=?').run(solo.accountId);
  // A losing short reaches exactly zero equity on the next verified close.
  // Save the forced fill, refuse a fabricated close or removed failure marker,
  // and ensure the account cannot reopen even at an early historical cut.
  const failed=createReplaySession(db,'owner',{name:'Cash limit',startingBalance:10,startTime,endTime})!;
  const failureSources=sources.slice(1),failureMerged=createMergedReplayCursor(failureSources);
  const failureCtx={session:failed,profile:null,events:[]};
  let capitalFrame=await lcSolo.advanceLifecycleFrame(failureMerged,createMultiMarketReplay(failureSources,{multipleOrders:true}),failureMerged.initial(),failureCtx);
  let failedState=(await lcSolo.submitLifecycleOrder(failureMerged,capitalFrame.state,capitalFrame.cursor,'MGC::',{type:'market',direction:'short',quantity:1},failureCtx)).state;
  const failurePayload=(revision:number)=>({revision,checkpoint:{...createMarketExecutionCheckpoint(failedState,capitalFrame.cursor),layout:{kind:'grid',v:1,cells:[{}]},speedMode:'time',speed:60,quantity:1,quantityPresets:[1,2,3,4,5],orderType:'market',orderPrice:''},trades:failedState.trades});
  const saveFailed=(raw:unknown)=>saveMultiMarketReplaySession(db,'owner',failed.id,raw,dir);
  assert.deepEqual(await saveFailed(failurePayload(0)),{revision:1});
  capitalFrame=await lcSolo.advanceLifecycleFrame(failureMerged,failedState,capitalFrame.cursor,failureCtx);
  failedState=capitalFrame.state;assert.equal(capitalFrame.depleted,true);
  assert.equal(failedState.trades[0].reason,'Account capital exhausted');
  assert.equal(failedState.trades[0].pnl,-10);
  const falsePrice=clone(failurePayload(1));
  falsePrice.trades[0].exitPrice=202;falsePrice.trades[0].fills.at(-1).price=202;falsePrice.trades[0].pnl=-20;
  assert.equal((await saveFailed(falsePrice) as any).status,409);
  assert.deepEqual(await saveFailed(failurePayload(1)),{revision:2});
  const failedSaved=getReplaySession(db,'owner',failed.id)!;
  assert.equal(failedSaved.balance,0);assert.equal(failedSaved.status,'completed');
  assert.equal(failedSaved.accountStatus,'depleted');assert.equal(failedSaved.canContinue,false);
  assert.equal(failedSaved.checkpoint.capitalFailureClock,capitalFrame.cursor.clock);
  const erased=clone(failurePayload(2));delete erased.checkpoint.capitalFailureClock;
  assert.ok('error' in await saveFailed(erased));
  assert.equal(getReplaySession(db,'owner',failed.id)!.revision,2);
  db.prepare('DELETE FROM replay_sessions WHERE id=?').run(failed.id);
  db.prepare('DELETE FROM replay_accounts WHERE id=?').run(failed.accountId);
  const detail=createReplaySession(db,'owner',{name:'V2 test',startingBalance:10000,startTime,endTime})!;
  const session=detail.id;
  const merged=createMergedReplayCursor(sources);
  let cursor=merged.initial(),state=createMultiMarketReplay(sources);
  const step=async()=>{const f=await merged.nextFrame(cursor);cursor=f.checkpoint;state=advanceMarketFrame(state,f.clock,f.events).state;};
  await step();
  state=submitMarketReplayOrder(state,'MNQ::',{type:'market',direction:'long',quantity:2}).state;
  state=submitMarketReplayOrder(state,'MGC::',{type:'market',direction:'short',quantity:1}).state;
  await step();
  state=submitMarketReplayOrder(state,'MNQ::',{type:'market',direction:'short',quantity:1}).state;
  state=closeMarketReplayPosition(state,'MGC::',marketBook(state,'MGC::').position.id).state;
  state=submitMarketReplayOrder(state,'MGC::',{type:'stop_market',direction:'long',quantity:1,price:203}).state;
  const snapshot=()=>({...createMarketExecutionCheckpoint(state,cursor),layout:{kind:'grid',v:1,cells:[{},{}]},speedMode:'time',speed:60,quantity:1,quantityPresets:[1,2,3,5,10],orderType:'market',orderPrice:''});
  const checkpoint=snapshot(),payload={revision:0,checkpoint,trades:state.trades};
  const save=(owner:string,raw:unknown)=>saveMultiMarketReplaySession(db,owner,session,raw,dir);
  assert.equal((await save('other',payload) as any).status,404);
  const badBoundary=clone(payload);badBoundary.checkpoint.cursor.sources[1].nextIndex=3;
  assert.equal((await save('owner',badBoundary) as any).status,409);
  assert.equal(getReplaySession(db,'owner',session)!.revision,0);
  const observation=(tradeId:string,phase:'entry'|'exit',activeMs:number)=>({tradeId,phase,activeMs,observedAt:1700000000000,cycles:1});
  const readObservations=()=>db.prepare('SELECT trade_id,phase,active_ms FROM replay_concentration_observations WHERE session_id=? ORDER BY trade_id,phase').all(session);
  const initialEvidence=[observation('replay-1','entry',60000),observation('replay-2','entry',65000),observation('replay-2','exit',70000),observation('replay-99','entry',999)];
  assert.deepEqual(await save('owner',{...payload,concentrationObservations:initialEvidence}),{revision:1,concentrationIgnored:1});
  assert.deepEqual(readObservations(),[
   {trade_id:'replay-1',phase:'entry',active_ms:60000},
   {trade_id:'replay-2',phase:'entry',active_ms:65000},
   {trade_id:'replay-2',phase:'exit',active_ms:70000}
  ]);
  assert.equal((await save('owner',payload) as any).status,409);
  const restored=getReplaySession(db,'owner',session)!;
  assert.deepEqual(restored.checkpoint,checkpoint);assert.deepEqual(restored.trades,state.trades);
  assert.equal(restored.realizedPnl,-8);assert.equal(restored.balance,9992);assert.equal(restored.tradeCount,1);
  assert.equal(restored.lastReplayTime,new Date(cursor.clock*1000).toISOString());
  const analytics=replayAnalytics(db,'owner');
  assert.equal(analytics.trades[0].ticker,'MGC');assert.equal(analytics.trades[0].netPL,-10);
  assert.equal(analytics.accounts[0].balance,9992);
  assert.deepEqual(replayAnalytics(db,'other'),{accounts:[],trades:[]});
  // Old save endpoint cannot accept or silently convert a V2 checkpoint.
  assert.equal((saveReplaySession(db,'owner',session,payload) as any).status,400);
  const resumed=await restoreMarketExecution(createMergedReplayCursor(sources),restored.checkpoint,restored.trades);
  assert.deepEqual(resumed.state,clone(state));
  await step();state=closeMarketReplayPosition(state,'MNQ::',marketBook(state,'MNQ::').position.id).state;
  const next={revision:1,checkpoint:snapshot(),trades:state.trades};
  const rewritten=clone(next);rewritten.trades[0].exitReason='rewritten';
  assert.equal((await save('owner',rewritten) as any).status,409);
  assert.equal(getReplaySession(db,'owner',session)!.revision,1);
  // Source removal is detected before committing the next snapshot; history stays readable.
  const key='normalized/MGC.parquet';
  db.prepare("UPDATE market_data_file_datasets SET normalized_storage_key='normalized/missing.parquet' WHERE id='MGC'").run();
  assert.equal((await save('owner',next) as any).status,409);
  assert.equal(getReplaySession(db,'owner',session)!.balance,9992);
  db.prepare("UPDATE market_data_file_datasets SET normalized_storage_key=? WHERE id='MGC'").run(key);
  assert.deepEqual(await save('owner',{...next,concentrationObservations:[observation('replay-1','entry',999),observation('replay-1','exit',80000),observation('replay-2','exit',999)]}),{revision:2,concentrationIgnored:2});
  assert.deepEqual(readObservations(),[
   {trade_id:'replay-1',phase:'entry',active_ms:60000},
   {trade_id:'replay-1',phase:'exit',active_ms:80000},
   {trade_id:'replay-2',phase:'entry',active_ms:65000},
   {trade_id:'replay-2',phase:'exit',active_ms:70000}
  ]);
  assert.equal((await save('owner',{...next,revision:1,concentrationObservations:[observation('replay-1','exit',999)]}) as any).status,409);
  assert.equal(readObservations().length,4);
  const result=replayAnalytics(db,'owner');
  assert.deepEqual(result.trades.map(t=>t.ticker),['MGC','MNQ']);
  assert.equal(getReplaySession(db,'owner',session)!.tradeCount,2);
  assert.equal((await save('owner',next) as any).status,409);

  // The same real source fixture also exercises risk history and assignment.
  const unrestricted=findRiskProfile(db,'owner','unrestricted',1)!;
  const custom=writeRiskProfile(db,'owner',null,{name:'Ten dollar limit',rules:{...unrestricted.rules,dailyLoss:{mode:'lock',unit:'usd',value:10}}});
  assert.ok('profile' in custom);
  const profile=custom.profile!;
  const riskDetail=createReplaySession(db,'owner',{name:'Risk V2',startingBalance:10000,startTime,endTime,riskProfile:{id:profile.id,version:1}})!;
  const riskSave=(raw:unknown)=>saveMultiMarketReplaySession(db,'owner',riskDetail.id,raw,dir);
  const ctx={profile,session:riskDetail,events:[] as any[]};
  const rc=createMergedReplayCursor(sources);
  let frame=await rc.nextFrame(rc.initial()),rs=advanceMarketFrame(createMultiMarketReplay(sources),frame.clock,frame.events).state;
  rs=submitRiskManagedMarketOrder(rs,'MGC::',{type:'market',direction:'short',quantity:1},ctx).state;
  rs=submitRiskManagedMarketOrder(rs,'MNQ::',{type:'limit',direction:'long',quantity:1,price:98},ctx).state;
  const riskPayload=(revision:number,events:any[],execution=rs)=>({revision,checkpoint:{...snapshot(),...createMarketExecutionCheckpoint(execution,frame.checkpoint),riskEvents:events},trades:execution.trades});
  assert.deepEqual(await riskSave(riskPayload(0,[])),{revision:1});
  assert.equal((assignReplayRisk(db,'owner',riskDetail.id,{revision:1,profile:{id:'unrestricted',version:1}}) as any).status,409);
  assert.equal((deleteRiskProfile(db,'owner',profile.id,{version:1}) as any).status,409);
  frame=await rc.nextFrame(frame.checkpoint);
  rs=advanceRiskManagedMarketFrame(rs,frame.clock,frame.events,ctx).state;
  const {closeRiskManagedMarketPosition}=require('../../../client/utils/multiMarketRisk');
  const loss=closeRiskManagedMarketPosition(rs,'MGC::',marketBook(rs,'MGC::').position.id,ctx);
  rs=loss.state;
  const events=loss.risk.events;
  assert.equal(events.length,1);assert.equal(events[0].value,10);
  assert.equal(marketBook(rs,'MNQ::').pendingOrder,null);
  assert.equal((await riskSave(riskPayload(1,[])) as any).status,400);
  assert.deepEqual(await riskSave(riskPayload(1,events)),{revision:2});
  const resumedRisk=getReplaySession(db,'owner',riskDetail.id)!;
  assert.deepEqual(resumedRisk.checkpoint.riskEvents,events);assert.equal(resumedRisk.riskProfile.id,profile.id);
  const badEntry=submitMarketReplayOrder(rs,'MNQ::',{type:'market',direction:'long',quantity:1}).state;
  assert.equal((await riskSave(riskPayload(2,events,badEntry)) as any).status,400);
  const overrides=overrideRisk(profile,loss.risk,rs.clock-1,'Reviewed');
  assert.equal((await riskSave(riskPayload(2,overrides,badEntry)) as any).status,400);
  assert.equal((await riskSave(riskPayload(2,[{...events[0],value:11}])) as any).status,400);
  assert.deepEqual(await riskSave(riskPayload(2,overrides)),{revision:3});
  const added=submitRiskManagedMarketOrder(rs,'MNQ::',{type:'market',direction:'long',quantity:1},{...ctx,events:overrides});
  assert.equal(added.error,undefined);
  assert.deepEqual(await riskSave(riskPayload(3,overrides,added.state)),{revision:4});
  assert.equal((assignReplayRisk(db,'owner',riskDetail.id,{revision:4,profile:{id:'unrestricted',version:1}}) as any).status,409);
  // A separate saved flat account permits a revision-checked profile change.
  const flat=createReplaySession(db,'owner',{name:'Flat V2',startingBalance:10000,startTime,endTime})!;
  const flatState=advanceMarketFrame(createMultiMarketReplay(sources),frame.clock,frame.events).state;
  const flatSave={revision:0,checkpoint:{...snapshot(),...createMarketExecutionCheckpoint(flatState,frame.checkpoint)},trades:[]};
  assert.deepEqual(await saveMultiMarketReplaySession(db,'owner',flat.id,flatSave,dir),{revision:1});
  assert.equal((assignReplayRisk(db,'other',flat.id,{revision:1,profile:{id:profile.id,version:1}}) as any).status,404);
  assert.equal((assignReplayRisk(db,'owner',flat.id,{revision:0,profile:{id:profile.id,version:1}}) as any).status,409);
  assert.equal((assignReplayRisk(db,'owner',flat.id,{revision:1,profile:{id:profile.id,version:1}}) as any).revision,2);
  assert.equal(getReplaySession(db,'owner',flat.id)!.riskHistory.at(-1)!.time,frame.clock-1);

  const definition={name:'Multi setup',description:'',notes:'',changeNote:'',minimumOptionalPercent:0,enforcement:'lock',conditions:[{id:'entry',section:'entry',kind:'required',label:'Confirmation',notes:''},{id:'manage',section:'management',kind:'required',label:'Management',notes:''}]};
  const created=createStrategy(db,'owner',definition);
  assert.ok('strategy' in created);
  const strategyId=created.strategy!.id;
  assert.ok('strategy' in mutateStrategy(db,'owner',strategyId,{action:'publish',revision:0}));
  const chosen={strategyId,version:1,answers:[{id:'entry',answer:'yes'}]};
  const strategyDetail=createReplaySession(db,'owner',{name:'Strategy V2',startingBalance:10000,startTime,endTime})!;
  const sc=createMergedReplayCursor(sources);
  let sf=await sc.nextFrame(sc.initial()),ss=advanceMarketFrame(createMultiMarketReplay(sources),sf.clock,sf.events).state;
  const stratSave=(revision:number,execution:any,extra:any={})=>saveMultiMarketReplaySession(db,'owner',strategyDetail.id,{revision,checkpoint:{...snapshot(),...createMarketExecutionCheckpoint(execution,sf.checkpoint),strategyChecklist:chosen,...extra},trades:execution.trades},dir);
  assert.deepEqual(await stratSave(0,ss),{revision:1});
  const evidence=(seq:number)=>({...chosen,orderId:'replay-'+seq,submittedAt:sf.clock-60,acknowledged:false});
  ss=submitMarketReplayOrder(ss,'MNQ::',{type:'market',direction:'long',quantity:1,strategyEvidence:evidence(1)}).state;
  const missing=submitMarketReplayOrder(ss,'MGC::',{type:'market',direction:'short',quantity:1}).state;
  assert.equal((await stratSave(1,missing) as any).status,400);
  ss=submitMarketReplayOrder(ss,'MGC::',{type:'limit',direction:'short',quantity:1,price:201,strategyEvidence:evidence(2)}).state;
  assert.deepEqual(await stratSave(1,ss),{revision:2});
  assert.equal((await stratSave(2,ss,{strategyChecklist:null}) as any).status,400);
  const pendingEvidence=clone(marketBook(ss,'MGC::').pendingOrder.strategyEvidence);
  sf=await sc.nextFrame(sf.checkpoint);ss=advanceMarketFrame(ss,sf.clock,sf.events).state;
  assert.deepEqual(marketBook(ss,'MGC::').position.fills[0].strategyEvidence,pendingEvidence);
  const observations=[{tradeId:marketBook(ss,'MNQ::').position.id,conditionId:'manage',answer:'yes',time:sf.clock-1},{tradeId:marketBook(ss,'MGC::').position.id,conditionId:'manage',answer:'no',time:sf.clock-1}];
  const forged=clone(ss);marketBook(forged,'MGC::').position.fills[0].strategyEvidence.orderId='replay-1';
  assert.ok('error' in await stratSave(2,forged));
  assert.deepEqual(await stratSave(2,ss,{managementObservations:observations}),{revision:3});
  assert.equal((await stratSave(3,ss,{managementObservations:[{...observations[0],answer:'no'},observations[1]]}) as any).status,400);
  ss=closeMarketReplayPosition(ss,'MGC::',marketBook(ss,'MGC::').position.id).state;
  assert.deepEqual(await stratSave(3,ss,{managementObservations:observations}),{revision:4});
  const review={revision:0,notes:'Gold review',completed:true,answers:[{id:'manage',answer:'yes'}],entryReviews:[{orderId:'replay-2',answers:[{id:'entry',answer:'no'}]}]};
  assert.equal((writeReplayReview(db,'other',strategyDetail.id,'replay-2',review) as any).status,404);
  assert.equal((writeReplayReview(db,'owner',strategyDetail.id,'replay-2',{...review,entryReviews:[{orderId:'replay-1',answers:[]}]}) as any).status,400);
  assert.ok('review' in writeReplayReview(db,'owner',strategyDetail.id,'replay-2',review));
  const savedStrategy=getReplaySession(db,'owner',strategyDetail.id)!;
  assert.equal(savedStrategy.trades?.[0]?.instrument,'MGC');
  assert.deepEqual(savedStrategy.checkpoint.managementObservations,observations);
  assert.equal(savedStrategy.selectedStrategy?.id,strategyId);

  // A real source settlement at the terminal frame must use the final close,
  // not simply a mathematically reconciled but fabricated fill.
  const lifecycle=require('../../../client/utils/multiMarketLifecycle');
  const settledDetail=createReplaySession(db,'owner',{name:'Settlement V2',startingBalance:10000,startTime,endTime})!;
  const lc=createMergedReplayCursor(sources),lcContext={session:settledDetail,profile:null,events:[]};
  let lr=await lifecycle.advanceLifecycleFrame(lc,createMultiMarketReplay(sources),lc.initial(),lcContext);
  let ls=(await lifecycle.submitLifecycleOrder(lc,lr.state,lr.cursor,'MNQ::',{type:'market',direction:'long',quantity:1},lcContext)).state;
  ls=(await lifecycle.submitLifecycleOrder(lc,ls,lr.cursor,'MGC::',{type:'market',direction:'short',quantity:1},lcContext)).state;
  const lifecyclePayload=(revision:number,execution:any,c:any)=>({revision,checkpoint:{...snapshot(),...createMarketExecutionCheckpoint(execution,c)},trades:execution.trades});
  const saveLifecycle=(raw:unknown)=>saveMultiMarketReplaySession(db,'owner',settledDetail.id,raw,dir);
  assert.deepEqual(await saveLifecycle(lifecyclePayload(0,ls,lr.cursor)),{revision:1});
  while(!lr.finished){lr=await lifecycle.advanceLifecycleFrame(lc,ls,lr.cursor,lcContext);assert.equal(lr.error,undefined);ls=lr.state;}
  const complete=lifecyclePayload(1,ls,lr.cursor);
  const forgedClose=clone(complete);
  const tr=forgedClose.trades[0];tr.fills.at(-1).price+=1;tr.exitPrice+=1;tr.pnl+=2;
  assert.equal((await saveLifecycle(forgedClose) as any).status,409);
  assert.deepEqual(await saveLifecycle(complete),{revision:2});
  const completed=getReplaySession(db,'owner',settledDetail.id)!;
  assert.equal(completed.status,'completed');assert.equal(completed.progress,100);assert.equal(completed.balance,9968);


  // V3 migration retains V2 strategy evidence and allows several committed
  // flat-entry orders to fill the same position, without rewriting either.
  const queueDetail=createReplaySession(db,'owner',{name:'Queued strategy V3',startingBalance:10000,startTime,endTime})!;
  const qc=createMergedReplayCursor(sources);
  let qf=await qc.nextFrame(qc.initial()),qs=advanceMarketFrame(createMultiMarketReplay(sources),qf.clock,qf.events).state;
  const qe=(seq:number)=>({...chosen,orderId:'replay-'+seq,submittedAt:qf.clock-60,acknowledged:false});
  qs=submitMarketReplayOrder(qs,'MNQ::',{type:'stop_market',direction:'long',quantity:1,price:101,strategyEvidence:qe(1)}).state;
  const queuePayload=(revision:number,execution:any=qs,extra:any={})=>({revision,checkpoint:{...snapshot(),...createMarketExecutionCheckpoint(execution,qf.checkpoint),strategyChecklist:chosen,...extra},trades:execution.trades});
  const queueSave=(raw:unknown)=>saveMultiMarketReplaySession(db,'owner',queueDetail.id,raw,dir);
  assert.deepEqual(await queueSave(queuePayload(0)),{revision:1});
  const v2=getReplaySession(db,'owner',queueDetail.id)!;
  const upgraded=upgradeMarketExecutionCheckpoint(v2.checkpoint,v2.trades);
  assert.deepEqual(await queueSave({revision:1,checkpoint:upgraded,trades:v2.trades}),{revision:2});
  const v3=getReplaySession(db,'owner',queueDetail.id)!;
  qs=(await restoreMarketExecution(qc,v3.checkpoint,v3.trades)).state;
  qs=submitMarketReplayOrder(qs,'MNQ::',{type:'stop_market',direction:'long',quantity:2,price:101,strategyEvidence:qe(2)}).state;
  const queued=queuePayload(2);
  assert.deepEqual(await queueSave(queued),{revision:3});
  assert.equal((await queueSave({...queued,revision:2}) as any).status,409);
  assert.equal((assignReplayRisk(db,'owner',queueDetail.id,{revision:3,profile:{id:profile.id,version:1}}) as any).status,409);
  assert.equal((await queueSave(queuePayload(3,qs,{strategyChecklist:null})) as any).status,400);
  const loadedQueue=getReplaySession(db,'owner',queueDetail.id)!;
  assert.equal(loadedQueue.checkpoint.books[0].pendingOrders.length,2);
  qs=(await restoreMarketExecution(qc,loadedQueue.checkpoint,loadedQueue.trades)).state;
  qf=await qc.nextFrame(qf.checkpoint);qs=advanceMarketFrame(qs,qf.clock,qf.events).state;
  assert.equal(marketBook(qs,'MNQ::').position.quantity,3);
  assert.deepEqual(marketBook(qs,'MNQ::').position.fills.map((f:any)=>f.strategyEvidence.orderId),['replay-1','replay-2']);
  const tampered=clone(qs);marketBook(tampered,'MNQ::').position.fills[1].strategyEvidence.answers=[];
  assert.ok('error' in await queueSave(queuePayload(3,tampered)));
  assert.deepEqual(await queueSave(queuePayload(3)),{revision:4});
  qs=submitMarketReplayOrder(qs,'MNQ::',{type:'limit',direction:'short',quantity:1,price:102}).state;
  qs=submitMarketReplayOrder(qs,'MNQ::',{type:'limit',direction:'short',quantity:2,price:103}).state;
  assert.deepEqual(await queueSave(queuePayload(4)),{revision:5});
  qf=await qc.nextFrame(qf.checkpoint);qs=advanceMarketFrame(qs,qf.clock,qf.events).state;
  assert.equal(marketBook(qs,'MNQ::').position.quantity,2);
  assert.deepEqual(await queueSave(queuePayload(5)),{revision:6});
  assert.equal(getReplaySession(db,'owner',queueDetail.id)!.balance,10002);
  qf=await qc.nextFrame(qf.checkpoint);qs=advanceMarketFrame(qs,qf.clock,qf.events).state;
  assert.deepEqual(await queueSave(queuePayload(6)),{revision:7});
  const finalQueue=getReplaySession(db,'owner',queueDetail.id)!;
  assert.equal(finalQueue.balance,10010);assert.equal(finalQueue.tradeCount,1);
  assert.deepEqual(finalQueue.trades?.[0].fills.map((f:any)=>f.orderId),['replay-1','replay-2','replay-3','replay-4']);
  assert.equal(replayAnalytics(db,'owner').trades.find(t=>t.replaySessionId===queueDetail.id)?.ticker,'MNQ');
  assert.equal((await queueSave({...queuePayload(7),checkpoint:{...finalQueue.checkpoint,version:2,books:finalQueue.checkpoint.books.map((b:any)=>({key:b.key,position:b.position,pendingOrder:null}))}}) as any).status,409);

  // A committed account-wide lockout prohibits every queued entry, not
  // merely the first order; reductions and immutable fills remain readable.
  const queueRisk=createReplaySession(db,'owner',{name:'Risk V3',startingBalance:10000,startTime,endTime,riskProfile:{id:profile.id,version:1}})!;
  const qr=createMergedReplayCursor(sources),qctx={profile,session:queueRisk,events:[] as any[]};
  let rf=await qr.nextFrame(qr.initial()),qrs=advanceMarketFrame(createMultiMarketReplay(sources,{multipleOrders:true}),rf.clock,rf.events).state;
  qrs=submitRiskManagedMarketOrder(qrs,'MGC::',{type:'market',direction:'short',quantity:1},qctx).state;
  for(const price of [99,98])qrs=submitRiskManagedMarketOrder(qrs,'MNQ::',{type:'limit',direction:'long',quantity:1,price},qctx).state;
  const rPayload=(revision:number,execution:any,events:any[])=>({revision,checkpoint:{...snapshot(),...createMarketExecutionCheckpoint(execution,rf.checkpoint),riskEvents:events},trades:execution.trades});
  const rSave=(raw:unknown)=>saveMultiMarketReplaySession(db,'owner',queueRisk.id,raw,dir);
  assert.deepEqual(await rSave(rPayload(0,qrs,[])),{revision:1});
  assert.equal((deleteRiskProfile(db,'owner',profile.id,{version:1}) as any).status,409);
  rf=await qr.nextFrame(rf.checkpoint);qrs=advanceRiskManagedMarketFrame(qrs,rf.clock,rf.events,qctx).state;
  const lost=closeRiskManagedMarketPosition(qrs,'MGC::',marketBook(qrs,'MGC::').position.id,qctx);
  const invalid=clone(lost.state);marketBook(invalid,'MNQ::').pendingOrders=marketBook(qrs,'MNQ::').pendingOrders;
  assert.equal((await rSave(rPayload(1,invalid,lost.risk.events)) as any).status,400);
  assert.deepEqual(await rSave(rPayload(1,lost.state,lost.risk.events)),{revision:2});
  assert.deepEqual(getReplaySession(db,'owner',queueRisk.id)!.checkpoint.books[0].pendingOrders,[]);

  // Navigation is a separate revision-checked transaction. Ordinary saves
  // never rewind; only an explicit restart discards a traded attempt.
  const navigationDetail=createReplaySession(db,'owner',{name:'Navigation V3',startingBalance:10000,startTime,endTime,riskProfile:{id:profile.id,version:1}})!;
  const nc=createMergedReplayCursor(sources);
  const navLoaded={merged:nc,sources};
  const {emptyNavigationState}=require('../../../client/utils/persistentMultiMarketWorkspace');
  const navContext={session:navigationDetail,profile,events:[]};
  let nr=await lifecycle.advanceLifecycleFrame(nc,createMultiMarketReplay(sources,{multipleOrders:true}),nc.initial(),navContext);
  const navSave=(raw:unknown)=>saveMultiMarketReplaySession(db,'owner',navigationDetail.id,raw,dir);
  const navPayload=(revision:number,r:any,action?:string)=>({revision,checkpoint:{...snapshot(),...createMarketExecutionCheckpoint(r.state,r.cursor),...(r.risk.events.length?{riskEvents:r.risk.events}:{})},trades:r.state.trades,...(action?{navigation:action}:{})});
  assert.deepEqual(await navSave(navPayload(0,nr)),{revision:1});
  const firstNav=nr;
  nr=await emptyNavigationState(navLoaded,nr.state,nc.firstClock+120,navigationDetail,profile,'seek');
  assert.deepEqual(await navSave(navPayload(1,nr,'seek')),{revision:2});
  assert.equal((await navSave(navPayload(2,firstNav)) as any).status,409);
  assert.equal((await navSave(navPayload(1,firstNav,'seek')) as any).status,409);
  assert.deepEqual(await navSave(navPayload(2,firstNav,'seek')),{revision:3});
  nr=await emptyNavigationState(navLoaded,nr.state,nc.firstClock+120,navigationDetail,profile,'seek');
  assert.deepEqual(await navSave(navPayload(3,nr,'seek')),{revision:4});
  nr.state=submitMarketReplayOrder(nr.state,'MNQ::',{type:'market',direction:'long',quantity:2}).state;
  nr.state=closeMarketReplayPosition(nr.state,'MNQ::',marketBook(nr.state,'MNQ::').position.id).state;
  nr.state=submitMarketReplayOrder(nr.state,'MGC::',{type:'limit',direction:'short',quantity:1,price:204}).state;
  assert.deepEqual(await navSave(navPayload(4,nr)),{revision:5});
  const reset=await emptyNavigationState(navLoaded,nr.state,nc.firstClock,navigationDetail,profile,'restart');
  assert.equal((await navSave(navPayload(5,reset,'seek')) as any).status,409);
  assert.equal((await navSave(navPayload(5,reset)) as any).status,409);
  assert.equal(getReplaySession(db,'owner',navigationDetail.id)!.tradeCount,1);
  assert.deepEqual(await navSave(navPayload(5,reset,'restart')),{revision:6});
  const restarted=getReplaySession(db,'owner',navigationDetail.id)!;
  assert.equal(restarted.balance,10000);assert.equal(restarted.tradeCount,0);
  assert.equal(restarted.checkpoint.orderSequence,nr.state.sequence);
  assert.ok(restarted.checkpoint.books.every((b:any)=>!b.position&&!b.pendingOrders.length));
  assert.equal(restarted.riskProfile.id,profile.id);assert.equal(restarted.riskHistory.length,1);
  assert.equal(restarted.lastReplayTime,new Date(nc.firstClock*1000).toISOString());
  assert.equal((await navSave(navPayload(5,nr)) as any).status,409);
  const endNav=await emptyNavigationState(navLoaded,reset.state,nc.endClock,navigationDetail,profile,'seek');
  assert.deepEqual(await navSave(navPayload(6,endNav,'seek')),{revision:7});
  assert.equal((await navSave(navPayload(7,reset,'restart')) as any).status,409);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
