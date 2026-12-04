import type {ProjectXTradeLeg} from './ProjectXReconstruction';
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function normalizeProjectXTradeLeg(x:unknown,allowed:ReadonlySet<number>):ProjectXTradeLeg|null{
 if(!object(x))return null;
 if(!id(x.id)||!id(x.accountId)||!allowed.has(x.accountId)||!id(x.orderId)||!id(x.size)||typeof x.contractId!=='string'||!x.contractId.trim()||x.contractId.length>128||typeof x.creationTimestamp!=='string'||!Number.isFinite(Date.parse(x.creationTimestamp))||!finite(x.price)||(x.side!==0&&x.side!==1)||typeof x.voided!=='boolean'||(x.fillId!=null&&!id(x.fillId)))return null;
 for(const k of ['profitAndLoss','fees','commissions'])if(x[k]!=null&&!finite(x[k]))return null;
 return {id:x.id,accountId:x.accountId,contractId:x.contractId,creationTimestamp:x.creationTimestamp,price:x.price,profitAndLoss:(x.profitAndLoss??null) as number|null,fees:(x.fees??null) as number|null,commissions:(x.commissions??null) as number|null,side:x.side,size:x.size,voided:x.voided,orderId:x.orderId,fillId:(x.fillId??null) as number|null};
}
