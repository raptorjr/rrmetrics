import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import csvRoutes from '../routes/csv-test';
import {importTopstepFiles} from './TopstepFileProvenance';
import {importTopstep,hasCsvBinding,topstepPreferences} from './TopstepJournal';
import {changeTopstepBatch} from './TopstepBatchHistory';
import {listTopstepBatches} from './TopstepBatchEvidence';
import {reconcileProjectXHistory} from './ProjectXSync';
import type {ProjectXTradeLeg} from './ProjectXReconstruction';

const {account,trades,orders,order,opening,partial,closing}=require('../../../scripts/fixtures/topstep-csv.cjs');
const {recognize}=require('../../../client/utils/csvImportSandbox');
const {adapters}=require('../../../client/utils/topstepCsvAdapter');
const conn='fixture-connection',contractId='CON.F.US.MGC.H25',apiId='px:'+conn+':px:44:'+contractId+':1';
const leg=(id:number,time:string,side:number,price:number,size:number,profitAndLoss:number|null):ProjectXTradeLeg=>
 ({id,accountId:44,contractId,creationTimestamp:'2025-02-03T09:00:'+time+'Z',side,price,size,profitAndLoss,
  fees:0.5,commissions:0.25,voided:false,orderId:id,fillId:id});
const legs=[leg(1,'00.110',0,200,1,null),leg(2,'00.820',0,200,2,null),
 leg(3,'10.590',1,202,1,20),leg(4,'20.100',1,205,2,100)];
const later=[leg(5,'30.000',0,210,1,null),leg(6,'40.000',1,212,1,20)];
const upload=(name:string,csv:string)=>({name,base64:Buffer.from(csv).toString('base64')});
const all=(db:Database.Database,sql:string,...args:any[])=>db.prepare(sql).all(...args) as any[];
const one=(db:Database.Database,sql:string,...args:any[])=>db.prepare(sql).get(...args) as any;
const count=(db:Database.Database,table:string)=>one(db,'SELECT count(*) n FROM '+table).n as number;
const sync=(db:Database.Database,input:ProjectXTradeLeg[]=legs,append=false)=>
 reconcileProjectXHistory(db,'owner',conn,input,new Map([[44,'Friendly']]),{[contractId]:'MGC'},1,false,[44],new Set(),{},append);
const body=(files:ReturnType<typeof upload>[],name=account,costs:any={})=>({sourceAccount:name,feeMode:'separate',costs,files});
function save(db:Database.Database,files=[upload('sole.csv',trades)],name=account,costs:any={},user='owner'){
 const b=body(files,name,costs);
 return importTopstepFiles(db,user,{...b,token:importTopstepFiles(db,user,b).token},true);
}
function batch(db:Database.Database,file='sole.csv',name=account,user='owner'){
 return listTopstepBatches(db,user,name).find(b=>b.filename===file)!.id;
}
const request=(action:'exclude'|'restore',name=account)=>({sourceAccount:name,action});
const preview=(db:Database.Database,file='sole.csv',action:'exclude'|'restore'='exclude',retainCosts=true)=>
 changeTopstepBatch(db,'owner',batch(db,file),{...request(action),retainCosts});
function apply(db:Database.Database,file='sole.csv',action:'exclude'|'restore'='exclude',confirmedFeeMode?:string,retainCosts=true){
 return changeTopstepBatch(db,'owner',batch(db,file),{...request(action),retainCosts,token:preview(db,file,action,retainCosts).token,confirmedFeeMode},true);
}
function connect(db:Database.Database){
 db.prepare("INSERT INTO broker_connections(id,owner,broker) VALUES(?,'owner','projectx')").run(conn);
 db.prepare('INSERT INTO projectx_connections(id,broker_connection_id,account_settings) VALUES(?,?,?)')
  .run('child',conn,JSON.stringify({44:{accountName:account,displayName:'Friendly'}}));
}
function withDb(fn:(db:Database.Database)=>void){
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  for(const user of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(user,user+'@example.invalid','fixture');
  fn(db);
 }finally{db.close();}
}

