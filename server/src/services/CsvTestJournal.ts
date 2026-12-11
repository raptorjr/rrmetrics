import type { Db } from '../db/connection';
import { generateId } from '../utils/id';
import { createHash } from 'node:crypto';

// Reuse the pure CSV reconstruction functions, not a separate implementation.
const {resolveOrderUpdate,reconcileTestPositions,configuredRate,costKey,rootFor}=require('../../../client/utils/topstepCsvAdapter.js') as any;
export const CSV_TEST_SOURCE='csv-test';
const MAX_ROWS=50_000,MAX_PAYLOAD=32*1024*1024;
type Row=Record<string,any>;
type Account={id:string;user_id:string;source_name:string;display_name:string;fee_mode:string;costs_json:string;records_json:string;updated_at:string};
const cleanString=(v:unknown,max=250):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&!/[\u0000-\u001f]/.test(v);
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e12;
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=Date.UTC(2000,0,1)&&v<=Date.UTC(2100,0,1);
export function validRecord(v:any,account:string):Row {
 if(!v||typeof v!=='object'||v.provider!=='topstepx'||v.account!==account||!cleanString(v.id)||!cleanString(v.contract)||!Number.isSafeInteger(v.size)||v.size<=0||v.size>100000)throw Error('Invalid source record.');
 const base={provider:'topstepx',format:v.format,account,id:v.id,contract:v.contract};
 if(v.format==='TopstepX Trades'){
  if(![1,-1].includes(v.direction)||!time(v.entryTime)||!time(v.exitTime)||v.exitTime<v.entryTime||![v.entryPrice,v.exitPrice,v.gross,v.fees,v.commissions].every(finite))throw Error('Invalid Trades record.');
  return {...base,direction:v.direction,entryTime:v.entryTime,exitTime:v.exitTime,entryPrice:v.entryPrice,exitPrice:v.exitPrice,size:v.size,gross:v.gross,fees:v.fees,commissions:v.commissions};
 }
 if(v.format==='TopstepX Orders'){
  if(![1,-1].includes(v.side)||!['Filled','Cancelled','Rejected','Working','Pending','Expired'].includes(v.status)||!cleanString(v.type)||!time(v.createdAt)||typeof v.disposition!=='string'||v.disposition.length>250||!(v.stopPrice===null||finite(v.stopPrice))||!(v.limitPrice===null||finite(v.limitPrice)))throw Error('Invalid Orders record.');
  if(v.status==='Filled'?(!time(v.time)||!finite(v.price)):v.time!==null||v.price!==null)throw Error('Invalid execution fields.');
  return {...base,side:v.side,status:v.status,type:v.type,size:v.size,createdAt:v.createdAt,time:v.time,price:v.price,disposition:v.disposition,stopPrice:v.stopPrice,limitPrice:v.limitPrice};
 }
 throw Error('Unsupported source format.');
}
const recordKey=(r:Row)=>JSON.stringify([r.format,r.id]);
const stableId=(id:string,p:Row)=>'csvtest:'+createHash('sha256').update(JSON.stringify([id,p.contract,p.executionKey])).digest('hex');
const getAccount=(db:Db,user:string,id:string)=>db.prepare('SELECT * FROM csv_test_accounts WHERE user_id=? AND id=?').get(user,id) as Account|undefined;
export function cleanCosts(v:any,account:string,records:Row[]):Record<string,{fee?:number|null;commission?:number|null}>{
 const result:Record<string,{fee?:number|null;commission?:number|null}>={};
 if(v==null)return result;
 if(typeof v!=='object'||Array.isArray(v))throw Error('Invalid costs.');
 // Only accept settings for instruments actually observed for this account.
 for(const r of records){
  const market=rootFor(r.contract)??r.contract,key=costKey(account,market);
  if(Object.hasOwn(result,key)||!Object.hasOwn(v,key))continue;
  const rate=v[key];
  if(!rate||typeof rate!=='object')throw Error('Invalid cost configuration.');
  const fee=configuredRate(rate.fee),commission=configuredRate(rate.commission);
  if(fee!==null&&fee>1e6||commission!==null&&commission>1e6)throw Error('Invalid cost configuration.');
  result[key]={...(Object.hasOwn(rate,'fee')?{fee}:{}),...(Object.hasOwn(rate,'commission')?{commission}:{})};
 }
 return result;
}
export function listCsvTestAccounts(db:Db,user:string){
 return (db.prepare('SELECT id,source_name,display_name,fee_mode,costs_json,updated_at,records_json FROM csv_test_accounts WHERE user_id=? ORDER BY display_name').all(user) as Account[]).map(a=>({id:a.id,sourceAccount:a.source_name,name:a.display_name,feeMode:a.fee_mode,costs:JSON.parse(a.costs_json),updatedAt:a.updated_at,sourceRecords:JSON.parse(a.records_json).length,tradeCount:(db.prepare("SELECT COUNT(*) AS n FROM trades WHERE user_id=? AND tradovate_source='csv-test' AND csv_test_account_id=?").get(user,a.id) as {n:number}).n}));
}
export function saveCsvTestAccount(db:Db,user:string,body:any){
 if(!body||!cleanString(body.sourceAccount)||!['unknown','inclusive','separate'].includes(body.feeMode)||!Array.isArray(body.records)||body.records.length>MAX_ROWS||!body.records.length)throw Error('Select a source account and valid staged records.');
 if(JSON.stringify(body).length>MAX_PAYLOAD)throw Error('Test batch is too large.');
 const account=body.sourceAccount;
 const incoming=body.records.map((v:unknown)=>validRecord(v,account)) as Row[];
 return db.transaction(()=>{
  const existing=db.prepare('SELECT * FROM csv_test_accounts WHERE user_id=? AND source_name=?').get(user,account) as Account|undefined;
  const id=existing?.id??generateId(),name=existing?.display_name??('[CSV TEST] '+account);
  const records=new Map<string,Row>();
  for(const r of JSON.parse(existing?.records_json??'[]') as Row[])records.set(recordKey(r),r);
  let added=0,duplicates=0;
  for(const r of incoming){
   const key=recordKey(r),prior=records.get(key);
   if(prior){
    const resolved=JSON.stringify(prior)===JSON.stringify(r)?prior:resolveOrderUpdate(prior,r);
    if(!resolved)throw Error('Conflicting source record. Test journal unchanged.');
    if(resolved===prior){duplicates++;continue;}
   }
   records.set(key,r);added++;
  }
  if(records.size>MAX_ROWS)throw Error('Test account row limit reached.');
  const all=[...records.values()],costs={...JSON.parse(existing?.costs_json??'{}'),...cleanCosts(body.costs,account,all)};
  const feeMode=body.feeMode==='unknown'&&existing?existing.fee_mode:body.feeMode;
  const {positions,issues}=reconcileTestPositions(all,{feeMode,costs}) as {positions:Row[];issues:Row[]};
  const now=new Date().toISOString();
  db.prepare('INSERT INTO csv_test_accounts (id,user_id,source_name,display_name,fee_mode,costs_json,records_json,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET fee_mode=excluded.fee_mode,costs_json=excluded.costs_json,records_json=excluded.records_json,updated_at=excluded.updated_at').run(id,user,account,name,feeMode,JSON.stringify(costs),JSON.stringify(all),now);
  const old=db.prepare("SELECT id FROM trades WHERE user_id=? AND tradovate_source='csv-test' AND csv_test_account_id=?").all(user,id) as {id:string}[];
  const keep=new Set<string>();
  const upsert=db.prepare("INSERT INTO trades (id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,fees,commissions,currency_code,is_eval,account,tradovate_source,csv_test_account_id,created_date) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'USD',0,?,'csv-test',?,?) ON CONFLICT(id) DO UPDATE SET ticker=excluded.ticker,enter_time=excluded.enter_time,exit_time=excluded.exit_time,enter_price=excluded.enter_price,exit_price=excluded.exit_price,quantity=excluded.quantity,manual_pl=excluded.manual_pl,gross_pl=excluded.gross_pl,fees=excluded.fees,commissions=excluded.commissions,account=excluded.account WHERE trades.user_id=excluded.user_id AND trades.tradovate_source='csv-test' AND trades.csv_test_account_id=excluded.csv_test_account_id");
  for(const p of positions){
   const tradeId=stableId(id,p);
   keep.add(tradeId);
   const result=upsert.run(tradeId,user,p.ticker,new Date(p.entryTime).toISOString(),new Date(p.exitTime).toISOString(),p.entryPrice,p.exitPrice,p.size*p.direction,p.net,p.gross,p.fees,p.commissions,name,id,now);
   if(!result.changes)throw Error('Test trade identity collision.');
  }
  // Rebuilding only this account is intentional; same IDs retain annotations.
  // Never delete a broker trade or source record from a different account.
  const remove=db.prepare("DELETE FROM trades WHERE id=? AND user_id=? AND tradovate_source='csv-test' AND csv_test_account_id=?");
  let removed=0;for(const row of old)if(!keep.has(row.id))removed+=remove.run(row.id,user,id).changes;
  return {id,name,added,duplicates,sourceRecords:records.size,tradeCount:positions.length,removed,issues};
 })();
}
export function deleteCsvTestAccount(db:Db,user:string,id:string,clearOnly=false){
 return db.transaction(()=>{
  if(!getAccount(db,user,id))throw Error('CSV test account not found.');
  const removed=db.prepare("DELETE FROM trades WHERE user_id=? AND tradovate_source='csv-test' AND csv_test_account_id=?").run(user,id).changes;
  if(clearOnly)db.prepare("UPDATE csv_test_accounts SET records_json='[]',updated_at=? WHERE user_id=? AND id=?").run(new Date().toISOString(),user,id);
  else db.prepare('DELETE FROM csv_test_accounts WHERE user_id=? AND id=?').run(user,id);
  return {removed};
 })();
}
export function csvTestAudit(db:Db,user:string,id:string){
 const a=getAccount(db,user,id);if(!a)throw Error('CSV test account not found.');
 const records=JSON.parse(a.records_json),costs=JSON.parse(a.costs_json);
 const derived=reconcileTestPositions(records,{feeMode:a.fee_mode,costs});
 const trades=db.prepare("SELECT ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,fees,commissions,currency_code FROM trades WHERE user_id=? AND tradovate_source='csv-test' AND csv_test_account_id=? ORDER BY exit_time,id").all(user,id);
 return {version:1,sourceAccount:a.source_name,feeMode:a.fee_mode,costs,records,derived,trades};
}

export function renameCsvTestAccount(db:Db,user:string,id:string,value:string){
 const name=value.startsWith('[CSV TEST] ')?value:'[CSV TEST] '+value;
 if(!cleanString(name,300))throw Error('Invalid test account name.');
 return db.transaction(()=>{
  if(!getAccount(db,user,id))throw Error('CSV test account not found.');
  if(db.prepare('SELECT 1 FROM csv_test_accounts WHERE user_id=? AND display_name=? AND id!=?').get(user,name,id))throw Error('Test account name already in use.');
  db.prepare('UPDATE csv_test_accounts SET display_name=? WHERE user_id=? AND id=?').run(name,user,id);
  db.prepare("UPDATE trades SET account=? WHERE user_id=? AND tradovate_source='csv-test' AND csv_test_account_id=?").run(name,user,id);
  return name;
 })();
}
