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

const acceptance = require('../../../scripts/fixtures/topstep-csv.cjs');
const {createStaging} = require('../../../client/utils/csvImportSandbox');
const {adapters, reconcileTestPositions} = require('../../../client/utils/topstepCsvAdapter');
const {account: csvAccount, contract, opening, partial, closing, orders: orderCsv, order: csvOrder, trades: tradeCsv} = acceptance;
const settings = {
 tradesAccount: csvAccount,
 feeMode: 'separate',
 costs: {[JSON.stringify([csvAccount, 'MGC'])]: {fee: 0.5, commission: 0.25}},
};

test('CSV acceptance recovers missing opens and partial closes in a disposable journal', async t => {
 for (const scenario of [
  {name:'missing opening', initial:[partial, closing], recovery:[opening], reason:/unmatched closing/, action:/wider period/},
  {name:'missing closing', initial:[opening, partial], recovery:[closing], reason:/unclosed execution/, action:/remaining executions/},
 ]) {
  await t.test(scenario.name, () => {
   const db = fixture();
   try {
    const stage = createStaging();
    const importFile = (text: string) => stage.import(text, 'synthetic.csv', adapters, settings);
    const save = () => saveCsvTestAccount(db, 'owner', {...settings, sourceAccount:csvAccount, records:stage.snapshot().records});
    const audit = (id: string) => csvTestAudit(db, 'owner', id);
    assert.equal(importFile(orderCsv(...scenario.initial)).added, 2);
    const incomplete = save();
    assert.equal(incomplete.sourceRecords, 2);
    assert.equal(incomplete.tradeCount, 0);
    assert.deepEqual(audit(incomplete.id).trades, []);
    assert.equal(incomplete.issues.length, 1);
    assert.equal(incomplete.issues[0].count, 1);
    assert.match(incomplete.issues[0].reason, scenario.reason);
    assert.match(incomplete.issues[0].action, scenario.action);

    assert.equal(importFile(orderCsv(...scenario.recovery)).added, 1);
    const normalized = stage.snapshot().records;
    assert.deepEqual(normalized.map((r: any) => [r.id,r.account,r.contract,r.side,r.size,r.time,r.price]).sort(), [
     ['close',csvAccount,contract,-1,2,Date.UTC(2025,1,3,9,0,20),205],
     ['open',csvAccount,contract,1,3,Date.UTC(2025,1,3,9),200],
     ['partial',csvAccount,contract,-1,1,Date.UTC(2025,1,3,9,0,10),202],
    ]);
    const rebuilt = reconcileTestPositions(normalized, settings);
    assert.deepEqual(rebuilt.issues, []);
    assert.deepEqual(rebuilt.positions.map((p: any) => [p.source,p.direction,p.size,p.entryPrice,p.exitPrice,p.gross,p.fees,p.commissions,p.net]), [
     ['Orders',1,3,200,204,120,3,1.5,115.5],
    ]);
    const recovered = save();
    assert.equal(recovered.id, incomplete.id);
    assert.deepEqual([recovered.added,recovered.duplicates,recovered.tradeCount], [1,2,1]);
    const expectedRows = [{
     ticker:'MGC',enter_time:'2025-02-03T09:00:00.000Z',exit_time:'2025-02-03T09:00:20.000Z',
     enter_price:200,exit_price:204,quantity:3,manual_pl:115.5,gross_pl:120,fees:3,commissions:1.5,currency_code:'USD',
    }];
    assert.deepEqual(audit(recovered.id).trades, expectedRows);
    const repeat = importFile(orderCsv(opening, partial, closing));
    assert.deepEqual([repeat.added,repeat.duplicates], [0,3]);
    assert.equal(save().duplicates, 3);
    assert.deepEqual(audit(recovered.id).trades, expectedRows);

    assert.equal(importFile(tradeCsv).added, 2);
    const overlap = save();
    assert.equal(overlap.tradeCount, 1);
    assert.equal(audit(overlap.id).derived.positions[0].source, 'Both');
    assert.deepEqual(audit(overlap.id).trades, expectedRows);
    const before = audit(overlap.id);
    const conflict = importFile(orderCsv(csvOrder('close',20,'Ask','Closing',206,2)));
    assert.match(conflict.error, /Conflicting record identity/);
    const malformed = importFile(orderCsv(opening, csvOrder('bad',30,'Bid','Opening',200,0)));
    assert.match(malformed.error, /Row 3: Invalid quantity/);
    assert.deepEqual(stage.snapshot().records, before.records);
    assert.deepEqual(audit(save().id), before);
   } finally {
    db.close();
   }
  });
 }
});