test('CSV account overview is read-only, scoped to owner and reflects surviving evidence after exclusion and restore',()=>withDb(db=>{
 save(db,[upload('sole.csv',trades),upload('overlap.csv',trades+'\r\n')]);
 save(db,[upload('separate.csv',trades)],'Other fixture account',{},'other');
 const before=db.serialize();
 const overview=()=>topstepPreferences(db,'owner').summaries;
 const [summary]=overview();
 assert.equal(overview().length,1);assert.equal(summary.name,account);
 assert.equal(summary.positions,1);assert.equal(summary.records,2);
 assert.equal(summary.start,Date.parse('2025-02-03T09:00:00Z'));
 assert.equal(summary.end,Date.parse('2025-02-03T09:00:20Z'));
 assert.equal(summary.activeFiles,2);assert.equal(summary.removedFiles,0);
 assert.ok(summary.lastImport);assert.deepEqual(db.serialize(),before);
 apply(db);
 assert.equal(overview()[0].activeFiles,1);assert.equal(overview()[0].positions,1);
 apply(db,'overlap.csv');
 assert.equal(overview()[0].activeFiles,0);assert.equal(overview()[0].removedFiles,2);
 assert.equal(overview()[0].positions,0);assert.equal(overview()[0].start,null);
 apply(db,'sole.csv','restore');
 assert.equal(overview()[0].positions,1);assert.equal(overview()[0].activeFiles,1);
 assert.equal(topstepPreferences(db,'other').summaries[0].name,'Other fixture account');
}));

test('file review distinguishes a genuinely new overlap from already-saved bytes without changing deduplication',()=>withDb(db=>{
 save(db);
 const files=[upload('renamed.csv',trades),upload('overlap.csv',trades+'\r\n')],input=body(files);
 const before=db.serialize(),p=importTopstepFiles(db,'owner',input);
 assert.deepEqual(db.serialize(),before);
 assert.equal(p.added,0);
 assert.deepEqual(p.fileResults,[{filename:'renamed.csv',sourceRows:2,status:'already-saved'},
  {filename:'overlap.csv',sourceRows:2,status:'new'}]);
 const result=importTopstepFiles(db,'owner',{...input,token:p.token},true);
 assert.deepEqual(result.fileResults,p.fileResults);
 assert.equal(count(db,'trades'),1);assert.equal(listTopstepBatches(db,'owner',account).length,2);
}));

test('sole tracked CSV file is removed and deliberately restored with the same journal identity; wrong-account recovery is isolated',()=>withDb(db=>{
 save(db);
 const id=one(db,'SELECT id FROM trades').id;
 save(db,[upload('other.csv',trades)],'Correct fixture account',{},'other');
 const original=db.serialize(),check=preview(db);
 assert.equal(check.removed,1);
 assert.equal(check.sourceRecordsRemoved,2);
 assert.equal(check.effects[0].beforeNet,115.5);
 assert.equal(check.effects[0].afterNet,null);
 assert.deepEqual(db.serialize(),original);
 assert.equal(apply(db).removed,1);
 assert.equal(count(db,'trades'),1);
 assert.equal(one(db,"SELECT records_json FROM topstep_csv_journals WHERE user_id='owner'").records_json,'[]');
 assert.equal(one(db,"SELECT links_json FROM topstep_csv_journals WHERE user_id='owner'").links_json,'{}');
 assert.equal(count(db,'csv_batch_records'),4);
 assert.equal(listTopstepBatches(db,'owner',account)[0].status,'excluded');
 assert.throws(()=>save(db),/excluded/);
 save(db,[upload('correct.csv',trades)],'Correct fixture account');
 assert.equal(count(db,'trades'),2);
 assert.equal(apply(db,'sole.csv','restore').restored,1);
 assert.equal(count(db,'trades'),3);
 assert.equal(one(db,'SELECT manual_pl FROM trades WHERE id=?',id).manual_pl,115.5);
 assert.equal(listTopstepBatches(db,'owner',account)[0].status,'active');
 assert.equal(save(db).added,0);
}));

