import {createHash,randomUUID} from 'node:crypto';
import type {Db} from '../db/connection';
import {normalizeGenericFile,type CompleteGenericTrade} from './GenericCsvSource';
import {validateFixedValues,storedFixedValues} from './GenericCsvFixedValues';
import {genericAvailability} from './CsvImportAvailability';
import {changeGenericFormat,listGenericFormats} from './GenericCsvFormats';

const provider='generic',format='completed-trade',adapterVersion='generic-completed-v1';
const MAX_RECORDS=50000,MAX_BATCHES=5000,MAX_MEMBERSHIPS=250000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const hash=(v:unknown)=>sha(JSON.stringify(v));
const validId=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v);
const cleanName=(v:unknown,max:number):v is string=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const {validateDefinition}=require('../../../client/utils/genericCsvFormats.js');
const {validateMarketRates,marketRateKeys,fixedNumberValue}=require('../../../client/utils/genericCsvPreview.js');
type MarketRates=Record<string,Partial<Record<'fees'|'commissions',string>>>;
function storedMarketRates(definition:any,json:string):MarketRates{
 try{return validateMarketRates(definition.mapping,JSON.parse(json));}catch{throw Error('Saved market rates are invalid. Review account settings.');}
}
export type Account={id:string;user_id:string;name:string;source_account_name:string|null;currency_code:string;format_id:string;format_version:number;fixed_values_json:string;market_rates_json:string};
type Version={id:string;record_key:string;payload_json:string;payload_sha256:string;protected_pre_provenance:number;active:number};
type Batch={id:string;format:string;filename:string;status:string;content_sha256:string;byte_count:number;normalized_sha256:string;mapping_sha256:string;adapter_version:string;source_row_count:number};
export type JournalRow={id:string;ticker:string;enter_time:string;exit_time:string;enter_price:number;exit_price:number;quantity:number;manual_pl:number;gross_pl:number;fees:number;commissions:number;currency_code:string;account:string;tradovate_source:string;broker_connection_id:string|null;projectx_source:string|null;projectx_trade_id:string|null;csv_test_account_id:string|null};
export type Payload=Omit<CompleteGenericTrade,'row'>;
export const projection=(id:string,account:Account|{name:string},t:Payload):JournalRow=>({
 id,ticker:t.instrument,enter_time:t.entryTime,exit_time:t.exitTime,enter_price:t.entryPrice,exit_price:t.exitPrice,
 quantity:t.direction==='Short'?-t.quantity:t.quantity,manual_pl:t.net,gross_pl:t.gross,fees:t.fees,commissions:t.commissions,
 currency_code:t.currency,account:account.name,tradovate_source:'generic-csv',broker_connection_id:null,projectx_source:null,projectx_trade_id:null,csv_test_account_id:null
});
export const journalId=(accountId:string,key:string)=>'gcsv:'+accountId+':'+sha(key);
const detailsKey=(t:Payload)=>hash([t.instrument,t.entryTime,t.exitTime,t.entryPrice,t.exitPrice,t.quantity,t.direction,t.gross,t.net,t.fees,t.commissions,t.totalCost,t.currency]);
export const recordKey=(t:Payload)=>t.tradeId?'id:'+hash(t.tradeId):'details:'+detailsKey(t);
export const sameProjection=(actual:JournalRow|undefined,expected:JournalRow)=>!!actual&&Object.entries(expected).every(([key,value])=>actual[key as keyof JournalRow]===value);
const corrupt=()=>Error('Stored Generic CSV evidence or journal differs from its saved import. Review the account before importing. No changes saved.');
export function readAccount(db:Db,user:string,id:string){
 return db.prepare('SELECT id,user_id,name,source_account_name,currency_code,format_id,format_version,fixed_values_json,market_rates_json FROM csv_generic_accounts WHERE user_id=? AND id=?').get(user,id) as Account|undefined;
}
export function listGenericAccounts(db:Db,user:string){
 const accounts=db.prepare(`SELECT a.id,a.name,COALESCE(a.source_account_name,a.name) AS sourceAccountName,a.currency_code AS currency,a.format_id AS formatId,a.format_version AS formatVersion,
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
 return {profile:user,account:{id:a.id,name:a.name,currency:a.currency_code,sourceAccountName:a.source_account_name??a.name,latestFormat,marketRates,markets:[...new Set([...Object.keys(marketRates),...markets])].sort(),fixedValues:storedFixedValues(definition,a.fixed_values_json),format:{id:a.format_id,version:a.format_version,name:row.name,
  archived:!!row.archived,definition}}};
}

// Save explicit defaults only. The pinned revision and previous values are a
// compare-and-set guard against editing stale account settings in another tab.
export function saveGenericFixedValues(db:Db,user:string,id:string,body:any){
 if(body?.profile!==user)throw Error('Profile changed. Reload before saving.');
 return db.transaction(()=>{
  if(!genericAvailability(db,user).enabled)throw Error('Enable Generic CSV import first.');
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
  if(!genericAvailability(db,user).enabled)throw Error('Enable Generic CSV import first.');
  const detail=getGenericAccount(db,user,id).account,mapping=detail.format.definition.mapping;
  if(body.formatId!==detail.format.id||body.formatVersion!==detail.format.version||
    JSON.stringify(validateMarketRates(mapping,body.expectedMarketRates))!==JSON.stringify(detail.marketRates))throw Error('Account settings changed. Reload and review.');
  const rates=validateMarketRates(mapping,body.marketRates);
  db.prepare('UPDATE csv_generic_accounts SET market_rates_json=? WHERE user_id=? AND id=?').run(JSON.stringify(rates),user,id);
  return getGenericAccount(db,user,id);
 }).immediate();
}
// Updating a pin is a settings-only transaction. The old revision and all
// batches remain immutable; only compatible future defaults carry forward.
export function changeGenericAccountRevision(db:Db,user:string,id:string,body:any,apply=false){
 if(body?.profile!==user)throw Error('Profile changed. Reload before saving.');
 return db.transaction(()=>{
  if(!genericAvailability(db,user).enabled)throw Error('Enable Generic CSV import first.');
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

// Preview and apply re-plan from original bytes in the same immediate transaction.
export function importGenericFile(db:Db,user:string,body:any,apply=false){
 if(!body||body.profile!==user)throw Error('Profile changed. Reload before importing.');
 return db.transaction(()=>{
  if(!genericAvailability(db,user).enabled)throw Error('Enable Generic CSV import in provider settings first.');
  const existing=validId(body.accountId)&&!body.newAccount?readAccount(db,user,body.accountId):undefined;
  let id:string,name:string,currency:string,definition:any,formatId:string|null=null,formatVersion:number|null=null,newFormatName:string|null=null;
  if(existing){
   id=existing.id;name=existing.name;currency=existing.currency_code;
   formatId=existing.format_id;formatVersion=existing.format_version;
   if(body.format&&(body.format.id!==formatId||body.format.version!==formatVersion))throw Error('Use the account’s pinned format revision.');
   definition=checkedFormat(db,user,formatId,formatVersion);
  }else{
   const a=body.newAccount;
   if(body.accountId!==undefined||!validId(a?.id)||!cleanName(a.name,250)||typeof a.currency!=='string'||!/^[A-Z]{3}$/.test(a.currency))
    throw Error('Select an existing Generic CSV account or confirm a new account and currency.');
   id=a.id;name=a.name;currency=a.currency;
   if(db.prepare('SELECT 1 FROM csv_generic_accounts WHERE id=?').get(id))throw Error('Account identity already exists. Reload and select the saved account.');
   if((db.prepare('SELECT COUNT(*) FROM csv_generic_accounts WHERE user_id=?').pluck().get(user) as number)>=100)
    throw Error('This profile has reached the Generic CSV account limit (100).');
   const f=body.format;
   if(validId(f?.id)&&Number.isInteger(f.version)){
    const active=listGenericFormats(db,user).formats.find(item=>item.id===f.id&&item.version===f.version&&!item.archived);
    if(!active)throw Error('The selected saved format changed. Refresh and review.');
    formatId=active.id;formatVersion=active.version;definition=active.definition;
   }else{
    if(!cleanName(f?.name,100))throw Error('Enter a name for the reviewed CSV format.');
    newFormatName=f.name;definition=validateDefinition(f.definition);
    const same=listGenericFormats(db,user).formats.find(item=>item.name.toLowerCase()===newFormatName!.toLowerCase());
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
  const sourceAccountName=existing?existing.source_account_name??existing.name:source.sourceAccountName??name;
  if(!cleanName(sourceAccountName,250))throw Error('The CSV source account name exceeds the supported length or contains control characters.');
  const scope=[user,provider,id,format];
  // Bound data materialized from previously accepted imports before reading it.
  const stats=db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(CAST(payload_json AS BLOB))),0) AS bytes
   FROM csv_source_record_versions WHERE user_id=? AND provider=? AND source_account_key=? AND format=?`).get(...scope) as {count:number;bytes:number};
  if(stats.count>MAX_RECORDS||stats.bytes>64*1024*1024)throw corrupt();
  const versions=db.prepare(`SELECT v.id,v.record_key,v.payload_json,v.payload_sha256,v.protected_pre_provenance,
   EXISTS(SELECT 1 FROM csv_batch_records m JOIN csv_import_batches b ON b.id=m.batch_id
     WHERE m.source_record_version_id=v.id AND b.status='active') AS active
   FROM csv_source_record_versions v WHERE user_id=? AND provider=? AND source_account_key=? AND format=? ORDER BY v.record_key,v.id`).all(...scope) as Version[];
  const batches=db.prepare(`SELECT id,format,filename,status,content_sha256,byte_count,normalized_sha256,mapping_sha256,adapter_version,source_row_count
   FROM csv_import_batches WHERE user_id=? AND provider=? AND source_account_key=? ORDER BY id LIMIT ?`).all(user,provider,id,MAX_BATCHES+1) as Batch[];
  if(batches.length>MAX_BATCHES||batches.some(b=>b.format!==format))throw corrupt();
  const count=db.prepare('SELECT COUNT(*) FROM csv_batch_records WHERE user_id=? AND provider=? AND source_account_key=?').pluck().get(user,provider,id) as number;
  if(count>MAX_MEMBERSHIPS)throw corrupt();
  if(!existing&&(versions.length||batches.length||count))throw corrupt();
  const batch=batches.find(b=>b.content_sha256===source.contentSha256);
  if(batch){
   if(batch.status!=='active')throw Error('This file was excluded. Use explicit file restoration instead.');
   const members=db.prepare(`SELECT m.source_row,v.payload_sha256 FROM csv_batch_records m
     JOIN csv_source_record_versions v ON v.id=m.source_record_version_id WHERE m.batch_id=? ORDER BY m.source_row`).all(batch.id) as {source_row:number;payload_sha256:string}[];
   if(batch.format!==format||batch.byte_count!==source.byteCount||batch.normalized_sha256!==source.normalizedSha256||
      batch.mapping_sha256!==source.mappingSha256||batch.adapter_version!==adapterVersion||batch.source_row_count!==source.sourceRows||
      hash(members.map(m=>[m.source_row,m.payload_sha256]))!==source.normalizedSha256)throw corrupt();
  }else if(batches.length>=MAX_BATCHES||count+source.sourceRows>MAX_MEMBERSHIPS)throw Error('Account file history limit reached. Nothing saved.');
  const journalRows=db.prepare(`SELECT id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,fees,commissions,
   currency_code,account,tradovate_source,broker_connection_id,projectx_source,projectx_trade_id,csv_test_account_id FROM trades
   WHERE user_id=? AND id LIKE ? ORDER BY id LIMIT ?`).all(user,'gcsv:'+id+':%',MAX_RECORDS+1) as JournalRow[];
  const journal=new Map(journalRows.map(row=>[row.id,row]));
  if(journal.size>MAX_RECORDS)throw corrupt();
  const byKey=new Map<string,Version>(),byDetails=new Map<string,{hasIdless:boolean;hasId:boolean}>();
  function checkDetails(t:Payload){
   const k=detailsKey(t),prior=byDetails.get(k);
   if(prior&&(t.tradeId?prior.hasIdless:prior.hasId))
    throw Error('An ID-less row overlaps an exported ID with identical trade details. Review both exports. No changes saved.');
   byDetails.set(k,{hasIdless:(prior?.hasIdless??false)||!t.tradeId,hasId:(prior?.hasId??false)||!!t.tradeId});
  }
  const supported=new Set<string>();
  for(const v of versions){
   const t=JSON.parse(v.payload_json) as Payload;
   if(v.protected_pre_provenance||sha(v.payload_json)!==v.payload_sha256||recordKey(t)!==v.record_key||t.currency!==currency||byKey.has(v.record_key))throw corrupt();
   byKey.set(v.record_key,v);checkDetails(t);
   if(v.active){
    const jid=journalId(id,v.record_key);supported.add(jid);
    if(!sameProjection(journal.get(jid),projection(jid,{name},t)))throw corrupt();
   }
  }
  if(journalRows.some(row=>!supported.has(row.id)))throw corrupt();
  const distinct=new Map<string,typeof source.records[number]>();
  for(const r of source.records){
   const prior=byKey.get(r.recordKey);
   if(prior&&prior.payload_sha256!==r.payloadSha256)throw Error('A previously imported trade identity has different source details. Review the conflicting export. No changes saved.');
   if(!prior)checkDetails(JSON.parse(r.payloadJson));
   distinct.set(r.recordKey,r);
  }
  if(stats.count+[...distinct.keys()].filter(k=>!byKey.has(k)).length>MAX_RECORDS||
     stats.bytes+[...distinct.values()].filter(r=>!byKey.has(r.recordKey)).reduce((n,r)=>n+Buffer.byteLength(r.payloadJson),0)>64*1024*1024)
   throw Error('Account normalized evidence limit reached. Nothing saved.');
  const newTrades=[...distinct.values()].filter(r=>!byKey.get(r.recordKey)?.active);
  // Rate changes can change ID-less fallback identities. Do not infer a new
  // identity from changed economics during automatic import. Unrelated new
  // markets do not invalidate earlier market evidence.
  const rateKeys=marketRateKeys(definition.mapping) as ('fees'|'commissions')[];
  const idlessMarkets=new Set(source.records.filter(r=>r.recordKey.startsWith('details:')).map(r=>(JSON.parse(r.payloadJson) as Payload).instrument));
  const marketOverlapReview=rateKeys.length>0&&versions.some(v=>{
   const prior=JSON.parse(v.payload_json) as Payload;
   return idlessMarkets.has(prior.instrument)&&rateKeys.some(key=>{
    const expected=fixedNumberValue(rates[prior.instrument][key])*prior.quantity;
    return expected!==prior[key];
   });
  });
  // When a format definition has changed, historical mapping evidence may no
  // longer describe the same identity. Stable, unchanged exported IDs remain
  // subject to the existing conflict checks; otherwise require human review.
  const oldDefinitions=existing&&existing.format_version>1&&batches.some(b=>b.mapping_sha256!==source.mappingSha256)?
   (db.prepare('SELECT definition_json FROM csv_generic_formats WHERE user_id=? AND format_id=? AND version<?').pluck().all(user,existing.format_id,existing.format_version) as string[]).map(json=>validateDefinition(JSON.parse(json))):[];
  const changedDefinitions=oldDefinitions.filter(d=>JSON.stringify(d)!==JSON.stringify(definition));
  const revisionOverlapReview=changedDefinitions.length>0&&(
   source.records.some(r=>r.recordKey.startsWith('details:'))||versions.some(v=>v.record_key.startsWith('details:'))||
   changedDefinitions.some(d=>JSON.stringify(d.mapping.tradeId)!==JSON.stringify(definition.mapping.tradeId)));
  const token=hash([user,id,name,currency,formatId,formatVersion,newFormatName,definition,source.filename,source.contentSha256,source.mappingSha256,
    source.normalizedSha256,sourceAccountName,remember,existing?.fixed_values_json??null,rememberRates,rates,existing?.market_rates_json??null,batches,versions.map(v=>[v.id,v.record_key,v.payload_sha256,v.active]),count,journalRows]);
  const summary={profile:user,account:{id,name,currency,sourceAccountName},newAccount:!existing,fileStatus:batch?'already-saved':'new',
   sourceRows:source.sourceRows,distinctTrades:distinct.size,newTrades:newTrades.length,alreadySaved:distinct.size-newTrades.length,
   token,marketOverlapReview,revisionOverlapReview,results:[...distinct.values()].slice(0,10).map(r=>({row:r.sourceRow,...JSON.parse(r.payloadJson)}))};
  if(!apply)return summary;
  if(body.token!==token)throw Error('Preview changed. Review the latest import before saving.');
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
   db.prepare('INSERT INTO csv_generic_accounts(id,user_id,name,source_account_name,currency_code,format_id,format_version) VALUES(?,?,?,?,?,?,?)')
    .run(id,user,name,sourceAccountName,currency,formatId,formatVersion);
  }
  saveDefaults();
  const batchId=randomUUID();
  db.prepare(`INSERT INTO csv_import_batches(id,user_id,provider,source_account_key,format,filename,content_sha256,byte_count,
   normalized_sha256,adapter_version,mapping_sha256,source_row_count) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
   .run(batchId,...scope,source.filename,source.contentSha256,source.byteCount,source.normalizedSha256,adapterVersion,source.mappingSha256,source.sourceRows);
  const insertVersion=db.prepare(`INSERT INTO csv_source_record_versions(id,user_id,provider,source_account_key,format,record_key,payload_sha256,payload_json)
   VALUES(?,?,?,?,?,?,?,?)`);
  const member=db.prepare('INSERT INTO csv_batch_records(batch_id,source_record_version_id,user_id,provider,source_account_key,format,source_row) VALUES(?,?,?,?,?,?,?)');
  const ids=new Map([...byKey].map(([key,v])=>[key,v.id]));
  for(const r of source.records){
   let versionId=ids.get(r.recordKey);
   if(!versionId){
    versionId=randomUUID();insertVersion.run(versionId,...scope,r.recordKey,r.payloadSha256,r.payloadJson);ids.set(r.recordKey,versionId);
   }
   member.run(batchId,versionId,...scope,r.sourceRow);
  }
  const insertTrade=db.prepare(`INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,manual_pl,gross_pl,
   fees,commissions,currency_code,account,tradovate_source,comments) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for(const r of newTrades){
   const t=JSON.parse(r.payloadJson) as Payload,p=projection(journalId(id,r.recordKey),{name},t);
   insertTrade.run(p.id,user,p.ticker,p.enter_time,p.exit_time,p.enter_price,p.exit_price,p.quantity,p.manual_pl,p.gross_pl,
    p.fees,p.commissions,p.currency_code,p.account,p.tradovate_source,t.notes??'');
  }
  db.prepare("DELETE FROM csv_folder_pending_files WHERE user_id=? AND provider='generic' AND source_account_key=? AND content_sha256=?").run(user,id,source.contentSha256);
  return {...summary,saved:true,batchId};
 }).immediate();
}
