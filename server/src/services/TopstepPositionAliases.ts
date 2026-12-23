import type {Db} from '../db/connection';

export type TopstepPositionAlias={accountId:number;apiProjectionId:string;journalTradeId:string};
type TradeIdentity={id:string;user_id:string;broker_connection_id:string|null;projectx_trade_id:string|null;projectx_source:string|null};
const conflict='Conflicting Topstep journal identity. Check linked CSV and API history before retrying. Journal unchanged.';
export const missingAliasMessage='Linked Topstep CSV position needs a verified full sync before updating its API projection. Journal unchanged.';
export const staleAliasMessage='A linked Topstep API position is no longer reconstructed. Review corrected history before changing the linked journal row.';

const installed=(db:Db)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='csv_projectx_position_aliases'").get();
const trade=(db:Db,id:string)=>db.prepare('SELECT id,user_id,broker_connection_id,projectx_trade_id,projectx_source FROM trades WHERE id=?').get(id) as TradeIdentity|undefined;
function correctKey(connection:string,accountId:number,apiId:string){
 const prefix='px:'+connection+':px:'+accountId+':';
 return Number.isSafeInteger(accountId)&&accountId>0&&apiId.startsWith(prefix)&&apiId.length>prefix.length;
}
function assertLinkedRow(db:Db,user:string,connection:string,alias:TopstepPositionAlias){
 const row=trade(db,alias.journalTradeId);
 if(!correctKey(connection,alias.accountId,alias.apiProjectionId)||!alias.journalTradeId.startsWith('tsx:')||
   !row||row.user_id!==user||row.broker_connection_id!==connection||row.projectx_source!=='projectx'||
   row.projectx_trade_id!==alias.apiProjectionId||trade(db,alias.apiProjectionId))throw Error(conflict);
}

// The alias table is additive. Older isolated service fixtures may omit it;
// they cannot record a new alias, but unchanged API-only projection still works.
export function readTopstepPositionAliases(db:Db,user:string,connection:string,accountId?:number){
 const aliases=new Map<string,TopstepPositionAlias>();
 if(!installed(db))return aliases;
 const rows=db.prepare(`SELECT account_id,api_projection_id,journal_trade_id FROM csv_projectx_position_aliases
  WHERE user_id=? AND broker_connection_id=? AND (? IS NULL OR account_id=?)`).all(user,connection,accountId??null,accountId??null) as
  {account_id:number;api_projection_id:string;journal_trade_id:string}[];
 for(const r of rows){
  const alias={accountId:r.account_id,apiProjectionId:r.api_projection_id,journalTradeId:r.journal_trade_id};
  assertLinkedRow(db,user,connection,alias);
  aliases.set(alias.apiProjectionId,alias);
 }
 return aliases;
}

export function hasTopstepPositionAlias(db:Db,user:string,connection:string,accountId?:number){
 return installed(db)&&!!db.prepare(`SELECT 1 FROM csv_projectx_position_aliases WHERE user_id=? AND broker_connection_id=?
  AND (? IS NULL OR account_id=?) LIMIT 1`).get(user,connection,accountId??null,accountId??null);
}

// Call ONLY after the existing reconciliation algorithm has established an
// exact match. A persisted alias is a journal-id mapping, never match evidence.
// During preview this performs checks only; the caller writes the verified
// journal row before inserting a new FK-backed alias in the same transaction.
export function matchedTopstepJournalIdentity(db:Db,user:string,connection:string,accountId:number,apiId:string,
 oldId:string|undefined,csvId:string,syntheticId:string,aliases:ReadonlyMap<string,TopstepPositionAlias>){
 if(!correctKey(connection,accountId,apiId))throw Error(conflict);
 const alias=aliases.get(apiId);
 if(alias){
  if(alias.accountId!==accountId||oldId&&oldId!==alias.journalTradeId)throw Error(conflict);
  return {id:alias.journalTradeId,create:null};
 }
 // The owner deleted the CSV-first journal row. Nothing is left to preserve,
 // so the position continues under its ordinary API identity.
 const id=oldId&&(oldId===apiId||trade(db,oldId))?oldId:apiId;
 if(id===apiId)return {id,create:null};
 // A newly recorded alias must target the already-retained CSV-first row,
 // either previously unbound or carrying this account's synthetic/exact API id.
 if(id!==csvId||!id.startsWith('tsx:')||!installed(db)||trade(db,apiId))throw Error(conflict);
 const row=trade(db,id);
 const unbound=row?.projectx_source==='topstep-csv'&&row.broker_connection_id===null&&row.projectx_trade_id===null;
 const bound=row?.projectx_source==='projectx'&&row.broker_connection_id===connection&&
  (row.projectx_trade_id===apiId||row.projectx_trade_id===syntheticId);
 if(!row||row.user_id!==user||!(unbound||bound)||
  db.prepare('SELECT 1 FROM csv_projectx_position_aliases WHERE journal_trade_id=?').get(id))throw Error(conflict);
 return {id,create:{accountId,apiProjectionId:apiId,journalTradeId:id}};
}

export function insertTopstepPositionAlias(db:Db,user:string,connection:string,alias:TopstepPositionAlias){
 assertLinkedRow(db,user,connection,alias);
 db.prepare(`INSERT INTO csv_projectx_position_aliases(user_id,broker_connection_id,account_id,api_projection_id,journal_trade_id)
  VALUES(?,?,?,?,?)`).run(user,connection,alias.accountId,alias.apiProjectionId,alias.journalTradeId);
}
