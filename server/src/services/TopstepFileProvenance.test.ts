import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {importTopstepFiles} from './TopstepFileProvenance';
import {importTopstep} from './TopstepJournal';
import {reconcileProjectXHistory} from './ProjectXSync';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';

const {account,orders,opening,partial,closing,trades,order}=require('../../../scripts/fixtures/topstep-csv.cjs');
const {recognize}=require('../../../client/utils/csvImportSandbox');
const {adapters}=require('../../../client/utils/topstepCsvAdapter');
const config={sourceAccount:account,feeMode:'separate',costs:{[JSON.stringify([account,'MGC'])]:{fee:0.5,commission:0.25}}};
const upload=(name:string,text:string)=>({name,base64:Buffer.from(text).toString('base64')});
const body=(...files:ReturnType<typeof upload>[])=>({...config,files});
const preview=(db:Database.Database,b=body(upload('trades.csv',trades)),user='owner')=>importTopstepFiles(db,user,b);
const save=(db:Database.Database,b=body(upload('trades.csv',trades)),user='owner')=>
 importTopstepFiles(db,user,{...b,token:preview(db,b,user).token},true);
const rows=(db:Database.Database,sql:string,...params:any[])=>db.prepare(sql).all(...params) as any[];
const count=(db:Database.Database,table:string)=>(db.prepare('SELECT COUNT(*) n FROM '+table).get() as {n:number}).n;
const withDb=(fn:(db:Database.Database)=>void)=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@example.invalid','fixture');
  fn(db);
 }finally{db.close();}
};

test('file-byte hashing, logical memberships, repeat/renamed and overlapping exports',()=>withDb(db=>{
 const raw='\uFEFF'+trades+'\r\n',file=upload('private\\folder/trades.csv',raw),b=body(file);
 const pristine=db.serialize();
 const checked=preview(db,b);
 assert.equal(checked.net,115.5);
 assert.deepEqual(db.serialize(),pristine);
 assert.equal(save(db,b).added,1);
 const first=rows(db,'SELECT * FROM csv_import_batches')[0];
 assert.equal(first.filename,'trades.csv');
 assert.equal(first.content_sha256,createHash('sha256').update(Buffer.from(raw)).digest('hex'));
 assert.equal(first.byte_count,Buffer.byteLength(raw));
 assert.equal(first.source_row_count,2);
 assert.equal(first.status,'active');
 assert.equal(count(db,'csv_source_record_versions'),2);
 assert.equal(count(db,'csv_batch_records'),2);
 assert.equal(count(db,'trades'),1);
 const trade=rows(db,'SELECT id FROM trades')[0].id;
 db.prepare("UPDATE trades SET comments='Keep my note' WHERE id=?").run(trade);
 assert.equal(save(db,body({...file,name:'renamed.csv'})).added,0);
 assert.equal(count(db,'csv_import_batches'),1);
 // Different bytes, overlapping rows, including a repeated logical source row.
 const repeated=trades+'\r\n'+trades.split('\r\n')[1];
 assert.equal(save(db,body(upload('trades.csv',repeated))).added,0);
 assert.equal(count(db,'csv_import_batches'),2);
 assert.equal(count(db,'csv_source_record_versions'),2);
 assert.equal(count(db,'csv_batch_records'),5);
 assert.deepEqual(rows(db,'SELECT source_row FROM csv_batch_records WHERE batch_id<>? ORDER BY source_row',first.id).map(r=>r.source_row),[2,3,4]);
 assert.deepEqual(rows(db,'SELECT id,comments,manual_pl FROM trades'),[{id:trade,comments:'Keep my note',manual_pl:115.5}]);
 assert.equal(count(db,'csv_projectx_position_aliases'),0);
}));