test('another file or protected pre-provenance records keep the journal row and annotations',()=>withDb(db=>{
 const original={sourceAccount:account,feeMode:'separate',records:recognize(trades,adapters,{tradesAccount:account}).records};
 importTopstep(db,'owner',{...original,token:importTopstep(db,'owner',original).token},true);
 save(db,[upload('sole.csv',trades),upload('overlap.csv',trades+'\r\n')]);
 const id=one(db,'SELECT id FROM trades').id;
 db.prepare("UPDATE trades SET comments='Protected note' WHERE id=?").run(id);
 assert.equal(apply(db).removed,0);
 assert.equal(apply(db,'overlap.csv').removed,0);
 assert.equal(one(db,'SELECT comments FROM trades WHERE id=?',id).comments,'Protected note');
 assert.equal(apply(db,'sole.csv','restore').restored,0);
 assert.equal(count(db,'trades'),1);
}));

test('overlapping tracked files retain exact position until the final membership disappears',()=>withDb(db=>{
 save(db,[upload('sole.csv',trades),upload('other.csv',trades+'\r\n')]);
 const original=one(db,'SELECT id FROM trades').id;
 assert.equal(apply(db).removed,0);
 assert.equal(one(db,'SELECT id FROM trades').id,original);
 assert.equal(apply(db,'other.csv').removed,1);
 assert.equal(count(db,'trades'),0);
 assert.equal(apply(db,'sole.csv','restore').restored,1);
 assert.equal(one(db,'SELECT id FROM trades').id,original);
}));

for(const first of ['csv','api'])test(first+'-first exact API position survives last-file exclusion, later sync and restore with notes',()=>withDb(db=>{
 if(first==='csv')save(db);
 connect(db);sync(db);
 if(first==='api')save(db);
 const id=one(db,'SELECT id FROM trades').id;
 assert.equal(id.startsWith(first==='csv'?'tsx:':'px:'),true);
 db.prepare("UPDATE trades SET comments='Keep note',screenshot='fixture' WHERE id=?").run(id);
 db.prepare("INSERT INTO tags(id,user_id,name,color) VALUES('tag','owner','Review','#112233')").run();
 db.prepare("INSERT INTO trade_tags(trade_id,tag_id) VALUES(?,'tag')").run(id);
 db.prepare("INSERT INTO projectx_trade_reviews(broker_connection_id,account_id,position_key,execution_fingerprint,revision,review_json,updated_at) VALUES(?,44,?,'fixture',1,'{}','2026-12-18')")
  .run(conn,'px:44:'+contractId+':1');
 const initial=one(db,'SELECT * FROM trades WHERE id=?',id),checked=preview(db);
 assert.equal(checked.removed,0);assert.equal(checked.keptApi,1);
 assert.equal(checked.effects[0].beforeNet,117);
 const raw=all(db,'SELECT * FROM projectx_trade_legs ORDER BY trade_id');
 apply(db);
 assert.deepEqual(one(db,'SELECT * FROM trades WHERE id=?',id),initial);
 assert.deepEqual(all(db,'SELECT * FROM projectx_trade_legs ORDER BY trade_id'),raw);
 assert.equal(count(db,'csv_projectx_position_aliases'),first==='csv'?1:0);
 assert.ok(hasCsvBinding(db,'owner',conn,44));
 sync(db,[]);
 assert.equal(sync(db,later,true).newTradesImported,1);
 assert.equal(count(db,'trades'),2);
 assert.equal(apply(db,'sole.csv','restore').keptApi,1);
 assert.deepEqual(one(db,'SELECT id,comments,screenshot,manual_pl,fees,commissions FROM trades WHERE projectx_trade_id=?',apiId),
  {id,comments:'Keep note',screenshot:'fixture',manual_pl:117,fees:2,commissions:1});
 assert.equal(count(db,'trade_tags'),1);assert.equal(count(db,'projectx_trade_reviews'),1);
 assert.equal(count(db,'trades'),2);
}));

