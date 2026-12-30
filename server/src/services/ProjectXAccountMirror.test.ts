import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readProjectXMirror,validMirrorTokenExpiry,MirrorError,mirrorPollInterval,providerRetryDelay} from './ProjectXAccountMirror';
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
 assert.equal(result.nextPollMs,10000);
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
 assert.deepEqual(result.snapshots.map(s=>s.accountId),[8]);assert.equal(result.minPollMs,10000);
});

test('adaptive mirror polling stays within 40 requests per minute for every supported account count',()=>{
 for(let accounts=0;accounts<=50;accounts++){
  const interval=mirrorPollInterval(accounts);
  assert.ok(interval>=10000);
  assert.ok((2*accounts+1)*60000/interval<=40);
 }
 assert.equal(mirrorPollInterval(3),10500);
});

test('rolling history reads one monitored account per cycle with exact identity and bounded budget',async()=>{
 const now=Date.parse('2026-12-04T20:00:00Z'),calls:string[]=[];
 const fetcher=(async(url,options)=>{
  const route=String(url).split('/api/')[1],body=JSON.parse(String(options?.body));
  calls.push(route+':'+(body.accountId??'all'));
  if(route==='Account/search')return reply('accounts',accounts);
  if(route==='Trade/search'){
   assert.equal(Date.parse(body.startTimestamp),now-86400000);
   assert.equal(Date.parse(body.endTimestamp),now);
   const leg={id:1,accountId:body.accountId,contractId:'CON.MNQ',creationTimestamp:new Date(now-1000).toISOString(),price:20000,profitAndLoss:null,fees:1,commissions:0,side:0,size:1,voided:false,orderId:10,fillId:null};
   return reply('trades',[leg,{...leg,id:2,profitAndLoss:15,voided:true}]);
  }
  return reply(route==='Position/searchOpen'?'positions':'orders',[]);
 }) as typeof fetch;
 const read=(after:number|null)=>readProjectXMirror('fixture-token',new AbortController().signal,fetcher,()=>now,null,after);
 const first=await read(null);
 assert.equal(first.history?.accountId,7);assert.equal(first.history?.trades?.length,2);assert.equal(first.history?.trades?.[0].voided,true);
 assert.equal(first.nextPollMs,10000);assert.equal(calls.filter(s=>s.startsWith('Trade/search')).length,1);
 assert.equal((await read(7)).history?.accountId,8);
 assert.equal((await read(8)).history?.accountId,7);
 for(let n=0;n<=50;n++)assert.ok((2*n+1+(n?1:0))*60000/mirrorPollInterval(n,true)<=40);
});
test('failed or cross-account history never becomes empty or corrupts valid current positions',async()=>{
 const now=Date.parse('2026-12-04T20:00:00Z');
 const result=await readProjectXMirror('fixture-token',new AbortController().signal,(async(url)=>{
  const route=String(url).split('/api/')[1];
  if(route==='Account/search')return reply('accounts',accounts);
  if(route==='Trade/search')return reply('trades',[{id:1,accountId:8}]);
  return reply(route==='Position/searchOpen'?'positions':'orders',[]);
 }) as typeof fetch,()=>now,[7],null);
 assert.deepEqual(result.snapshots[0].positions,[]);
 assert.equal(result.history?.accountId,7);assert.equal(result.history?.trades,null);assert.ok(result.history?.error);
});

test('provider retry guidance is honored and names only the permitted endpoint',async()=>{
 const now=Date.parse('2026-12-04T20:00:00Z');
 assert.equal(providerRetryDelay(null,now),60000);
 assert.equal(providerRetryDelay('5',now),60000);
 assert.equal(providerRetryDelay('120',now),120000);
 assert.equal(providerRetryDelay(new Date(now+90000).toUTCString(),now),90000);
 assert.equal(providerRetryDelay('invalid',now),60000);
 await assert.rejects(readProjectXMirror('fixture-token',new AbortController().signal,(async()=>new Response('',{status:429,headers:{'Retry-After':'120'}})) as typeof fetch,()=>now),e=>e instanceof MirrorError&&e.status===429&&e.endpoint==='Account/search'&&e.retryAfterMs===120000);
});

