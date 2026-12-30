// Which Combine and XFA accounts the trader lets RR trade in Live, and how
// large. Design: docs/LIVE-COMBINE-XFA.md. The server only stores the choice
// and reads accounts; orders are sent from the trader's own device.
import type {Db} from '../db/connection';
import {suggestAccountType,type AccountSettings} from './ProjectXJournalAccounts';
export const ACCOUNT_SIZES=['50k','100k','150k'] as const;
export type AccountSize=typeof ACCOUNT_SIZES[number];
/** maxMinis: the trader's own limit. accountSize: follow Topstep's limits for that size. */
export type TradingChoice={enabled:boolean;maxMinis:number|null;accountSize:AccountSize|null};
export type TradingType='evaluation'|'xfa';
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
/** Combine or XFA, or null for an account RR never trades through this switch. */
export function tradingType(name:string,settings:AccountSettings|null|undefined,id:number):TradingType|null{
 if(/^prac/i.test(name)||/^live/i.test(name))return null;
 // A stored "other" is also the default for an account that was never set up.
 const saved=settings?.[id]?.type,type=saved&&saved!=='other'?saved:suggestAccountType(name);
 return type==='evaluation'||type==='xfa'?type:null;
}
export function readTradingChoices(db:Db,connectionId:string):Map<number,TradingChoice>{
 const rows=db.prepare('SELECT account_id,enabled,max_tenths,account_size FROM live_trading_accounts WHERE broker_connection_id=?').all(connectionId) as {account_id:number;enabled:number;max_tenths:number|null;account_size:AccountSize|null}[];
 return new Map(rows.map(r=>[r.account_id,{enabled:r.enabled===1,maxMinis:r.max_tenths===null?null:r.max_tenths/10,accountSize:r.account_size}]));
}
/** Whether RR may trade this account, and so must read all of its orders. */
export const mayTradeAccount=(choices:Map<number,TradingChoice>,settings:AccountSettings|null|undefined,id:number,name:string)=>choices.get(id)?.enabled===true&&tradingType(name,settings,id)!==null;
type Choice={accountId:number;enabled:boolean;maxTenths:number|null;accountSize:AccountSize|null};
/** Null: not a valid choice. Trading needs the account size, an own limit, or both. */
export function parseTradingChoice(v:{accountId?:unknown;enabled?:unknown;maxMinis?:unknown;accountSize?:unknown}|null):Choice|null{
 if(!v||!validId(v.accountId)||typeof v.enabled!=='boolean'||v.accountSize!==null&&!ACCOUNT_SIZES.includes(v.accountSize as AccountSize))return null;
 const accountSize=v.accountSize as AccountSize|null;let maxTenths:number|null=null;
 if(v.maxMinis!==null){
  if(typeof v.maxMinis!=='number'||!Number.isFinite(v.maxMinis))return null;
  maxTenths=Math.round(v.maxMinis*10);
  if(maxTenths<1||maxTenths>1500||Math.abs(v.maxMinis*10-maxTenths)>1e-6)return null;
 }
 return v.enabled&&maxTenths===null&&accountSize===null?null:{accountId:v.accountId,enabled:v.enabled,maxTenths,accountSize};
}
export function saveTradingChoice(db:Db,connectionId:string,c:Choice){
 db.prepare('INSERT INTO live_trading_accounts(broker_connection_id,account_id,enabled,max_tenths,account_size) VALUES(?,?,?,?,?) ON CONFLICT(broker_connection_id,account_id) DO UPDATE SET enabled=excluded.enabled,max_tenths=excluded.max_tenths,account_size=excluded.account_size').run(connectionId,c.accountId,c.enabled?1:0,c.maxTenths,c.accountSize);
}
