// The user's own levels. RR does not know any broker's rules here, so nothing
// needs updating when a broker changes them or offers a new kind of account
// (owner decision, 2026-12-24). Pure rules, no I/O.
import type {Message,MonitorState} from './position-monitor-rules';
export const LEVEL_KINDS=['day-loss','day-profit','balance-below','balance-above'] as const;
export type Level={accountId:number;kind:typeof LEVEL_KINDS[number];amount:number};
// pnl: today's result after fees, open positions included. balance: the
// account balance with open positions. null means it cannot be calculated.
export type AccountValue={name:string;day:string;pnl:number|null;balance:number|null;readAt:number;open:boolean;reason?:string|null};
const SETTLE_MS=2000,UNKNOWN_MS=180000,HOUR=3600000;
export const levelKey=(l:Level)=>l.accountId+':'+l.kind+':'+l.amount;
export const usd=(n:number)=>(n<0?'-':'')+'$'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(n)?0:2,maximumFractionDigits:2});
export function validLevels(value:unknown):Level[]|null{
 if(!Array.isArray(value)||value.length>100)return null;
 const seen=new Set<string>(),result:Level[]=[];
 for(const v of value){
  if(!v||typeof v!=='object'||Object.keys(v).sort().join()!=='accountId,amount,kind')return null;
  const l=v as Level;
  if(!Number.isSafeInteger(l.accountId)||l.accountId<=0||!LEVEL_KINDS.includes(l.kind)||typeof l.amount!=='number'||!Number.isFinite(l.amount)||Math.abs(l.amount)>1e9||l.kind.startsWith('day-')&&l.amount<=0||seen.has(levelKey(l)))return null;
  seen.add(levelKey(l));result.push({accountId:l.accountId,kind:l.kind,amount:l.amount});
 }
 return result;
}
const measured=(l:Level,v:AccountValue)=>l.kind.startsWith('day-')?v.pnl:v.balance;
const reached=(l:Level,n:number)=>l.kind==='day-loss'?n<=-l.amount:l.kind==='day-profit'||l.kind==='balance-above'?n>=l.amount:n<=l.amount;
const title=(l:Level)=>l.kind==='day-loss'?"Today's loss reached "+usd(l.amount):l.kind==='day-profit'?"Today's profit reached "+usd(l.amount):l.kind==='balance-below'?'Balance fell to '+usd(l.amount):'Balance rose to '+usd(l.amount);
// One message per level and trading day.
export function evaluateLevels(prior:MonitorState,levels:Level[],values:Record<string,AccountValue>,now:number):{state:MonitorState;messages:Message[];check:boolean}{
 const state:MonitorState={...prior,levels:{},levelBlind:{}},messages:Message[]=[];let check=false;
 for(const l of levels){
  const key=levelKey(l),old=prior.levels?.[key]??{since:null,day:null},v=values[l.accountId];
  const next=state.levels![key]={...old};
  if(!v)continue;
  const n=measured(l,v);
  if(old.day===v.day||n===null)continue;
  if(!reached(l,n)){next.since=null;continue;}
  next.since??=now;
  // A trade can be reported just before the position that it closed; the same
  // loss would then count twice. An account read after this moment settles it.
  if(v.readAt<next.since+SETTLE_MS){check=true;continue;}
  next.since=null;next.day=v.day;
  messages.push({key:'level:'+key+':'+v.day,title:title(l)+' · '+v.name,body:(l.kind.startsWith('day-')?'Today: ':'Balance: ')+usd(Math.round(n*100)/100)+(v.open?', open positions included.':'. No open positions.'),expiresAt:now+HOUR});
 }
 // A level nobody can check is a warning the user counts on in vain.
 for(const [id,v] of Object.entries(values)){
  if(!v.open||!levels.some(l=>String(l.accountId)===id&&measured(l,v)===null))continue;
  const b=state.levelBlind![id]={...(prior.levelBlind?.[id]??{since:now,sent:false})};
  if(!b.sent&&now-b.since>=UNKNOWN_MS){b.sent=true;messages.push({key:'level-unknown:'+id+':'+now,title:'Cannot check your levels · '+v.name,body:(v.reason??'The result cannot be calculated now.')+' Follow this account yourself until RR shows the amounts again.',expiresAt:now+HOUR});}
 }
 return {state,messages,check};
}