test('older order observations retain membership without regressing existing order status',()=>withDb(db=>{
 const working=opening.split(',');working[3]='Working';working[8]='';working[9]='';
 const stub=orders(working.join(','));
 const full=orders(opening,partial,closing);
 const b=body(upload('trades.csv',trades),upload('orders.csv',stub),upload('orders.csv',full));
 assert.equal(save(db,b).net,115.5);
 assert.equal(count(db,'trades'),1);
 assert.equal(count(db,'csv_import_batches'),3);
 const versions=rows(db,"SELECT payload_json FROM csv_source_record_versions WHERE format='TopstepX Orders' AND record_key='open'");
 assert.deepEqual(versions.map(r=>JSON.parse(r.payload_json).status).sort(),['Filled','Working']);
 assert.equal(count(db,'csv_batch_records'),6);
 const current=JSON.parse(rows(db,'SELECT records_json FROM topstep_csv_journals')[0].records_json);
 assert.equal(current.find((r:any)=>r.id==='open').status,'Filled');
 assert.equal(save(db,body(upload('older.csv',stub))).net,115.5);
 assert.equal(count(db,'csv_import_batches'),3);
}));

test('pre-provenance source versions are protected only on first tracked save',()=>withDb(db=>{
 const old=recognize(trades,adapters,{tradesAccount:account}).records;
 const original={...config,records:old};
 importTopstep(db,'owner',{...original,token:importTopstep(db,'owner',original).token},true);
 const journalId=rows(db,'SELECT id FROM trades')[0].id;
 db.prepare("UPDATE trades SET comments='existing' WHERE id=?").run(journalId);
 assert.equal(count(db,'csv_source_record_versions'),0);
 preview(db);
 assert.equal(count(db,'csv_source_record_versions'),0);
 save(db);
 assert.deepEqual(rows(db,'SELECT protected_pre_provenance FROM csv_source_record_versions').map(r=>r.protected_pre_provenance),[1,1]);
 const extra=orders(order('later-open',30,'Bid','Opening',200,1),order('later-close',40,'Ask','Closing',202,1));
 save(db,body(upload('later.csv',extra)));
 assert.equal(rows(db,'SELECT * FROM csv_source_record_versions WHERE protected_pre_provenance=1').length,2);
 assert.equal(rows(db,'SELECT * FROM csv_source_record_versions WHERE protected_pre_provenance=0').length,2);
 assert.equal(rows(db,'SELECT comments FROM trades WHERE id=?',journalId)[0].comments,'existing');
}));

test('multi-account Orders partition preserves row numbers; wrong account and owner are isolated',()=>withDb(db=>{
 const otherAccount='Other fixture account';
 const mixed=orders(opening,order('other-open',0,'Bid','Opening',200,1,otherAccount),partial,
  order('other-close',10,'Ask','Closing',202,1,otherAccount),closing);
 const f=upload('mixed.csv',mixed);
 const a=body(f);
 const b={...body(f),sourceAccount:otherAccount,costs:{[JSON.stringify([otherAccount,'MGC'])]:{fee:0.5,commission:0.25}}};
 assert.throws(()=>preview(db,{...a,sourceAccount:'Wrong account'}),/does not contain the selected account/);
 assert.equal(count(db,'csv_import_batches'),0);
 assert.equal(save(db,a).net,115.5);
 assert.equal(save(db,b).net,18.5);
 assert.equal(save(db,a,'other').net,115.5);
 const memberships=(user:string,source:string)=>rows(db,'SELECT source_row FROM csv_batch_records WHERE user_id=? AND source_account_key=? ORDER BY source_row',user,source).map(r=>r.source_row);
 assert.deepEqual(memberships('owner',account),[2,4,6]);
 assert.deepEqual(memberships('owner',otherAccount),[3,5]);
 assert.deepEqual(memberships('other',account),[2,4,6]);
 assert.equal(count(db,'csv_import_batches'),3);
 assert.equal(new Set(rows(db,'SELECT content_sha256 FROM csv_import_batches').map(r=>r.content_sha256)).size,1);
 assert.equal(count(db,'trades'),3);
}));

