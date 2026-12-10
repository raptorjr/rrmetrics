import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import backtesting from '../routes/backtesting';
import {saveReplayDrawingSnapshots,readReplayDrawingSnapshots} from '../db/replay-drawing-snapshots';

test('persistent replay accounts resume across clients, isolate trades and reject stale checkpoints', async () => {
  const db = new Database(':memory:');
  try {
    db.pragma('foreign_keys = ON');
    const schema = fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
    db.exec(schema);
    for (const id of ['owner','other']) db.prepare('INSERT INTO profiles(id,email,password_hash,created_at) VALUES(?,?,?,?)').run(id,id+'@example.test','','2026-01-01');
    db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
    db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES('f','owner','p','NQ.csv','csv',1,'hash','ready','originals/nq.csv')").run();
    const start = '2026-01-01T00:00:00.000Z', end = '2026-01-01T00:10:00.000Z';
    db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES('d','owner','f','ohlcv','NQ','1m','ms',11,?,?,'normalized/nq.parquet')").run(start,end);
    const app = (id:string) => { const a=new Hono<{Bindings:Env;Variables:AuthContext}>();
      a.use('*',async(c,next)=>{c.set('db',db);c.set('user',{id,email:id+'@example.test'});await next();});a.route('/',backtesting);return a; };
    const desktop=app('owner'), laptop=app('owner'), other=app('other'), url='/api/backtesting/replay-sessions';
    const write=(a:typeof desktop,uri:string,method:string,body:unknown)=>a.request(uri,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const meta={name:'Breakout',description:'test',startingBalance:50000,startTime:start,endTime:end};
    assert.equal((await write(other,url,'POST',meta)).status,400);
    assert.equal((await write(desktop,url,'POST',{...meta,endTime:'2027-01-01'})).status,400);
    const created=await write(desktop,url,'POST',meta);assert.equal(created.status,201);
    const {session}=await created.json() as any;
    const second=await write(desktop,url,'POST',{...meta,name:'Second'});assert.equal(second.status,201);
    assert.equal((await laptop.request(url+'/'+session.id)).status,200);
    assert.equal((await other.request(url+'/'+session.id)).status,404);
    const analyticsUrl='/api/backtesting/replay-analytics', viewUrl='/api/backtesting/account-view';
    const emptyAnalytics=(await (await desktop.request(analyticsUrl)).json() as any);
    assert.equal(emptyAnalytics.accounts.length,2);assert.equal(emptyAnalytics.trades.length,0);
    assert.deepEqual(await (await other.request(analyticsUrl)).json(),{accounts:[],trades:[]});
    const settings={version:1,mode:'backtesting',trading:['manual::Practice'],backtesting:['replay::'+session.id]};
    assert.equal((await write(desktop,viewUrl+'?initialize=1','PUT',settings)).status,200);
    const attemptedInit=await write(laptop,viewUrl+'?initialize=1','PUT',{...settings,mode:'trading',backtesting:[]});
    assert.deepEqual(await attemptedInit.json(),{settings});
    assert.deepEqual(await (await laptop.request(viewUrl)).json(),{settings});
    assert.deepEqual(await (await other.request(viewUrl)).json(),{settings:null});
    assert.equal((await write(laptop,viewUrl,'PUT',{...settings,mode:'trading'})).status,200);
    assert.deepEqual(await (await desktop.request(viewUrl)).json(),{settings:{...settings,mode:'trading'}});
    assert.equal((await write(desktop,viewUrl,'PUT',settings)).status,200);
    assert.equal((await write(desktop,viewUrl,'PUT',{...settings,backtesting:['manual::Practice']})).status,400);
    assert.equal((await write(desktop,viewUrl,'PUT',{...settings,trading:['replay::'+session.id]})).status,400);
    const instrumentSettings={...settings,instruments:{trading:['MNQ','MGC','MNQ'],backtesting:[]}};
    assert.equal((await write(desktop,viewUrl,'PUT',instrumentSettings)).status,200);
    assert.deepEqual(await (await laptop.request(viewUrl)).json(),{settings:{...settings,instruments:{trading:['MNQ','MGC'],backtesting:[]}}});
    assert.deepEqual(await (await other.request(viewUrl)).json(),{settings:null});
    assert.equal((await write(desktop,viewUrl,'PUT',{...settings,instruments:{trading:null,backtesting:['']}})).status,400);
    assert.equal((await write(desktop,viewUrl,'PUT',settings)).status,200);
    const journalFilters={periods:{trading:{type:'custom',startDate:'2026-11-01',endDate:'2026-11-30'},backtesting:'month-2025-03',practice:'month:13'},evaluation:'only',trades:{searchTicker:'MNQ',sideFilters:['long','wins'],filterTags:['tag-a'],trackingView:'all'}};
    const filterSettings={...instrumentSettings,journalFilters};
    assert.equal((await write(desktop,viewUrl,'PUT',filterSettings)).status,200);
    assert.deepEqual(await (await laptop.request(viewUrl)).json(),{settings:{...filterSettings,instruments:{trading:['MNQ','MGC'],backtesting:[]}}});
    assert.deepEqual(await (await other.request(viewUrl)).json(),{settings:null});
    for(const periods of [{...journalFilters.periods,trading:'month:13'},{...journalFilters.periods,practice:'month-2025-03'},{...journalFilters.periods,trading:{type:'custom',startDate:'2026-02-30',endDate:''}},{...journalFilters.periods,trading:{type:'custom',startDate:'2026-12-01',endDate:'2026-11-30'}}]){
      assert.equal((await write(laptop,viewUrl,'PUT',{...filterSettings,journalFilters:{...journalFilters,periods}})).status,400);
    }
    assert.equal((await write(laptop,viewUrl,'PUT',{...filterSettings,journalFilters:{...journalFilters,trades:{...journalFilters.trades,sideFilters:['unknown']}}})).status,400);
    assert.deepEqual(await (await desktop.request(viewUrl)).json(),{settings:{...filterSettings,instruments:{trading:['MNQ','MGC'],backtesting:[]}}});
    assert.equal((await write(desktop,viewUrl,'PUT',settings)).status,200);
    const concentrationUrl='/api/backtesting/concentration-settings';
    const defaultConcentration=await (await desktop.request(concentrationUrl)).json() as any;
    assert.equal(defaultConcentration.settings.focusMinutes,45);
    assert.equal(defaultConcentration.profileKey,'owner');
    const concentration={...defaultConcentration.settings,focusMinutes:30};
    assert.equal((await write(desktop,concentrationUrl,'PUT',concentration)).status,200);
    assert.deepEqual(await (await laptop.request(concentrationUrl)).json(),{settings:concentration,profileKey:'owner'});
    assert.equal((await (await other.request(concentrationUrl)).json() as any).settings.focusMinutes,45);
    assert.equal((await write(desktop,concentrationUrl,'PUT',{...concentration,focusMinutes:0})).status,400);
    assert.equal((await write(desktop,concentrationUrl,'PUT',{...concentration,longBreakMinutes:1})).status,400);
    const time=Date.parse(start)/1000;
    const closed={id:'replay-1',direction:'long',quantity:1,entryPrice:100,exitPrice:110,entryTime:time,exitTime:time+60,pnl:200,rMultiple:2,fills:[
      {direction:'long',quantity:1,price:100,time,kind:'entry'},
      {direction:'short',quantity:1,price:110,time:time+60,kind:'exit'}]};
    const open={id:'replay-2',direction:'long',quantity:1,entryPrice:110,entryTime:time+120,stopPrice:105,targetPrice:120,realizedPnl:20,fills:[
      {direction:'long',quantity:2,price:110,time:time+120,kind:'entry'},
      {direction:'short',quantity:1,price:111,time:time+180,kind:'exit'}]};
    const checkpoint={version:1,marketKey:'NQ::',timeframe:'1m',fingerprint:'a'.repeat(64),index:3,barCount:11,time:time+180,orderSequence:2,quantity:1,quantityPresets:[1,2,3,100,150],speed:2,orderType:'market',orderPrice:'',position:open,pendingOrder:null,layout:{v:1,kind:'grid',layout:'1x2',cells:[{chart:{drawings:[{id:'drawing'}]}},{}]}};
    const save=url+'/'+session.id+'/checkpoint', payload={revision:0,checkpoint,trades:[closed]};
    const sample=(tradeId:string,phase:string,activeMs:number)=>({tradeId,phase,activeMs,cycles:1,observedAt:Date.parse('2026-11-30T12:00:00Z')});
    const concentrationObservations=[sample('replay-1','entry',60000),sample('replay-1','exit',120000),sample('replay-2','entry',180000),sample('replay-99','entry',180000),sample('replay-2','exit',180000),sample('replay-2','entry',-1)];
    assert.equal((await write(desktop,save,'PUT',{...payload,checkpoint:{...checkpoint,quantity:101}})).status,400);
    assert.equal((await write(desktop,save,'PUT',{...payload,checkpoint:{...checkpoint,quantityPresets:[1,2,3,100,151]}})).status,400);
    const drawing={id:'line-1',type:'horizontalLine',anchors:[{time:time*1000,price:100}]};
    const originalDrawing={tradeId:closed.id,fillIndex:0,marketKey:'NQ::',time,drawings:[drawing],chartSetup:{timeframe:'5m',indicators:[{id:'ema',instanceId:'ema-1',params:{period:20}}]}};
    const exitDrawing={tradeId:closed.id,fillIndex:1,marketKey:'NQ::',time:time+60,drawings:[]};
    const openDrawing={tradeId:open.id,fillIndex:0,marketKey:'NQ::',time:time+120,drawings:[drawing]};
    const drawingsUrl=url+'/'+session.id+'/reviews/'+closed.id+'/drawings';
    const observed=await write(desktop,save,'PUT',{...payload,concentrationObservations,drawingSnapshots:[originalDrawing,exitDrawing,openDrawing,{...originalDrawing,marketKey:'MNQ::'},{...exitDrawing,time:time+120},originalDrawing]});
    assert.deepEqual(await (await laptop.request(drawingsUrl)).json(),{snapshots:[originalDrawing,exitDrawing]});
    assert.equal((await other.request(drawingsUrl)).status,404);
    assert.equal((await desktop.request(url+'/'+session.id+'/reviews/'+open.id+'/drawings')).status,404);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM replay_drawing_snapshots WHERE session_id=?').get(session.id) as any).n,3);
    assert.equal(observed.status,200);const observedResult=await observed.json() as any;assert.equal(observedResult.concentrationIgnored,3);assert.equal(observedResult.drawingSnapshotsIgnored,3);
    const observationCount=(sid:string)=>(db.prepare('SELECT COUNT(*) AS n FROM replay_concentration_observations WHERE session_id=?').get(sid) as any).n;
    assert.equal(observationCount(session.id),3);
    assert.equal((db.prepare("SELECT active_ms FROM replay_concentration_observations WHERE session_id=? AND trade_id='replay-1' AND phase='entry'").get(session.id) as any).active_ms,60000);
    assert.equal((await write(laptop,save,'PUT',{...payload,concentrationObservations})).status,409);
    assert.equal((await write(other,save,'PUT',{...payload,revision:1})).status,404);
    const restored=(await (await laptop.request(url+'/'+session.id)).json() as any).session;
    assert.deepEqual(restored.checkpoint,checkpoint);assert.deepEqual(restored.trades,[closed]);assert.deepEqual(restored.priorSessions,[]);
    const projected=(await (await desktop.request(analyticsUrl)).json() as any);
    assert.equal(projected.accounts.length,2);assert.equal(projected.trades.length,1);
    assert.equal(projected.trades[0].manualPL,200);assert.equal(projected.trades[0].domain,'backtesting');
    assert.equal(projected.trades[0].ticker,'NQ');assert.equal(projected.trades[0].quantity,1);
    assert.equal(projected.trades[0].enterTime,start);assert.deepEqual(projected.trades[0].fills,closed.fills);
    assert.equal(projected.accounts.find((a:any)=>a.id===session.id).balance,50220);
    assert.equal(restored.balance,50220);assert.equal(restored.tradeCount,1);assert.equal(restored.progress,30);
    assert.equal((await write(laptop,save,'PUT',{...payload,revision:1,trades:[]})).status,409);
    assert.equal((await write(laptop,save,'PUT',{...payload,revision:1,checkpoint:{...checkpoint,fingerprint:'b'.repeat(64)}})).status,409);
    const retrospective=await write(laptop,save,'PUT',{...payload,revision:1,concentrationObservations:[sample('replay-1','entry',1),sample('replay-2','entry',1)],drawingSnapshots:[{...originalDrawing,drawings:[]}]});
    assert.equal(retrospective.status,200);const retrospectiveResult=await retrospective.json() as any;assert.equal(retrospectiveResult.concentrationIgnored,2);assert.equal(retrospectiveResult.drawingSnapshotsIgnored,1);
    assert.deepEqual(await (await laptop.request(drawingsUrl)).json(),{snapshots:[originalDrawing,exitDrawing]});
    assert.equal(observationCount(session.id),3);
    db.exec(schema);
    db.prepare("DELETE FROM market_data_files WHERE id='f'").run();
    const again=(await (await laptop.request(url+'/'+session.id)).json() as any).session;
    assert.equal(again.revision,2);assert.equal(again.trades.length,1);
    const reset={revision:2,restart:true,checkpoint:{...checkpoint,index:0,time,position:null,pendingOrder:null,speed:83,speedMode:'time'},trades:[]};
    assert.equal((await write(other,save,'PUT',reset)).status,404);
    assert.equal((await write(laptop,save,'PUT',{...reset,revision:1})).status,409);
    assert.equal((await write(laptop,save,'PUT',{...reset,checkpoint:{...reset.checkpoint,position:open}})).status,400);
    for(const speed of [0,1201,1.5,'83'])assert.equal((await write(laptop,save,'PUT',{...reset,checkpoint:{...reset.checkpoint,speed}})).status,400);
    assert.equal((await write(laptop,save,'PUT',reset)).status,200);
    assert.equal(observationCount(session.id),0);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM replay_drawing_snapshots WHERE session_id=?').get(session.id) as any).n,0);
    const restarted=(await (await laptop.request(url+'/'+session.id)).json() as any).session;
    assert.equal(restarted.revision,3);assert.equal(restarted.balance,50000);assert.equal(restarted.progress,0);assert.equal(restarted.trades.length,0);
    assert.deepEqual(restarted.checkpoint.layout,checkpoint.layout);assert.equal(restarted.checkpoint.speed,83);
    assert.equal((await write(desktop,save,'PUT',payload)).status,409);
    // Management actions are owner scoped, validate names and reject stale list revisions.
    const uri=url+'/'+session.id;
    const secondSession=(await second.json() as any).session;
    const rename={revision:3,name:'  London practice  '};
    assert.equal((await write(other,uri,'PATCH',rename)).status,404);
    assert.equal((await write(laptop,uri,'PATCH',{...rename,name:'  '})).status,400);
    assert.equal((await write(laptop,uri,'PATCH',{...rename,name:'x'.repeat(121)})).status,400);
    assert.equal((await write(laptop,uri,'PATCH',{...rename,revision:2})).status,409);
    const renamed=await write(laptop,uri,'PATCH',rename);
    assert.equal(renamed.status,200);
    const renamedSession=(await renamed.json() as any).session;
    assert.equal(renamedSession.name,'London practice');assert.equal(renamedSession.id,session.id);
    assert.equal(renamedSession.revision,4);
    const afterRename=(await (await desktop.request(uri)).json() as any).session;
    assert.deepEqual(afterRename.checkpoint,restarted.checkpoint);
    assert.deepEqual(afterRename.trades,restarted.trades);
    assert.equal(afterRename.balance,restarted.balance);
    assert.equal((await write(desktop,save,'PUT',{revision:4,checkpoint,trades:[closed],concentrationObservations:[sample('replay-1','exit',60000)]})).status,200);
    assert.equal(observationCount(session.id),1);
    // A different session can have the same trade ID; it must survive deletion.
    const otherSave=url+'/'+secondSession.id+'/checkpoint';
    assert.equal((await write(desktop,otherSave,'PUT',{...payload,concentrationObservations:[sample('replay-1','entry',90000)]})).status,200);
    assert.equal(observationCount(secondSession.id),1);
    assert.equal((await write(other,uri,'DELETE',{revision:5})).status,404);
    assert.equal((await write(laptop,uri,'DELETE',{})).status,400);
    assert.equal((await write(laptop,uri,'DELETE',{revision:4})).status,409);
    assert.equal((await write(laptop,uri,'DELETE',{revision:5})).status,200);
    assert.equal((await desktop.request(uri)).status,404);
    assert.equal((await write(desktop,save,'PUT',{revision:5,checkpoint,trades:[closed]})).status,404);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM replay_session_trades WHERE session_id=?').get(session.id) as any).n,0);
    assert.equal(observationCount(session.id),0);assert.equal(observationCount(secondSession.id),1);
    const untouched=(await (await desktop.request(url+'/'+secondSession.id)).json() as any).session;
    assert.deepEqual(untouched.trades,[closed]);assert.equal(untouched.name,'Second');
    assert.equal((await write(laptop,url+'/'+secondSession.id,'PATCH',{revision:1,name:'Renamed second'})).status,200);
    const renamedWithTrades=(await (await desktop.request(url+'/'+secondSession.id)).json() as any).session;
    assert.equal(renamedWithTrades.name,'Renamed second');
    assert.deepEqual(renamedWithTrades.trades,[closed]);assert.deepEqual(renamedWithTrades.checkpoint,checkpoint);
    assert.equal(renamedWithTrades.balance,untouched.balance);
    const finalAnalytics=(await (await desktop.request(analyticsUrl)).json() as any);
    assert.equal(finalAnalytics.accounts.length,1);assert.equal(finalAnalytics.trades.length,1);
    assert.equal(finalAnalytics.trades[0].account,'Renamed second');assert.equal(finalAnalytics.trades[0].replaySessionId,secondSession.id);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM trades').get() as any).n,0);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM backtesting_trades').get() as any).n,0);
  } finally {db.close();}
});

