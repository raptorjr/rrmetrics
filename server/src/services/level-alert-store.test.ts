import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {LevelAlertStore} from './level-alert-store';
import type {LevelTrade,AlertMarket} from './level-alert-engine';
const market:AlertMarket={provider:'projectx',sourceId:'fixture',contractId:'delivery-A'};
const d={name:'Gold high',market,direction:'above' as const,level:100};
const tick=(sequence:number,price:number,m=market):LevelTrade=>({market:m,epoch:'fixture-epoch',sequence,ms:1000+sequence,price});
function fixture(){const db=new Database(':memory:');db.pragma('foreign_keys=ON');db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'),('other')");return {db,store:new LevelAlertStore(db)};}
test('one crossing persisted with immutable evidence and one-shot status; new store never replays it',()=>{
 const {db,store}=fixture();try{
 const id=store.create('owner',d)!;
 assert.equal(store.recordTrades('owner',market,[tick(1,99),tick(2,100)],1234).length,1);
 assert.equal(store.list('owner')[0].status,'triggered');
 assert.equal(store.recordTrades('owner',market,[tick(3,99),tick(4,101)]).length,0);
 const reopened=new LevelAlertStore(db);
 assert.equal(reopened.events('owner',id)[0].price,100);
 assert.equal(reopened.events('owner',id)[0].recorded_at,1234);
 assert.equal(reopened.recordTrades('owner',market,[tick(5,99),tick(6,101)]).length,0);
 assert.ok(reopened.setArmed('owner',id,true));
 assert.equal(reopened.recordTrades('owner',market,[tick(7,99),tick(8,101)]).length,1);
 assert.equal(reopened.events('owner',id).length,2);
 }finally{db.close();}
});
test('restart, explicit continuity break, edits and duplicate arm never use an invalid baseline',()=>{
 const {db,store}=fixture();try{
 const id=store.create('owner',d)!;
 store.recordTrades('owner',market,[tick(1,99)]);
 const restarted=new LevelAlertStore(db);
 assert.equal(restarted.recordTrades('owner',market,[tick(2,101)]).length,0);
 restarted.recordTrades('owner',market,[tick(3,99)]);
 restarted.breakContinuity('owner',market);
 assert.equal(restarted.recordTrades('owner',market,[tick(4,101)]).length,0);
 restarted.recordTrades('owner',market,[tick(5,99)]);
 assert.ok(restarted.setArmed('owner',id,true));
 assert.equal(restarted.recordTrades('owner',market,[tick(6,101)]).length,1);
 assert.ok(restarted.edit('owner',id,{...d,level:110}));
 assert.equal(restarted.list('owner')[0].status,'paused');
 assert.equal(restarted.recordTrades('owner',market,[tick(7,109),tick(8,111)]).length,0);
 assert.ok(restarted.setArmed('owner',id,true));
 assert.equal(restarted.recordTrades('owner',market,[tick(9,111)]).length,0);
 assert.equal(restarted.events('owner',id)[0].level,100);
 }finally{db.close();}
});
test('owner and delivery isolation, validation, deletion and cascading evidence cleanup',()=>{
 const {db,store}=fixture();try{
 assert.equal(store.create('owner',{...d,level:NaN}),null);
 assert.equal(store.create('owner',{...d,name:''}),null);
 const id=store.create('owner',d)!;
 assert.equal(store.edit('other',id,d),false);
 assert.equal(store.setArmed('other',id,false),false);
 assert.equal(store.remove('other',id),false);
 const other={...market,contractId:'delivery-B'};
 assert.equal(store.recordTrades('other',market,[tick(1,99),tick(2,101)]).length,0);
 assert.equal(store.recordTrades('owner',other,[tick(1,99,other),tick(2,101,other)]).length,0);
 store.recordTrades('owner',market,[tick(1,99)]);
 assert.equal(store.recordTrades('owner',market,[tick(2,101,other)]).length,0);
 assert.equal(store.recordTrades('owner',market,[tick(3,101)]).length,0);
 assert.equal(store.recordTrades('owner',market,[tick(4,99),tick(5,101)]).length,1);
 assert.equal(store.events('other',id).length,0);
 assert.ok(store.remove('owner',id));
 assert.equal((db.prepare('SELECT count(*) AS n FROM rr_level_alert_events').get() as {n:number}).n,0);
 }finally{db.close();}
});
test('failed event write rolls back alert state and drops the affected baseline',()=>{
 const {db,store}=fixture();try{
 store.create('owner',d);
 store.recordTrades('owner',market,[tick(1,99)]);
 db.exec("CREATE TRIGGER reject_event BEFORE INSERT ON rr_level_alert_events BEGIN SELECT RAISE(ABORT,'fixture'); END;");
 assert.throws(()=>store.recordTrades('owner',market,[tick(2,101)]),/fixture/);
 assert.equal(store.list('owner')[0].status,'armed');
 db.exec('DROP TRIGGER reject_event');
 assert.equal(store.recordTrades('owner',market,[tick(3,101)]).length,0);
 assert.equal(store.recordTrades('owner',market,[tick(4,99),tick(5,101)]).length,1);
 }finally{db.close();}
});

test('legacy chart links persist exact scope, move without old baseline, and delete on removal',()=>{
 const {db,store}=fixture();try{
 const drawing={id:'rr-level-12345678-1234-1234-1234-123456789abc',type:'horizontalRay' as const,time:1700000000};
 const id=store.create('owner',{...d,drawing})!;
 assert.ok(id);assert.equal(store.create('owner',{...d,drawing}),id);assert.equal(store.create('owner',{...d,drawing,level:200}),null);
 assert.equal(new LevelAlertStore(db).list('owner')[0].drawing_id,drawing.id);
 assert.equal(store.edit('owner',id,{...d,level:200}),false);
 store.recordTrades('owner',market,[tick(1,99)]);
 assert.equal(store.changeDrawing('other',market,drawing.id,{level:101,time:drawing.time}),false);
 assert.equal(store.changeDrawing('owner',{...market,contractId:'other'},drawing.id,null),false);
 assert.ok(store.changeDrawing('owner',market,drawing.id,{level:101,time:drawing.time+60}));
 assert.equal(store.list('owner')[0].status,'armed');
 assert.equal(store.recordTrades('owner',market,[tick(2,102)]).length,0);
 assert.equal(store.recordTrades('owner',market,[tick(3,100),tick(4,102)]).length,1);
 assert.ok(store.changeDrawing('owner',market,drawing.id,{level:103,time:drawing.time}));
 assert.equal(store.list('owner')[0].status,'paused');
 assert.ok(store.changeDrawing('owner',market,drawing.id,null));
 assert.equal(store.list('owner').some(a=>a.id===id),false);
 assert.equal(store.events('owner',id).length,0);
 }finally{db.close();}
});

test('inline notification fields preserve identity and arming state, with drawing ownership enforced',()=>{
 const {db,store}=fixture();try{
 const touch={...d,condition:'touch' as const,timeframe:'1m'};
 const id=store.create('owner',touch)!;
 const linked=store.create('owner',{...touch,attachedDrawingId:'line'})!;
 assert.equal(store.updateRow('other',id,{timeframe:'5m'}),false);
 assert.equal(store.updateRow('owner',id,{timeframe:'invalid'}),false);
 assert.equal(store.updateRow('owner',linked,{level:200}),false);
 assert.ok(store.updateRow('owner',linked,{timeframe:'5m'}));
 assert.equal(store.list('owner').find(a=>a.id===linked)?.level,100);
 store.recordTrades('owner',market,[tick(1,99)]);
 assert.ok(store.updateRow('owner',id,{timeframe:'15m'}));
 assert.equal(store.recordTrades('owner',market,[tick(2,101)]).length,2,'timeframe-only metadata must not break a touch');
 assert.ok(store.updateRow('owner',id,{level:110}));
 assert.equal(store.list('owner').find(a=>a.id===id)?.status,'triggered');
 assert.equal(store.events('owner',id).length,1);
 assert.ok(store.setArmed('owner',id,false));
 assert.ok(store.updateRow('owner',id,{timeframe:'1h'}));
 assert.equal(store.list('owner').find(a=>a.id===id)?.status,'paused');
 assert.equal(store.edit('owner',id,{...touch,market:{...market,contractId:'other'}}),false);
 assert.ok(store.edit('owner',id,{...touch,level:110}));
 assert.equal(store.list('owner').find(a=>a.id===id)?.status,'paused');
 assert.ok(store.setArmed('owner',id,true));
 assert.ok(store.updateRow('owner',id,{level:111}));
 assert.equal(store.list('owner').find(a=>a.id===id)?.status,'armed');
 assert.equal(store.recordTrades('owner',market,[tick(3,112)]).length,0);
 }finally{db.close();}
});
test('an alert drawn between two tradable prices goes by the nearest one, and its line stays put',()=>{
 const {db,store}=fixture();try{
 db.exec("CREATE TABLE projectx_market_contracts(broker_connection_id TEXT,contract_id TEXT,tick_size REAL);INSERT INTO projectx_market_contracts VALUES ('fixture','delivery-A',0.25)");
 const id=store.create('owner',{...d,level:28187.31})!;
 // 28187.25 is the nearest: it used to take a trade at 28187.50.
 store.recordTrades('owner',market,[tick(1,28187)]);
 const [event]=store.recordTrades('owner',market,[tick(2,28187.25)]);
 assert.deepEqual([event.price,event.level],[28187.25,28187.31]);assert.equal(store.list('owner')[0].level,28187.31);
 store.remove('owner',id);
 db.exec('UPDATE projectx_market_contracts SET tick_size=0.1');store.create('owner',{...d,level:3651.93,condition:'touch',timeframe:'5m'});
 assert.equal(store.recordTrades('owner',market,[tick(3,3651.9)]).length,1);
 // An unknown step leaves the level as drawn.
 db.exec('UPDATE projectx_market_contracts SET tick_size=NULL');store.create('owner',{...d,level:100.13});
 assert.equal(store.recordTrades('owner',market,[tick(4,100),tick(5,100.1)]).length,0);
 }finally{db.close();}
});
