import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import Database from 'better-sqlite3';
import {createCsvFolderMonitor,saveTopstepFolderWatch,listTopstepFolderWatches,readTopstepPendingFiles,ignoreTopstepPendingFile} from './CsvFolderMonitor';
import {importTopstepFiles} from './TopstepFileProvenance';
import {saveTopstepAvailability} from './CsvImportAvailability';

const {account,orders,opening,closing,trades,order}=require('../../../scripts/fixtures/topstep-csv.cjs');
const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
const mk=()=>fs.mkdtempSync(path.join(os.tmpdir(),'rr-csv-folder-'));
const digest=(db:Database.Database,filename:string)=>db.prepare('SELECT content_sha256 FROM csv_import_batches WHERE filename=?').pluck().get(filename) as string;
const count=(db:Database.Database,table:string)=>(db.prepare('SELECT COUNT(*) FROM '+table).pluck().get() as number);
const body=(name:string,enabled=true,user='owner')=>({profile:user,sourceAccount:name,enabled});
const fixture=(name:string,text:string)=>({name,base64:Buffer.from(text).toString('base64')});
const save=(db:Database.Database,user:string,name:string,files:ReturnType<typeof fixture>[])=>{
 const input={sourceAccount:name,feeMode:'separate',costs:{},files};
 return importTopstepFiles(db,user,{...input,token:importTopstepFiles(db,user,input).token},true);
};
const laterOrders=orders(order('later-open',30,'Bid','Opening',200,1),order('later-close',40,'Ask','Closing',202,1));
const mesOrders=laterOrders.replaceAll('MGCH5','MESH5');
const mesTrades=trades.split('\r\n')[0]+'\r\nlater-trade,MESH5,02/03/2025 09:00:30 +00:00,02/03/2025 09:00:40 +00:00,200,202,1,10,1,Long,0.5';
const openDb=(file:string)=>{
 const db=new Database(file);db.pragma('foreign_keys=ON');db.exec(schema);return db;
};
const setup=(db:Database.Database)=>{
 for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@fixture.invalid','fixture');
 save(db,'owner',account,[fixture('initial.csv',trades)]);
 save(db,'other',account,[fixture('initial.csv',trades)]);
};
const withFixture=async(fn:(db:Database.Database,root:{directory:string;create:boolean},dir:string)=>Promise<void>)=>{
 const dir=mk(),root={directory:path.join(dir,'imports'),create:true},db=openDb(path.join(dir,'fixture.db'));
 try{setup(db);await fn(db,root,dir);}finally{if(db.open)db.close();fs.rmSync(dir,{recursive:true,force:true});}
};
const watch=(db:Database.Database,root:{directory:string;create:boolean},user='owner')=>listTopstepFolderWatches(db,user,root).watches.find(w=>w.account===account)!;

test('server polling independently watches approved account folders and imports stable original bytes once',()=>withFixture(async(db,root)=>{
 const monitor=createCsvFolderMonitor(db,root);
 await monitor.poll();
 assert.equal(fs.existsSync(root.directory),false,'no opt-in, no folder IO');
 await assert.rejects(()=>saveTopstepFolderWatch(db,'owner',body('missing'),root));
 await assert.rejects(()=>saveTopstepFolderWatch(db,'owner',body(account,true,'other'),root));
 await saveTopstepFolderWatch(db,'owner',{...body(account),path:'/untrusted'},root);
 await saveTopstepFolderWatch(db,'other',body(account,true,'other'),root);
 const a=watch(db,root),b=watch(db,root,'other');
 assert.notEqual(a.folder,b.folder);
 assert.ok(path.relative(root.directory,a.folder).startsWith('profile-'));
 fs.writeFileSync(path.join(a.folder,'orders.csv'),laterOrders);
 fs.writeFileSync(path.join(b.folder,'orders.csv'),laterOrders);
 await monitor.poll();assert.equal(count(db,'csv_import_batches'),2);
 await monitor.poll();assert.equal(count(db,'csv_import_batches'),4);
 assert.equal(count(db,'csv_folder_pending_files'),0);
 assert.equal(count(db,'trades'),4);
 assert.equal(watch(db,root).pending.length,0);
 assert.ok(watch(db,root).lastImport);
 // Repeated bytes, renamed files, repeated polling and process restart.
 fs.copyFileSync(path.join(a.folder,'orders.csv'),path.join(a.folder,'renamed.csv'));
 const restarted=createCsvFolderMonitor(db,root);
 await restarted.poll();await restarted.poll();
 assert.equal(count(db,'csv_import_batches'),4);
 assert.equal(fs.readFileSync(path.join(a.folder,'orders.csv'),'utf8'),laterOrders);
 // A previously excluded batch is not reconsidered by monitoring. Fixture
 // changes only its batch status; transactional removal is tested separately.
 db.prepare("UPDATE csv_import_batches SET status='excluded',excluded_at='fixture' WHERE user_id='owner' AND content_sha256=?").run(digest(db,'orders.csv'));
 const excludedRestart=createCsvFolderMonitor(db,root);await excludedRestart.poll();await excludedRestart.poll();
 assert.equal(db.prepare("SELECT COUNT(*) FROM csv_import_batches WHERE status='excluded'").pluck().get(),1);
 assert.equal(count(db,'csv_import_batches'),4);
}));

