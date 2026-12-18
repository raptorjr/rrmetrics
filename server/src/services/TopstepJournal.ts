import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {validRecord, cleanCosts} from './CsvTestJournal';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
import {reconstructProjectXPositions, type ProjectXTradeLeg} from './ProjectXReconstruction';
import {planTopstepCsvApiReconciliation, type CsvPosition} from './TopstepCsvApiReconciliation';
import {readTopstepPositionAliases,matchedTopstepJournalIdentity,insertTopstepPositionAlias,hasTopstepPositionAlias,type TopstepPositionAlias} from './TopstepPositionAliases';

type RecordRow = Record<string,any>;
type Position = CsvPosition & {ticker:string;direction:number;size:number;peak:number;entryPrice:number;exitPrice:number};
type Settings = {feeMode:string; costs:RecordRow};
type Link = {id:string; api:string|null; cost:string};
type Journal = {source_name:string;connection_id:string|null;account_id:number|null;records_json:string;settings_json:string;links_json:string};
type Target = {connection:string;id:number;name:string;display:string;currency:string;eval:number;scale:number;overrides:Set<string>};
const {resolveOrderUpdate,reconcileTestPositions}=require('../../../client/utils/topstepCsvAdapter.js') as {
 resolveOrderUpdate:(a:RecordRow,b:RecordRow)=>RecordRow|null;
 reconcileTestPositions:(records:RecordRow[],config:Settings,unpricedOrders?:Position[])=>{positions:Position[];issues:{reason:string;action:string;count:number;contract:string}[]}
};
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read=(db:Db,user:string)=>db.prepare('SELECT * FROM topstep_csv_journals WHERE user_id=?').all(user) as Journal[];

export function topstepPreferences(db:Db,user:string){
 return {profile:user,providerAccounts:[...new Set(targets(db,user).map(t=>t.name))],acknowledged:!!db.prepare("SELECT 1 FROM csv_provider_help WHERE user_id=? AND provider='topstepx'").get(user),
  accounts:read(db,user).map(j=>({name:j.source_name,...JSON.parse(j.settings_json)}))};
}

// Only the original provider name is eligible. Local display names and file names
// never establish ownership. Pin the physical account after the first binding.
function targets(db:Db,user:string){
 const rows=db.prepare(`SELECT b.id,b.is_eval,p.account_settings,p.copytrade_config,p.reinstated_order_keys
 FROM broker_connections b JOIN projectx_connections p ON p.broker_connection_id=b.id
 WHERE b.owner=? AND b.broker='projectx'`).all(user) as RecordRow[];
 const result:Target[]=[];
 for(const row of rows){
  const settings=JSON.parse(row.account_settings||'{}')||{};
  for(const [key,item] of Object.entries<RecordRow>(settings)){
   if(typeof item?.accountName!=='string'||!item.accountName||!Number.isSafeInteger(+key)||+key<=0)continue;
   result.push({connection:row.id,id:+key,name:item.accountName,display:item.displayName?.trim()||item.accountName,
    currency:(item.currencyCode||'USD').toUpperCase(),eval:item.type==='evaluation'?1:0,
    scale:JSON.parse(row.copytrade_config||'null')?.multiplier??1,overrides:new Set<string>(JSON.parse(row.reinstated_order_keys||'[]')||[])});
  }
 }
 return result;
}
function resolve(name:string,prior:Journal|undefined,options:Target[]){
 const candidates=options.filter(t=>t.name===name);
 const target=candidates[0];
 if(candidates.length>1||prior?.connection_id&&(target?.connection!==prior.connection_id||target.id!==prior.account_id))
  throw Error('Topstep account identity changed or is ambiguous. Check connected accounts and sync the original account before retrying.');
 if(target&&(target.currency!=='USD'||!Number.isFinite(target.scale)||target.scale<1))
  throw Error('Check the Topstep currency and copy multiplier. CSV amounts require a USD account.');
 return target;
}
function evidence(db:Db,t:Target){
 const rows=db.prepare('SELECT trade_id,contract_id,raw_json FROM projectx_trade_legs WHERE broker_connection_id=? AND account_id=? ORDER BY creation_timestamp,trade_id').all(t.connection,t.id) as RecordRow[];
 const allowed=new Set([t.id]);
 return rows.map(row=>{
  const leg=normalizeProjectXTradeLeg(JSON.parse(row.raw_json),allowed);
  if(!leg||leg.id!==row.trade_id||leg.contractId!==row.contract_id)throw Error('Invalid stored execution. Run a full Topstep sync before importing.');
  return leg;
 });
}

