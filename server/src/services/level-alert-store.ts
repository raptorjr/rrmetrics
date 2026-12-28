import {randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
import {armLevel,evaluateLevel,type AlertMarket,type LevelRule,type LevelState,type LevelTrade} from './level-alert-engine';
import {closeFrame,closedAcross,closeDueCandle,breakCandles,emptyCandles,observeCandleTrade,seedCandles,type Candle,type CandleState,type CloseFrame} from './level-alert-candles';

// Internal persistence and evaluation only. The future authenticated API must
// resolve sourceId and contractId against the owner's authorized market source.
// Use one process-owned instance; never persist a price baseline across restart.
type DrawingLink={id:string;type:'horizontalLine'|'horizontalRay';time:number};
type Definition=LevelRule & {name:string;drawing?:DrawingLink;timeframe?:string;attachedDrawingId?:string;onClose?:boolean};
type AlertRow={id:string;owner:string;name:string;provider:string;source_id:string;contract_id:string;direction:LevelRule['direction'];level:number;generation:number;status:'armed'|'triggered'|'paused';created_at:number;condition:'touch'|'cross';timeframe:string|null;attached_drawing_id:string|null;on_close:number;drawing_id:string|null;drawing_type:DrawingLink['type']|null;drawing_time:number|null};
export type AlertEvent={id:string;alert_id:string;generation:number;name:string;provider:string;source_id:string;contract_id:string;direction:LevelRule['direction'];level:number;price:number;trade_ms:number;recorded_at:number;condition?:'touch'|'cross';close_timeframe?:string|null};
// A closed candle whose open or close was not fully observed. The runtime
// reads that one candle from the provider and resolves it.
export type CandleCheck=Readonly<{owner:string;market:AlertMarket;alertId:string;generation:number;timeframe:string;start:number;end:number}>;
// What a user may switch a touch or close notification to.
export type AlertKind='touch'|'close-above'|'close-below';
export const alertKinds:readonly AlertKind[]=['touch','close-above','close-below'];
// A closed candle older than this is not worth a message any more.
const CANDLE_FRESH=120000;
const validText=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const marketValid=(m:AlertMarket)=>!!m&&validText(m.provider,64)&&validText(m.sourceId,128)&&validText(m.contractId,128);
const sameMarket=(m:AlertMarket,n:AlertMarket)=>m.provider===n.provider&&m.sourceId===n.sourceId&&m.contractId===n.contractId;
const validDrawing=(d:DrawingLink)=>!!d&&/^rr-level-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(d.id)&&['horizontalLine','horizontalRay'].includes(d.type)&&Number.isFinite(d.time)&&d.time>=0;
export const validAlertTimeframe=(v:unknown):v is string=>typeof v==='string'&&/^(?:[1-9][0-9]{0,3})(?:s|m|h|d|w|M)$/.test(v);
const valid=(d:Definition)=>!!d&&marketValid(d.market)&&validText(d.name,80)&&['above','below'].includes(d.direction)&&Number.isFinite(d.level)&&(d.drawing===undefined||validDrawing(d.drawing))&&(d.condition===undefined||d.condition==='cross'||d.condition==='touch')&&(d.timeframe===undefined||validAlertTimeframe(d.timeframe))&&(d.condition!=='touch'||validAlertTimeframe(d.timeframe))&&(d.attachedDrawingId===undefined||d.condition==='touch'&&!d.drawing&&validText(d.attachedDrawingId,128)&&!d.attachedDrawingId.startsWith('rr-level-'))&&(d.onClose===undefined||d.onClose===false||d.condition!=='touch'&&!d.drawing&&closeFrame(d.timeframe)!==null);
// A line can be drawn between two prices the market trades at. The alert then
// goes by the nearest one; the drawing and its stored level stay as they are.
export const tradableLevel=(level:number,tick:number|null|undefined)=>typeof tick==='number'&&Number.isFinite(tick)&&tick>0?Number((Math.round(level/tick)*tick).toFixed(10)):level;
export const kindOf=(a:{condition:string;on_close:number;direction:string}):AlertKind|null=>a.condition==='touch'?'touch':a.on_close?(a.direction==='above'?'close-above':'close-below'):null;
const rule=(r:AlertRow):LevelRule=>({market:{provider:r.provider,sourceId:r.source_id,contractId:r.contract_id},direction:r.direction,level:r.level,condition:r.condition});

export class LevelAlertStore{
 private baselines=new Map<string,{generation:number;state:LevelState;owner:string;market:AlertMarket}>();
 private candles=new Map<string,{generation:number;timeframe:string;frame:CloseFrame;state:CandleState;owner:string;market:AlertMarket}>();
 private checks:CandleCheck[]=[];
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
    UNIQUE(alert_id,generation));
   CREATE TABLE IF NOT EXISTS rr_level_alert_drawings(alert_id TEXT PRIMARY KEY REFERENCES rr_level_alerts(id) ON DELETE CASCADE,drawing_id TEXT NOT NULL UNIQUE,drawing_type TEXT NOT NULL CHECK(drawing_type IN ('horizontalLine','horizontalRay')),drawing_time REAL NOT NULL);`);
  // Additive migrations preserve legacy directional rules and evidence.
  const columns=(table:string)=>(db.prepare('PRAGMA table_info('+table+')').all() as {name:string}[]).map(c=>c.name);
  const existing=columns('rr_level_alerts');
  if(!existing.includes('condition'))db.exec("ALTER TABLE rr_level_alerts ADD COLUMN condition TEXT NOT NULL DEFAULT 'cross' CHECK(condition IN ('cross','touch'))");
  if(!existing.includes('timeframe'))db.exec('ALTER TABLE rr_level_alerts ADD COLUMN timeframe TEXT');
  if(!existing.includes('attached_drawing_id'))db.exec('ALTER TABLE rr_level_alerts ADD COLUMN attached_drawing_id TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS rr_level_alert_attachment ON rr_level_alerts(owner,provider,source_id,contract_id,attached_drawing_id) WHERE attached_drawing_id IS NOT NULL');
  if(!columns('rr_level_alert_events').includes('condition'))db.exec("ALTER TABLE rr_level_alert_events ADD COLUMN condition TEXT NOT NULL DEFAULT 'cross' CHECK(condition IN ('cross','touch'))");
  // Close above/below: a directional rule checked at candle close on its
  // timeframe. Existing rules keep 0 and behave exactly as before.
  if(!columns('rr_level_alerts').includes('on_close'))db.exec('ALTER TABLE rr_level_alerts ADD COLUMN on_close INTEGER NOT NULL DEFAULT 0 CHECK(on_close IN (0,1))');
  // The timeframe of the candle that closed, kept with the evidence.
  if(!columns('rr_level_alert_events').includes('close_timeframe'))db.exec('ALTER TABLE rr_level_alert_events ADD COLUMN close_timeframe TEXT');
 }
 list(owner:string):AlertRow[]{return this.db.prepare('SELECT a.*,d.drawing_id,d.drawing_type,d.drawing_time FROM rr_level_alerts a LEFT JOIN rr_level_alert_drawings d ON d.alert_id=a.id WHERE a.owner=? ORDER BY a.created_at,a.id').all(owner) as AlertRow[];}
 // When and at what price each alert last triggered. Rearming keeps it.
 lastTriggers(owner:string):Map<string,{at:number;price:number}>{
  const rows=this.db.prepare('SELECT e.alert_id,e.trade_ms AS at,e.price,MAX(e.generation) FROM rr_level_alert_events e JOIN rr_level_alerts a ON a.id=e.alert_id WHERE a.owner=? GROUP BY e.alert_id').all(owner) as {alert_id:string;at:number;price:number}[];
  return new Map(rows.map(r=>[r.alert_id,{at:r.at,price:r.price}]));
 }
 events(owner:string,id:string):AlertEvent[]{
  return this.db.prepare('SELECT e.* FROM rr_level_alert_events e JOIN rr_level_alerts a ON a.id=e.alert_id WHERE a.owner=? AND a.id=? ORDER BY e.generation DESC LIMIT 100').all(owner,id) as AlertEvent[];
 }
 create(owner:string,d:Definition,now=Date.now()):string|null{
  if(!valid(d))return null;
  return this.db.transaction(()=>{
   if(d.drawing){
    const existing=this.list(owner).find(a=>a.drawing_id===d.drawing!.id);
    if(existing)return existing.provider===d.market.provider&&existing.source_id===d.market.sourceId&&existing.contract_id===d.market.contractId&&existing.level===d.level&&existing.direction===d.direction&&existing.name===d.name&&existing.drawing_type===d.drawing.type&&existing.drawing_time===d.drawing.time?existing.id:null;
    if(this.db.prepare('SELECT 1 FROM rr_level_alert_drawings WHERE drawing_id=?').get(d.drawing.id))return null;
   }
   if(d.attachedDrawingId){
    const existing=this.list(owner).find(a=>a.attached_drawing_id===d.attachedDrawingId&&a.provider===d.market.provider&&a.source_id===d.market.sourceId&&a.contract_id===d.market.contractId);
    if(existing)return existing.id; // preserve original timeframe and condition on reopening
   }
   if(this.list(owner).length>=100)return null;
   const id=randomUUID();
   this.db.prepare("INSERT INTO rr_level_alerts(id,owner,name,provider,source_id,contract_id,direction,level,status,created_at,condition,timeframe,attached_drawing_id,on_close) VALUES (?,?,?,?,?,?,?,?,'armed',?,?,?,?,?)").run(id,owner,d.name,d.market.provider,d.market.sourceId,d.market.contractId,d.direction,d.level,now,d.condition??'cross',d.timeframe??null,d.attachedDrawingId??null,d.onClose?1:0);
   if(d.drawing)this.db.prepare('INSERT INTO rr_level_alert_drawings VALUES (?,?,?,?)').run(id,d.drawing.id,d.drawing.type,d.drawing.time);
   return id;
  })();
 }
 // Edits pause the rule until explicitly armed, so a changed rule cannot
 // trigger using evidence from its earlier definition.
 edit(owner:string,id:string,d:Definition):boolean{
  const prior=this.list(owner).find(a=>a.id===id);
  if(!valid(d)||d.onClose||!prior||prior.on_close||prior.drawing_id||prior.condition==='touch'&&d.condition!=='touch'||d.condition==='touch'&&prior.condition!=='touch')return false;
  if(!sameMarket(d.market,rule(prior).market)||prior.attached_drawing_id&&d.level!==prior.level)return false;
  if(d.condition==='touch'){
   const ok=this.db.prepare("UPDATE rr_level_alerts SET name=?,provider=?,source_id=?,contract_id=?,level=?,timeframe=?,generation=generation+1 WHERE owner=? AND id=?").run(d.name,d.market.provider,d.market.sourceId,d.market.contractId,d.level,d.timeframe,owner,id).changes===1;
   if(ok)this.forget(id);
   return ok;
  }
  const ok=this.db.prepare("UPDATE rr_level_alerts SET name=?,provider=?,source_id=?,contract_id=?,direction=?,level=?,generation=generation+1,status='paused' WHERE owner=? AND id=?").run(d.name,d.market.provider,d.market.sourceId,d.market.contractId,d.direction,d.level,owner,id).changes===1;
  if(ok)this.forget(id);
  return ok;
 }
 // Inline edits change exactly one field of an existing notification.
 // No client-supplied market or status; an edit never arms a rule.
 updateRow(owner:string,id:string,patch:{timeframe:string}|{level:number}|{kind:AlertKind}):boolean{
  const a=this.list(owner).find(r=>r.id===id);
  if(!a)return false;
  if('kind' in patch){
   // Only touch and close notifications switch between these; the older
   // directional and drawing-converted rules keep their own behaviour.
   if(!alertKinds.includes(patch.kind)||a.drawing_id||a.condition!=='touch'&&!a.on_close)return false;
   if(kindOf(a)===patch.kind)return true;
   if(patch.kind!=='touch'&&!closeFrame(a.timeframe))return false;
   const [condition,direction,onClose]=patch.kind==='touch'?['touch','above',0]:['cross',patch.kind==='close-above'?'above':'below',1];
   // A new rule: new generation, no earlier evidence. Armed stays armed.
   const ok=this.db.prepare('UPDATE rr_level_alerts SET condition=?,direction=?,on_close=?,generation=generation+1 WHERE owner=? AND id=?').run(condition,direction,onClose,owner,id).changes===1;
   if(ok)this.forget(id);
   return ok;
  }
  if('timeframe' in patch){
   if(a.on_close){
    // The candle changes, so this is a new rule. Armed stays armed.
    if(!closeFrame(patch.timeframe))return false;
    if(a.timeframe===patch.timeframe)return true;
    const ok=this.db.prepare('UPDATE rr_level_alerts SET timeframe=?,generation=generation+1 WHERE owner=? AND id=?').run(patch.timeframe,owner,id).changes===1;
    if(ok)this.forget(id);
    return ok;
   }
   if(a.condition!=='touch'||!validAlertTimeframe(patch.timeframe))return false;
   if(a.timeframe===patch.timeframe)return true;
   // Touch does not depend on timeframe, so preserve continuity and
   // generation; the metadata change must not suppress an imminent touch.
   return this.db.prepare('UPDATE rr_level_alerts SET timeframe=? WHERE owner=? AND id=?').run(patch.timeframe,owner,id).changes===1;
  }
  if(a.drawing_id||a.attached_drawing_id||!Number.isFinite(patch.level))return false;
  if(a.level===patch.level)return true;
  const ok=this.db.prepare('UPDATE rr_level_alerts SET level=?,generation=generation+1 WHERE owner=? AND id=?').run(patch.level,owner,id).changes===1;
  if(ok)this.forget(id);
  return ok;
 }
 // Only explicit drawing events may change a linked level. Scope the
 // link to the exact owner/provider/delivery, preserve history, and reset
 // continuity when moving an armed rule. Explicit drawing deletion removes
 // the notification; a previously triggered rule is never silently rearmed.
 changeDrawing(owner:string,market:AlertMarket,id:string,next:{level:number;time:number}|null):boolean{
  if(!marketValid(market)||!validText(id,128)||next&&(!Number.isFinite(next.level)||!Number.isFinite(next.time)||next.time<0))return false;
  return this.db.transaction(()=>{
   const a=this.list(owner).find(a=>a.drawing_id===id&&a.provider===market.provider&&a.source_id===market.sourceId&&a.contract_id===market.contractId);
   if(!a)return false;
   if(!next){
    this.db.prepare('DELETE FROM rr_level_alerts WHERE owner=? AND id=?').run(owner,a.id);
   }else{
    if(a.level===next.level&&a.drawing_time===next.time)return true;
    this.db.prepare("UPDATE rr_level_alerts SET level=?,generation=generation+1,status=CASE WHEN status='armed' THEN 'armed' ELSE 'paused' END WHERE id=?").run(next.level,a.id);
    this.db.prepare('UPDATE rr_level_alert_drawings SET drawing_time=? WHERE alert_id=?').run(next.time,a.id);
   }
   this.forget(a.id);return true;
  })();
 }
 setArmed(owner:string,id:string,armed:boolean):boolean{
  // Repeated arm of an already armed rule is idempotent; no baseline reset.
  const status=armed?'armed':'paused';
  const changed=this.db.prepare('UPDATE rr_level_alerts SET status=?,generation=generation+1 WHERE owner=? AND id=? AND status<>?').run(status,owner,id,status).changes===1;
  if(changed)this.forget(id);
  return changed||!!this.db.prepare('SELECT 1 FROM rr_level_alerts WHERE owner=? AND id=? AND status=?').get(owner,id,status);
 }
 remove(owner:string,id:string):boolean{
  const ok=this.db.prepare('DELETE FROM rr_level_alerts WHERE owner=? AND id=?').run(owner,id).changes===1;
  if(ok)this.forget(id);
  return ok;
 }
 breakContinuity(owner:string,market?:AlertMarket):void{
  for(const [id,b] of this.baselines)if(b.owner===owner&&(!market||sameMarket(b.market,market)))this.baselines.delete(id);
  // Close alerts keep the forming candle, which can then no longer be
  // complete; its close is checked with the provider instead.
  for(const b of this.candles.values())if(b.owner===owner&&(!market||sameMarket(b.market,market)))b.state=breakCandles(b.state);
 }
 private forget(id:string){this.baselines.delete(id);this.candles.delete(id);}
 // Checks queued since the last call. The caller resolves each one.
 takeCandleChecks():CandleCheck[]{const c=this.checks;this.checks=[];return c;}
 private tickSize(m:AlertMarket):number|null{
  if(m.provider!=='projectx')return null;
  try{return this.db.prepare('SELECT tick_size FROM projectx_market_contracts WHERE broker_connection_id=? AND contract_id=?').pluck().get(m.sourceId,m.contractId) as number|undefined??null;}
  catch{return null;}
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
  const candles=new Map<string,CandleState>(),checks:CandleCheck[]=[];
  const fired:AlertEvent[]=[];
  try{
   this.db.transaction(()=>{
    const rows=this.armedRows(owner,market);
    const tick=rows.length?this.tickSize(market):null;
    for(const r of rows){
     if(r.on_close){
      const b=this.candleBaseline(owner,market,r,null);
      if(!b)continue;
      let state=b.state;
      for(const t of trades){
       const result=observeCandleTrade(b.frame,state,t);state=result.state;
       if(result.closed&&this.closeCandle(r,result.closed,now,checks,fired,onCrossing))break;
      }
      candles.set(r.id,state);
      continue;
     }
     const previous=this.baselines.get(r.id);
     let state=previous?.generation===r.generation?previous.state:armLevel();
     const watched={...rule(r),level:tradableLevel(r.level,tick)};
     for(const t of trades){
      const result=evaluateLevel(watched,state,t);state=result.state;
      if(!result.crossed)continue;
      fired.push(this.fire(r,owner,t.price,t.ms,now,null,onCrossing));break;
     }
     updates.set(r.id,{generation:r.generation,state,owner,market});
    }
   })();
  }catch(error){this.breakContinuity(owner,market);throw error;}
  for(const [id,b] of updates){if(b.state.triggered)this.forget(id);else this.baselines.set(id,b);}
  this.keepCandles(candles,fired);
  this.checks.push(...checks);
  return fired;
 }
 // Called about once a second for a watched market: closes candles of a
 // quiet market and starts watching close alerts that have no candle yet.
 closeCandles(owner:string,market:AlertMarket,now=Date.now(),onCrossing?:(event:AlertEvent)=>void):AlertEvent[]{
  if(!marketValid(market))return [];
  const candles=new Map<string,CandleState>(),checks:CandleCheck[]=[],fired:AlertEvent[]=[];
  try{
   this.db.transaction(()=>{
    for(const r of this.armedRows(owner,market)){
     if(!r.on_close)continue;
     const b=this.candleBaseline(owner,market,r,now);
     if(!b)continue;
     const result=closeDueCandle(b.state,now);
     if(result.closed)this.closeCandle(r,result.closed,now,checks,fired,onCrossing);
     candles.set(r.id,result.state);
    }
   })();
  }catch(error){this.breakContinuity(owner,market);throw error;}
  this.keepCandles(candles,fired);
  this.checks.push(...checks);
  return fired;
 }
 // The provider's own candle for a check. Fires only if the alert is still
 // the same armed rule; a missing candle or a stale check does nothing.
 resolveCandleCheck(check:CandleCheck,bar:{open:number;close:number}|null,now=Date.now(),onCrossing?:(event:AlertEvent)=>void):AlertEvent|null{
  if(!bar||!Number.isFinite(bar.open)||!Number.isFinite(bar.close)||now-check.end>CANDLE_FRESH)return null;
  return this.db.transaction(()=>{
   const r=this.armedRows(check.owner,check.market).find(r=>r.id===check.alertId);
   if(!r||!r.on_close||r.generation!==check.generation||r.timeframe!==check.timeframe)return null;
   if(!closedAcross(r.direction,r.level,bar.open,bar.close))return null;
   return this.fire(r,check.owner,bar.close,check.end,now,r.timeframe,onCrossing);
  })();
 }
 private armedRows(owner:string,market:AlertMarket):AlertRow[]{
  const rows=this.db.prepare("SELECT * FROM rr_level_alerts WHERE owner=? AND provider=? AND source_id=? AND contract_id=? AND status='armed'").all(owner,market.provider,market.sourceId,market.contractId) as AlertRow[];
  const active=new Set(rows.map(r=>r.id));
  for(const [id,b] of this.baselines)if(b.owner===owner&&sameMarket(b.market,market)&&!active.has(id))this.baselines.delete(id);
  for(const [id,b] of this.candles)if(b.owner===owner&&sameMarket(b.market,market)&&!active.has(id))this.candles.delete(id);
  return rows;
 }
 // The candle state of one close alert. A new generation or timeframe starts
 // afresh; with seedAt, a rule with no candle yet starts on the current one.
 private candleBaseline(owner:string,market:AlertMarket,r:AlertRow,seedAt:number|null){
  const frame=closeFrame(r.timeframe);
  if(!frame||!r.timeframe)return null;
  const b=this.candles.get(r.id);
  if(b&&b.generation===r.generation&&b.timeframe===r.timeframe)return b;
  return {generation:r.generation,timeframe:r.timeframe,frame,owner,market,state:seedAt===null?emptyCandles():seedCandles(frame,seedAt)};
 }
 // Returns true when the alert fired. Fully observed candles are decided
 // here; others are checked with the provider.
 private closeCandle(r:AlertRow,c:Candle,now:number,checks:CandleCheck[],fired:AlertEvent[],onCrossing?:(event:AlertEvent)=>void):boolean{
  if(now-c.end>CANDLE_FRESH||!r.timeframe)return false;
  if(!c.complete||c.open===null||c.close===null){
   checks.push({owner:r.owner,market:{provider:r.provider,sourceId:r.source_id,contractId:r.contract_id},alertId:r.id,generation:r.generation,timeframe:r.timeframe,start:c.start,end:c.end});
   return false;
  }
  if(!closedAcross(r.direction,r.level,c.open,c.close))return false;
  fired.push(this.fire(r,r.owner,c.close,c.end,now,r.timeframe,onCrossing));
  return true;
 }
 private keepCandles(candles:Map<string,CandleState>,fired:AlertEvent[]){
  const done=new Set(fired.map(e=>e.alert_id));
  for(const [id,state] of candles){
   if(done.has(id)){this.candles.delete(id);continue;}
   const r=this.db.prepare('SELECT owner,provider,source_id,contract_id,generation,timeframe FROM rr_level_alerts WHERE id=?').get(id) as Pick<AlertRow,'owner'|'provider'|'source_id'|'contract_id'|'generation'|'timeframe'>|undefined;
   const frame=closeFrame(r?.timeframe);
   if(!r||!frame||!r.timeframe)continue;
   this.candles.set(id,{generation:r.generation,timeframe:r.timeframe,frame,state,owner:r.owner,market:{provider:r.provider,sourceId:r.source_id,contractId:r.contract_id}});
  }
 }
 // One-shot trigger and its evidence, inside the caller's transaction.
 private fire(r:AlertRow,owner:string,price:number,ms:number,now:number,closeTimeframe:string|null,onCrossing?:(event:AlertEvent)=>void):AlertEvent{
  const event:AlertEvent={id:randomUUID(),alert_id:r.id,generation:r.generation,name:r.name,provider:r.provider,source_id:r.source_id,contract_id:r.contract_id,direction:r.direction,level:r.level,price,trade_ms:ms,recorded_at:now,condition:r.condition,close_timeframe:closeTimeframe};
  const changed=this.db.prepare("UPDATE rr_level_alerts SET status='triggered' WHERE id=? AND owner=? AND generation=? AND status='armed'").run(r.id,owner,r.generation).changes;
  if(changed!==1)throw Error('Alert changed during evaluation');
  this.db.prepare('INSERT INTO rr_level_alert_events(id,alert_id,generation,name,provider,source_id,contract_id,direction,level,price,trade_ms,recorded_at,condition,close_timeframe) VALUES (@id,@alert_id,@generation,@name,@provider,@source_id,@contract_id,@direction,@level,@price,@trade_ms,@recorded_at,@condition,@close_timeframe)').run(event);
  onCrossing?.(event);
  return event;
 }
}