test('API-linked position with wholly missing fee component cannot retain removed CSV cost evidence',()=>withDb(db=>{
 save(db);connect(db);sync(db,legs.map(l=>({...l,fees:null})));
 const before=db.serialize();
 const checked=preview(db);assert.match(checked.blocked?.message??'',/costs missing from the API position/);assert.equal(checked.token,null);
 assert.deepEqual(db.serialize(),before);
}));

test('retain exact reported historical costs without new rates, even across subsequent imports and restoration',()=>withDb(db=>{
 const ordersCsv=orders(opening,partial,closing);
 save(db,[upload('sole.csv',trades),upload('orders.csv',ordersCsv)]);
 const id=one(db,'SELECT id FROM trades').id;
 db.prepare("UPDATE trades SET comments='Keep note' WHERE id=?").run(id);
 const row=()=>one(db,'SELECT id,comments,manual_pl,fees,commissions FROM trades WHERE id=?',id);
 const initial=row(),before=db.serialize(),batchId=batch(db),p=preview(db);
 assert.deepEqual(p.retention,{positions:1,enabled:true});
 assert.equal(p.blocked,null);assert.equal(p.removed,0);assert.equal(p.updated,0);assert.deepEqual(p.effects,[]);
 assert.deepEqual(db.serialize(),before);
 const input=request('exclude');
 assert.throws(()=>changeTopstepBatch(db,'owner',batchId,{...input,token:p.token},true),/Confirm retention/);
 assert.throws(()=>changeTopstepBatch(db,'owner',batchId,{...input,token:p.token,retainCosts:false},true),/trading cost evidence/);
 assert.deepEqual(db.serialize(),before);
 apply(db);
 const link=()=>Object.values(JSON.parse(one(db,'SELECT links_json FROM topstep_csv_journals').links_json))[0] as any;
 assert.deepEqual(link().retainedCosts,{batchId,gross:120,fees:3,commissions:1.5});
 assert.equal(link().cost,'retained');assert.deepEqual(row(),initial);
 assert.deepEqual(topstepPreferences(db,'owner').accounts[0].costs,{});
 assert.equal(listTopstepBatches(db,'owner',account).find(b=>b.id===batchId)!.status,'excluded');
 // Replaying identical bytes and previewing a disjoint Orders position must
 // not turn retained historical totals into a rate for the new trade.
 save(db,[upload('orders-again.csv',ordersCsv)]);
 assert.deepEqual(row(),initial);
 const laterOrders=orders(order('new-open',30,'Bid','Opening',210,1),order('new-close',40,'Ask','Closing',212,1));
 const pending=importTopstepFiles(db,'owner',body([upload('later.csv',laterOrders)]));
 assert.equal(pending.positions,1);assert.ok(pending.issues.some(i=>i.reason==='Missing Orders costs'));
 assert.deepEqual(row(),initial);
 // Restoring actual Trades evidence supersedes the retained snapshot.
 apply(db,'sole.csv','restore');assert.equal(link().retainedCosts,undefined);assert.deepEqual(row(),initial);
 apply(db);assert.deepEqual(row(),initial);
 // A fresh matching report with different actual costs supersedes the
 // snapshot; no change to the trade identity or user annotation.
 const fresh=trades.replace(',1,20,1,Long,0.5',',2,20,1,Long,0.5');
 save(db,[upload('fresh.csv',fresh)]);
 assert.equal(link().retainedCosts,undefined);assert.equal(row().manual_pl,114.5);assert.equal(row().comments,'Keep note');
}));

test('retained reported costs never replace independently reported API costs',()=>withDb(db=>{
 save(db,[upload('sole.csv',trades),upload('orders.csv',orders(opening,partial,closing))]);
 connect(db);sync(db,legs.map(l=>({...l,fees:null})));
 const initial=one(db,'SELECT id,manual_pl,fees,commissions FROM trades');
 assert.deepEqual(preview(db).retention,{positions:1,enabled:true});
 apply(db);
 assert.deepEqual(one(db,'SELECT id,manual_pl,fees,commissions FROM trades'),initial);
 sync(db,legs);
 const updated=one(db,'SELECT id,manual_pl,fees,commissions FROM trades');
 assert.equal(updated.id,initial.id);assert.equal(updated.fees,2);assert.equal(updated.commissions,1);assert.equal(updated.manual_pl,117);
 const link=Object.values(JSON.parse(one(db,'SELECT links_json FROM topstep_csv_journals').links_json))[0] as any;
 assert.equal(link.retainedCosts,undefined);assert.equal(link.cost,'api');
}));