// MGCH5 and CON.F.US.MGC.H25 identify the same delivery near a 2025 fill.
// Resolve a short year relative to the execution, never by root alone.
function delivery(code:string,time:number){
 const normalized=code.replace(/^CON\.F\.US\.([A-Z0-9]+)\./,'$1');
 const match=/^([A-Z0-9]+[FGHJKMNQUVXZ])(\d{1,2}|\d{4})$/.exec(normalized);
 if(!match)throw Error('Use the full dated Topstep contract in the export. Cannot map '+code+'.');
 const year=new Date(time).getUTCFullYear(), modulus=10**match[2].length;
 const full=+match[2]+modulus*Math.round((year-Number(match[2]))/modulus);
 if(Math.abs(full-year)>2)throw Error('Check the contract year and dates for '+code+'.');
 return match[1]+full;
}
function project(db:Db,user:string,name:string,prior:Journal|undefined,records:RecordRow[],settings:Settings,
 target:Target|undefined,legs:ProjectXTradeLeg[],apply:boolean){
 const previous:Record<string,Link>=JSON.parse(prior?.links_json??'{}');
 const links:Record<string,Link>={};
 const scale=target?.scale??1;
 const prefix=target?'px:'+target.connection+':px:'+target.id+':':'';
 const api=reconstructProjectXPositions(legs,target?.overrides);
 const byKey=new Map(api.positions.map(p=>[p.positionKey,p]));
 const groups=new Map<string,ProjectXTradeLeg[]>();
 for(const leg of legs){
  const key=delivery(leg.contractId,Date.parse(leg.creationTimestamp));
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key)!.push(leg);
 }
 function compare(positions:Position[]){
  const buckets=new Map<string,Position[]>();
  for(const p of positions){
   const code=delivery(p.contract,p.entryTime);
   if(!buckets.has(code))buckets.set(code,[]);
   buckets.get(code)!.push(p);
  }
  return [...buckets].flatMap(([code,items])=>{
   const raw=groups.get(code)??[];
   const contract=raw[0]?.contractId??code;
   const symbol=items[0].contract;
   if(raw.some(l=>l.contractId!==contract)||items.some(p=>p.contract!==symbol))
    throw Error('Multiple symbols identify '+code+'. Check dated contracts before retrying.');
   const binding={sourceAccount:name,connectionId:target?.connection??'',accountId:target?.id??0,contractIds:new Map([[symbol,contract]])};
   const plan=planTopstepCsvApiReconciliation(items,binding,{...binding,legs:raw,reinstatedVoidedOrderKeys:target?.overrides});
   const matched=new Map(plan.matches.map(m=>[m.csvExecutionKey,m]));
   const unresolved=new Map(plan.unresolved.map(m=>[m.csvExecutionKey,m.reason]));
   const voids=raw.filter(l=>l.voided&&!target?.overrides.has(l.accountId+':'+l.orderId)).map(l=>Math.floor(Date.parse(l.creationTimestamp)/1000)*1000);
   return items.map(p=>({p,match:matched.get(p.executionKey),reason:unresolved.get(p.executionKey),
    voided:voids.some(time=>time>=p.entryTime&&time<=p.exitTime)}));
  });
 }
 // Infer interpretation only when complete, identical executions with nonzero
 // commissions distinguish the two possible totals and all such evidence agrees.
 if(settings.feeMode==='unknown'&&legs.length){
  const trial=reconcileTestPositions(records,{...settings,feeMode:'separate'});
  const votes=new Set<string>();
  for(const {p,match} of compare(trial.positions)){
   if(!match||p.costSource!=='reported'||!p.commissions||match.costReview.some(r=>r.component==='commissions'||r.reason==='partial-api-cost')||
      Object.keys(match.historicalCosts).length)continue;
   const fees=byKey.get(match.positionKey)!.fees;
   votes.add(Math.abs(fees-p.fees)<1e-8?'separate':Math.abs(fees+p.commissions-p.fees)<1e-8?'inclusive':'unknown');
  }
  if(votes.size===1)settings.feeMode=[...votes][0];
 }
 const unpriced:Position[]=[];
 const {positions,issues}=reconcileTestPositions(records,settings,unpriced);
 const missing=new Map<string,number>();
 const byTrade=new Map(legs.map(l=>[l.id,l]));
 const incompleteCosts=new Set(legs.filter(l=>l.fees==null||l.commissions==null).map(l=>l.id));
 // Orders alone carry no fee totals. Only a complete matching API round trip
 // can supply both components without a configured or inferred rate.
 for(const {p,match} of compare(unpriced)){
  const position=match&&byKey.get(match.positionKey);
  if(position&&position.tradeIds.every(id=>!incompleteCosts.has(id))){
   positions.push({...p,fees:position.fees,commissions:position.commissions,costSource:'reported'});
  }else missing.set(p.contract,(missing.get(p.contract)??0)+1);
 }
 for(const [contract,count] of missing)issues.push({contract,count,reason:'Missing Orders costs',
  action:'Import matching Trades or set fees and commissions per side in Trading cost settings.'});
 const aliases=target?readTopstepPositionAliases(db,user,target.connection,target.id):new Map<string,TopstepPositionAlias>();
 const newAliases:TopstepPositionAlias[]=[];
 const matchedKeys=new Set<string>();
 const warnings=new Set<string>();
 const upsert=db.prepare(`INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,
  manual_pl,gross_pl,fees,commissions,currency_code,is_eval,account,projectx_source,projectx_trade_id,broker_connection_id,created_date)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'USD',?,?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET enter_time=excluded.enter_time,exit_time=excluded.exit_time,
  enter_price=excluded.enter_price,exit_price=excluded.exit_price,quantity=excluded.quantity,
  manual_pl=excluded.manual_pl,gross_pl=excluded.gross_pl,fees=excluded.fees,commissions=excluded.commissions,
  is_eval=excluded.is_eval,account=excluded.account,projectx_source=excluded.projectx_source,
  projectx_trade_id=excluded.projectx_trade_id,broker_connection_id=excluded.broker_connection_id
  WHERE trades.user_id=excluded.user_id AND (trades.projectx_source='topstep-csv' OR
  (trades.projectx_source='projectx' AND trades.broker_connection_id=excluded.broker_connection_id))`);
 const rows:unknown[][]=[];
 const now=new Date().toISOString();
 let added=0,reported=0,net=0;
 for(const {p,match,reason,voided} of compare(positions)){
  const key=hash([user,name,p.contract,p.executionKey]);
  const old=previous[key];
  const apiId=match&&target?'px:'+target.connection+':'+match.positionKey:null;
  const position=match?byKey.get(match.positionKey):undefined;
  if(voided||reason==='overlap-disagrees'||reason==='ambiguous-overlap'||(old?.api&&old.api!==apiId&&reason!=='api-history-incomplete'))
   throw Error(p.contract+' '+new Date(p.entryTime).toISOString()+': conflicting or corrected executions. Check the account and backfill both histories before retrying. Journal unchanged.');
  if(reason==='api-history-incomplete'){
   warnings.add(p.contract+': incomplete API history. Sync complete executions and retry.');
   if(old?.api||old&&api.positions.some(a=>delivery(a.contractId,Date.parse(a.enterTime))===delivery(p.contract,p.entryTime)&&
      Date.parse(a.enterTime)<p.exitTime+1000&&Date.parse(a.exitTime)>=p.entryTime))
    throw Error('Incomplete Topstep history overlaps a retained position. Run a full sync. Journal unchanged.');
   if(old)links[key]=old;
   continue;
  }
  const identity=apiId&&target?matchedTopstepJournalIdentity(db,user,target.connection,target.id,apiId,old?.id,'tsx:'+key,prefix+'csv:'+key,aliases):null;
  if(identity?.create)newAliases.push(identity.create);
  const id=identity?.id??old?.id??'tsx:'+key;
  if(!old&&!apiId)added++;
  if(match)matchedKeys.add(match.positionKey);
  if(match?.costReview.length)warnings.add(p.contract+': API costs differ or are partial. API values retained. Compare the original statements.');
  // Keep estimates on the journal side only. An explicit zero or even one
  // reported leg prevents substituting a whole-position rate for that field.
  let estimated=false;
  const component=(field:'fees'|'commissions')=>{
   if(!position){
    if(p.costSource!=='reported')estimated=true;
    return p[field];
   }
   const known=position.tradeIds.filter(id=>byTrade.get(id)?.[field]!=null).length;
   if(known===0){
    if(p.costSource!=='reported')estimated=true;
    return p[field];
   }
   if(known!==position.tradeIds.length)warnings.add(p.contract+': partial API costs. Compare the reported totals with your statement.');
   return position[field];
  }
  const fees=component('fees'),commissions=component('commissions');
  const gross=position?.grossPL??p.gross;
  const cost=estimated?p.costSource:position?(Object.keys(match!.historicalCosts).length?'api+reported':'api'):'reported';
  if(!estimated)reported++;
  net+=(gross-fees-commissions)*scale;
  links[key]={id,api:apiId,cost};
  rows.push([id,user,p.ticker,position?.enterTime??new Date(p.entryTime).toISOString(),position?.exitTime??new Date(p.exitTime).toISOString(),
   position?.enterPrice??p.entryPrice,position?.exitPrice??p.exitPrice,(position?.quantity??p.direction*p.peak)*scale,
   (gross-fees-commissions)*scale,gross*scale,fees*scale,commissions*scale,target?.eval??0,target?.display??name,
   target?'projectx':'topstep-csv',apiId??(target?prefix+'csv:'+key:null),target?.connection??null]);
 }
 if(Object.keys(previous).some(k=>!links[k]))throw Error('New evidence would remove a journal position. Check overlapping exports, historical rates and missing fills. No changes saved.');
 if(apply){
  for(const row of rows)if(!upsert.run(...row,now).changes)throw Error('Journal identity conflict. No changes saved.');
  if(target)for(const alias of newAliases)insertTopstepPositionAlias(db,user,target.connection,alias);
  db.prepare(`INSERT INTO topstep_csv_journals(user_id,source_name,connection_id,account_id,records_json,settings_json,links_json,updated_at)
   VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id,source_name) DO UPDATE SET connection_id=excluded.connection_id,
   account_id=excluded.account_id,records_json=excluded.records_json,settings_json=excluded.settings_json,
   links_json=excluded.links_json,updated_at=excluded.updated_at`)
   .run(user,name,target?.connection??null,target?.id??null,JSON.stringify(records),JSON.stringify(settings),JSON.stringify(links),now);
 }
 const summary={net:Math.round(net*100)/100,name,accountId:target?.id??null,display:target?.display??name,scale,added,matched:matchedKeys.size,
  positions:rows.length,reported,estimated:rows.length-reported,issues,warnings:[...warnings],settings};
 return {summary,token:hash([prior?.settings_json,prior?.links_json,target?.connection,records,rows,summary,newAliases]),matchedKeys,ids:Object.values(links).map(l=>l.id)};
}

