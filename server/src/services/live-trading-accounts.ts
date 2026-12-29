// Which Combine and XFA accounts the trader lets RR trade in Live, and how
// large. Design: docs/LIVE-COMBINE-XFA.md. The server only stores the choice
// and reads accounts; orders are sent from the trader's own device.
import type {Db} from '../db/connection';
import {suggestAccountType,type AccountSettings} from './ProjectXJournalAccounts';
export type TradingChoice={enabled:boolean;maxMinis:number|null};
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
 const rows=db.prepare('SELECT account_id,enabled,max_tenths FROM live_trading_accounts WHERE broker_connection_id=?').all(connectionId) as {account_id:number;enabled:number;max_tenths:number|null}[];
 return new Map(rows.map(r=>[r.account_id,{enabled:r.enabled===1,maxMinis:r.max_tenths===null?null:r.max_tenths/10}]));
}
/** Whether RR may trade this account, and so must read all of its orders. */
export const mayTradeAccount=(choices:Map<number,TradingChoice>,settings:AccountSettings|null|undefined,id:number,name:string)=>choices.get(id)?.enabled===true&&tradingType(name,settings,id)!==null;
/** Null: not a valid choice. */
export function parseTradingChoice(v:{accountId?:unknown;enabled?:unknown;maxMinis?:unknown}|null):{accountId:number;enabled:boolean;maxTenths:number|null}|null{
 if(!v||!validId(v.accountId)||typeof v.enabled!=='boolean')return null;
 if(v.maxMinis===null)return v.enabled?null:{accountId:v.accountId,enabled:false,maxTenths:null};
 if(typeof v.maxMinis!=='number'||!Number.isFinite(v.maxMinis))return null;
 const maxTenths=Math.round(v.maxMinis*10);
 return maxTenths<1||maxTenths>1500||Math.abs(v.maxMinis*10-maxTenths)>1e-6?null:{accountId:v.accountId,enabled:v.enabled,maxTenths};
}
export function saveTradingChoice(db:Db,connectionId:string,c:{accountId:number;enabled:boolean;maxTenths:number|null}){
 db.prepare('INSERT INTO live_trading_accounts(broker_connection_id,account_id,enabled,max_tenths) VALUES(?,?,?,?) ON CONFLICT(broker_connection_id,account_id) DO UPDATE SET enabled=excluded.enabled,max_tenths=excluded.max_tenths').run(connectionId,c.accountId,c.enabled?1:0,c.maxTenths);
}
