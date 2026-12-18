import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import backtesting from '../routes/backtesting';

// End-to-end save/reload cycle for the automated Practice test JSON: the real
// browser preference client and restore function against the real route and
// a file-backed SQLite database that is closed and reopened (RR restart or a
// container update keeping the data volume).
const {createOrderTicketPreferencesClient,restoredPracticeScenario}=require('../../../client/utils/orderTicketPreferences');
const {parseAutomatedScenario,SAMPLE}=require('../../../client/utils/practiceAutomatedScenario');

const schemaSql=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
const URL='/api/backtesting/order-ticket-preferences';
const owner='scenario-owner';
const open=(file:string)=>{const db=new Database(file);db.pragma('foreign_keys = ON');db.exec(schemaSql);return db;};
const appFor=(db:Database.Database)=>{
 const a=new Hono<{Bindings:Env;Variables:AuthContext}>();
 a.use('*',async(c,next)=>{c.set('db',db);c.set('user',{id:owner,email:owner+'@example.test'});await next();});
 a.route('/',backtesting);
 return a;
};
const fetcherFor=(app:Hono<{Bindings:Env;Variables:AuthContext}>)=>(url:string,opts:RequestInit={})=>{const {signal:_signal,...rest}=opts;return app.request(url,rest);};
const plan=(name:string,steps:unknown[])=>JSON.stringify({schema:'rr-practice-automated-v1',name,steps},null,2);