test('exact surviving Orders with missing costs require inline rates and a fresh explicit removal preview',()=>withDb(db=>{
 save(db,[upload('sole.csv',trades),upload('orders.csv',orders(opening,partial,closing))]);
 const id=one(db,'SELECT id FROM trades').id;
 db.prepare("UPDATE trades SET comments='Keep note' WHERE id=?").run(id);
 const before=db.serialize(),batchId=batch(db),input={...request('exclude'),retainCosts:false};
 const blocked=preview(db,'sole.csv','exclude',false);
 assert.equal(blocked.token,null);
 assert.match(blocked.blocked?.message??'',/remove its trading cost evidence/);
 assert.deepEqual(blocked.blocked?.report?.issues.map(i=>[i.contract,i.reason]),[['MGCH5','Missing Orders costs']]);
 assert.throws(()=>changeTopstepBatch(db,'owner',batchId,{...input,token:null},true),/trading cost evidence/);
 const key=JSON.stringify([account,'MGC']),costs={[key]:{fee:'0.75',commission:'0.25'}};
 for(const invalid of [{[JSON.stringify(['wrong','MGC'])]:{fee:0,commission:0}},{[key]:{fee:-1,commission:0}},{[key]:{fee:0,commission:'nope'}}])
  assert.throws(()=>changeTopstepBatch(db,'owner',batchId,{...input,costs:invalid}),/valid costs/);
 const partialPreview=changeTopstepBatch(db,'owner',batchId,{...input,costs:{[key]:{fee:0.75}}});
 assert.equal(partialPreview.token,null);assert.deepEqual(partialPreview.blocked?.report?.settings.costs,{});
 const p=changeTopstepBatch(db,'owner',batchId,{...input,costs});
 assert.equal(p.blocked,null);assert.ok(p.token);assert.equal(p.updated,1);assert.equal(p.removed,0);
 assert.equal(p.effects[0].afterNet,114);assert.deepEqual(db.serialize(),before);
 assert.throws(()=>changeTopstepBatch(db,'owner',batchId,{...input,costs:{[key]:{fee:1,commission:0.25}},token:p.token},true),/preview changed/);
 assert.deepEqual(db.serialize(),before);
 const result=changeTopstepBatch(db,'owner',batchId,{...input,costs,token:p.token},true);
 assert.equal(result.updated,1);
 assert.deepEqual(one(db,'SELECT id,comments,manual_pl FROM trades'),{id,comments:'Keep note',manual_pl:114});
 assert.deepEqual(topstepPreferences(db,'owner').accounts[0].costs[key],{fee:0.75,commission:0.25});
 assert.equal(listTopstepBatches(db,'owner',account).find(b=>b.id===batchId)!.status,'excluded');
 assert.equal(apply(db,'sole.csv','restore').updated,1);
 assert.equal(one(db,'SELECT manual_pl FROM trades').manual_pl,115.5);
}));

test('configured costs keep an exact Orders position when reported Trades evidence is excluded',()=>withDb(db=>{
 const costs={[JSON.stringify([account,'MGC'])]:{fee:0.75,commission:0.25}};
 save(db,[upload('sole.csv',trades),upload('orders.csv',orders(opening,partial,closing))],account,costs);
 const id=one(db,'SELECT id FROM trades').id;
 const keep=preview(db);assert.deepEqual(keep.retention,{positions:1,enabled:true});assert.deepEqual(keep.effects,[]);
 const checked=preview(db,'sole.csv','exclude',false);
 assert.equal(checked.removed,0);assert.equal(checked.updated,1);
 assert.equal(checked.effects[0].afterNet,114);
 apply(db,'sole.csv','exclude',undefined,false);
 assert.equal(one(db,'SELECT id FROM trades').id,id);
 assert.equal(one(db,'SELECT manual_pl FROM trades').manual_pl,114);
 assert.equal(apply(db,'sole.csv','restore').updated,1);
 assert.equal(one(db,'SELECT manual_pl FROM trades').manual_pl,115.5);
}));