test('old simulated accounts become finite backtests without deleting records or re-enabling continuation', async()=>{
  const db=new Database(':memory:');
  try {
    db.pragma('foreign_keys = ON');
    const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
    db.exec(schema.split('-- Account mode is immutable')[0]);
    db.prepare("INSERT INTO profiles(id,email,password_hash,created_at) VALUES('owner','owner@example.test','','2026-01-01')").run();
    const start='2025-01-01T00:00:00.000Z',end='2025-01-31T23:59:00.000Z';
    db.prepare('INSERT INTO replay_sessions(id,user_id,name,start_time,end_time,starting_balance_cents,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('old','owner','Old test',start,end,5000000,start,start);
    db.exec(schema);db.exec(schema);
    const {getReplaySession}=await import('../db/replay-sessions');
    const session=getReplaySession(db,'owner','old')!;
    assert.equal(session.accountId,'old');assert.equal(session.mode,'backtest');assert.equal(session.canContinue,false);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM replay_account_modes").get() as any).n,1);
    assert.equal(getReplaySession(db,'other','old'),null);
  }finally{db.close();}
});

test('practice selects a fixed twelve-month pool without replacement, carries balance and isolates randomized dates', async()=>{
  const db=new Database(':memory:');
  try{
    db.pragma('foreign_keys = ON');
    const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
    db.exec(schema);
    for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash,created_at) VALUES(?,?,?,?)').run(id,id+'@example.test','','2026-01-01');
    db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
    db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES('f','owner','p','NQ.csv','csv',1,'hash','ready','originals/nq.csv')").run();
    const start='2024-01-01T00:00:00.000Z',end='2025-01-31T23:59:00.000Z';
    db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES('d','owner','f','ohlcv','NQ','1m','ms',500000,?,?,'normalized/nq.parquet')").run(start,end);
    const app=(id:string)=>{const a=new Hono<{Bindings:Env;Variables:AuthContext}>();a.use('*',async(c,next)=>{c.set('db',db);c.set('user',{id,email:id+'@example.test'});await next();});a.route('/',backtesting);return a;};
    const desktop=app('owner'),laptop=app('owner'),other=app('other'),url='/api/backtesting/replay-sessions';
    const write=(a:typeof desktop,uri:string,method:string,body:unknown)=>a.request(uri,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const get=async(id:string)=>(await (await laptop.request(url+'/'+id)).json() as any).session;
    const availability='/api/backtesting/practice-availability';
    assert.deepEqual(await (await desktop.request(availability)).json(),{availableMonths:13,requiredMonths:12,ready:true,testMonths:0,testReady:false,importedMarkets:['NQ'],marketChoices:[{instruments:['NQ'],commonMonths:13}],automaticMarkets:['NQ']});
    assert.deepEqual(await (await other.request(availability)).json(),{availableMonths:0,requiredMonths:12,ready:false,testMonths:0,testReady:false,importedMarkets:[],marketChoices:[],automaticMarkets:null});
    const meta={name:'My practice',mode:'practice',startingBalance:50000};
    assert.equal((await write(other,url,'POST',meta)).status,400);
    assert.equal((await write(desktop,url,'POST',{...meta,startTime:start,endTime:end})).status,400);
    assert.equal((await write(desktop,url,'POST',{...meta,mode:'bad'})).status,400);
    const created=await write(desktop,url,'POST',meta);assert.equal(created.status,201);
    let session=(await created.json() as any).session;
    const accountId=session.accountId;
    assert.equal(session.mode,'practice');assert.equal(session.name,'Year 1 · January');assert.equal(session.accountName,'My practice');assert.deepEqual(session.requiredMarkets,['NQ']);
    const storedPool=(db.prepare('SELECT month_pool_json FROM replay_account_modes WHERE account_id=?').get(accountId) as any).month_pool_json;
    const pool=JSON.parse(storedPool) as {startTime:string;endTime:string}[];
    assert.equal(pool.length,12);assert.equal(pool.some(m=>m.startTime===start),false);
    const used=new Set<string>();
    const continuation=(s:any)=>({name:'Next month',mode:'practice',accountId,previousSessionId:s.id,previousRevision:s.revision});
    const checkpoint=(s:any,index:number,extra:Record<string,unknown>={})=>({version:1,marketKey:'NQ::',timeframe:'1m',fingerprint:'a'.repeat(64),index,barCount:11,time:Date.parse(s.startTime)/1000+index*60,orderSequence:2,quantity:1,quantityPresets:[1,2,3,5,10],speed:83,speedMode:'time',orderType:'market',orderPrice:'',position:null,pendingOrder:null,layout:{v:1,kind:'grid',layout:'1x2',cells:[{v:1,symbol:'NQ',timeframe:'1m',indicatorLegendCollapsed:true,chart:null},{v:1,symbol:'NQ',timeframe:'5m',indicatorLegendCollapsed:false,chart:null}]},...extra});
    const trade=(s:any,pnl=200)=>{const time=Date.parse(s.startTime)/1000;return {id:'replay-1',direction:'long',quantity:1,entryPrice:100,exitPrice:110,entryTime:time,exitTime:time+60,pnl,rMultiple:2,fills:[{direction:'long',quantity:1,price:100,time,kind:'entry'},{direction:'short',quantity:1,price:110,time:time+60,kind:'exit'}]};};
    const pending={id:'replay-2',direction:'long',quantity:1,type:'limit',triggerPrice:99,stopPrice:null,targetPrice:null};
    const firstId=session.id;
    const initialCatalogue=(await (await desktop.request('/api/backtesting/replay-analytics')).json() as any);
    assert.equal(initialCatalogue.accounts.length,1);
    assert.equal(initialCatalogue.accounts[0].key,'replay::'+accountId);
    assert.equal(initialCatalogue.accounts[0].mode,'practice');
    assert.equal(initialCatalogue.accounts[0].tradeCount,0);
    assert.deepEqual(initialCatalogue.trades,[]);
    assert.equal(initialCatalogue.practicePeriods.length,1);
    assert.equal(initialCatalogue.practicePeriods[0].sequence,1);
    assert.deepEqual(initialCatalogue.practicePeriods[0].trades,[]);
    assert.deepEqual(await (await other.request('/api/backtesting/replay-analytics')).json(),{accounts:[],trades:[]});
    // A partial month cannot continue, rewind, restart or accept orders at its final bar.
    assert.equal((await write(desktop,url,'POST',continuation(session))).status,400);
    const save=url+'/'+session.id+'/checkpoint';
    assert.equal((await write(desktop,save,'PUT',{revision:0,checkpoint:checkpoint(session,3),trades:[trade(session)]})).status,200);
    session=await get(session.id);
    assert.equal(session.canContinue,false);assert.equal(session.balance,50200);
    const partialCatalogue=(await (await laptop.request('/api/backtesting/replay-analytics')).json() as any);
    assert.equal(partialCatalogue.accounts.length,1);
    const partial=partialCatalogue.accounts[0];
    assert.equal(partial.id,accountId);assert.equal(partial.name,'My practice');assert.equal(partial.periodName,'Year 1 · January');
    assert.equal(partial.progress,30);assert.equal(partial.startingBalance,50000);assert.equal(partial.balance,50200);
    assert.equal(partial.realizedPnl,200);assert.equal(partial.tradeCount,1);assert.equal(partial.winRate,100);
    assert.deepEqual(partialCatalogue.trades,[]);
    assert.equal(partialCatalogue.practicePeriods[0].balance,50200);
    assert.equal(partialCatalogue.practicePeriods[0].instrument,'NQ');
    assert.equal(partialCatalogue.practicePeriods[0].trades[0].pnl,200);
    assert.equal(partialCatalogue.practicePeriods[0].position,null);
    assert.equal((await write(desktop,url,'POST',continuation(session))).status,400);
    assert.equal((await write(desktop,save,'PUT',{revision:1,restart:true,checkpoint:checkpoint(session,0),trades:[]})).status,409);
    assert.equal((await write(desktop,save,'PUT',{revision:1,checkpoint:checkpoint(session,2),trades:[trade(session)]})).status,409);
    assert.equal((await write(desktop,save,'PUT',{revision:1,checkpoint:checkpoint(session,10,{pendingOrder:pending}),trades:[trade(session)]})).status,400);
    assert.equal((await write(desktop,url+'/'+session.id,'PATCH',{revision:1,name:'Reroll'})).status,400);
    // Complete twelve distinct source months, then continue to year two.
    for(let month=1;month<=12;month++){
      assert.ok(pool.some(m=>m.startTime===session.startTime));
      assert.equal(used.has(session.startTime),false);used.add(session.startTime);
      assert.equal(session.sequence,month);assert.equal(session.startingBalance,50000+(month-1)*200);
      const original=await get(session.id);assert.equal(original.startTime,session.startTime);
      const payload={revision:session.revision,checkpoint:checkpoint(session,10),trades:[trade(session)]};
      assert.equal((await write(desktop,url+'/'+session.id+'/checkpoint','PUT',payload)).status,200);
      session=await get(session.id);
      assert.equal(session.status,'completed');assert.equal(session.canContinue,true);
      assert.equal((await write(desktop,url+'/'+session.id+'/checkpoint','PUT',{...payload,revision:session.revision,checkpoint:checkpoint(session,9)})).status,409);
      assert.equal((await write(other,url,'POST',continuation(session))).status,400);
      assert.equal((await write(desktop,url,'POST',{...continuation(session),previousRevision:session.revision-1})).status,400);
      assert.equal((await write(desktop,url,'POST',{...continuation(session),startTime:start,endTime:end})).status,400);
      if(month===1){
        // Missing original pool data blocks continuation without sealing or rerolling.
        db.prepare("UPDATE market_data_files SET import_status='uploaded' WHERE id='f'").run();
        assert.equal((await write(desktop,url,'POST',continuation(session))).status,400);
        assert.equal((await get(session.id)).revision,session.revision);
        db.prepare("UPDATE market_data_files SET import_status='ready' WHERE id='f'").run();
        // New data doesn't replace the already persisted pool.
        db.prepare("UPDATE market_data_file_datasets SET end_time='2025-03-31T23:59:00.000Z' WHERE id='d'").run();
      }
      const nextRequest=continuation(session);
      const next=await write(laptop,url,'POST',nextRequest);assert.equal(next.status,201);
      const previous=await get(session.id);assert.equal(previous.sealed,true);assert.equal(previous.revision,session.revision+1);
      assert.equal((await write(desktop,url,'POST',nextRequest)).status,400);
      assert.equal((await write(desktop,url+'/'+session.id+'/checkpoint','PUT',{...payload,revision:previous.revision})).status,409);
      session=(await next.json() as any).session;
      assert.equal(session.accountId,accountId);
      assert.equal(session.priorSessions.length,month);
      assert.deepEqual(session.priorSetup?.layout?.cells.map((c:any)=>c.indicatorLegendCollapsed),[true,false]);
      assert.equal(session.priorSessions[0].id,firstId);
      assert.equal(session.priorSessions[0].instrument,'NQ');
      assert.equal(session.priorSessions[0].trades[0].pnl,200);
      assert.equal(session.accountStartingBalance,50000);
      assert.equal(session.startingBalance,50000+month*200);
      assert.equal((db.prepare('SELECT month_pool_json FROM replay_account_modes WHERE account_id=?').get(accountId) as any).month_pool_json,storedPool);
      db.exec(schema); // migration stays idempotent and never replaces the pool
    }
    assert.equal(used.size,12);assert.equal(session.sequence,13);assert.equal(session.name,'Year 2 · January');assert.ok(used.has(session.startTime));
    assert.equal((await write(desktop,url+'/'+session.id,'DELETE',{revision:0})).status,409);
    // Account discovery includes all completed virtual months, but their randomized
    // history cannot leak into date-ordered shared analytics.
    const yearCatalogue=(await (await desktop.request('/api/backtesting/replay-analytics')).json() as any);
    assert.equal(yearCatalogue.accounts.length,1);
    assert.equal(yearCatalogue.accounts[0].id,accountId);
    assert.equal(yearCatalogue.accounts[0].periodName,'Year 2 · January');
    assert.equal(yearCatalogue.accounts[0].tradeCount,12);
    assert.equal(yearCatalogue.accounts[0].balance,52400);
    assert.equal(yearCatalogue.accounts[0].realizedPnl,2400);
    assert.equal(yearCatalogue.accounts[0].startingBalance,50000);
    assert.deepEqual(yearCatalogue.trades,[]);
    assert.deepEqual(yearCatalogue.practicePeriods.map((p:any)=>p.sequence),Array.from({length:13},(_,i)=>i+1));
    assert.equal(yearCatalogue.practicePeriods[0].startingBalance,50000);
    assert.equal(yearCatalogue.practicePeriods[12].balance,52400);
    assert.equal(yearCatalogue.practicePeriods.reduce((n:number,p:any)=>n+p.trades.length,0),12);
    const loss=trade(session,-52400);
    assert.equal((await write(desktop,url+'/'+session.id+'/checkpoint','PUT',{revision:0,checkpoint:checkpoint(session,10),trades:[loss]})).status,200);
    const exhausted=await get(session.id);assert.equal(exhausted.accountStatus,'depleted');assert.equal(exhausted.canContinue,false);
    assert.equal((await write(desktop,url,'POST',continuation(exhausted))).status,400);
    const classic=(await (await write(desktop,url,'POST',{name:'Classic',mode:'backtest',startingBalance:10000,startTime:start,endTime:'2024-01-01T00:10:00.000Z'})).json() as any).session;
    assert.equal(classic.mode,'backtest');
    assert.equal((await write(desktop,url+'/'+classic.id+'/checkpoint','PUT',{revision:0,checkpoint:checkpoint(classic,10),trades:[]})).status,200);
    const completed=await get(classic.id);assert.equal(completed.canContinue,false);assert.equal(completed.status,'completed');
    assert.equal((await write(desktop,url,'POST',{...continuation(completed),accountId:classic.accountId})).status,400);
    assert.equal((await write(desktop,url+'/'+classic.id+'/checkpoint','PUT',{revision:completed.revision,restart:true,checkpoint:checkpoint(classic,0),trades:[]})).status,409);
    const accounts=(await (await desktop.request('/api/backtesting/replay-analytics')).json() as any).accounts;
    assert.equal(accounts.length,2);
    assert.equal(accounts.find((a:any)=>a.mode==='backtest').id,classic.id);
    assert.equal(accounts.find((a:any)=>a.mode==='practice').id,accountId);
    assert.equal(accounts.find((a:any)=>a.mode==='practice').accountStatus,'depleted');
    const all=(await (await desktop.request(url)).json() as any).sessions;
    const snapshot={sessions:all.filter((s:any)=>s.accountId===accountId).map((s:any)=>({id:s.id,revision:s.revision}))};
    const accountUrl='/api/backtesting/replay-accounts/'+accountId;
    assert.equal((await write(other,accountUrl,'DELETE',snapshot)).status,404);
    assert.equal((await write(desktop,accountUrl,'DELETE',{sessions:snapshot.sessions.slice(1)})).status,409);
    assert.equal((await write(desktop,accountUrl,'DELETE',snapshot)).status,200);
    assert.equal((await get(classic.id)).mode,'backtest');
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM market_data_file_datasets').get() as any).n,1);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM trades').get() as any).n,0);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM backtesting_trades').get() as any).n,0);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM replay_account_modes WHERE mode='practice'").get() as any).n,0);
  }finally{db.close();}
});

