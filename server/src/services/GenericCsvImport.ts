import {joinMovedTradeZella} from './TradeZellaMove';
import {randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
import {normalizeGenericFile} from './GenericCsvSource';
import {loadLedger,journalWriter,adapterVersion,hash,projection,journalId,detailsKey,executionKey,sameProjection,MAX_RECORDS,MAX_BATCHES,MAX_MEMBERSHIPS,MAX_EVIDENCE,type Payload,type JournalRow,type Projection} from './GenericCsvLedger';
export {journalId} from './GenericCsvLedger';
import {findOverlaps,savedOverlapChoices,saveOverlapChoice,skippedIds} from './GenericCsvOverlap';
import {validateFixedValues,storedFixedValues} from './GenericCsvFixedValues';
import {csvProviderEnabled} from './CsvImportAvailability';
import {changeGenericFormat,allFormats} from './GenericCsvFormats';

const provider='generic',format='completed-trade';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validId=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v);
const cleanName=(v:unknown,max:number):v is string=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const {REPORTS,csvProvider,reportOf,expectedFiles}=require('../../../client/utils/csvProviders.js');
const {validateDefinition}=require('../../../client/utils/genericCsvFormats.js');
const {validateMarketRates,marketRateKeys}=require('../../../client/utils/genericCsvPreview.js');
type MarketRates=Record<string,Partial<Record<'fees'|'commissions',string>>>;
function storedMarketRates(definition:any,json:string):MarketRates{
 try{return validateMarketRates(definition.mapping,JSON.parse(json));}catch{throw Error('Saved market rates are invalid. Review account settings.');}
}
export type Account={id:string;user_id:string;name:string;source_account_name:string|null;currency_code:string;provider_key:string;format_id:string;format_version:number;fixed_values_json:string;market_rates_json:string};
const corrupt=()=>Error('Stored Generic CSV evidence is inconsistent. Review the account before importing. No changes saved.');
export function readAccount(db:Db,user:string,id:string){
 return db.prepare('SELECT id,user_id,name,source_account_name,currency_code,provider_key,format_id,format_version,fixed_values_json,market_rates_json FROM csv_generic_accounts WHERE user_id=? AND id=?').get(user,id) as Account|undefined;
}
export function requireEnabled(db:Db,user:string,key='generic'){
 if(!csvProviderEnabled(db,user,key))throw Error('Enable '+(csvProvider(key)?.label??'Generic CSV')+' CSV import in provider settings first.');
}
export function listGenericAccounts(db:Db,user:string){
 const accounts=db.prepare(`SELECT a.id,a.name,COALESCE(a.source_account_name,a.name) AS sourceAccountName,a.currency_code AS currency,a.provider_key AS provider,a.format_id AS formatId,a.format_version AS formatVersion,
   (SELECT COUNT(*) FROM trades t WHERE t.user_id=a.user_id AND t.id LIKE 'gcsv:'||a.id||':%') AS tradeCount,
   (SELECT MAX(b.imported_at) FROM csv_import_batches b WHERE b.user_id=a.user_id AND b.provider='generic'
     AND b.source_account_key=a.id AND b.status='active') AS lastImport
   FROM csv_generic_accounts a WHERE a.user_id=? ORDER BY a.name COLLATE NOCASE,a.id`).all(user);
 return {profile:user,accounts};
}
function checkedFormat(db:Db,user:string,id:string,version:number){
 const stored=db.prepare('SELECT definition_json,archived FROM csv_generic_formats WHERE user_id=? AND format_id=? AND version=?')
  .get(user,id,version) as {definition_json:string;archived:number}|undefined;
 if(!stored)throw Error('The saved CSV format revision no longer exists. Review the mapping.');
 return validateDefinition(JSON.parse(stored.definition_json));
}

