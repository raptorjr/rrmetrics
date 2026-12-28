// Which monitored accounts a full account read asks TopstepX about.
//
// Every monitored account stays on the server's User stream. While that
// stream is healthy, a quiet account (flat, no working orders, no stream
// event lately, not selected on any device) keeps its last read result
// instead of being read again: the stream carries its changes, and the
// balances of all accounts are still read every time. Quiet accounts take
// turns so that each is read again within QUIET_SWEEP_MS, in case the
// stream ever misses an event. Owner decision 2026-12-28.
//
// Pure and in-memory: no provider calls. The caller decides whether the
// stream is healthy and supplies the previous rows.
export const QUIET_SWEEP_MS=300_000;
/** An account with a stream event within this time is read every time. */
export const ACTIVE_AFTER_EVENT_MS=600_000;
/** A device's selection counts this long after its last request. */
export const FOCUS_MS=30_000;
export type PlanRow={accountId:number;positions:unknown[]|null;orders:unknown[]|null;receivedAt:number|null;error:string|null;[key:string]:unknown};
type Seen=Map<number,number>;
export class AccountReadPlan{
 private events=new Map<string,Seen>();
 private focused=new Map<string,Seen>();
 constructor(private readonly now:()=>number=Date.now){}
 private mark(store:Map<string,Seen>,connection:string,accountId:number){
  if(!Number.isSafeInteger(accountId)||accountId<=0)return;
  let seen=store.get(connection);if(!seen){seen=new Map();store.set(connection,seen);}
  seen.set(accountId,this.now());
 }
 private within(store:Map<string,Seen>,connection:string,accountId:number,ms:number){
  const at=store.get(connection)?.get(accountId);
  return at!==undefined&&this.now()-at<=ms;
 }
 /** A stream event on this account. */
 event(connection:string,accountId:number){this.mark(this.events,connection,accountId);}
 /** A device has this account selected. Returns true when it was not already focused. */
 focus(connection:string,accountId:number){
  const fresh=!this.within(this.focused,connection,accountId,FOCUS_MS);
  this.mark(this.focused,connection,accountId);
  return fresh;
 }
 /** Read every time: selected, recently changed, or not flat and empty. */
 active(connection:string,accountId:number,rows:(PlanRow|undefined)[]){
  if(this.within(this.focused,connection,accountId,FOCUS_MS)||this.within(this.events,connection,accountId,ACTIVE_AFTER_EVENT_MS))return true;
  return rows.some(r=>!r||r.error!==null||!Array.isArray(r.positions)||!Array.isArray(r.orders)||r.positions.length>0||r.orders.length>0||typeof r.receivedAt!=='number'||!Number.isFinite(r.receivedAt));
 }
 /**
  * The previous rows to keep, by account, for one read. `previous` holds the
  * last read's rows, `projected` the same rows with the stream applied.
  * `intervalMs` is the expected time to the next read, so that enough quiet
  * accounts are read each time for every one to be read within the sweep.
  * Returns an empty map when the stream is not healthy: then all are read.
  */
 carry(connection:string,ids:number[],previous:PlanRow[],projected:PlanRow[],streamHealthy:boolean,intervalMs:number){
  const kept=new Map<number,PlanRow>();
  if(!streamHealthy)return kept;
  const now=this.now(),quiet:PlanRow[]=[];
  for(const id of ids){
   const row=previous.find(r=>r.accountId===id),view=projected.find(r=>r.accountId===id);
   if(this.active(connection,id,[row,view]))continue;
   // Never keep a result from the future or older than the sweep allows.
   if(!(row!.receivedAt!<=now&&now-row!.receivedAt!<QUIET_SWEEP_MS))continue;
   quiet.push(row!);
  }
  quiet.sort((a,b)=>a.receivedAt!-b.receivedAt!||a.accountId-b.accountId);
  const turns=Math.max(1,Math.ceil(QUIET_SWEEP_MS/Math.max(1000,intervalMs)));
  const due=quiet.length?Math.ceil(quiet.length/turns):0;
  for(const row of quiet.slice(due))kept.set(row.accountId,row);
  return kept;
 }
 /** Forget a connection, for example when it is removed. */
 clear(connection:string){this.events.delete(connection);this.focused.delete(connection);}
}
