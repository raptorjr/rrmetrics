import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createReplaySession,getReplaySession,replayAnalytics,saveMultiMarketReplaySession,saveReplaySession} from '../db/replay-sessions';
import {writeOhlcvBarsToParquet} from './market-data-parquet';
import {selectPagedReplayDatasets,pagedReplayFingerprint} from './replay-source-validation';
const {createMergedReplayCursor}=require('../../../client/utils/mergedReplayCursor');
const {createMultiMarketReplay}=require('../../../client/utils/multiMarketReplay');
const {advanceLifecycleFrame,submitLifecycleOrder}=require('../../../client/utils/multiMarketLifecycle');
const {createMarketExecutionCheckpoint}=require('../../../client/utils/multiMarketCheckpoint');
const {practiceBarTransform}=require('../../../client/utils/replayPracticeMask');
const {practicePeriodsForAccount,summarizePracticePeriods}=require('../../../client/utils/virtualAnalytics');
for(const [version,single,development] of [[2,false,false],[3,false,false],[3,true,false],[3,true,true]] as const)test('masked V'+version+' '+(development?'MNQ development':single?'single':'multi')+' market practice settles original prices, preserves frozen sources and carries cash into a distinct month',async()=>{
 const db=new Database(':memory:');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-practice-v2-'));
 try{
  db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@example.test','')").run();
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  // A deliberately sparse synthetic file per market, with 12 complete
  // metadata envelopes. Real timestamps/prices are read by the save validator.
  const iso=(ms:number)=>new Date(ms).toISOString();
  const start=Date.UTC(2025,0,1),end=Date.UTC(2026,0,1)-60000;
  const sourceBars=new Map<string,any[]>();
  for(const [instrument,basePrice] of [['MNQ',100],['MGC',200]] as const){
   if(single&&!development&&instrument!=='MNQ')continue;
   const file=instrument+'.parquet';
   const bars=Array.from({length:12},(_,m)=>[Date.UTC(2025,m,1),Date.UTC(2025,m,1,0,1),Date.UTC(2025,m+1,1)-60000].map((stamp,i)=>({time:stamp/1000,open:basePrice+i,high:basePrice+i,low:basePrice+i,close:basePrice+i,volume:1}))).flat();
   sourceBars.set(instrument,bars);
   await writeOhlcvBarsToParquet(path.join(dir,file),bars.map(b=>({...b,timestamp:b.time*1000})));
   db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES(?,'owner','p',?,'parquet',1,?,'ready',?)").run(instrument,file,instrument+'hash','originals/'+file);
   db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES(?,'owner',?,'ohlcv',?,'1m','ms',?,?,?,?)").run(instrument,instrument,instrument,bars.length,iso(start),iso(end),'normalized/'+file);
  }
  const mask={version:1,hideDates:true,shiftPrices:true};
  const session=createReplaySession(db,'owner',{name:'Practice',mode:'practice',startingBalance:10000,mask,riskProfile:{id:'guided',version:1},...(development?{developmentTest:true}:single?{requiredMarkets:['MNQ']}:{})})!;
  assert.ok(session);assert.deepEqual(session.requiredMarkets,development?null:single?['MNQ']:['MGC','MNQ']);assert.deepEqual(session.mask,mask);
  const a=Date.parse(session.startTime),b=Date.parse(session.endTime);
  const sources=[...sourceBars].filter(([instrument])=>!single||instrument==='MNQ').map(([instrument,raw])=>{
   const bars=raw.filter(c=>c.time*1000>=a&&c.time*1000<=b).map((bar:any)=>practiceBarTransform(session,instrument)(bar));
   const datasets=selectPagedReplayDatasets(db,'owner',instrument,'1m',null,a,b);
   return {key:instrument+'::',instrument,intervalSeconds:60,loader:{fingerprint:pagedReplayFingerprint(a,b,datasets),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,readPageAt:async(i:number)=>({firstIndex:i,bars:[bars[i]]})}};
  });
  const merged=createMergedReplayCursor(sources),ctx={profile:session.riskProfile,session,events:[] as any[]};
  let r=await advanceLifecycleFrame(merged,createMultiMarketReplay(sources,{multipleOrders:version===3}),merged.initial(),ctx);
  let state=(await submitLifecycleOrder(merged,r.state,r.cursor,'MNQ::',{type:'market',direction:'long',quantity:1},ctx)).state;
  if(!single)state=(await submitLifecycleOrder(merged,state,r.cursor,'MGC::',{type:'market',direction:'long',quantity:1},ctx)).state;
  if(version===3){
   const mark=state.books.find((book:any)=>book.key==='MNQ::').lastBar.close;
   for(const price of [mark+10,mark+20]){const order=await submitLifecycleOrder(merged,state,r.cursor,'MNQ::',{type:'limit',direction:'long',quantity:1,price:mark-10-(price-mark)},ctx);assert.equal(order.error,undefined);state=order.state;}
  }
  const payload=(revision:number)=>({revision,checkpoint:{...createMarketExecutionCheckpoint(state,r.cursor),maskVersion:1,speedMode:'time',speed:83,quantity:1,quantityPresets:[1,2,3,5,10],orderType:'market',orderPrice:'',layout:{kind:'grid',v:1,layout:'1x2',rrMultiSymbol:true,rrContextSources:{MNQ:{marketKey:'MNQ::'},MGC:{marketKey:'MGC::'}},cells:[{symbol:'MNQ',timeframe:'1m',chart:{drawings:[{id:'old'}],indicators:[]}},{symbol:'MGC',timeframe:'1m'}]},riskEvents:r.risk.events},trades:state.trades});
  const save=(data:unknown)=>saveMultiMarketReplaySession(db,'owner',session.id,data,dir);
  const first=payload(0);
  assert.equal((await save({...first,checkpoint:{...first.checkpoint,maskVersion:undefined}}) as any).status,409);
  assert.deepEqual(await save(first),{revision:1});
  assert.equal((await save({...first,revision:1,navigation:'seek'}) as any).status,409);
  assert.equal((await save({...first,revision:1,navigation:'restart'}) as any).status,409);
  const next=(revision:number)=>createReplaySession(db,'owner',{name:'Next',mode:'practice',accountId:session.accountId,previousSessionId:session.id,previousRevision:revision});
  assert.equal(next(1),null);
  while(!r.finished){r=await advanceLifecycleFrame(merged,state,r.cursor,{...ctx,events:r.risk.events});assert.equal(r.error,undefined);state=r.state;}
  assert.deepEqual(await save(payload(1)),{revision:2});
  const saved=getReplaySession(db,'owner',session.id)!;
  assert.equal(saved.balance,single?10004:10024);assert.equal(saved.canContinue,true);
  assert.equal(next(1),null);
  const continued=next(2)!;
  assert.ok(continued);assert.notEqual(continued.startTime,session.startTime);assert.equal(continued.sequence,2);
  assert.equal(continued.startingBalance,single?10004:10024);assert.equal(continued.balance,single?10004:10024);
  assert.equal(continued.checkpoint,null);assert.deepEqual(continued.trades,[]);assert.deepEqual(continued.mask,mask);
  assert.equal(continued.riskProfile.id,'guided');assert.equal(continued.priorSetup?.executionVersion,version);
  assert.equal(continued.priorSetup?.layout?.cells[0].marketKey,'MNQ::');
  assert.deepEqual(continued.priorSetup?.layout?.cells[0].chart?.drawings,[]);
  assert.equal(continued.priorSessions[0].trades.length,single?1:2);
  assert.equal(getReplaySession(db,'owner',session.id)!.sealed,true);
  assert.equal((await save(payload(3)) as any).status,409);
  const legacy={version:1,maskVersion:1,marketKey:'MNQ::',timeframe:'1m',fingerprint:'a'.repeat(64),index:0,barCount:3,time:Date.parse(continued.startTime)/1000,orderSequence:0,speedMode:'time',speed:60,quantity:1,quantityPresets:[1,2,3,5,10],orderType:'market',orderPrice:'',position:null,pendingOrder:null,layout:{v:1,kind:'grid',cells:[]}};
  assert.equal((saveReplaySession(db,'owner',continued.id,{revision:0,checkpoint:legacy,trades:[]}) as any).status,409);
  // A sealed V1 development month may transition at the next month only.
  // The predecessor snapshot/trades are never converted or rewritten.
  if(development){
   const old=createReplaySession(db,'owner',{name:'Legacy MNQ development',mode:'practice',startingBalance:10000,mask,developmentTest:true})!;
   const oldStart=Date.parse(old.startTime),oldEnd=Date.parse(old.endTime);
   const oldBars=sourceBars.get('MNQ')!.filter(c=>c.time*1000>=oldStart&&c.time*1000<=oldEnd);
   const oldCp={...legacy,index:oldBars.length-1,barCount:oldBars.length,time:oldBars.at(-1).time,
    fingerprint:pagedReplayFingerprint(oldStart,oldEnd,selectPagedReplayDatasets(db,'owner','MNQ','1m',null,oldStart,oldEnd)),
    sourceMode:'paged-v1'};
   assert.deepEqual(saveReplaySession(db,'owner',old.id,{revision:0,checkpoint:oldCp,trades:[]}),{revision:1});
   const oldJson=(db.prepare('SELECT checkpoint_json FROM replay_sessions WHERE id=?').get(old.id) as any).checkpoint_json;
   const newMonth=createReplaySession(db,'owner',{name:'Continue legacy',mode:'practice',accountId:old.accountId,previousSessionId:old.id,previousRevision:1})!;
   assert.ok(newMonth);assert.equal(newMonth.priorSetup?.marketKey,'MNQ::');assert.equal(newMonth.startingBalance,10000);
   const ns=Date.parse(newMonth.startTime),ne=Date.parse(newMonth.endTime);
   const newSources=[...sourceBars].map(([instrument,raw])=>{
    const bars=raw.filter(c=>c.time*1000>=ns&&c.time*1000<=ne).map((bar:any)=>practiceBarTransform(newMonth,instrument)(bar));
    return {key:instrument+'::',instrument,intervalSeconds:60,loader:{fingerprint:pagedReplayFingerprint(ns,ne,selectPagedReplayDatasets(db,'owner',instrument,'1m',null,ns,ne)),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,readPageAt:async(i:number)=>({firstIndex:i,bars:[bars[i]]})}};
   });
   const makeNew=async(instrument:string)=>{
    const selected=newSources.filter(s=>s.instrument===instrument),cursor=createMergedReplayCursor(selected);
    const frame=await advanceLifecycleFrame(cursor,createMultiMarketReplay(selected,{multipleOrders:true}),cursor.initial(),{profile:newMonth.riskProfile,session:newMonth,events:[]});
    return {revision:0,checkpoint:{...payload(0).checkpoint,...createMarketExecutionCheckpoint(frame.state,frame.cursor),riskEvents:[]},trades:[]};
   };
   assert.equal((await saveMultiMarketReplaySession(db,'owner',newMonth.id,await makeNew('MGC'),dir) as any).status,409);
   assert.deepEqual(await saveMultiMarketReplaySession(db,'owner',newMonth.id,await makeNew('MNQ'),dir),{revision:1});
   assert.equal((db.prepare('SELECT checkpoint_json FROM replay_sessions WHERE id=?').get(old.id) as any).checkpoint_json,oldJson);
   assert.equal(getReplaySession(db,'owner',old.id)!.sealed,true);
   assert.equal(getReplaySession(db,'owner',newMonth.id)!.checkpoint.version,3);
  }
  // Open the actual next V3 month, not just its metadata. New page
  // identities and mask transforms must come from the new session.
  if(version===3){
   const ns=Date.parse(continued.startTime),ne=Date.parse(continued.endTime);
   const nextSources=[...sourceBars].filter(([instrument])=>!single||instrument==='MNQ').map(([instrument,raw])=>{
    const bars=raw.filter(c=>c.time*1000>=ns&&c.time*1000<=ne).map((bar:any)=>practiceBarTransform(continued,instrument)(bar));
    return {key:instrument+'::',instrument,intervalSeconds:60,loader:{fingerprint:pagedReplayFingerprint(ns,ne,selectPagedReplayDatasets(db,'owner',instrument,'1m',null,ns,ne)),totalBars:bars.length,firstTime:bars[0].time,lastTime:bars.at(-1).time,readPageAt:async(i:number)=>({firstIndex:i,bars:[bars[i]]})}};
   });
   const {carryPracticeLayout}=require('../../../client/utils/replayChartMarkets');
   const {practiceMarkets}=require('../../../client/utils/replayPracticeMask');
   const {restoreMarketExecution}=require('../../../client/utils/multiMarketCheckpoint');
   const nextMarkets=practiceMarkets(nextSources.map(s=>({key:s.key,instrument:s.instrument,sourceSymbol:'',baseTimeframe:'1m',availableTimeframes:['1m'],label:s.instrument})),continued);
   const nextLayout=carryPracticeLayout(continued.priorSetup,nextMarkets,nextMarkets[0]);
   assert.ok(nextLayout);assert.ok(nextLayout.cells.every((cell:any)=>!cell.chart?.drawings?.length));
   assert.deepEqual(nextLayout.rrContextSources,{});
   const nextMerged=createMergedReplayCursor(nextSources);
   const nextContext={profile:continued.riskProfile,session:continued,events:[]};
   const firstNext=await advanceLifecycleFrame(nextMerged,createMultiMarketReplay(nextSources,{multipleOrders:true}),nextMerged.initial(),nextContext);
   assert.equal(firstNext.error,undefined);
   assert.equal(firstNext.state.sequence,0);assert.deepEqual(firstNext.state.trades,[]);
   assert.ok(firstNext.state.books.every((book:any)=>!book.position&&!book.pendingOrders.length));
   assert.ok(firstNext.cursor.sources.every((source:any)=>source.nextIndex===1));
   assert.ok(firstNext.cursor.sources.every((source:any)=>!r.cursor.sources.some((old:any)=>old.fingerprint===source.fingerprint)));
   const nextCheckpoint={...payload(0).checkpoint,...createMarketExecutionCheckpoint(firstNext.state,firstNext.cursor),layout:nextLayout,riskEvents:[]};
   const firstNewSave=await saveMultiMarketReplaySession(db,'owner',continued.id,{revision:0,checkpoint:nextCheckpoint,trades:[]},dir);
   assert.deepEqual(firstNewSave,{revision:1});
   const reopened=getReplaySession(db,'owner',continued.id)!;
   assert.equal(reopened.balance,single?10004:10024);assert.equal(reopened.tradeCount,0);
   assert.deepEqual((await restoreMarketExecution(nextMerged,reopened.checkpoint,reopened.trades)).state,JSON.parse(JSON.stringify(firstNext.state)));
   assert.deepEqual(getReplaySession(db,'owner',session.id)!.trades,saved.trades);
  }
  const analytics=replayAnalytics(db,'owner');
  assert.equal(analytics.practicePeriods?.find(p=>p.id===session.id)?.executionVersion,version);
  const periods=practicePeriodsForAccount(analytics.practicePeriods,session.accountId),summary=summarizePracticePeriods(periods);
  assert.deepEqual(summary.trades.map((t:any)=>t.ticker),single?['MNQ']:['MNQ','MGC']);assert.equal(summary.balance,single?10004:10024);assert.equal(summary.realizedPnl,single?4:24);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