export function getGenericAccount(db:Db,user:string,id:string){
 const a=validId(id)?readAccount(db,user,id):undefined;
 if(!a)throw Error('Select an existing Generic CSV account.');
 const row=db.prepare('SELECT name,archived FROM csv_generic_formats WHERE user_id=? AND format_id=? AND version=?')
  .get(user,a.format_id,a.format_version) as {name:string;archived:number}|undefined;
 if(!row)throw corrupt();
 const definition=checkedFormat(db,user,a.format_id,a.format_version);
 const latest=db.prepare('SELECT version,name,archived,definition_json FROM csv_generic_formats WHERE user_id=? AND format_id=? ORDER BY version DESC LIMIT 1')
  .get(user,a.format_id) as {version:number;name:string;archived:number;definition_json:string}|undefined;
 if(!latest)throw corrupt();
 const latestFormat={id:a.format_id,version:latest.version,name:latest.name,archived:!!latest.archived,definition:validateDefinition(JSON.parse(latest.definition_json))};
 const marketRates=storedMarketRates(definition,a.market_rates_json);
 const markets=marketRateKeys(definition.mapping).length?db.prepare("SELECT DISTINCT ticker FROM trades WHERE user_id=? AND id LIKE ? ORDER BY ticker LIMIT 500").pluck().all(user,'gcsv:'+a.id+':%') as string[]:[];
 return {profile:user,account:{id:a.id,name:a.name,provider:a.provider_key,currency:a.currency_code,sourceAccountName:a.source_account_name??a.name,latestFormat,marketRates,markets:[...new Set([...Object.keys(marketRates),...markets])].sort(),fixedValues:storedFixedValues(definition,a.fixed_values_json),format:{id:a.format_id,version:a.format_version,name:row.name,
  archived:!!row.archived,definition}}};
}

