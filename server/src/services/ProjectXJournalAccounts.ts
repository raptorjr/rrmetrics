import type {Db} from '../db/connection';
// Which TopstepX accounts the journal follows, and from when. Only decisions
// and local reads: no provider calls, and nothing here deletes a trade.
export const ACCOUNT_TYPES=['evaluation','xfa','live_funded','other'] as const;
export type AccountType=typeof ACCOUNT_TYPES[number];
// historyPending: chosen, but its older trades have not been fetched yet.
// firstSeenAt: an account that appeared after setup.
export type AccountSetting={type:AccountType;displayName:string;currencyCode?:string;accountName?:string;historyPending?:boolean;firstSeenAt?:string};
export type AccountSettings=Record<string,AccountSetting>;
export type ProviderAccount={id:number;name:string;balance?:number};
const DAY=86400000,NEW_FOR=14*DAY;
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
export function suggestAccountType(name:string):AccountType{
 if(/^prac/i.test(name))return 'other';
 if(/express|^xfa/i.test(name))return 'xfa';
 if(/^live|funded/i.test(name))return 'live_funded';
 return /\d+K|TC|EV/i.test(name)?'evaluation':'other';
}
type Choice={accounts:{id:number;type:AccountType}[]};
// null: not a valid choice. Every newly ticked account fetches its history,
// also one that was ticked before: trades made in between are missing.
export function chooseJournalAccounts(prior:{selected:number[];settings:AccountSettings;setupCompleted:boolean},choice:unknown,known:ProviderAccount[]):{selected:number[];settings:AccountSettings}|null{
 const list=(choice as Choice|null)?.accounts;
 if(!Array.isArray(list)||!list.length||list.length>200||list.some(a=>!a||!validId(a.id)||!ACCOUNT_TYPES.includes(a.type))||new Set(list.map(a=>a.id)).size!==list.length)return null;
 const names=new Map(known.map(a=>[a.id,a.name]));
 if(list.some(a=>!names.has(a.id)&&!prior.settings[a.id]&&!prior.selected.includes(a.id)))return null;
 const settings:AccountSettings=structuredClone(prior.settings);
 for(const a of list){
  const old=settings[a.id],added=!prior.setupCompleted||!prior.selected.includes(a.id);
  const accountName=names.get(a.id)??old?.accountName;
  settings[a.id]={...(old??{currencyCode:'USD',displayName:''}),type:a.type,...(accountName?{accountName}:{}),...(added?{historyPending:true}:{})};
 }
 return {selected:list.map(a=>a.id),settings};
}
// Normal checks overlap 24 hours for late fills. After a longer pause they go
// back to the last successful import instead, so nothing in between is missed.
export function historyPlan(accounts:number[],settings:AccountSettings,lastSyncTime:string|null,full:boolean,now=Date.now()){
 const last=Date.parse(lastSyncTime??''),complete=new Set(accounts.filter(id=>full||!Number.isFinite(last)||settings[id]?.historyPending===true));
 const recent=new Date(Math.min(now,Number.isFinite(last)?last:now)-DAY).toISOString();
 return {complete,start:(id:number)=>complete.has(id)?'2020-01-01T00:00:00Z':recent,recent};
}
// Names, and when an account was first seen. Read again at write time by the
// caller; an account the provider no longer returns keeps what is known.
export function rememberAccounts(settings:AccountSettings,accounts:ProviderAccount[],setupCompleted:boolean,now=Date.now()):AccountSettings{
 const next={...settings};
 for(const a of accounts)next[a.id]={...(next[a.id]??{type:suggestAccountType(a.name),displayName:'',currencyCode:'USD',...(setupCompleted?{firstSeenAt:new Date(now).toISOString()}:{})}),accountName:a.name};
 return next;
}
export function historyFetched(settings:AccountSettings,ids:Iterable<number>):AccountSettings{
 const next={...settings};
 for(const id of ids)if(next[id]?.historyPending){const {historyPending:_done,...rest}=next[id];next[id]=rest;}
 return next;
}
export function journalAccountNames(settings:AccountSettings,accounts:ProviderAccount[]):Map<number,string>{
 const names=new Map<number,string>();
 for(const [id,s] of Object.entries(settings))if(s?.accountName)names.set(Number(id),s.accountName);
 for(const a of accounts)names.set(a.id,a.name);
 for(const [id,s] of Object.entries(settings))if(s?.displayName?.trim())names.set(Number(id),s.displayName.trim());
 return names;
}
export type JournalAccount={id:number;name:string;providerName:string;type:AccountType;balance:number|null;selected:boolean;trades:number;active:boolean|null;isNew:boolean;importing:boolean};
// `provider` is null when TopstepX could not be read: then nothing is called
// inactive.
export function listJournalAccounts(db:Db,owner:string,source:string,row:{selected:number[];settings:AccountSettings;setupCompleted:boolean},provider:ProviderAccount[]|null,now=Date.now()):JournalAccount[]{
 const counts=new Map<number,number>(),prefix='px:'+source+':px:';
 for(const key of db.prepare("SELECT projectx_trade_id FROM trades WHERE user_id=? AND broker_connection_id=? AND projectx_source='projectx' AND projectx_trade_id IS NOT NULL").pluck().all(owner,source) as string[]){
  if(!key.startsWith(prefix))continue;const id=Number(key.slice(prefix.length).split(':')[0]);counts.set(id,(counts.get(id)??0)+1);
 }
 const active=new Map((provider??[]).map(a=>[a.id,a]));
 const ids=new Set([...active.keys(),...row.selected,...counts.keys(),...(provider?[]:Object.keys(row.settings).map(Number))]);
 return [...ids].filter(validId).map(id=>{
  const a=active.get(id),s=row.settings[id],selected=row.selected.includes(id),trades=counts.get(id)??0,providerName=a?.name??s?.accountName??'Account '+id;
  // Until an account is used, a stored "other" is only a default.
  const type=s&&(selected||trades||s.type!=='other')?s.type:suggestAccountType(providerName);
  const seen=Date.parse(s?.firstSeenAt??'');
  return {id,name:s?.displayName?.trim()||providerName,providerName,type,balance:typeof a?.balance==='number'?a.balance:null,selected,trades,active:provider?!!a:null,
   isNew:row.setupCompleted&&!selected&&!trades&&!!a&&(!s||Number.isFinite(seen)&&now-seen<NEW_FOR),importing:selected&&s?.historyPending===true};
 }).sort((a,b)=>Number(b.selected)-Number(a.selected)||Number(b.isNew)-Number(a.isNew)||Number(b.active!==false)-Number(a.active!==false)||a.providerName.localeCompare(b.providerName));
}
export const lastJournalTrade=(db:Db,owner:string,source:string)=>(db.prepare("SELECT MAX(exit_time) FROM trades WHERE user_id=? AND broker_connection_id=? AND projectx_source='projectx'").pluck().get(owner,source) as string|null)??null;
