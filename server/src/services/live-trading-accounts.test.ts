import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Database from 'better-sqlite3';
import {mayTradeAccount,parseTradingChoice,readTradingChoices,saveTradingChoice,tradingType} from './live-trading-accounts';
const setting=(type:any)=>({7:{type,displayName:''}});
test('only a Combine or XFA has a switch; Practice and Live Funded never do',()=>{
 assert.deepEqual([tradingType('EXPRESS-V2-1',null,7),tradingType('50KTC-V2-1',{},7),tradingType('odd name',setting('xfa'),7)],['xfa','evaluation','xfa']);
 assert.deepEqual([tradingType('PRAC-V2-1',setting('xfa'),7),tradingType('LIVE-1',setting('xfa'),7),tradingType('EXPRESS-V2-1',setting('live_funded'),7),tradingType('odd name',setting('other'),7)],[null,null,null,null]);
});
test('a choice needs a size in whole tenths of a mini before it can be turned on',()=>{
 assert.deepEqual(parseTradingChoice({accountId:7,enabled:true,maxMinis:2.5}),{accountId:7,enabled:true,maxTenths:25});
 assert.deepEqual(parseTradingChoice({accountId:7,enabled:false,maxMinis:null}),{accountId:7,enabled:false,maxTenths:null});
 for(const bad of [null,{},{accountId:7,enabled:true,maxMinis:null},{accountId:7,enabled:true},{accountId:7,enabled:1,maxMinis:1},{accountId:'7',enabled:true,maxMinis:1},...[0,-1,.05,151,Infinity,'2'].map(maxMinis=>({accountId:7,enabled:true,maxMinis}))])assert.equal(parseTradingChoice(bad as any),null,JSON.stringify(bad));
});
test('choices are stored per account, start off, survive a second start and go with the connection',()=>{
 const db=new Database(':memory:'),schema=readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8'),table=/CREATE TABLE IF NOT EXISTS live_trading_accounts[\s\S]*?\n\);/.exec(schema)![0];
 db.exec('CREATE TABLE broker_connections(id TEXT PRIMARY KEY)');db.pragma('foreign_keys=ON');db.exec(table);db.exec("INSERT INTO broker_connections VALUES('c')");
 const may=(name='EXPRESS-V2-1')=>mayTradeAccount(readTradingChoices(db as any,'c'),null,7,name);
 assert.equal(may(),false);
 saveTradingChoice(db as any,'c',{accountId:7,enabled:true,maxTenths:20});db.exec(table);
 assert.deepEqual([...readTradingChoices(db as any,'c')],[[7,{enabled:true,maxMinis:2}]]);assert.equal(may(),true);assert.equal(may('LIVE-1'),false);
 saveTradingChoice(db as any,'c',{accountId:7,enabled:false,maxTenths:20});assert.equal(may(),false);
 assert.throws(()=>saveTradingChoice(db as any,'c',{accountId:8,enabled:true,maxTenths:null}));
 db.exec("DELETE FROM broker_connections");assert.equal(readTradingChoices(db as any,'c').size,0);
});