test('verified Practice mirror includes suspended children and rejects incomplete v2 pages',async()=>{
 const child={id:3,accountId:7,contractId:'CON.MGC',side:1,size:1,type:4,status:8,stopPrice:2700,parentOrderId:2,linkedOrderId:4};
 for(const totalCount of [1,2]){
  const result=await run((async(url,options)=>{
   const route=String(url).split('/api/')[1];
   if(route==='Account/search')return reply('accounts',[{...accounts[0],name:'PRAC-V2-fixture'}]);
   if(route==='Position/searchOpen')return reply('positions',[]);
   assert.equal(route,'Order/v2/query');assert.deepEqual(JSON.parse(String(options?.body)),{filter:{accountId:7,statuses:[1,6,7,8]},pageSize:500,pageOffset:0,includeTotalCount:true});
   return new Response(JSON.stringify({success:true,errorCode:0,orders:[child],totalCount}));
  }) as typeof fetch);
  if(totalCount===1){assert.equal(result.snapshots[0].orders?.[0].status,8);assert.equal(result.snapshots[0].orders?.[0].parentOrderId,2);}
  else{assert.equal(result.snapshots[0].orders,null);assert.ok(result.snapshots[0].error);}
 }
});

test('drawing evidence eligibility uses visible tradable simulated provider Practice identity only',async()=>{
 const result=await run((async(url)=>{
  const route=String(url).split('/api/')[1];
  if(route==='Account/search')return reply('accounts',[
   {...accounts[0],name:'PRAC-V2-OK',simulated:true},
   {...accounts[1],name:'PRAC-V2-REAL',simulated:false},
   {...accounts[2],name:'PRACTICE',simulated:true},
   {...accounts[0],id:10,name:'Combine',simulated:true},
   {...accounts[0],id:11,name:'PRAC-V2-UNKNOWN'}
  ]);
  if(route==='Order/v2/query')return new Response(JSON.stringify({success:true,errorCode:0,totalCount:0,orders:[]}));
  return reply(route==='Position/searchOpen'?'positions':'orders',[]);
 }) as typeof fetch);
 assert.deepEqual(result.practiceEvidenceAccountIds,[7]);
});
test('an account the trader turned on is read completely at once and may trade; others stay read-only',async()=>{
 const calls:string[]=[],row=(accountId:number)=>[accountId,{accountId,positions:[],orders:[],orderCoverage:'open-only',receivedAt:11000,error:null}] as [number,Record<string,unknown>];
 const result=await readProjectXMirror('fixture-token',new AbortController().signal,(async(url,options)=>{
  const route=String(url).split('/api/')[1],body=JSON.parse(String(options?.body));
  if(route==='Account/search')return reply('accounts',[{...accounts[0],id:20,name:'EXPRESS-1',simulated:true},{...accounts[0],id:21,name:'EXPRESS-2',simulated:true},{...accounts[0],id:22,name:'EXPRESS-3',simulated:false}]);
  calls.push(route+':'+(body.accountId??body.filter.accountId));
  if(route==='Order/v2/query')return new Response(JSON.stringify({success:true,errorCode:0,totalCount:0,orders:[]}));
  return reply(route==='Position/searchOpen'?'positions':'orders',[]);
 }) as typeof fetch,()=>12345,null,undefined,()=>new Map([row(20),row(21)]),id=>id!==21);
 assert.deepEqual(result.practiceEvidenceAccountIds,[20]);
 assert.deepEqual(result.snapshots.map(s=>[s.accountId,s.orderCoverage,s.carried===true]),[[20,'complete',false],[21,'open-only',true],[22,'complete',false]]);
 assert.ok(calls.includes('Order/v2/query:20'));assert.ok(!calls.some(c=>c.endsWith(':21')));
});
test('a quiet account keeps its earlier result without asking TopstepX, marked as kept',async()=>{
 const calls:string[]=[],earlier={accountId:8,positions:[],orders:[],orderCoverage:'open-only',receivedAt:11000,error:null};
 let asked:number[]=[];
 const result=await readProjectXMirror('fixture-token',new AbortController().signal,(async(url,options)=>{
  const route=String(url).split('/api/')[1],body=JSON.parse(String(options?.body));
  calls.push(route+':'+(body.accountId??'all'));
  if(route==='Account/search')return reply('accounts',accounts);
  if(route==='Position/searchOpen')return reply('positions',[]);
  return reply('orders',[]);
 }) as typeof fetch,()=>12345,null,undefined,ids=>{asked=ids;return new Map([[8,earlier]]);});
 assert.deepEqual(asked,[7,8],'decided with the visible monitored accounts');
 assert.deepEqual(calls,['Account/search:all','Position/searchOpen:7','Order/searchOpen:7']);
 assert.deepEqual(result.snapshots.map(s=>[s.accountId,s.receivedAt,s.carried??false]),[[7,12345,false],[8,11000,true]]);
 assert.equal(result.accountsRead,1);assert.equal(result.accountsKept,1);
 assert.equal(result.accounts.find(a=>a.id===8)?.balance,50000,'balances are still read for every account');
});
