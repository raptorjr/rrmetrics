import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {buildManagementAnchors,refreshManagementAnchors} from './ProjectXManagementAnchors';
import {saveLiveManagementObservation,validateManagementObservation,matchLiveManagementObservations} from '../db/live-management-evidence';
import {saveLiveEntryStrategy,validateLiveEntryStrategy} from '../db/live-strategy-evidence';
import {saveLiveEntryDrawing,validateLiveEntryDrawing} from '../db/live-drawing-evidence';
import {readProjectXJournalStatistics,readProjectXJournalHistory,readProjectXJournalChartExecutions,readProjectXJournalDrawingEvidence,accessProjectXJournalReview,projectXJournalReviewSummaries} from './ProjectXJournalStatistics';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
const now=Date.parse('2026-12-07T16:00:00Z');
function fixture(){
 const db=new Database(':memory:');
 db.exec(`CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT);
 INSERT INTO broker_connections VALUES('a','u','projectx'),('b','u','projectx'),('other','v','projectx');
 CREATE TABLE projectx_trade_legs(broker_connection_id TEXT,account_id INTEGER,trade_id INTEGER,creation_timestamp TEXT,raw_json TEXT,updated_at TEXT,PRIMARY KEY(broker_connection_id,account_id,trade_id));
 CREATE TABLE projectx_management_evidence(id TEXT PRIMARY KEY,broker_connection_id TEXT,account_id INTEGER,contract_id TEXT,position_key TEXT,observed_at INTEGER,prefix_json TEXT,observation_json TEXT);`);
 const put=(connection:string,leg:ProjectXTradeLeg)=>db.prepare('INSERT OR REPLACE INTO projectx_trade_legs VALUES(?,?,?,?,?,?)').run(connection,leg.accountId,leg.id,leg.creationTimestamp,JSON.stringify(leg),new Date(now).toISOString());
 const trade=(connection:string,accountId:number,id:number,entry:string,exit:string,pnl:number,voided=false)=>{
  const base={accountId,contractId:'CON.F.US.MGC.Z6',price:4000,fees:1,commissions:0,size:1,voided,fillId:null};
  put(connection,{...base,id,orderId:id,creationTimestamp:entry,side:0,profitAndLoss:null});
  put(connection,{...base,id:id+1,orderId:id+1,creationTimestamp:exit,side:1,profitAndLoss:pnl});
 };
 return {db,put,trade};
}
test('uses exact account and connection, trading-date month and actual execution cash P/L; never writes',()=>{
 const {db,trade}=fixture();
 trade('a',7,1,'2026-11-30T22:30:00Z','2026-11-30T23:30:00Z',20);
 trade('a',7,3,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',-8);
 trade('a',7,5,'2026-11-15T10:00:00Z','2026-11-15T11:00:00Z',10);
 trade('a',8,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',1000);
 trade('b',7,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',1000);
 trade('other',7,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',1000);
 const before=db.prepare('SELECT * FROM projectx_trade_legs ORDER BY broker_connection_id,account_id,trade_id').all();
 const r=readProjectXJournalStatistics(db,'u','a',7,[],now);
 assert.equal(r.status,'available');assert.equal(r.day,'2026-12-07');assert.equal(r.scopes?.today.total,1);assert.equal(r.scopes?.today.realizedPnl,-10);
 assert.equal(r.scopes?.month.total,2);assert.equal(r.scopes?.month.netPnl,8);assert.equal(r.scopes?.month.realizedPnl,9);assert.equal(r.scopes?.account.total,3);assert.equal(r.scopes?.account.netPnl,16);assert.equal(r.scopes?.account.realizedPnl,16);
 assert.equal(readProjectXJournalStatistics(db,'u','a',99,[],now).status,'unimported');assert.equal(readProjectXJournalStatistics(db,'u','other',7,[],now).scopes,null);
 assert.deepEqual(db.prepare('SELECT * FROM projectx_trade_legs ORDER BY broker_connection_id,account_id,trade_id').all(),before);
 db.close();
});
test('reuses persisted void corroboration, labels partial reconstruction, distinguishes empty from imported zero',()=>{
 const {db,trade,put}=fixture();
 trade('a',7,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',20,true);
 assert.equal(readProjectXJournalStatistics(db,'u','a',7,[],now).scopes?.account.total,0);
 assert.equal(readProjectXJournalStatistics(db,'u','a',7,['7:1','7:2'],now).scopes?.account.netPnl,18);
 put('a',{id:3,accountId:7,contractId:'CON.F.US.MNQ.Z6',creationTimestamp:'2026-12-07T12:00:00Z',price:100,profitAndLoss:5,fees:null,commissions:null,side:1,size:1,voided:false,orderId:3,fillId:null});
 const partial=readProjectXJournalStatistics(db,'u','a',7,['7:1','7:2'],now);assert.equal(partial.status,'incomplete');assert.equal(partial.missingCosts,true);assert.equal(partial.scopes?.account.total,1);
 assert.equal(readProjectXJournalStatistics(db,'u','a',9,[],now).scopes,null);
 db.close();
});

test('journal history uses the same reconstructed account data, filters by exit trading day, includes earlier entries and paginates',()=>{
 const {db,trade,put}=fixture();
 trade('a',7,1,'2026-11-30T22:30:00Z','2026-11-30T23:30:00Z',20);
 for(let i=0;i<30;i++)trade('a',7,10+i*2,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',10);
 // Sequential round trips need distinct execution times; reassign order
 // chronology so the fixture represents 30 closed positions.
 const rows=db.prepare("SELECT raw_json FROM projectx_trade_legs WHERE broker_connection_id='a' AND account_id=7 AND trade_id>=10").all() as {raw_json:string}[];
 for(const row of rows){const leg=JSON.parse(row.raw_json) as ProjectXTradeLeg;put('a',{...leg,creationTimestamp:new Date(Date.parse('2026-12-07T10:00:00Z')+(leg.id-10)*60000).toISOString()});}
 trade('a',8,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',999);
 trade('b',7,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',999);
 put('a',{id:99,accountId:7,contractId:'CON.F.US.MGC.Z6',creationTimestamp:'2026-12-07T15:00:00Z',price:100,profitAndLoss:null,fees:1,commissions:0,side:0,size:1,voided:false,orderId:99,fillId:null});
 const today=readProjectXJournalHistory(db,'u','a',7,'today',0,0,[],now);
 assert.equal(today.total,30);assert.equal(today.grouped.positions.length,25);assert.equal(today.trades.length,50);assert.equal(today.otherTotal,1);assert.equal(today.otherExecutions[0].id,99);
 const next=readProjectXJournalHistory(db,'u','a',7,'today',1,0,[],now);
 assert.equal(next.grouped.positions.length,5);assert.equal(next.trades.length,10);assert.ok(next.grouped.positions.every(p=>!today.grouped.positions.some(t=>t.positionKey===p.positionKey)));
 const month=readProjectXJournalHistory(db,'u','a',7,'month',99,0,[],now);
 assert.equal(month.total,31);assert.equal(month.page,1);assert.ok(month.trades.some(t=>t.id===1));assert.equal(month.total,readProjectXJournalStatistics(db,'u','a',7,[],now).scopes?.month.total);
 assert.equal(readProjectXJournalHistory(db,'u','b',7,'account',0,0,[],now).total,1);
 assert.equal(readProjectXJournalHistory(db,'v','a',7,'account',0,0,[],now).total,null);
 assert.equal(readProjectXJournalHistory(db,'u','a',999,'account',0,0,[],now).status,'unimported');
 db.close();
});

test('chart history is account and owner scoped and includes all available rows independently of journal pagination',()=>{
 const {db,trade}=fixture();
 for(let i=0;i<30;i++){
  const start=Date.parse('2026-12-06T12:00:00Z')+i*120000;
  trade('a',7,10+i*2,new Date(start).toISOString(),new Date(start+60000).toISOString(),10);
 }
 trade('b',7,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',100);
 trade('a',8,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',100);
 const result=readProjectXJournalChartExecutions(db,'u','a',7,[],now);
 assert.equal(result.trades.length,60);assert.equal(result.grouped.positions.length,30);
 assert.equal(readProjectXJournalHistory(db,'u','a',7,'account',0,0,[],now).grouped.positions.length,25);
 assert.equal(readProjectXJournalChartExecutions(db,'v','a',7,[],now).trades.length,0);
 assert.equal(readProjectXJournalChartExecutions(db,'u','a',99,[],now).status,'unimported');
 db.close();
});

test('Live entry drawings join exact nonvoid canonical account/order/delivery evidence',()=>{
 const {db,trade,put}=fixture();
 db.exec('CREATE TABLE projectx_entry_drawing_evidence(broker_connection_id TEXT,account_id INTEGER,contract_id TEXT,order_id INTEGER,observed_at INTEGER,side INTEGER,quantity INTEGER,drawings_json TEXT,PRIMARY KEY(broker_connection_id,account_id,contract_id,order_id))');
 db.exec('CREATE TABLE projectx_entry_strategy_evidence(broker_connection_id TEXT,account_id INTEGER,contract_id TEXT,order_id INTEGER,observed_at INTEGER,side INTEGER,quantity INTEGER,strategy_json TEXT,PRIMARY KEY(broker_connection_id,account_id,contract_id,order_id))');
 const start='2026-12-07T10:00:00Z',exit='2026-12-07T11:00:00Z',contractId='CON.F.US.MGC.Z6',at=Date.parse(start)-1000;
 trade('a',7,1,start,exit,20);trade('b',7,1,start,exit,30);trade('a',8,1,start,exit,40);
 const p=readProjectXJournalHistory(db,'u','a',7,'account',0,0,[],now).grouped.positions[0];
 const raw={connectionId:'a',accountId:7,contractId,orderId:1,observedAt:at,side:0,quantity:1,drawings:[{id:'line',type:'horizontalLine',anchors:[]}],chartSetup:{timeframe:'5m',indicators:[{id:'ema',instanceId:'i',params:{period:20}}]}};
 const valid=validateLiveEntryDrawing(raw,at+1000)!;assert.ok(valid);
 assert.equal(validateLiveEntryDrawing({...raw,quantity:151},at+1000),null);
 assert.equal(validateLiveEntryDrawing({...raw,token:'not allowed'},at+1000),null);
 assert.equal(saveLiveEntryDrawing(db,'v',valid),false);
 assert.equal(saveLiveEntryDrawing(db,'u',valid),true);
 assert.equal(saveLiveEntryDrawing(db,'u',valid),true);
 assert.equal(saveLiveEntryDrawing(db,'u',{...valid,drawings:[]}),false);
 assert.equal(saveLiveEntryDrawing(db,'u',{...valid,orderId:2,side:1}),true);
 assert.deepEqual(readProjectXJournalDrawingEvidence(db,'u','a',7,p.positionKey,[],now)?.observations,[{orderId:1,observedAt:at,tradeIds:[1],drawings:raw.drawings,chartSetup:raw.chartSetup}]);
 assert.equal(readProjectXJournalDrawingEvidence(db,'v','a',7,p.positionKey,[],now),null);
 assert.deepEqual(readProjectXJournalDrawingEvidence(db,'u','b',7,p.positionKey,[],now)?.observations,[]);
 const rows=readProjectXJournalChartExecutions(db,'u','a',7,[],now).trades;
 put('a',{...rows[0],voided:true});
 assert.equal(readProjectXJournalDrawingEvidence(db,'u','a',7,p.positionKey,[],now),null);
 assert.deepEqual(readProjectXJournalDrawingEvidence(db,'u','a',7,p.positionKey,['7:1'],now)?.observations,[]);
 db.close();
});

test('Live reviews persist exact canonical identity, reject stale writers and retain corrected review separately',()=>{
 const {db,trade,put}=fixture();
 db.exec('CREATE TABLE projectx_trade_reviews(broker_connection_id TEXT,account_id INTEGER,position_key TEXT,execution_fingerprint TEXT,revision INTEGER,review_json TEXT,updated_at TEXT,PRIMARY KEY(broker_connection_id,account_id,position_key,execution_fingerprint))');
 db.exec("CREATE TABLE trading_strategies(id TEXT,user_id TEXT,archived INTEGER);CREATE TABLE trading_strategy_versions(strategy_id TEXT,version INTEGER,definition_json TEXT,published_at TEXT,source_version INTEGER);INSERT INTO trading_strategies VALUES('s','u',0),('private','v',0)");
 db.prepare('INSERT INTO trading_strategy_versions VALUES(?,?,?,?,?)').run('s',1,JSON.stringify({name:'Test',conditions:[{id:'c',section:'entry'}]}),'2026-01-01',null);
 db.prepare('INSERT INTO trading_strategy_versions VALUES(?,?,?,?,?)').run('private',1,JSON.stringify({name:'Private',conditions:[]}),'2026-01-01',null);
 trade('a',7,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',20);
 trade('a',8,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',20);
 trade('b',7,1,'2026-12-07T10:00:00Z','2026-12-07T11:00:00Z',20);
 const summaries=()=>projectXJournalReviewSummaries(db,'u','a',7,readProjectXJournalHistory(db,'u','a',7,'account',0,0,[],now));
 const original=summaries()[0];
 const review=(action:'read'|'save',raw:unknown=null,fingerprint=original.fingerprint,owner='u',connection='a',account=7)=>accessProjectXJournalReview(db,owner,connection,account,original.positionKey,fingerprint,action,raw,[],now);
 const draft={fingerprint:original.fingerprint,revision:0,notes:'Original plan',completed:true,strategyRef:{id:'s',version:1},answers:[{id:'c',answer:'yes'}]};
 assert.equal((review('read') as any).review.revision,0);
 assert.equal((review('save',{...draft,strategyRef:{id:'private',version:1},answers:[]}) as any).status,400);
 assert.equal((review('save',{...draft,answers:[{id:'unknown',answer:'yes'}]}) as any).status,400);
 assert.equal((review('save',draft) as any).review.revision,1);
 assert.equal((review('save',draft) as any).status,409);
 assert.equal((review('read') as any).review.notes,'Original plan');
 assert.equal(summaries()[0].completed,true);
 assert.equal((review('read',null,original.fingerprint,'v') as any).status,404);
 assert.equal((review('read',null,original.fingerprint,'u','b') as any).review.revision,0);
 assert.equal((review('read',null,original.fingerprint,'u','a',8) as any).status,404);
 const legs=readProjectXJournalChartExecutions(db,'u','a',7,[],now).trades;
 put('a',{...legs[1],fees:3});assert.equal(summaries()[0].fingerprint,original.fingerprint);
 put('a',{...legs[1],price:4010});const corrected=summaries()[0];
 assert.notEqual(corrected.fingerprint,original.fingerprint);assert.equal(corrected.completed,false);assert.equal(corrected.previousReview,true);
 assert.equal((review('save',{...draft,revision:1}) as any).status,409);
 const fresh=review('read',null,corrected.fingerprint) as any;
 assert.equal(fresh.review.notes,'');assert.equal(fresh.previousReview.notes,'Original plan');
 assert.equal((review('save',{...draft,fingerprint:corrected.fingerprint,notes:'Corrected',strategyRef:null,answers:[]},corrected.fingerprint) as any).review.revision,1);
 assert.equal((db.prepare('SELECT COUNT(*) n FROM projectx_trade_reviews').get() as any).n,2);
 db.close();
});

test('original Live strategy evidence is independent of drawings, exact scoped and immutable',()=>{
 const {db,trade,put}=fixture();
 db.exec('CREATE TABLE projectx_entry_drawing_evidence(broker_connection_id TEXT,account_id INTEGER,contract_id TEXT,order_id INTEGER,observed_at INTEGER,side INTEGER,quantity INTEGER,drawings_json TEXT,PRIMARY KEY(broker_connection_id,account_id,contract_id,order_id));CREATE TABLE projectx_entry_strategy_evidence(broker_connection_id TEXT,account_id INTEGER,contract_id TEXT,order_id INTEGER,observed_at INTEGER,side INTEGER,quantity INTEGER,strategy_json TEXT,PRIMARY KEY(broker_connection_id,account_id,contract_id,order_id))');
 db.exec("CREATE TABLE trading_strategies(id TEXT,user_id TEXT,archived INTEGER);CREATE TABLE trading_strategy_versions(strategy_id TEXT,version INTEGER,definition_json TEXT,published_at TEXT,source_version INTEGER);INSERT INTO trading_strategies VALUES('s','u',0),('private','v',0)");
 const definition={name:'Original',minimumOptionalPercent:0,conditions:[{id:'entry',section:'entry',kind:'required'},{id:'exit',section:'exit',kind:'required'}]};
 for(const id of ['s','private'])db.prepare('INSERT INTO trading_strategy_versions VALUES(?,?,?,?,?)').run(id,1,JSON.stringify(definition),'2026-01-01',null);
 const start='2026-12-07T10:00:00Z',exit='2026-12-07T11:00:00Z',contractId='CON.F.US.MGC.Z6',at=Date.parse(start)-1000;
 trade('a',7,1,start,exit,20);trade('b',7,1,start,exit,20);
 const p=readProjectXJournalHistory(db,'u','a',7,'account',0,0,[],now).grouped.positions[0];
 const raw={connectionId:'a',accountId:7,contractId,orderId:1,observedAt:at,side:0,quantity:1,strategy:{strategyId:'s',version:1,answers:[{id:'entry',answer:'no'}]}};
 const v=validateLiveEntryStrategy(raw,at+1000)!;assert.ok(v);
 assert.equal(validateLiveEntryStrategy({...raw,token:'not allowed'},at+1000),null);
 assert.equal(saveLiveEntryStrategy(db,'v',v),'unavailable');
 assert.equal(saveLiveEntryStrategy(db,'u',{...v,strategy:{...v.strategy,strategyId:'private'}}),'invalid');
 assert.equal(saveLiveEntryStrategy(db,'u',{...v,strategy:{...v.strategy,answers:[{id:'exit',answer:'yes'}]}}),'invalid');
 assert.equal(saveLiveEntryStrategy(db,'u',v),'saved');assert.equal(saveLiveEntryStrategy(db,'u',v),'saved');
 assert.equal(saveLiveEntryStrategy(db,'u',{...v,strategy:{...v.strategy,answers:[]}}),'conflict');
 const e=readProjectXJournalDrawingEvidence(db,'u','a',7,p.positionKey,[],now)!;
 assert.deepEqual(e.observations,[]);assert.deepEqual(e.strategyObservations,[{orderId:1,observedAt:at,tradeIds:[1],strategy:raw.strategy,definition}]);
 assert.equal(readProjectXJournalDrawingEvidence(db,'u','a',7,p.positionKey,[],now,'0'.repeat(64)),null);
 assert.deepEqual(readProjectXJournalDrawingEvidence(db,'u','b',7,p.positionKey,[],now)?.strategyObservations,[]);
 const legs=readProjectXJournalChartExecutions(db,'u','a',7,[],now).trades;put('a',{...legs[0],voided:true});
 assert.deepEqual(readProjectXJournalDrawingEvidence(db,'u','a',7,p.positionKey,['7:1'],now)?.strategyObservations,[]);
 db.close();
});

test('management and exit observations require a fresh exact open execution prefix and reject corrections',()=>{
 const {db,put}=fixture();
 db.exec("CREATE TABLE trading_strategies(id TEXT,user_id TEXT,archived INTEGER);CREATE TABLE trading_strategy_versions(strategy_id TEXT,version INTEGER,definition_json TEXT,published_at TEXT,source_version INTEGER);INSERT INTO trading_strategies VALUES('s','u',0)");
 const definition={name:'Original',conditions:[{id:'m',section:'management'},{id:'e',section:'exit'},{id:'entry',section:'entry'}]};
 db.prepare('INSERT INTO trading_strategy_versions VALUES(?,?,?,?,?)').run('s',1,JSON.stringify(definition),'2026-01-01',null);
 const at=Date.parse('2026-12-07T10:00:10Z'),contractId='CON.F.US.MGC.Z6';
 const entry:ProjectXTradeLeg={id:1,accountId:7,contractId,creationTimestamp:new Date(at-10000).toISOString(),price:4000,profitAndLoss:null,fees:1,commissions:0,side:0,size:1,voided:false,orderId:1,fillId:null};
 const history={accountId:7,startAt:at-86400000,endAt:at,receivedAt:at,trades:[entry],error:null,truncated:false};
 const snapshot={accountId:7,receivedAt:at,error:null,positions:[{id:19,contractId,side:'Long',size:1,averagePrice:4000}]};
 const anchors=buildManagementAnchors(history,[snapshot],[7],at);assert.equal(anchors.length,1);
 const a=anchors[0];assert.equal(a.providerPositionId,19);assert.deepEqual(a.tradeIds,[1]);
 assert.deepEqual(buildManagementAnchors({...history,truncated:true},[snapshot],[7],at),[]);
 assert.deepEqual(buildManagementAnchors(history,[snapshot],[],at),[]);
 assert.deepEqual(refreshManagementAnchors(anchors,null,[{...snapshot,positions:[]}],[7],at),[]);
 assert.deepEqual(refreshManagementAnchors(anchors,null,[snapshot],[7],at+31000),[]);
 const value=validateManagementObservation({strategyId:'s',version:1,conditionId:'m',answer:'yes'})!;
 assert.equal(saveLiveManagementObservation(db,'v','a',a,value,at),null);
 assert.equal(saveLiveManagementObservation(db,'u','a',a,{...value,conditionId:'entry'},at),null);
 assert.equal(saveLiveManagementObservation(db,'u','a',a,value,at+31000),null);
 assert.ok(saveLiveManagementObservation(db,'u','a',a,value,at+1));
 assert.ok(saveLiveManagementObservation(db,'u','a',a,{...value,conditionId:'e',answer:'unknown'},at+2));
 const close={...entry,id:2,orderId:2,side:1,profitAndLoss:10,creationTimestamp:new Date(at+10000).toISOString()};
 put('a',entry);put('a',close);
 const p=readProjectXJournalHistory(db,'u','a',7,'account',0,0,[],now).grouped.positions[0];
 const result=matchLiveManagementObservations(db,'u','a',p,[entry,close]);assert.equal(result.length,2);assert.equal(result[1].section,'exit');
 assert.deepEqual(matchLiveManagementObservations(db,'u','b',p,[entry,close]),[]);
 assert.deepEqual(matchLiveManagementObservations(db,'u','a',p,[{...entry,price:4001},close]),[]);
 assert.deepEqual(matchLiveManagementObservations(db,'u','a',p,[entry,{...close,creationTimestamp:new Date(at).toISOString()}]),[]);
 db.close();
});
