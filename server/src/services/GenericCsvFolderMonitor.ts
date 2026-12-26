import {createHash} from 'node:crypto';
import type {Db} from '../db/connection';
import {csvProviderEnabled} from './CsvImportAvailability';
import {genericMappingDigest} from './GenericCsvSource';
import {getGenericAccount,readAccount,importGenericFile} from './GenericCsvImport';

const {MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES}=require('../../../client/utils/csvImportSandbox.js') as {MAX_BYTES:number;MAX_STAGED_BYTES:number;MAX_STAGED_FILES:number};
const {parseGenericCsv,columnHints,discoverMarkets}=require('../../../client/utils/genericCsvPreview.js');
const {csvProvider,contractRates}=require('../../../client/utils/csvProviders.js');
const accountEnabled=(db:Db,user:string,id:string)=>{const a=readAccount(db,user,id);return !!a&&csvProviderEnabled(db,user,a.provider_key);};
const provider='generic',where="user_id=? AND provider='generic' AND source_account_key=?";
const digestPattern=/^[0-9a-f]{64}$/,ownerPattern=/^[0-9a-f]{32}$/;
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const now=()=>new Date().toISOString();
type Watch={source_account_key:string;mode:string;enabled:number;browser_owner:string|null;last_scan_at:string|null};
type Pending={filename:string;content_sha256:string;byte_count:number;payload:Buffer|null;status:string;message:string|null;first_seen_at:string};
const validOwner=(v:unknown):v is string=>typeof v==='string'&&ownerPattern.test(v);
const validDigest=(v:unknown):v is string=>typeof v==='string'&&digestPattern.test(v);
function accountFor(db:Db,user:string,body:any){
 if(body?.profile!==user||typeof body.sourceAccount!=='string'||!readAccount(db,user,body.sourceAccount))throw Error('Choose an existing Generic CSV account.');
 return body.sourceAccount as string;
}
const watchFor=(db:Db,user:string,id:string)=>db.prepare('SELECT * FROM csv_folder_watches WHERE '+where).get(user,id) as Watch|undefined;
function active(w:Watch|undefined){
 const age=Date.now()-Date.parse(w?.last_scan_at??'');
 return !!w&&w.mode==='browser'&&w.enabled===1&&validOwner(w.browser_owner)&&Number.isFinite(age)&&age>=0&&age<=30000;
}
const owns=(db:Db,user:string,id:string,owner:unknown)=>{const w=watchFor(db,user,id);return active(w)&&validOwner(owner)&&w!.browser_owner===owner&&accountEnabled(db,user,id);};
const hasBatch=(db:Db,user:string,id:string,digest:string)=>!!db.prepare('SELECT 1 FROM csv_import_batches WHERE '+where+' AND content_sha256=?').get(user,id,digest);
const prune=(db:Db,user:string,id:string)=>db.prepare(`DELETE FROM csv_folder_pending_files WHERE ${where} AND EXISTS(SELECT 1 FROM csv_import_batches b
 WHERE b.user_id=csv_folder_pending_files.user_id AND b.provider=csv_folder_pending_files.provider AND b.source_account_key=csv_folder_pending_files.source_account_key
 AND b.content_sha256=csv_folder_pending_files.content_sha256)`).run(user,id);
