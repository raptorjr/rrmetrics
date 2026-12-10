import {createHash} from 'node:crypto';
import {reconstructProjectXPositions,type ProjectXTradeLeg} from './ProjectXReconstruction';
export const MANAGEMENT_MAX_AGE=30000;
type ProviderPosition={id:number;contractId:string;side:string;size:number;averagePrice:number};
type Snapshot={accountId:number;receivedAt:number|null;error:string|null;positions:ProviderPosition[]|null};
type History={accountId:number;startAt:number;endAt:number;receivedAt:number|null;trades:ProjectXTradeLeg[]|null;error:string|null;truncated:boolean};
export type ManagementAnchor={key:string;accountId:number;contractId:string;providerPositionId:number;positionKey:string;quantity:number;averagePrice:number;historyAt:number;tradeIds:number[];prefixFingerprint:string};
export function managementPrefixFingerprint(legs:ProjectXTradeLeg[]){
 return createHash('sha256').update(JSON.stringify(legs.map(l=>[l.id,l.orderId,l.fillId,l.accountId,l.contractId,Date.parse(l.creationTimestamp),l.side,l.size,l.price,l.profitAndLoss===null,l.voided]))).digest('hex');
}
export function validManagementAnchor(a:ManagementAnchor,snapshot:Snapshot|undefined,now:number){
 if(!snapshot||snapshot.accountId!==a.accountId||snapshot.error||snapshot.receivedAt===null||snapshot.receivedAt>now||now-snapshot.receivedAt>MANAGEMENT_MAX_AGE||a.historyAt>now||now-a.historyAt>MANAGEMENT_MAX_AGE)return false;
 const positions=snapshot.positions?.filter(p=>p.contractId===a.contractId)??[];
 return positions.length===1&&positions[0].id===a.providerPositionId&&positions[0].side===(a.quantity>0?'Long':'Short')&&positions[0].size===Math.abs(a.quantity)&&positions[0].averagePrice===a.averagePrice;
}
export function buildManagementAnchors(history:History|null,snapshots:Snapshot[],eligible:number[],now:number):ManagementAnchor[]{
 if(!history||!eligible.includes(history.accountId)||history.error||history.truncated||!history.trades||history.receivedAt===null||now-history.endAt>MANAGEMENT_MAX_AGE||history.endAt>now||history.receivedAt<history.endAt)return [];
 const snapshot=snapshots.find(s=>s.accountId===history.accountId);
 if(!snapshot||snapshot.receivedAt===null||snapshot.receivedAt>history.endAt)return [];
 const legs=history.trades;
 if(legs.some(l=>l.accountId!==history.accountId||!Number.isFinite(Date.parse(l.creationTimestamp))||Date.parse(l.creationTimestamp)<history.startAt||Date.parse(l.creationTimestamp)>history.endAt)||new Set(legs.map(l=>l.id)).size!==legs.length)return [];
 const reconstructed=reconstructProjectXPositions(legs),byId=new Map(legs.map(l=>[l.id,l]));
 return reconstructed.openPositions.flatMap(p=>{
  const observed=snapshot.positions?.filter(r=>r.contractId===p.contractId)??[];
  if(observed.length!==1||p.tradeIds.length>2000)return [];
  const prefix=p.tradeIds.map(id=>byId.get(id)!);
  if(prefix.some(l=>!l||l.voided||Date.parse(l.creationTimestamp)>snapshot.receivedAt!))return [];
  const a={accountId:p.accountId,contractId:p.contractId,providerPositionId:observed[0].id,positionKey:p.positionKey,quantity:p.quantity,averagePrice:observed[0].averagePrice,historyAt:history.endAt,tradeIds:p.tradeIds,prefixFingerprint:managementPrefixFingerprint(prefix)};
  const anchor={...a,key:createHash('sha256').update(JSON.stringify(a)).digest('hex')};
  return validManagementAnchor(anchor,snapshot,now)?[anchor]:[];
 });
}
export function refreshManagementAnchors(previous:ManagementAnchor[],history:History|null,snapshots:Snapshot[],eligible:number[],now:number){
 const fresh=buildManagementAnchors(history,snapshots,eligible,now);
 return [...previous.filter(a=>a.accountId!==history?.accountId&&eligible.includes(a.accountId)&&validManagementAnchor(a,snapshots.find(s=>s.accountId===a.accountId),now)),...fresh];
}
export function publicManagementAnchor(a:ManagementAnchor){
 const {tradeIds:_tradeIds,prefixFingerprint:_prefixFingerprint,...visible}=a;return visible;
}
