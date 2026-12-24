import {projectXSymbol} from './ProjectXSymbols';
import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {validRecord, cleanCosts} from './CsvTestJournal';
import {normalizeProjectXTradeLeg} from './ProjectXTradeIdentity';
import {reconstructProjectXPositions, type ProjectXTradeLeg} from './ProjectXReconstruction';
import {planTopstepCsvApiReconciliation, type CsvPosition} from './TopstepCsvApiReconciliation';
import {readTopstepPositionAliases,matchedTopstepJournalIdentity,insertTopstepPositionAlias,hasTopstepPositionAlias,type TopstepPositionAlias} from './TopstepPositionAliases';

type RecordRow = Record<string,any>;
type Position = CsvPosition & {source:'Orders'|'Trades'|'Both';ticker:string;direction:number;size:number;peak:number;entryPrice:number;exitPrice:number};
type Settings = {feeMode:string; costs:RecordRow};
// Explicitly retained reported totals for this exact execution key, never rates.
type RetainedCosts = {batchId:string;gross:number;fees:number;commissions:number};
type Link = {id:string; api:string|null; cost:string; retainedCosts?:RetainedCosts};
type Retention = {positions:number;enabled:boolean};
type ProjectionProof = {position:Position;apiPosition?:ReturnType<typeof reconstructProjectXPositions>['positions'][number];apiFeesKnown:boolean;apiCommissionsKnown:boolean};
type Journal = {source_name:string;connection_id:string|null;account_id:number|null;records_json:string;settings_json:string;links_json:string};
type Target = {connection:string;id:number;name:string;display:string;currency:string;eval:number;scale:number;overrides:Set<string>};
const {resolveOrderUpdate,reconcileTestPositions,rootFor,costKey}=require('../../../client/utils/topstepCsvAdapter.js') as {
 resolveOrderUpdate:(a:RecordRow,b:RecordRow)=>RecordRow|null;
 rootFor:(contract:string)=>string|null;
 costKey:(account:string,market:string)=>string;
 reconcileTestPositions:(records:RecordRow[],config:Settings,unpricedOrders?:Position[])=>{positions:Position[];issues:{reason:string;action:string;count:number;contract:string}[]}
};
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read=(db:Db,user:string)=>db.prepare('SELECT * FROM topstep_csv_journals WHERE user_id=?').all(user) as Journal[];

