import type {Db} from './connection';
import {getPublishedStrategy} from './strategy-catalogue';
import {validAnswers} from '../shared/strategy-checklist';
import {validateLiveEntryDrawing,matchLiveEntryObservations,type LiveEntryDrawing} from './live-drawing-evidence';
import type {ProjectXTradeLeg,ReconstructedPosition} from '../services/ProjectXReconstruction';
type Strategy={strategyId:string;version:number;answers:{id:string;answer:'yes'|'no'}[]};
type Observation=Omit<LiveEntryDrawing,'drawings'>&{strategy:Strategy};
const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function validateLiveEntryStrategy(raw:unknown,now=Date.now()):Observation|null{
 if(!object(raw)||Object.keys(raw).length!==8||!object(raw.strategy)||Object.keys(raw.strategy).length!==3)return null;
 const {strategy,...scope}=raw;
 const validated=validateLiveEntryDrawing({...scope,drawings:[]},now);
 if(!validated||typeof strategy.strategyId!=='string'||!strategy.strategyId||strategy.strategyId.length>128||!Number.isSafeInteger(strategy.version)||strategy.version<1||!Array.isArray(strategy.answers)||strategy.answers.length>100||Buffer.byteLength(JSON.stringify(raw),'utf8')>16384)return null;
 const {drawings:_drawings,...identity}=validated;
 return {...identity,strategy:{strategyId:strategy.strategyId,version:strategy.version,answers:strategy.answers}};
}
export function saveLiveEntryStrategy(db:Db,owner:string,value:Observation){
 if(!db.prepare("SELECT 1 FROM broker_connections WHERE id=? AND owner=? AND broker='projectx'").get(value.connectionId,owner))return 'unavailable' as const;
 const {connectionId,accountId,contractId,orderId,observedAt,side,quantity,strategy}=value;
 const published=getPublishedStrategy(db,owner,strategy.strategyId,strategy.version);
 // An immutable version can be archived while an acknowledged save is in
 // flight; preserve the original observation without enabling new trading.
 if(!published||!validAnswers(published.definition,strategy.answers))return 'invalid' as const;
 const json=JSON.stringify(strategy);
 db.prepare('INSERT OR IGNORE INTO projectx_entry_strategy_evidence(broker_connection_id,account_id,contract_id,order_id,observed_at,side,quantity,strategy_json) VALUES(?,?,?,?,?,?,?,?)').run(connectionId,accountId,contractId,orderId,observedAt,side,quantity,json);
 const row=db.prepare('SELECT observed_at,side,quantity,strategy_json FROM projectx_entry_strategy_evidence WHERE broker_connection_id=? AND account_id=? AND contract_id=? AND order_id=?').get(connectionId,accountId,contractId,orderId) as {observed_at:number;side:number;quantity:number;strategy_json:string}|undefined;
 return row&&row.observed_at===observedAt&&row.side===side&&row.quantity===quantity&&row.strategy_json===json?'saved' as const:'conflict' as const;
}
type Stored={order_id:number;observed_at:number;side:number;quantity:number;strategy_json:string};
export function matchLiveEntryStrategies(db:Db,owner:string,connectionId:string,position:ReconstructedPosition,legs:ProjectXTradeLeg[]){
 const read=db.prepare('SELECT order_id,observed_at,side,quantity,strategy_json FROM projectx_entry_strategy_evidence WHERE broker_connection_id=? AND account_id=? AND contract_id=? AND order_id=?');
 return matchLiveEntryObservations(position,legs,orderId=>read.get(connectionId,position.accountId,position.contractId,orderId) as Stored|undefined).flatMap(({row,tradeIds})=>{
  const strategy=JSON.parse(row.strategy_json) as Strategy;
  const published=getPublishedStrategy(db,owner,strategy.strategyId,strategy.version);
  if(!published||!validAnswers(published.definition,strategy.answers))return [];
  return [{orderId:row.order_id,observedAt:row.observed_at,tradeIds,strategy,definition:published.definition}];
 });
}