export function importTopstep(db:Db,user:string,body:any,apply=false){
 return db.transaction(()=>{
  const name=body?.sourceAccount;
  if(typeof name!=='string'||!name.trim()||name!==name.trim()||name.length>250||/[\x00-\x1f]/.test(name)||
    !Array.isArray(body.records)||!body.records.length||body.records.length>50000||
    !['unknown','inclusive','separate'].includes(body.feeMode))throw Error('Select one account and valid Topstep records.');
  const prior=read(db,user).find(j=>j.source_name===name);
  const target=resolve(name,prior,targets(db,user));
  const merged=new Map<string,RecordRow>();
  for(const item of [...JSON.parse(prior?.records_json??'[]'),...body.records]){
   const r=validRecord(item,name),key=JSON.stringify([r.format,r.id]);
   const old=merged.get(key);
   const resolved=!old||JSON.stringify(old)===JSON.stringify(r)?r:resolveOrderUpdate(old,r);
   if(!resolved)throw Error('Changed source record '+r.id+'. Check account and export dates. Journal unchanged.');
   merged.set(key,resolved);
  }
  if(merged.size>50000)throw Error('Account exceeds the 50,000 record import limit.');
  const records=[...merged.values()];
  const saved=JSON.parse(prior?.settings_json??'{}');
  const settings={feeMode:body.feeMode==='unknown'?saved.feeMode??'unknown':body.feeMode,
   costs:{...saved.costs,...cleanCosts(body.costs,name,records)}};
  const {summary,token}=project(db,user,name,prior,records,settings,target,target?evidence(db,target):[],apply);
  if(apply&&(!summary.positions||body.token!==token))throw Error('Preview changed or no complete positions. Review the latest preview and retry.');
  return {...summary,token};
 }).immediate();
}

