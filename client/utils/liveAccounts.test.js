const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeAccounts,normalizePositions,normalizeOrders,createAccountReader,createDemoAccountReader,createAccountSelection}=require('./liveAccounts');
const account=(id,extra={})=>({id,name:'Account '+id,balance:50000,canTrade:true,isVisible:true,...extra});
const pos=(accountId,extra={})=>({id:41,accountId,contractId:'CON.TEST',type:1,size:2,averagePrice:100,...extra});
const order=(accountId,extra={})=>({id:51,accountId,contractId:'CON.TEST',type:4,status:1,side:1,size:2,stopPrice:90,limitPrice:null,...extra});
test('account identity and visible accounts, no inferred practice permission or raw fields',()=>{
 assert.deepEqual(normalizeAccounts([account(1,{name:'Practice',token:'secret'}),account(2,{isVisible:false}),account(3,{canTrade:false})]),[
 {id:1,name:'Practice',balance:50000,canTrade:true},{id:3,name:'Account 3',balance:50000,canTrade:false}]);
 assert.throws(()=>normalizeAccounts([account(1),account(1)]));
 assert.throws(()=>normalizeAccounts([account(1,{balance:'50000'})]));
 assert.throws(()=>normalizeAccounts(null));
});
test('open state validates account ownership and refuses malformed data instead of reporting flat',()=>{
 assert.deepEqual(normalizePositions([pos(1)],1),[{id:41,contractId:'CON.TEST',side:'Long',size:2,averagePrice:100}]);
 assert.deepEqual(normalizeOrders([order(1)],1),[{id:51,contractId:'CON.TEST',side:'Sell',size:2,type:4,status:1,stopPrice:90,limitPrice:null,trailPrice:null}]);
 assert.throws(()=>normalizePositions([pos(2)],1));
 assert.throws(()=>normalizeOrders([order(2)],1));
 assert.throws(()=>normalizePositions([pos(1,{type:0})],1));
 assert.throws(()=>normalizeOrders([order(1,{stopPrice:'90'})],1));
 assert.throws(()=>normalizeOrders(undefined,1));
});
test('reader sends only read queries for selected visible account',async()=>{
 const requests=[];
 const reader=createAccountReader({now:()=>123,read:async(route,body)=>{
  requests.push([route,body]);
  if(route==='Account/search')return {accounts:[account(1),account(2,{isVisible:false})]};
  if(route==='Position/searchOpen')return {positions:[pos(1)]};
  return {orders:[order(1)]};
 }});
 await assert.rejects(reader.snapshot(1));
 await reader.list();
 await assert.rejects(reader.snapshot(2));
 const snapshot=await reader.snapshot(1);
 assert.equal(snapshot.receivedAt,123);assert.equal(snapshot.positions.length,1);assert.equal(snapshot.orders.length,1);
 assert.deepEqual(requests,[['Account/search',{onlyActiveAccounts:true}],['Position/searchOpen',{accountId:1}],['Order/searchOpen',{accountId:1}]]);
});
test('demo account selection stays local; explicit selection and refresh, no auto account',async()=>{
 let state;
 const manager=createAccountSelection(s=>{state=s;});
 await manager.attach(createDemoAccountReader(()=>42),'Offline');
 assert.equal(state.selected,'');assert.equal(state.snapshot,null);assert.equal(state.accounts.length,2);
 await manager.select('RR-DEMO-PRACTICE');assert.equal(state.snapshot.positions.length,1);
 await manager.select('RR-DEMO-OTHER');assert.equal(state.snapshot.positions.length,0);
 await manager.refresh();assert.equal(state.snapshot.accountId,'RR-DEMO-OTHER');
 manager.clear();assert.equal(state.snapshot,null);assert.equal(state.accounts.length,0);
});
test('late responses cannot leak into a new account or disconnected session',async()=>{
 let state,resolve;
 const manager=createAccountSelection(s=>{state=s;});
 await manager.attach({list:async()=>[account(1),account(2)],snapshot:id=>id===1?new Promise(r=>{resolve=r;}):Promise.resolve({accountId:id,positions:[],orders:[]})},'Provider');
 const first=manager.select('1');
 await Promise.resolve();assert.equal(typeof resolve,'function');
 await manager.select('2');resolve({accountId:1,positions:[pos(1)],orders:[]});await first;
 assert.equal(state.snapshot.accountId,2);
 resolve=null;const second=manager.select('1');await Promise.resolve();assert.equal(typeof resolve,'function');manager.clear();resolve({accountId:1,positions:[],orders:[]});await second;
 assert.equal(state.snapshot,null);assert.equal(state.selected,'');
});
test('failed snapshot and removed account never display stale data',async()=>{
 let state,fail=false,rows=[account(1)];
 const manager=createAccountSelection(s=>{state=s;});
 await manager.attach({list:async()=>rows,snapshot:async id=>{if(fail)throw Error('network');return {accountId:id,positions:[],orders:[]};}},'Provider');
 await manager.select('1');assert.ok(state.snapshot);
 fail=true;await manager.refresh();assert.equal(state.snapshot,null);assert.ok(state.error);
 rows=[];await manager.refresh();assert.equal(state.selected,'');assert.equal(state.snapshot,null);
});
test('account read endpoints are allowlisted but all order mutations remain denied',async()=>{
 const {post}=require('./liveDiagnostics');
 let calls=0;
 const fetcher=async()=>{calls++;return {ok:true,json:async()=>({success:true,errorCode:0})};};
 for(const route of ['Position/searchOpen','Order/searchOpen'])await post(route,{accountId:1},'test',undefined,fetcher);
 for(const route of ['Order/place','Order/cancel','Order/modify','Position/closeContract'])await assert.rejects(post(route,{},'test',undefined,fetcher),/not permitted/);
 assert.equal(calls,2);
});

