import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createReplaySession,getReplaySession,replayAnalytics,saveReplaySession,saveMultiMarketReplaySession,upgradeLegacyReplaySession} from '../db/replay-sessions';
import {writeOhlcvBarsToParquet} from './market-data-parquet';
import {selectPagedReplayDatasets,pagedReplayFingerprint} from './replay-source-validation';
const {applyReplayFill,INSTRUMENT_SPECS}=require('../../../client/utils/backtestingReplay');
const {createMergedReplayCursor}=require('../../../client/utils/mergedReplayCursor');
const {restoreMarketExecution,createMarketExecutionCheckpoint}=require('../../../client/utils/multiMarketCheckpoint');
const {advanceLifecycleFrame,submitLifecycleOrder}=require('../../../client/utils/multiMarketLifecycle');
const clone=(x:any)=>JSON.parse(JSON.stringify(x));
test('verified V1 paged upgrade preserves fills, P/L, position, order and links; continues V3 without rewriting old facts',async()=>{
 const db=new Database(':memory:'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-legacy-upgrade-'));
 try{
  db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@example.test','');
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  const start=Date.parse('2026-01-05T15:00:00Z'),end=start+300000,time=start/1000,iso=(ms:number)=>new Date(ms).toISOString();
  const bars=Array.from({length:6},(_,i)=>({time:time+i*60,open:100+i,high:100+i,low:100+i,close:100+i,volume:1}));
  await writeOhlcvBarsToParquet(path.join(dir,'mnq.parquet'),bars.map(b=>({...b,timestamp:b.time*1000})));
  db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES('f','owner','p','mnq.parquet','parquet',1,'hash','ready','originals/mnq.parquet')").run();
  db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES('d','owner','f','ohlcv','MNQ','1m','ms',6,?,?,'normalized/mnq.parquet')").run(iso(start),iso(end));
  const fingerprint=pagedReplayFingerprint(start,end,selectPagedReplayDatasets(db,'owner','MNQ','1m',null,start,end));
  const spec=INSTRUMENT_SPECS.MNQ;
  const order=(n:number,direction:string,quantity=1)=>({id:'replay-'+n,direction,quantity,type:'market',triggerPrice:null,stopPrice:null,targetPrice:null,positionId:null});
  const oldPosition=applyReplayFill(null,order(1,'long'),100,time,spec,'Market entry').position;
  const trade=applyReplayFill(oldPosition,order(2,'short'),101,time+60,spec,'Scale out').trade;
  const pos=applyReplayFill(null,order(3,'long',2),101,time+60,spec,'Market entry').position;
  const partial=applyReplayFill(pos,order(4,'short'),102,time+120,spec,'Scale out').position;
  const working={...order(5,'short'),type:'limit',triggerPrice:104,positionId:partial.id};
  const cp={version:1,sourceMode:'paged-v1',marketKey:'MNQ::',timeframe:'1m',fingerprint,index:2,barCount:6,time:time+120,orderSequence:5,
   quantity:2,quantityPresets:[1,2,3,4,5],speed:1200,speedMode:'time',orderType:'limit',orderPrice:'104',position:partial,pendingOrder:working,
   layout:{kind:'grid',v:1,layout:'1x1',rrMultiSymbol:true,rrContextSources:{},cells:[{symbol:'MNQ',timeframe:'1m',chart:{drawings:[{id:'d'}]}}]}};
  const session=createReplaySession(db,'owner',{name:'Legacy',startingBalance:10000,startTime:iso(start),endTime:iso(end)})!;
  assert.deepEqual(saveReplaySession(db,'owner',session.id,{revision:0,checkpoint:cp,trades:[trade]}),{revision:1});
  const before=getReplaySession(db,'owner',session.id)!;
  const upgrade=(owner:string,revision:number)=>upgradeLegacyReplaySession(db,owner,session.id,{revision},dir);
  assert.equal((await upgrade('other',1) as any).status,404);
  assert.equal((await upgrade('owner',0) as any).status,409);
  const result=await upgrade('owner',1);
  assert.ok('session' in result&&result.upgraded);
  const migrated=getReplaySession(db,'owner',session.id)!;
  assert.equal(migrated.revision,2);assert.equal(migrated.checkpoint.version,3);
  assert.equal(migrated.checkpoint.cursor.clock,time+180);assert.equal(migrated.checkpoint.cursor.sources[0].nextIndex,3);
  assert.equal(migrated.balance,before.balance);assert.equal(migrated.tradeCount,before.tradeCount);
  const {instrument,marketKey,revealedAt,...original}=migrated.trades![0];
  assert.deepEqual(original,trade);assert.equal(instrument,'MNQ');assert.equal(marketKey,'MNQ::');assert.equal(revealedAt,trade.exitTime+60);
  const {instrument:pi,marketKey:pk,...originalPosition}=migrated.checkpoint.books[0].position;
  assert.deepEqual(originalPosition,partial);
  assert.equal(migrated.checkpoint.books[0].pendingOrders[0].id,working.id);
  assert.equal(migrated.checkpoint.books[0].pendingOrders[0].intent,'reduce');
  assert.equal(migrated.checkpoint.books[0].pendingOrders[0].positionId,working.positionId);
  assert.deepEqual(migrated.checkpoint.layout.cells,cp.layout.cells);
  assert.equal(migrated.checkpoint.layout.rrContextSources.MNQ.fingerprint,fingerprint);
  assert.equal((saveReplaySession(db,'owner',session.id,{revision:2,checkpoint:cp,trades:[trade]}) as any).status,409);
  assert.equal((await upgrade('owner',1) as any).status,409);
  const sources=[{key:'MNQ::',instrument:'MNQ',intervalSeconds:60,loader:{fingerprint,totalBars:6,firstTime:time,lastTime:time+300,readPageAt:async(i:number)=>({firstIndex:i,bars:[bars[i]]})}}];
  const merged=createMergedReplayCursor(sources),ctx={profile:migrated.riskProfile,session:migrated,events:[]};
  const restored=await restoreMarketExecution(merged,migrated.checkpoint,migrated.trades);
  let r=await advanceLifecycleFrame(merged,restored.state,restored.cursor,ctx);
  assert.equal(r.error,undefined);
  r=await advanceLifecycleFrame(merged,r.state,r.cursor,ctx);
  assert.equal(r.error,undefined);assert.equal(r.state.books[0].position,null);
  assert.equal(r.state.trades.length,2);assert.equal(r.state.trades[1].fills.at(-1).orderId,working.id);
  const {cursor,books,version,orderSequence}=createMarketExecutionCheckpoint(r.state,r.cursor);
  const next={revision:2,checkpoint:{...migrated.checkpoint,cursor,books,version,orderSequence},trades:r.state.trades};
  assert.deepEqual(await saveMultiMarketReplaySession(db,'owner',session.id,next,dir),{revision:3});
  assert.deepEqual(getReplaySession(db,'owner',session.id)!.trades![0],migrated.trades![0]);
  assert.deepEqual(replayAnalytics(db,'owner').trades.map(t=>t.ticker),['MNQ','MNQ']);
  // Refused upgrades leave the checkpoint and completed trade JSON exact.
  for(const [name,change] of [['content-hash',{sourceMode:undefined}],['wrong-cut',{time:time+121}],['wrong-fingerprint',{fingerprint:'b'.repeat(64)}]] as const){
   const old=createReplaySession(db,'owner',{name,startingBalance:10000,startTime:iso(start),endTime:iso(end)})!;
   const oldCp={...cp,...change};
   assert.deepEqual(saveReplaySession(db,'owner',old.id,{revision:0,checkpoint:oldCp,trades:[trade]}),{revision:1});
   const raw=()=>({row:db.prepare('SELECT revision,checkpoint_json FROM replay_sessions WHERE id=?').get(old.id),trades:db.prepare('SELECT trade_json FROM replay_session_trades WHERE session_id=?').all(old.id)});
   const beforeRaw=clone(raw());
   const kept=await upgradeLegacyReplaySession(db,'owner',old.id,{revision:1},dir);
   assert.ok('session' in kept&&!kept.upgraded);assert.deepEqual(raw(),beforeRaw);
  }
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