function installed(db:Db){
 return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='topstep_csv_journals'").get();
}
export function hasCsvBinding(db:Db,user:string,connection:string,id?:number){
 return (installed(db)&&!!db.prepare('SELECT 1 FROM topstep_csv_journals WHERE user_id=? AND connection_id=? AND (? IS NULL OR account_id=?)')
  .get(user,connection,id??null,id??null))||hasTopstepPositionAlias(db,user,connection,id);
}
export const linkedMessage='This account has linked Topstep CSV history. Clearing it would remove shared journal data. Keep the connection and use Sync to refresh it.';

// Runs inside the same SQLite transaction as leg ingestion and stale-row cleanup.
export function syncTopstepCsv(db:Db,user:string,connection:string,legs:ProjectXTradeLeg[],overrides:Set<string>,scale:number){
 const ids=new Set<string>(),matched=new Set<string>(),warnings:string[]=[];
 const journals=installed(db)?read(db,user):[];
 if(journals.length){
  // Use current account settings for display, but never for matching by alias.
  const options=targets(db,user);
  for(const j of journals){
   if(j.connection_id&&j.connection_id!==connection&&!options.some(t=>t.connection===connection&&t.name===j.source_name))continue;
   const target=resolve(j.source_name,j,options);
   if(target?.connection!==connection)continue;
   if(target.scale!==scale)throw Error('Copy settings changed during sync. Retry sync.');
   const result=project(db,user,j.source_name,j,JSON.parse(j.records_json),JSON.parse(j.settings_json),
    {...target,overrides},legs.filter(l=>l.accountId===target.id),true);
   result.ids.forEach(id=>ids.add(id));
   result.matchedKeys.forEach(key=>matched.add(key));
   warnings.push(...result.summary.warnings);
  }
 }
 return {ids,matched,warnings};
}
