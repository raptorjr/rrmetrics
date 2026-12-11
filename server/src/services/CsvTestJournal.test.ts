import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {saveCsvTestAccount,listCsvTestAccounts,deleteCsvTestAccount,csvTestAudit,renameCsvTestAccount} from './CsvTestJournal';
import {getTrades} from '../db/trades';

const t=(n:number)=>Date.UTC(2026,11,10,10,0,n);
const account='Synthetic Practice';
const base={provider:'topstepx',account,contract:'MGCG7'};
const trade={...base,format:'TopstepX Trades',id:'trade-1',direction:1,entryTime:t(0),exitTime:t(10),entryPrice:100,exitPrice:102,size:2,gross:40,fees:2.8,commissions:1};
const order=(id:string,second:number,side:number,disposition:string,price:number,qty=2)=>({...base,format:'TopstepX Orders',id,side,status:'Filled',type:'Market',size:qty,createdAt:t(second),time:t(second),price,disposition,stopPrice:null,limitPrice:null});
const orders=[order('open',0,1,'Opening',100),order('close',10,-1,'Closing',102),order('short',30,-1,'Opening',105,1),order('cover',40,1,'Closing',103,1)];
const costs={[JSON.stringify([account,'MGC'])]:{fee:0.45,commission:0.25}};
function fixture(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 db.prepare('INSERT INTO profiles (id,email,password_hash) VALUES (?,?,?)').run('owner','owner@example.invalid','fixture');
 db.prepare('INSERT INTO profiles (id,email,password_hash) VALUES (?,?,?)').run('other','other@example.invalid','fixture');
 db.prepare("INSERT INTO trades (id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,account,tradovate_source) VALUES ('real','owner','MGC',?,?,?,?,?,?,?,'manual')").run(new Date(t(0)).toISOString(),new Date(t(10)).toISOString(),100,102,2,40,account);
 return db;
}
const body=(records:unknown[],feeMode='inclusive')=>({sourceAccount:account,records,feeMode,costs});
test('persistent CSV test journal merges mixed periods, keeps identity and leaves actual trades untouched',async()=>{
 const db=fixture();
 try{
  const before=db.prepare("SELECT * FROM trades WHERE id='real'").get();
  const a=saveCsvTestAccount(db,'owner',body([trade,...orders.slice(2)]));
  assert.equal(a.tradeCount,2);assert.equal(a.added,3);
  const first=await getTrades(db,'owner');
  const ids=first.filter(x=>x.csvTestAccountId===a.id).map(x=>x._id).sort();
  assert.equal(ids.length,2);
  assert.equal(first.find(x=>x.csvTestAccountId===a.id&&x.quantity===2)?.manualPL,37.2);
  db.prepare('UPDATE trades SET comments=? WHERE id=?').run('test note',ids[0]);
  const b=saveCsvTestAccount(db,'owner',body(orders));
  assert.equal(b.id,a.id);assert.equal(b.added,2);assert.equal(b.duplicates,2);assert.equal(b.tradeCount,2);
  const next=await getTrades(db,'owner');
  assert.deepEqual(next.filter(x=>x.csvTestAccountId===a.id).map(x=>x._id).sort(),ids);
  assert.equal(next.find(x=>x._id===ids[0])?.comments,'test note');
  assert.deepEqual(db.prepare("SELECT * FROM trades WHERE id='real'").get(),before);
  const audit=csvTestAudit(db,'owner',a.id);
  assert.equal(audit.records.length,5);assert.equal(audit.trades.length,2);
  assert.equal(listCsvTestAccounts(db,'other').length,0);
  assert.throws(()=>csvTestAudit(db,'other',a.id),/not found/);
  assert.throws(()=>deleteCsvTestAccount(db,'other',a.id),/not found/);
  assert.throws(()=>saveCsvTestAccount(db,'owner',body([{...trade,gross:99}])),/Conflicting source/);
  assert.equal(listCsvTestAccounts(db,'owner')[0].tradeCount,2);
  assert.equal(renameCsvTestAccount(db,'owner',a.id,'Renamed'),'[CSV TEST] Renamed');
  assert.equal(deleteCsvTestAccount(db,'owner',a.id).removed,2);
  assert.deepEqual(db.prepare("SELECT * FROM trades WHERE id='real'").get(),before);
  assert.equal((await getTrades(db,'owner')).length,1);
  assert.equal(listCsvTestAccounts(db,'owner').length,0);
 }finally{db.close();}
});
test('unresolved costs retain raw records but never invent journal P/L; explicit rates can publish later',()=>{
 const db=fixture();
 try{
  const a=saveCsvTestAccount(db,'owner',{...body(orders,'unknown'),costs:{}});
  assert.equal(a.tradeCount,0);assert.equal(a.sourceRecords,4);assert.ok(a.issues.length);
  const b=saveCsvTestAccount(db,'owner',body(orders,'unknown'));
  assert.equal(b.id,a.id);assert.equal(b.tradeCount,2);assert.equal(b.added,0);
  assert.throws(()=>saveCsvTestAccount(db,'owner',body([{...trade,account:'Other'}])),/Invalid source/);
  deleteCsvTestAccount(db,'owner',a.id,true);
  const saved=listCsvTestAccounts(db,'owner')[0];assert.equal(saved.sourceRecords,0);assert.equal(saved.tradeCount,0);
 }finally{db.close();}
});

test('stored Trades evidence supplies rates for later Orders-only imports, with partial overrides and automatic reset',async()=>{
 const db=fixture();
 try{
  const a=saveCsvTestAccount(db,'owner',{...body([trade]),costs:{}});
  assert.equal(a.tradeCount,1);
  const b=saveCsvTestAccount(db,'owner',{...body(orders,'unknown'),costs:{}});
  assert.equal(b.tradeCount,2);
  const find=async()=>(await getTrades(db,'owner')).find(x=>x.csvTestAccountId===a.id&&x.quantity===-1);
  assert.equal((await find())?.manualPL,18.6);
  const key=JSON.stringify([account,'MGC']);
  saveCsvTestAccount(db,'owner',{...body(orders),costs:{[key]:{fee:0}}});
  assert.equal((await find())?.manualPL,19.5);
  assert.equal((await find())?.commissions,0.5);
  saveCsvTestAccount(db,'owner',{...body(orders),costs:{[key]:{}}});
  assert.equal((await find())?.manualPL,18.6);
 }finally{db.close();}
});
