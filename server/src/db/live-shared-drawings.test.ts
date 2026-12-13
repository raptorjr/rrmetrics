import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {validSharedLiveDrawings,readSharedLiveDrawings,writeSharedLiveDrawings} from './live-shared-drawings';
test('ordinary live drawings use exact owner/source/contract revisions and never overwrite a competing edit',()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec("CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('owner'),('other'); CREATE TABLE broker_connections(id TEXT PRIMARY KEY,owner TEXT,broker TEXT); INSERT INTO broker_connections VALUES ('one','owner','projectx'); CREATE TABLE replay_chart_settings(user_id TEXT PRIMARY KEY,settings_json TEXT); CREATE TABLE projectx_market_contracts(broker_connection_id TEXT,contract_id TEXT,name TEXT); INSERT INTO projectx_market_contracts VALUES ('one','A','A1'),('one','B','B1');");
 // Bypass legacy preference lookup in this isolated schema by using two
 // sources; the production migration has its own settings storage.
 db.exec("INSERT INTO broker_connections VALUES ('two','owner','projectx');");
 try{
 const d={id:'line',type:'horizontalLine',anchors:[{time:1700000000000,price:99}]};
 assert.equal(validSharedLiveDrawings([{...d,id:'rr-level-unsafe'}]),false);
 assert.equal(validSharedLiveDrawings([d,d]),false);
 assert.equal(readSharedLiveDrawings(db,'other','one','A'),null);
 assert.equal(readSharedLiveDrawings(db,'owner','one','C'),null);
 assert.deepEqual(readSharedLiveDrawings(db,'owner','one','A'),{revision:0,drawings:[]});
 assert.deepEqual(writeSharedLiveDrawings(db,'owner','one','A',0,[d]),{conflict:false,value:{revision:1,drawings:[d]}});
 const conflict=writeSharedLiveDrawings(db,'owner','one','A',0,[])!;
 assert.equal(conflict.conflict,true);assert.deepEqual(conflict.value.drawings,[d]);
 assert.deepEqual(readSharedLiveDrawings(db,'owner','one','B'),{revision:0,drawings:[]});
 assert.deepEqual(writeSharedLiveDrawings(db,'owner','one','A',1,[]),{conflict:false,value:{revision:2,drawings:[]}});
 assert.deepEqual(readSharedLiveDrawings(db,'owner','one','A'),{revision:2,drawings:[]});
 }finally{db.close();}
});