// Save explicit defaults only. The pinned revision and previous values are a
// compare-and-set guard against editing stale account settings in another tab.
export function saveGenericFixedValues(db:Db,user:string,id:string,body:any){
 if(body?.profile!==user)throw Error('Profile changed. Reload before saving.');
 return db.transaction(()=>{
  requireEnabled(db,user,readAccount(db,user,id)?.provider_key);
  const detail=getGenericAccount(db,user,id).account;
  if(body.formatId!==detail.format.id||body.formatVersion!==detail.format.version||
    JSON.stringify(validateFixedValues(detail.format.definition,body.expectedFixedValues))!==JSON.stringify(detail.fixedValues))throw Error('Account settings changed. Reload and review.');
  const values=validateFixedValues(detail.format.definition,body.fixedValues);
  db.prepare('UPDATE csv_generic_accounts SET fixed_values_json=? WHERE user_id=? AND id=?').run(JSON.stringify(values),user,id);
  return getGenericAccount(db,user,id);
 }).immediate();
}
// Market rates are an independent compare-and-set account preference.
export function saveGenericMarketRates(db:Db,user:string,id:string,body:any){
 if(body?.profile!==user)throw Error('Profile changed. Reload before saving.');
 return db.transaction(()=>{
  requireEnabled(db,user,readAccount(db,user,id)?.provider_key);
  const detail=getGenericAccount(db,user,id).account,mapping=detail.format.definition.mapping;
  if(body.formatId!==detail.format.id||body.formatVersion!==detail.format.version||
    JSON.stringify(validateMarketRates(mapping,body.expectedMarketRates))!==JSON.stringify(detail.marketRates))throw Error('Account settings changed. Reload and review.');
  const rates=validateMarketRates(mapping,body.marketRates);
  db.prepare('UPDATE csv_generic_accounts SET market_rates_json=? WHERE user_id=? AND id=?').run(JSON.stringify(rates),user,id);
  return getGenericAccount(db,user,id);
 }).immediate();
}
const reportFormatName=(name:string,definition:unknown)=>name+' report '+hash(definition).slice(0,12);
// A named provider's columns are fixed, so its only correctable reading setting
// is the time zone. Saved trades keep their times until a file is imported again.
export function saveReportTimeZone(db:Db,user:string,id:string,body:any){
 if(body?.profile!==user)throw Error('Profile changed. Reload before saving.');
 return db.transaction(()=>{
  const detail=getGenericAccount(db,user,id).account,report=csvProvider(detail.provider)&&REPORTS[reportOf(detail.format.definition)];
  requireEnabled(db,user,detail.provider);
  if(!report)throw Error('Change the time zone of this account through its saved format.');
  const current=detail.format.definition;
  if(body.expectedZone!==current.conventions.zone)throw Error('Account settings changed. Reload and review.');
  if(typeof body.zone!=='string'||!body.zone.trim())throw Error('Choose a time zone.');
  // Without fill IDs, the same trade at another time would look like a new one.
  if(db.prepare(`SELECT 1 FROM csv_source_record_versions v JOIN csv_batch_records m ON m.source_record_version_id=v.id JOIN csv_import_batches b ON b.id=m.batch_id
    WHERE v.user_id=? AND v.provider='generic' AND v.source_account_key=? AND v.record_key LIKE 'details:%' AND b.status='active' LIMIT 1`).get(user,id))
   throw Error('Some saved trades have no fill IDs. Remove the saved files first, change the time zone, then import them again.');
  const definition=validateDefinition({...current,conventions:{...current.conventions,zone:body.zone.trim()}});
  const saved=changeGenericFormat(db,user,{profile:user,action:'create',name:reportFormatName(report.name,definition),definition});
  db.prepare('UPDATE csv_generic_accounts SET format_id=?,format_version=? WHERE user_id=? AND id=?').run(saved.id,saved.version,user,id);
  return getGenericAccount(db,user,id);
 }).immediate();
}
// Updating a pin is a settings-only transaction. The old revision and all
// batches remain immutable; only compatible future defaults carry forward.
export function changeGenericAccountRevision(db:Db,user:string,id:string,body:any,apply=false){
 if(body?.profile!==user)throw Error('Profile changed. Reload before saving.');
 return db.transaction(()=>{
  requireEnabled(db,user,readAccount(db,user,id)?.provider_key);
  const detail=getGenericAccount(db,user,id).account;
  const previous=detail.format,target=detail.latestFormat;
  if(body.formatId!==previous.id||body.expectedVersion!==previous.version||body.targetVersion!==target.version||
    target.archived||target.version<=previous.version)throw Error('The available format revision changed. Reload and review.');
  const before=previous.definition,after=target.definition;
  const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
  const definitionChanged=!same(before,after);
  const dateChanged=before.conventions.dateFormat!==after.conventions.dateFormat||before.conventions.zone!==after.conventions.zone;
  const fixedValues=validateFixedValues(after,Object.fromEntries(Object.entries(detail.fixedValues).filter(([key])=>
   after.mapping[key]?.mode==='fixed'&&!(dateChanged&&['entryTime','exitTime'].includes(key)))));
  const sameRateBasis=same(before.mapping.instrument,after.mapping.instrument)&&same(before.mapping.quantity,after.mapping.quantity);
  const marketRates=validateMarketRates(after.mapping,sameRateBasis?Object.fromEntries(Object.entries(detail.marketRates).map(([market,values])=>
   [market,Object.fromEntries(Object.entries(values).filter(([key])=>after.mapping[key]?.mode==='market'))])):{});
  const removedFixedValues=Object.keys(detail.fixedValues).filter(k=>!Object.hasOwn(fixedValues,k));
  const removedRateCount=Object.values(detail.marketRates).reduce((n,v)=>n+Object.keys(v).length,0)-
   Object.values(marketRates as MarketRates).reduce((n,v)=>n+Object.keys(v).length,0);
  const watch=db.prepare("SELECT mode FROM csv_folder_watches WHERE user_id=? AND provider='generic' AND source_account_key=?").get(user,id) as {mode:string}|undefined;
  const pauseAutomatic=definitionChanged&&watch?.mode==='browser';
  const token=hash([user,id,previous,target,detail.fixedValues,detail.marketRates,fixedValues,marketRates,watch?.mode??null]);
  const summary={profile:user,accountId:id,fromVersion:previous.version,toVersion:target.version,fromName:previous.name,toName:target.name,
   definitionChanged,changedFields:Object.keys(after.mapping).filter(k=>!same(before.mapping[k],after.mapping[k])),
   changedConventions:Object.keys(after.conventions).filter(k=>!same(before.conventions[k],after.conventions[k])),
   headersChanged:!same(before.headers,after.headers)||before.delimiter!==after.delimiter,
   removedFixedValues,removedRateCount,pauseAutomatic,token};
  if(!apply)return summary;
  if(body.token!==token)throw Error('Revision preview changed. Reload and review before saving.');
  db.prepare('UPDATE csv_generic_accounts SET format_version=?,fixed_values_json=?,market_rates_json=? WHERE user_id=? AND id=?')
   .run(target.version,JSON.stringify(fixedValues),JSON.stringify(marketRates),user,id);
  if(pauseAutomatic)db.prepare("UPDATE csv_folder_watches SET mode='manual',enabled=0,browser_owner=NULL,last_scan_at=NULL,last_error=NULL WHERE user_id=? AND provider='generic' AND source_account_key=?").run(user,id);
  return {...summary,saved:true,account:getGenericAccount(db,user,id).account};
 }).immediate();
}

