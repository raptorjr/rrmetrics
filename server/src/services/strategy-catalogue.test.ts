import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import catalogue from '../routes/strategy-catalogue';
import legacy from '../routes/strategy';
import {validateStrategyDefinition} from '../db/strategy-catalogue';

const initial={
 name:'Opening range',description:'Original setup',notes:'Context and timing',changeNote:'Initial version',
 conditions:[
  {id:'c-1',section:'context',kind:'optional',label:'Trend alignment',notes:'Higher timeframe'},
  {id:'c-2',section:'entry',kind:'required',label:'Confirmed entry',notes:''},
  {id:'c-3',section:'management',kind:'prohibited',label:'Widen the stop',notes:''},
  {id:'c-4',section:'exit',kind:'required',label:'Follow exit plan',notes:''}
 ],
 minimumOptionalPercent:30,enforcement:'off'
};
const schema=()=>fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
function fixture(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');db.exec(schema());
 for(const id of ['owner','other'])db.prepare('INSERT INTO profiles(id,email,password_hash) VALUES(?,?,?)').run(id,id+'@example.test','');
 const app=(id:string)=>{const a=new Hono<{Bindings:Env;Variables:AuthContext}>();a.use('*',async(c,next)=>{c.set('db',db);c.set('user',{id,email:id+'@example.test'});await next();});a.route('/',catalogue);a.route('/',legacy);return a;};
 return {db,owner:app('owner'),other:app('other')};
}
type App=ReturnType<typeof fixture>['owner'];
const write=(a:App,url:string,method:string,body:unknown)=>a.request(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const get=async(a:App,url:string)=>await (await a.request(url)).json() as any;

test('strategy definition validation preserves group order and rejects invalid settings',()=>{
 assert.deepEqual(validateStrategyDefinition(initial),initial);
 assert.equal(validateStrategyDefinition({...initial,name:'   '}),null);
 assert.equal(validateStrategyDefinition({...initial,enforcement:['off']}),null);
 assert.equal(validateStrategyDefinition({...initial,minimumOptionalPercent:101}),null);
 assert.equal(validateStrategyDefinition({...initial,conditions:[initial.conditions[2]],minimumOptionalPercent:1}),null);
 assert.equal(validateStrategyDefinition({...initial,conditions:[...initial.conditions,initial.conditions[0]]}),null);
 assert.equal(validateStrategyDefinition({...initial,conditions:[{...initial.conditions[0],section:'unknown'}]}),null);
 assert.equal(validateStrategyDefinition({...initial,conditions:[{...initial.conditions[0],kind:['optional']}]}),null);
 assert.ok(validateStrategyDefinition({...initial,conditions:[],minimumOptionalPercent:0}));
});
test('shared strategy drafts, immutable publications, source versions, archive/restore and stale writes',async()=>{
 const {db,owner,other}=fixture();const root='/api/strategies';
 try{
  assert.deepEqual((await get(owner,root)).strategies,[]);
  assert.equal((await write(owner,root,'POST',{...initial,minimumOptionalPercent:-1})).status,400);
  const response=await write(owner,root,'POST',initial);assert.equal(response.status,201);
  let current=(await response.json() as any).strategy;
  const url=root+'/'+current.id;
  assert.equal(current.revision,0);assert.deepEqual(current.draft,initial);assert.deepEqual(current.versions,[]);
  const mutate=async(action:string,extras:object={})=>{
   const res=await write(owner,url,'PUT',{action,revision:current.revision,...extras});
   assert.equal(res.status,200,await res.clone().text());current=(await res.json() as any).strategy;
  };
  assert.deepEqual((await get(other,root)).strategies,[]);
  assert.equal((await other.request(url)).status,404);
  assert.equal((await write(other,url,'PUT',{action:'archive',revision:0})).status,404);
  assert.equal((await write(owner,url,'PUT',{action:['publish'],revision:0})).status,400);
  assert.equal((await write(owner,url,'PUT',{action:'discardDraft',revision:0})).status,409);
  await mutate('saveDraft',{definition:{...initial,description:'Refined original'}});
  await mutate('saveDraft',{definition:{...initial,description:'Refined again'}});
  assert.equal(current.versions.length,0);
  assert.equal((await write(owner,url,'PUT',{action:'publish',revision:0})).status,409);
  await mutate('publish');
  const v1=structuredClone(current.versions[0]);
  assert.equal(v1.version,1);assert.equal(v1.sourceVersion,null);assert.equal(current.draft,null);
  assert.equal((await write(owner,url,'PUT',{action:'saveDraft',revision:current.revision,definition:initial})).status,409);
  assert.equal((await write(owner,url,'PUT',{action:'startDraft',revision:current.revision,sourceVersion:99})).status,404);
  await mutate('startDraft',{sourceVersion:1});
  assert.equal(current.draft.changeNote,'');assert.equal(current.draftSourceVersion,1);
  assert.equal((await write(owner,url,'PUT',{action:'startDraft',revision:current.revision,sourceVersion:1})).status,409);
  await mutate('saveDraft',{definition:{...initial,name:'Breakout retest',conditions:initial.conditions.slice(0,2),changeNote:'Reduced conditions',enforcement:'warn'}});
  await mutate('publish');
  assert.equal(current.versions.length,2);assert.equal(current.versions[0].version,2);assert.equal(current.versions[0].sourceVersion,1);
  assert.deepEqual(current.versions[1],v1);
  await mutate('startDraft',{sourceVersion:1});
  assert.equal(current.draft.name,v1.definition.name);
  await mutate('discardDraft');assert.equal(current.draft,null);
  await mutate('startDraft',{sourceVersion:2});
  const saved=structuredClone(current.draft);
  await mutate('archive');assert.equal(current.archived,true);
  assert.equal((await write(owner,url,'PUT',{action:'publish',revision:current.revision})).status,409);
  assert.equal((await get(owner,root)).strategies[0].archived,true);
  await mutate('restore');assert.deepEqual(current.draft,saved);assert.deepEqual(current.versions[1],v1);
  // Running startup schema again cannot change version history or archived data.
  db.exec(schema());assert.deepEqual((await get(owner,url)).strategy,current);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM trading_strategy_versions').get() && (db.prepare('SELECT COUNT(*) AS n FROM trading_strategy_versions').get() as {n:number}).n,2);
 }finally{db.close();}
});
test('legacy rule retirement preserves original evidence and protects other owners',async()=>{
 const {db,owner,other}=fixture();const root='/api/strategy';
 try{
  db.prepare("INSERT INTO trades(id,user_id,ticker,enter_time,exit_time,enter_price,exit_price,quantity) VALUES('t','owner','MNQ','2026-01-05T15:00:00Z','2026-01-05T15:01:00Z',100,101,1)").run();
  const trade=(await (await write(owner,root+'/rules','POST',{label:'Entry confirmation',type:'trade'})).json() as any);
  const day=(await (await write(owner,root+'/rules','POST',{label:'Daily plan',type:'day'})).json() as any);
  const ruleUrl=root+'/rules/'+trade._id,dayUrl=root+'/rules/'+day._id;
  assert.equal((await write(owner,root+'/checks/trade','POST',{tradeId:'t',ruleId:trade._id,followed:false})).status,200);
  assert.equal((await write(owner,root+'/checks/daily','POST',{ruleId:day._id,date:'2026-01-05',followed:true})).status,200);
  assert.equal((await write(owner,ruleUrl,'PUT',{label:'Different meaning'})).status,409);
  assert.equal((await write(owner,dayUrl,'PUT',{label:'Different daily meaning'})).status,409);
  assert.equal((await write(other,ruleUrl,'DELETE',{})).status,409);
  assert.equal((await write(other,root+'/checks/trade','POST',{tradeId:'t',ruleId:trade._id,followed:true})).status,409);
  assert.equal((await write(other,root+'/checks/daily','POST',{ruleId:day._id,date:'2026-01-05',followed:true})).status,409);
  assert.equal((await write(owner,ruleUrl,'DELETE',{})).status,200);
  assert.equal((await write(owner,dayUrl,'DELETE',{})).status,200);
  assert.deepEqual((await get(owner,root+'/rules')).rules,[]);
  const archived=(await get(owner,root+'/rules?includeArchived=1')).rules;
  assert.equal(archived.length,2);assert.ok(archived.every((r:any)=>r.archived&&r.hasChecks));
  const tc=(await get(owner,root+'/checks/trade/t')).checks;assert.equal(tc.length,1);assert.equal(tc[0].followed,false);
  const dc=(await get(owner,root+'/checks/daily/2026-01-05')).checks;assert.equal(dc.length,1);assert.equal(dc[0].followed,true);
  const stats=(await get(owner,root+'/analytics')).analytics;
  assert.equal(stats.find((a:any)=>a.ruleId===trade._id).brokenCount,1);
  assert.equal(stats.find((a:any)=>a.ruleId===day._id).followedCount,1);
  assert.equal((await write(owner,root+'/checks/trade','POST',{tradeId:'t',ruleId:trade._id,followed:true})).status,409);
  assert.equal((await write(owner,ruleUrl+'/restore','POST',{})).status,200);
  assert.equal((await get(owner,root+'/rules')).rules[0].label,'Entry confirmation');
  assert.equal((await write(owner,ruleUrl,'PUT',{label:'Still different'})).status,409);
  db.exec(schema());assert.deepEqual((await get(owner,root+'/checks/trade/t')).checks,tc);
  assert.deepEqual((await get(owner,root+'/checks/daily/2026-01-05')).checks,dc);
 }finally{db.close();}
});