test('dropping cost evidence while other nonzero-commission Trades remain requires confirmed interpretation',()=>withDb(db=>{
 const lines=trades.split('\r\n');
 const remaining=lines[0]+'\r\n'+lines[1].replace('trade-1','later').replace('09:00:00','09:00:30').replace('09:00:10','09:00:40');
 save(db,[upload('sole.csv',trades),upload('remaining.csv',remaining)]);
 const checked=preview(db);assert.equal(checked.confirmation,'separate');
 const before=db.serialize();
 assert.throws(()=>changeTopstepBatch(db,'owner',batch(db),{...request('exclude'),token:checked.token},true),/Confirm the remembered/);
 assert.deepEqual(db.serialize(),before);
 assert.equal(apply(db,'sole.csv','exclude','separate').removed,1);
 assert.equal(count(db,'trades'),1);
}));

for(const [label,sql] of [
 ['notes',"UPDATE trades SET comments='Personal note'"],
 ['attachments',"UPDATE trades SET image_attachments='[\"fixture\"]'"],
 ['screenshot',"UPDATE trades SET screenshot='fixture'"],
 ['manual edit',"UPDATE trades SET manual_pl=321"],
 ['tag',"INSERT INTO tags(id,user_id,name,color) VALUES('tag','owner','fixture','#112233'); INSERT INTO trade_tags SELECT id,'tag' FROM trades"],
 ['rule check',"INSERT INTO strategy_rules(id,user_id,label,type) VALUES('rule','owner','fixture','trade'); INSERT INTO trade_rule_checks(id,user_id,trade_id,rule_id,followed) SELECT 'check','owner',id,'rule',1 FROM trades"],
 ['other provider',"INSERT INTO tradezella_imported_trades(id,user_id,source_account_name,source_fingerprint,trade_id) SELECT 'mapping','owner','Other','fixture',id FROM trades"]
])test('file-only position with '+label+' is not deleted',()=>withDb(db=>{
 save(db);db.exec(sql);
 const before=db.serialize();
 if(label==='manual edit')assert.throws(()=>preview(db),/safe journal change/);
 else{const checked=preview(db);assert.match(checked.blocked?.message??'',/would lose that data/);assert.equal(checked.token,null);}
 assert.deepEqual(db.serialize(),before);
}));

test('stale preview, wrong scope and injected status-write failure leave all data unchanged',()=>withDb(db=>{
 save(db);
 const checked=preview(db),id=batch(db);
 assert.throws(()=>changeTopstepBatch(db,'other',id,request('exclude')),/not found/);
 assert.throws(()=>changeTopstepBatch(db,'owner',id,request('exclude','Wrong account')),/not found/);
 save(db,[upload('overlap.csv',trades+'\r\n')]);
 const original=db.serialize();
 assert.throws(()=>changeTopstepBatch(db,'owner',id,{...request('exclude'),token:checked.token},true),/preview changed/);
 assert.deepEqual(db.serialize(),original);
 apply(db,'overlap.csv');
 const next=preview(db);
 db.exec("CREATE TRIGGER reject_batch_change BEFORE UPDATE ON csv_import_batches BEGIN SELECT RAISE(ABORT,'fixture rollback'); END");
 const before=db.serialize();
 assert.throws(()=>changeTopstepBatch(db,'owner',id,{...request('exclude'),token:next.token},true),/fixture rollback/);
 assert.deepEqual(db.serialize(),before);
}));

