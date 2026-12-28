import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
// The module reads the database location when first imported.
process.env.RR_DATA_DIR=process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),'rr-inactivity-'));
const load=()=>import('./account-inactivity');
const DAY=86400000,HOUR=3600000,on={enabled:true,limitDays:30,warnDays:7};

test('the clock counts calendar days from the last trade, with days left shown three days before the first warning',async()=>{
 const {deliveryHour,dueWarning,inactivityStatus,validInactivityChange}=await load();
 const last=Date.UTC(2026,11,1,15),at=(days:number)=>last+days*DAY;
 assert.deepEqual(inactivityStatus(last,on,null,at(10)),{state:'ok',daysLeft:20,deadline:at(30)});
 assert.equal(inactivityStatus(last,on,null,at(19)).state,'ok');
 assert.equal(inactivityStatus(last,on,null,at(20)).state,'soon');
 assert.equal(inactivityStatus(last,on,null,at(23)).state,'warn');
 assert.equal(inactivityStatus(last,on,null,at(23)).daysLeft,7);
 assert.equal(inactivityStatus(last,on,null,at(29)).state,'last');
 assert.equal(inactivityStatus(last,on,null,at(30)).state,'passed');
 // Another firm's rule is just other numbers.
 assert.equal(inactivityStatus(last,{enabled:true,limitDays:7,warnDays:2},null,at(5)).state,'warn');
 assert.equal(inactivityStatus(last,{...on,enabled:false},null,at(29)).state,'off');
 assert.equal(inactivityStatus(last,on,false,at(29)).state,'closed');
 assert.equal(inactivityStatus(null,on,true,at(29)).state,'unknown');
});
test('each warning is sent once per deadline, and a new trade starts afresh',async()=>{
 const {deliveryHour,dueWarning,inactivityStatus,validInactivityChange}=await load();
 const d=1000;
 assert.equal(dueWarning({state:'soon',deadline:d},null),null);
 assert.equal(dueWarning({state:'warn',deadline:d},null),'warn');
 assert.equal(dueWarning({state:'warn',deadline:d},d+':warn'),null);
 assert.equal(dueWarning({state:'last',deadline:d},d+':warn'),'last');
 assert.equal(dueWarning({state:'last',deadline:d},d+':last'),null);
 assert.equal(dueWarning({state:'warn',deadline:d+DAY},d+':last'),'warn');
 assert.equal(dueWarning({state:'passed',deadline:d},null),null);
});
test('no pushes at night in the user time zone unless the deadline is near',async()=>{
 const {deliveryHour,dueWarning,inactivityStatus,validInactivityChange}=await load();
 const night=Date.UTC(2026,11,28,2),day=Date.UTC(2026,11,28,12);
 assert.equal(deliveryHour(night,'Europe/Oslo',night+5*DAY),false);
 assert.equal(deliveryHour(day,'Europe/Oslo',day+5*DAY),true);
 assert.equal(deliveryHour(night,'Europe/Oslo',night+6*HOUR),true);
 assert.equal(deliveryHour(day,'Not/AZone',day+5*DAY),true);
});
test('settings are whole days with the warning before the limit',async()=>{
 const {deliveryHour,dueWarning,inactivityStatus,validInactivityChange}=await load();
 assert.deepEqual(validInactivityChange({key:'a',enabled:true,limitDays:30,warnDays:7}),{key:'a',enabled:true,limitDays:30,warnDays:7});
 for(const bad of [null,[],{key:'',enabled:true,limitDays:30,warnDays:7},{key:'a',enabled:1,limitDays:30,warnDays:7},{key:'a',enabled:true,limitDays:30.5,warnDays:7},{key:'a',enabled:true,limitDays:7,warnDays:7},{key:'a',enabled:true,limitDays:400,warnDays:7},{key:'a',enabled:true,limitDays:30,warnDays:0}])
  assert.equal(validInactivityChange(bad),null);
});