function pendingFor(db:Db,user:string,id:string){
 return db.prepare(`SELECT content_sha256,filename,byte_count,status,message,first_seen_at FROM csv_folder_pending_files p WHERE ${where} AND status<>'ignored' AND NOT EXISTS(
 SELECT 1 FROM csv_import_batches b WHERE b.user_id=p.user_id AND b.provider=p.provider AND b.source_account_key=p.source_account_key AND b.content_sha256=p.content_sha256)
 ORDER BY first_seen_at,content_sha256`).all(user,id) as Pending[];
}
export function listGenericFolderWatches(db:Db,user:string){
 const rows=db.prepare("SELECT * FROM csv_folder_watches WHERE user_id=? AND provider='generic' ORDER BY source_account_key").all(user) as Watch[];
 return {profile:user,watches:rows.filter(w=>!!readAccount(db,user,w.source_account_key)).map(w=>({
  account:w.source_account_key,mode:w.mode==='browser'?'browser':'manual',enabled:active(w)&&accountEnabled(db,user,w.source_account_key),lastScan:w.last_scan_at,
  pending:pendingFor(db,user,w.source_account_key).map(p=>({digest:p.content_sha256,filename:p.filename,bytes:p.byte_count,status:p.status,message:p.message,firstSeen:p.first_seen_at,reviewable:true}))
 }))};
}
export function setGenericFolderMode(db:Db,user:string,body:any){
 const id=accountFor(db,user,body);
 if(!['manual','browser'].includes(body.mode)||!accountEnabled(db,user,id))throw Error('Choose Manual or Browser import.');
 db.transaction(()=>{
  if(!watchFor(db,user,id)&&Number(db.prepare('SELECT COUNT(*) FROM csv_folder_watches').pluck().get())>=64)throw Error('Folder monitoring limit reached.');
  db.prepare(`INSERT INTO csv_folder_watches(user_id,provider,source_account_key,mode,enabled) VALUES(?,?,?,?,0)
   ON CONFLICT(user_id,provider,source_account_key) DO UPDATE SET mode=excluded.mode,enabled=0,browser_owner=NULL,folder_key=NULL,root_key=NULL,last_scan_at=NULL,last_error=NULL`).run(user,provider,id,body.mode);
 }).immediate();
 return listGenericFolderWatches(db,user);
}
export function startGenericBrowserWatch(db:Db,user:string,body:any){
 const id=accountFor(db,user,body),w=watchFor(db,user,id);
 if(!validOwner(body.browserOwner)||!accountEnabled(db,user,id)||w?.mode!=='browser')throw Error('Enable automatic browser import first.');
 if(active(w)&&w.browser_owner!==body.browserOwner)throw Error('Another browser is monitoring this account.');
 db.prepare(`UPDATE csv_folder_watches SET enabled=1,browser_owner=?,last_scan_at=? WHERE ${where} AND mode='browser'`).run(body.browserOwner,now(),user,id);
 return listGenericFolderWatches(db,user);
}
export function checkGenericBrowserWatch(db:Db,user:string,body:any){
 const id=accountFor(db,user,body),allowed=owns(db,user,id,body.browserOwner);
 if(allowed)db.prepare(`UPDATE csv_folder_watches SET last_scan_at=? WHERE ${where} AND browser_owner=?`).run(now(),user,id,body.browserOwner);
 return {profile:user,account:id,allowed};
}
function reservePending(db:Db,user:string,id:string,name:string,bytes:Buffer,digest:string,message:string){
 const total=db.prepare("SELECT COUNT(*) n,COALESCE(SUM(byte_count),0) bytes FROM csv_folder_pending_files WHERE status<>'ignored'").get() as {n:number;bytes:number};
 const local=db.prepare("SELECT COUNT(*) n,COALESCE(SUM(byte_count),0) bytes FROM csv_folder_pending_files WHERE "+where+" AND status<>'ignored'").get(user,id) as {n:number;bytes:number};
 if(total.n>=400||local.n>=MAX_STAGED_FILES||total.bytes+bytes.length>64*1024*1024||local.bytes+bytes.length>MAX_STAGED_BYTES)throw Error('Pending CSV queue is full. Review or ignore earlier files first.');
 db.prepare(`INSERT INTO csv_folder_pending_files(user_id,provider,source_account_key,content_sha256,filename,byte_count,payload,kind,status,message)
 VALUES(?,?,?,?,?,?,?,'manual','review',?)`).run(user,provider,id,digest,name,bytes.length,bytes,message.slice(0,500));
}
export function ingestGenericBrowserFiles(db:Db,user:string,body:any){
 const id=accountFor(db,user,body);
 if(!owns(db,user,id,body.browserOwner))throw Error('Browser import is no longer active for this account.');
 if(!Array.isArray(body.files)||!body.files.length||body.files.length>MAX_STAGED_FILES)throw Error('Choose a bounded CSV batch.');
 let total=0;
 const files=body.files.map((f:any)=>{
  if(typeof f?.name!=='string'||!f.name.length||f.name.length>255||/[\\/\x00-\x1f\x7f]/.test(f.name)||!f.name.toLowerCase().endsWith('.csv')||f.name.startsWith('.')||f.name.startsWith('~')||
     typeof f.base64!=='string'||f.base64.length>4*Math.ceil(MAX_BYTES/3))throw Error('Invalid CSV file.');
  const bytes=Buffer.from(f.base64,'base64');
  if(!bytes.length||bytes.length>MAX_BYTES||bytes.toString('base64')!==f.base64)throw Error('Invalid CSV file bytes.');
  total+=bytes.length;if(total>MAX_STAGED_BYTES)throw Error('CSV batch is too large.');
  return {name:f.name as string,bytes,base64:f.base64 as string};
 });
 const imported=db.transaction(()=>{
 let imported=false;
 // Roll back the entire bounded upload if the queue cannot accept a file.
 // Each successful file retains the normal independent provenance batch.
 for(const f of files){
  const didImport=(()=>{
   if(!owns(db,user,id,body.browserOwner))throw Error('Browser import is no longer active for this account.');
   prune(db,user,id);
   const digest=hash(f.bytes);
   if(hasBatch(db,user,id,digest)||db.prepare('SELECT 1 FROM csv_folder_pending_files WHERE '+where+' AND content_sha256=?').get(user,id,digest))return false;
   try{
    const detail=getGenericAccount(db,user,id).account;
    let marketRates=detail.marketRates;
    const mapping=detail.format.definition.mapping as Record<string,{mode:string;column?:string}>;
    const fixedKeys=Object.keys(mapping).filter(k=>mapping[k].mode==='fixed');
    if(fixedKeys.some(k=>!detail.fixedValues[k]))throw Error('This format needs fixed values. Open account settings or the import wizard to provide them.');
    const table=parseGenericCsv(new TextDecoder('utf-8',{fatal:true}).decode(f.bytes));
    if(csvProvider(detail.provider))marketRates=contractRates(marketRates,discoverMarkets(table,mapping));
    const hints=columnHints(table);
    if(hints.multipleAccounts||hints.account&&hints.account!==detail.sourceAccountName)throw Error('The source account differs from this account. Review before importing.');
    // Changed costs are found trade by trade in the preview. A fixed value that
    // is part of the execution itself still needs deliberate file review.
    const identityFixed=fixedKeys.some(k=>['instrument','entryTime','exitTime','entryPrice','exitPrice','quantity','direction','tradeId'].includes(k));
    if(identityFixed&&(mapping.tradeId?.mode!=='column'||table.rows.some((row:any)=>!String(row[mapping.tradeId.column!]??'').trim()))){
     const usedRates=Object.fromEntries(discoverMarkets(table,mapping).filter((market:string)=>Object.hasOwn(detail.marketRates,market)).map((market:string)=>[market,detail.marketRates[market]]));
     const digest=genericMappingDigest(detail.format.definition,detail.fixedValues,detail.currency,usedRates);
     if(db.prepare('SELECT 1 FROM csv_import_batches WHERE '+where+" AND status='active' AND mapping_sha256<>? LIMIT 1").get(user,id,digest))
      throw Error('Fixed values differ from earlier imports without reliable trade IDs. Review overlap before saving this file.');
    }
    const request={profile:user,accountId:id,format:{id:detail.format.id,version:detail.format.version},file:{name:f.name,base64:f.base64},fixedValues:detail.fixedValues,marketRates};
    const preview=importGenericFile(db,user,request);
    if(preview.revisionOverlapReview)throw Error('The saved format revision differs from earlier import evidence. Review possible overlap before saving this file.');
    if(preview.changedTrades)throw Error(preview.changedTrades+(preview.changedTrades===1?' saved trade has':' saved trades have')+' different source details in this file. Review the changes before saving.');
    if(preview.identicalTrades)throw Error('This file contains identical rows without trade IDs. Confirm that they are separate trades.');
    const shared=preview.overlaps.find(o=>!o.choice);
    if(shared)throw Error(shared.trades+(shared.trades===1?' trade is':' trades are')+' also in '+shared.name+'. Review whether they are the same trades. RR remembers your answer.');
    importGenericFile(db,user,{...request,token:preview.token},true);
    return true;
   }catch(e:any){
    // Import's nested savepoint rolls back before a review snapshot is saved.
    reservePending(db,user,id,f.name,f.bytes,digest,e?.code?'Import could not be verified. Review the source file.':String(e?.message??'Import needs review.'));
    return false;
   }
  })();
  imported=imported||didImport;
 }
 return imported;
 }).immediate();
 return {...listGenericFolderWatches(db,user),account:id,imported};
}
export function readGenericPendingFile(db:Db,user:string,body:any){
 const id=accountFor(db,user,body);
 if(!validDigest(body.digest)||hasBatch(db,user,id,body.digest))throw Error('Choose an unresolved CSV file.');
 const p=db.prepare("SELECT * FROM csv_folder_pending_files WHERE "+where+" AND content_sha256=? AND status<>'ignored'").get(user,id,body.digest) as Pending|undefined;
 if(!p?.payload||hash(p.payload)!==body.digest)throw Error('Pending file changed. Refresh history.');
 return {profile:user,account:id,file:{name:p.filename,base64:p.payload.toString('base64')}};
}
export function ignoreGenericPendingFile(db:Db,user:string,body:any){
 const id=accountFor(db,user,body);
 if(!validDigest(body.digest)||hasBatch(db,user,id,body.digest))throw Error('Choose an unresolved CSV file.');
 db.transaction(()=>{
  if(Number(db.prepare("SELECT COUNT(*) FROM csv_folder_pending_files WHERE status='ignored'").pluck().get())>=5000)throw Error('Ignored-file history limit reached.');
  const r=db.prepare("UPDATE csv_folder_pending_files SET status='ignored',payload=NULL,message=NULL,attempt_key=NULL,updated_at=? WHERE "+where+" AND content_sha256=? AND status<>'ignored'").run(now(),user,id,body.digest);
  if(!r.changes)throw Error('Pending file changed. Refresh history.');
 }).immediate();
 return listGenericFolderWatches(db,user);
}
