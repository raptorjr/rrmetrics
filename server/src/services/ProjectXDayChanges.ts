import {createRequire} from 'node:module';
import type {Db} from '../db/connection';
import {projectXSymbol} from './ProjectXSymbols';
import type {AdapterEvent} from './shared-market-hub';
type Timing={marketOpen:boolean;exchangeNextAt:number}|null;
const {regularSessionTiming}=createRequire(import.meta.url)('../../../client/utils/liveTradingCalendar.js') as {regularSessionTiming:(root:string,at:number)=>Timing};
export type DayChange={contractId:string;previousClose:number;referenceMs:number;price:number;priceMs:number};
type Reading={ms:number;value:number};
type State={from:number;until:number;reference:Reading|null;price:Reading|null;dirty:boolean};
export const DAY_CHANGE_SAVE_MS=30000;
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
// The provider's previous close and last price of each contract's newest
// session, so the daily change can stay on screen while the exchange is
// closed: no chart is connected then. Display only, never an order price.
// Quotes sent after the close are ignored; they may carry another reference.
export class ProjectXDayChanges{
 private states=new Map<string,Map<string,State>>();
 private timer:ReturnType<typeof setTimeout>|null=null;
 constructor(private db:Db,private now=Date.now,private saveMs=DAY_CHANGE_SAVE_MS){}
 private session(states:Map<string,State>,contractId:string,ms:number):State|null{
  const prior=states.get(contractId);
  if(prior&&ms>=prior.from&&ms<prior.until)return prior;
  if(prior&&ms<prior.from)return null;
  const root=/^CON\.F\.US\.([A-Z0-9]+)\./.exec(contractId)?.[1];
  const timing=root?regularSessionTiming(projectXSymbol(root),ms):null;
  if(!timing?.marketOpen)return null;
  const next:State={from:ms,until:timing.exchangeNextAt,reference:null,price:null,dirty:false};
  states.set(contractId,next);return next;
 }
 observe(sourceId:string,event:AdapterEvent){
  if(event.kind!=='data')return;
  let states=this.states.get(sourceId);
  if(!states)this.states.set(sourceId,states=new Map());
  const latest=this.now()+1000;
  const read=(ms:number,price:number,previousClose?:number)=>{
   if(!Number.isSafeInteger(ms)||ms>latest||!positive(price))return;
   const state=this.session(states!,event.contractId,ms);if(!state)return;
   if(!state.price||ms>=state.price.ms){state.price={ms,value:price};state.dirty=true;}
   if(positive(previousClose)&&(!state.reference||ms>=state.reference.ms)){state.reference={ms,value:previousClose};state.dirty=true;}
   if(state.dirty&&state.reference)this.schedule();
  };
  for(const t of event.trades)read(t.ms,t.price);
  for(const q of [event.referenceQuote,event.quote])if(q)read(q.ms,q.price,q.previousClose);
 }
 private schedule(){
  if(this.timer)return;
  this.timer=setTimeout(()=>{this.timer=null;try{this.save();}catch{/* display only: prices must keep flowing */}},this.saveMs);
  this.timer.unref?.();
 }
 save(){
  const write=this.db.prepare(`INSERT INTO projectx_day_changes(broker_connection_id,contract_id,previous_close,reference_ms,price,price_ms)
   SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM broker_connections WHERE id=?)
   ON CONFLICT(broker_connection_id,contract_id) DO UPDATE SET previous_close=excluded.previous_close,reference_ms=excluded.reference_ms,price=excluded.price,price_ms=excluded.price_ms
   WHERE excluded.price_ms>=price_ms`);
  for(const [sourceId,states] of this.states)for(const [contractId,s] of states){
   if(!s.dirty||!s.reference||!s.price)continue;
   write.run(sourceId,contractId,s.reference.value,s.reference.ms,s.price.value,s.price.ms,sourceId);s.dirty=false;
  }
 }
 read(sourceId:string):DayChange[]{
  this.save();
  return this.db.prepare(`SELECT contract_id AS contractId,previous_close AS previousClose,reference_ms AS referenceMs,price,price_ms AS priceMs
   FROM projectx_day_changes WHERE broker_connection_id=? ORDER BY price_ms DESC LIMIT 200`).all(sourceId) as DayChange[];
 }
 close(){if(this.timer)clearTimeout(this.timer);this.timer=null;try{this.save();}catch{/* closing database */}}
}
