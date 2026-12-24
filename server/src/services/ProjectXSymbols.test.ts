import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {PROJECTX_SYMBOLS} from './ProjectXSymbols';
import {migrateProjectXSymbols} from '../db/ProjectXSymbolMigration';
import {importTopstepFiles} from './TopstepFileProvenance';
import {reconcileProjectXHistory} from './ProjectXSync';
import {projectXContractTicker} from './ProjectXTradeIdentity';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';
const {SYMBOLS}=require('../../../client/utils/marketSymbols');
function database(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','o@example.invalid','x')").run();
 db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES('conn','owner','projectx')").run();
 return db;
}
test('server and app use the same names',()=>{assert.deepEqual({...PROJECTX_SYMBOLS},{...SYMBOLS});});
test('saved TopstepX trades get the common symbol; nothing else changes',()=>{
 const db=database();
 const add=db.prepare("INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,comments,projectx_source) VALUES(?,'owner',?,'2026-01-01','2026-01-02',1,2,1,50,'my note',?)");
 for(const row of [['a','EP','projectx'],['b','MGC','projectx'],['c','EP',null],['d','CLE','projectx'],['e','QQB','projectx'],['f','USA','topstep-csv']])add.run(...row);
 db.prepare("INSERT INTO projectx_market_contracts(broker_connection_id,contract_id,market_key,name,last_active,first_seen_ms,last_seen_ms,observation_source) VALUES('conn','CON.F.US.QQB.H27','CON.F.US.QQB','QBH7',1,1,1,'catalogue')").run();
 const rest=()=>db.prepare('SELECT id,enter_time,manual_pl,comments,projectx_source FROM trades ORDER BY id').all(),before=rest();
 assert.equal(migrateProjectXSymbols(db),3);
 assert.deepEqual(db.prepare('SELECT ticker FROM trades ORDER BY id').pluck().all(),['ES','MGC','EP','CL','QB','USA']);
 assert.deepEqual(rest(),before);assert.equal(migrateProjectXSymbols(db),0);db.close();
});
test('a Topstep CSV file with ES finds the trade synced as CON.F.US.EP',()=>{
 const db=database(),contractId='CON.F.US.EP.H25',account='CSV Acceptance ES';
 db.prepare("INSERT INTO projectx_connections(id,broker_connection_id,account_settings) VALUES('child','conn',?)").run(JSON.stringify({44:{accountName:account,displayName:'Friendly'}}));
 const leg=(id:number,time:string,side:number,price:number,profitAndLoss:number|null):ProjectXTradeLeg=>({id,accountId:44,contractId,creationTimestamp:'2025-02-03T09:00:'+time+'Z',side,price,size:1,profitAndLoss,fees:.5,commissions:.25,voided:false,orderId:id,fillId:id});
 reconcileProjectXHistory(db,'owner','conn',[leg(1,'00.110',0,6000,null),leg(2,'10.590',1,6002,100)],new Map([[44,'Friendly']]),{[contractId]:projectXContractTicker(contractId)},1,false,[44],new Set(),{},false);
 const csv=['Id,ContractName,EnteredAt,ExitedAt,EntryPrice,ExitPrice,Fees,PnL,Size,Type,Commissions','trade-1,ESH5,02/03/2025 09:00:00 +00:00,02/03/2025 09:00:10 +00:00,6000,6002,1,100,1,Long,0.5'].join('\r\n');
 const body={sourceAccount:account,feeMode:'separate',costs:{},files:[{name:'es.csv',base64:Buffer.from(csv).toString('base64')}]};
 importTopstepFiles(db,'owner',{...body,token:importTopstepFiles(db,'owner',body).token},true);
 assert.deepEqual(db.prepare('SELECT ticker,manual_pl FROM trades').all(),[{ticker:'ES',manual_pl:98.5}]);db.close();
});