export function topstepPreferences(db:Db,user:string){
 const journals=read(db,user);
 // Read-only CSV overview. Never infer complete calendar coverage, API-only
 // positions, or memberships for historical records without file provenance.
 const stats=db.prepare(`SELECT source_account_key,COUNT(*) AS files,
  SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active,MAX(imported_at) AS lastImport
  FROM csv_import_batches WHERE user_id=? AND provider='topstepx' GROUP BY source_account_key`).all(user) as
  {source_account_key:string;files:number;active:number;lastImport:string}[];
 const byAccount=new Map(stats.map(s=>[s.source_account_key,s]));
 const summaries=journals.map(j=>{
  const records=JSON.parse(j.records_json) as RecordRow[];
  const links=JSON.parse(j.links_json) as Record<string,Link>;
  let start:number|null=null,end:number|null=null;
  for(const r of records){
   for(const time of r.format==='TopstepX Trades'?[r.entryTime,r.exitTime]:[r.createdAt,r.time]){
    if(typeof time!=='number'||!Number.isFinite(time))continue;
    start=start===null?time:Math.min(start,time);end=end===null?time:Math.max(end,time);
   }
  }
  const file=byAccount.get(j.source_name);
  return {name:j.source_name,positions:new Set(Object.values(links).map(l=>l.id)).size,
   records:records.length,start,end,activeFiles:file?.active??0,removedFiles:(file?.files??0)-(file?.active??0),
   lastImport:file?.lastImport??null,linked:!!j.connection_id};
 });
 return {profile:user,providerAccounts:[...new Set(targets(db,user).map(t=>t.name))],acknowledged:!!db.prepare("SELECT 1 FROM csv_provider_help WHERE user_id=? AND provider='topstepx'").get(user),
  accounts:journals.map(j=>({name:j.source_name,...JSON.parse(j.settings_json)})),summaries};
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

// MGCH5 and CON.F.US.MGC.H25 identify the same delivery near a 2025 fill, and
// so do ESH5 and CON.F.US.EP.H25.
// Resolve a short year relative to the execution, never by root alone.
function delivery(code:string,time:number){
 const normalized=code.replace(/^CON\.F\.US\.([A-Z0-9]+)\./,(_,root:string)=>projectXSymbol(root));
 const match=/^([A-Z0-9]+[FGHJKMNQUVXZ])(\d{1,2}|\d{4})$/.exec(normalized);
 if(!match)throw Error('Use the full dated Topstep contract in the export. Cannot map '+code+'.');
 const year=new Date(time).getUTCFullYear(), modulus=10**match[2].length;
 const full=+match[2]+modulus*Math.round((year-Number(match[2]))/modulus);
 if(Math.abs(full-year)>2)throw Error('Check the contract year and dates for '+code+'.');
 return match[1]+full;
}
function project(db:Db,user:string,name:string,prior:Journal|undefined,records:RecordRow[],settings:Settings,
 target:Target|undefined,legs:ProjectXTradeLeg[],apply:boolean,allowMissing=false,retain=new Map<string,RetainedCosts>()){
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
 // Use only confirmed historical totals on the identical independently
 // reconstructed Orders position. Never use them to infer market rates.
 const retainedByKey=new Map<string,RetainedCosts>();
 const withRetained=(p:Position)=>{
  if(p.source!=='Orders')return p;
  const key=hash([user,name,p.contract,p.executionKey]),saved=retain.get(key)??previous[key]?.retainedCosts;
  if(!saved)return p;
  if(saved.gross!==p.gross||typeof saved.batchId!=='string'||!saved.batchId||
     ![saved.fees,saved.commissions].every(n=>Number.isFinite(n)&&n>=0))throw Error('Retained costs no longer match the complete Orders position. Review the source history. Journal unchanged.');
  retainedByKey.set(key,saved);
  return {...p,fees:saved.fees,commissions:saved.commissions,costSource:'reported' as const};
 };
 for(let i=0;i<positions.length;i++)positions[i]=withRetained(positions[i]);
 const unresolvedOrders:Position[]=[];
 for(const p of unpriced){
  const priced=withRetained(p);
  if(priced!==p)positions.push(priced);else unresolvedOrders.push(p);
 }
 const missing=new Map<string,number>();
 const missingOrderPositions:Position[]=[];
 const byTrade=new Map(legs.map(l=>[l.id,l]));
 const incompleteCosts=new Set(legs.filter(l=>l.fees==null||l.commissions==null).map(l=>l.id));
 // Orders alone carry no fee totals. Only a complete matching API round trip
 // can supply both components without a configured or inferred rate.
 for(const {p,match} of compare(unresolvedOrders)){
  const position=match&&byKey.get(match.positionKey);
  if(position&&position.tradeIds.every(id=>!incompleteCosts.has(id))){
   positions.push({...p,fees:position.fees,commissions:position.commissions,costSource:'reported'});
  }else {missing.set(p.contract,(missing.get(p.contract)??0)+1);missingOrderPositions.push(p);}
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
 const proofs=new Map<string,ProjectionProof>();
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
  const apiFeesKnown=!!position?.tradeIds.some(id=>byTrade.get(id)?.fees!=null);
  const apiCommissionsKnown=!!position?.tradeIds.some(id=>byTrade.get(id)?.commissions!=null);
  // A fresh Trades report or complete API costs supersede the retained totals.
  const retained=position&&position.tradeIds.every(id=>!incompleteCosts.has(id))?undefined:retainedByKey.get(key);
  const cost=retained&&(!apiFeesKnown||!apiCommissionsKnown)?(position?'api+retained':'retained'):
   estimated?p.costSource:position?(Object.keys(match!.historicalCosts).length?'api+reported':'api'):'reported';
  if(!estimated)reported++;
  net+=(gross-fees-commissions)*scale;
  links[key]={id,api:apiId,cost,...(retained?{retainedCosts:retained}:{})};
  proofs.set(key,{position:p,apiPosition:position,apiFeesKnown,apiCommissionsKnown});
  rows.push([id,user,p.ticker,position?.enterTime??new Date(p.entryTime).toISOString(),position?.exitTime??new Date(p.exitTime).toISOString(),
   position?.enterPrice??p.entryPrice,position?.exitPrice??p.exitPrice,(position?.quantity??p.direction*p.peak)*scale,
   (gross-fees-commissions)*scale,gross*scale,fees*scale,commissions*scale,target?.eval??0,target?.display??name,
   target?'projectx':'topstep-csv',apiId??(target?prefix+'csv:'+key:null),target?.connection??null]);
 }
 if(!allowMissing&&Object.keys(previous).some(k=>!links[k]))throw Error('New evidence would remove a journal position. Check overlapping exports, historical rates and missing fills. No changes saved.');
 const write=()=>{
  for(const row of rows)if(!upsert.run(...row,now).changes)throw Error('Journal identity conflict. No changes saved.');
  if(target)for(const alias of newAliases)insertTopstepPositionAlias(db,user,target.connection,alias);
  db.prepare(`INSERT INTO topstep_csv_journals(user_id,source_name,connection_id,account_id,records_json,settings_json,links_json,updated_at)
   VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id,source_name) DO UPDATE SET connection_id=excluded.connection_id,
   account_id=excluded.account_id,records_json=excluded.records_json,settings_json=excluded.settings_json,
   links_json=excluded.links_json,updated_at=excluded.updated_at`)
   .run(user,name,target?.connection??null,target?.id??null,JSON.stringify(records),JSON.stringify(settings),JSON.stringify(links),now);
 }
 if(apply)write();
 const summary={net:Math.round(net*100)/100,name,accountId:target?.id??null,display:target?.display??name,scale,added,matched:matchedKeys.size,
  positions:rows.length,reported,estimated:rows.length-reported,issues,warnings:[...warnings],settings};
 return {summary,token:hash([prior?.settings_json,prior?.links_json,target?.connection,records,rows,summary,newAliases]),matchedKeys,ids:Object.values(links).map(l=>l.id),rows,links,proofs,newAliases,missingOrderPositions,write};
}

// File-history operations are deliberately separate from importTopstep. The
// ordinary import/sync path never enables the missing-link planning mode.
const projectionColumns=['id','user_id','ticker','enter_time','exit_time','enter_price','exit_price','quantity',
 'manual_pl','gross_pl','fees','commissions','is_eval','account','projectx_source','projectx_trade_id','broker_connection_id'];
const unsafeBatch='Cannot prove a safe journal change. Sync/review the original history before changing this file. Journal unchanged.';
type CostQuestion={contract:string;count:number;reason:string;action:string};
export class TopstepBatchBlocked extends Error{
 constructor(message:string,readonly report?:{settings:Settings;issues:CostQuestion[];warnings:string[]},readonly position?:{contract:string;enterTime:string;exitTime:string},readonly retention?:Retention){super(message);}
}
const overlapBatch=(p:Position)=>new TopstepBatchBlocked('The remaining files contain only part of a trade or group its executions differently. RR cannot prove that removing this file would preserve the trade. Close this dialog, import a complete matching Trades or Orders export into this account, then try changing the saved file again. No changes saved.',undefined,{contract:p.contract,enterTime:new Date(p.entryTime).toISOString(),exitTime:new Date(p.exitTime).toISOString()});
function projectionMatches(row:RecordRow|undefined,values:unknown[]){
 return !!row&&row.currency_code==='USD'&&projectionColumns.every((k,i)=>row[k]===values[i]);
}
function rowsByKey(plan:ReturnType<typeof project>){
 const byId=new Map(plan.rows.map(row=>[row[0],row]));
 const entries=Object.entries(plan.links);
 if(byId.size!==plan.rows.length||entries.length!==plan.rows.length||
  new Set(entries.map(([,link])=>link.id)).size!==entries.length||
  entries.some(([k,l])=>!byId.has(l.id)||!plan.proofs.has(k)))throw Error(unsafeBatch);
 return new Map(entries.map(([k,l])=>[k,byId.get(l.id)!]));
}
type Interval={contract:string;start:number;end:number};
// Indexed overlap checks keep a large retained history bounded. Unknown
// filled deliveries are conservatively treated as overlapping any instrument
// at that instant; a file operation is not allowed to invent a contract map.
function intervalIndex(items:Interval[]){
 const groups=new Map<string,Interval[]>();
 for(const item of items){const group=groups.get(item.contract)??[];group.push(item);groups.set(item.contract,group);}
 for(const group of groups.values()){
  group.sort((a,b)=>a.start-b.start);
  for(let i=1;i<group.length;i++)group[i]={...group[i],end:Math.max(group[i-1].end,group[i].end)};
 }
 function overlaps(group:Interval[]|undefined,start:number,end:number){
  if(!group)return false;
  let low=0,high=group.length;
  while(low<high){const mid=(low+high)>>>1;if(group[mid].start<=end)low=mid+1;else high=mid;}
  return low>0&&group[low-1].end>=start;
 }
 return (p:Position)=>overlaps(groups.get(delivery(p.contract,p.entryTime)),p.entryTime,p.exitTime)||
  overlaps(groups.get(''),p.entryTime,p.exitTime);
}
function recordIntervals(records:RecordRow[]){
 const result:Interval[]=[];
 for(const r of records){
  if(r.format==='TopstepX Orders'&&r.status!=='Filled')continue;
  const start=r.format==='TopstepX Trades'?r.entryTime:r.time;
  const end=r.format==='TopstepX Trades'?r.exitTime:r.time;
  let contract='';try{contract=delivery(r.contract,start);}catch{/* unknown delivery */}
  result.push({contract,start,end});
 }
 return result;
}
const proofIntervals=(proofs:ReadonlyMap<string,ProjectionProof>)=>[...proofs.values()].map(({position:p})=>
 ({contract:delivery(p.contract,p.entryTime),start:p.entryTime,end:p.exitTime}));

// Rebuild both projections from identical current account/API evidence. This
// is a read-only proof until its private writer is invoked by the immediate
// batch transaction. No provider endpoint or ordinary import is used.
export function planTopstepBatchJournalChange(db:Db,user:string,name:string,beforeRecords:RecordRow[],afterRecords:RecordRow[],action:'exclude'|'restore',draftCosts:unknown,batchId:string,retainCosts:boolean){
 const prior=read(db,user).find(j=>j.source_name===name);
 if(!prior||JSON.stringify(beforeRecords)!==prior.records_json)throw Error(unsafeBatch);
 const target=resolve(name,prior,targets(db,user));
 if((target?.connection??null)!==prior.connection_id||(target?.id??null)!==prior.account_id)throw Error(unsafeBatch);
 const legs=target?evidence(db,target):[];
 const oldLinks=JSON.parse(prior.links_json) as Record<string,Link>;
 const before=project(db,user,name,prior,beforeRecords,JSON.parse(prior.settings_json),target,legs,false);
 const baseline=project(db,user,name,prior,afterRecords,JSON.parse(prior.settings_json),target,legs,false,true);
 const oldRows=rowsByKey(before);
 const overlapsRemaining=intervalIndex([...recordIntervals(afterRecords),...proofIntervals(baseline.proofs)]);
 const overlapsPrior=intervalIndex(proofIntervals(before.proofs));
 if(Object.keys(oldLinks).length!==oldRows.size||Object.entries(oldLinks).some(([k,l])=>
   !before.links[k]||l.id!==before.links[k].id||l.api!==before.links[k].api||l.cost!==before.links[k].cost||
   JSON.stringify(l.retainedCosts??null)!==JSON.stringify(before.links[k].retainedCosts??null))||
   JSON.stringify(before.summary.settings)!==prior.settings_json||
   JSON.stringify(baseline.summary.settings)!==prior.settings_json)throw Error(unsafeBatch);

 // Offer exact, unscaled reported cost totals only when the old trade
 // survives as a complete Orders position without a fresh Trades report.
 // No estimate, incomplete execution, or API-only survivor can create one.
 const unpriced=new Map(baseline.missingOrderPositions.map(p=>[hash([user,name,p.contract,p.executionKey]),p]));
 const candidates=new Map<string,RetainedCosts>();
 if(action==='exclude')for(const [k,proof] of before.proofs){
  const p=proof.position,next=baseline.proofs.get(k)?.position??unpriced.get(k);
  if(p.source==='Orders'||p.costSource!=='reported'||next?.source!=='Orders'||p.gross!==next.gross||
     proof.apiFeesKnown&&proof.apiCommissionsKnown&&baseline.links[k]||![p.fees,p.commissions].every(n=>Number.isFinite(n)&&n>=0))continue;
  candidates.set(k,{batchId,gross:p.gross,fees:p.fees,commissions:p.commissions});
 }
 const retention:Retention={positions:candidates.size,enabled:retainCosts&&candidates.size>0};
 const selected=retention.enabled?candidates:new Map<string,RetainedCosts>();
 const prepared=selected.size?project(db,user,name,prior,afterRecords,JSON.parse(prior.settings_json),target,legs,false,true,selected):baseline;
 // The existing manual-cost path remains available for unresolved estimates
 // or when the user declines to keep the known historical costs.
 const stillUnpriced=new Map(prepared.missingOrderPositions.map(p=>[hash([user,name,p.contract,p.executionKey]),p]));
 const needed=new Map<string,CostQuestion>();
 for(const [k,{position:p}] of before.proofs){
  if(prepared.links[k]||!overlapsRemaining(p))continue;
  if(!stillUnpriced.has(k))throw overlapBatch(p);
  const question=needed.get(p.contract)??{contract:p.contract,count:0,reason:'Missing Orders costs',action:'Enter the actual historical fees and commissions per contract per side.'};
  question.count++;needed.set(p.contract,question);
 }
 const settings:Settings=JSON.parse(prior.settings_json);
 const keys=new Set([...needed.keys()].map(contract=>costKey(name,rootFor(contract)??contract)));
 if(draftCosts!==undefined){
  if(!draftCosts||typeof draftCosts!=='object'||Array.isArray(draftCosts))throw Error('Invalid trading costs.');
  const clean=cleanCosts(draftCosts,name,afterRecords);
  for(const [key,rate] of Object.entries(draftCosts)){
   if(!keys.has(key)||!rate||typeof rate!=='object'||Array.isArray(rate)||!Object.keys(rate).length||
      Object.keys(rate).some(k=>!['fee','commission'].includes(k))||
      !clean[key]||Object.values(clean[key]).some(v=>v===null))throw Error('Enter valid costs only for the markets that need them.');
   settings.costs[key]={...settings.costs[key],...clean[key]};
  }
 }
 const after=draftCosts===undefined?prepared:project(db,user,name,prior,afterRecords,settings,target,legs,false,true,selected);
 if(after.summary.settings.feeMode!==before.summary.settings.feeMode)throw Error(unsafeBatch);
 const nextRows=rowsByKey(after);
 if(needed.size&&[...before.proofs].some(([k,{position:p}])=>!after.links[k]&&stillUnpriced.has(k)&&overlapsRemaining(p)))
  throw new TopstepBatchBlocked('The remaining Orders export contains the trade, but '+(action==='exclude'?'removing this file would also remove its trading cost evidence.':'restoring this file would leave its trading costs unresolved.')+' Enter the actual historical rates to keep the trade. They will be saved for this account and may affect other Orders positions; review the impact before confirming.',{settings:baseline.summary.settings,issues:[...needed.values()],warnings:[]},undefined,retention);

 const readRow=db.prepare('SELECT * FROM trades WHERE id=?');
 const readTags=db.prepare('SELECT * FROM trade_tags WHERE trade_id=? ORDER BY tag_id');
 const readRules=db.prepare('SELECT * FROM trade_rule_checks WHERE trade_id=? ORDER BY id');
 const mappingRows=db.prepare('SELECT m.* FROM tradezella_imported_trades m JOIN trades t ON t.id=m.trade_id WHERE t.user_id=? ORDER BY m.id').all(user) as RecordRow[];
 const mappingsById=new Map<string,RecordRow[]>();
 for(const row of mappingRows){const group=mappingsById.get(row.trade_id)??[];group.push(row);mappingsById.set(row.trade_id,group);}
 const readAlias=db.prepare('SELECT * FROM csv_projectx_position_aliases WHERE journal_trade_id=?');
 const readReview=db.prepare('SELECT * FROM projectx_trade_reviews WHERE broker_connection_id=? AND account_id=? AND position_key=?');
 const sameProvider=db.prepare('SELECT id FROM trades WHERE projectx_trade_id=? AND id<>?');
 const ids=new Set([...oldRows.values(),...nextRows.values()].map(r=>r[0] as string));
 // An id must not also belong to a different CSV journal.
 for(const other of read(db,user)){
  if(other.source_name===name)continue;
  if(Object.values(JSON.parse(other.links_json) as Record<string,Link>).some(l=>ids.has(l.id)))throw Error(unsafeBatch);
 }
 const snapshots=new Map<string,string>();
 function snapshot(id:string,apiId:string|null){
  if(snapshots.has(id))throw Error(unsafeBatch);
  const row=readRow.get(id) as RecordRow|undefined;
  const providerId=row?.projectx_trade_id;
  if(providerId&&sameProvider.get(providerId,id))throw Error(unsafeBatch);
  const prefix=target?'px:'+target.connection+':':'';
  const reviewKey=apiId??providerId;
  const found={row,tags:readTags.all(id),rules:readRules.all(id),mappings:mappingsById.get(id)??[],alias:readAlias.get(id),
   review:target&&typeof reviewKey==='string'&&reviewKey.startsWith(prefix)?readReview.get(target.connection,target.id,reviewKey.slice(prefix.length)):null};
  snapshots.set(id,hash(found));
  return found;
 }
 const deletes:string[]=[];
 const survivorAliases:TopstepPositionAlias[]=[];
 type Effect={id:string;ticker:string;enterTime:string;exitTime:string;action:'remove'|'restore'|'update'|'keep-api';
  beforeNet:number|null;afterNet:number|null;beforeFees:number|null;afterFees:number|null;beforeCommissions:number|null;afterCommissions:number|null};
 const effects:Effect[]=[];
 function effect(action:Effect['action'],old:unknown[]|undefined,next:unknown[]|undefined){
  const row=(next??old)!;
  effects.push({id:row[0] as string,ticker:row[2] as string,enterTime:row[3] as string,exitTime:row[4] as string,action,
   beforeNet:old?old[8] as number:null,afterNet:next?next[8] as number:null,
   beforeFees:old?old[10] as number:null,afterFees:next?next[10] as number:null,
   beforeCommissions:old?old[11] as number:null,afterCommissions:next?next[11] as number:null});
 }
 for(const [k,old] of oldRows){
  const link=oldLinks[k],p=before.proofs.get(k)!;
  const snap=snapshot(link.id,link.api);
  if(!projectionMatches(snap.row,old))throw Error(unsafeBatch);
  const next=nextRows.get(k);
  if(next){
   // The execution identity, account and gross P/L must stay unchanged.
   // Only costs and the derived net can change for the same position.
   if(old.some((value,i)=>![8,10,11].includes(i)&&value!==next[i])||link.api!==after.links[k].api)throw Error(unsafeBatch);
   if(selected.has(k)&&(!after.links[k].retainedCosts||old.some((value,i)=>value!==next[i])))throw Error(unsafeBatch);
   if(old.some((value,i)=>value!==next[i])||link.cost!==after.links[k].cost&&!selected.has(k))effect('update',old,next);
   continue;
  }
  // Any surviving execution in this interval could be an incomplete round
  // trip, regrouped trade or missing-cost position. Never guess at a split.
  if(overlapsRemaining(p.position))throw overlapBatch(p.position);
  if(link.api){
   // An exact complete API match proves independent identity, but a wholly
   // unknown API cost component cannot inherit removed CSV costs.
   if(!p.apiPosition||!p.apiFeesKnown||!p.apiCommissionsKnown||!target)throw new TopstepBatchBlocked('This file supplies costs missing from the API position. Keep it, or close this dialog and sync complete API history or import a matching complete Trades export into this account. No changes saved.');
   if(link.id!==link.api&&!snap.alias){
    const planned=before.newAliases.find(a=>a.journalTradeId===link.id&&a.apiProjectionId===link.api);
    if(!planned)throw Error(unsafeBatch);
    survivorAliases.push(planned);
   }
   effect('keep-api',old,old);
   continue;
  }
  const row=snap.row!;
  const expectedSynthetic=target?'px:'+target.connection+':px:'+target.id+':csv:'+k:null;
  if(link.id!=='tsx:'+k||p.apiPosition||row.projectx_trade_id!==expectedSynthetic||
   row.projectx_source!==(target?'projectx':'topstep-csv')||row.tradovate_source!=='manual'||
   row.tradovate_order_id!==null||row.csv_test_account_id!==null||snap.alias||snap.review||snap.mappings.length||
   row.comments!==''||row.screenshot!==null||row.image_attachments!=='[]'||snap.tags.length||snap.rules.length)
   throw new TopstepBatchBlocked('A trade supported only by this file has journal notes, attachments, tags, checks, edits or another source link. Removing the file would lose that data. Keep the file, or close this dialog and review the affected trade in the journal. No changes saved.');
  deletes.push(link.id);
  effect('remove',old,undefined);
 }
 for(const [k,next] of nextRows){
  if(oldRows.has(k))continue;
  const proof=after.proofs.get(k)!,link=after.links[k];
  if(draftCosts!==undefined&&!baseline.links[k])throw new TopstepBatchBlocked('The supplied rates would also add previously unpriced Orders positions. Close this dialog and import complete matching Trades exports for the account before changing this file. No changes saved.');
  if(overlapsPrior(proof.position))throw overlapBatch(proof.position);
  const snap=snapshot(link.id,link.api);
  if(link.api){
   // Restoring over an independent API journal row is safe only when it
   // still equals the actual raw-API projection (including absent costs as
   // represented by the existing API importer). Never overwrite edited data.
   const p=proof.apiPosition;
   if(!p||!target||!snap.row)throw Error(unsafeBatch);
   const independent=[...next];
   independent[8]=p.netPL*target.scale;
   independent[10]=p.fees*target.scale;
   independent[11]=p.commissions*target.scale;
   if(!projectionMatches(snap.row,independent)||
    link.id!==link.api&&!snap.alias)throw Error(unsafeBatch);
   effect('keep-api',independent,next);
  }else{
   if(snap.row||link.id!=='tsx:'+k||snap.alias||snap.tags.length||snap.rules.length||snap.mappings.length||snap.review)throw Error(unsafeBatch);
   if(next[15]&&sameProvider.get(next[15],link.id))throw Error(unsafeBatch);
   effect('restore',undefined,next);
  }
 }

 // A remembered interpretation is not proof that the remaining Trades
 // evidence independently establishes it. Ask for explicit confirmation
 // if exclusion drops nonzero-commission Trades while other such rows remain.
 const mode=before.summary.settings.feeMode;
 const retained=new Map(afterRecords.map(r=>[JSON.stringify([r.format,r.id]),JSON.stringify(r)]));
 const nonzero=(r:RecordRow)=>r.format==='TopstepX Trades'&&r.commissions!==0;
 const confirmation=action==='exclude'&&['inclusive','separate'].includes(mode)&&afterRecords.some(nonzero)&&
  beforeRecords.some(r=>nonzero(r)&&retained.get(JSON.stringify([r.format,r.id]))!==JSON.stringify(r))?mode:null;
 // The ordinary sync refresh timestamp is not evidence; an unchanged sync must not stale a preview.
 const token=hash([[prior.records_json,prior.links_json,prior.settings_json,prior.connection_id,prior.account_id],target?{...target,overrides:[...target.overrides].sort()}:null,legs,before.token,after.token,
  [...snapshots.entries()],deletes,survivorAliases,effects,confirmation,retention,after.links]);
 const write=()=>{
  if(!db.inTransaction)throw Error('File history changes require a transaction.');
  after.write();
  if(target)for(const alias of survivorAliases)insertTopstepPositionAlias(db,user,target.connection,alias);
  const remove=db.prepare('DELETE FROM trades WHERE id=? AND user_id=?');
  for(const id of deletes)if(remove.run(id,user).changes!==1)throw Error(unsafeBatch);
 };
 // Effects describe journal row changes; the canonical input counts come
 // separately from the file evidence planner. Kept API rows are not removed.
 return {token,write,effects,confirmation,retention,removed:deletes.length,
  restored:effects.filter(e=>e.action==='restore').length,
  updated:effects.filter(e=>e.action==='update').length,
  keptApi:effects.filter(e=>e.action==='keep-api').length,
  retained:oldRows.size-deletes.length,issues:after.summary.issues,warnings:after.summary.warnings};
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