test('event invalidation reconciles external changes, reconnect refreshes, demo stays isolated',async()=>{
 const reader=createDemoAccountReader();let state;
 const manager=createAccountSelection(s=>{state=s;},{minInterval:1,pollInterval:10000});
 const until=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}assert.fail('expected update not received');};
 try{
  await manager.attach(reader,'Offline');await manager.select('RR-DEMO-PRACTICE');
  assert.equal(state.stream,'connected');assert.equal(state.snapshot.positions.length,1);
  manager.simulate();await until(()=>state.snapshot?.positions.length===0&&state.sync==='current');
  assert.equal(state.accounts[0].balance,50125);
  manager.toggleStream();assert.equal(state.stream,'reconnecting');
  manager.simulate();manager.toggleStream();
  await until(()=>state.snapshot?.positions.length===1&&state.sync==='current');
  assert.equal(state.accounts[0].balance,50000);
  await manager.select('RR-DEMO-OTHER');assert.equal(state.snapshot.positions.length,0);
 }finally{manager.clear();}
});
test('account stream coalesces bursts, rechecks a change arriving during reconciliation, stops on clear',async()=>{
 let state,watch,reads=0,resolve,hold=false;
 const reader={list:async()=>[account(1)],snapshot:async id=>{reads++;if(hold)await new Promise(r=>{resolve=r;});return {accountId:id,positions:[],orders:[]};},
 watch(id,callbacks){watch=callbacks;callbacks.status('connected');return ()=>{watch=null;};}};
 const manager=createAccountSelection(s=>{state=s;},{minInterval:1,pollInterval:10000});
 const until=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}assert.fail('expected update not received');};
 try{
  await manager.attach(reader,'Provider');await manager.select('1');
  hold=true;for(let i=0;i<20;i++)watch.changed();
  await until(()=>!!resolve);assert.equal(reads,2);
  watch.changed();hold=false;resolve();await until(()=>reads===3&&state.sync==='current');
  manager.clear();assert.equal(watch,null);assert.equal(state.snapshot,null);
 }finally{manager.clear();}
});

test('Demo acknowledgments and later fills update the authoritative account immediately without transient lock',async()=>{
 let time=1000000,state,changes=[];
 const manager=createAccountSelection(s=>{state=s;changes.push(s.sync);},{now:()=>time,minInterval:3000});
 const tick=price=>{time+=250;manager.trade({contractId:'RR-DEMO:ES',price,ms:time,receivedAt:time,volume:1});};
 try{
  await manager.attach(createDemoAccountReader(()=>time),'Offline');await manager.select('RR-DEMO-PRACTICE');
  tick(6000);changes=[];
  assert.ok(manager.mutate('RR-DEMO-PRACTICE','RR-DEMO:ES',{kind:'place',draft:{direction:'long',type:'market',quantity:2}}).ok);
  assert.equal(state.snapshot.orders.find(o=>o.contractId==='RR-DEMO:ES').type,2);assert.equal(state.sync,'current');
  tick(6000.25);assert.equal(state.snapshot.positions.find(p=>p.contractId==='RR-DEMO:ES').size,2);assert.equal(state.sync,'current');
  const p=state.snapshot.positions.find(p=>p.contractId==='RR-DEMO:ES');
  assert.ok(manager.mutate('RR-DEMO-PRACTICE','RR-DEMO:ES',{kind:'levels',id:p.id,changes:{targetPrice:6002}}).ok);
  tick(6002);assert.equal(state.snapshot.positions.some(p=>p.contractId==='RR-DEMO:ES'),false);
  assert.equal(state.snapshot.trades.at(-1).reason,'Take profit');
  assert.ok(changes.every(s=>s==='current'));
  assert.ok(manager.mutate(123,'CON.REAL',{kind:'place',draft:{}}).error);
 }finally{manager.clear();}
});
