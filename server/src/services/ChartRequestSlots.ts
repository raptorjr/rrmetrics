// Per-connection admission for interactive chart requests. Previously only
// one chart request per connection could run and any other got an immediate
// 429 "busy", so a multi-market layout loaded its charts one by one with
// 1.5 s client retries. Now up to `shared` ordinary requests (candle loads)
// run together, and a request that finds no free slot waits briefly in line.
// Exclusive work (catalogue refresh, diagnostics probe, background archive
// step) still runs alone. Provider quota is still enforced separately by
// LiveChartRequestBudget for every History/retrieveBars call.
export const CHART_SHARED_SLOTS=2;
export const CHART_SLOT_WAIT_MS=3000;
type State={shared:number;exclusive:boolean};
type Waiter={id:string;exclusive:boolean;grant:()=>void};
export class ChartRequestSlots{
 private states=new Map<string,State>();
 private waiters:Waiter[]=[];
 constructor(private readonly shared=CHART_SHARED_SLOTS){}
 private state(id:string){return this.states.get(id)??{shared:0,exclusive:false};}
 private fits(id:string,exclusive:boolean){const s=this.state(id);return !s.exclusive&&(exclusive?s.shared===0:s.shared<this.shared);}
 private take(id:string,exclusive:boolean){const s=this.state(id);if(exclusive)s.exclusive=true;else s.shared++;this.states.set(id,s);}
 /** Any request (shared or exclusive) is running for this connection. */
 busy(id:string){const s=this.states.get(id);return !!s&&(s.exclusive||s.shared>0);}
 tryAcquire(id:string,exclusive:boolean){
  // Do not overtake requests already waiting for this connection.
  if(this.waiters.some(w=>w.id===id)||!this.fits(id,exclusive))return false;
  this.take(id,exclusive);return true;
 }
 /** Waits up to timeoutMs for a slot. Resolves false on timeout or abort. */
 acquire(id:string,exclusive:boolean,timeoutMs=CHART_SLOT_WAIT_MS,signal?:AbortSignal):Promise<boolean>{
  if(signal?.aborted)return Promise.resolve(false);
  if(this.tryAcquire(id,exclusive))return Promise.resolve(true);
  if(this.waiters.length>=64)return Promise.resolve(false);
  return new Promise(resolve=>{
   const done=(granted:boolean)=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);this.waiters=this.waiters.filter(w=>w!==waiter);resolve(granted);};
   const waiter:Waiter={id,exclusive,grant:()=>done(true)};
   const abort=()=>{done(false);this.drain(id);};
   const timer=setTimeout(abort,timeoutMs);
   signal?.addEventListener('abort',abort,{once:true});
   this.waiters.push(waiter);
  });
 }
 release(id:string,exclusive:boolean){
  const s=this.states.get(id);if(!s)return;
  if(exclusive)s.exclusive=false;else s.shared=Math.max(0,s.shared-1);
  if(!s.exclusive&&s.shared===0)this.states.delete(id);
  this.drain(id);
 }
 // Grant waiting requests in arrival order while they fit.
 private drain(id:string){
  for(const w of this.waiters.filter(w=>w.id===id)){
   if(!this.fits(id,w.exclusive))break;
   this.take(id,w.exclusive);w.grant();
  }
 }
}
