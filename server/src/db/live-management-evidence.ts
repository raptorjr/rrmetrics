import {randomUUID} from 'node:crypto';
import type {Db} from './connection';
import {getPublishedStrategy} from './strategy-catalogue';
import {managementPrefixFingerprint,MANAGEMENT_MAX_AGE,type ManagementAnchor} from '../services/ProjectXManagementAnchors';
import type {ProjectXTradeLeg,ReconstructedPosition} from '../services/ProjectXReconstruction';
type Observation={strategyId:string;version:number;conditionId:string;answer:'yes'|'no'|'unknown'};
const record=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function validateManagementObservation(raw:unknown):Observation|null{
 if(!record(raw)||Object.keys(raw).length!==4||typeof raw.strategyId!=='string'||!raw.strategyId||raw.strategyId.length>128||!Number.isSafeInteger(raw.version)||raw.version<1||typeof raw.conditionId!=='string'||!raw.conditionId||raw.conditionId.length>128||!['yes','no','unknown'].includes(raw.answer))return null;
 return {strategyId:raw.strategyId,version:raw.version,conditionId:raw.conditionId,answer:raw.answer};
}
export function saveLiveManagementObservation(db:Db,owner:string,connectionId:string,anchor:ManagementAnchor,value:Observation,now=Date.now()){
 if(anchor.historyAt>now||now-anchor.historyAt>MANAGEMENT_MAX_AGE||!db.prepare("SELECT 1 FROM broker_connections WHERE id=? AND owner=? AND broker='projectx'").get(connectionId,owner))return null;
 const strategy=getPublishedStrategy(db,owner,value.strategyId,value.version);
 const condition=strategy?.definition.conditions.find(c=>c.id===value.conditionId&&['management','exit'].includes(c.section));
 if(!condition||strategy?.archived)return null;
 const count=db.prepare('SELECT COUNT(*) n FROM projectx_management_evidence WHERE broker_connection_id=? AND account_id=? AND contract_id=? AND position_key=?').get(connectionId,anchor.accountId,anchor.contractId,anchor.positionKey) as {n:number};
 if(count.n>=500)return null;
 const observation={...value,section:condition.section},id=randomUUID();
 db.prepare('INSERT INTO projectx_management_evidence(id,broker_connection_id,account_id,contract_id,position_key,observed_at,prefix_json,observation_json) VALUES(?,?,?,?,?,?,?,?)').run(id,connectionId,anchor.accountId,anchor.contractId,anchor.positionKey,now,JSON.stringify({tradeIds:anchor.tradeIds,fingerprint:anchor.prefixFingerprint,quantity:anchor.quantity}),JSON.stringify(observation));
 return {id,observedAt:now,...observation};
}
type Row={id:string;observed_at:number;prefix_json:string;observation_json:string};
export function matchLiveManagementObservations(db:Db,owner:string,connectionId:string,position:ReconstructedPosition,legs:ProjectXTradeLeg[]){
 const rows=db.prepare('SELECT id,observed_at,prefix_json,observation_json FROM projectx_management_evidence WHERE broker_connection_id=? AND account_id=? AND contract_id=? AND position_key=? ORDER BY observed_at,id LIMIT 500').all(connectionId,position.accountId,position.contractId,position.positionKey) as Row[];
 if(!rows.length)return [];
 const byId=new Map(legs.map(l=>[l.id,l])),ordered=position.tradeIds.map(id=>byId.get(id));
 if(ordered.some(l=>!l||l.voided))return [];
 return rows.flatMap(row=>{
  const prefix=JSON.parse(row.prefix_json) as {tradeIds:number[];fingerprint:string;quantity:number};
  if(!prefix.tradeIds.length||prefix.tradeIds.length>=ordered.length||prefix.tradeIds.some((id,i)=>position.tradeIds[i]!==id))return [];
  const observed=ordered.slice(0,prefix.tradeIds.length) as ProjectXTradeLeg[];
  const later=ordered.slice(prefix.tradeIds.length) as ProjectXTradeLeg[];
  if(managementPrefixFingerprint(observed)!==prefix.fingerprint||observed.some(l=>Date.parse(l.creationTimestamp)>row.observed_at)||later.some(l=>Date.parse(l.creationTimestamp)<=row.observed_at)||row.observed_at>=Date.parse(position.exitTime)||observed.reduce((n,l)=>n+(l.side===0?l.size:-l.size),0)!==prefix.quantity||Math.sign(prefix.quantity)!==position.direction)return [];
  const value=JSON.parse(row.observation_json) as Observation&{section:'management'|'exit'};
  const strategy=getPublishedStrategy(db,owner,value.strategyId,value.version),condition=strategy?.definition.conditions.find(c=>c.id===value.conditionId&&c.section===value.section);
  if(!condition)return [];
  return [{id:row.id,observedAt:row.observed_at,...value,condition,strategyName:strategy!.definition.name,tradeIds:prefix.tradeIds}];
 });
}
