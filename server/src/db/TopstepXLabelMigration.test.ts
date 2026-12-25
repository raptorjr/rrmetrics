import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {migrateTopstepXLabels} from './TopstepXLabelMigration';
test('only a connection name RR made itself becomes TopstepX',()=>{
 const db=new Database(':memory:');
 db.exec("CREATE TABLE broker_connections(id TEXT,broker TEXT,label TEXT);CREATE TABLE projectx_connections(broker_connection_id TEXT,username TEXT);INSERT INTO projectx_connections VALUES('a','stefan'),('b','stefan'),('c','stefan'),('d',NULL);INSERT INTO broker_connections VALUES('a','projectx','ProjectX — stefan'),('b','projectx','ProjectX — my own'),('c','projectx',NULL),('d','projectx','ProjectX — x'),('e','webull','ProjectX — stefan')");
 assert.equal(migrateTopstepXLabels(db as any),1);assert.equal(migrateTopstepXLabels(db as any),0);
 assert.deepEqual(db.prepare('SELECT label FROM broker_connections ORDER BY id').pluck().all(),['TopstepX — stefan','ProjectX — my own',null,'ProjectX — x','ProjectX — stefan']);db.close();
});