// Everything that determines which execution a row describes. Cost, P/L and
// note mappings are deliberately absent.
const identityBasis=(d:any)=>JSON.stringify([['instrument','entryTime','exitTime','entryPrice','exitPrice','quantity','direction','tradeId'].map(key=>d.mapping[key]),
 d.conventions.decimal,d.conventions.dateFormat,d.conventions.zone]);
type SourceRecord={sourceRow:number;recordKey:string;payloadJson:string;payloadSha256:string;t:Payload};
type Resolved=SourceRecord&{key:string;identical:boolean};
// Exported IDs identify themselves. ID-less rows are paired with saved trades of
// the same execution: equal values first, then in file order. Rows left over are
// new trades; ones identical to another trade need confirmation.
function resolveRecords(ledger:ReturnType<typeof loadLedger>,records:SourceRecord[]):Resolved[]{
 const currentDetails=new Map<string,boolean>();
 for(const versionId of ledger.current.values()){const t=ledger.byId.get(versionId)!.t;currentDetails.set(detailsKey(t),!!t.tradeId);}
 type Slot={key:string;details:string;execution:string;active:boolean};
 const slots=new Map<string,Slot>();
 for(const {v,t} of ledger.byId.values())if(!t.tradeId&&!ledger.current.has(v.record_key))slots.set(v.record_key,{key:v.record_key,details:detailsKey(t),execution:executionKey(t),active:false});
 for(const [key,versionId] of ledger.current){const t=ledger.byId.get(versionId)!.t;if(!t.tradeId)slots.set(key,{key,details:detailsKey(t),execution:executionKey(t),active:true});}
 const saved=new Map<string,Slot[]>();
 for(const slot of slots.values()){
  const list=saved.get(slot.execution)??[];list.push(slot);saved.set(slot.execution,list);
 }
 const result=new Map<SourceRecord,Resolved>(),groups=new Map<string,SourceRecord[]>();
 for(const r of records){
  const details=detailsKey(r.t),other=currentDetails.get(details);
  if(other!==undefined&&other!==!!r.t.tradeId&&!(r.t.tradeId&&ledger.current.has(r.recordKey)))
   throw Error('An ID-less row overlaps an exported ID with identical trade details. Review both exports. No changes saved.');
  if(r.t.tradeId){result.set(r,{...r,key:r.recordKey,identical:false});continue;}
  const execution=executionKey(r.t),list=groups.get(execution)??[];list.push(r);groups.set(execution,list);
 }
 const taken=new Set(slots.keys());
 for(const [execution,rows] of groups){
  const free=saved.get(execution)??[],open=new Set(rows);
  for(const active of [true,false])for(const exact of [true,false])for(const r of [...open]){
   const details=detailsKey(r.t),at=free.findIndex(s=>s.active===active&&(!exact||s.details===details));
   if(at<0)continue;
   const [slot]=free.splice(at,1);open.delete(r);
   result.set(r,{...r,key:slot.key,identical:!active&&duplicate(r,rows)});
  }
  for(const r of open){
   let key=r.recordKey;for(let n=2;taken.has(key);n++)key=r.recordKey+'#'+n;
   taken.add(key);result.set(r,{...r,key,identical:duplicate(r,rows)});
  }
 }
 // Only the additional copies need confirmation, not the first one.
 function duplicate(r:SourceRecord,rows:SourceRecord[]){
  const details=detailsKey(r.t);
  return rows.some(o=>o!==r&&detailsKey(o.t)===details&&o.sourceRow<r.sourceRow);
 }
 return records.map(r=>result.get(r)!);
}

