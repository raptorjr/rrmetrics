import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {importGenericFile,listGenericAccounts,saveReportTimeZone,saveGenericMarketRates,changeGenericAccountRevision,getGenericAccount} from './GenericCsvImport';
import {setGenericFolderMode,startGenericBrowserWatch,ingestGenericBrowserFiles} from './GenericCsvFolderMonitor';
import {changeGenericOverlap,changeGenericBatch,changeGenericAccount,listGenericBatches} from './GenericCsvBatchHistory';
import {changeGenericFormat,listGenericFormats} from './GenericCsvFormats';
import {saveGenericAvailability,saveCsvProvider,listCsvProviders} from './CsvImportAvailability';
import {updateTrade,deleteTrade} from '../db/trades';
const {initialMapping}=require('../../../client/utils/genericCsvPreview.js');
const {validateDefinition}=require('../../../client/utils/genericCsvFormats.js');
const headers=['Symbol','EntryTime','ExitTime','EntryPrice','ExitPrice','Qty','Side','GrossPL','NetPL','ExchangeFees','Commission','TradeID'];
const define=(mapping:any={})=>validateDefinition({schemaVersion:1,headers,delimiter:',',mapping:{...initialMapping(headers),...mapping},conventions:{decimal:'auto',dateFormat:'auto',costSign:'auto',zone:''}});
const id='10000000-0000-4000-8000-000000000001';
type Row={id?:string;symbol?:string;day?:string;time?:string;gross?:string;net?:string;fees?:string;commission?:string};
const row=({id='one',symbol='MGC',day='01',time='10:00:00',gross='10',net='8',fees='1',commission='1'}:Row={})=>
 [symbol,`2026-12-${day}T${time}Z`,`2026-12-${day}T11:00:00Z`,'10','11','1','Long',gross,net,fees,commission,id].join(',');
