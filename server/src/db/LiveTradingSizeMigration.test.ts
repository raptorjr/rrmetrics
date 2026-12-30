import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Database from 'better-sqlite3';
import {migrateLiveTradingSize} from './LiveTradingSizeMigration';
const schema=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');
const old=`CREATE TABLE live_trading_accounts (
 broker_connection_id TEXT NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
 account_id INTEGER NOT NULL CHECK(account_id>0),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 max_tenths INTEGER CHECK(max_tenths BETWEEN 1 AND 1500),
 PRIMARY KEY(broker_connection_id,account_id),
 CHECK(enabled=0 OR max_tenths IS NOT NULL)
);`;
const setup=()=>{const db=new Database(':memory:');db.pragma('foreign_keys=ON');db.exec("CREATE TABLE broker_connections(id TEXT PRIMARY KEY);INSERT INTO broker_connections VALUES('c')");return db;};
test('saved choices survive the rebuild, which runs once; a size alone is then enough',()=>{
 const db=setup();db.exec(old);db.exec("INSERT INTO live_trading_accounts VALUES('c',7,1,20),('c',8,0,NULL)");
 for(let i=0;i<2;i++)migrateLiveTradingSize(db as any,schema);
 assert.deepEqual(db.prepare('SELECT account_id,enabled,max_tenths,account_size FROM live_trading_accounts ORDER BY account_id').raw().all(),[[7,1,20,null],[8,0,null,null]]);
 db.exec("INSERT INTO live_trading_accounts VALUES('c',9,1,NULL,'50k')");
 assert.throws(()=>db.exec("INSERT INTO live_trading_accounts VALUES('c',10,1,NULL,NULL)"));
 assert.throws(()=>db.exec("INSERT INTO live_trading_accounts VALUES('c',10,1,NULL,'60k')"));
 db.exec("DELETE FROM broker_connections");assert.equal(db.prepare('SELECT COUNT(*) FROM live_trading_accounts').pluck().get(),0);
});
test('a new database is left alone, and an unknown extension stops the rebuild without a change',()=>{
 migrateLiveTradingSize(setup() as any,schema);
 const db=setup();db.exec(old);db.exec("INSERT INTO live_trading_accounts VALUES('c',7,1,20);CREATE INDEX own ON live_trading_accounts(enabled)");
 assert.throws(()=>migrateLiveTradingSize(db as any,schema),/halted/);
 assert.equal(db.prepare('SELECT max_tenths FROM live_trading_accounts').pluck().get(),20);
});
