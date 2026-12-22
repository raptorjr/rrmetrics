import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {promises as fsp} from 'node:fs';
import path from 'node:path';
import type {Db} from '../db/connection';
import {DATA_DIR} from '../config';
import {topstepAvailability} from './CsvImportAvailability';
import {importTopstepFiles} from './TopstepFileProvenance';

const provider='topstepx';
const {recognize,MAX_BYTES,MAX_STAGED_BYTES,MAX_STAGED_FILES}=require('../../../client/utils/csvImportSandbox.js') as {
 recognize:(text:string,adapters:unknown[],config:{tradesAccount:string})=>{format:string;records:{account:string}[]};
 MAX_BYTES:number;MAX_STAGED_BYTES:number;MAX_STAGED_FILES:number;
};
const {adapters}=require('../../../client/utils/topstepCsvAdapter.js') as {adapters:unknown[]};
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const now=()=>new Date().toISOString();
const MAX_WATCHES=64,MAX_ENTRIES=5000,MAX_PENDING_BYTES=64*1024*1024,MAX_PENDING_FILES=400,MAX_IGNORED=5000;
const MAX_READ_PER_POLL=32*1024*1024,BROWSER_LEASE_MS=30000;
const digestPattern=/^[0-9a-f]{64}$/;
type Scope={user_id:string;provider:string;source_account_key:string};
type Watch=Scope&{folder_key:string|null;root_key:string|null;mode:'manual'|'browser'|'background';enabled:number;browser_owner:string|null;last_scan_at:string|null;last_error:string|null};
type Pending=Scope&{content_sha256:string;filename:string;byte_count:number;payload:Buffer|null;kind:'candidate'|'manual'|'invalid';
 status:'queued'|'review'|'ignored';message:string|null;attempt_key:string|null;first_seen_at:string;updated_at:string};