const file=(rows:string[],name='fixture.csv')=>({name,base64:Buffer.from([headers.join(','),...rows].join('\n')).toString('base64')});
function withDb(run:(db:any)=>unknown){
 const db=new Database(':memory:');
 db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','owner@fixture.invalid','fixture')").run();
 db.prepare("INSERT INTO tags(id,user_id,name,color) VALUES('tag','owner','Fixture','#123456')").run();
 saveGenericAvailability(db,'owner',{profile:'owner',enabled:true});
 const done=()=>{assert.deepEqual(db.pragma('foreign_key_check'),[]);db.close();};
 return Promise.resolve(run(db)).then(done);
}
const plan=(db:any,body:any)=>importGenericFile(db,'owner',body);
const save=(db:any,body:any)=>importGenericFile(db,'owner',{...body,token:plan(db,body).token},true) as any;
const first=(rows:string[],definition=define(),extra={})=>({profile:'owner',newAccount:{id,name:'Account',currency:'USD'},format:{name:'Format',definition},file:file(rows),...extra});
const next=(rows:string[],extra={})=>({profile:'owner',accountId:id,file:file(rows),...extra});
const trades=(db:any)=>db.prepare('SELECT * FROM trades ORDER BY enter_time,id').all();
function history(db:any,filename:string|null,action:string){
 const batch=listGenericBatches(db,'owner',id).batches.find(b=>(!filename||b.filename===filename)&&(b.status==='active')===(action==='exclude'))!;
 const body={profile:'owner',accountId:id,action},p=changeGenericBatch(db,'owner',batch.id,body);
 return changeGenericBatch(db,'owner',batch.id,{...body,token:p.token},true);
}
function manage(db:any,action:string,name='Renamed'){
 const body={profile:'owner',action,name},p=changeGenericAccount(db,'owner',id,body);
 return changeGenericAccount(db,'owner',id,{...body,token:p.token},true);
}
// The payload the journal edit form sends when only a comment is typed.
async function comment(db:any,t:any,text:string){
 const seconds=(v:string)=>new Date(Math.floor(Date.parse(v)/1000)*1000).toISOString();
 await updateTrade(db,'owner',{_id:t.id,ticker:t.ticker.toUpperCase().trim(),enterTime:seconds(t.enter_time),exitTime:seconds(t.exit_time),
  enterPrice:t.enter_price,exitPrice:t.exit_price,quantity:t.quantity,manualPL:t.manual_pl,comments:text,isEval:false,account:t.account,tags:[]});
}
function watch(db:any){
 const body={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
 setGenericFolderMode(db,'owner',{...body,mode:'browser'});startGenericBrowserWatch(db,'owner',body);
 return (rows:string[],name:string)=>{const r=ingestGenericBrowserFiles(db,'owner',{...body,files:[file(rows,name)]});return {imported:r.imported,pending:r.watches[0].pending};};
}

for(const [label,options] of Object.entries({'breakeven':{gross:'2',net:'0'},'mixed-case symbol':{symbol:'MGC Feb27'},'milliseconds':{time:'10:00:00.250'}}))
 test('a comment on an imported trade changes nothing else: '+label,()=>withDb(async db=>{
  save(db,first([row(options)]));
  const before=trades(db)[0];
  await comment(db,before,'Owner note');
  assert.deepEqual(trades(db)[0],{...before,comments:'Owner note'});
  assert.equal(save(db,next([row(options),row({id:'two'})])).newTrades,1);
  manage(db,'rename');
 }));

test('a real journal edit and a deletion are respected without locking import, history, rename or removal',()=>withDb(async db=>{
 save(db,first([row(),row({id:'two',day:'02'}),row({id:'three',day:'03'})]));
 const [one,two]=trades(db);
 db.prepare('UPDATE trades SET exit_price=12,manual_pl=9 WHERE id=?').run(one.id);
 await deleteTrade(db,'owner',two.id);
 const overlap=next([row(),row({id:'two',day:'02'}),row({id:'four',day:'04'})]);
 const preview=plan(db,overlap);
 assert.deepEqual([preview.newTrades,preview.changedTrades,preview.deletedTrades],[1,0,1]);
 save(db,overlap);
 assert.equal(trades(db).find((t:any)=>t.id===one.id).exit_price,12);
 assert.equal(trades(db).some((t:any)=>t.id===two.id),false,'a deleted trade stays deleted');
 manage(db,'rename');
 assert.ok(trades(db).every((t:any)=>t.account==='Renamed'));
 assert.throws(()=>manage(db,'remove'),/1 trade \(MGC\) with journal edits, annotations/);
 await deleteTrade(db,'owner',one.id);
 manage(db,'remove');
 assert.equal(trades(db).length,0);
}));

test('a wrong mapping is corrected by removing the file, adopting the revision and importing the same file again',()=>withDb(db=>{
 const rows=[row({net:'8',fees:'1.5',commission:'0.5'}),row({id:'two',day:'02'})];
 save(db,first(rows,define({fees:{mode:'column',column:'Commission'},commissions:{mode:'column',column:'ExchangeFees'}})));
 assert.equal(trades(db)[0].fees,0.5);
 const format=getGenericAccount(db,'owner',id).account.format.id;
 changeGenericFormat(db,'owner',{profile:'owner',action:'revise',id:format,version:1,name:'Format',definition:define()});
 const body={profile:'owner',formatId:format,expectedVersion:1,targetVersion:2},p=changeGenericAccountRevision(db,'owner',id,body);
 changeGenericAccountRevision(db,'owner',id,{...body,token:p.token},true);
 assert.throws(()=>plan(db,next(rows)),/first remove it under Saved CSV files/);
 history(db,null,'exclude');
 const preview=plan(db,next(rows));
 assert.equal(preview.replacesRemovedFile,true);assert.equal(preview.newTrades,2);
 save(db,next(rows));
 assert.deepEqual([trades(db)[0].fees,trades(db)[0].commissions],[1.5,0.5]);
 assert.equal(listGenericBatches(db,'owner',id).batches.length,1);
 // The corrected file is now ordinary evidence.
 history(db,null,'exclude');history(db,null,'restore');
 assert.deepEqual([trades(db)[0].fees,trades(db)[0].commissions],[1.5,0.5]);
 assert.throws(()=>{history(db,null,'exclude');plan(db,next(rows));},/explicit file restoration/);
}));

test('a broker correction asks once, keeps notes and tags, and file removal returns to the remaining evidence',()=>withDb(async db=>{
 save(db,first([row(),row({id:'edited',day:'03'})],undefined,{file:file([row(),row({id:'edited',day:'03'})],'old.csv')}));
 const [one,edited]=trades(db);
 await comment(db,one,'Owner note');
 db.prepare("INSERT INTO trade_tags(trade_id,tag_id) VALUES(?,'tag')").run(one.id);
 db.prepare('UPDATE trades SET exit_price=12 WHERE id=?').run(edited.id);
 const corrected=next([row({net:'7.5',commission:'1.5'}),row({id:'edited',day:'03',net:'7',commission:'2'}),row({id:'new',day:'02'})]);
 corrected.file.name='corrected.csv';
 const preview=plan(db,corrected);
 assert.deepEqual([preview.newTrades,preview.changedTrades,preview.editedChanges],[1,2,1]);
 assert.equal(preview.changes[0].before.commissions,1);assert.equal(preview.changes[0].after.commissions,1.5);
 assert.throws(()=>importGenericFile(db,'owner',{...corrected,token:preview.token},true),/update or keep/);
 save(db,{...corrected,changedTrades:'update'});
 const updated=trades(db).find((t:any)=>t.id===one.id);
 assert.deepEqual([updated.commissions,updated.manual_pl,updated.comments],[1.5,7.5,'Owner note']);
 assert.equal(db.prepare('SELECT COUNT(*) FROM trade_tags').pluck().get(),1);
 assert.equal(trades(db).find((t:any)=>t.id===edited.id).exit_price,11);
 assert.equal(trades(db).length,3);
 assert.equal(plan(db,next([row({net:'7.5',commission:'1.5'}),row({id:'later',day:'09'})])).changedTrades,0,'an accepted value is not asked again');
 const removed=history(db,'corrected.csv','exclude') as any;
 assert.deepEqual([removed.removedTrades,removed.updatedTrades],[1,2]);
 const reverted=trades(db).find((t:any)=>t.id===one.id);
 assert.deepEqual([reverted.commissions,reverted.comments],[1,'Owner note']);
 history(db,'corrected.csv','restore');
 assert.equal(trades(db).find((t:any)=>t.id===one.id).commissions,1.5);
}));

test('keeping journal values still imports new trades and is not asked again for the same correction',()=>withDb(db=>{
 save(db,first([row()]));
 save(db,next([row({net:'7.5',commission:'1.5'}),row({id:'two',day:'02'})],{changedTrades:'keep'}));
 assert.deepEqual(trades(db).map((t:any)=>t.commissions),[1,1]);
 assert.equal(plan(db,next([row({net:'7.5',commission:'1.5'}),row({id:'three',day:'03'})])).changedTrades,0);
 assert.equal(plan(db,next([row({net:'7',commission:'2'})])).changedTrades,1,'a further correction is shown');
}));

test('identical ID-less rows need one confirmation, then overlap without duplicates',()=>withDb(db=>{
 const same=row({id:''}),body=first([same,same,same]);
 const preview=plan(db,body);
 assert.deepEqual([preview.newTrades,preview.identicalTrades],[3,2]);
 assert.throws(()=>importGenericFile(db,'owner',{...body,token:preview.token},true),/separate trades/);
 save(db,{...body,confirmIdentical:true});
 assert.equal(trades(db).length,3);
 const overlap=plan(db,next([same,same,same,row({id:'',day:'02'})]));
 assert.deepEqual([overlap.newTrades,overlap.alreadySaved,overlap.identicalTrades],[1,3,0]);
 const ingest=watch(db);
 assert.equal(ingest([same,same,same,row({id:'',day:'02'})],'overlap.csv').imported,true);
 const pending=ingest([same,same,same,same],'fourth.csv');
 assert.equal(pending.imported,false);assert.match(pending.pending[0].message??'',/identical rows/);
 history(db,'overlap.csv','exclude');assert.equal(trades(db).length,3);
}));

test('an ID-less cost correction updates the same trade instead of duplicating it',()=>withDb(db=>{
 save(db,first([row({id:''})]));
 const [before]=trades(db),correction=next([row({id:'',net:'7.5',commission:'1.5'})]);
 assert.deepEqual([plan(db,correction).newTrades,plan(db,correction).changedTrades],[0,1]);
 save(db,{...correction,changedTrades:'update'});
 assert.equal(trades(db).length,1);
 assert.deepEqual([trades(db)[0].id,trades(db)[0].commissions],[before.id,1.5]);
}));

test('after a rate change automatic import continues; only a file with affected saved trades is reviewed',()=>withDb(db=>{
 const market=define({fees:{mode:'market'},commissions:{mode:'market'},net:{mode:'none'},tradeId:{mode:'none'}});
 const rates={MGC:{fees:'1',commissions:'1'}},higher={MGC:{fees:'1',commissions:'2'}};
 save(db,first([row({day:'01'})],market,{marketRates:rates,rememberMarketRates:true}));
 const ingest=watch(db),format=getGenericAccount(db,'owner',id).account.format;
 saveGenericMarketRates(db,'owner',id,{profile:'owner',formatId:format.id,formatVersion:format.version,expectedMarketRates:rates,marketRates:higher});
 assert.equal(ingest([row({day:'02'})],'two.csv').imported,true);
 assert.equal(ingest([row({day:'03'})],'three.csv').imported,true);
 assert.deepEqual(trades(db).map((t:any)=>t.commissions),[1,2,2]);
 const overlap=ingest([row({day:'01'}),row({day:'04'})],'overlap.csv');
 assert.equal(overlap.imported,false);assert.match(overlap.pending[0].message??'',/1 saved trade has different source details/);
 save(db,next([row({day:'01'}),row({day:'04'})],{changedTrades:'keep'}));
 assert.deepEqual(trades(db).map((t:any)=>t.commissions),[1,2,2,2]);
}));

test('evidence written before this change, with one version per trade, still loads and accepts corrections',()=>withDb(db=>{
 save(db,first([row({id:''}),row({id:'x',day:'02'})]));
 const keys=db.prepare('SELECT record_key FROM csv_source_record_versions').pluck().all();
 assert.ok(keys.some((k:string)=>/^details:[0-9a-f]{64}$/.test(k))&&keys.some((k:string)=>k.startsWith('id:')));
 db.prepare("UPDATE csv_source_record_versions SET payload_json=json_set(payload_json,'$.fees',99) WHERE record_key LIKE 'id:%'").run();
 assert.throws(()=>plan(db,next([row({id:'y'})])),/evidence is inconsistent/,'tampered evidence is still refused');
}));

test('random imports, edits, deletions, corrections and file changes never lock the account, duplicate a trade or lose a note',async()=>{
 let seed=1;
 const random=(n:number)=>{seed=(seed*1103515245+12345)&0x7fffffff;return Math.floor(seed/0x7fffffff*n)%n;};
 const refused=/explicit file restoration|first remove it|with journal edits, annotations|Conflicting rows/;
 for(let run=0;run<40;run++)await withDb(async db=>{
  const ids=run%2===0;
  const line=(i:number,commission:number)=>row({id:ids?'t'+i:'',day:String(i+10),net:String(9-commission),commission:String(commission)});
  save(db,first([line(0,1)]));
  for(let step=0;step<25;step++){
   const before=trades(db),t=before[random(before.length||1)],op=random(10);
   let released:string|null=null; // the one trade whose note this step may drop
   try{
    if(op<5){
     const rows:string[]=[];
     for(let i=0;i<8;i++)if(random(2)){const l=line(i,random(3));rows.push(l);if(!ids&&random(7)===0)rows.push(l);}
     if(rows.length)save(db,next(rows,{changedTrades:random(2)?'update':'keep',confirmIdentical:true}));
    }else if(op===5){if(t){released=t.id;await deleteTrade(db,'owner',t.id);}}
    else if(op===6){if(t){released=t.id;db.prepare('UPDATE trades SET exit_price=?,comments=? WHERE id=?').run(20+random(5),random(2)?'note':'',t.id);}}
    else if(op===7)manage(db,'rename',`Name ${run}-${step}`);
    else{
     const batches=listGenericBatches(db,'owner',id).batches,batch=batches[random(batches.length)];
     const body={profile:'owner',accountId:id,action:batch.status==='active'?'exclude':'restore'},p=changeGenericBatch(db,'owner',batch.id,body);
     changeGenericBatch(db,'owner',batch.id,{...body,token:p.token},true);
    }
   }catch(e:any){assert.match(e.message,refused);assert.deepEqual(trades(db),before);}
   const after=trades(db);
   if(ids)assert.equal(new Set(after.map((x:any)=>x.enter_time)).size,after.length);
   for(const x of before)if(x.comments==='note'&&x.id!==released)assert.ok(after.some((y:any)=>y.id===x.id&&y.comments==='note'));
  }
 });
});

const tradovateHead='symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration';
const tradovateRow=({symbol='MESZ6',buy='101',sell='102',bp='6000.25',sp='6001.25',pnl='$5.00',bought='12/18/2026 09:30:00',sold='12/18/2026 09:31:00'}={})=>[symbol,-2,0,0.25,buy,sell,1,bp,sp,pnl,bought,sold,'1min'].join(',');
const tradovateFile=(rows:string[],name='Performance.csv')=>({name,base64:Buffer.from([tradovateHead,...rows].join('\n')).toString('base64')});
const tradovateLong=tradovateRow(),tradovateShort=tradovateRow({buy:'104',sell:'103',bp:'6002.00',sp:'6000.00',pnl:'$(10.00)',bought:'12/18/2026 09:40:00',sold:'12/18/2026 09:35:00'});
const tradovateRates={MESZ6:{fees:'0.74',commissions:'0.50'}};
function tradovateAccount(rows:string[],provider='apex_trader_funding',zone='America/New_York'){
 const {suggestedMapping,parseGenericCsv}=require('../../../client/utils/genericCsvPreview.js');
 const {createDefinition}=require('../../../client/utils/genericCsvFormats.js');
 const table=parseGenericCsv([tradovateHead,...rows].join('\n'));
 return {profile:'owner',newAccount:{id,name:'Funded',currency:'USD',provider},format:{definition:createDefinition(table,suggestedMapping(table),{decimal:'auto',dateFormat:'auto',costSign:'auto',zone})},
  file:tradovateFile(rows),marketRates:tradovateRates,rememberMarketRates:true};
}
test('each CSV provider has its own setting, accounts and monitoring',()=>withDb(db=>{
 const body=tradovateAccount([tradovateLong,tradovateShort]);
 assert.throws(()=>plan(db,body),/Enable Apex Trader Funding CSV import/);
 assert.throws(()=>saveCsvProvider(db,'owner',{profile:'owner',provider:'unknown',enabled:true}),/Invalid/);
 assert.equal(saveCsvProvider(db,'owner',{profile:'owner',provider:'apex_trader_funding',enabled:true}).providers.apex_trader_funding,true);
 assert.equal(listCsvProviders(db,'owner').providers.tradovate,false);
 assert.throws(()=>plan(db,{...body,newAccount:{...body.newAccount,provider:'generic'},format:{name:'Mine',...body.format}}),/Import it under Tradovate or your prop firm/);
 assert.throws(()=>plan(db,{...body,file:file([row()])}),/differ from the reviewed format/);
 assert.throws(()=>plan(db,{...body,format:{definition:define()}}),/This is not a Tradovate/);
 save(db,body);
 assert.equal((listGenericAccounts(db,'owner').accounts[0] as any).provider,'apex_trader_funding');
 assert.deepEqual(listGenericFormats(db,'owner').formats,[],'a provider report is not shown as a user format');
 assert.deepEqual(trades(db).map((t:any)=>[t.quantity,t.enter_price,t.exit_price,t.gross_pl,Math.round(t.manual_pl*100)/100]),[[1,6000.25,6001.25,5,3.76],[-1,6000,6002,-10,-11.24]]);
 // Turning Generic CSV off never affects Apex; turning Apex off pauses only Apex.
 const watchBody={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
 setGenericFolderMode(db,'owner',{...watchBody,mode:'browser'});startGenericBrowserWatch(db,'owner',watchBody);
 saveGenericAvailability(db,'owner',{profile:'owner',enabled:false});
 const ingest=(rows:string[],name:string)=>ingestGenericBrowserFiles(db,'owner',{...watchBody,files:[tradovateFile(rows,name)]});
 const later=tradovateRow({buy:'105',sell:'106',bp:'6000',sp:'6000',pnl:'$0.00',bought:'12/21/2026 09:30:00',sold:'12/21/2026 09:31:00'});
 assert.equal(ingest([tradovateLong,tradovateShort,later],'two.csv').imported,true);
 assert.equal(trades(db).length,3);
 // The next contract month uses the same rates; an unknown market is reviewed.
 assert.equal(ingest([tradovateRow({symbol:'MESH7',buy:'107',sell:'108'})],'roll.csv').imported,true);
 assert.equal(trades(db).filter((t:any)=>t.ticker==='MESH7')[0].fees,0.74);
 assert.equal(ingest([tradovateRow({symbol:'MNQH7',buy:'109',sell:'110'})],'other.csv').imported,false);
 saveCsvProvider(db,'owner',{profile:'owner',provider:'apex_trader_funding',enabled:false});
 assert.throws(()=>ingest([later],'off.csv'),/no longer active/);
 assert.throws(()=>manage(db,'rename'),/Enable Apex/);
 assert.equal(trades(db).length,4,'turning a provider off keeps its trades');
}));
test('a wrong time zone is corrected without recreating the account',()=>withDb(db=>{
 saveCsvProvider(db,'owner',{profile:'owner',provider:'tradovate',enabled:true});
 const body=tradovateAccount([tradovateLong,tradovateShort],'tradovate','Europe/Oslo');
 save(db,body);
 assert.equal(trades(db)[0].enter_time,'2026-12-18T08:30:00.000Z');
 assert.throws(()=>saveReportTimeZone(db,'owner',id,{profile:'owner',expectedZone:'UTC',zone:'America/New_York'}),/settings changed/);
 assert.throws(()=>saveReportTimeZone(db,'owner',id,{profile:'owner',expectedZone:'Europe/Oslo',zone:'Nowhere/Else'}),/time zone/);
 saveReportTimeZone(db,'owner',id,{profile:'owner',expectedZone:'Europe/Oslo',zone:'America/New_York'});
 assert.equal(trades(db)[0].enter_time,'2026-12-18T08:30:00.000Z');
 history(db,null,'exclude');
 save(db,{profile:'owner',accountId:id,file:body.file});
 assert.deepEqual(trades(db).map((t:any)=>t.enter_time),['2026-12-18T14:30:00.000Z','2026-12-18T14:35:00.000Z']);
}));
test('NinjaTrader exports import with their own costs, renumbered overlaps and equal fills, also for a prop firm',()=>withDb(db=>{
 const {suggestedMapping,parseGenericCsv}=require('../../../client/utils/genericCsvPreview.js');
 const {createDefinition}=require('../../../client/utils/genericCsvFormats.js');
 const head='Trade number,Instrument,Account,Strategy,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Entry name,Exit name,Profit,Cum. net profit,Commission,Clearing Fee,Exchange Fee,IP Fee,NFA Fee,MAE,MFE,ETD,Bars,';
 const line=(n:number,minute:number,name='MES 12-26')=>`${n},${name},APEX-1,,Long,1,6000.25,6001.25,12/18/2026 9:${minute}:00 AM,12/18/2026 9:${minute+1}:00 AM,E,X,$3.76,$0.00,$0.62,$0.10,$0.35,$0.15,$0.02,$0.00,$0.00,$0.00,1,`;
 const export_=(rows:string[],name='NinjaTrader Grid.csv')=>({name,base64:Buffer.from([head,...rows].join('\n')).toString('base64')});
 const rows=[line(1,30),line(2,30),line(3,40)],table=parseGenericCsv([head,...rows].join('\n'));
 const definition=createDefinition(table,suggestedMapping(table),{decimal:'dot',dateFormat:'auto',costSign:'auto',zone:'America/New_York'});
 for(const provider of ['ninjatrader','apex_trader_funding','tradovate'])saveCsvProvider(db,'owner',{profile:'owner',provider,enabled:true});
 const body={profile:'owner',newAccount:{id,name:'Eval',currency:'USD',provider:'ninjatrader'},format:{definition},file:export_(rows)};
 assert.throws(()=>plan(db,{...body,newAccount:{...body.newAccount,provider:'tradovate'}}),/not a Tradovate/);
 assert.equal(plan(db,{...body,newAccount:{...body.newAccount,provider:'apex_trader_funding'}}).newTrades,3);
 const preview=plan(db,body);
 assert.deepEqual([preview.newTrades,preview.identicalTrades],[3,0],'numbered rows prove two separate fills');
 save(db,body);
 assert.deepEqual(trades(db).map((t:any)=>[t.ticker,t.gross_pl,t.fees,t.commissions,t.manual_pl]),Array(3).fill(['MESZ6',5,0.62,0.62,3.76]));
 const watchBody={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
 setGenericFolderMode(db,'owner',{...watchBody,mode:'browser'});startGenericBrowserWatch(db,'owner',watchBody);
 // A later report starts numbering again and can use the newer contract name.
 const later=export_([line(1,30,'MES DEC26'),line(2,30,'MES DEC26'),line(3,40,'MES DEC26'),line(4,50,'MES DEC26')],'later.csv');
 assert.equal(ingestGenericBrowserFiles(db,'owner',{...watchBody,files:[later]}).imported,true);
 assert.equal(trades(db).length,4);
}));
// The same executions as rows 'one' and 'two', from another source.
const other=(db:any,tradeId:string,over:any={})=>{
 const t={user_id:'owner',ticker:'MGC',enter_time:'2026-12-01T10:00:00.400+00:00',exit_time:'2026-12-01T11:00:00+00:00',enter_price:10,exit_price:11,quantity:1,manual_pl:7,account:'Broker',...over};
 db.prepare(`INSERT INTO trades(id,${Object.keys(t).join(',')}) VALUES(?,${Object.keys(t).map(()=>'?').join(',')})`).run(tradeId,...Object.values(t));
};
const own=(db:any)=>trades(db).filter((t:any)=>t.id.startsWith('gcsv:'));
const KEY='manual::Broker';
test('trades that are already in another account need one answer, which later files, folders and restores follow',()=>withDb(db=>{
 other(db,'b1');other(db,'b2',{ticker:'MGCZ6',enter_time:'2026-12-02T10:00:00.000Z',exit_time:'2026-12-02T11:00:00.000Z'});
 const body=first([row(),row({id:'two',day:'02'}),row({id:'three',day:'03'})]),preview=plan(db,body);
 assert.deepEqual([preview.newTrades,preview.overlaps],[3,[{key:KEY,name:'Broker',trades:2,choice:null}]],'a contract month and sub-second times do not hide a copy');
 for(const overlapChoices of [undefined,{},{[KEY]:'maybe'},{'manual::Else':'skip'}])assert.throws(()=>save(db,{...body,overlapChoices}),/also in Broker/);
 assert.equal(own(db).length,0);
 assert.equal(save(db,{...body,overlapChoices:{[KEY]:'skip'}}).skippedTrades,2);
 assert.deepEqual(own(db).map((t:any)=>t.enter_time.slice(8,10)),['03']);
 // Exported again with one more shared and one new trade.
 other(db,'b4',{enter_time:'2026-12-04T10:00:00Z',exit_time:'2026-12-04T11:00:00Z'});
 const more=next([row(),row({id:'two',day:'02'}),row({id:'three',day:'03'}),row({id:'four',day:'04'}),row({id:'five',day:'05'})],{file:file([row(),row({id:'four',day:'04'}),row({id:'five',day:'05'})],'more.csv')});
 assert.deepEqual([plan(db,more).newTrades,plan(db,more).skippedTrades,plan(db,more).overlaps[0].choice],[2,1,'skip']);
 const watchBody={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
 setGenericFolderMode(db,'owner',{...watchBody,mode:'browser'});startGenericBrowserWatch(db,'owner',watchBody);
 assert.equal(ingestGenericBrowserFiles(db,'owner',{...watchBody,files:[more.file]}).imported,true);
 assert.deepEqual(own(db).map((t:any)=>t.enter_time.slice(8,10)),['03','05']);
 history(db,'fixture.csv','exclude');
 assert.deepEqual(own(db).map((t:any)=>t.enter_time.slice(8,10)),['05']);
 assert.equal(history(db,'fixture.csv','restore').restoredTrades,1);
 assert.deepEqual(own(db).map((t:any)=>t.enter_time.slice(8,10)),['03','05']);
 assert.equal(trades(db).filter((t:any)=>t.id.startsWith('b')).length,3,'the other account is never changed');
}));
test('copied trades are added after one confirmation and an unanswered folder file waits for review',()=>withDb(db=>{
 save(db,first([row()]));
 other(db,'b2',{enter_time:'2026-12-02T10:00:00Z',exit_time:'2026-12-02T11:00:00Z'});
 const watchBody={profile:'owner',sourceAccount:id,browserOwner:'a'.repeat(32)};
 setGenericFolderMode(db,'owner',{...watchBody,mode:'browser'});startGenericBrowserWatch(db,'owner',watchBody);
 const second=next([row({id:'two',day:'02'})],{file:file([row({id:'two',day:'02'})],'second.csv')});
 assert.equal(ingestGenericBrowserFiles(db,'owner',{...watchBody,files:[second.file]}).imported,false);
 assert.match(db.prepare('SELECT message FROM csv_folder_pending_files').pluck().get(),/1 trade is also in Broker/);
 save(db,{...second,overlapChoices:{[KEY]:'separate'}});
 other(db,'b3',{enter_time:'2026-12-03T10:00:00Z',exit_time:'2026-12-03T11:00:00Z'});
 assert.equal(ingestGenericBrowserFiles(db,'owner',{...watchBody,files:[file([row({id:'three',day:'03'})],'third.csv')]}).imported,true);
 assert.equal(own(db).length,3);
}));
test('equal fills are compared by number and other prices, sizes, directions or owners are not copies',()=>withDb(db=>{
 db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('other','other@fixture.invalid','fixture')").run();
 other(db,'b1');
 other(db,'x1',{enter_price:10.1,account:'X'});other(db,'x2',{quantity:2,account:'X'});other(db,'x3',{quantity:-1,account:'X'});other(db,'x4',{ticker:'GC',account:'X'});
 other(db,'x5',{enter_time:'2026-12-01T10:00:02Z',account:'X'});other(db,'x6',{user_id:'other',account:'X'});
 const preview=plan(db,first([row(),row({id:'twin'})]));
 assert.deepEqual(preview.overlaps.map(o=>[o.name,o.trades]),[['Broker',1]]);
}));
test('copies that appear later can be removed or added back from the account settings',()=>withDb(db=>{
 save(db,first([row(),row({id:'two',day:'02'}),row({id:'three',day:'03'})]));
 assert.deepEqual(changeGenericOverlap(db,'owner',id).overlaps,[]);
 other(db,'b1');other(db,'b2',{enter_time:'2026-12-02T10:00:00Z',exit_time:'2026-12-02T11:00:00Z'});
 db.prepare('INSERT INTO trade_tags(trade_id,tag_id) VALUES(?,?)').run(own(db)[1].id,'tag');
 const [shown]=changeGenericOverlap(db,'owner',id).overlaps;
 assert.deepEqual(shown,{key:KEY,name:'Broker',choice:null,present:2,missing:0});
 const change=(choice:string,present:number,missing:number)=>changeGenericOverlap(db,'owner',id,{profile:'owner',key:KEY,choice,present,missing}) as any;
 assert.throws(()=>change('skip',1,0),/changed/);
 const removed=change('skip',2,0);
 assert.deepEqual([removed.changed,removed.kept,own(db).length],[1,1,2],'a tagged copy is kept');
 assert.equal(plan(db,next([row({id:'four',day:'04'})])).newTrades,1,'the account still verifies');
 const added=change('separate',1,1);
 assert.deepEqual([added.changed,own(db).length],[1,3]);
 manage(db,'rename');
 assert.equal(trades(db).filter((t:any)=>t.id.startsWith('b')).length,2);
}));
test('two CSV accounts that hold separate trades know it from either side',()=>withDb(db=>{
 const secondId='20000000-0000-4000-8000-000000000002',copy={profile:'owner',accountId:secondId};
 save(db,first([row()]));
 const format=getGenericAccount(db,'owner',id).account.format;
 save(db,{profile:'owner',newAccount:{id:secondId,name:'Copy',currency:'USD'},format:{id:format.id,version:format.version},file:file([row()]),overlapChoices:{['generic-csv::'+id]:'separate'}});
 save(db,{...copy,file:file([row({id:'two',day:'02'})],'copy.csv')});
 const back=plan(db,next([row({id:'two',day:'02'})]));
 assert.deepEqual(back.overlaps.map(o=>[o.name,o.choice]),[['Copy','separate']]);
}));
