import {createHash} from 'node:crypto';
import type {Db} from './connection';
import {getPublishedStrategy} from './strategy-catalogue';
import type {ProjectXTradeLeg,ReconstructedPosition} from '../services/ProjectXReconstruction';
type StrategyRef={id:string;version:number};
type Answer={id:string;answer:'yes'|'no'};
type Draft={notes:string;completed:boolean;strategyRef:StrategyRef|null;answers:Answer[]};
type Row={execution_fingerprint:string;revision:number;review_json:string;updated_at:string};
type Identity={positionKey:string;fingerprint:string};
const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
// Fees and realized cash corrections do not change what was visible at a
// decision. Exact ordered fill identities, direction, prices and quantities do.
export function liveReviewIdentity(position:ReconstructedPosition,byId:Map<number,ProjectXTradeLeg>):Identity|null{
 const fills=position.tradeIds.map(id=>byId.get(id));
 if(!fills.length||new Set(position.tradeIds).size!==fills.length||fills.some(f=>!f||f.accountId!==position.accountId||f.contractId!==position.contractId))return null;
 const fingerprint=createHash('sha256').update(JSON.stringify([1,position.accountId,position.contractId,position.positionKey,position.direction,fills.map(f=>[f!.id,f!.orderId,f!.fillId,Date.parse(f!.creationTimestamp),f!.side,f!.size,f!.price,f!.profitAndLoss===null,f!.voided])])).digest('hex');
 return {positionKey:position.positionKey,fingerprint};
}
const empty=():Draft=>({notes:'',completed:false,strategyRef:null,answers:[]});
const materialize=(r:Row)=>({fingerprint:r.execution_fingerprint,revision:r.revision,...JSON.parse(r.review_json) as Draft,updatedAt:r.updated_at});
function owned(db:Db,owner:string,connectionId:string){
 return !!db.prepare("SELECT 1 FROM broker_connections WHERE id=? AND owner=? AND broker='projectx'").get(connectionId,owner);
}
function rows(db:Db,connectionId:string,accountId:number,identity:Identity){
 const current=db.prepare('SELECT execution_fingerprint,revision,review_json,updated_at FROM projectx_trade_reviews WHERE broker_connection_id=? AND account_id=? AND position_key=? AND execution_fingerprint=?').get(connectionId,accountId,identity.positionKey,identity.fingerprint) as Row|undefined;
 const older=db.prepare('SELECT execution_fingerprint,revision,review_json,updated_at FROM projectx_trade_reviews WHERE broker_connection_id=? AND account_id=? AND position_key=? AND execution_fingerprint<>? ORDER BY updated_at DESC,execution_fingerprint LIMIT 1').get(connectionId,accountId,identity.positionKey,identity.fingerprint) as Row|undefined;
 return {current,older};
}
export function liveReviewSummaries(db:Db,owner:string,connectionId:string,accountId:number,positions:ReconstructedPosition[],legs:ProjectXTradeLeg[]){
 if(!owned(db,owner,connectionId))return [];
 const byId=new Map(legs.map(l=>[l.id,l]));
 return positions.flatMap(p=>{
  if(p.accountId!==accountId)return [];
  const identity=liveReviewIdentity(p,byId);if(!identity)return [];
  const {current,older}=rows(db,connectionId,accountId,identity);
  return [{...identity,revision:current?.revision??0,completed:current?materialize(current).completed:false,previousReview:!!older}];
 });
}
export function readLiveTradeReview(db:Db,owner:string,connectionId:string,accountId:number,identity:Identity){
 if(!owned(db,owner,connectionId))return null;
 const {current,older}=rows(db,connectionId,accountId,identity);
 return {positionKey:identity.positionKey,review:current?materialize(current):{fingerprint:identity.fingerprint,revision:0,...empty(),updatedAt:null},previousReview:older?materialize(older):null};
}
export function writeLiveTradeReview(db:Db,owner:string,connectionId:string,accountId:number,identity:Identity,raw:unknown){
 if(!record(raw)||Object.keys(raw).length!==6||raw.fingerprint!==identity.fingerprint||!Number.isSafeInteger(raw.revision)||raw.revision<0||typeof raw.notes!=='string'||raw.notes.length>12000||typeof raw.completed!=='boolean'||!Array.isArray(raw.answers)||raw.answers.length>100)return {error:'Invalid Live review.',status:400} as const;
 const ref=raw.strategyRef;
 if(ref!==null&&(!record(ref)||Object.keys(ref).length!==2||typeof ref.id!=='string'||!Number.isSafeInteger(ref.version)||ref.version<1))return {error:'Invalid strategy version.',status:400} as const;
 return db.transaction(()=>{
  if(!owned(db,owner,connectionId))return {error:'Imported trade unavailable.',status:404} as const;
  const {current}=rows(db,connectionId,accountId,identity);
  if((current?.revision??0)!==raw.revision)return {error:'Review changed on another device. Reopen or reload before saving.',status:409} as const;
  const strategy=ref===null?null:getPublishedStrategy(db,owner,ref.id,ref.version);
  if(ref!==null&&(!strategy||(strategy.archived&&(!current||JSON.stringify(materialize(current).strategyRef)!==JSON.stringify({id:ref.id,version:ref.version})))))return {error:'Published strategy version unavailable.',status:400} as const;
  const ids=new Set(strategy?.definition.conditions.map(c=>c.id)??[]),seen=new Set<string>();
  const answers:Answer[]=[];
  for(const a of raw.answers){
   if(!record(a)||Object.keys(a).length!==2||typeof a.id!=='string'||!ids.has(a.id)||seen.has(a.id)||(a.answer!=='yes'&&a.answer!=='no'))return {error:'Invalid retrospective answers.',status:400} as const;
   seen.add(a.id);answers.push({id:a.id,answer:a.answer});
  }
  const review:Draft={notes:raw.notes,completed:raw.completed,strategyRef:ref===null?null:{id:ref.id,version:ref.version},answers};
  const revision=raw.revision+1,updatedAt=new Date().toISOString();
  db.prepare('INSERT INTO projectx_trade_reviews(broker_connection_id,account_id,position_key,execution_fingerprint,revision,review_json,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(broker_connection_id,account_id,position_key,execution_fingerprint) DO UPDATE SET revision=excluded.revision,review_json=excluded.review_json,updated_at=excluded.updated_at').run(connectionId,accountId,identity.positionKey,identity.fingerprint,revision,JSON.stringify(review),updatedAt);
  return {positionKey:identity.positionKey,review:{fingerprint:identity.fingerprint,revision,...review,updatedAt}};
 })();
}
