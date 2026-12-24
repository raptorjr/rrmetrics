import type {Db} from './connection';
import {learnProjectXSymbol} from '../services/ProjectXSymbols';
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
   learnProjectXSymbol(o.id,o.name);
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
// Storage primitive: no automatic policy or activation.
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


// Fixed research result, not a provider-wide rule. The immutable evidence
// reference identifies the independently observed comparisons and the
// prototype's bounded history. No historical candles are stored.
const MGC_MARKET='CON.F.US.MGC';
const MGC_EVIDENCE='mgc-eth-2026-06-to-11:7e184385e99524d9e408f816fa8b7a801314ae66';
const MGC_END_DATE='2026-12-01',MGC_END_HOUR='2026-11-30T23:00:00.000Z';
const MGC_MAP:RollMap={
 marketKey:MGC_MARKET,evidence:'sample-verified',tickSize:.1,
 segments:[
  {contractId:MGC_MARKET+'.Q26',firstTradingDate:'2026-06-01',firstHourUtc:'2026-05-31T22:00:00.000Z',adjustmentTicks:883},
  {contractId:MGC_MARKET+'.Z26',firstTradingDate:'2026-07-29',firstHourUtc:'2026-07-28T22:00:00.000Z',adjustmentTicks:289},
  {contractId:MGC_MARKET+'.G27',firstTradingDate:'2026-11-25',firstHourUtc:'2026-11-24T23:00:00.000Z',adjustmentTicks:0}
 ]
};
// Only the independently sample-supported June–December MNQ chain.
// Do not include H26 or the unverified March coverage-edge hypothesis.
const MNQ_MARKET='CON.F.US.MNQ';
const MNQ_MAP:RollMap={marketKey:MNQ_MARKET,evidence:'sample-verified',tickSize:.25,segments:[
 {contractId:MNQ_MARKET+'.M26',firstTradingDate:'2026-06-01',firstHourUtc:'2026-05-31T22:00:00.000Z',adjustmentTicks:2350},
 {contractId:MNQ_MARKET+'.U26',firstTradingDate:'2026-06-15',firstHourUtc:'2026-06-14T22:00:00.000Z',adjustmentTicks:1177},
 {contractId:MNQ_MARKET+'.Z26',firstTradingDate:'2026-09-15',firstHourUtc:'2026-09-14T22:00:00.000Z',adjustmentTicks:0}
]};
type VerifiedDefinition={map:RollMap;evidenceRef:string;endDate:string;endHour:string};
const MGC_DEF:VerifiedDefinition={map:MGC_MAP,evidenceRef:MGC_EVIDENCE,endDate:MGC_END_DATE,endHour:MGC_END_HOUR};
const MNQ_DEF:VerifiedDefinition={map:MNQ_MAP,evidenceRef:'mnq-eth-2026-06-to-12:57978914a44380d541e4a1e05959ca37dc5db028',endDate:'2026-12-08',endHour:'2026-12-07T23:00:00.000Z'};
// Compare a discovered DAILY map to the independently checked reference
// only over its bounded overlap. A match is not approval of older history,
// a general roll policy, hourly session boundaries or production activation.
export function compareDailyCandidateToReference(report:unknown){
 if(!report||typeof report!=='object'||Array.isArray(report))return null;
 const r=report as {anchor?:unknown;tickSize?:unknown;segments?:unknown;searchEndExclusive?:unknown;lastObservedDate?:unknown};
 const definition=[MGC_DEF,MNQ_DEF].find(d=>d.map.segments.at(-1)?.contractId===r.anchor);
 if(!definition)return null;
 const expected=definition.map,from=expected.segments[0].firstTradingDate,end=definition.endDate;
 const base={reference:definition.evidenceRef,from,endExclusive:end,chartApproved:false,intradayBoundariesVerified:false};
 if(r.tickSize!==expected.tickSize||!Array.isArray(r.segments)||!r.segments.length||r.segments.length>13||typeof r.searchEndExclusive!=='string'||!Number.isFinite(Date.parse(r.searchEndExclusive))||Date.parse(r.searchEndExclusive)<Date.parse(end)||typeof r.lastObservedDate!=='string'||!validDate(r.lastObservedDate)||Date.parse(r.lastObservedDate)<Date.parse(end)-86400000)return {...base,status:'insufficient-or-incompatible' as const};
 const actual=r.segments as {contractId:string;firstTradingDate:string;adjustmentTicks:number}[];
 const seen=new Set<string>();
 for(let i=0;i<actual.length;i++){
  const s=actual[i];
  if(!s||projectXMarketKey(s.contractId)!==expected.marketKey||typeof s.firstTradingDate!=='string'||!validDate(s.firstTradingDate)||!Number.isSafeInteger(s.adjustmentTicks)||seen.has(s.contractId)||i>0&&s.firstTradingDate<=actual[i-1].firstTradingDate)return {...base,status:'invalid-segments' as const};
  seen.add(s.contractId);
 }
 if(actual[0].firstTradingDate>from||actual.at(-1)?.contractId!==r.anchor||actual.at(-1)?.adjustmentTicks!==0)return {...base,status:'insufficient-or-incompatible' as const};
 const clip=(segments:readonly {contractId:string;firstTradingDate:string;adjustmentTicks:number}[])=>segments.filter((s,i)=>s.firstTradingDate<end&&(segments[i+1]?.firstTradingDate??end)>from).map(s=>({contractId:s.contractId,firstTradingDate:s.firstTradingDate<from?from:s.firstTradingDate,adjustmentTicks:s.adjustmentTicks}));
 const wanted=clip(expected.segments),found=clip(actual),matched=JSON.stringify(wanted)===JSON.stringify(found);
 return {...base,status:matched?'matched-reference-map' as const:'different-reference-map' as const,expectedSegments:wanted,observedSegments:found,earlierSegmentsUnverified:actual.filter(s=>s.firstTradingDate<from).length};
}
type EvidenceRow={version:number;evidence_ref:string;end_trading_date_exclusive:string;end_hour_utc_exclusive:string};
function evidenceFor(db:Db,connectionId:string,definition:VerifiedDefinition){
 return db.prepare('SELECT version,evidence_ref,end_trading_date_exclusive,end_hour_utc_exclusive FROM projectx_roll_map_evidence WHERE broker_connection_id=? AND market_key=? AND evidence_ref=?').get(connectionId,definition.map.marketKey,definition.evidenceRef) as EvidenceRow|undefined;
}
function inspectRegistry(db:Db,owner:string,connectionId:string,definition:VerifiedDefinition){
 const marketKey=definition.map.marketKey,contracts=readProjectXContracts(db,owner,connectionId,marketKey);
 const counts=db.prepare('SELECT count(*) AS total,count(DISTINCT market_key) AS markets FROM projectx_market_contracts WHERE broker_connection_id=?').get(connectionId) as {total:number;markets:number};
 const evidence=evidenceFor(db,connectionId,definition);
 const map=evidence?readProjectXRollMap(db,owner,connectionId,marketKey,evidence.version):null;
 return {marketKey,counts,contracts,evidence:evidence??null,map,chartActivation:false,candleArchiveEnabled:false};
}
function registerVerified(db:Db,owner:string,connectionId:string,definition:VerifiedDefinition,at:number){
 return db.transaction(()=>{
  if(!owns(db,owner,connectionId))throw Error('Unknown market registry scope.');
  const existing=evidenceFor(db,connectionId,definition);
  if(existing)return {status:'already-recorded' as const,...inspectRegistry(db,owner,connectionId,definition)};
  const known=db.prepare('SELECT tick_size FROM projectx_market_contracts WHERE broker_connection_id=? AND market_key=? AND contract_id=?');
  const missing=definition.map.segments.filter(s=>{
   const row=known.get(connectionId,definition.map.marketKey,s.contractId) as {tick_size:number|null}|undefined;
   return !row||row.tick_size!==definition.map.tickSize;
  }).map(s=>s.contractId);
  if(missing.length)return {status:'missing-compatible-contracts' as const,missing,...inspectRegistry(db,owner,connectionId,definition)};
  const version=appendProjectXRollMap(db,owner,connectionId,definition.map,at);
  db.prepare('INSERT INTO projectx_roll_map_evidence VALUES(?,?,?,?,?,?)').run(connectionId,definition.map.marketKey,version,definition.evidenceRef,definition.endDate,definition.endHour);
  return {status:'recorded' as const,...inspectRegistry(db,owner,connectionId,definition)};
 })();
}
export const inspectMgcRegistry=(db:Db,owner:string,connectionId:string)=>inspectRegistry(db,owner,connectionId,MGC_DEF);
export const inspectMnqRegistry=(db:Db,owner:string,connectionId:string)=>inspectRegistry(db,owner,connectionId,MNQ_DEF);
export const registerSampleVerifiedMgcMap=(db:Db,owner:string,connectionId:string,at=Date.now())=>registerVerified(db,owner,connectionId,MGC_DEF,at);
export const registerSampleVerifiedMnqMap=(db:Db,owner:string,connectionId:string,at=Date.now())=>registerVerified(db,owner,connectionId,MNQ_DEF,at);
export type ContinuousLiveMap={version:number;contractId:string;tickSize:number;firstTradingDate:string;endTradingDateExclusive:string;endHourUtcExclusive:string;segments:Segment[]};
export type MgcLiveMap=ContinuousLiveMap;
type ActiveDelivery={id:string;activeContract:boolean;tickSize:number};
function readVerifiedLiveMap(db:Db,owner:string,connectionId:string,active:ActiveDelivery|undefined,definition:VerifiedDefinition):ContinuousLiveMap|null{
 const expected=definition.map,anchor=expected.segments.at(-1);
 if(!active||active.id!==anchor?.contractId||!active.activeContract||active.tickSize!==expected.tickSize)return null;
 if(!owns(db,owner,connectionId))throw Error('Unknown market registry scope.');
 const evidence=evidenceFor(db,connectionId,definition);
 if(!evidence||evidence.end_trading_date_exclusive!==definition.endDate||evidence.end_hour_utc_exclusive!==definition.endHour)return null;
 const stored=readProjectXRollMap(db,owner,connectionId,expected.marketKey,evidence.version);
 const meta=stored?.meta as {evidence:string;tick_size:number;method:string}|undefined;
 if(!meta||meta.evidence!=='sample-verified'||meta.tick_size!==active.tickSize||meta.method!=='prior-session-close-additive')return null;
 const rows=stored!.segments as {contract_id:string;first_trading_date:string;first_hour_utc:string;adjustment_ticks:number}[];
 const segments=rows.map(r=>({contractId:r.contract_id,firstTradingDate:r.first_trading_date,firstHourUtc:r.first_hour_utc,adjustmentTicks:r.adjustment_ticks}));
 if(JSON.stringify(segments)!==JSON.stringify(expected.segments))return null;
 const known=db.prepare('SELECT tick_size FROM projectx_market_contracts WHERE broker_connection_id=? AND market_key=? AND contract_id=?');
 if(segments.some(s=>(known.get(connectionId,expected.marketKey,s.contractId) as {tick_size:number}|undefined)?.tick_size!==active.tickSize))return null;
 return {version:evidence.version,contractId:active.id,tickSize:active.tickSize,firstTradingDate:segments[0].firstTradingDate,endTradingDateExclusive:evidence.end_trading_date_exclusive,endHourUtcExclusive:evidence.end_hour_utc_exclusive,segments};
}
export const readMgcLiveMap=(db:Db,owner:string,connectionId:string,active:ActiveDelivery|undefined)=>readVerifiedLiveMap(db,owner,connectionId,active,MGC_DEF);
// Only explicitly registered, fixed, independently sample-verified maps.
// The separate archive discovery reports are diagnostic evidence, not
// authorization to activate daily or intraday continuous history. Independent
// MES holdout failed parity; do not promote even matching daily candidates.
export function readVerifiedProjectXLiveMap(db:Db,owner:string,connectionId:string,active:ActiveDelivery|undefined):ContinuousLiveMap|null{
 if(!active)return null;
 const definition=[MGC_DEF,MNQ_DEF].find(d=>d.map.segments.at(-1)?.contractId===active.id);
 return definition?readVerifiedLiveMap(db,owner,connectionId,active,definition):null;
}
