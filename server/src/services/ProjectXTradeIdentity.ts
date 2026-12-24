import type {ProjectXTradeLeg} from './ProjectXReconstruction';
import {projectXSymbol} from './ProjectXSymbols';
const id=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function normalizeProjectXTradeLeg(x:unknown,allowed:ReadonlySet<number>):ProjectXTradeLeg|null{
 if(!object(x))return null;
 if(!id(x.id)||!id(x.accountId)||!allowed.has(x.accountId)||!id(x.orderId)||!id(x.size)||typeof x.contractId!=='string'||!x.contractId.trim()||x.contractId.length>128||typeof x.creationTimestamp!=='string'||!Number.isFinite(Date.parse(x.creationTimestamp))||!finite(x.price)||(x.side!==0&&x.side!==1)||typeof x.voided!=='boolean'||(x.fillId!=null&&!id(x.fillId)))return null;
 for(const k of ['profitAndLoss','fees','commissions'])if(x[k]!=null&&!finite(x[k]))return null;
 return {id:x.id,accountId:x.accountId,contractId:x.contractId,creationTimestamp:x.creationTimestamp,price:x.price,profitAndLoss:(x.profitAndLoss??null) as number|null,fees:(x.fees??null) as number|null,commissions:(x.commissions??null) as number|null,side:x.side,size:x.size,voided:x.voided,orderId:x.orderId,fillId:(x.fillId??null) as number|null};
}
// Journal ticker for a futures contract ID: CON.F.US.MGC.G27 -> MGC, and
// CON.F.US.EP.H27 -> ES (see ProjectXSymbols). No Contract/searchById needed. Stream imports require
// the strict shape; REST sync falls back to the ID's root segment, then the ID.
const CONTRACT_ROOT=/^CON\.F\.US\.([A-Z0-9]+)\.[A-Z][0-9]+$/;
export function projectXContractRoot(contractId:string):string|null{const root=CONTRACT_ROOT.exec(contractId)?.[1];return root?projectXSymbol(root):null;}
export function projectXContractTicker(contractId:string):string{return projectXContractRoot(contractId)??(contractId.split('.')[3]||contractId);}