type RootConfig={directory:string;create:boolean};
type Entry={name:string;signature:string;size:number};
type Observations={seen:Map<string,string>;done:Map<string,string>};
const scope=(w:Scope)=>[w.user_id,w.provider,w.source_account_key];
const scopeWhere='user_id=? AND provider=? AND source_account_key=?';
const samePath=(a:string,b:string)=>path.relative(a,b)==='';
const safeName=(name:string)=>name.length>0&&name.length<=255&&!name.includes('/')&&!name.includes(String.fromCharCode(92))&&!Array.from(name).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)&&name!=='.'&&name!=='..';
const csvName=(name:string)=>safeName(name)&&!name.startsWith('.')&&!name.startsWith('~')&&name.toLowerCase().endsWith('.csv');
const folderKey=(name:string)=>'account-'+(name.replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48)||'csv')+'-'+hash(name).slice(0,20);
const profileKey=(user:string)=>'profile-'+hash(user).slice(0,32);
const validAccount=(name:unknown):name is string=>typeof name==='string'&&name.trim()===name&&name.length>0&&name.length<=250&&!Array.from(name).some(c=>c.charCodeAt(0)<32);
const validDigest=(value:unknown):value is string=>typeof value==='string'&&digestPattern.test(value);
const validFolderKey=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
const validBrowserOwner=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{32}$/.test(value);
export function csvFolderRoot():RootConfig{
 const configured=process.env.RR_CSV_IMPORT_ROOT?.trim();
 return configured?{directory:path.resolve(configured),create:false}:{directory:path.resolve(DATA_DIR,'csv-import'),create:true};
}
function accountExists(db:Db,user:string,name:string){
 return !!db.prepare('SELECT 1 FROM topstep_csv_journals WHERE user_id=? AND source_name=?').get(user,name);
}
function readWatch(db:Db,user:string,name:string){
 return db.prepare("SELECT * FROM csv_folder_watches WHERE user_id=? AND provider='topstepx' AND source_account_key=?").get(user,name) as Watch|undefined;
}
function active(w:Watch|undefined){
 if(!w||w.enabled!==1||w.mode==='manual')return false;
 if(w.mode==='background')return !!w.folder_key&&!!w.root_key;
 const age=Date.now()-Date.parse(w.last_scan_at??'');
 return !!w.browser_owner&&Number.isFinite(age)&&age>=0&&age<=BROWSER_LEASE_MS;
}
function current(db:Db,w:Watch){
 const latest=readWatch(db,w.user_id,w.source_account_key);
 return !!latest&&latest.mode===w.mode&&active(latest)&&
  (w.mode==='browser'?latest.browser_owner===w.browser_owner&&!!w.browser_owner:latest.folder_key===w.folder_key&&latest.root_key===w.root_key)&&
  accountExists(db,w.user_id,w.source_account_key)&&topstepAvailability(db,w.user_id).enabled;
}
async function rootPath(config:RootConfig,create=false){
 if(create&&config.create)await fsp.mkdir(config.directory,{recursive:true,mode:0o700});
 const real=await fsp.realpath(config.directory);
 if(!(await fsp.stat(real)).isDirectory())throw Error('CSV import root is unavailable.');
 return real;
}
async function directDirectory(parent:string,key:string,create=false){
 const target=path.join(parent,key);
 if(create)try{await fsp.mkdir(target,{mode:0o700});}catch(e:any){if(e?.code!=='EEXIST')throw e;}
 const st=await fsp.lstat(target);
 if(!st.isDirectory()||st.isSymbolicLink()||!samePath(await fsp.realpath(target),target))throw Error('CSV import folder is unavailable or unsafe.');
 return target;
}
async function watchedPath(config:RootConfig,w:Watch,create=false){
 const root=await rootPath(config,create);
 const key=w.folder_key;
 if(hash(root)!==w.root_key||!validFolderKey(key))throw Error('CSV import root changed. Reconnect the background folder to approve it.');
 const owner=await directDirectory(root,profileKey(w.user_id),create);
 return directDirectory(owner,key,create);
}
function hasBatch(db:Db,w:Scope,digest:string){
 return !!db.prepare('SELECT 1 FROM csv_import_batches WHERE '+scopeWhere+' AND content_sha256=?').get(...scope(w),digest);
}
// Both active and excluded exact-byte batches are terminal for monitoring.
// A pending snapshot is never a second source identity.
function removeProvenPending(db:Db,w:Scope){
 db.prepare(`DELETE FROM csv_folder_pending_files WHERE ${scopeWhere} AND EXISTS(
  SELECT 1 FROM csv_import_batches b WHERE b.user_id=csv_folder_pending_files.user_id AND b.provider=csv_folder_pending_files.provider
  AND b.source_account_key=csv_folder_pending_files.source_account_key AND b.content_sha256=csv_folder_pending_files.content_sha256)`).run(...scope(w));
}
function listPending(db:Db,w:Scope){
 return db.prepare(`SELECT content_sha256,filename,byte_count,kind,status,message,first_seen_at FROM csv_folder_pending_files p
 WHERE ${scopeWhere} AND status<>'ignored' AND NOT EXISTS(SELECT 1 FROM csv_import_batches b WHERE b.user_id=p.user_id AND b.provider=p.provider
 AND b.source_account_key=p.source_account_key AND b.content_sha256=p.content_sha256)
 ORDER BY first_seen_at,content_sha256`).all(...scope(w)) as Pick<Pending,'content_sha256'|'filename'|'byte_count'|'kind'|'status'|'message'|'first_seen_at'>[];
}
function accountFromRequest(db:Db,user:string,body:any):string{
 if(body?.profile!==user||!validAccount(body.sourceAccount)||!accountExists(db,user,body.sourceAccount))
  throw Error('Choose an existing CSV account.');
 return body.sourceAccount;
}
function folderAvailable(db:Db,user:string,account:string,key:string){
 // Keep an account's dedicated folder reserved even while paused; Trades
 // exports have no account identifier and must never cross account scopes.
 return !db.prepare("SELECT 1 FROM csv_folder_watches WHERE user_id=? AND folder_key=? AND (provider<>? OR source_account_key<>?)").get(user,key,provider,account);
}
function suggestedKey(account:string){
 return account.replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,70)||'CSV-account';
}
export async function listTopstepFolderChoices(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body),baseFolder=path.join(config.directory,profileKey(user));
 const preferred=suggestedKey(account);
 const suggested=folderAvailable(db,user,account,preferred)?preferred:folderKey(account);
 const result={profile:user,account,baseFolder,suggested,folders:[] as {key:string;path:string}[],error:null as string|null};
 let root:string;
 try{root=await rootPath(config);}
 catch(e:any){
  if(config.create&&e?.code==='ENOENT')return result;
  return {...result,error:'RR backend cannot reach the approved import root. Check its location, mount and permissions.'};
 }
 let owner:string;
 try{owner=await directDirectory(root,profileKey(user));}
 catch(e:any){
  if(e?.code==='ENOENT')return result;
  return {...result,error:'RR backend cannot access the profile import folder.'};
 }
 try{
  let count=0;
  for await(const entry of await fsp.opendir(owner)){
   if(++count>MAX_ENTRIES)return {...result,folders:[],error:'Import root contains too many entries.'};
   if(!validFolderKey(entry.name)||!entry.isDirectory()||!folderAvailable(db,user,account,entry.name))continue;
   if(await directDirectory(owner,entry.name).catch(()=>null))result.folders.push({key:entry.name,path:path.join(baseFolder,entry.name)});
  }
  result.folders.sort((a,b)=>a.key.localeCompare(b.key));
  return result;
 }catch{return {...result,folders:[],error:'RR backend cannot list the profile import folder.'};}
}
// Background folder import is retired. Existing installations may still
// contain previously enabled watches; stop them without deleting evidence.
export function retireTopstepBackgroundWatches(db:Db){
 db.prepare(`UPDATE csv_folder_watches SET mode='manual',enabled=0,folder_key=NULL,root_key=NULL,browser_owner=NULL,last_scan_at=NULL,last_error=NULL
  WHERE provider='topstepx' AND mode='background'`).run();
}
export function setTopstepBrowserImportMode(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body);
 if(!['manual','browser'].includes(body.mode)||!topstepAvailability(db,user).enabled)throw Error('Choose Manual or Browser import.');
 db.transaction(()=>{
  ensureWatchCapacity(db,user,account);
  const w=readWatch(db,user,account);
  if(w?.mode===body.mode)return;
  // Selecting Manual explicitly revokes any active browser lease.
  db.prepare(`INSERT INTO csv_folder_watches(user_id,provider,source_account_key,mode,enabled)
    VALUES(?,?,?,?,0) ON CONFLICT(user_id,provider,source_account_key) DO UPDATE SET
    mode=excluded.mode,enabled=0,browser_owner=NULL,folder_key=NULL,root_key=NULL,last_scan_at=NULL,last_error=NULL`).run(user,provider,account,body.mode);
 }).immediate();
 return listTopstepFolderWatches(db,user,config);
}
export function listTopstepFolderWatches(db:Db,user:string,config=csvFolderRoot()){
 const rows=db.prepare("SELECT * FROM csv_folder_watches WHERE user_id=? AND provider='topstepx' ORDER BY source_account_key").all(user) as Watch[];
 const enabled=topstepAvailability(db,user).enabled;
 return {profile:user,watches:rows.filter(w=>accountExists(db,user,w.source_account_key)).map(w=>({
  account:w.source_account_key,mode:w.mode,enabled:active(w)&&enabled,
  folder:w.folder_key?path.join(config.directory,profileKey(user),w.folder_key):null,folderKey:w.folder_key,lastScan:w.last_scan_at,error:w.last_error,
  lastImport:db.prepare('SELECT MAX(imported_at) FROM csv_import_batches WHERE '+scopeWhere).pluck().get(...scope(w)) as string|null,
  pending:listPending(db,w).map(p=>({digest:p.content_sha256,filename:p.filename,bytes:p.byte_count,reviewable:p.kind!=='invalid',status:p.status,message:p.message,firstSeen:p.first_seen_at})),
 }))};
}
function ensureWatchCapacity(db:Db,user:string,account:string){
 const count=db.prepare('SELECT COUNT(*) n FROM csv_folder_watches').get() as {n:number};
 if(!readWatch(db,user,account)&&count.n>=MAX_WATCHES)throw Error('Folder monitoring limit reached.');
}
function requireInactive(db:Db,user:string,account:string){
 if(active(readWatch(db,user,account)))throw Error('Pause the active folder monitor before changing its settings.');
}
export async function connectTopstepFolder(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body);
 if(!validFolderKey(body.folderKey)||typeof body.create!=='boolean')throw Error('Choose a folder name using letters, numbers, hyphens or underscores.');
 if(!topstepAvailability(db,user).enabled)throw Error('Enable CSV import for TopstepX first.');
 const key:string=body.folderKey;
 requireInactive(db,user,account);ensureWatchCapacity(db,user,account);
 if(!folderAvailable(db,user,account,key))throw Error('This folder is already assigned to another CSV account.');
 const root=await rootPath(config,body.create),owner=await directDirectory(root,profileKey(user),body.create);
 if(body.create){
  try{await fsp.mkdir(path.join(owner,key),{mode:0o700});}
  catch(e:any){if(e?.code==='EEXIST')throw Error('Folder already exists. Select it from the list instead.');throw e;}
 }
 await directDirectory(owner,key);
 db.transaction(()=>{
  if(!accountExists(db,user,account)||!topstepAvailability(db,user).enabled)throw Error('CSV account or provider is no longer enabled.');
  requireInactive(db,user,account);ensureWatchCapacity(db,user,account);
  if(!folderAvailable(db,user,account,key))throw Error('This folder is already assigned to another CSV account.');
  db.prepare(`INSERT INTO csv_folder_watches(user_id,provider,source_account_key,folder_key,root_key,mode,enabled)
   VALUES(?,?,?,?,?,'background',0) ON CONFLICT(user_id,provider,source_account_key) DO UPDATE SET
   folder_key=excluded.folder_key,root_key=excluded.root_key,mode='background',enabled=0,browser_owner=NULL,last_error=NULL,last_scan_at=NULL`).run(user,provider,account,key,hash(root));
 }).immediate();
 return listTopstepFolderWatches(db,user,config);
}
export async function saveTopstepFolderWatch(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body);
 if(typeof body.enabled!=='boolean')throw Error('Choose whether to pause or start monitoring.');
 if(!body.enabled){
  // A departing browser may release only its own monitor. Explicit Pause
  // from account settings (without an owner claim) pauses the selected method.
  if(body.browserOwner!==undefined){
   if(!validBrowserOwner(body.browserOwner))throw Error('Invalid browser monitor.');
   db.prepare(`UPDATE csv_folder_watches SET enabled=0,browser_owner=NULL WHERE ${scopeWhere} AND mode='browser' AND browser_owner=?`).run(user,provider,account,body.browserOwner);
  }else db.prepare(`UPDATE csv_folder_watches SET enabled=0,browser_owner=NULL WHERE ${scopeWhere}`).run(user,provider,account);
  return listTopstepFolderWatches(db,user,config);
 }
 if(!topstepAvailability(db,user).enabled)throw Error('Enable CSV import for TopstepX first.');
 const w=readWatch(db,user,account);
 if(!w||w.mode!=='background'||!w.folder_key||!w.root_key)throw Error('Connect and test a background folder before starting monitoring.');
 if(active(w))return listTopstepFolderWatches(db,user,config);
 const probe=await testTopstepFolderAccess(db,user,body,config);
 if(probe.state!=='reachable')throw Error('message' in probe?probe.message:'Could not test the background folder.');
 db.transaction(()=>{
  requireInactive(db,user,account);
  const latest=readWatch(db,user,account);
  if(!latest||latest.mode!=='background'||latest.folder_key!==w.folder_key||latest.root_key!==w.root_key||
    !accountExists(db,user,account)||!topstepAvailability(db,user).enabled)throw Error('Folder settings changed. Test and start again.');
  db.prepare(`UPDATE csv_folder_watches SET enabled=1,last_error=NULL,last_scan_at=NULL WHERE ${scopeWhere}`).run(user,provider,account);
 }).immediate();
 return listTopstepFolderWatches(db,user,config);
}
export function startTopstepBrowserWatch(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body);
 if(!validBrowserOwner(body.browserOwner)||!topstepAvailability(db,user).enabled)throw Error('Browser monitor is unavailable.');
 db.transaction(()=>{
  ensureWatchCapacity(db,user,account);
  const w=readWatch(db,user,account);
  if(active(w)&&!(w?.mode==='browser'&&w.browser_owner===body.browserOwner))throw Error('Pause the active folder monitor before switching.');
  if(w?.mode!=='browser')throw Error('Select Browser monitoring before starting.');
  // The explicitly selected browser method disconnects any previous backend
  // folder. Keep the watch row and all pending/ignored evidence.
  db.prepare(`INSERT INTO csv_folder_watches(user_id,provider,source_account_key,mode,enabled,browser_owner,last_scan_at)
   VALUES(?,?,?,'browser',1,?,?) ON CONFLICT(user_id,provider,source_account_key) DO UPDATE SET
   folder_key=NULL,root_key=NULL,mode='browser',enabled=1,browser_owner=excluded.browser_owner,last_scan_at=excluded.last_scan_at,last_error=NULL`).run(user,provider,account,body.browserOwner,now());
 }).immediate();
 return listTopstepFolderWatches(db,user,config);
}
export function checkTopstepBrowserWatch(db:Db,user:string,body:any){
 const account=accountFromRequest(db,user,body);
 const w=readWatch(db,user,account);
 const allowed=validBrowserOwner(body.browserOwner)&&!!w&&w.mode==='browser'&&w.browser_owner===body.browserOwner&&active(w)&&topstepAvailability(db,user).enabled;
 if(allowed)db.prepare(`UPDATE csv_folder_watches SET last_scan_at=? WHERE ${scopeWhere} AND mode='browser' AND enabled=1 AND browser_owner=?`).run(now(),user,provider,account,body.browserOwner);
 return {profile:user,account,allowed};
}
export function selectTopstepFolderMode(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body);
 if(!['manual','browser','background'].includes(body.mode)||!topstepAvailability(db,user).enabled)throw Error('Choose an available monitoring method.');
 db.transaction(()=>{
  requireInactive(db,user,account);ensureWatchCapacity(db,user,account);
  const w=readWatch(db,user,account);
  if(w?.mode===body.mode)return;
  db.prepare(`INSERT INTO csv_folder_watches(user_id,provider,source_account_key,mode,enabled)
   VALUES(?,?,?,?,0) ON CONFLICT(user_id,provider,source_account_key) DO UPDATE SET
   mode=excluded.mode,enabled=0,browser_owner=NULL,folder_key=NULL,root_key=NULL,last_scan_at=NULL,last_error=NULL`).run(user,provider,account,body.mode);
 }).immediate();
 return listTopstepFolderWatches(db,user,config);
}
export function disconnectTopstepFolder(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body);
 // An explicit disconnect retains the parent for pending snapshots.
 db.prepare(`UPDATE csv_folder_watches SET mode='manual',enabled=0,browser_owner=NULL,folder_key=NULL,root_key=NULL,last_scan_at=NULL,last_error=NULL WHERE ${scopeWhere}`).run(user,provider,account);
 return listTopstepFolderWatches(db,user,config);
}
function requireWatch(db:Db,user:string,body:any){
 if(body?.profile!==user||!validAccount(body.sourceAccount)||!accountExists(db,user,body.sourceAccount))throw Error('Choose an existing CSV account.');
 const w=readWatch(db,user,body.sourceAccount);
 if(!w)throw Error('No background folder for this account.');
 return w;
}
export function readTopstepPendingFiles(db:Db,user:string,body:any){
 const w=requireWatch(db,user,body);
 if(!Array.isArray(body.digests)||!body.digests.length||body.digests.length>MAX_STAGED_FILES||!body.digests.every(validDigest))
  throw Error('Choose pending files to review.');
 const rows: {name:string;base64:string;digest:string}[]=[];
 let bytes=0;
 for(const digest of new Set<string>(body.digests)){
  if(hasBatch(db,w,digest))continue;
  const p=db.prepare(`SELECT * FROM csv_folder_pending_files WHERE ${scopeWhere} AND content_sha256=? AND status<>'ignored' AND kind<>'invalid'`).get(...scope(w),digest) as Pending|undefined;
  if(!p||!p.payload||hash(p.payload)!==digest)throw Error('Pending file changed or is unavailable. Refresh and retry.');
  bytes+=p.payload.length;
  if(bytes>MAX_STAGED_BYTES)throw Error('Choose a smaller pending batch.');
  rows.push({name:p.filename,base64:p.payload.toString('base64'),digest});
 }
 return {profile:user,account:w.source_account_key,files:rows};
}
export function ignoreTopstepPendingFile(db:Db,user:string,body:any,config=csvFolderRoot()){
 const w=requireWatch(db,user,body);
 if(!validDigest(body.digest))throw Error('Choose one pending file.');
 db.transaction(()=>{
  if(hasBatch(db,w,body.digest))throw Error('File is already saved. Manage it in Saved CSV files.');
  const n=(db.prepare("SELECT COUNT(*) n FROM csv_folder_pending_files WHERE status='ignored'").get() as {n:number}).n;
  if(n>=MAX_IGNORED)throw Error('Ignored-file history limit reached.');
  const result=db.prepare(`UPDATE csv_folder_pending_files SET status='ignored',payload=NULL,message=NULL,attempt_key=NULL,updated_at=?
   WHERE ${scopeWhere} AND content_sha256=? AND status<>'ignored'`).run(now(),...scope(w),body.digest);
  if(!result.changes)throw Error('Pending file changed. Refresh and retry.');
 }).immediate();
 return listTopstepFolderWatches(db,user,config);
}
function signature(st:fs.Stats){return [st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join(':');}
function regular(st:fs.Stats){return st.isFile()&&!st.isSymbolicLink()&&st.nlink===1;}
async function readStable(config:RootConfig,w:Watch,folder:string,entry:Entry,readLimit=entry.size){
 const name=entry.name,target=path.join(folder,name);
 if(!csvName(name)||!samePath(await watchedPath(config,w),folder)||!samePath(await fsp.realpath(target),target))return null;
 const pre=await fsp.lstat(target);
 if(!regular(pre)||signature(pre)!==entry.signature||pre.size<1||pre.size>MAX_BYTES)return null;
 const flags=fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0);
 const handle=await fsp.open(target,flags);
 try{
  const opened=await handle.stat();
  if(!regular(opened)||signature(opened)!==entry.signature)return null;
  const buffer=Buffer.alloc(Math.min(entry.size,readLimit));
  let offset=0;
  while(offset<buffer.length){
   const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,offset);
   if(!bytesRead)return null;
   offset+=bytesRead;
  }
  const after=await handle.stat(),linked=await fsp.lstat(target);
  if(!regular(after)||!regular(linked)||signature(after)!==entry.signature||signature(linked)!==entry.signature||
     !samePath(await watchedPath(config,w),folder)||!samePath(await fsp.realpath(target),target))return null;
  return buffer;
 }finally{await handle.close();}
}
// This diagnostic does not advance polling observations, parse CSVs, touch
// journal/queue state or create files. Only the already-enrolled path can be
// tested (including a paused watch); the request never supplies a path.
const activeFolderTests=new Set<string>();
export async function testTopstepFolderAccess(db:Db,user:string,body:any,config=csvFolderRoot()){
 if(body?.profile!==user||!validAccount(body.sourceAccount)||!accountExists(db,user,body.sourceAccount))
  throw Error('Choose an existing CSV account.');
 const account:string=body.sourceAccount;
 const w=readWatch(db,user,account);
 const outcome=(state:'not-configured'|'unavailable',message:string)=>({profile:user,account,state,message});
 if(!w||w.mode!=='background'||!w.folder_key||!w.root_key)return outcome('not-configured','No background folder configured.');
 const key=JSON.stringify(scope(w));
 if(activeFolderTests.size>=4||activeFolderTests.has(key))return outcome('unavailable','Folder test is busy. Try again shortly.');
 activeFolderTests.add(key);
 try{
  const folder=await watchedPath(config,w),candidates:(Entry&{modified:number})[]=[];
  let entries=0,csvCount=0,excluded=0;
  for await(const dirent of await fsp.opendir(folder)){
   if(++entries>MAX_ENTRIES)return outcome('unavailable','Folder contains too many entries. Move older files elsewhere.');
   if(!csvName(dirent.name))continue;
   csvCount++;
   const st=await fsp.lstat(path.join(folder,dirent.name)).catch(()=>null);
   if(!st||!regular(st)||st.size<1||st.size>MAX_BYTES){excluded++;continue;}
   candidates.push({name:dirent.name,signature:signature(st),size:st.size,modified:st.mtimeMs});
  }
  const samples:{name:string;readable:boolean}[]=[];
  for(const entry of candidates.sort((a,b)=>b.modified-a.modified||a.name.localeCompare(b.name)).slice(0,3)){
   // Exercise the same regular-file and stable-identity checks as the monitor,
   // but only read one byte per sample; no content returned to the client.
   const bytes=await readStable(config,w,folder,entry,1).catch(()=>null);
   samples.push({name:entry.name,readable:bytes?.length===1});
  }
  const latest=readWatch(db,user,account);
  if(!latest||latest.folder_key!==w.folder_key||latest.root_key!==w.root_key||!accountExists(db,user,account)||
     !samePath(await watchedPath(config,w),folder))return outcome('unavailable','Background folder changed. Check its settings and try again.');
  return {profile:user,account,state:'reachable' as const,csvCount,excluded,samples};
 }catch(e:any){
  return outcome('unavailable',e?.message==='CSV import root changed. Reconnect the background folder to approve it.'?e.message:
   e?.code==='EACCES'||e?.code==='EPERM'?'RR backend cannot read this folder. Check its permissions.':
   'RR backend cannot reach this folder. Check its location, mount and permissions.');
 }finally{activeFolderTests.delete(key);}
}
function classify(w:Watch,bytes:Buffer):{kind:Pending['kind'];message:string|null}{
 try{
  const data=recognize(new TextDecoder().decode(bytes),adapters,{tradesAccount:w.source_account_key});
  const names=new Set(data.records.map(r=>r.account));
  if(!names.has(w.source_account_key))return {kind:'invalid',message:'Orders file belongs to a different account. Move it to the correct folder.'};
  if(names.size!==1)return {kind:'manual',message:'Orders contains more than one account. Confirm the intended account in review.'};
  return {kind:'candidate',message:null};
 }catch{return {kind:'invalid',message:'CSV format or records could not be validated. Check the original export.'};}
}
function enqueue(db:Db,w:Watch,name:string,bytes:Buffer){
 return db.transaction(()=>{
  if(!current(db,w))return false;
  const digest=hash(bytes);
  if(hasBatch(db,w,digest)||db.prepare('SELECT 1 FROM csv_folder_pending_files WHERE '+scopeWhere+' AND content_sha256=?').get(...scope(w),digest))return true;
  const total=db.prepare("SELECT COUNT(*) n,COALESCE(SUM(byte_count),0) bytes FROM csv_folder_pending_files WHERE status<>'ignored'").get() as {n:number;bytes:number};
  const local=db.prepare("SELECT COUNT(*) n,COALESCE(SUM(byte_count),0) bytes FROM csv_folder_pending_files WHERE "+scopeWhere+" AND status<>'ignored'").get(...scope(w)) as {n:number;bytes:number};
  if(total.n>=MAX_PENDING_FILES||local.n>=MAX_STAGED_FILES||total.bytes+bytes.length>MAX_PENDING_BYTES||local.bytes+bytes.length>MAX_STAGED_BYTES)
   throw Error('Pending CSV queue is full. Review or ignore earlier files first.');
  const {kind,message}=classify(w,bytes);
  db.prepare(`INSERT INTO csv_folder_pending_files(user_id,provider,source_account_key,content_sha256,filename,byte_count,payload,kind,status,message)
   VALUES(?,?,?,?,?,?,?,?,?,?)`).run(...scope(w),digest,name,bytes.length,bytes,kind,kind==='candidate'?'queued':'review',message);
  return true;
 }).immediate();
}
function applyPending(db:Db,w:Watch){
 if(!current(db,w))return;
 removeProvenPending(db,w);
 const pending=db.prepare(`SELECT * FROM csv_folder_pending_files WHERE ${scopeWhere} AND kind='candidate' AND status<>'ignored'
 ORDER BY first_seen_at,content_sha256`).all(...scope(w)) as Pending[];
 if(!pending.length)return;
 const journal=db.prepare('SELECT updated_at,settings_json FROM topstep_csv_journals WHERE user_id=? AND source_name=?').get(w.user_id,w.source_account_key);
 // Only re-evaluate unchanged unresolved evidence after another file or a
 // journal/settings change. A restart does not turn review into a retry loop.
 const attempt=hash(JSON.stringify([journal,pending.map(p=>p.content_sha256)]));
 if(pending.every(p=>p.attempt_key===attempt))return;
 const markReview=(message:string)=>{
  const update=db.prepare(`UPDATE csv_folder_pending_files SET status='review',message=?,attempt_key=?,updated_at=?
   WHERE ${scopeWhere} AND content_sha256=? AND status<>'ignored'`);
  for(const p of pending)update.run(message,attempt,now(),...scope(w),p.content_sha256);
 };
 try{
  db.transaction(()=>{
   if(!current(db,w))return;
   if(pending.some(p=>!p.payload||hash(p.payload)!==p.content_sha256))throw Error('Pending bytes differ.');
   const body={sourceAccount:w.source_account_key,feeMode:'unknown',costs:{},files:pending.map(p=>({name:p.filename,base64:p.payload!.toString('base64')}))};
   const review=importTopstepFiles(db,w.user_id,body);
   if(!review.positions||review.issues.length||review.warnings.length){
    markReview(review.issues.length||review.warnings.length?'Import needs review. Open the import wizard to check the missing information.':'No complete positions yet. Add the matching export or review the files.');
    return;
   }
   if(!review.fileResults.some(f=>f.status==='new')){removeProvenPending(db,w);return;}
   importTopstepFiles(db,w.user_id,{...body,token:review.token},true);
   removeProvenPending(db,w);
  }).immediate();
 }catch{
  // The existing transaction rolls back before review is marked. Keep the
  // original bytes; do not leak internal filesystem/SQLite error details.
  if(current(db,w))db.transaction(()=>markReview('Import could not be verified. Review the files and account before saving.')).immediate();
 }
}
// Browser-side selection provides only stable, explicitly scoped CSV bytes.
 // No backend directory reads; the same bounded queue, exact-byte provenance
 // and preview/apply transaction used by the original monitor are reused.
