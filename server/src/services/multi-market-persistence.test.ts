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
const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder,marketBook,closeMarketReplayPosition}=require('../../../client/utils/multiMarketReplay');
const {createMarketExecutionCheckpoint,restoreMarketExecution}=require('../../../client/utils/multiMarketCheckpoint');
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
  assert.deepEqual(await save('owner',payload),{revision:1});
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
  assert.deepEqual(await save('owner',next),{revision:2});
  const result=replayAnalytics(db,'owner');
  assert.deepEqual(result.trades.map(t=>t.ticker),['MGC','MNQ']);
  assert.equal(getReplaySession(db,'owner',session)!.tradeCount,2);
  assert.equal((await save('owner',next) as any).status,409);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