test('partial surviving filled Orders evidence cannot be silently discarded',()=>withDb(db=>{
 save(db,[upload('sole.csv',trades),upload('partial.csv',orders(opening,partial))]);
 const before=db.serialize();
 const checked=preview(db);assert.equal(checked.token,null);assert.equal(checked.blocked?.report,null);
 assert.match(checked.blocked?.message??'',/complete matching Trades or Orders export/);
 assert.ok(checked.blocked?.position);
 assert.throws(()=>changeTopstepBatch(db,'owner',batch(db),{...request('exclude'),token:null,costs:{[JSON.stringify([account,'MGC'])]:{fee:0,commission:0}}},true),/cannot prove/);
 assert.deepEqual(db.serialize(),before);
}));

test('authenticated CSV routes expose scoped metadata and require current profile plus preview token',async()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
  db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','fixture@example.invalid','fixture')").run();
  save(db);
  const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
  app.use('*',async(c,next)=>{c.set('db',db);c.set('user',{id:'owner',email:'fixture@example.invalid'});await next();});
  app.route('/',csvRoutes);
  const url='/api/csv/topstep/batches';
  const listed=await app.request(url+'?sourceAccount='+encodeURIComponent(account));
  assert.equal(listed.status,200);assert.equal(listed.headers.get('Cache-Control'),'no-store');
  const list=await listed.json() as {batches:{id:string;filename:string}[]};
  assert.equal(list.batches[0].filename,'sole.csv');assert.equal('payload_json' in list.batches[0],false);
  const post=(step:string,body:unknown)=>app.request(url+'/'+list.batches[0].id+'/'+step,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await post('preview',{...request('exclude'),profile:'other'})).status,409);
  const before=db.serialize(),res=await post('preview',{...request('exclude'),profile:'owner'});
  assert.equal(res.status,200);assert.deepEqual(db.serialize(),before);
  const checked=await res.json() as {token:string;removed:number};assert.equal(checked.removed,1);
  assert.equal((await post('apply',{...request('exclude'),profile:'owner',token:'stale'})).status,400);
  assert.deepEqual(db.serialize(),before);
  assert.equal((await post('apply',{...request('exclude'),profile:'owner',token:checked.token})).status,200);
  assert.equal(count(db,'trades'),0);
 }finally{db.close();}
});

test('remaining active Trades evidence recalculates inferred Orders rates without retaining the removed rate',()=>withDb(db=>{
 const lines=trades.split('\r\n');
 const otherDay=lines[0]+'\r\n'+lines[1].replace('trade-1','other-day').replaceAll('02/03/2025','02/04/2025').replace(',1,20,1,Long,0.5',',2,20,1,Long,1');
 const extra=orders(order('later-open',30,'Bid','Opening',210,1),order('later-close',40,'Ask','Closing',212,1));
 save(db,[upload('sole.csv',trades),upload('other-day.csv',otherDay),upload('orders.csv',extra)]);
 const id=one(db,"SELECT id FROM trades WHERE enter_time LIKE '%09:00:30%'").id;
 assert.equal(one(db,'SELECT manual_pl FROM trades WHERE id=?',id).manual_pl,18.5);
 const checked=preview(db);
 assert.equal(checked.removed,1);assert.equal(checked.updated,1);
 assert.equal(checked.effects.find(e=>e.id===id)?.afterNet,17);
 apply(db,'sole.csv','exclude','separate');
 assert.equal(one(db,'SELECT manual_pl FROM trades WHERE id=?',id).manual_pl,17);
}));

test('unchanged sync timestamps do not invalidate an otherwise identical preview; partial known API costs survive',()=>withDb(db=>{
 save(db);connect(db);sync(db,legs.map((l,i)=>({...l,fees:i===3?0.5:null,commissions:0})));
 const id=one(db,'SELECT id FROM trades').id;
 const checked=preview(db);
 db.prepare("UPDATE topstep_csv_journals SET updated_at='2026-12-19T00:00:00.000Z'").run();
 assert.equal(preview(db).token,checked.token);
 changeTopstepBatch(db,'owner',batch(db),{...request('exclude'),token:checked.token},true);
 assert.deepEqual(one(db,'SELECT fees,commissions,manual_pl FROM trades WHERE id=?',id),{fees:0.5,commissions:0,manual_pl:119.5});
}));
