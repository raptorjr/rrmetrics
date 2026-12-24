import type {Db} from '../db/connection';
import type {Projection} from './GenericCsvLedger';
import {contractRoot} from './TradeZellaImport';
import {movedTradeTargets} from './TradeZellaMove';
const {getTradeAccountKey}=require('../../../client/utils/accountIdentity.js') as {getTradeAccountKey:(trade:object)=>string};

// The same trade can reach RR twice: from a broker connection and a CSV file,
// or from one file imported into two accounts. Copied trades look exactly the
// same, so RR never decides. The owner answers once for each pair of accounts.
export type OverlapChoice='separate'|'skip';
export type Overlap={key:string;name:string;ids:string[]};
type Execution=Pick<Projection,'id'|'ticker'|'enter_time'|'exit_time'|'enter_price'|'exit_price'|'quantity'>;
type Other=Execution&{account:string|null;tradovate_source:string|null;projectx_source:string|null;projectx_trade_id:string|null;broker_connection_id:string|null;csv_test_account_id:string|null};

const second=(time:string)=>Math.floor(Date.parse(time)/1000);
const executionAt=(t:Execution,enter:number,exit:number)=>[contractRoot(t.ticker),enter,exit,t.enter_price.toFixed(6),t.exit_price.toFixed(6),t.quantity].join('|');

/** Trades of other accounts with the same market, size, prices and times (within a second). */
export function findOverlaps(db:Db,user:string,accountId:string,trades:Execution[]):Overlap[]{
 if(!trades.length)return [];
 const own='gcsv:'+accountId+':';
 const others=db.prepare(`SELECT id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,account,tradovate_source,projectx_source,
   projectx_trade_id,broker_connection_id,csv_test_account_id FROM trades
   WHERE user_id=? AND substr(id,1,?)<>? AND COALESCE(tradovate_source,'')<>'csv-test' ORDER BY id`).all(user,own.length,own) as Other[];
 const moved=movedTradeTargets(db,user),accounts=new Map<string,{name:string;free:Map<string,number>}>();
 for(const t of others){
  const enter=second(t.enter_time),exit=second(t.exit_time);
  if(!Number.isFinite(enter)||!Number.isFinite(exit)||t.enter_price==null||t.exit_price==null)continue;
  const target=moved.get(t.id),key=getTradeAccountKey({_id:t.id,account:t.account,tradovateSource:t.tradovate_source,projectxSource:t.projectx_source,
   projectxTradeId:t.projectx_trade_id,brokerConnectionId:t.broker_connection_id,movedAccountKey:target?.key});
  // TradeZella history that joined this account is merged by the import itself.
  if(key==='generic-csv::'+accountId)continue;
  const entry=accounts.get(key)??{name:target?.name??t.account??'Manual',free:new Map()},execution=executionAt(t,enter,exit);
  entry.free.set(execution,(entry.free.get(execution)??0)+1);accounts.set(key,entry);
 }
 const shifts=[0,-1,1],result:Overlap[]=[];
 for(const [key,{name,free}] of accounts){
  // Each existing trade accounts for one incoming trade, so equal fills stay countable.
  const ids:string[]=[];
  for(const t of trades){
   const enter=second(t.enter_time),exit=second(t.exit_time);
   search:for(const a of shifts)for(const b of shifts){
    const execution=executionAt(t,enter+a,exit+b),left=free.get(execution)??0;
    if(!left)continue;
    free.set(execution,left-1);ids.push(t.id);break search;
   }
  }
  if(ids.length)result.push({key,name,ids});
 }
 return result.sort((a,b)=>b.ids.length-a.ids.length||a.name.localeCompare(b.name));
}
/** "Separate" holds for both CSV accounts of a pair; this account's own answer comes first. */
export const savedOverlapChoices=(db:Db,user:string,accountId:string)=>new Map((db.prepare(`SELECT 'generic-csv::'||account_id AS key,choice FROM csv_generic_overlap_choices
   WHERE user_id=? AND other_account_key=? AND choice='separate'
  UNION ALL SELECT other_account_key,choice FROM csv_generic_overlap_choices WHERE user_id=? AND account_id=?`)
 .all(user,'generic-csv::'+accountId,user,accountId) as {key:string;choice:OverlapChoice}[]).map(row=>[row.key,row.choice]));
export function saveOverlapChoice(db:Db,user:string,accountId:string,key:string,choice:OverlapChoice){
 db.prepare(`INSERT INTO csv_generic_overlap_choices(user_id,account_id,other_account_key,choice) VALUES(?,?,?,?)
  ON CONFLICT(account_id,other_account_key) DO UPDATE SET choice=excluded.choice`).run(user,accountId,key,choice);
}
/** Journal IDs the owner chose to leave to another account. */
export const skippedIds=(overlaps:Overlap[],choices:Map<string,OverlapChoice>)=>new Set(overlaps.filter(o=>choices.get(o.key)==='skip').flatMap(o=>o.ids));
