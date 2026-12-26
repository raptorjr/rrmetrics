import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chooseJournalAccounts,historyPlan,suggestAccountType,type AccountSettings} from './ProjectXJournalAccounts';
const DAY=86400000,setting=(type:any,more={})=>({type,displayName:'',currencyCode:'USD',...more});
test('the account type is suggested from the TopstepX name',()=>{
 for(const [name,type] of [['PRAC-V2-1','other'],['50KTC-V2-1','evaluation'],['100KTC-V2-9','evaluation'],['EXPRESS-V2-1','xfa'],['LIVE-1','live_funded'],['something','other']] as const)assert.equal(suggestAccountType(name),type,name);
});
test('a choice keeps what is known, and only new or returning accounts fetch history',()=>{
 const settings:AccountSettings={7:setting('evaluation',{displayName:'Mine',accountName:'50KTC',currencyCode:'EUR'}),9:setting('other',{accountName:'PRAC'})},prior={selected:[7],settings,setupCompleted:true},known=[{id:7,name:'50KTC'},{id:8,name:'EXPRESS-1'},{id:9,name:'PRAC'}];
 const next=chooseJournalAccounts(prior,{accounts:[{id:7,type:'xfa'},{id:8,type:'xfa'}]},known)!;
 assert.deepEqual(next.selected,[7,8]);assert.deepEqual(next.settings[7],setting('xfa',{displayName:'Mine',accountName:'50KTC',currencyCode:'EUR'}));assert.deepEqual(next.settings[8],setting('xfa',{accountName:'EXPRESS-1',historyPending:true}));
 assert.equal(settings[7].type,'evaluation','the stored settings are not changed in place');
 const without=chooseJournalAccounts({...prior,...next},{accounts:[{id:8,type:'xfa'}]},known)!;assert.deepEqual(without.selected,[8]);assert.ok(without.settings[7]);
 assert.equal(chooseJournalAccounts({...prior,...without},{accounts:[{id:7,type:'xfa'}]},[])!.settings[7].historyPending,true);
 for(const bad of [null,{},{accounts:[]},{accounts:[{id:99,type:'xfa'}]},{accounts:[{id:7,type:'nope'}]},{accounts:[{id:'7',type:'xfa'}]},{accounts:[{id:7,type:'xfa'},{id:7,type:'xfa'}]}])assert.equal(chooseJournalAccounts(prior,bad,known),null);
});
test('a normal import overlaps a day, and after a pause goes back to the last import',()=>{
 const now=Date.UTC(2026,11,25),at=(ms:number)=>new Date(ms).toISOString(),s:AccountSettings={7:setting('xfa'),8:setting('xfa',{historyPending:true})};
 assert.equal(historyPlan([7],s,at(now-3600000),false,now).start(7),at(now-3600000-DAY));
 assert.equal(historyPlan([7],s,at(now-5*DAY),false,now).start(7),at(now-6*DAY));
 assert.equal(historyPlan([7],s,at(now+DAY),false,now).start(7),at(now-DAY),'a clock ahead cannot skip trades');
 const plan=historyPlan([7,8],s,at(now),false,now);assert.deepEqual([...plan.complete],[8]);assert.equal(plan.start(8),'2020-01-01T00:00:00Z');
 assert.deepEqual([...historyPlan([7],s,null,false,now).complete],[7]);assert.deepEqual([...historyPlan([7,8],s,at(now),true,now).complete],[7,8]);
});
// The real routes and database, with a made-up TopstepX.
test('adding, removing and returning accounts never touches other trades or makes duplicates',async()=>{
 process.env.RR_DATA_DIR=process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),'rr-accounts-'));
 const {Hono}=await import('hono'),{getDb}=await import('../db/connection'),{default:routes}=await import('../routes/projectx'),{encrypt}=await import('../utils/crypto'),config=await import('../config');
 assert.ok(config.DB_PATH.startsWith(tmpdir()),config.DB_PATH);
 const db=getDb(),key='a'.repeat(64),owner=(db.prepare('SELECT id FROM profiles LIMIT 1').pluck().get() as string)??'owner';
 if(!db.prepare('SELECT 1 FROM profiles').get())db.prepare("INSERT INTO profiles(id,email,password_hash) VALUES('owner','x@example.invalid','x')").run();
 db.prepare("INSERT INTO broker_connections(id,owner,broker,environment,label) VALUES('one',?,'projectx','live','TopstepX — x')").run(owner);
 db.prepare("INSERT INTO projectx_connections(id,broker_connection_id,username,api_key,access_token,token_expires_at) VALUES('px','one','x',?,?,?)").run(await encrypt('k',key),await encrypt('t',key),new Date(Date.now()+DAY).toISOString());
 let accounts=[{id:7,name:'50KTC-V2-1',balance:50000},{id:9,name:'PRAC-V2-1',balance:150000}],calls:{account:number;start:string}[]=[],now=Date.now();
 const legs:any[]=[],trade=(account:number,contract:string,agoMs:number)=>{for(const side of [0,1])legs.push({id:legs.length+1,accountId:account,contractId:contract,creationTimestamp:new Date(now-agoMs+side*60000).toISOString(),price:4000+side,profitAndLoss:side?10:null,fees:.5,commissions:.5,side,size:1,voided:false,orderId:100+legs.length,fillId:null});};
 trade(7,'CON.F.US.MGC.G27',40*DAY);trade(7,'CON.F.US.EP.H27',2*DAY);trade(8,'CON.F.US.MNQ.H27',30*DAY);trade(9,'CON.F.US.MES.H27',DAY);
 const real=globalThis.fetch;
 globalThis.fetch=(async(url:any,init:any)=>{
  const at=String(url),body=JSON.parse(init.body),ok=(v:object)=>new Response(JSON.stringify({success:true,errorCode:0,errorMessage:null,...v}),{headers:{'Content-Type':'application/json'}});
  assert.match(at,/^https:\/\/api\.topstepx\.com\/api\//);
  if(at.endsWith('/Account/search'))return ok({accounts});
  if(at.endsWith('/Trade/search')){calls.push({account:body.accountId,start:body.startTimestamp});return ok({trades:legs.filter(l=>l.accountId===body.accountId&&l.creationTimestamp>=body.startTimestamp)});}
  if(at.endsWith('/Order/search'))return ok({orders:[]});
  if(at.endsWith('/Position/searchOpen'))return ok({positions:[]});
  throw Error('Unexpected '+at);
 }) as typeof fetch;
 const app=new Hono<any>();app.use('*',async(c,next)=>{c.set('db',db);c.set('user',{id:owner});await next();});app.route('/',routes);
 const post=async(action:string,body:object)=>{const r=await app.request('/api/projectx/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId:'one',...body})},{ENCRYPTION_KEY:key});return {status:r.status,data:await r.json() as any};};
 const status=async()=>((await (await app.request('/api/projectx/status',{},{ENCRYPTION_KEY:key})).json()) as any).connections[0];
 const rows=()=>db.prepare('SELECT id,ticker,account,is_eval,manual_pl,comments FROM trades ORDER BY id').all() as any[],summary=()=>rows().map(r=>r.ticker+' '+r.account).sort();
 const save=(...list:[number,string][])=>post('accounts',{accounts:list.map(([id,type])=>({id,type}))});
 const sync=async(body={})=>{calls=[];const r=await post('sync',body);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 try{
  let s=await status();assert.equal(s.setupCompleted,false);assert.deepEqual(s.accounts.map((a:any)=>[a.providerName,a.type,a.selected]),[['50KTC-V2-1','evaluation',false],['PRAC-V2-1','other',false]]);
  assert.equal((await save()).status,400);assert.equal((await save([7,'evaluation'])).status,200);
  const first=await sync();assert.equal(first.newTradesImported,2);assert.deepEqual(calls.map(c=>c.account),[7]);
  s=await status();assert.equal(s.autoSyncEnabled,true);assert.deepEqual(s.accounts.map((a:any)=>[a.id,a.selected,a.trades,a.isNew,a.importing]),[[7,true,2,false,false],[9,false,0,false,false]]);assert.ok(s.lastTradeTime);
  db.prepare("UPDATE trades SET comments='my note' WHERE ticker='MGC'").run();const before=rows();
  // The same trades again: nothing new, nothing lost.
  assert.equal((await sync()).newTradesImported,0);assert.ok(calls[0].start>new Date(now-2*DAY).toISOString());assert.equal((await sync({fullHistory:true})).newTradesImported,0);assert.deepEqual(rows(),before);
  // A new Combine appears, is ticked, and brings its whole history.
  accounts=[...accounts,{id:8,name:'100KTC-V2-2',balance:100000}];s=await status();assert.equal(s.accounts.find((a:any)=>a.id===8).isNew,true);
  assert.deepEqual((await save([7,'evaluation'],[8,'evaluation'])).data.pending,[8]);assert.equal((await status()).accounts.find((a:any)=>a.id===8).importing,true);
  assert.equal((await sync()).newTradesImported,1);const starts=Object.fromEntries(calls.map(c=>[c.account,c.start]));assert.equal(starts[8],'2020-01-01T00:00:00Z');assert.notEqual(starts[7],starts[8]);
  assert.deepEqual(rows().filter(r=>r.account==='50KTC-V2-1'),before);assert.deepEqual(summary(),['ES 50KTC-V2-1','MGC 50KTC-V2-1','MNQ 100KTC-V2-2']);assert.equal((await status()).accounts.find((a:any)=>a.id===8).importing,false);
  // Unticked and gone at TopstepX: its trades keep their names.
  accounts=accounts.filter(a=>a.id!==7);await save([8,'evaluation']);await sync();assert.deepEqual(calls.map(c=>c.account),[8]);assert.deepEqual(rows().filter(r=>r.account==='50KTC-V2-1'),before);
  assert.deepEqual((await status()).accounts.map((a:any)=>[a.id,a.selected,a.trades,a.active]),[[8,true,1,true],[9,false,0,true],[7,false,2,false]]);
  // Ticked again: the trade made in between is found, without duplicates.
  trade(7,'CON.F.US.MGC.G27',20*DAY);await save([7,'evaluation'],[8,'evaluation']);assert.equal((await sync()).newTradesImported,1);assert.equal(rows().length,4);assert.equal(rows().find(r=>r.comments==='my note').ticker,'MGC');
  // The server was off for ten days.
  db.prepare("UPDATE broker_connections SET last_sync_time=?").run(new Date(now-10*DAY).toISOString());trade(8,'CON.F.US.MNQ.H27',8*DAY);assert.equal((await sync()).newTradesImported,1);assert.ok(!calls.some(c=>c.start.startsWith('2020')));
  // A corrected type reaches trades already there.
  await save([7,'xfa'],[8,'evaluation']);await sync();assert.ok(rows().filter(r=>r.account==='50KTC-V2-1').every(r=>r.is_eval===0));assert.equal(rows().length,5);
  // A setup saved by the previous version: names and display names, no new fields.
  db.prepare("UPDATE projectx_connections SET account_settings=? WHERE id='px'").run(JSON.stringify({7:{type:'xfa',displayName:'Main',currencyCode:'USD',accountName:'50KTC-V2-1'},8:{type:'evaluation',displayName:'',currencyCode:'USD',accountName:'100KTC-V2-2'},9:{type:'other',displayName:'',currencyCode:'USD',accountName:'PRAC-V2-1'}}));
  s=await status();assert.deepEqual(s.accounts.map((a:any)=>[a.name,a.selected,a.isNew,a.importing]).sort(),[['100KTC-V2-2',true,false,false],['Main',true,false,false],['PRAC-V2-1',false,false,false]]);
  const ids=rows().map(r=>r.id);assert.equal((await sync()).newTradesImported,0);assert.ok(!calls.some(c=>c.start.startsWith('2020')));assert.deepEqual(rows().map(r=>r.id),ids);assert.equal(rows().filter(r=>r.account==='Main').length,3);
  assert.equal((await post('auto-sync',{enabled:false})).status,200);assert.equal((await status()).autoSyncEnabled,false);assert.equal((await app.request('/api/projectx/reset-setup',{method:'POST'})).status,404);
 }finally{globalThis.fetch=real;}
});
