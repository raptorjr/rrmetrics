import type {Db} from './connection';
import {validChartObservation,encodeChartObservation,decodeChartObservation,type ReviewChartSetup} from './replay-drawing-snapshots';
import type {ProjectXTradeLeg,ReconstructedPosition} from '../services/ProjectXReconstruction';
const positiveId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
export type LiveEntryDrawing={connectionId:string;accountId:number;contractId:string;orderId:number;observedAt:number;side:0|1;quantity:number;drawings:Record<string,any>[];chartSetup?:ReviewChartSetup};
export function validateLiveEntryDrawing(raw:unknown,now=Date.now()):LiveEntryDrawing|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const r=raw as Record<string,any>;
 if(Object.keys(r).length!==(r.chartSetup===undefined?8:9)||typeof r.connectionId!=='string'||!r.connectionId||r.connectionId.length>128||!positiveId(r.accountId)||typeof r.contractId!=='string'||!/^CON\.[A-Za-z0-9.-]{1,124}$/.test(r.contractId)||!positiveId(r.orderId)||!positiveId(r.observedAt)||r.observedAt>now+5000||r.observedAt<now-120000||(r.side!==0&&r.side!==1)||!positiveId(r.quantity)||r.quantity>150||!validChartObservation(r)||Buffer.byteLength(JSON.stringify(r),'utf8')>32768)return null;
 return {connectionId:r.connectionId,accountId:r.accountId,contractId:r.contractId,orderId:r.orderId,observedAt:r.observedAt,side:r.side,quantity:r.quantity,drawings:r.drawings,...(r.chartSetup===undefined?{}:{chartSetup:r.chartSetup})};
}
export function saveLiveEntryDrawing(db:Db,owner:string,value:LiveEntryDrawing){
 if(!db.prepare("SELECT 1 FROM broker_connections WHERE id=? AND owner=? AND broker='projectx'").get(value.connectionId,owner))return false;
 const {connectionId,accountId,contractId,orderId,observedAt,side,quantity}=value,json=encodeChartObservation(value);
 db.prepare('INSERT OR IGNORE INTO projectx_entry_drawing_evidence(broker_connection_id,account_id,contract_id,order_id,observed_at,side,quantity,drawings_json) VALUES(?,?,?,?,?,?,?,?)').run(connectionId,accountId,contractId,orderId,observedAt,side,quantity,json);
 const row=db.prepare('SELECT observed_at,side,quantity,drawings_json FROM projectx_entry_drawing_evidence WHERE broker_connection_id=? AND account_id=? AND contract_id=? AND order_id=?').get(connectionId,accountId,contractId,orderId) as {observed_at:number;side:number;quantity:number;drawings_json:string}|undefined;
 return !!row&&row.observed_at===observedAt&&row.side===side&&row.quantity===quantity&&row.drawings_json===json;
}
type ScopedEntryRow={order_id:number;observed_at:number;side:number;quantity:number};
export function matchLiveEntryObservations<T extends ScopedEntryRow>(position:ReconstructedPosition,legs:ProjectXTradeLeg[],read:(orderId:number)=>T|undefined){

 // Only canonical completed position and complete physical-account legs.
 const ids=new Set(position.tradeIds),orders=new Set(legs.filter(l=>ids.has(l.id)&&l.accountId===position.accountId&&l.contractId===position.contractId).map(l=>l.orderId));
 const byOrder=new Map<number,ProjectXTradeLeg[]>();
 for(const l of legs){if(l.accountId!==position.accountId||l.contractId!==position.contractId||!orders.has(l.orderId))continue;const group=byOrder.get(l.orderId)??[];group.push(l);byOrder.set(l.orderId,group);}
 const matches:{row:T;tradeIds:number[]}[]=[];
 for(const [orderId,group] of byOrder){
  if(group.some(l=>!ids.has(l.id)||l.voided||l.profitAndLoss!==null||l.side!==(position.direction===1?0:1)))continue;
  const row=read(orderId);
  if(!row||group.some(l=>l.side!==row.side||Date.parse(l.creationTimestamp)<row.observed_at-5000)||group.reduce((n,l)=>n+l.size,0)>row.quantity)continue;
  matches.push({row,tradeIds:group.map(l=>l.id)});
 }
 return matches.sort((a,b)=>a.row.observed_at-b.row.observed_at||a.row.order_id-b.row.order_id);
}
type Stored=ScopedEntryRow&{drawings_json:string};
export function matchLiveEntryDrawings(db:Db,connectionId:string,position:ReconstructedPosition,legs:ProjectXTradeLeg[]){
 const read=db.prepare('SELECT order_id,observed_at,side,quantity,drawings_json FROM projectx_entry_drawing_evidence WHERE broker_connection_id=? AND account_id=? AND contract_id=? AND order_id=?');
 return matchLiveEntryObservations(position,legs,orderId=>read.get(connectionId,position.accountId,position.contractId,orderId) as Stored|undefined).map(({row,tradeIds})=>({orderId:row.order_id,observedAt:row.observed_at,tradeIds,...decodeChartObservation(row.drawings_json)}));
}