test('XFAs are watched by default, any account can be, lost accounts go quiet and warnings go out once',async()=>{
 const {getDb}=await import('../db/connection'),config=await import('../config');
 assert.ok(config.DB_PATH.startsWith(tmpdir()),config.DB_PATH);
 const {inactivityAccounts,saveInactivitySetting,recordProviderActiveAccounts,InactivityAlerts}=await load();
 const db=getDb();
 if(!db.prepare('SELECT 1 FROM profiles').get())db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','x@example.invalid','x')").run();
 const owner=db.prepare('SELECT id FROM profiles LIMIT 1').pluck().get() as string;
 db.prepare("INSERT INTO broker_connections(id,owner,broker,environment,label) VALUES('one',?,'projectx','live','TopstepX — x')").run(owner);
 db.prepare("INSERT INTO projectx_connections(id,broker_connection_id,account_settings) VALUES('px','one',?)").run(JSON.stringify({
  7:{type:'xfa',displayName:'Main XFA',currencyCode:'USD',accountName:'EXPRESS-V2-7'},8:{type:'xfa',displayName:'',currencyCode:'USD',accountName:'EXPRESS-V2-8'},9:{type:'other',displayName:'',currencyCode:'USD',accountName:'PRAC-V2-9'}}));
 const now=Date.UTC(2026,11,28,12),iso=(ms:number)=>new Date(ms).toISOString();let n=0;
 const trade=(account:number,ago:number)=>{n++;db.prepare(`INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity,projectx_trade_id,projectx_source,broker_connection_id,account)
  VALUES(?,?,'MGC',?,?,1,2,1,?,'projectx','one',?)`).run('t'+n,owner,iso(now-ago-HOUR),iso(now-ago),`px:one:px:${account}:x:${n}`,'EXPRESS-V2-'+account);};
 trade(7,40*DAY);trade(7,24*DAY);trade(8,25*DAY);trade(9,29*DAY);
 const by=(key:string)=>inactivityAccounts(db,owner,now).find(a=>a.key===key)!;
 assert.deepEqual([by('projectx::one::7').name,by('projectx::one::7').state,by('projectx::one::7').daysLeft],['Main XFA','warn',6]);
 assert.equal(by('projectx::one::8').state,'warn');
 assert.equal(by('projectx::one::9').state,'off',"Practice isn't watched unless switched on");
 assert.ok(saveInactivitySetting(db,owner,{key:'projectx::one::9',enabled:true,limitDays:30,warnDays:7}));
 assert.equal(by('projectx::one::9').state,'last');
 assert.equal(saveInactivitySetting(db,owner,{key:'projectx::one::99',enabled:true,limitDays:30,warnDays:7}),false);
 // TopstepX no longer lists account 8: it was lost, so it goes quiet.
 recordProviderActiveAccounts(db,owner,'one',['7','8','9'],[7,9],now);
 assert.equal(by('projectx::one::8').state,'closed');
 recordProviderActiveAccounts(db,owner,'one',['7','8','9'],[],now);
 assert.equal(by('projectx::one::7').state,'warn','An empty list changes nothing');
 const sent:string[]=[];let accept=true;
 const push={list:()=>({devices:[{id:'phone',enabled:true}]}),message:async(_o:string,_g:string,_d:string,text:{title:string})=>{sent.push(text.title);return accept?'accepted':'failed';}} as any;
 const alerts=new InactivityAlerts(db,'k'.repeat(64),()=>'https://rr.example',()=>now,fetch,push,async()=>{});
 await alerts.check();
 assert.deepEqual(sent.sort(),['Main XFA: 6 days left to trade','PRAC-V2-9: trade today']);
 await alerts.check();
 assert.equal(sent.length,2,'once per deadline');
 // A new trade on 7 moves its deadline: quiet until the next warning time.
 trade(7,HOUR);await alerts.check();assert.equal(by('projectx::one::7').state,'ok');assert.equal(sent.length,2);
 // A failed delivery is tried again at the next check.
 db.prepare("UPDATE rr_account_inactivity SET warned=NULL WHERE account_key='projectx::one::9'").run();accept=false;
 await alerts.check();assert.equal(sent.length,3);await alerts.check();assert.equal(sent.length,4);
});