test('unanswered imports retain exact pending bytes after source replacement and database restart; matching Trades resolves them',()=>withFixture(async(db,root,dir)=>{
 await saveTopstepFolderWatch(db,'owner',body(account),root);
 const folder=watch(db,root).folder,monitor=createCsvFolderMonitor(db,root);
 const file=path.join(folder,'orders.csv');
 fs.writeFileSync(file,mesOrders);
 await monitor.poll();await monitor.poll();
 const first=watch(db,root).pending;
 assert.equal(first.length,1);assert.equal(first[0].reviewable,true);assert.equal(first[0].status,'review');
 assert.equal(count(db,'csv_import_batches'),2);
 const pendingDigest=first[0].digest;
 fs.unlinkSync(file);
 db.close();
 const resumed=openDb(path.join(dir,'fixture.db'));
 try{
  const second=watch(resumed,root).pending;
  assert.equal(second[0].digest,pendingDigest);
  assert.throws(()=>readTopstepPendingFiles(resumed,'other',{profile:'other',sourceAccount:account,digests:[pendingDigest]}));
  assert.throws(()=>readTopstepPendingFiles(resumed,'owner',{profile:'other',sourceAccount:account,digests:[pendingDigest]}));
  const snapshot=readTopstepPendingFiles(resumed,'owner',{profile:'owner',sourceAccount:account,digests:[pendingDigest]});
  assert.equal(Buffer.from(snapshot.files[0].base64,'base64').toString(),mesOrders);
  fs.writeFileSync(path.join(folder,'matching-trades.csv'),mesTrades);
  const next=createCsvFolderMonitor(resumed,root);
  await next.poll();await next.poll();
  assert.equal(watch(resumed,root).pending.length,0);
  assert.equal(count(resumed,'csv_import_batches'),4);
  assert.equal(count(resumed,'trades'),3);
  assert.equal(fs.readFileSync(path.join(folder,'matching-trades.csv'),'utf8'),mesTrades);
 }finally{resumed.close();}
}));

