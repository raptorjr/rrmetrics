import type {Db} from './connection';
// Only exact futures delivery IDs matching a known provider ID grammar.
// Preserve the full market prefix; identical roots on different exchanges
// are distinct. Never infer expiry day or active state from the suffix.
const delivery=/^(CON\.F\.[A-Z0-9_-]+\.[A-Z0-9_-]+)\.[FGHJKMNQUVXZ]\d{2,4}$/;
export function projectXMarketKey(id:unknown):string|null{
 return typeof id==='string'&&id.length<=128?delivery.exec(id)?.[1]??null:null;
}
type Observation={id:string;name:string;activeContract:boolean;symbolId?:string|null;tickSize?:number|null;tickValue?:number|null};
type Source='catalogue'|'exact-lookup';
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const validTime=(v:number)=>Number.isSafeInteger(v)&&v>=0;
function owns(db:Db,owner:string,connectionId:string){
 return !!db.prepare("SELECT 1 FROM broker_connections WHERE id=? AND owner=? AND broker='projectx'").get(connectionId,owner);
}
export function observeProjectXContracts(db:Db,owner:string,connectionId:string,observations:Observation[],source:Source,at=Date.now()){
 if(!validTime(at)||observations.length>1000||!['catalogue','exact-lookup'].includes(source))throw Error('Invalid contract observation.');
 return db.transaction(()=>{
  if(!owns(db,owner,connectionId))throw Error('Unknown market registry scope.');
  const write=db.prepare(`INSERT INTO projectx_market_contracts
   (broker_connection_id,contract_id,market_key,name,symbol_id,tick_size,tick_value,last_active,first_seen_ms,last_seen_ms,observation_source)
   VALUES(?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(broker_connection_id,contract_id) DO UPDATE SET
    name=excluded.name,symbol_id=coalesce(excluded.symbol_id,symbol_id),
    tick_size=coalesce(excluded.tick_size,tick_size),tick_value=coalesce(excluded.tick_value,tick_value),
    last_active=excluded.last_active,last_seen_ms=excluded.last_seen_ms,observation_source=excluded.observation_source
   WHERE excluded.last_seen_ms>=last_seen_ms`);
  let recorded=0,ignored=0;
  for(const o of observations){
   const market=projectXMarketKey(o.id);
   if(!market||typeof o.name!=='string'||!o.name.trim()||o.name.length>80||typeof o.activeContract!=='boolean'){ignored++;continue;}
   recorded+=write.run(connectionId,o.id,market,o.name,typeof o.symbolId==='string'&&o.symbolId.length<=128?o.symbolId:null,positive(o.tickSize)?o.tickSize:null,positive(o.tickValue)?o.tickValue:null,o.activeContract?1:0,at,at,source).changes;
  }
  return {recorded,ignored};
 })();
}
export function readProjectXContracts(db:Db,owner:string,connectionId:string,marketKey:string){
 if(!owns(db,owner,connectionId))throw Error('Unknown market registry scope.');
 return db.prepare(`SELECT contract_id,market_key,name,symbol_id,tick_size,tick_value,last_active,first_seen_ms,last_seen_ms,observation_source
  FROM projectx_market_contracts WHERE broker_connection_id=? AND market_key=? ORDER BY first_seen_ms,contract_id LIMIT 1000`).all(connectionId,marketKey);
}
type Segment={contractId:string;firstTradingDate:string;firstHourUtc:string;adjustmentTicks:number};
type RollMap={marketKey:string;evidence:'sample-verified'|'candidate';tickSize:number;segments:Segment[]};
function validDate(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;}
function validHour(s:string){return /^\d{4}-\d{2}-\d{2}T\d{2}:00:00\.000Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;}
// Storage primitive only: no route, automatic policy, or activation yet.
// Versions remain immutable; callers must deliberately select a version.
export function appendProjectXRollMap(db:Db,owner:string,connectionId:string,map:RollMap,at=Date.now()){
 if(!validTime(at)||!positive(map.tickSize)||!['sample-verified','candidate'].includes(map.evidence)||!Array.isArray(map.segments)||!map.segments.length||map.segments.length>1000)throw Error('Invalid roll map.');
 const seen=new Set<string>();
 for(let i=0;i<map.segments.length;i++){
  const s=map.segments[i],p=map.segments[i-1];
  if(projectXMarketKey(s.contractId)!==map.marketKey||seen.has(s.contractId)||!validDate(s.firstTradingDate)||!validHour(s.firstHourUtc)||!Number.isSafeInteger(s.adjustmentTicks)||p&&(s.firstTradingDate<=p.firstTradingDate||s.firstHourUtc<=p.firstHourUtc))throw Error('Invalid roll segment.');
  seen.add(s.contractId);
 }
 if(map.segments.at(-1)?.adjustmentTicks!==0)throw Error('Unadjusted anchor required.');
 return db.transaction(()=>{
  if(!owns(db,owner,connectionId))throw Error('Unknown market registry scope.');
  const known=db.prepare('SELECT tick_size FROM projectx_market_contracts WHERE broker_connection_id=? AND market_key=? AND contract_id=?');
  for(const s of map.segments){
   const row=known.get(connectionId,map.marketKey,s.contractId) as {tick_size:number|null}|undefined;
   if(!row||row.tick_size===null||row.tick_size!==map.tickSize)throw Error('Unverified delivery or incompatible tick size.');
  }
  const latest=db.prepare('SELECT coalesce(max(version),0) AS version FROM projectx_roll_map_versions WHERE broker_connection_id=? AND market_key=?').get(connectionId,map.marketKey) as {version:number};
  const version=latest.version+1;
  db.prepare("INSERT INTO projectx_roll_map_versions VALUES(?,?,?,?,'prior-session-close-additive',?,?)").run(connectionId,map.marketKey,version,map.evidence,map.tickSize,at);
  const add=db.prepare('INSERT INTO projectx_roll_map_segments VALUES(?,?,?,?,?,?,?,?)');
  for(const [i,s] of map.segments.entries())add.run(connectionId,map.marketKey,version,i,s.contractId,s.firstTradingDate,s.firstHourUtc,s.adjustmentTicks);
  return version;
 })();
}
export function readProjectXRollMap(db:Db,owner:string,connectionId:string,marketKey:string,version:number){
 if(!owns(db,owner,connectionId))throw Error('Unknown market registry scope.');
 if(!Number.isSafeInteger(version)||version<1)throw Error('Explicit version required.');
 const meta=db.prepare('SELECT * FROM projectx_roll_map_versions WHERE broker_connection_id=? AND market_key=? AND version=?').get(connectionId,marketKey,version);
 if(!meta)return null;
 const segments=db.prepare('SELECT contract_id,first_trading_date,first_hour_utc,adjustment_ticks FROM projectx_roll_map_segments WHERE broker_connection_id=? AND market_key=? AND version=? ORDER BY ordinal').all(connectionId,marketKey,version);
 return {meta,segments};
}