// Preview and apply re-plan from original bytes in the same immediate transaction.
export function importGenericFile(db:Db,user:string,body:any,apply=false){
 if(!body||body.profile!==user)throw Error('Profile changed. Reload before importing.');
 return db.transaction(()=>{
  const existing=validId(body.accountId)&&!body.newAccount?readAccount(db,user,body.accountId):undefined;
  let id:string,name:string,currency:string,providerKey='generic',definition:any,formatId:string|null=null,formatVersion:number|null=null,newFormatName:string|null=null;
  if(existing){
   id=existing.id;name=existing.name;currency=existing.currency_code;providerKey=existing.provider_key;
   requireEnabled(db,user,providerKey);
   formatId=existing.format_id;formatVersion=existing.format_version;
   if(body.format&&(body.format.id!==formatId||body.format.version!==formatVersion))throw Error('Use the account’s pinned format revision.');
   definition=checkedFormat(db,user,formatId,formatVersion);
  }else{
   const a=body.newAccount;
   if(body.accountId!==undefined||!validId(a?.id)||!cleanName(a.name,250)||typeof a.currency!=='string'||!/^[A-Z]{3}$/.test(a.currency))
    throw Error('Select an existing Generic CSV account or confirm a new account and currency.');
   id=a.id;name=a.name;currency=a.currency;providerKey=a.provider??'generic';
   if(providerKey!=='generic'&&!csvProvider(providerKey))throw Error('Choose a supported CSV provider.');
   requireEnabled(db,user,providerKey);
   if(db.prepare('SELECT 1 FROM csv_generic_accounts WHERE id=?').get(id))throw Error('Account identity already exists. Reload and select the saved account.');
   if((db.prepare('SELECT COUNT(*) FROM csv_generic_accounts WHERE user_id=?').pluck().get(user) as number)>=100)
    throw Error('This profile has reached the Generic CSV account limit (100).');
   const f=body.format,named=csvProvider(providerKey);
   if(named){
    // Known columns: only the source conventions vary between accounts.
    definition=validateDefinition(f?.definition);
    const kind=reportOf(definition),report=REPORTS[kind];
    if(!named.reports.includes(kind))throw Error('This is not a '+expectedFiles(named)+'.');
    if(Object.keys(definition.mapping).some(key=>JSON.stringify(definition.mapping[key])!==JSON.stringify(report.mapping[key])))throw Error('Invalid '+report.name+' report format.');
    newFormatName=reportFormatName(report.name,definition);
   }else if(validId(f?.id)&&Number.isInteger(f.version)){
    const active=allFormats(db,user).find(item=>item.id===f.id&&item.version===f.version&&!item.archived);
    if(!active)throw Error('The selected saved format changed. Refresh and review.');
    formatId=active.id;formatVersion=active.version;definition=active.definition;
   }else{
    if(!cleanName(f?.name,100))throw Error('Enter a name for the reviewed CSV format.');
    newFormatName=f.name;definition=validateDefinition(f.definition);
    const same=allFormats(db,user).find(item=>item.name.toLowerCase()===newFormatName!.toLowerCase());
    if(same&&(same.archived||same.name!==newFormatName||JSON.stringify(same.definition)!==JSON.stringify(definition)))
     throw Error('The saved format name is already in use. Choose or revise that format explicitly.');
   }
  }
  if(body.rememberFixedValues!==undefined&&typeof body.rememberFixedValues!=='boolean')throw Error('Invalid fixed value preference.');
  const remember=body.rememberFixedValues===true;
  const defaults=remember?validateFixedValues(definition,body.fixedValues??{},true):null;
  if(body.rememberMarketRates!==undefined&&typeof body.rememberMarketRates!=='boolean')throw Error('Invalid market rate preference.');
  const rememberRates=body.rememberMarketRates===true;
  const rates=validateMarketRates(definition.mapping,body.marketRates??(existing?storedMarketRates(definition,existing.market_rates_json):{}));
  const source=normalizeGenericFile(body.file,{account:name,currency,definition,fixedValues:defaults??body.fixedValues,marketRates:rates});
  if(!existing){
   const named=csvProvider(providerKey);
   if(named&&!named.reports.includes(source.reportType))throw Error('This is not a '+expectedFiles(named)+'.');
   if(!named&&source.reportType)throw Error('This is a '+REPORTS[source.reportType].name+' report. Import it under '+REPORTS[source.reportType].name+' or your prop firm.');
  }
  const sourceAccountName=existing?existing.source_account_name??existing.name:source.sourceAccountName??name;
  if(!cleanName(sourceAccountName,250))throw Error('The CSV source account name exceeds the supported length or contains control characters.');
  const scope=[user,provider,id,format],target={id,name,currency_code:currency};
  const ledger=loadLedger(db,user,target);
  if(!existing&&(ledger.versions.length||ledger.batches.length||ledger.rows.length))throw corrupt();
  const same=ledger.batches.find(b=>b.content_sha256===source.contentSha256);
  let batch:typeof same,replaced:typeof same;
  if(same){
   const unchanged=same.normalized_sha256===source.normalizedSha256;
   if(same.status==='active'){
    if(!unchanged)throw Error('This file is already imported with a different mapping or different costs. To import it again with the current settings, first remove it under Saved CSV files in the account settings. No changes saved.');
    batch=same;
   }else if(unchanged)throw Error('This file was excluded. Use explicit file restoration instead.');
   // Same bytes, corrected interpretation: replace the removed evidence.
   else replaced=same;
  }
  if(!batch&&(ledger.batches.length>=MAX_BATCHES||ledger.members.length+source.sourceRows>MAX_MEMBERSHIPS))throw Error('Account file history limit reached. Nothing saved.');
  const incoming=resolveRecords(ledger,source.records.map(r=>({...r,t:JSON.parse(r.payloadJson) as Payload})));
  const distinct=new Map(incoming.map(r=>[r.key,r]));
  const known=new Map(ledger.versions.map(v=>[v.record_key+' '+v.payload_sha256,v.id]));
  const added=[...new Map(incoming.map(r=>[r.key+' '+r.payloadSha256,r]))].filter(([k])=>!known.has(k)).map(([,r])=>r);
  if(ledger.stats.count+added.length>MAX_RECORDS||
     ledger.stats.bytes+added.reduce((n,r)=>n+Buffer.byteLength(r.payloadJson),0)>MAX_EVIDENCE)
   throw Error('Account normalized evidence limit reached. Nothing saved.');
  const newTrades=[...distinct.values()].filter(r=>!ledger.current.has(r.key));
  // A report that numbers its rows proves that equal ones are separate trades.
  const identicalTrades=source.distinctRows?0:newTrades.filter(r=>r.identical).length;
  // Trades another account already has. The owner decides once for each account.
  const overlaps=batch?[]:findOverlaps(db,user,id,newTrades.map(r=>projection(journalId(id,r.key),target,r.t)));
  const overlapChoices=savedOverlapChoices(db,user,id);
  const skippedTrades=skippedIds(overlaps,overlapChoices).size;
  // A later export with other values for a saved trade needs a decision. An
  // owner-deleted trade stays deleted; an edit is kept unless its source changed.
  const changes:{t:Payload;row:JournalRow;next:Projection;edited:boolean}[]=[];
  let deletedTrades=0;
  if(!batch)for(const r of distinct.values()){
   const currentId=ledger.current.get(r.key);
   if(!currentId)continue;
   const jid=journalId(id,r.key),row=ledger.journal.get(jid),before=ledger.byId.get(currentId)!.t,next=projection(jid,target,r.t);
   if(!row)deletedTrades++;
   else if(!sameProjection(row,next)&&detailsKey(before)!==detailsKey(r.t))
    changes.push({t:r.t,row,next,edited:!sameProjection(row,projection(jid,target,before))});
  }
  // Cost-only mapping changes are found trade by trade above. If the fields that
  // identify an execution changed, ID-less overlap cannot be recognized.
  const oldDefinitions=!batch&&existing&&existing.format_version>1&&ledger.batches.some(b=>b.status==='active'&&b.mapping_sha256!==source.mappingSha256)?
   (db.prepare('SELECT definition_json FROM csv_generic_formats WHERE user_id=? AND format_id=? AND version<?').pluck().all(user,existing.format_id,existing.format_version) as string[]).map(json=>validateDefinition(JSON.parse(json))):[];
  const changedDefinitions=oldDefinitions.filter(d=>identityBasis(d)!==identityBasis(definition));
  const revisionOverlapReview=changedDefinitions.length>0&&(
   source.records.some(r=>r.recordKey.startsWith('details:'))||[...ledger.current.keys()].some(key=>key.startsWith('details:'))||
   changedDefinitions.some(d=>JSON.stringify(d.mapping.tradeId)!==JSON.stringify(definition.mapping.tradeId)));
  const token=hash([user,id,name,currency,providerKey,formatId,formatVersion,newFormatName,definition,source.filename,source.contentSha256,source.mappingSha256,
    source.normalizedSha256,sourceAccountName,remember,existing?.fixed_values_json??null,rememberRates,rates,existing?.market_rates_json??null,ledger.fingerprint,overlaps,[...overlapChoices]]);
  const values=(p:Projection)=>({entryPrice:p.enter_price,exitPrice:p.exit_price,quantity:p.quantity,gross:p.gross_pl,net:p.manual_pl,fees:p.fees,commissions:p.commissions});
  const summary={profile:user,account:{id,name,currency,sourceAccountName,provider:providerKey},newAccount:!existing,fileStatus:batch?'already-saved':'new',
   sourceRows:source.sourceRows,distinctTrades:distinct.size,newTrades:newTrades.length,alreadySaved:distinct.size-newTrades.length,
   changedTrades:changes.length,editedChanges:changes.filter(c=>c.edited).length,identicalTrades,deletedTrades,skippedTrades,replacesRemovedFile:!!replaced,
   overlaps:overlaps.map(o=>({key:o.key,name:o.name,trades:o.ids.length,choice:overlapChoices.get(o.key)??null})),
   changes:changes.slice(0,50).map(c=>({instrument:c.t.instrument,entryTime:c.t.entryTime,edited:c.edited,before:values(c.row),after:values(c.next)})),
   token,revisionOverlapReview,results:[...distinct.values()].slice(0,10).map(r=>({row:r.sourceRow,...r.t}))};
  if(!apply)return summary;
  if(body.token!==token)throw Error('Preview changed. Review the latest import before saving.');
  if(changes.length&&!['update','keep'].includes(body.changedTrades))throw Error('Choose whether to update or keep the trades with different source details.');
  if(identicalTrades&&body.confirmIdentical!==true)throw Error('Confirm that the identical rows are separate trades.');
  const undecided=overlaps.filter(o=>!overlapChoices.has(o.key));
  for(const o of undecided){
   const choice=Object.hasOwn(body.overlapChoices??{},o.key)?body.overlapChoices[o.key]:null;
   if(choice!=='separate'&&choice!=='skip')throw Error('Choose whether the trades that are also in '+o.name+' are the same trades.');
   overlapChoices.set(o.key,choice);
  }
  const skip=skippedIds(overlaps,overlapChoices);
  const saveDefaults=()=>{
   if(defaults)db.prepare('UPDATE csv_generic_accounts SET fixed_values_json=? WHERE user_id=? AND id=?').run(JSON.stringify(defaults),user,id);
   if(rememberRates)db.prepare('UPDATE csv_generic_accounts SET market_rates_json=? WHERE user_id=? AND id=?').run(JSON.stringify(rates),user,id);
  };
  if(batch){saveDefaults();return {...summary,saved:true};} // no duplicate batch or journal write
  if(!existing){
   if(newFormatName){
    const saved=changeGenericFormat(db,user,{profile:user,action:'create',name:newFormatName,definition});
    formatId=saved.id;formatVersion=saved.version;
   }
   db.prepare('INSERT INTO csv_generic_accounts(id,user_id,name,source_account_name,currency_code,provider_key,format_id,format_version) VALUES(?,?,?,?,?,?,?,?)')
    .run(id,user,name,sourceAccountName,currency,providerKey,formatId,formatVersion);
  }
  saveDefaults();
  if(replaced&&db.prepare("DELETE FROM csv_import_batches WHERE id=? AND user_id=? AND status='excluded'").run(replaced.id,user).changes!==1)throw corrupt();
  // Import order decides which version applies, so it never runs backwards.
  const last=ledger.batches.at(-1)?.imported_at,importedAt=new Date(Math.max(Date.now(),last?Date.parse(last)+1:0)).toISOString();
  const batchId=randomUUID();
  db.prepare(`INSERT INTO csv_import_batches(id,user_id,provider,source_account_key,format,filename,content_sha256,byte_count,
   normalized_sha256,adapter_version,mapping_sha256,source_row_count,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
   .run(batchId,...scope,source.filename,source.contentSha256,source.byteCount,source.normalizedSha256,adapterVersion,source.mappingSha256,source.sourceRows,importedAt);
  const insertVersion=db.prepare(`INSERT INTO csv_source_record_versions(id,user_id,provider,source_account_key,format,record_key,payload_sha256,payload_json)
   VALUES(?,?,?,?,?,?,?,?)`);
  const member=db.prepare('INSERT INTO csv_batch_records(batch_id,source_record_version_id,user_id,provider,source_account_key,format,source_row) VALUES(?,?,?,?,?,?,?)');
  for(const r of incoming){
   const lookup=r.key+' '+r.payloadSha256;
   let versionId=known.get(lookup);
   if(!versionId){
    versionId=randomUUID();insertVersion.run(versionId,...scope,r.key,r.payloadSha256,r.payloadJson);known.set(lookup,versionId);
   }
   member.run(batchId,versionId,...scope,r.sourceRow);
  }
  if(replaced)db.prepare(`DELETE FROM csv_source_record_versions WHERE user_id=? AND provider=? AND source_account_key=? AND format=?
   AND NOT EXISTS(SELECT 1 FROM csv_batch_records m WHERE m.source_record_version_id=csv_source_record_versions.id)`).run(...scope);
  const write=journalWriter(db,user);
  for(const o of undecided)saveOverlapChoice(db,user,id,o.key,overlapChoices.get(o.key)!);
  // A skipped trade keeps its file evidence without a journal row, like a deleted one.
  for(const r of newTrades)if(!skip.has(journalId(id,r.key)))write.insert(projection(journalId(id,r.key),target,r.t),r.t.notes);
  if(body.changedTrades==='update')for(const c of changes)write.update(c.next);
  for(const r of distinct.values()){
   const row=ledger.journal.get(journalId(id,r.key)),currentId=ledger.current.get(r.key);
   if(row&&currentId)write.refreshNote(row,ledger.byId.get(currentId)!.t.notes,r.t.notes);
  }
  db.prepare("DELETE FROM csv_folder_pending_files WHERE user_id=? AND provider='generic' AND source_account_key=? AND content_sha256=?").run(user,id,source.contentSha256);
  joinMovedTradeZella(db,user);
  return {...summary,skippedTrades:skip.size,saved:true,batchId};
 }).immediate();
}
