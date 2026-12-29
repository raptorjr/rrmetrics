// What TopstepX reports about each account, on request (docs/LIVE-COMBINE-XFA.md
// step 1). Read-only: two read routes, no order function, no login, nothing
// stored, and the answer never grants permission to trade.
import {foregroundProjectXFetch,ProjectXBudgetError} from './ProjectXRequestBudget';
import {MirrorError,providerRetryDelay} from './ProjectXAccountMirror';
import {suggestAccountType,type AccountType} from './ProjectXJournalAccounts';
const BASE='https://api.topstepx.com/api/';
type Row=Record<string,unknown>;
type Flag=boolean|null;
/** `complete`: the full order read worked. `refused`: TopstepX answered with an error. */
export type OrderRead='complete'|'refused'|'unclear'|'skipped';
export type AccountCheck={id:number;name:string;type:AccountType;typeSaved:boolean;simulated:Flag;canTrade:Flag;visible:Flag;orderRead:OrderRead;orders:number|null;errorCode:number|null};
/** Order reads per check, so a long account list cannot use up the shared request budget. */
export const MAX_ORDER_READS=10;
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
// Absent or not a boolean is reported as such, never read as yes or no.
const flag=(v:unknown):Flag=>typeof v==='boolean'?v:null;
const TYPE_ORDER:Record<AccountType,number>={xfa:0,evaluation:1,other:2,live_funded:3};
export async function checkProjectXAccounts(token:string,types:Record<string,{type:AccountType}|undefined>,signal:AbortSignal,fetcher:typeof fetch=foregroundProjectXFetch):Promise<AccountCheck[]>{
 const read=async(route:'Account/search'|'Order/v2/query',body:Row):Promise<Row>=>{
  const response=await fetcher(BASE+route,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',accept:'text/plain'},body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(10_000)]),redirect:'error'});
  if(response.status===401)throw new MirrorError(401,'Stored journal session rejected.',route,undefined,401);
  if(response.status===429)throw new MirrorError(429,'Provider rate limit reached.',route,providerRetryDelay(response.headers.get('Retry-After')));
  if(!response.ok)throw new MirrorError(502,'Provider answer unavailable.',route,undefined,response.status===403?403:undefined);
  const result:unknown=await response.json();
  if(!object(result))throw new MirrorError(502,'Invalid provider answer.',route);
  return result;
 };
 const list=await read('Account/search',{onlyActiveAccounts:true});
 if(list.success!==true||list.errorCode!==0||!Array.isArray(list.accounts)||list.accounts.length>200)throw new MirrorError(502,'Invalid provider answer.','Account/search');
 const checks:AccountCheck[]=[];
 for(const a of list.accounts as unknown[]){
  if(!object(a)||!validId(a.id)||typeof a.name!=='string'||!a.name.trim()||a.name.length>200||checks.some(c=>c.id===a.id))throw new MirrorError(502,'Invalid provider answer.','Account/search');
  const saved=types[String(a.id)]?.type;
  checks.push({id:a.id,name:a.name,type:saved??suggestAccountType(a.name),typeSaved:!!saved,simulated:flag(a.simulated),canTrade:flag(a.canTrade),visible:flag(a.isVisible),orderRead:'skipped',orders:null,errorCode:null});
 }
 checks.sort((a,b)=>TYPE_ORDER[a.type]-TYPE_ORDER[b.type]||a.id-b.id);
 for(const c of checks.slice(0,MAX_ORDER_READS)){
  try{
   const r=await read('Order/v2/query',{filter:{accountId:c.id,statuses:[1,6,7,8]},pageSize:500,pageOffset:0,includeTotalCount:true});
   if(r.success!==true){c.orderRead='refused';c.errorCode=typeof r.errorCode==='number'?r.errorCode:null;}
   // The same proof of completeness the account mirror asks for.
   else if(r.errorCode===0&&Array.isArray(r.orders)&&r.totalCount===r.orders.length&&(r.orders as unknown[]).every(o=>object(o)&&o.accountId===c.id)){c.orderRead='complete';c.orders=r.orders.length;}
   else c.orderRead='unclear';
  }catch(e){
   if(e instanceof ProjectXBudgetError||e instanceof MirrorError&&(e.status===401||e.status===429))throw e;
   c.orderRead=e instanceof MirrorError&&e.providerStatus===403?'refused':'unclear';
  }
 }
 return checks;
}
