import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readProjectXMirror,validMirrorTokenExpiry,MirrorError,mirrorPollInterval} from './ProjectXAccountMirror';
const accounts=[{id:7,name:'Practice',balance:50100,canTrade:true,isVisible:true},{id:8,name:'Combine',balance:50000,canTrade:true,isVisible:true},{id:9,name:'Hidden',balance:0,canTrade:false,isVisible:false}];
const reply=(field:string,rows:unknown[])=>new Response(JSON.stringify({success:true,errorCode:0,[field]:rows}));
const run=(fn:typeof fetch)=>readProjectXMirror('fixture-token',new AbortController().signal,fn,()=>12345);
test('mirror reads every visible active account using only three fixed REST read routes',async()=>{
 const calls:string[]=[];
 const result=await run((async(url,options)=>{
  assert.equal((options?.headers as Record<string,string>).Authorization,'Bearer fixture-token');
  const route=String(url).split('/api/')[1],body=JSON.parse(String(options?.body));
  calls.push(route+':'+(body.accountId??'all'));
  if(route==='Account/search'){assert.deepEqual(body,{onlyActiveAccounts:true});return reply('accounts',accounts);}
  if(route==='Position/searchOpen')return reply('positions',[{id:1,accountId:body.accountId,contractId:'CON.MNQ',type:1,size:2,averagePrice:20000}]);
  if(route==='Order/searchOpen')return reply('orders',[{id:2,accountId:body.accountId,contractId:'CON.MGC',side:1,size:1,type:1,status:1,limitPrice:2700,fillVolume:0}]);
  assert.fail('Unexpected provider request');
 }) as typeof fetch);
 assert.deepEqual(calls,['Account/search:all','Position/searchOpen:7','Order/searchOpen:7','Position/searchOpen:8','Order/searchOpen:8']);
 assert.equal(result.accounts.length,2);assert.equal(result.snapshots[1].accountId,8);
 assert.equal(result.snapshots[0].orders?.[0].limitPrice,2700);
 assert.equal(result.snapshots[0].positions?.[0].side,'Long');
 assert.equal(result.nextPollMs,4000);
 assert.ok(!JSON.stringify(result).includes('fixture-token'));
});
test('bad account-scoped response is unavailable, not empty; other accounts remain readable',async()=>{
 const result=await run((async(url,options)=>{
  const route=String(url).split('/api/')[1],body=JSON.parse(String(options?.body));
  if(route==='Account/search')return reply('accounts',accounts);
  if(route==='Order/searchOpen')return reply('orders',[]);
  return reply('positions',body.accountId===7?[{id:1,accountId:8,contractId:'CON.MNQ',type:1,size:2,averagePrice:20000}]:[]);
 }) as typeof fetch);
 assert.equal(result.snapshots[0].positions,null);assert.ok(result.snapshots[0].error);
 assert.deepEqual(result.snapshots[1].positions,[]);assert.equal(result.snapshots[1].error,null);
});
test('expired tokens and rejected or rate-limited provider reads never fall back to login',async()=>{
 assert.equal(validMirrorTokenExpiry('invalid',0),false);
 assert.equal(validMirrorTokenExpiry(new Date(60_000).toISOString(),0),false);
 assert.equal(validMirrorTokenExpiry(new Date(60_001).toISOString(),0),true);
 for(const status of [401,403,429]){
  let calls=0;
  await assert.rejects(run((async(url)=>{calls++;assert.ok(String(url).endsWith('Account/search'));return new Response('',{status});}) as typeof fetch),e=>e instanceof MirrorError&&e.status===(status===429?429:401));
  assert.equal(calls,1);
 }
});

test('monitor preference excludes account detail requests without changing visible discovery',async()=>{
 const calls:number[]=[];
 const result=await readProjectXMirror('fixture-token',new AbortController().signal,(async(url,options)=>{
  const route=String(url).split('/api/')[1],body=JSON.parse(String(options?.body));
  if(route==='Account/search')return reply('accounts',accounts);
  calls.push(body.accountId);return reply(route==='Position/searchOpen'?'positions':'orders',[]);
 }) as typeof fetch,()=>12345,[8]);
 assert.deepEqual(calls,[8,8]);assert.deepEqual(result.accounts.map(a=>[a.id,a.monitored]),[[7,false],[8,true]]);
 assert.deepEqual(result.snapshots.map(s=>s.accountId),[8]);assert.equal(result.minPollMs,4000);
});

test('adaptive mirror polling stays within 75 requests per minute for every supported account count',()=>{
 for(let accounts=0;accounts<=50;accounts++){
  const interval=mirrorPollInterval(accounts);
  assert.ok(interval>=4000);
  assert.ok((2*accounts+1)*60000/interval<=75);
 }
 assert.equal(mirrorPollInterval(3),5600);
});