// Every operation family the runner accepts, including those added after
// the original server vocabulary (stop, trailing, resize, pending bracket).
const scenarios={
 market:SAMPLE,
 stop:plan('Stop lifecycle',[{op:'stopEntry',side:'buy',offsetTicks:100},{op:'stopMove',offsetTicks:120},{op:'stopCancel'}]),
 trailing:plan('Trailing lifecycle',[{op:'trailEntry',side:'sell',offsetTicks:80},{op:'trailMove',offsetTicks:90},{op:'trailCancel'}]),
 quantity:plan('Limit size lifecycle',[{op:'limitEntry',side:'buy',offsetTicks:100},{op:'limitMove',offsetTicks:110},{op:'limitIncrease'},{op:'limitDecrease'},{op:'limitCancel'}]),
 bracket:plan('Pending bracket cancel',[{op:'bracketStopEntry',side:'buy',offsetTicks:100,stopKind:'trailing',stopTicks:200,targetTicks:300},{op:'bracketCancel'}]),
 coordinated:plan('Coordinated close',[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeEntry',side:'buy',stopTicks:400,targetTicks:400},{op:'coordinatedClose'}])
};

test('every runner-accepted scenario survives save, later preference updates and a database reopen',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-scenario-'));const file=path.join(dir,'rrmetrics.db');
 try{
  let db=open(file);
  db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  for(const [kind,source] of Object.entries(scenarios)){
   parseAutomatedScenario(source); // the runner accepts it
   let app=appFor(db),client=createOrderTicketPreferencesClient(),fetcher=fetcherFor(app);
   // Run start: source saved with no result, then the finished report.
   await client.save(fetcher,{practiceScenario:{source,result:null}});
   const name=JSON.parse(source).name,ops=JSON.parse(source).steps.map((s:{op:string})=>s.op);
   const result=kind==='bracket'
    ?{schema:'rr-practice-automated-result-v1',name,status:'passed',message:'All steps verified; complete account flat and order-free.',durationMs:4200,steps:[
      {step:1,operation:ops[0],status:'passed',previewMs:12,acknowledged:true,preflightMs:30,authorizationMs:5,providerMs:180,verificationAttempts:1,verificationMs:200,locked:false,previousQuantity:0,currentQuantity:0,workingOrders:3,previousOrderQuantity:0,currentOrderQuantity:1,suspendedChildOrders:2,requests:3,requestsByRoute:{'Order/place':1,'Order/searchOpen':1,'Position/searchOpen':1},totalMs:420,outcome:'working'},
      {step:2,operation:ops[1],status:'passed',acknowledged:true,currentOrderQuantity:0,suspendedChildOrders:0,outcome:'cancelled-with-linked-orders',requests:2,requestsByRoute:{'Order/cancel':1,'Order/searchOpen':1},totalMs:300}]}
    :kind==='trailing'
    ?{schema:'rr-practice-automated-result-v1',name,status:'stopped',message:'Run stopped during preview. Check TopstepX and the diagnostic report; no automatic retry or cleanup.',durationMs:900,steps:[
      {step:1,operation:ops[0],status:'passed',acknowledged:true,expectedTrailTicks:80,actualTrailTicks:80,previousOrderQuantity:0,currentOrderQuantity:1,outcome:'working'},
      {step:2,operation:ops[1],status:'stopped',failureStage:'preview',failureReason:'trailing-market-changed',requests:1,requestsByRoute:{'Order/searchOpen':1},totalMs:50}]}
    :{schema:'rr-practice-automated-result-v1',name,status:'stopped',message:'Run stopped during compile. Check TopstepX and the diagnostic report; no automatic retry or cleanup.',durationMs:10,steps:[{step:1,operation:ops[0],status:'stopped',failureStage:'compile',failureReason:'account-not-flat',requests:0,requestsByRoute:{},totalMs:3}]};
   await client.save(fetcher,{practiceScenario:{source,result}});
   // Later, unrelated preference writes must not overwrite the scenario.
   await client.save(fetcher,{instrument:'MGC',draft:{quantity:2,orderType:'limit'}});
   await client.save(fetcher,{presets:[1,2,4,8,16]});
   assert.equal((await app.request('/api/backtesting/chart-settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:1,labelUnits:['ticks']})})).status,200);
   // Dialog close/reopen and browser refresh: a fresh client reloads it.
   assert.deepEqual(restoredPracticeScenario(await createOrderTicketPreferencesClient().load(fetcher)),{source,result},kind);
   // RR restart / container update: reopen the same database file.
   db.close();db=open(file);app=appFor(db);fetcher=fetcherFor(app);
   const settings=await createOrderTicketPreferencesClient().load(fetcher);
   const restored=restoredPracticeScenario(settings);
   assert.deepEqual(restored,{source,result},kind);
   assert.equal(typeof restored.source,'string'); // exact editable JSON text, formatting preserved
   assert.deepEqual(settings.live?.MGC,{quantity:2,orderType:'limit'});
  }
  db.close();
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('a stored scenario with an unrestorable result still restores its source, and a corrupt record never blocks other preferences',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-scenario-'));const file=path.join(dir,'rrmetrics.db');
 try{
  let db=open(file);
  db.prepare('INSERT INTO profiles (id,email,password_hash,created_at) VALUES (?,?,?,?)').run(owner,owner+'@example.test','','2026-01-01');
  const source=scenarios.stop,write=(practiceScenario:unknown)=>db.prepare('INSERT INTO replay_chart_settings (user_id,settings_json,updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET settings_json=excluded.settings_json').run(owner,JSON.stringify({version:1,labelUnits:['ticks'],orderTicketPreferences:{presets:[1,2,3,4,5],practiceScenario}}),'2026-12-18');
  // A result written by a different runner version (unknown field).
  write({source,result:{schema:'rr-practice-automated-result-v1',name:'Stop lifecycle',status:'passed',message:'ok',durationMs:1,steps:[{step:1,operation:'stopEntry',status:'passed',futureField:1}]}});
  db.close();db=open(file);
  let response=await appFor(db).request(URL);assert.equal(response.status,200);
  let settings=(await response.json() as {settings:Record<string,unknown>}).settings;
  assert.deepEqual(restoredPracticeScenario(settings),{source,result:null});
  // Even an unreadable source keeps every other ticket preference readable.
  write({source:'{"schema":"rr-practice-automated-v1"',result:null});
  response=await appFor(db).request(URL);assert.equal(response.status,200);
  settings=(await response.json() as {settings:Record<string,unknown>}).settings;
  assert.deepEqual(settings,{presets:[1,2,3,4,5]});
  assert.equal(restoredPracticeScenario(settings),null);
  // An explicit save with an invalid source is still refused.
  assert.equal((await appFor(db).request(URL,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({practiceScenario:{source:'{}',result:null}})})).status,400);
  db.close();
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