test('CSV acceptance withholds ambiguous and conflicting scopes and isolates identical order IDs by account', () => {
 const db = fixture();
 try {
  const stage = createStaging();
  const otherAccount = 'CSV Acceptance B';
  const stageFile = (text: string) => stage.import(text,'synthetic.csv',adapters,settings);
  stageFile(tradeCsv);
  stageFile(orderCsv(opening, partial, csvOrder('close',20,'Ask','Closing',206,2),
   csvOrder('open',0,'Bid','Opening',200,3,otherAccount),
   csvOrder('partial',10,'Ask','Closing',202,1,otherAccount),
   csvOrder('close',20,'Ask','Closing',205,2,otherAccount)));
  const records = stage.snapshot().records;
  assert.equal(records.length, 8);
  const save = (sourceAccount: string, input = records, costs = {}) => saveCsvTestAccount(db,'owner',{
   sourceAccount,feeMode:'separate',costs,records:input.filter((r: any)=>r.account===sourceAccount),
  });
  const conflict = save(csvAccount);
  assert.equal(conflict.tradeCount, 0);
  assert.deepEqual(conflict.issues.map(i => [i.reason,i.count]), [['Conflicting overlapping Trades/Orders positions',2]]);
  assert.match(conflict.issues[0].action,/Re-export both formats/);
  const unknown = save(otherAccount);
  assert.notEqual(conflict.id, unknown.id);
  assert.equal(unknown.tradeCount, 0);
  assert.deepEqual(unknown.issues.map(i => [i.reason,i.count]), [['Orders trading costs unavailable',1]]);
  assert.match(unknown.issues[0].action,/configure the missing/);
  const resolved = save(otherAccount,records,{[JSON.stringify([otherAccount,'MGC'])]:{fee:0.5,commission:0.25}});
  assert.equal(resolved.id,unknown.id);
  assert.deepEqual([resolved.added,resolved.duplicates,resolved.tradeCount], [0,3,1]);
  assert.equal(csvTestAudit(db,'owner',conflict.id).trades.length,0);
  assert.deepEqual(csvTestAudit(db,'owner',resolved.id).trades.map((r: any)=>[r.quantity,r.manual_pl]),[[3,115.5]]);

  const ambiguous = createStaging();
  ambiguous.import(orderCsv(opening, csvOrder('close',0,'Ask','Closing',202,3)), 'ambiguous.csv', adapters, settings);
  const result = reconcileTestPositions(ambiguous.snapshot().records, settings);
  assert.deepEqual(result.positions, []);
  assert.deepEqual(result.issues.map((i: any)=>[i.reason,i.count]), [['Orders: Ambiguous execution sequence',1]]);
  assert.match(result.issues[0].action,/wider period/);
 } finally {
  db.close();
 }
});

test('a later opposite-side opening recovers a complete position while earlier missing history stays actionable', () => {
 const db = fixture();
 try {
  const stage = createStaging();
  const add = (name: string, ...rows: string[]) => stage.import(orderCsv(...rows),name,adapters,settings);
  const short = csvOrder('short',30,'Ask','Opening',210,1);
  const cover = csvOrder('cover',40,'Bid','Closing',208,1);
  const save = () => saveCsvTestAccount(db,'owner',{...settings,sourceAccount:csvAccount,records:stage.snapshot().records});
  assert.equal(add('later-export.csv',partial,closing,short,cover).added,4);
  const first = save();
  assert.equal(first.tradeCount,1);
  assert.deepEqual(first.issues.map(i => [i.reason,i.count]),[['Orders: incomplete leading history',1]]);
  assert.match(first.issues[0].action,/earlier Orders export.*missing opening/);
  const audit = () => csvTestAudit(db,'owner',first.id);
  assert.deepEqual(audit().trades.map((r: any) => [r.quantity,r.gross_pl,r.manual_pl]),[[-1,20,18.5]]);
  const saved = db.prepare('SELECT id FROM trades WHERE csv_test_account_id=?').get(first.id) as {id: string};
  db.prepare('UPDATE trades SET comments=? WHERE id=?').run('Synthetic review note',saved.id);

  assert.equal(add('earlier-export.csv',opening).added,1);
  const repaired = save();
  assert.deepEqual([repaired.id,repaired.added,repaired.duplicates,repaired.tradeCount], [first.id,1,4,2]);
  assert.deepEqual(repaired.issues,[]);
  assert.deepEqual(audit().trades.map((r: any) => [r.quantity,r.gross_pl,r.manual_pl]),[[3,120,115.5],[-1,20,18.5]]);
  assert.deepEqual(db.prepare('SELECT comments FROM trades WHERE id=?').get(saved.id),{comments:'Synthetic review note'});
 } finally {
  db.close();
 }
});

test('a possible scale-in and a same-second reversal do not prove a flat boundary', () => {
 const scenarios = [
  [partial, csvOrder('possible-scale',30,'Bid','Opening',210,1), csvOrder('close-scale',40,'Ask','Closing',208,1)],
  [partial, csvOrder('reversal',10,'Ask','Opening',210,1), csvOrder('cover',40,'Bid','Closing',208,1)],
 ];
 for(const rows of scenarios){
  const stage = createStaging();
  assert.equal(stage.import(orderCsv(...rows),'ambiguous-boundary.csv',adapters,settings).added,3);
  const result = reconcileTestPositions(stage.snapshot().records,settings);
  assert.deepEqual(result.positions,[]);
  assert.equal(result.issues.length,1);
  assert.match(result.issues[0].reason,/unmatched closing|Ambiguous execution sequence/);
 }
});