test('strict original-byte transport, stale preview, excluded batch and transaction rollback',()=>withDb(db=>{
 const b=body(upload('trades.csv',trades));
 const forged={...config,records:recognize(trades,adapters,{tradesAccount:account}).records};
 assert.throws(()=>importTopstepFiles(db,'owner',forged),/original CSV files/);
 assert.throws(()=>preview(db,body({name:'bad.csv',base64:'not base64!'})),/Invalid or oversized/);
 assert.throws(()=>preview(db,body(upload('bad.csv','a,b\n1,2'))),/Unrecognized/);
 assert.throws(()=>preview(db,body(upload('large.csv','x'.repeat(8*1024*1024+1)))),/Invalid or oversized/);
 const checked=preview(db,b);
 const original=db.serialize();
 assert.throws(()=>importTopstepFiles(db,'owner',{...b,token:'wrong'},true),/Preview changed/);
 assert.deepEqual(db.serialize(),original);
 db.exec("CREATE TRIGGER reject_membership BEFORE INSERT ON csv_batch_records BEGIN SELECT RAISE(ABORT,'fixture rollback'); END");
 const before=db.serialize();
 assert.throws(()=>importTopstepFiles(db,'owner',{...b,token:checked.token},true),/fixture rollback/);
 assert.deepEqual(db.serialize(),before);
 db.exec('DROP TRIGGER reject_membership');
 save(db,b);
 const stale=preview(db,b);
 save(db,body(upload('overlap.csv',trades+'\r\n')));
 const unchanged=db.serialize();
 assert.throws(()=>importTopstepFiles(db,'owner',{...b,token:stale.token},true),/Preview changed/);
 assert.deepEqual(db.serialize(),unchanged);
 const digest=createHash('sha256').update(trades).digest('hex');
 db.prepare("UPDATE csv_import_batches SET status='excluded',excluded_at='2026-12-18' WHERE content_sha256=?").run(digest);
 const excluded=db.serialize();
 assert.throws(()=>save(db,b),/excluded/);
 assert.deepEqual(db.serialize(),excluded);
}));

for(const first of ['csv','api'])test('tracked '+first+'-first import preserves matched journal ID, note and API-reported costs',()=>withDb(db=>{
 const contractId='CON.F.US.MGC.H25',conn='fixture-connection';
 const leg=(id:number,time:string,side:number,price:number,size:number,profitAndLoss:number|null):ProjectXTradeLeg=>
  ({id,accountId:44,contractId,creationTimestamp:'2025-02-03T09:00:'+time+'Z',side,price,size,profitAndLoss,
   fees:0.5,commissions:0.25,voided:false,orderId:id,fillId:id});
 const legs=[leg(1,'00.110',0,200,1,null),leg(2,'00.820',0,200,2,null),
  leg(3,'10.590',1,202,1,20),leg(4,'20.100',1,205,2,100)];
 if(first==='csv')save(db);
 db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES(?,'owner','projectx')").run(conn);
 db.prepare("INSERT INTO projectx_connections(id,broker_connection_id,account_settings) VALUES('child',?,?)")
  .run(conn,JSON.stringify({44:{accountName:account,displayName:'Friendly'}}));
 const sync=()=>reconcileProjectXHistory(db,'owner',conn,legs,new Map([[44,'Friendly']]),{[contractId]:'MGC'},1,false,[44]);
 if(first==='api')sync();
 const original=rows(db,'SELECT id FROM trades')[0].id;
 db.prepare("UPDATE trades SET comments='Keep' WHERE id=?").run(original);
 if(first==='csv')sync();
 assert.equal(save(db).matched,1);
 sync();
 assert.deepEqual(rows(db,'SELECT id,comments,manual_pl,fees,commissions FROM trades'),
  [{id:original,comments:'Keep',manual_pl:117,fees:2,commissions:1}]);
 assert.equal(count(db,'csv_import_batches'),1);
 assert.equal(count(db,'csv_batch_records'),2);
}));