test('unsafe, malformed and multi-account files cannot auto-import; explicit ignore is durable and does not touch originals',()=>withFixture(async(db,root,dir)=>{
 await saveTopstepFolderWatch(db,'owner',body(account),root);
 const folder=watch(db,root).folder,monitor=createCsvFolderMonitor(db,root);
 fs.writeFileSync(path.join(folder,'wrong.csv'),orders(order('wrong',30,'Bid','Opening',200,1,'Wrong account')));
 fs.writeFileSync(path.join(folder,'mixed.csv'),orders(opening,closing,order('wrong',30,'Bid','Opening',200,1,'Wrong account')));
 fs.writeFileSync(path.join(folder,'invalid.csv'),'not,a,recognized,header\n1,2,3,4');
 fs.writeFileSync(path.join(dir,'outside.csv'),laterOrders);
 fs.symlinkSync(path.join(dir,'outside.csv'),path.join(folder,'link.csv'),'file');
 fs.linkSync(path.join(dir,'outside.csv'),path.join(folder,'hardlink.csv'));
 fs.mkdirSync(path.join(folder,'nested'));
 fs.writeFileSync(path.join(folder,'nested','ignored.csv'),laterOrders);
 await monitor.poll();await monitor.poll();
 assert.equal(count(db,'csv_import_batches'),2);
 const pending=watch(db,root).pending;
 assert.equal(pending.length,3);
 assert.deepEqual(pending.map(p=>[p.filename,p.reviewable]).sort(),[['invalid.csv',false],['mixed.csv',true],['wrong.csv',false]]);
 const invalid=pending.find(p=>p.filename==='invalid.csv')!;
 assert.throws(()=>readTopstepPendingFiles(db,'owner',{profile:'owner',sourceAccount:account,digests:[invalid.digest]}));
 assert.throws(()=>ignoreTopstepPendingFile(db,'other',{profile:'owner',sourceAccount:account,digest:invalid.digest},root));
 ignoreTopstepPendingFile(db,'owner',{profile:'owner',sourceAccount:account,digest:invalid.digest},root);
 assert.equal(db.prepare("SELECT payload FROM csv_folder_pending_files WHERE status='ignored'").pluck().get(),null);
 const restarted=createCsvFolderMonitor(db,root);
 await restarted.poll();await restarted.poll();
 assert.equal(watch(db,root).pending.length,2);assert.equal(count(db,'csv_import_batches'),2);
 assert.equal(fs.readFileSync(path.join(folder,'invalid.csv'),'utf8'),'not,a,recognized,header\n1,2,3,4');
 assert.ok(watch(db,root).error);
}));

test('provider disable pauses persistent watches; re-enable requires account opt-in; changed root cannot be silently enrolled',()=>withFixture(async(db,root,dir)=>{
 await saveTopstepFolderWatch(db,'owner',body(account),root);
 const monitor=createCsvFolderMonitor(db,root);
 fs.writeFileSync(path.join(watch(db,root).folder,'new.csv'),laterOrders);
 await monitor.poll();
 saveTopstepAvailability(db,'owner',{profile:'owner',enabled:false});
 await monitor.poll();
 assert.equal(count(db,'csv_import_batches'),2);
 saveTopstepAvailability(db,'owner',{profile:'owner',enabled:true});
 assert.equal(watch(db,root).enabled,false);
 await monitor.poll();assert.equal(count(db,'csv_import_batches'),2);
 await saveTopstepFolderWatch(db,'owner',body(account),root);
 const changed={directory:path.join(dir,'changed'),create:true};
 fs.mkdirSync(changed.directory);
 const different=createCsvFolderMonitor(db,changed);
 await different.poll();await different.poll();
 assert.match(watch(db,changed).error??'',/root changed/);
 assert.equal(count(db,'csv_import_batches'),2);
 await monitor.poll();await monitor.poll();
 assert.equal(count(db,'csv_import_batches'),3);
}));

test('manual import of a pending snapshot uses ordinary provenance and queue cleanup follows batch proof',()=>withFixture(async(db,root)=>{
 await saveTopstepFolderWatch(db,'owner',body(account),root);
 const folder=watch(db,root).folder,monitor=createCsvFolderMonitor(db,root);
 fs.writeFileSync(path.join(folder,'orders.csv'),mesOrders);
 await monitor.poll();await monitor.poll();
 const p=watch(db,root).pending[0];
 const {files}=readTopstepPendingFiles(db,'owner',{profile:'owner',sourceAccount:account,digests:[p.digest]});
 const input={sourceAccount:account,feeMode:'separate',costs:{[JSON.stringify([account,'MES'])]:{fee:0.5,commission:0.25}},files};
 const preview=importTopstepFiles(db,'owner',input);
 assert.equal(preview.issues.length,0);
 importTopstepFiles(db,'owner',{...input,token:preview.token},true);
 assert.equal(watch(db,root).pending.length,0);
 await monitor.poll();
 assert.equal(count(db,'csv_folder_pending_files'),0);
 assert.equal(count(db,'csv_import_batches'),3);
}));