export function ingestTopstepBrowserFiles(db:Db,user:string,body:any,config=csvFolderRoot()){
 const account=accountFromRequest(db,user,body),w=readWatch(db,user,account);
 if(!w||w.mode!=='browser'||!validBrowserOwner(body.browserOwner)||body.browserOwner!==w.browser_owner||!current(db,w))
  throw Error('Browser import is no longer active for this account.');
 if(!Array.isArray(body.files)||!body.files.length||body.files.length>MAX_STAGED_FILES)throw Error('Choose a bounded CSV batch.');
 let total=0;
 const files=body.files.map((f:any)=>{
  if(typeof f?.name!=='string'||!csvName(f.name)||typeof f.base64!=='string'||f.base64.length>4*Math.ceil(MAX_BYTES/3))
   throw Error('Invalid CSV file.');
  const bytes=Buffer.from(f.base64,'base64');
  if(!bytes.length||bytes.length>MAX_BYTES||bytes.toString('base64')!==f.base64)throw Error('Invalid CSV file bytes.');
  total+=bytes.length;if(total>MAX_STAGED_BYTES)throw Error('CSV batch is too large.');
  return {name:f.name as string,bytes};
 });
 const count=()=>Number(db.prepare('SELECT COUNT(*) FROM csv_import_batches WHERE '+scopeWhere).pluck().get(...scope(w)));
 const before=count();
 db.transaction(()=>{
  if(!current(db,w))throw Error('Browser import is no longer active for this account.');
  for(const f of files)if(!enqueue(db,w,f.name,f.bytes))throw Error('Browser import was paused.');
  applyPending(db,w);
 }).immediate();
 return {...listTopstepFolderWatches(db,user,config),account,imported:count()>before};
}
export function createCsvFolderMonitor(db:Db,config=csvFolderRoot()){
 const observations=new Map<string,Observations>();
 let running=false,cursor=0;
 return {async poll(){
  if(running)return;running=true;
  try{
   const watches=db.prepare("SELECT * FROM csv_folder_watches WHERE provider='topstepx' AND mode='background' AND enabled=1 ORDER BY user_id,source_account_key LIMIT ?").all(MAX_WATCHES) as Watch[];
   const keys=new Set(watches.filter(w=>current(db,w)).map(w=>JSON.stringify([scope(w),w.root_key,w.folder_key])));
   for(const key of observations.keys())if(!keys.has(key))observations.delete(key);
   let budget=MAX_READ_PER_POLL;
   // Rotate start order so a large folder cannot indefinitely starve others.
   const ordered=watches.slice(cursor).concat(watches.slice(0,cursor));
   cursor=watches.length?(cursor+1)%watches.length:0;
   for(const w of ordered){
    if(!current(db,w))continue;
    const key=JSON.stringify([scope(w),w.root_key,w.folder_key]);
    const state=observations.get(key)??{seen:new Map<string,string>(),done:new Map<string,string>()};
    observations.set(key,state);
    let error:string|null=null;
    try{
     removeProvenPending(db,w);
     const folder=await watchedPath(config,w),entries:Entry[]=[];
     let count=0;
     for await(const dirent of await fsp.opendir(folder)){
      if(++count>MAX_ENTRIES)throw Error('Import folder contains too many entries. Move older source files elsewhere.');
      if(count%64===0&&!current(db,w))break;
      if(!csvName(dirent.name))continue;
      const st=await fsp.lstat(path.join(folder,dirent.name)).catch(()=>null);
      if(!st||!regular(st)){error='Some CSV entries are not regular files. Check the folder.';continue;}
      if(st.size<1||st.size>MAX_BYTES){error='A CSV file is empty or exceeds the 8 MB limit.';continue;}
      entries.push({name:dirent.name,signature:signature(st),size:st.size});
     }
     if(!current(db,w))continue;
     const next=new Map<string,string>();
     let localBudget=MAX_STAGED_BYTES;
     for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){
      next.set(entry.name,entry.signature);
      if(state.seen.get(entry.name)!==entry.signature||state.done.get(entry.name)===entry.signature||entry.size>budget||entry.size>localBudget)continue;
      if(!current(db,w))break;
      budget-=entry.size;localBudget-=entry.size;
      try{
       const bytes=await readStable(config,w,folder,entry);
       if(!bytes){next.delete(entry.name);continue;}
       if(enqueue(db,w,entry.name,bytes))state.done.set(entry.name,entry.signature);
      }catch(e:any){
       error=e?.message==='Pending CSV queue is full. Review or ignore earlier files first.'?e.message:'A CSV file could not be read safely. RR will retry.';
      }
     }
     state.seen=next;
     for(const name of state.done.keys())if(!next.has(name))state.done.delete(name);
     if(current(db,w))applyPending(db,w);
    }catch(e:any){
     state.seen.clear();state.done.clear();
     error=e?.message==='CSV import root changed. Reconnect the background folder to approve it.'||
       e?.message==='Import folder contains too many entries. Move older source files elsewhere.'?e.message:'Background import folder is unavailable. Check its location and permissions.';
    }
    if(current(db,w))db.prepare(`UPDATE csv_folder_watches SET last_scan_at=?,last_error=? WHERE ${scopeWhere}`).run(now(),error,...scope(w));
   }
  }finally{running=false;}
 }};
}
