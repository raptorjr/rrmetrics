import {randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
import {armLevel,evaluateLevel,type AlertMarket,type LevelRule,type LevelState,type LevelTrade} from './level-alert-engine';

// Internal persistence and evaluation only. The future authenticated API must
// resolve sourceId and contractId against the owner's authorized market source.
// Use one process-owned instance; never persist a price baseline across restart.
type Definition=LevelRule & {name:string};
type AlertRow={id:string;owner:string;name:string;provider:string;source_id:string;contract_id:string;direction:LevelRule['direction'];level:number;generation:number;status:'armed'|'triggered'|'paused';created_at:number};
export type AlertEvent={id:string;alert_id:string;generation:number;name:string;provider:string;source_id:string;contract_id:string;direction:LevelRule['direction'];level:number;price:number;trade_ms:number;recorded_at:number};
const validText=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const marketValid=(m:AlertMarket)=>!!m&&validText(m.provider,64)&&validText(m.sourceId,128)&&validText(m.contractId,128);
const sameMarket=(m:AlertMarket,n:AlertMarket)=>m.provider===n.provider&&m.sourceId===n.sourceId&&m.contractId===n.contractId;
const valid=(d:Definition)=>!!d&&marketValid(d.market)&&validText(d.name,80)&&['above','below'].includes(d.direction)&&Number.isFinite(d.level);
const rule=(r:AlertRow):LevelRule=>({market:{provider:r.provider,sourceId:r.source_id,contractId:r.contract_id},direction:r.direction,level:r.level});

export class LevelAlertStore{
 private baselines=new Map<string,{generation:number;state:LevelState;owner:string;market:AlertMarket}>();
 constructor(private db:Db){
  db.exec(`CREATE TABLE IF NOT EXISTS rr_level_alerts(
   id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
   name TEXT NOT NULL,provider TEXT NOT NULL,source_id TEXT NOT NULL,contract_id TEXT NOT NULL,
   direction TEXT NOT NULL CHECK(direction IN ('above','below')),level REAL NOT NULL,
   generation INTEGER NOT NULL DEFAULT 1,status TEXT NOT NULL CHECK(status IN ('armed','triggered','paused')),
   created_at INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS rr_level_alert_market ON rr_level_alerts(owner,provider,source_id,contract_id,status);
   CREATE TABLE IF NOT EXISTS rr_level_alert_events(
    id TEXT PRIMARY KEY,alert_id TEXT NOT NULL REFERENCES rr_level_alerts(id) ON DELETE CASCADE,
    generation INTEGER NOT NULL,name TEXT NOT NULL,provider TEXT NOT NULL,source_id TEXT NOT NULL,contract_id TEXT NOT NULL,
    direction TEXT NOT NULL,level REAL NOT NULL,price REAL NOT NULL,trade_ms INTEGER NOT NULL,recorded_at INTEGER NOT NULL,
    UNIQUE(alert_id,generation));`);
 }
 list(owner:string):AlertRow[]{return this.db.prepare('SELECT * FROM rr_level_alerts WHERE owner=? ORDER BY created_at,id').all(owner) as AlertRow[];}
 events(owner:string,id:string):AlertEvent[]{
  return this.db.prepare('SELECT e.* FROM rr_level_alert_events e JOIN rr_level_alerts a ON a.id=e.alert_id WHERE a.owner=? AND a.id=? ORDER BY e.generation DESC LIMIT 100').all(owner,id) as AlertEvent[];
 }
 create(owner:string,d:Definition,now=Date.now()):string|null{
  if(!valid(d))return null;
  return this.db.transaction(()=>{
   if(this.list(owner).length>=100)return null;
   const id=randomUUID();
   this.db.prepare("INSERT INTO rr_level_alerts(id,owner,name,provider,source_id,contract_id,direction,level,status,created_at) VALUES (?,?,?,?,?,?,?,?,'armed',?)").run(id,owner,d.name,d.market.provider,d.market.sourceId,d.market.contractId,d.direction,d.level,now);
   return id;
  })();
 }
 // Edits pause the rule until explicitly armed, so a changed rule cannot
 // trigger using evidence from its earlier definition.
 edit(owner:string,id:string,d:Definition):boolean{
  if(!valid(d))return false;
  const ok=this.db.prepare("UPDATE rr_level_alerts SET name=?,provider=?,source_id=?,contract_id=?,direction=?,level=?,generation=generation+1,status='paused' WHERE owner=? AND id=?").run(d.name,d.market.provider,d.market.sourceId,d.market.contractId,d.direction,d.level,owner,id).changes===1;
  if(ok)this.baselines.delete(id);
  return ok;
 }
 setArmed(owner:string,id:string,armed:boolean):boolean{
  // Repeated arm of an already armed rule is idempotent; no baseline reset.
  const status=armed?'armed':'paused';
  const changed=this.db.prepare('UPDATE rr_level_alerts SET status=?,generation=generation+1 WHERE owner=? AND id=? AND status<>?').run(status,owner,id,status).changes===1;
  if(changed)this.baselines.delete(id);
  return changed||!!this.db.prepare('SELECT 1 FROM rr_level_alerts WHERE owner=? AND id=? AND status=?').get(owner,id,status);
 }
 remove(owner:string,id:string):boolean{
  const ok=this.db.prepare('DELETE FROM rr_level_alerts WHERE owner=? AND id=?').run(owner,id).changes===1;
  if(ok)this.baselines.delete(id);
  return ok;
 }
 breakContinuity(owner:string,market?:AlertMarket):void{
  for(const [id,b] of this.baselines)if(b.owner===owner&&(!market||sameMarket(b.market,market)))this.baselines.delete(id);
 }
 // The caller provides an ordered validated batch from one exact market.
 // No per-tick writes: persist only a crossing and its one-shot state atomically.
 // If a DB write fails, discard affected baselines rather than bridge a gap.
 recordTrades(owner:string,market:AlertMarket,trades:readonly LevelTrade[],now=Date.now(),onCrossing?:(event:AlertEvent)=>void):AlertEvent[]{
  if(!marketValid(market)||trades.length>10000||trades.some(t=>!sameMarket(market,t.market))){
   this.breakContinuity(owner,market);return [];
  }
  if(!trades.length)return [];
  const updates=new Map<string,{generation:number;state:LevelState;owner:string;market:AlertMarket}>();
  const fired:AlertEvent[]=[];
  try{
   this.db.transaction(()=>{
    const rows=this.db.prepare("SELECT * FROM rr_level_alerts WHERE owner=? AND provider=? AND source_id=? AND contract_id=? AND status='armed'").all(owner,market.provider,market.sourceId,market.contractId) as AlertRow[];
    for(const r of rows){
     const previous=this.baselines.get(r.id);
     let state=previous?.generation===r.generation?previous.state:armLevel();
     for(const t of trades){
      const result=evaluateLevel(rule(r),state,t);state=result.state;
      if(!result.crossed)continue;
      const event:AlertEvent={id:randomUUID(),alert_id:r.id,generation:r.generation,name:r.name,provider:r.provider,source_id:r.source_id,contract_id:r.contract_id,direction:r.direction,level:r.level,price:t.price,trade_ms:t.ms,recorded_at:now};
      const changed=this.db.prepare("UPDATE rr_level_alerts SET status='triggered' WHERE id=? AND owner=? AND generation=? AND status='armed'").run(r.id,owner,r.generation).changes;
      if(changed!==1)throw Error('Alert changed during evaluation');
      this.db.prepare('INSERT INTO rr_level_alert_events(id,alert_id,generation,name,provider,source_id,contract_id,direction,level,price,trade_ms,recorded_at) VALUES (@id,@alert_id,@generation,@name,@provider,@source_id,@contract_id,@direction,@level,@price,@trade_ms,@recorded_at)').run(event);
      onCrossing?.(event);
      fired.push(event);break;
     }
     updates.set(r.id,{generation:r.generation,state,owner,market});
    }
   })();
  }catch(error){this.breakContinuity(owner,market);throw error;}
  for(const [id,b] of updates){if(b.state.triggered)this.baselines.delete(id);else this.baselines.set(id,b);}
  return fired;
 }
}
