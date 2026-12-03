import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createReplaySession,getReplaySession,saveMultiMarketReplaySession,replayAnalytics} from '../db/replay-sessions';
import {writeOhlcvBarsToParquet} from './market-data-parquet';
import {selectPagedReplayDatasets,pagedReplayFingerprint} from './replay-source-validation';
const {loadPersistentMarketReplay,workspaceSnapshot,createCheckpointWriter}=require('../../../client/utils/persistentMultiMarketWorkspace');
const {advanceLifecycleFrame,submitLifecycleOrder}=require('../../../client/utils/multiMarketLifecycle');
const {marketBook,changeMarketProtection,multiMarketTotals}=require('../../../client/utils/multiMarketReplay');
const {advancePlaybackBatch}=require('../../../client/utils/replayPlaybackBatch');
const clone=(x:any)=>JSON.parse(JSON.stringify(x));

test('V3 multi-position checkpoint survives closing and reopening SQLite and resumes all books with one visible chart',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-replay-restart-'));
 const filename=path.join(dir,'replay.db');
 let db=new Database(filename);
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@example.test','')").run();
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  const start=Date.parse('2026-01-05T15:00:00Z'),end=start+300000,iso=(ms:number)=>new Date(ms).toISOString();
  const catalogue:any[]=[],barsByInstrument=new Map<string,any[]>(),hashes=new Map<string,string>();
  for(const [instrument,prices] of [['MNQ',[100,102,104,106,108,110]],['MGC',[200,198,196,194,192,190]]] as const){
   const file=instrument+'.parquet';
   const bars=prices.map((p,i)=>({timestamp:start+i*60000,open:p,high:p,low:p,close:p,volume:1}));
   barsByInstrument.set(instrument,bars);
   await writeOhlcvBarsToParquet(path.join(dir,file),bars);
   db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES(?,'owner','p',?,'parquet',1,?,'ready',?)").run(instrument,file,instrument+'hash','originals/'+file);
   db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES(?,'owner',?,'ohlcv',?,'1m','ms',6,?,?,?)").run(instrument,instrument,instrument,iso(start),iso(end),'normalized/'+file);
   catalogue.push({instrument,source_symbol:'',timeframe:'1m',data_kind:'ohlcv',start_time:iso(start),end_time:iso(end)});
   hashes.set(instrument,pagedReplayFingerprint(start,end,selectPagedReplayDatasets(db,'owner',instrument,'1m',null,start,end)));
  }
  // The actual workspace loader consumes the same paged API shape as the
  // browser; synthetic responses here are backed by the exact fixture bars.
  const request=async(url:string)=>{
   const q=new URLSearchParams(url.split('?')[1]),instrument=q.get('instrument')!,bars=barsByInstrument.get(instrument)!;
   const body=q.has('replayIndex')?{replaySource:hashes.get(instrument),totalBars:6,pages:[0,2,4].map(i=>({firstIndex:i,count:2,startTime:iso(start+i*60000),endTime:iso(start+(i+1)*60000)}))}:
    {replaySource:hashes.get(instrument),bars:bars.filter(b=>b.timestamp>=Date.parse(q.get('start')!)&&b.timestamp<=Date.parse(q.get('end')!))};
   return {ok:true,json:async()=>body};
  };
  const session=createReplaySession(db,'owner',{name:'Restart acceptance',startingBalance:10000,startTime:iso(start),endTime:iso(end)})!;
  const loaded=await loadPersistentMarketReplay(catalogue,session,request);
  const ctx={profile:session.riskProfile,session,events:[] as any[]};
  let state=loaded.state,cursor=loaded.cursor,risk=loaded.risk;
  const submit=async(key:string,draft:any)=>{
   const result=await submitLifecycleOrder(loaded.merged,state,cursor,key,draft,{...ctx,events:risk.events});
   assert.equal(result.error,undefined);state=result.state;risk=result.risk;
  };
  await submit('MNQ::',{type:'market',direction:'long',quantity:3});
  await submit('MGC::',{type:'market',direction:'short',quantity:3});
  let frame=await advanceLifecycleFrame(loaded.merged,state,cursor,{...ctx,events:risk.events});
  assert.equal(frame.error,undefined);({state,cursor,risk}=frame);
  await submit('MNQ::',{type:'market',direction:'short',quantity:1});
  await submit('MGC::',{type:'market',direction:'long',quantity:1});
  for(const [key,stopPrice,targetPrice] of [['MNQ::',99,108],['MGC::',201,192]] as const){
   const result=changeMarketProtection(state,key,marketBook(state,key).position.id,{stopPrice,targetPrice});
   assert.equal(result.error,undefined);state=result.state;
  }
  await submit('MNQ::',{type:'limit',direction:'short',quantity:1,price:104});
  await submit('MNQ::',{type:'limit',direction:'long',quantity:1,price:98});
  await submit('MGC::',{type:'limit',direction:'long',quantity:1,price:196});
  await submit('MGC::',{type:'limit',direction:'short',quantity:1,price:202});
  assert.deepEqual(multiMarketTotals(state,10000),{realized:24,unrealized:48,balance:10024,equity:10072});
  assert.equal(state.trades.length,0);
  const layout={v:1,kind:'grid',layout:'1x1',active:0,rrMultiSymbol:true,rrContextSources:{MNQ:{marketKey:'MNQ::',baseTimeframe:'1m',fingerprint:hashes.get('MNQ'),sourceMode:'paged-v1'}},cells:[{symbol:'MNQ',timeframe:'1m'}]};
  const ticket={speed:1200,quantity:1,quantityPresets:[1,2,3,5,10],orderType:'market',orderPrice:''};
  const snapshot=(execution:any,cut:any,events:any[],detail:any)=>workspaceSnapshot({state:execution,cursor:cut,session:detail,layout,ticket,riskEvents:events,selection:{strategy:null,policy:'fixed',answers:[]},management:[]});
  const writerFor=(revision:number)=>createCheckpointWriter(revision,async(payload:any)=>{
   const result=await saveMultiMarketReplaySession(db,'owner',session.id,payload,dir);
   return {ok:!('error' in result),status:'error' in result?result.status:200,json:async()=>result};
  });
  const first=clone(snapshot(state,cursor,risk.events,session));
  assert.deepEqual(await writerFor(0).save(first),{revision:1});
  // Close the actual database connection, as on a server/container restart.
  db.close();db=new Database(filename);db.pragma('foreign_keys=ON');
  const saved=getReplaySession(db,'owner',session.id)!;
  assert.equal(saved.balance,10024);assert.equal(saved.tradeCount,0);
  assert.deepEqual(saved.checkpoint,first.checkpoint);
  const resumed=await loadPersistentMarketReplay(catalogue,saved,request);
  assert.deepEqual(resumed.state,clone(state));assert.deepEqual(resumed.cursor,cursor);
  assert.deepEqual(resumed.restoreLayout,layout);
  assert.deepEqual(multiMarketTotals(resumed.state,10000),multiMarketTotals(state,10000));
  assert.equal(resumed.state.books.filter((b:any)=>b.position).length,2);
  assert.ok(resumed.state.books.every((b:any)=>b.pendingOrders.length===2));
  // MGC has no visible chart. Its execution still advances together with MNQ.
  const initial={loaded:resumed,state:resumed.state,cursor:resumed.cursor,risk:resumed.risk,endedMarkets:resumed.endedMarkets,profile:saved.riskProfile,overridePending:false};
  const batch=await advancePlaybackBatch(initial,60,saved,{now:()=>0,maxWorkMs:Infinity});
  assert.equal(batch.error,'');assert.equal(batch.frames,1);
  assert.equal(marketBook(batch.model.state,'MNQ::').position.quantity,1);
  assert.equal(marketBook(batch.model.state,'MGC::').position.quantity,1);
  assert.deepEqual(multiMarketTotals(batch.model.state,10000),{realized:72,unrealized:48,balance:10072,equity:10120});
  const writer=writerFor(saved.revision);
  assert.deepEqual(await writer.save(snapshot(batch.model.state,batch.model.cursor,batch.model.risk.events,saved)),{revision:2});
  const final=await advancePlaybackBatch(batch.model,180,saved,{now:()=>0,maxWorkMs:Infinity});
  assert.equal(final.error,'');assert.equal(final.finished,true);
  assert.ok(final.model.state.books.every((b:any)=>!b.position&&!b.pendingOrders.length));
  assert.deepEqual(multiMarketTotals(final.model.state,10000),{realized:168,unrealized:0,balance:10168,equity:10168});
  // Compare uninterrupted sequential execution with resumed batched execution.
  while(!frame.finished){frame=await advanceLifecycleFrame(loaded.merged,state,cursor,{...ctx,events:risk.events});assert.equal(frame.error,undefined);({state,cursor,risk}=frame);}
  assert.deepEqual(final.model.state,state);assert.deepEqual(final.model.cursor,cursor);
  assert.deepEqual(await writer.save(snapshot(final.model.state,final.model.cursor,final.model.risk.events,saved)),{revision:3});
  const completed=getReplaySession(db,'owner',session.id)!;
  assert.equal(completed.status,'completed');assert.equal(completed.balance,10168);assert.equal(completed.tradeCount,2);
  assert.deepEqual(completed.trades!.map(t=>[t.instrument,t.pnl,t.reason]).sort(),[['MGC',140,'Take profit'],['MNQ',28,'Take profit']]);
  const projection=replayAnalytics(db,'owner');
  assert.deepEqual(projection.trades.map(t=>[t.ticker,t.netPL]).sort(),[['MGC',140],['MNQ',28]]);
  assert.deepEqual(projection.trades.map(t=>[t.replayTradeId,t.revealedAt,t.replayOrder]),completed.trades!.map((t,i)=>[t.id,t.revealedAt,i]));
  const {calculateAnalytics,calculateWinRate,groupTradesByDate}=require('../../../client/utils/analytics');
  const {filterInstruments}=require('../../../client/utils/instrumentFilter');
  assert.equal(calculateAnalytics(projection.trades).totalPL,168);
  assert.equal(calculateWinRate(projection.trades),100);
  assert.equal(Object.values(groupTradesByDate(projection.trades)).reduce((n:number,d:any)=>n+d.totalPL,0),168);
  assert.equal(calculateAnalytics(filterInstruments(projection.trades,['MNQ'])).totalPL,28);
  assert.equal(calculateAnalytics(filterInstruments(projection.trades,['MGC'])).totalPL,140);
  assert.equal(completed.winningTradeCount,2);assert.equal(completed.decisiveTradeCount,2);
  assert.equal(projection.accounts[0].winningTradeCount,2);assert.equal(projection.accounts[0].decisiveTradeCount,2);
 }finally{if(db.open)db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