test('MNQ development pool permits three months without weakening normal practice',async()=>{
 const db=new Database(':memory:');try{
 db.pragma('foreign_keys = ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 db.prepare("INSERT INTO profiles(id,email,password_hash,created_at) VALUES('owner','owner@example.test','','2026-01-01')").run();
 db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
 db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES('f','owner','p','MNQ.csv','csv',1,'hash','ready','originals/mnq.csv')").run();
 db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES('d','owner','f','ohlcv','MNQ','1m','ms',90000,?,?,'normalized/mnq.parquet')").run('2025-01-02T00:00:00.000Z','2025-03-30T23:59:00.000Z');
 const {practiceAvailability,createReplaySession,saveReplaySession}=await import('../db/replay-sessions');
 assert.equal(practiceAvailability(db,'owner').testReady,true);assert.equal(practiceAvailability(db,'owner').ready,false);
 const meta={name:'Development',mode:'practice',startingBalance:50000};assert.equal(createReplaySession(db,'owner',meta),null);
 const mask={version:1,hideDates:true,shiftPrices:true};
 assert.equal(createReplaySession(db,'owner',{...meta,developmentTest:true,mask:{...mask,version:2}}),null);
 let session=createReplaySession(db,'owner',{...meta,developmentTest:true,mask})!;assert.ok(session.developmentTest);assert.deepEqual(session.mask,mask);
 db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 const accountId=session.accountId;
 const seen=new Set();for(let i=0;i<4;i++){
 if(i<3){assert.ok(!seen.has(session.startTime));seen.add(session.startTime);}else assert.ok(seen.has(session.startTime));
 const checkpoint={version:1,maskVersion:1,marketKey:'MNQ::',timeframe:'1m',fingerprint:'a'.repeat(64),index:1,barCount:2,time:Date.parse(session.startTime)/1000+60,orderSequence:0,quantity:1,quantityPresets:[1,2,3,5,10],speed:83,speedMode:'time',orderType:'market',orderPrice:'',position:null,pendingOrder:null,layout:{v:1,kind:'grid',cells:[]}};
 assert.equal('error' in saveReplaySession(db,'owner',session.id,{revision:0,checkpoint:{...checkpoint,marketKey:'NQ::'},trades:[]}),true);
 assert.equal('error' in saveReplaySession(db,'owner',session.id,{revision:0,checkpoint:{...checkpoint,maskVersion:undefined},trades:[]}),true);
 assert.equal('error' in saveReplaySession(db,'owner',session.id,{revision:0,checkpoint,trades:[]}),false);
 assert.equal(createReplaySession(db,'owner',{name:'Next',mode:'practice',accountId,previousSessionId:session.id,previousRevision:1,mask:{...mask,shiftPrices:false}}),null);
 session=createReplaySession(db,'owner',{name:'Next',mode:'practice',accountId:session.accountId,previousSessionId:session.id,previousRevision:1})!;assert.ok(session.developmentTest);assert.deepEqual(session.mask,mask);
 }
 }finally{db.close();}
});

test('separate MNQ files support multi-month backtests and a three-month partial development pool',async()=>{
 const db=new Database(':memory:');try{
  db.pragma('foreign_keys = ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash,created_at) VALUES('owner','owner@example.test','','2026-01-01')").run();
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  const ranges=[['2026-09-01T00:00:00.000Z','2026-09-30T23:59:50.000Z'],['2026-10-01T00:00:00.000Z','2026-10-30T20:59:50.000Z'],['2026-11-01T23:00:00.000Z','2026-11-25T04:14:20.000Z']];
  ranges.forEach(([start,end],i)=>{
   db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES(?,'owner','p',?,'parquet',1,?,'ready',?)").run('f'+i,'fixture'+i+'.parquet','hash'+i,'originals/f'+i);
   db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES(?,'owner',?,'ohlcv','MNQ','10s','ms',100,?,?,?)").run('d'+i,'f'+i,start,end,'normalized/d'+i);
  });
  const {practiceAvailability,createReplaySession}=await import('../db/replay-sessions');
  assert.deepEqual(practiceAvailability(db,'owner'),{availableMonths:2,requiredMonths:12,ready:false,testMonths:3,testReady:true,importedMarkets:['MNQ'],marketChoices:[],automaticMarkets:null});
  const startTime=ranges[0][0],endTime=ranges[2][1];
  assert.ok(createReplaySession(db,'owner',{name:'Multi-file',startingBalance:50000,startTime,endTime}));
  assert.ok(createReplaySession(db,'owner',{name:'Practice',startingBalance:50000,mode:'practice',developmentTest:true}));
  db.prepare("UPDATE market_data_file_datasets SET source_symbol='MNQZ6' WHERE id='d2'").run();
  assert.equal(createReplaySession(db,'owner',{name:'Mixed contracts',startingBalance:50000,startTime,endTime}),null);
  db.prepare("UPDATE market_data_file_datasets SET source_symbol=NULL,start_time='2026-11-01T23:00:10.000Z' WHERE id='d2'").run();
  assert.equal(createReplaySession(db,'owner',{name:'Real boundary gap',startingBalance:50000,startTime,endTime}),null);
 }finally{db.close();}
});

test('practice automatically includes all compatible markets, asks only for coverage compromises and freezes the chosen pool',async()=>{
 const db=new Database(':memory:');try{
  db.pragma('foreign_keys = ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash,created_at) VALUES('owner','owner@example.test','','2026-01-01')").run();
  db.prepare("INSERT INTO market_data_providers(id,user_id,provider_type,display_name) VALUES('p','owner','historical_futures','Historical Futures')").run();
  const add=(instrument:string,start:string,end:string)=>{
    db.prepare("INSERT INTO market_data_files(id,user_id,provider_id,original_filename,input_format,file_size_bytes,content_sha256,import_status,original_storage_key) VALUES(?,'owner','p',?,'parquet',1,?,'ready',?)").run(instrument,instrument+'.parquet','hash'+instrument,'originals/'+instrument);
    db.prepare("INSERT INTO market_data_file_datasets(id,user_id,file_id,data_kind,instrument,timeframe,timestamp_unit,row_count,start_time,end_time,normalized_storage_key) VALUES(?,'owner',?,'ohlcv',?,'1m','ms',500000,?,?,?)").run('d'+instrument,instrument,instrument,start,end,'normalized/'+instrument);
  };
  const start='2024-01-01T00:00:00.000Z',end='2024-12-31T23:59:00.000Z';
  add('MNQ',start,end);add('ES',start,end);
  const {practiceAvailability,createReplaySession,saveReplaySession,getReplaySession}=await import('../db/replay-sessions');
  const meta={name:'Practice',mode:'practice',startingBalance:50000};
  assert.deepEqual(practiceAvailability(db,'owner').automaticMarkets,['ES','MNQ']);
  const automatic=createReplaySession(db,'owner',meta)!;assert.deepEqual(automatic.requiredMarkets,['ES','MNQ']);
  add('GC','2025-01-01T00:00:00.000Z','2025-12-31T23:59:00.000Z');
  const options=practiceAvailability(db,'owner');assert.equal(options.automaticMarkets,null);
  assert.deepEqual(options.marketChoices,[{instruments:['ES','MNQ'],commonMonths:12},{instruments:['GC'],commonMonths:12}]);
  assert.equal(createReplaySession(db,'owner',meta),null);
  assert.equal(createReplaySession(db,'owner',{...meta,requiredMarkets:['ES','GC']}),null);
  const selected=createReplaySession(db,'owner',{...meta,requiredMarkets:['MNQ','ES']})!;
  assert.deepEqual(selected.requiredMarkets,['ES','MNQ']);
  const checkpoint={version:1,marketKey:'MNQ::',timeframe:'1m',fingerprint:'a'.repeat(64),index:1,barCount:2,time:Date.parse(selected.startTime)/1000+60,orderSequence:0,quantity:1,quantityPresets:[1,2,3,5,10],speed:83,speedMode:'time',orderType:'market',orderPrice:'',position:null,pendingOrder:null,layout:{v:1,kind:'grid',cells:[]}};
  assert.equal('error' in saveReplaySession(db,'owner',selected.id,{revision:0,checkpoint,trades:[]}),false);
  const next={name:'Next',mode:'practice',accountId:selected.accountId,previousSessionId:selected.id,previousRevision:1};
  db.prepare("UPDATE market_data_files SET import_status='uploaded' WHERE id='ES'").run();
  assert.equal(createReplaySession(db,'owner',next),null);
  assert.equal(getReplaySession(db,'owner',selected.id)?.sealed,false);
  db.prepare("UPDATE market_data_files SET import_status='ready' WHERE id='ES'").run();
  const continued=createReplaySession(db,'owner',next)!;assert.deepEqual(continued.requiredMarkets,['ES','MNQ']);
  assert.notEqual(continued.startTime,selected.startTime);
  assert.equal(continued.checkpoint,null);assert.equal(continued.priorSetup?.marketKey,'MNQ::');assert.equal(continued.priorSetup?.quantity,1);assert.equal(continued.priorSetup?.speed,83);assert.equal(continued.priorSetup?.layout,null);
 }finally{db.close();}
});

test('pending entry drawing survives checkpoint saves, joins exact fill, rejects backfill and removes cancellation',()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys = ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash,created_at) VALUES('owner','owner@example.test','','2026-01-01')").run();
  const start=Date.parse('2026-01-01T00:00:00Z')/1000,marketKey='NQ::';
  const cp=(seq:number,time:number,order:any=null)=>({version:1,marketKey,orderSequence:seq,time,pendingOrder:order});
  const before=cp(0,start),pending=cp(1,start,{id:'replay-1',direction:'long'});
  const raw={kind:'submission',orderId:'replay-1',marketKey,time:start,drawings:[{id:'line',type:'horizontalLine',anchors:[]}],chartSetup:{timeframe:'1m',indicators:[]}};
  const insert=db.prepare("INSERT INTO replay_sessions(id,user_id,name,description,start_time,end_time,starting_balance_cents,revision,checkpoint_json,created_at,updated_at) VALUES('session','owner','Review','',?,?,5000000,1,?,'2026-01-01','2026-01-01')");
  insert.run(new Date(start*1000).toISOString(),new Date((start+600)*1000).toISOString(),JSON.stringify(pending));
  const save=(current:any,prior:any,trades:any[],observations?:unknown)=>saveReplayDrawingSnapshots(db,'session',current,prior,[],[],trades,[],observations,start);
  assert.equal(save(pending,before,[],[raw,{...raw,marketKey:'MNQ::'}]),1);
  assert.equal(save(pending,pending,[],[{...raw,drawings:[]}]),1);
  assert.equal(readReplayDrawingSnapshots(db,'owner','session','replay-1'),null);
  const trade={id:'replay-1',fills:[{kind:'entry',time:start+60},{kind:'exit',time:start+120}]};
  const done=cp(1,start+120);
  db.prepare("INSERT INTO replay_session_trades(session_id,trade_id,trade_json) VALUES('session','replay-1',?)").run(JSON.stringify(trade));
  db.prepare("UPDATE replay_sessions SET checkpoint_json=? WHERE id='session'").run(JSON.stringify(done));
  assert.equal(save(done,pending,[trade]),0);
  const snapshots=readReplayDrawingSnapshots(db,'owner','session','replay-1');
  assert.deepEqual(snapshots,[{kind:'submission',tradeId:'replay-1',fillIndex:0,marketKey,time:start,drawings:raw.drawings,chartSetup:raw.chartSetup}]);
  assert.equal(readReplayDrawingSnapshots(db,'other','session','replay-1'),null);
  const next=cp(2,start+120,{id:'replay-2',direction:'long'});
  assert.equal(save(next,done,[],[{...raw,orderId:'replay-2',time:start+120}]),0);
  assert.equal(save(cp(2,start+180),next,[]),0);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM replay_submission_drawings WHERE session_id='session'").get() as any).n,1);
 }finally{db.close();}
});

test('multi-market submission evidence joins exact entry fill even when submitted and filled between saves',()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys = ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash,created_at) VALUES('owner','owner@example.test','','2026-01-01')").run();
  const start=Date.parse('2026-01-01T00:00:00Z')/1000,marketKey='MNQ::MNQH26',gold='MGC::MGCJ26';
  const cp=(seq:number,time:number,orders:any[]=[])=>({version:3,orderSequence:seq,cursor:{sources:[{key:marketKey,lastTimeRevealed:time},{key:gold,lastTimeRevealed:time}]},books:[{key:marketKey,position:null,pendingOrders:orders},{key:gold,position:null,pendingOrders:[]}]});
  const prior=cp(1,start),current=cp(3,start+180);
  const trade={id:'replay-2',marketKey,fills:[{kind:'entry',time:start+60,orderId:'replay-2'},{kind:'entry',time:start+120,orderId:'replay-3'},{kind:'exit',time:start+180}]};
  db.prepare("INSERT INTO replay_sessions(id,user_id,name,description,start_time,end_time,starting_balance_cents,revision,checkpoint_json,created_at,updated_at) VALUES('session','owner','Review','',?,?,5000000,1,?,'2026-01-01','2026-01-01')").run(new Date(start*1000).toISOString(),new Date((start+600)*1000).toISOString(),JSON.stringify(current));
  db.prepare("INSERT INTO replay_session_trades(session_id,trade_id,trade_json) VALUES('session','replay-2',?)").run(JSON.stringify(trade));
  const raw=(orderId:string,time:number,key=marketKey)=>({kind:'submission',orderId,marketKey:key,time,drawings:[]});
  const candidates=[raw('replay-2',start),raw('replay-3',start+60),raw('replay-3',start+60,gold),raw('replay-3',start-60),raw('replay-3',start+120),raw('replay-1',start)];
  assert.equal(saveReplayDrawingSnapshots(db,'session',current,prior,[],[],[trade],[],candidates,start),4);
  assert.deepEqual(readReplayDrawingSnapshots(db,'owner','session','replay-2'),[
   {kind:'submission',tradeId:'replay-2',fillIndex:0,marketKey,time:start,drawings:[]},
   {kind:'submission',tradeId:'replay-2',fillIndex:1,marketKey,time:start+60,drawings:[]}
  ]);
 }finally{db.close();}
});
