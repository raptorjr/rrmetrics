const {test}=require('node:test');
const assert=require('node:assert/strict');
const {practiceEligibility,checkPracticeDevice,preparePracticeCommand,createPracticeExecution,readPracticeSnapshot,createPracticeDeviceExecution,createPracticeDevicePreview,createGuardedPracticeEntry}=require('./projectxPracticeExecution');
const accountId=17,contractId='CON.F.US.MGC.G27';
const account={id:accountId,name:'PRACTICE',canTrade:true,isVisible:true,simulated:true};
const context=()=>({accountId,accounts:[account],contractId,tickSize:.1,activeContract:true,orders:[],positions:[]});
const place={kind:'place',side:'buy',type:'limit',quantity:2,price:3780.1};
test('Practice eligibility requires fresh matching ID and recognized original provider name, never merely simulated or user alias',()=>{
 assert.equal(practiceEligibility([account],17),true);
 for(const name of ['PRAC-V2','PRAC-V2-123456','PRAC-V2-ABC-123'])assert.equal(practiceEligibility([{...account,name}],17),true);
 for(const name of ['PRAC-V20-123','PRAC-V2X-123','XFA-PRAC-V2-123','Practice']){assert.equal(practiceEligibility([{...account,name}],17),false);}
 for(const a of [{...account,name:'COMBINE'},{...account,name:'PRACTICE-unknown'},{...account,name:'XFA',displayName:'Practice',simulated:true},{...account,canTrade:false},{...account,isVisible:false},{...account,simulated:false},{...account,simulated:undefined}])assert.equal(practiceEligibility([a],17),false);
 assert.equal(practiceEligibility([account,account],17),false);
 assert.equal(practiceEligibility([account],18),false);
});
test('personal device check only calls direct authentication and account search, no order route or token in report',async()=>{
 const calls=[],fetcher=async(url,options)=>{
  calls.push([url,options]);
  return {ok:true,json:async()=>url.endsWith('Auth/loginKey')?{success:true,errorCode:0,token:'fixture-token'}:{success:true,errorCode:0,accounts:[account]}};
 };
 const result=await checkPracticeDevice({username:'fixture',apiKey:'fixture-key',accountId,secure:true,signal:new AbortController().signal,fetcher});
 assert.deepEqual(calls.map(c=>c[0]),['https://api.topstepx.com/api/Auth/loginKey','https://api.topstepx.com/api/Account/search']);
 assert.equal(calls[1][1].headers.Authorization,'Bearer fixture-token');
 assert.equal(calls[0][1].credentials,'omit');
 assert.equal(result.eligible,true);assert.ok(!JSON.stringify(result).includes('fixture-token'));assert.equal('accountId' in result,false);
 await assert.rejects(checkPracticeDevice({username:'fixture',apiKey:'key',accountId,secure:false,fetcher}),/unavailable/);
 assert.equal(calls.length,2);
});
test('exact contract, order type, side, size and fractional tick validation',()=>{
 assert.deepEqual(preparePracticeCommand(place,context()),{route:'Order/place',body:{accountId,contractId,type:1,side:0,size:2,limitPrice:3780.1,stopPrice:null,trailPrice:null,customTag:null}});
 assert.equal(preparePracticeCommand({...place,type:'market',side:'sell'},context()).body.side,1);
 assert.equal(preparePracticeCommand({...place,type:'stop'},context()).body.stopPrice,3780.1);
 assert.throws(()=>preparePracticeCommand({...place,price:3780.15},context()),/aligned/);
 assert.throws(()=>preparePracticeCommand({...place,quantity:151},context()),/Invalid/);
 assert.throws(()=>preparePracticeCommand(place,{...context(),accounts:[{...account,name:'XFA'}]}),/unavailable/);
 assert.throws(()=>preparePracticeCommand(place,{...context(),activeContract:false}),/Invalid/);
});
test('management preserves type and quantity, rejects wrong account/contract and working orders during close',()=>{
 const row={id:8,accountId,contractId,type:4,status:1,size:2,stopPrice:3770};
 const ctx={...context(),orders:[row]};
 assert.deepEqual(preparePracticeCommand({kind:'modify',orderId:8,price:3771},ctx),{route:'Order/modify',body:{accountId,orderId:8,stopPrice:3771}});
 assert.deepEqual(preparePracticeCommand({kind:'cancel',orderId:8},ctx).body,{accountId,orderId:8});
 assert.throws(()=>preparePracticeCommand({kind:'cancel',orderId:8},{...ctx,orders:[{...row,accountId:99}]}),/no longer/);
 assert.throws(()=>preparePracticeCommand({kind:'cancel',orderId:8},{...ctx,orders:[{...row,contractId:'CON.F.US.MNQ.Z26'}]}),/no longer/);
 assert.throws(()=>preparePracticeCommand(place,ctx),/Existing/);
 assert.throws(()=>preparePracticeCommand({kind:'close'},{...ctx,positions:[{id:9,accountId,contractId,size:2}]}),/Working orders/);
 assert.deepEqual(preparePracticeCommand({kind:'close'},{...context(),positions:[{id:9,accountId,contractId,size:2}]}),{route:'Position/closeContract',body:{accountId,contractId}});
});
test('fresh explicit preview, single send, acknowledgment is not a fill, reconciliation stays locked',async()=>{
 const calls=[],session=createPracticeExecution({read:async()=>context(),send:async(route,body)=>{calls.push({route,body});return {success:true,errorCode:0,orderId:42};}});
 const ticket=await session.preview(place);assert.equal(calls.length,0);
 const {timings,...confirmed}=await session.confirmPracticeCommand(ticket);assert.deepEqual(confirmed,{acknowledged:true,orderId:42,needsReconciliation:true});assert.ok(Object.values(timings).every(v=>Number.isFinite(v)&&v>=0));
 assert.equal(calls.length,1);assert.equal(session.locked(),true);
 await assert.rejects(session.confirmPracticeCommand(ticket),/locked/);
 assert.equal((await session.reconcile()).locked,true);assert.equal(calls.length,1);
});
test('changed identity, stale preview, duplicate confirmations and unknown transport outcomes never retry',async()=>{
 let at=1000,state=context(),calls=0;
 const session=createPracticeExecution({read:async()=>state,send:async()=>{calls++;throw Error('network');},now:()=>at});
 let ticket=await session.preview(place);state={...state,contractId:'CON.F.US.MNQ.Z26'};
 await assert.rejects(session.confirmPracticeCommand(ticket),/changed/);assert.equal(calls,0);
 state=context();ticket=await session.preview(place);at+=15000;
 await assert.rejects(session.confirmPracticeCommand(ticket),/expired/);assert.equal(calls,0);
 ticket=await session.preview(place);
 await assert.rejects(session.confirmPracticeCommand({...ticket}),/expired/);assert.equal(calls,0);
 ticket=await session.preview(place);
 const sent=session.confirmPracticeCommand(ticket);
 await assert.rejects(session.confirmPracticeCommand(ticket),/locked/);
 await assert.rejects(sent,/outcome unknown/);assert.equal(calls,1);assert.equal(session.locked(),true);
});

test('device check recognizes verified PRAC-V2 provider naming without returning the original account name',async()=>{
 const result=await checkPracticeDevice({username:'fixture',apiKey:'fixture-key',accountId,secure:true,fetcher:async url=>({ok:true,json:async()=>url.endsWith('Auth/loginKey')?{success:true,errorCode:0,token:'fixture-token'}:{success:true,errorCode:0,accounts:[{...account,name:'PRAC-V2-123456'}]}})});
 assert.equal(result.label,'practice-v2');
 assert.equal(result.eligible,true);
 assert.equal(JSON.stringify(result).includes('123456'),false);
});

const exactContract={id:contractId,tickSize:.1,activeContract:true};
const orderRow={id:42,accountId,contractId,type:1,side:0,status:1,size:1,limitPrice:3780.1};
const positionRow={id:43,accountId,contractId,type:1,size:1,averagePrice:3780.1};
function directFixture(overrides={}){
 const calls=[];
 const fetcher=async(url,options)=>{
  const route=url.split('/api/')[1];calls.push({url,route,options});
  const result={
   'Auth/loginKey':{token:'fixture-secret'},
   'Account/search':{accounts:[account]},
   'Contract/searchById':{contract:exactContract},
   'Order/searchOpen':{orders:[]},
   'Position/searchOpen':{positions:[]},
   'Order/place':{orderId:42}
  }[route];
  const payload=Object.hasOwn(overrides,route)?overrides[route]:result;
  if(!payload)throw Error('unexpected fixture route');
  if(payload instanceof Error)throw payload;
  return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 return {calls,fetcher};
}
test('read-only preflight verifies exact delivery and all open account rows, without sending credentials to the server',async()=>{
 const {calls,fetcher}=directFixture({'Order/searchOpen':{orders:[orderRow]},'Position/searchOpen':{positions:[positionRow]}});
 const result=await checkPracticeDevice({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,fetcher});
 assert.deepEqual(result.executionRead,{contractMatched:true,activeContract:true,orders:1,positions:1});
 assert.equal(JSON.stringify(result).includes(contractId),false);
 assert.equal(JSON.stringify(result).includes('fixture-secret'),false);
 assert.deepEqual(calls.map(c=>c.route),['Auth/loginKey','Account/search','Account/search','Contract/searchById','Order/searchOpen','Position/searchOpen']);
 assert.ok(calls.every(c=>c.url.startsWith('https://api.topstepx.com/api/')&&c.options.credentials==='omit'&&c.options.redirect==='error'));
});
test('direct snapshot rejects incomplete, foreign, duplicate and wrong-delivery responses',async()=>{
 for(const overrides of [
  {'Account/search':{accounts:[{...account,name:'XFA'}]}},
  {'Contract/searchById':{contract:{...exactContract,id:'CON.F.US.MNQ.Z26'}}},
  {'Contract/searchById':{contract:{...exactContract,tickSize:0}}},
  {'Order/searchOpen':{}},
  {'Order/searchOpen':{orders:[{...orderRow,accountId:18}]}},
  {'Order/searchOpen':{orders:[orderRow,orderRow]}},
  {'Order/searchOpen':{orders:[{...orderRow,limitPrice:null}]}},
  {'Position/searchOpen':{positions:[{...positionRow,averagePrice:null}]}},
  {'Position/searchOpen':{positions:[positionRow,{...positionRow,id:44}]}}
 ]){
  const {calls,fetcher}=directFixture(overrides);
  await assert.rejects(readPracticeSnapshot({token:'fixture-secret',accountId,contractId,fetcher}));
  assert.ok(calls.every(c=>!['Order/place','Order/modify','Order/cancel','Position/closeContract'].includes(c.route)));
 }
 const {fetcher}=directFixture();let at=0;
 await assert.rejects(readPracticeSnapshot({token:'fixture-secret',accountId,contractId,fetcher,now:()=>{at+=16000;return at;}}),/fresh/);
});
test('device execution adapter uses fresh direct snapshots and sends exactly one explicitly confirmed fixture order',async()=>{
 const {calls,fetcher}=directFixture();const controller=new AbortController();
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:controller.signal,isReady:scope=>scope.accountId===accountId&&scope.contractId===contractId,fetcher});
 const ticket=await session.preview(place);
 assert.equal(calls.filter(c=>c.route==='Order/place').length,0);
 const {timings,...confirmed}=await session.confirmPracticeCommand(ticket);assert.deepEqual(confirmed,{acknowledged:true,orderId:42,needsReconciliation:true});assert.ok(Object.values(timings).every(v=>Number.isFinite(v)&&v>=0));
 const writes=calls.filter(c=>c.route==='Order/place');assert.equal(writes.length,1);
 assert.equal(writes[0].url,'https://api.topstepx.com/api/Order/place');
 assert.equal(writes[0].options.headers.Authorization,'Bearer fixture-secret');
 assert.deepEqual(JSON.parse(writes[0].options.body),ticket.body);
 assert.equal(session.locked(),true);
 await assert.rejects(session.confirmPracticeCommand(ticket),/locked/);
 controller.abort();assert.equal(session.locked(),true);
 assert.equal(calls.filter(c=>c.route==='Order/place').length,1);
});
test('device gate change and ambiguous mutation never create another order',async()=>{
 let ready=true;const controller=new AbortController();
 const {calls,fetcher}=directFixture({'Order/place':Error('network')});
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:controller.signal,isReady:()=>ready,fetcher});
 const ticket=await session.preview(place);ready=false;
 await assert.rejects(session.confirmPracticeCommand(ticket),/not ready/);
 assert.equal(calls.filter(c=>c.route==='Order/place').length,0);
 ready=true;const next=await session.preview(place);
 await assert.rejects(session.confirmPracticeCommand(next),/outcome unknown/);
 assert.equal(session.locked(),true);
 await assert.rejects(session.preview(place),/locked/);
 assert.equal(calls.filter(c=>c.route==='Order/place').length,1);
});

test('acknowledged Practice order requires matching provider history and fresh position/order state before explicit release',async()=>{
 let state=context(),evidence=null,sends=0;
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>{sends++;return {success:true,errorCode:0,orderId:42};}});
 const ticket=await engine.preview(place);
 await engine.confirmPracticeCommand(ticket);
 assert.equal((await engine.reconcile({release:true})).locked,true);
 evidence={...orderRow,size:2,fillVolume:0,updateTimestamp:new Date(now()).toISOString()};
 state={...context(),orders:[{...evidence,fillVolume:1}]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[{...evidence}]};
 assert.equal((await engine.reconcile()).outcome,'working');
 assert.equal(engine.locked(),true);
 assert.equal((await engine.reconcile({release:true})).locked,false);
 assert.equal(sends,1);
});
test('partial fills, wrong identity, missing history and uncertain sends never unlock',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 let state=context(),evidence=null;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>({success:true,errorCode:0,orderId:42})});
 await engine.confirmPracticeCommand(await engine.preview(place));
 const row={...orderRow,size:2,fillVolume:1,status:2,updateTimestamp:new Date(now()).toISOString()};
 state={...context(),positions:[positionRow]};
 for(const candidate of [row,{...row,fillVolume:2,accountId:18},{...row,fillVolume:2,id:99},null]){
  evidence=candidate;assert.equal((await engine.reconcile({release:true})).locked,true);
 }
 evidence={...row,fillVolume:2};state={...context(),positions:[{...positionRow,size:2}]};
 assert.equal((await engine.reconcile({release:true})).outcome,'filled');
 assert.equal(engine.locked(),false);
 state=context();
 const uncertain=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>{throw Error('network');}});
 await assert.rejects(uncertain.confirmPracticeCommand(await uncertain.preview(place)),/outcome unknown/);
 assert.equal((await uncertain.reconcile({release:true})).locked,true);
});
test('cancel requires terminal cancellation evidence, and close confirms flat state only',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 let state={...context(),orders:[orderRow]},evidence=null;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>({success:true,errorCode:0})});
 await engine.confirmPracticeCommand(await engine.preview({kind:'cancel',orderId:42}));
 state=context();
 assert.equal((await engine.reconcile({release:true})).locked,true);
 evidence={...orderRow,fillVolume:0,status:3,updateTimestamp:new Date(now()).toISOString()};
 assert.equal((await engine.reconcile({release:true})).outcome,'cancelled');
 state={...context(),positions:[positionRow]};
 await engine.confirmPracticeCommand(await engine.preview({kind:'close'}));
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state=context();
 assert.equal((await engine.reconcile({release:true})).outcome,'flat-confirmed');
});
test('modify needs matching new price in both history and open order',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 let state={...context(),orders:[orderRow]},evidence=null;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>({success:true,errorCode:0})});
 await engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:42,price:3781.1}));
 evidence={...orderRow,limitPrice:3781.1,fillVolume:0,updateTimestamp:new Date(now()).toISOString()};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[evidence]};
 assert.equal((await engine.reconcile({release:true})).outcome,'modified');
 assert.equal(engine.locked(),false);
});

test('direct device reconciliation reads bounded order history and does not repeat a mutation',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 const calls=[];let sent=false;
 const row={...orderRow,size:2,fillVolume:0,creationTimestamp:new Date(now()).toISOString(),updateTimestamp:new Date(now()).toISOString()};
 const fetcher=async(url,options)=>{
  const route=url.split('/api/')[1];const body=JSON.parse(options.body);calls.push({url,route,body});
  let payload={
   'Auth/loginKey':{token:'fixture-token'},
   'Account/search':{accounts:[account]},
   'Contract/searchById':{contract:exactContract},
   'Order/searchOpen':{orders:sent?[row]:[]},
   'Position/searchOpen':{positions:[]},
   'Order/search':{orders:sent?[row]:[]},
  }[route];
  if(route==='Order/place'){assert.equal(sent,false);sent=true;payload={orderId:42};}
  if(!payload)throw Error('unexpected route');
  return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,fetcher,now});
 await session.confirmPracticeCommand(await session.preview(place));
 assert.equal((await session.reconcile({release:true})).outcome,'working');
 assert.equal(session.locked(),false);
 assert.equal(calls.filter(c=>c.route==='Order/place').length,1);
 const search=calls.filter(c=>c.route==='Order/search');
 assert.equal(search.length,1);
 assert.deepEqual(search[0].body,{accountId,startTimestamp:'2026-12-09T12:59:00.000Z',endTimestamp:'2026-12-09T13:00:00.000Z'});
 assert.ok(calls.every(c=>c.url.startsWith('https://api.topstepx.com/api/')));
});

test('verified device preflight overlaps all four reads, still validates fresh eligibility before any snapshot is accepted',async()=>{
 const pending=new Map(),calls=[];
 const fetcher=(url)=>new Promise(resolve=>{
  const route=url.split('/api/')[1];calls.push(route);
  pending.set(route,payload=>resolve({ok:true,json:async()=>({success:true,errorCode:0,...payload})}));
 });
 const result=readPracticeSnapshot({token:'fixture-secret',accountId,contractId,fetcher,previouslyVerified:true});
 assert.deepEqual(calls,['Account/search','Contract/searchById','Order/searchOpen','Position/searchOpen']);
 pending.get('Contract/searchById')({contract:exactContract});
 pending.get('Order/searchOpen')({orders:[]});
 pending.get('Position/searchOpen')({positions:[]});
 pending.get('Account/search')({accounts:[{...account,canTrade:false}]});
 await assert.rejects(result,e=>/Practice account unavailable/.test(e.message)&&e.accountState?.canTrade===false&&e.accountState.simulated===true);
});
test('first contact waits for the Practice identity before requesting open state',async()=>{
 const calls=[];
 const {fetcher}=directFixture({'Account/search':{accounts:[{...account,name:'XFA'}]}});
 await assert.rejects(readPracticeSnapshot({token:'fixture-secret',accountId,contractId,fetcher:(url,options)=>{calls.push(url.split('/api/')[1]);return fetcher(url,options);}}),/Practice account unavailable/);
 assert.deepEqual(calls,['Account/search']);
});
test('read-only check measures authentication, account and parallel state reads without changing the request budget',async()=>{
 const {calls,fetcher}=directFixture();let t=0;
 const report=await checkPracticeDevice({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,fetcher,clock:()=>t+=25});
 assert.deepEqual(report.timings,{authenticationMs:25,accountMs:25,snapshotMs:25});
 assert.deepEqual(report.executionRead,{contractMatched:true,activeContract:true,orders:0,positions:0});
 assert.deepEqual(calls.map(c=>c.route),['Auth/loginKey','Account/search','Account/search','Contract/searchById','Order/searchOpen','Position/searchOpen']);
});


test('shared Practice ticket receives only read-only preview capability, reuses session and fails closed on scope change',async()=>{
 const {calls,fetcher}=directFixture();
 const controller=new AbortController();let ready=true;
 const session=await createPracticeDevicePreview({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:controller.signal,isReady:scope=>ready&&scope.accountId===accountId&&scope.contractId===contractId,fetcher});
 assert.deepEqual(Object.keys(session).sort(),['locked','preview']);
 assert.equal(Object.isFrozen(session),true);
 assert.equal((await session.preview(place)).route,'Order/place');
 assert.equal((await session.preview({...place,type:'market'})).body.limitPrice,null);
 assert.equal(calls.filter(c=>c.route==='Auth/loginKey').length,1);
 ready=false;
 await assert.rejects(session.preview(place),/not ready/);
 controller.abort();
 assert.equal(session.locked(),true);
 await assert.rejects(session.preview(place),/locked/);
 assert.ok(calls.every(c=>['Auth/loginKey','Account/search','Contract/searchById','Order/searchOpen','Position/searchOpen'].includes(c.route)));
});


test('guarded Practice entry marks before the only send and persists after uncertain outcome',async()=>{
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>fn({})},guard=()=>createPracticeSubmissionGuard({storage,locks,nonce:()=> 'fixture-nonce'});
 const first=guard(),controller=new AbortController(),{calls,fetcher}=directFixture({'Order/place':Error('network')});
 const session=await createGuardedPracticeEntry({guard:first,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:controller.signal,isReady:()=>true,fetcher:(url,opts)=>{if(url.endsWith('Order/place'))assert.equal(first.owns(),true);return fetcher(url,opts);}});
 await assert.rejects(async()=>session.preview({kind:'close'}));
 const ticket=await session.preview(place);assert.equal(first.blocked(),false);
 await assert.rejects(session.confirmPracticeCommand(ticket),/outcome unknown/);
 assert.equal(first.blocked(),true);assert.equal(guard().blocked(),true);
 await assert.rejects(async()=>session.preview(place));
 await assert.rejects(createGuardedPracticeEntry({guard:guard(),username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,fetcher}));
 controller.abort();assert.equal(data.size,1);assert.equal(calls.filter(c=>c.route==='Order/place').length,1);
});

test('guarded entry releases durable interlock only after exact acknowledged provider evidence',async()=>{
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>fn({})};
 const guard=createPracticeSubmissionGuard({storage,locks,nonce:()=> 'fixture-nonce'});
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 const row={...orderRow,size:2,fillVolume:0,creationTimestamp:new Date(now()).toISOString(),updateTimestamp:new Date(now()).toISOString()};
 let sends=0,available=false;
 const fetcher=async(url)=>{
  const route=url.split('/api/')[1];
  let payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/searchOpen':{orders:sends?[row]:[]},'Position/searchOpen':{positions:[]},'Order/search':{orders:available?[row]:[]}}[route];
  if(route==='Order/place'){assert.equal(guard.owns(),true);assert.equal(++sends,1);payload={orderId:42};}
  if(!payload)throw Error('unexpected route');
  return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createGuardedPracticeEntry({guard,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,fetcher,now});
 await session.confirmPracticeCommand(await session.preview(place));
 assert.equal(guard.blocked(),true);assert.equal(session.canReconcile(),true);
 assert.deepEqual(await session.reconcile(),{outcome:null,locked:true});
 assert.equal(data.size,1);
 available=true;
 assert.deepEqual(await session.reconcile(),{outcome:'working',locked:false});
 assert.equal(data.size,0);assert.equal(session.locked(),false);assert.equal(sends,1);
});

test('breakeven modifies only a unique full-size opposite-side stop from fresh provider state',()=>{
 const p={id:19,accountId,contractId,type:1,size:2,averagePrice:3780.15};
 const stop={id:20,accountId,contractId,type:4,side:1,status:1,size:2,stopPrice:3779};
 const state={...context(),positions:[p],orders:[stop]};
 const action={kind:'breakeven',positionId:19,orderId:20,marketPrice:3781};
 assert.deepEqual(preparePracticeCommand(action,state).body,{accountId,orderId:20,stopPrice:3780.2});
 assert.throws(()=>preparePracticeCommand({...action,marketPrice:3780.1},state),/protective improvement/);
 assert.throws(()=>preparePracticeCommand(action,{...state,orders:[stop,{...stop,id:21}]}),/unique/);
 assert.throws(()=>preparePracticeCommand(action,{...state,orders:[{...stop,size:1}]}),/unique/);
 assert.throws(()=>preparePracticeCommand({kind:'close',positionId:18},{...state,orders:[]}),/no longer/);
});

test('management snapshot includes suspended children and refuses incomplete pagination',async()=>{
 const {calls,fetcher}=directFixture({'Order/v2/query':{orders:[{...orderRow,status:8,parentOrderId:41,linkedOrderId:43}],totalCount:1}});
 const state=await readPracticeSnapshot({token:'fixture-secret',accountId,contractId,fetcher,includeSuspended:true});
 assert.equal(state.orders[0].status,8);assert.equal(state.orders[0].parentOrderId,41);
 const query=calls.find(c=>c.route==='Order/v2/query');assert.deepEqual(JSON.parse(query.options.body).filter,{accountId,statuses:[1,6,7,8]});
 const partial=directFixture({'Order/v2/query':{orders:[],totalCount:1}});
 await assert.rejects(readPracticeSnapshot({token:'fixture-secret',accountId,contractId,fetcher:partial.fetcher,includeSuspended:true}),/Complete/);
});
test('explicit native OCO uses one entry command, tick distances and no independent exit requests',()=>{
 const action={...place,brackets:{mode:'auto-oco',stopTicks:12,targetTicks:24}};
 const command=preparePracticeCommand(action,context());assert.deepEqual(command.body.stopLossBracket,{ticks:-12,type:4});assert.deepEqual(command.body.takeProfitBracket,{ticks:24,type:1});
 assert.throws(()=>preparePracticeCommand({...action,brackets:{...action.brackets,mode:'position'}},context()),/Auto OCO/);
 assert.throws(()=>preparePracticeCommand({...action,brackets:{...action.brackets,stopTicks:0}},context()),/Auto OCO/);
});
test('native bracket submission remains locked until parent and both exact linked children match',async()=>{
 const action={...place,brackets:{mode:'auto-oco',stopTicks:10,targetTicks:20}};
 const at=Date.parse('2026-12-09T13:00:00Z');
 let state=context(),evidence=null,sends=0;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,send:async()=>{sends++;return {success:true,errorCode:0,orderId:42};},now:()=>at,getTrailMarketPrice:()=>3781});
 await engine.confirmPracticeCommand(await engine.preview(action));
 evidence={id:42,accountId,contractId,type:1,side:0,size:2,status:1,fillVolume:0,limitPrice:3780.1,updateTimestamp:new Date(at).toISOString()};
 state={...context(),orders:[evidence,{id:43,accountId,contractId,parentOrderId:42,status:8,type:4,side:1,size:2,fillVolume:0,stopPrice:3779.1}]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state.orders.push({id:44,accountId,contractId,parentOrderId:42,status:8,type:1,side:1,size:2,fillVolume:0,limitPrice:3782.1});
 assert.equal((await engine.reconcile({release:true})).outcome,'working');assert.equal(engine.locked(),false);assert.equal(sends,1);
});

test('durable guarded recovery finds a lost entry acknowledgment by unique provider tag, never replays the write',async()=>{
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>fn({})},guard=()=>createPracticeSubmissionGuard({storage,locks,nonce:()=> 'fixture-nonce'});
 const at=Date.parse('2026-12-09T13:00:00Z'),now=()=>at;
 let sends=0,row=null;
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1];
  let payload={'Auth/loginKey':{token:'fixture-secret'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:row?[row]:[],totalCount:row?1:0},'Position/searchOpen':{positions:[]}}[route];
  if(route==='Order/place'){const body=JSON.parse(opts.body);sends++;row={...orderRow,size:2,fillVolume:0,customTag:body.customTag,creationTimestamp:new Date(at).toISOString(),updateTimestamp:new Date(at).toISOString()};throw Error('lost response');}
  if(!payload)throw Error('unexpected fixture route');
  return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now,makeTag:()=> 'rrp-fixture'};
 const controller=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:controller.signal});
 const ticket=await first.preview(place);
 assert.equal(ticket.body.customTag,'rrp-fixture');
 await assert.rejects(first.confirmPracticeCommand(ticket),/outcome unknown/);
 controller.abort();assert.equal(data.size,1);assert.ok(!JSON.stringify([...data.values()]).includes('fixture-secret'));
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 await assert.rejects(async()=>recovered.preview(place));
 assert.deepEqual(await recovered.reconcile(),{outcome:'working',locked:false});
 assert.equal(data.size,0);assert.equal(sends,1);
});

test('same-direction scaling uses an explicit position identity and never crosses the cap or mixes with working orders',()=>{
 const p={...positionRow,size:3};
 const state={...context(),positions:[p]},action={...place,positionId:p.id};
 assert.equal(preparePracticeCommand(action,state).body.size,2);
 assert.throws(()=>preparePracticeCommand({...action,side:'sell'},state),/Existing position/);
 assert.equal(preparePracticeCommand({...action,quantity:147},state).body.size,147);
 assert.throws(()=>preparePracticeCommand({...action,quantity:148},state),/Existing position/);
 const miniId='CON.F.US.GC.G27',miniState={...state,contractId:miniId,positions:[{...p,contractId:miniId}]};
 assert.equal(preparePracticeCommand({...action,quantity:12},miniState).body.size,12);
 assert.throws(()=>preparePracticeCommand({...action,quantity:13},miniState),/Existing position/);
 assert.throws(()=>preparePracticeCommand({...action,positionId:p.id+1},state),/Existing position/);
 assert.throws(()=>preparePracticeCommand(action,{...state,orders:[orderRow]}),/working order/);
 assert.throws(()=>preparePracticeCommand(action,context()),/no longer/);
});
test('partial close must name the current position and reduce without reversing; working protection blocks size changes',()=>{
 const p={...positionRow,size:3},state={...context(),positions:[p]},action={kind:'partialClose',positionId:p.id,quantity:1};
 assert.deepEqual(preparePracticeCommand(action,state),{route:'Position/partialCloseContract',body:{accountId,contractId,size:1}});
 for(const quantity of [0,3,4])assert.throws(()=>preparePracticeCommand({...action,quantity},state),/Invalid partial/);
 assert.throws(()=>preparePracticeCommand({...action,positionId:p.id+1},state),/no longer/);
 assert.throws(()=>preparePracticeCommand(action,{...state,orders:[orderRow]}),/Working orders/);
});
test('partial close reconciles only acknowledged exact remaining net position; never replays',async()=>{
 const p={...positionRow,size:3};let state={...context(),positions:[p]},calls=0;
 const engine=createPracticeExecution({read:async()=>state,send:async(route,body)=>{calls++;assert.equal(route,'Position/partialCloseContract');assert.equal(body.size,1);return {success:true,errorCode:0};}});
 await engine.confirmPracticeCommand(await engine.preview({kind:'partialClose',positionId:p.id,quantity:1}));
 state={...context(),positions:[{...p,size:1}]};assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),positions:[{...p,size:2}]};assert.equal((await engine.reconcile({release:true})).outcome,'reduced');assert.equal(calls,1);
});
test('scale fill verifies exact same-side resulting position and provider entry evidence',async()=>{
 const p={...positionRow,size:3};let state={...context(),positions:[p]},evidence=null;
 const at=Date.parse('2026-12-09T13:00:00Z');
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,send:async()=>({success:true,errorCode:0,orderId:42}),now:()=>at});
 await engine.confirmPracticeCommand(await engine.preview({...place,positionId:p.id}));
 evidence={...orderRow,size:2,status:2,fillVolume:2,updateTimestamp:new Date(at).toISOString()};
 state={...context(),positions:[{...p,size:4}]};assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),positions:[{...p,size:5}]};assert.equal((await engine.reconcile({release:true})).outcome,'filled');
});

test('cancelling bracket parent reconciles only explicitly linked cancelled children with terminal provider evidence',async()=>{
 const at=Date.parse('2026-12-09T13:00:00Z'),now=()=>at,stamp=new Date(at).toISOString();
 const parent={...orderRow,fillVolume:0,creationTimestamp:stamp};
 const child={id:43,accountId,contractId,parentOrderId:42,status:8,type:4,side:1,size:1,stopPrice:3770,fillVolume:0,creationTimestamp:stamp};
 const unrelated={...child,id:44,parentOrderId:99};
 let state={...context(),orders:[parent,child,unrelated]},evidence=null,sends=0;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>{sends++;return {success:true,errorCode:0};}});
 await engine.confirmPracticeCommand(await engine.preview({kind:'cancel',orderId:42}));
 evidence={...parent,status:3,updateTimestamp:stamp};
 state={...context(),orders:[child,unrelated]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[unrelated]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 evidence.relatedEvidence=[{...child,status:3,updateTimestamp:stamp}];
 state=context();assert.equal((await engine.reconcile({release:true})).locked,true,'unrelated cancellation is not silently accepted');
 state={...context(),orders:[unrelated]};assert.equal((await engine.reconcile({release:true})).outcome,'cancelled-with-linked-orders');assert.equal(sends,1);
});

test('complete read-only device check reports relative bracket linkage and omits prices, provider IDs and credentials',async()=>{
 const p={...positionRow,size:2},child={...orderRow,id:1234567,type:4,side:1,stopPrice:3770.1,limitPrice:null,size:2,status:1,parentOrderId:99999,linkedOrderId:1234568},target={...orderRow,id:1234568,type:1,side:1,size:2,status:8,parentOrderId:99999,linkedOrderId:1234567};
 const {calls,fetcher}=directFixture({'Order/v2/query':{orders:[child,target],totalCount:2},'Position/searchOpen':{positions:[p]}});
 const result=await checkPracticeDevice({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,fetcher,includeBracketEvidence:true});
 assert.deepEqual(result.bracketEvidence.position,{side:'long',quantity:2});
 assert.equal(result.bracketEvidence.rows[0].parent,'outside working orders');
 assert.equal(result.bracketEvidence.rows[0].linked,'order 2');
 assert.equal(result.bracketEvidence.rows[1].status,8);
 for(const value of ['1234567','1234568','99999','3770.1','fixture-key'])assert.ok(!JSON.stringify(result).includes(value));
 assert.equal(calls.filter(c=>c.route==='Order/v2/query').length,1);
 assert.ok(!calls.some(c=>['Order/place','Order/cancel','Order/modify'].includes(c.route)));
});
test('durable management reads the exact acknowledged order ID, independent of history size and creation timestamp',async()=>{
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const guard=createPracticeSubmissionGuard({storage,locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const at=Date.parse('2026-12-09T13:00:00Z'),now=()=>at;
 let row={...orderRow,creationTimestamp:'2026-11-01T12:00:00Z',fillVolume:0},sends=0,evidenceReads=0,wrong=true;
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);
  let payload={'Auth/loginKey':{token:'fixture-secret'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:sends?[]:[row],totalCount:sends?0:1},'Position/searchOpen':{positions:[]}}[route];
  if(route==='Order/cancel'){sends++;payload={};}
  if(route==='Order/searchById'){evidenceReads++;assert.deepEqual(body,{accountId,orderId:row.id});payload={order:{...row,accountId:wrong?accountId+1:accountId,status:3,updateTimestamp:new Date(at).toISOString()}};}
  if(!payload)throw Error('unexpected fixture route');
  return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createGuardedPracticeEntry({management:true,guard,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,fetcher,now});
 await session.confirmPracticeCommand(await session.preview({kind:'cancel',orderId:row.id}));
 await assert.rejects(session.reconcile(),/evidence unavailable/);assert.equal(guard.blocked(),true);
 wrong=false;assert.deepEqual(await session.reconcile(),{outcome:'cancelled',locked:false});
 assert.equal(sends,1);assert.equal(evidenceReads,2);
});

test('read-only verification can continue when market feed is unavailable, but cannot send another order',async()=>{
 const at=Date.parse('2026-12-09T13:00:00Z'),now=()=>at;
 let feed=true,scope=true,sends=0;
 const row={...orderRow,size:2,fillVolume:0,creationTimestamp:new Date(at).toISOString(),updateTimestamp:new Date(at).toISOString()};
 const fetcher=async(url)=>{
  const route=url.split('/api/')[1];
  let payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/searchOpen':{orders:sends?[row]:[]},'Position/searchOpen':{positions:[]},'Order/search':{orders:[row]}}[route];
  if(route==='Order/place'){sends++;payload={orderId:42};}
  if(!payload)throw Error('unexpected route');return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>feed&&scope,isReadReady:()=>scope,fetcher,now});
 await session.confirmPracticeCommand(await session.preview(place));feed=false;
 assert.equal((await session.reconcile({release:true})).outcome,'working');
 await assert.rejects(session.preview(place),/not ready/);assert.equal(sends,1);
 scope=false;await assert.rejects(session.reconcile(),/not ready/);
});

test('ordinary entry partial fill can reconcile only when the exact working remainder and net position match',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 let state=context(),evidence=null,sends=0;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>{sends++;return {success:true,errorCode:0,orderId:42};}});
 await engine.confirmPracticeCommand(await engine.preview(place));
 evidence={...orderRow,size:2,fillVolume:1,updateTimestamp:new Date(now()).toISOString()};
 state={...context(),orders:[evidence],positions:[{...positionRow,size:2}]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[{...evidence,fillVolume:0}],positions:[positionRow]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[evidence],positions:[positionRow]};
 assert.equal((await engine.reconcile({release:true})).outcome,'partially-filled-working');
 assert.equal(sends,1);
 await assert.rejects(engine.preview({kind:'modify',orderId:42,price:3781}),/unfilled remainder/);
 await engine.confirmPracticeCommand(await engine.preview({kind:'cancel',orderId:42}));
 evidence={...evidence,status:3};state={...context(),positions:[positionRow]};
 assert.equal((await engine.reconcile({release:true})).outcome,'remainder-cancelled');
 assert.equal(sends,2);
});
test('ordinary entry cancelled after partial fill verifies exact net exposure, inconsistent terminal status remains locked',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z');
 let state=context(),evidence=null;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async()=>({success:true,errorCode:0,orderId:42})});
 await engine.confirmPracticeCommand(await engine.preview(place));
 evidence={...orderRow,size:2,fillVolume:1,status:3,updateTimestamp:new Date(now()).toISOString()};
 state={...context(),positions:[{...positionRow,size:2}]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),positions:[positionRow]};
 assert.equal((await engine.reconcile({release:true})).outcome,'partially-filled-terminal');
});
test('malformed cumulative fill volume cannot enter the direct snapshot',async()=>{
 for(const fillVolume of [-1,0.5,2]){
  const {fetcher}=directFixture({'Order/searchOpen':{orders:[{...orderRow,fillVolume}]}});
  await assert.rejects(readPracticeSnapshot({token:'fixture',accountId,contractId,fetcher}),/order state unavailable/);
 }
});

test('connected guarded Practice inspection is scoped and redacted, uses no new login or writes, and leaves an unresolved marker intact',async()=>{
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const guard=createPracticeSubmissionGuard({storage,locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 let sends=0,logins=0,scope=true,feed=true;
 const other={...orderRow,id:99,contractId:'CON.F.US.MNQ.Z26'};
 const fetcher=async(url)=>{
  const route=url.split('/api/')[1];
  if(route==='Auth/loginKey')logins++;
  if(route==='Order/place'){sends++;throw Error('lost response');}
  const payload={'Auth/loginKey':{token:'fixture-secret'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:[other],totalCount:1},'Position/searchOpen':{positions:[]}}[route];
  if(!payload)throw Error('unexpected route');return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createGuardedPracticeEntry({management:true,guard,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>scope&&feed,isReadReady:()=>scope,fetcher});
 const preview=await session.preview(place);
 await assert.rejects(session.confirmPracticeCommand(preview),/outcome unknown/);
 feed=false;
 assert.deepEqual(await session.inspectProtection(),{position:null,rows:[]});
 assert.equal(guard.blocked(),true);
 assert.deepEqual(await session.inspectProtection(),{position:null,rows:[]});
 assert.equal(logins,1);assert.equal(sends,1);
 scope=false;await assert.rejects(session.inspectProtection(),/not ready/);
});

test('acknowledged partial reduction with changed average price requires independent matching reduction evidence',async()=>{
 const p={...positionRow,size:2};let state={...context(),positions:[p]},evidence=false,sends=0;
 const engine=createPracticeExecution({read:async()=>state,send:async()=>{sends++;return {success:true,errorCode:0};},readReductionEvidence:async()=>evidence});
 await engine.confirmPracticeCommand(await engine.preview({kind:'partialClose',positionId:p.id,quantity:1}));
 state={...context(),positions:[{...p,size:1,averagePrice:3780.2}]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 assert.equal(engine.diagnostic().averagePriceMatches,false);
 evidence=true;assert.equal((await engine.reconcile({release:true})).outcome,'reduced');assert.equal(sends,1);
});
test('acknowledged partial-close interlock can recover only after two scoped flat reads and explicit confirmation, never resend',async()=>{
 const p={...positionRow,size:2};let state={...context(),positions:[p]},sends=0;
 const engine=createPracticeExecution({read:async()=>state,send:async()=>{sends++;return {success:true,errorCode:0};}});
 await engine.confirmPracticeCommand(await engine.preview({kind:'partialClose',positionId:p.id,quantity:1}));
 await assert.rejects(engine.reviewFlatRecovery(),/not verified flat/);
 state=context();assert.equal(await engine.reviewFlatRecovery(),true);
 state={...context(),orders:[orderRow]};await assert.rejects(engine.confirmFlatRecovery(),/not verified flat/);assert.equal(engine.locked(),true);
 state=context();await engine.reviewFlatRecovery();assert.equal(await engine.confirmFlatRecovery(),true);assert.equal(engine.locked(),false);assert.equal(sends,1);
});

test('device partial close with changed average requires exact scoped closing trade history and a second unchanged snapshot',async()=>{
 const now=()=>Date.parse('2026-12-09T15:39:00Z');
 const old={...positionRow,size:2,type:2,averagePrice:3817};
 const reduced={...old,size:1,averagePrice:3816};
 let sends=0,historyReads=0,wrong=true,changed=false;
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1];
  let payload={'Auth/loginKey':{token:'fixture-secret'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:[],totalCount:0},'Position/searchOpen':{positions:sends?[changed?{...reduced,averagePrice:3815}:reduced]:[old]}}[route];
  if(route==='Position/partialCloseContract'){sends++;payload={};}
  if(route==='Trade/search'){
   historyReads++;
   assert.equal(JSON.parse(opts.body).accountId,accountId);
   payload={trades:[{id:53,accountId,contractId,orderId:88,side:0,size:wrong?2:1,profitAndLoss:3.5,voided:false,creationTimestamp:new Date(now()).toISOString()}]};
  }
  if(!payload)throw Error('unexpected fixture route');
  return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,includeSuspended:true,fetcher,now});
 await session.confirmPracticeCommand(await session.preview({kind:'partialClose',positionId:old.id,quantity:1}));
 assert.equal((await session.reconcile({release:true})).locked,true);
 wrong=false;
 assert.equal((await session.reconcile({release:true})).outcome,'reduced');
 assert.equal(historyReads,2);assert.equal(sends,1);
});

test('verified close retains the attempt until durable lock release succeeds; retry is read-only',async()=>{
 let state={...context(),positions:[positionRow]},clears=0,sends=0;
 const engine=createPracticeExecution({read:async()=>state,send:async()=>{sends++;return {success:true,errorCode:0};},onVerified:()=>{if(++clears===1)throw Error('storage temporarily unavailable');}});
 await engine.confirmPracticeCommand(await engine.preview({kind:'close',positionId:positionRow.id}));
 state=context();await assert.rejects(engine.reconcile({release:true}),/storage temporarily unavailable/);
 assert.equal(engine.locked(),true);assert.equal(engine.diagnostic().outcome,'flat-confirmed');
 assert.equal((await engine.reconcile({release:true})).outcome,'flat-confirmed');assert.equal(engine.locked(),false);assert.equal(sends,1);
 await engine.preview(place);assert.equal(engine.diagnostic(),null);
});
test('unresolved modification can recover after external close only with exact terminal order and two flat reads',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z');
 const row={...orderRow,updateTimestamp:new Date(at).toISOString(),fillVolume:0};
 let state={...context(),orders:[row]},evidence={...row,status:1},sends=0;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,durable:true,now:()=>at,send:async()=>{sends++;throw Error('lost response');}});
 await assert.rejects(engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:row.id,price:3781})),/outcome unknown/);
 state=context();await assert.rejects(engine.reviewFlatRecovery(),/not verified flat/);
 evidence={...row,status:3};await engine.reviewFlatRecovery();
 evidence={...row,status:3,id:99};await assert.rejects(engine.confirmFlatRecovery(),/not verified flat/);
 assert.equal(engine.locked(),true);evidence={...row,status:3};await engine.reviewFlatRecovery();await engine.confirmFlatRecovery();
 assert.equal(engine.locked(),false);assert.equal(sends,1);
});

test('failed modify captures bounded HTTP/API response diagnostic without persisting provider text or retrying',async()=>{
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 for(const mode of ['rejected','http-error','transport-error','invalid-response']){
  data.clear();let sends=0;
  const guard=createPracticeSubmissionGuard({storage,locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
  const row={...orderRow,type:4,stopPrice:3770,limitPrice:null,fillVolume:0};
  const fetcher=async(url)=>{
   const route=url.split('/api/')[1];
   if(route==='Order/modify'){
    sends++;
    if(mode==='transport-error')throw Error('private-token-12345');
    if(mode==='invalid-response')return {ok:true,status:200,json:async()=>{throw Error('private-text');}};
    return {ok:mode==='rejected',status:mode==='rejected'?200:403,json:async()=>({success:false,errorCode:3,errorMessage:'Cannot modify Position Brackets for account 123456; private-token-12345'})};
   }
   const payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:[row],totalCount:1},'Position/searchOpen':{positions:[]}}[route];
   if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
  };
  const session=await createGuardedPracticeEntry({management:true,guard,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,fetcher});
  const ticket=await session.preview({kind:'modify',orderId:row.id,price:3771});
  await assert.rejects(session.confirmPracticeCommand(ticket),/outcome unknown|result not confirmed/);
  const record=guard.recovery().record;
  assert.equal(record.acknowledged,false);assert.equal(record.providerResult.kind,mode==='rejected'?'provider-response':mode);
  assert.equal(record.providerResult.errorCode,['rejected','http-error'].includes(mode)?3:null);
  if(['rejected','http-error'].includes(mode))assert.ok(record.providerResult.messageTags.includes('position-bracket'));
  assert.ok(!JSON.stringify(record).includes('private-token'));assert.ok(!JSON.stringify(record).includes('123456'));assert.equal(session.locked(),true);
  await assert.rejects(session.confirmPracticeCommand(ticket));assert.equal(sends,1);
 }
});

test('native position stop and target modifications transmit only price and preserve original size through reconciliation',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z');
 const p={...positionRow,type:1,size:2,averagePrice:3780};
 const stop={...orderRow,id:81,type:4,side:1,size:2,status:1,stopPrice:3770,limitPrice:null,fillVolume:0,parentOrderId:null,linkedOrderId:null,creationTimestamp:new Date(at-10000).toISOString(),updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 let orders=[stop,target],sends=0;
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),guard=createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=>String(sends)});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);
  let payload;
  if(route==='Order/modify'){
   sends++;
   const stopEdit=body.orderId===stop.id;
   assert.deepEqual(body,stopEdit?{accountId,orderId:stop.id,stopPrice:3771}:{accountId,orderId:target.id,limitPrice:3791});
   orders=orders.map(o=>o.id===body.orderId?{...o,...(stopEdit?{stopPrice:body.stopPrice}:{limitPrice:body.limitPrice}),updateTimestamp:new Date(at).toISOString()}:o);
   payload={};
  }else if(route==='Order/searchById')payload={order:orders.find(o=>o.id===body.orderId)};
  else payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions:[p]}}[route];
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createGuardedPracticeEntry({management:true,guard,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,fetcher,now:()=>at});
 await session.confirmPracticeCommand(await session.preview({kind:'modify',orderId:stop.id,price:3771}));
 // Unchanged quantity remains an independent requirement, even though
 // size is absent from the price-only mutation.
 orders=orders.map(o=>o.id===stop.id?{...o,size:1}:o);
 assert.deepEqual(await session.reconcile(),{outcome:null,locked:true});
 orders=orders.map(o=>o.id===stop.id?{...o,size:2}:o);
 assert.deepEqual(await session.reconcile(),{outcome:'modified',locked:false});
 await session.confirmPracticeCommand(await session.preview({kind:'modify',orderId:target.id,price:3791}));
 assert.deepEqual(await session.reconcile(),{outcome:'modified',locked:false});
 assert.equal(orders[0].stopPrice,3771);assert.equal(orders[1].limitPrice,3791);assert.ok(orders.every(o=>o.size===2));assert.equal(sends,2);
});

test('Practice can authenticate with a read-ready account while market is unavailable; preview remains blocked',async()=>{
 const {fetcher}=directFixture();let market=false,scope=true;
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>scope&&market,isReadReady:()=>scope,fetcher});
 await assert.rejects(session.preview(place),/not ready/);
 market=true;await session.preview(place);
 scope=false;await assert.rejects(session.preview(place),/not ready/);
});

test('protected close requires explicit native confirmation, bounded position and exactly two opposite exits in the account',()=>{
 const p={...positionRow,type:1,size:1,averagePrice:3780};
 const stop={...orderRow,id:81,type:4,side:1,size:1,status:1,stopPrice:3770,limitPrice:null,fillVolume:0};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const state={...context(),positions:[p],orders:[stop,target]},action={kind:'protectedClose',positionId:p.id,nativeBracketConfirmed:true};
 assert.deepEqual(preparePracticeCommand(action,state),{route:'Position/closeContract',body:{accountId,contractId},protectedClose:true});
 assert.throws(()=>preparePracticeCommand({...action,nativeBracketConfirmed:false},state),/Protected-close/);
 assert.throws(()=>preparePracticeCommand({kind:'close',positionId:p.id},state),/Working orders/);
 for(const change of [{orders:[stop]},{orders:[stop,{...target,fillVolume:1}]},{orders:[stop,{...target,side:0}]},{orders:[stop,target,{...target,id:83,contractId:'CON.F.US.MNQ.Z26'}]},{positions:[{...p,size:2}]}])assert.throws(()=>preparePracticeCommand(action,{...state,...change}),/Protected-close/);
});
test('protected close sends one close request and verifies both exact cancelled orders and two flat snapshots; orphan or fill stays locked',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z'),p={...positionRow,type:1,size:1,averagePrice:3780};
 const stop={...orderRow,id:81,type:4,side:1,size:1,status:1,stopPrice:3770,limitPrice:null,fillVolume:0,updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const action={kind:'protectedClose',positionId:p.id,nativeBracketConfirmed:true};
 let positions=[p],orders=[stop,target],terminal=[stop,target],sends=0,reads=0;
 const data=new Map(),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const guard=()=>createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);let payload;
  if(route==='Position/closeContract'){sends++;assert.deepEqual(body,{accountId,contractId});positions=[];orders=[target];payload={};}
  else if(route==='Order/searchById')payload={order:terminal.find(o=>o.id===body.orderId)};
  else {if(route==='Position/searchOpen')reads++;payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];}
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now:()=>at};
 const firstController=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:firstController.signal});
 await first.confirmPracticeCommand(await first.preview(action));
 assert.deepEqual(await first.reconcile(),{outcome:null,locked:true});
 firstController.abort();
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 orders=[];terminal=[{...stop,status:2,fillVolume:1,updateTimestamp:new Date(at).toISOString()},{...target,status:3,updateTimestamp:new Date(at).toISOString()}];
 assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 terminal=terminal.map(o=>({...o,status:3,fillVolume:0}));
 const before=reads;
 assert.deepEqual(await recovered.reconcile(),{outcome:'protected-flat-confirmed',locked:false});
 assert.equal(reads-before,2);assert.equal(data.size,0);assert.equal(sends,1);
});

test('protected scale-out requires smaller quantity and exact native confirmation; ordinary partial close remains blocked',()=>{
 const p={...positionRow,type:1,size:2,averagePrice:3780};
 const stop={...orderRow,id:81,type:4,side:1,size:2,status:1,stopPrice:3770,limitPrice:null,fillVolume:0};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const state={...context(),positions:[p],orders:[stop,target]},action={kind:'protectedReduce',positionId:p.id,nativeBracketConfirmed:true,quantity:1};
 assert.deepEqual(preparePracticeCommand(action,state),{route:'Position/partialCloseContract',body:{accountId,contractId,size:1},protectedClose:true});
 assert.throws(()=>preparePracticeCommand({...action,nativeBracketConfirmed:false},state),/Protected-reduction/);
 assert.throws(()=>preparePracticeCommand({...action,quantity:2},state),/Protected-reduction/);
 assert.throws(()=>preparePracticeCommand({kind:'partialClose',positionId:p.id,quantity:1},state),/Working orders/);
 for(const change of [{orders:[stop]},{orders:[stop,{...target,size:1}]},{orders:[stop,{...target,fillVolume:1}]},{orders:[stop,target,{...target,id:83}]},{positions:[{...p,size:3}]}])assert.throws(()=>preparePracticeCommand(action,{...state,...change}),/Protected-reduction/);
});
test('protected scale-out remains locked until both original exits and position match on two reads, including recovery after reconnect',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z'),p={...positionRow,type:1,size:2,averagePrice:3780};
 const stop={...orderRow,id:81,type:4,side:1,size:2,status:1,stopPrice:3770,limitPrice:null,fillVolume:0,updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const resized=[stop,target].map(o=>({...o,size:1,updateTimestamp:new Date(at).toISOString()}));
 let positions=[p],orders=[stop,target],exact=[stop,target],sends=0,reads=0;
 const data=new Map(),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const guard=()=>createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);let payload;
  if(route==='Position/partialCloseContract'){sends++;assert.deepEqual(body,{accountId,contractId,size:1});positions=[{...p,size:1}];payload={};}
  else if(route==='Order/searchById')payload={order:exact.find(o=>o.id===body.orderId)};
  else {if(route==='Position/searchOpen')reads++;payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];}
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now:()=>at};
 const controller=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:controller.signal});
 await first.confirmPracticeCommand(await first.preview({kind:'protectedReduce',positionId:p.id,nativeBracketConfirmed:true,quantity:1}));
 assert.deepEqual(await first.reconcile(),{outcome:null,locked:true});
 controller.abort();
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 orders=resized;assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 exact=resized;orders=[resized[0],{...resized[1],limitPrice:3791}];assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 orders=resized;const before=reads;
 assert.deepEqual(await recovered.reconcile(),{outcome:'protected-reduced',locked:false});
 assert.equal(reads-before,2);assert.equal(data.size,0);assert.equal(sends,1);
});

test('protected scale-in requires explicit native confirmation and bounded quantity; ordinary scale-in stays blocked',()=>{
 const p={...positionRow,type:1,size:1,averagePrice:3780};
 const stop={...orderRow,id:81,type:4,side:1,size:1,status:1,stopPrice:3770,limitPrice:null,fillVolume:0};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const state={...context(),positions:[p],orders:[stop,target]},action={kind:'protectedAdd',positionId:p.id,nativeBracketConfirmed:true,quantity:1,customTag:'rrp-add-fixture'};
 assert.deepEqual(preparePracticeCommand(action,state),{route:'Order/place',body:{accountId,contractId,type:2,side:0,size:1,limitPrice:null,stopPrice:null,trailPrice:null,customTag:'rrp-add-fixture'},protectedClose:true});
 assert.throws(()=>preparePracticeCommand({...action,nativeBracketConfirmed:false},state),/Protected-increase/);
 assert.throws(()=>preparePracticeCommand({...action,quantity:150},state),/Protected-increase/);
 assert.equal(preparePracticeCommand({...action,quantity:2},state).body.size,2);
 assert.throws(()=>preparePracticeCommand({...place,positionId:p.id,type:'market',quantity:1},state),/Existing working order/);
 for(const change of [{orders:[stop]},{orders:[stop,{...target,size:2}]},{orders:[stop,{...target,fillVolume:1}]},{orders:[stop,target,{...target,id:83}]},{positions:[{...p,size:2}]}])assert.throws(()=>preparePracticeCommand(action,{...state,...change}),/Protected-increase/);
});
test('protected scale-in verifies tagged entry fill, weighted average and both original resized exits after reconnect, without retries',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z'),p={...positionRow,type:1,size:1,averagePrice:3780};
 const stamp=new Date(at).toISOString();
 const stop={...orderRow,id:81,type:4,side:1,size:1,status:1,stopPrice:3770,limitPrice:null,fillVolume:0,updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const resized=[stop,target].map(o=>({...o,size:2,updateTimestamp:stamp}));
 let positions=[p],orders=[stop,target],exact=[stop,target],entry={...orderRow,id:83,type:2,side:0,size:1,status:2,fillVolume:1,filledPrice:3782,customTag:'rrp-add-fixture',updateTimestamp:stamp},sends=0,reads=0;
 const data=new Map(),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const guard=()=>createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);let payload;
  if(route==='Order/place'){sends++;assert.deepEqual(body,{accountId,contractId,type:2,side:0,size:1,limitPrice:null,stopPrice:null,trailPrice:null,customTag:'rrp-add-fixture'});positions=[{...p,size:2,averagePrice:3781}];payload={orderId:83};}
  else if(route==='Order/searchById')payload={order:body.orderId===83?entry:exact.find(o=>o.id===body.orderId)};
  else {if(route==='Position/searchOpen')reads++;payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];}
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now:()=>at,makeTag:()=> 'rrp-add-fixture'};
 const controller=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:controller.signal});
 await first.confirmPracticeCommand(await first.preview({kind:'protectedAdd',positionId:p.id,nativeBracketConfirmed:true,quantity:1}));
 assert.deepEqual(await first.reconcile(),{outcome:null,locked:true});
 controller.abort();
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 orders=resized;exact=resized;
 entry={...entry,fillVolume:0};assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 entry={...entry,fillVolume:1};positions=[{...p,size:2,averagePrice:3783}];assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 positions=[{...p,size:2,averagePrice:3781}];orders=[resized[0],{...resized[1],limitPrice:3791}];assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 orders=resized;const before=reads;
 assert.deepEqual(await recovered.reconcile(),{outcome:'protected-increased',locked:false});
 assert.equal(reads-before,2);assert.equal(data.size,0);assert.equal(sends,1);
});

test('protected reduction after scale-in accepts changed remaining average only with independent closing trade and intact original exits',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z'),stamp=new Date(at).toISOString();
 const p={...positionRow,type:2,size:2,averagePrice:3805.5},remaining={...p,size:1,averagePrice:3805.7};
 const stop={...orderRow,id:81,type:4,side:0,size:2,status:1,stopPrice:3811.8,limitPrice:null,fillVolume:0,updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3796.9,stopPrice:null};
 const resized=[stop,target].map(o=>({...o,size:1,updateTimestamp:stamp}));
 let positions=[p],orders=[stop,target],exact=[stop,target],sends=0,historyReads=0,tradeMode='missing',changeAfterTrade=false;
 const data=new Map(),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const guard=()=>createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);let payload;
  if(route==='Position/partialCloseContract'){sends++;assert.deepEqual(body,{accountId,contractId,size:1});positions=[remaining];orders=resized;exact=resized;payload={};}
  else if(route==='Order/searchById')payload={order:exact.find(o=>o.id===body.orderId)};
  else if(route==='Trade/search'){
   historyReads++;assert.equal(body.accountId,accountId);
   const fill={id:53,accountId,contractId,orderId:tradeMode==='bracket'?81:88,side:0,size:tradeMode==='wrong-size'?2:1,profitAndLoss:3.5,voided:false,creationTimestamp:stamp};
   payload={trades:tradeMode==='missing'?[]:tradeMode==='concurrent'?[fill,{...fill,id:54,orderId:89,contractId:'CON.F.US.MNQ.Z26'}]:[fill]};
   if(changeAfterTrade)positions=[{...remaining,averagePrice:3805.8}];
  }else payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now:()=>at};
 const controller=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:controller.signal});
 await first.confirmPracticeCommand(await first.preview({kind:'protectedReduce',positionId:p.id,nativeBracketConfirmed:true,quantity:1}));
 assert.deepEqual(await first.reconcile(),{outcome:null,locked:true});assert.equal(first.diagnostic().averagePriceMatches,false);
 controller.abort();
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 for(const mode of ['wrong-size','bracket','concurrent']){tradeMode=mode;assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});}
 tradeMode='valid';orders=[resized[0],{...resized[1],limitPrice:3797}];
 const before=historyReads;assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});assert.equal(historyReads,before);
 orders=resized;changeAfterTrade=true;assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 positions=[remaining];changeAfterTrade=false;
 assert.deepEqual(await recovered.reconcile(),{outcome:'protected-reduced',locked:false});
 assert.equal(sends,1);assert.equal(data.size,0);
});

test('revoked browser grant or expiry during grant check prevents mutation and durable marker',async()=>{
 let sent=0,marked=0,at=1000,allow=false,delay=false;
 const session=createPracticeExecution({read:async()=>context(),now:()=>at,
  authorizeMutation:async()=>{if(delay)at+=15000;return allow;},beforeSend:()=>marked++,
  send:async()=>{sent++;return {success:true,errorCode:0,orderId:42};}});
 let ticket=await session.preview(place);
 await assert.rejects(session.confirmPracticeCommand(ticket),/authorization unavailable/);
 assert.equal(sent,0);assert.equal(marked,0);assert.equal(session.locked(),false);
 allow=true;delay=true;ticket=await session.preview(place);
 await assert.rejects(session.confirmPracticeCommand(ticket),/expired/);
 assert.equal(sent,0);assert.equal(marked,0);assert.equal(session.locked(),false);
 delay=false;ticket=await session.preview(place);
 assert.equal((await session.confirmPracticeCommand(ticket)).acknowledged,true);
 assert.equal(sent,1);assert.equal(marked,1);
});

test('multi-contract protected scale-in verifies tagged entry fill, weighted average and both original resized exits after reconnect, without retries',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z'),p={...positionRow,type:1,size:3,averagePrice:3780};
 const stamp=new Date(at).toISOString();
 const stop={...orderRow,id:81,type:4,side:1,size:3,status:1,stopPrice:3770,limitPrice:null,fillVolume:0,updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const resized=[stop,target].map(o=>({...o,size:5,updateTimestamp:stamp}));
 let positions=[p],orders=[stop,target],exact=[stop,target],entry={...orderRow,id:83,type:2,side:0,size:2,status:2,fillVolume:2,filledPrice:3782,customTag:'rrp-add-fixture',updateTimestamp:stamp},sends=0,reads=0;
 const data=new Map(),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const guard=()=>createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);let payload;
  if(route==='Order/place'){sends++;assert.deepEqual(body,{accountId,contractId,type:2,side:0,size:2,limitPrice:null,stopPrice:null,trailPrice:null,customTag:'rrp-add-fixture'});positions=[{...p,size:5,averagePrice:3780.8}];payload={orderId:83};}
  else if(route==='Order/searchById')payload={order:body.orderId===83?entry:exact.find(o=>o.id===body.orderId)};
  else {if(route==='Position/searchOpen')reads++;payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];}
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now:()=>at,makeTag:()=> 'rrp-add-fixture'};
 const controller=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:controller.signal});
 await first.confirmPracticeCommand(await first.preview({kind:'protectedAdd',positionId:p.id,nativeBracketConfirmed:true,quantity:2}));
 assert.deepEqual(await first.reconcile(),{outcome:null,locked:true});
 controller.abort();
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 orders=resized;exact=resized;
 entry={...entry,fillVolume:1};assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 entry={...entry,fillVolume:2};positions=[{...p,size:5,averagePrice:3783}];assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 positions=[{...p,size:5,averagePrice:3780.8}];orders=[resized[0],{...resized[1],limitPrice:3791}];assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 orders=resized;const before=reads;
 assert.deepEqual(await recovered.reconcile(),{outcome:'protected-increased',locked:false});
 assert.equal(reads-before,2);assert.equal(data.size,0);assert.equal(sends,1);
});

test('multi-contract protected reduction after scale-in accepts changed remaining average only with independent closing trade and intact original exits',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z'),stamp=new Date(at).toISOString();
 const p={...positionRow,type:2,size:5,averagePrice:3805.5},remaining={...p,size:3,averagePrice:3805.7};
 const stop={...orderRow,id:81,type:4,side:0,size:5,status:1,stopPrice:3811.8,limitPrice:null,fillVolume:0,updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3796.9,stopPrice:null};
 const resized=[stop,target].map(o=>({...o,size:3,updateTimestamp:stamp}));
 let positions=[p],orders=[stop,target],exact=[stop,target],sends=0,historyReads=0,tradeMode='missing',changeAfterTrade=false;
 const data=new Map(),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const guard=()=>createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);let payload;
  if(route==='Position/partialCloseContract'){sends++;assert.deepEqual(body,{accountId,contractId,size:2});positions=[remaining];orders=resized;exact=resized;payload={};}
  else if(route==='Order/searchById')payload={order:exact.find(o=>o.id===body.orderId)};
  else if(route==='Trade/search'){
   historyReads++;assert.equal(body.accountId,accountId);
   const fill={id:53,accountId,contractId,orderId:tradeMode==='bracket'?81:88,side:0,size:tradeMode==='wrong-size'?1:2,profitAndLoss:3.5,voided:false,creationTimestamp:stamp};
   payload={trades:tradeMode==='missing'?[]:tradeMode==='concurrent'?[fill,{...fill,id:54,orderId:89,contractId:'CON.F.US.MNQ.Z26'}]:[fill]};
   if(changeAfterTrade)positions=[{...remaining,averagePrice:3805.8}];
  }else payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now:()=>at};
 const controller=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:controller.signal});
 await first.confirmPracticeCommand(await first.preview({kind:'protectedReduce',positionId:p.id,nativeBracketConfirmed:true,quantity:2}));
 assert.deepEqual(await first.reconcile(),{outcome:null,locked:true});assert.equal(first.diagnostic().averagePriceMatches,false);
 controller.abort();
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 for(const mode of ['wrong-size','bracket','concurrent']){tradeMode=mode;assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});}
 tradeMode='valid';orders=[resized[0],{...resized[1],limitPrice:3797}];
 const before=historyReads;assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});assert.equal(historyReads,before);
 orders=resized;changeAfterTrade=true;assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 positions=[remaining];changeAfterTrade=false;
 assert.deepEqual(await recovered.reconcile(),{outcome:'protected-reduced',locked:false});
 assert.equal(sends,1);assert.equal(data.size,0);
});

test('multi-contract protected close sends one close request and verifies both exact cancelled orders and two flat snapshots; orphan or fill stays locked',async()=>{
 const at=Date.parse('2026-12-09T16:00:00Z'),p={...positionRow,type:1,size:3,averagePrice:3780};
 const stop={...orderRow,id:81,type:4,side:1,size:3,status:1,stopPrice:3770,limitPrice:null,fillVolume:0,updateTimestamp:new Date(at-10000).toISOString()};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const action={kind:'protectedClose',positionId:p.id,nativeBracketConfirmed:true};
 let positions=[p],orders=[stop,target],terminal=[stop,target],sends=0,reads=0;
 const data=new Map(),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const guard=()=>createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);let payload;
  if(route==='Position/closeContract'){sends++;assert.deepEqual(body,{accountId,contractId});positions=[];orders=[target];payload={};}
  else if(route==='Order/searchById')payload={order:terminal.find(o=>o.id===body.orderId)};
  else {if(route==='Position/searchOpen')reads++;payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions}}[route];}
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const config={management:true,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,isReady:()=>true,fetcher,now:()=>at};
 const firstController=new AbortController(),first=await createGuardedPracticeEntry({...config,guard:guard(),signal:firstController.signal});
 await first.confirmPracticeCommand(await first.preview(action));
 assert.deepEqual(await first.reconcile(),{outcome:null,locked:true});
 firstController.abort();
 const recovered=await createGuardedPracticeEntry({...config,guard:guard(),signal:new AbortController().signal});
 assert.equal(recovered.recoveryOnly,true);
 orders=[];terminal=[{...stop,status:2,fillVolume:1,updateTimestamp:new Date(at).toISOString()},{...target,status:3,updateTimestamp:new Date(at).toISOString()}];
 assert.deepEqual(await recovered.reconcile(),{outcome:null,locked:true});
 terminal=terminal.map(o=>({...o,status:3,fillVolume:0}));
 const before=reads;
 assert.deepEqual(await recovered.reconcile(),{outcome:'protected-flat-confirmed',locked:false});
 assert.equal(reads-before,2);assert.equal(data.size,0);assert.equal(sends,1);
});



test('Practice quantity ceiling distinguishes supported standard micros from other exact deliveries',()=>{
 const {practiceQuantityCeiling}=require('./projectxPracticeExecution');
 for(const root of ['MGC','MNQ','MES','M2K','MCLE']){
  const id='CON.F.US.'+root+'.G27',state={...context(),contractId:id};
  assert.equal(practiceQuantityCeiling(id),150);
  assert.equal(preparePracticeCommand({...place,type:'market',quantity:150},state).body.size,150);
  assert.throws(()=>preparePracticeCommand({...place,type:'market',quantity:151},state),/Invalid/);
 }
 assert.equal(practiceQuantityCeiling('CON.F.US.SIL.H27'),75);
 for(const root of ['GC','ENQ','EP','MBT','UNKNOWN']){
  const id='CON.F.US.'+root+'.G27',state={...context(),contractId:id};
  assert.equal(practiceQuantityCeiling(id),15);
  assert.equal(preparePracticeCommand({...place,type:'market',quantity:15},state).body.size,15);
  assert.throws(()=>preparePracticeCommand({...place,type:'market',quantity:16},state),/Invalid/);
 }
 assert.equal(practiceQuantityCeiling('MGC'),15);
 const position={...positionRow,type:1,size:149,averagePrice:3780};
 const state={...context(),positions:[position]};
 const add={...place,type:'market',positionId:position.id,quantity:1};
 assert.equal(preparePracticeCommand(add,state).body.size,1);
 assert.throws(()=>preparePracticeCommand({...add,quantity:2},state),/increased/);
 const stop={...orderRow,id:81,type:4,side:1,status:1,size:149,fillVolume:0,stopPrice:3770,limitPrice:null};
 const target={...stop,id:82,type:1,limitPrice:3790,stopPrice:null};
 const protectedState={...state,orders:[stop,target]};
 const native={kind:'protectedAdd',positionId:position.id,nativeBracketConfirmed:true,quantity:1,customTag:'rrp-boundary'};
 assert.equal(preparePracticeCommand(native,protectedState).body.size,1);
 assert.throws(()=>preparePracticeCommand({...native,quantity:2},protectedState),/Protected-increase/);
 assert.equal(preparePracticeCommand({kind:'protectedReduce',positionId:position.id,nativeBracketConfirmed:true,quantity:148},protectedState).body.size,148);
 assert.equal(preparePracticeCommand({kind:'protectedClose',positionId:position.id,nativeBracketConfirmed:true},protectedState).route,'Position/closeContract');
});


test('confirmation timing separates fresh state, local authorization and provider round trip without extra reads or sends',async()=>{
 let clockMs=0,reads=0,auths=0,sends=0;
 const engine=createPracticeExecution({clock:()=>clockMs,read:async()=>{reads++;clockMs+=120;return context();},authorizeMutation:async()=>{auths++;clockMs+=17;return true;},beforeSend:()=>{clockMs+=2;},send:async()=>{sends++;clockMs+=235;return {success:true,errorCode:0,orderId:42};}});
 const ticket=await engine.preview(place);
 const result=await engine.confirmPracticeCommand(ticket);
 assert.deepEqual(result.timings,{stateMs:120,authorizationMs:17,providerMs:235,totalMs:374});
 assert.equal(reads,2);assert.equal(auths,1);assert.equal(sends,1);assert.equal(engine.locked(),true);
});


test('direct confirmation opt-out cannot suppress review of potentially protective cancellation or invalid preview',async()=>{
 const row={...orderRow,fillVolume:0};let state={...context(),orders:[row]},sends=0;
 const engine=createPracticeExecution({read:async()=>state,send:async()=>{sends++;return {success:true,errorCode:0};}});
 const action={kind:'cancel',orderId:row.id};
 let ticket=await engine.preview(action);assert.equal(engine.requiresSafetyConfirmation(ticket),false);
 assert.equal(engine.requiresSafetyConfirmation({...ticket}),true);
 state={...state,positions:[positionRow]};ticket=await engine.preview(action);assert.equal(engine.requiresSafetyConfirmation(ticket),true);
 state={...context(),orders:[{...row,parentOrderId:10}]};ticket=await engine.preview(action);assert.equal(engine.requiresSafetyConfirmation(ticket),true);
 assert.equal(sends,0);
});


test('cancellation preview must be reviewed again if account-wide protective risk changes before submission',async()=>{
 const row={...orderRow,fillVolume:0};let state={...context(),orders:[row]},sends=0;
 const engine=createPracticeExecution({read:async()=>state,send:async()=>{sends++;return {success:true,errorCode:0};}});
 assert.equal(engine.requiresSafetyConfirmation(undefined),true);
 const ticket=await engine.preview({kind:'cancel',orderId:row.id});assert.equal(engine.requiresSafetyConfirmation(ticket),false);
 state={...state,positions:[{...positionRow,contractId:'CON.F.US.MNQ.Z26'}]};
 await assert.rejects(engine.confirmPracticeCommand(ticket),/changed/);assert.equal(sends,0);
});


test('ordinary direct opt-out validates one snapshot and retains authorization, durable mark and acknowledgment interlock',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences');
 const prefs={...defaultConfirmations(),pending:false};
 let ms=0,reads=0,sends=0,marks=0,auths=0;
 const engine=createPracticeExecution({read:async()=>{reads++;ms+=250;return context();},clock:()=>ms,authorizeMutation:async()=>{auths++;ms+=12;return true;},beforeSend:()=>{marks++;ms+=1;},send:async()=>{sends++;ms+=249;assert.equal(marks,1);return {success:true,errorCode:0,orderId:42};}});
 const ack=await engine.submitDirect(place,()=>prefs);
 assert.deepEqual(ack.timings,{stateMs:250,authorizationMs:12,providerMs:249,totalMs:512});
 assert.equal(reads,1);assert.equal(auths,1);assert.equal(sends,1);assert.equal(engine.locked(),true);
 await assert.rejects(engine.submitDirect(place,()=>prefs),/locked/);assert.equal(sends,1);
});
test('direct cancellation with fresh exposure falls back to explicit review; native, changed preference, revoked and expired paths never send',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences');
 const defaults=defaultConfirmations(),prefs={...defaults,pending:false,cancel:false,scale:false,close:false};
 let state={...context(),orders:[{...orderRow,fillVolume:0}],positions:[positionRow]},current=prefs,allow=true,expire=false,change=false,sends=0,marks=0,now=1000;
 const engine=createPracticeExecution({read:async()=>state,now:()=>now,authorizeMutation:async()=>{if(expire)now+=15000;if(change)current=defaults;return allow;},beforeSend:()=>marks++,send:async()=>{sends++;return {success:true,errorCode:0,orderId:42};}});
 const fallback=await engine.submitDirect({kind:'cancel',orderId:orderRow.id},()=>current);
 assert.ok(fallback.reviewTicket);assert.equal(engine.requiresSafetyConfirmation(fallback.reviewTicket),true);
 await assert.rejects(engine.submitDirect({kind:'protectedClose',positionId:positionRow.id,nativeBracketConfirmed:true},()=>current),/unavailable/);
 state=context();allow=false;
 await assert.rejects(engine.submitDirect(place,()=>current),/authorization unavailable/);
 allow=true;expire=true;await assert.rejects(engine.submitDirect(place,()=>current),/expired/);
 expire=false;change=true;await assert.rejects(engine.submitDirect(place,()=>current),/preference changed/);
 await assert.rejects(engine.submitDirect(place,()=>current),/unavailable/);
 assert.equal(sends,0);assert.equal(marks,0);assert.equal(engine.locked(),false);
});
test('guarded direct device submission marks before provider write, locks on ambiguity and does not repeat',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences');
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map();let held=false,reads=0,sends=0,auths=0;
 const guard=createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>{if(held)return fn(null);held=true;try{return await fn({});}finally{held=false;}}},nonce:()=> 'fixture'});
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);
  if(route==='Order/place'){sends++;assert.equal(held,true);assert.equal(guard.owns(),true);assert.equal(body.customTag,'rrp-direct-fixture');throw Error('transport ambiguity');}
  if(route==='Position/searchOpen')reads++;
  const payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:[],totalCount:0},'Position/searchOpen':{positions:[]}}[route];
  if(!payload)throw Error('unexpected route');return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createGuardedPracticeEntry({management:true,guard,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,isReady:()=>true,authorizeMutation:async()=>{auths++;return true;},signal:new AbortController().signal,fetcher,makeTag:()=> 'rrp-direct-fixture'});
 const before=reads,prefs={...defaultConfirmations(),pending:false};
 await assert.rejects(session.submitDirect(place,()=>prefs),/outcome unknown/);
 assert.equal(reads-before,1);assert.equal(sends,1);assert.equal(auths,1);assert.equal(guard.blocked(),true);
 assert.equal(guard.recovery().record.command.body.customTag,'rrp-direct-fixture');
 await assert.rejects(async()=>session.submitDirect(place,()=>prefs),/unavailable/);
 assert.equal(sends,1);
});

test('quantity amendments are limited to a single unchanged unfilled unlinked entry in a flat Practice account',()=>{
 const row={...orderRow,fillVolume:0},ctx={...context(),orders:[row]};
 const action={kind:'modify',orderId:row.id,quantity:3,expectedSize:1,expectedPrice:row.limitPrice};
 assert.deepEqual(preparePracticeCommand(action,ctx),{route:'Order/modify',body:{accountId,orderId:row.id,size:3}});
 assert.deepEqual(preparePracticeCommand({...action,price:3781.2},ctx).body,{accountId,orderId:row.id,size:3,limitPrice:3781.2});
 assert.deepEqual(preparePracticeCommand({kind:'modify',orderId:row.id,price:3781.2},ctx).body,{accountId,orderId:row.id,limitPrice:3781.2});
 const stop={...row,type:4,limitPrice:null,stopPrice:3790};
 assert.deepEqual(preparePracticeCommand({...action,expectedPrice:3790,price:3791}, {...ctx,orders:[stop]}).body,{accountId,orderId:row.id,size:3,stopPrice:3791});
 for(const changes of [{quantity:151},{quantity:0},{quantity:1},{expectedSize:2},{expectedPrice:3780},{quantity:1.5}]){
  assert.throws(()=>preparePracticeCommand({...action,...changes},ctx),/Quantity changes/);
 }
 for(const state of [{...ctx,positions:[positionRow]},{...ctx,orders:[row,{...row,id:99}]},...([{fillVolume:undefined},{parentOrderId:99},{linkedOrderId:99},{status:8}].map(p=>({...ctx,orders:[{...row,...p}]})))]){
  assert.throws(()=>preparePracticeCommand(action,state));
 }
 const {skipPracticeConfirmation,defaultConfirmations}=require('./practiceConfirmationPreferences');
 assert.equal(skipPracticeConfirmation(action,{...defaultConfirmations(),modify:false},false),true);
  assert.equal(skipPracticeConfirmation(action,defaultConfirmations(),false),false);
  assert.equal(skipPracticeConfirmation(action,{...defaultConfirmations(),modify:false},true),false);
});
test('quantity amendment sends once and releases only after matching unfilled size and price in both exact reads',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z'),row={...orderRow,fillVolume:0};
 let state={...context(),orders:[row]},evidence=null,sends=0;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,send:async(route,body)=>{sends++;assert.equal(route,'Order/modify');assert.deepEqual(body,{accountId,orderId:row.id,size:3});return {success:true,errorCode:0};}});
 const action={kind:'modify',orderId:row.id,quantity:3,expectedSize:1,expectedPrice:row.limitPrice};
 let ticket=await engine.preview(action);
 state={...context(),orders:[{...row,size:2}]};
 await assert.rejects(engine.confirmPracticeCommand(ticket));assert.equal(sends,0);
 state={...context(),orders:[row]};ticket=await engine.preview(action);
 await engine.confirmPracticeCommand(ticket);assert.equal(sends,1);
 const updated={...row,size:3,updateTimestamp:new Date(now()).toISOString()};
 evidence=updated;
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[{...updated,limitPrice:3782}]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[{...updated,fillVolume:1}],positions:[positionRow]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[{...updated,linkedOrderId:99}]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[updated]};
 assert.equal((await engine.reconcile({release:true})).outcome,'modified');assert.equal(engine.locked(),false);assert.equal(sends,1);
});
test('ambiguous quantity amendment allows explicit terminal-flat recovery at original or requested size, never resends',async()=>{
 const now=()=>Date.parse('2026-12-09T13:00:00Z'),row={...orderRow,fillVolume:0};
 let state={...context(),orders:[row]},evidence=null,sends=0;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,durable:true,send:async()=>{sends++;throw Error('lost response');}});
 await assert.rejects(engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:row.id,quantity:3,expectedSize:1,expectedPrice:row.limitPrice})),/outcome unknown/);
 state=context();
 evidence={...row,size:2,status:3,updateTimestamp:new Date(now()).toISOString()};
 await assert.rejects(engine.reviewFlatRecovery());
 evidence={...evidence,size:3};await engine.reviewFlatRecovery();await engine.confirmFlatRecovery();
 assert.equal(engine.locked(),false);assert.equal(sends,1);
});

 test('price-only chart amendment checks the displayed original price and size against the fresh provider snapshot',()=>{
  const row={...orderRow,fillVolume:0},ctx={...context(),orders:[row]};
  const action={kind:'modify',orderId:row.id,price:3781.2,expectedPrice:row.limitPrice,expectedSize:row.size};
  assert.deepEqual(preparePracticeCommand(action,ctx).body,{accountId,orderId:row.id,limitPrice:3781.2});
  assert.throws(()=>preparePracticeCommand(action,{...ctx,orders:[{...row,limitPrice:3781.1}]}),/Working order changed/);
  assert.throws(()=>preparePracticeCommand(action,{...ctx,orders:[{...row,size:2}]}),/Working order changed/);
 });

test('quantity opt-out uses the single-snapshot direct path, never resends and retains the exact reconciliation lock',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences');
 const now=()=>Date.parse('2026-12-09T13:00:00Z'),row={...orderRow,fillVolume:0},prefs={...defaultConfirmations(),modify:false};
 let state={...context(),orders:[row]},evidence=null,reads=0,sends=0,marks=0,auths=0;
 const action={kind:'modify',orderId:row.id,quantity:3,expectedSize:row.size,expectedPrice:row.limitPrice};
 const engine=createPracticeExecution({read:async()=>{reads++;return state;},readOrderEvidence:async()=>evidence,now,authorizeMutation:async()=>{auths++;return true;},beforeSend:()=>marks++,send:async(route,body)=>{sends++;assert.equal(route,'Order/modify');assert.deepEqual(body,{accountId,orderId:row.id,size:3});return {success:true,errorCode:0};}});
 await assert.rejects(engine.submitDirect(action,()=>defaultConfirmations()),/unavailable/);
 state={...state,positions:[positionRow]};await assert.rejects(engine.submitDirect(action,()=>prefs),/Quantity changes/);
 state={...context(),orders:[{...row,fillVolume:1}]};await assert.rejects(engine.submitDirect(action,()=>prefs),/partially filled/);
 state={...context(),orders:[{...row,size:2}]};await assert.rejects(engine.submitDirect(action,()=>prefs),/Quantity changes/);
 state={...context(),orders:[{...row,linkedOrderId:99}]};await assert.rejects(engine.submitDirect(action,()=>prefs),/Quantity changes/);
 assert.equal(sends,0);assert.equal(marks,0);assert.equal(auths,0);
 state={...context(),orders:[row]};const before=reads;
 await engine.submitDirect(action,()=>prefs);assert.equal(reads-before,1);assert.equal(auths,1);assert.equal(marks,1);assert.equal(sends,1);assert.equal(engine.locked(),true);
 await assert.rejects(engine.submitDirect(action,()=>prefs),/locked/);
 const updated={...row,size:3,updateTimestamp:new Date(now()).toISOString()};evidence=updated;
 state={...context(),orders:[updated],positions:[positionRow]};
 assert.equal((await engine.reconcile({release:true})).locked,true);
 state={...context(),orders:[updated]};
 assert.equal((await engine.reconcile({release:true})).outcome,'modified');assert.equal(engine.locked(),false);assert.equal(sends,1);
});
test('ordinary quantity direct action cannot send after a preference is re-enabled or authorization fails',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences'),defaults=defaultConfirmations(),prefs={...defaults,modify:false};
 const row={...orderRow,fillVolume:0},action={kind:'modify',orderId:row.id,quantity:3,expectedSize:row.size,expectedPrice:row.limitPrice};
 let current=prefs,allowed=false,change=false,sends=0,marks=0;
 const engine=createPracticeExecution({read:async()=>({...context(),orders:[row]}),authorizeMutation:async()=>{if(change)current=defaults;return allowed;},beforeSend:()=>marks++,send:async()=>{sends++;return {success:true,errorCode:0};}});
 await assert.rejects(engine.submitDirect(action,()=>current),/authorization unavailable/);
 allowed=true;change=true;await assert.rejects(engine.submitDirect(action,()=>current),/preference changed/);
 assert.equal(sends,0);assert.equal(marks,0);assert.equal(engine.locked(),false);
});

test('ordinary acknowledged pending amendments overlap exact evidence and fresh state, saving one read round trip',async()=>{
 const at=Date.parse('2026-12-09T13:00:00Z'),row={...orderRow,fillVolume:0};
 const updated={...row,size:3,updateTimestamp:new Date(at).toISOString()};
 let phase='before',sends=0,calls=[],resolveEvidence,resolveState;
 const engine=createPracticeExecution({now:()=>at,read:async()=>{if(phase==='before')return {...context(),orders:[row]};calls.push('state');return new Promise(r=>{resolveState=r;});},readOrderEvidence:async()=>{calls.push('evidence');return new Promise(r=>{resolveEvidence=r;});},send:async()=>{sends++;return {success:true,errorCode:0};}});
 const action={kind:'modify',orderId:row.id,quantity:3,expectedSize:row.size,expectedPrice:row.limitPrice};
 await engine.confirmPracticeCommand(await engine.preview(action));phase='after';
 const pending=engine.reconcile({release:true});
 await Promise.resolve();await Promise.resolve();
 assert.deepEqual(calls,['evidence','state']);resolveEvidence(updated);
 await Promise.resolve();assert.equal(engine.locked(),true);
 resolveState({...context(),orders:[updated]});
 assert.equal((await pending).outcome,'modified');assert.equal(engine.locked(),false);
 assert.equal(sends,1);assert.equal(calls.length,2);
});
test('overlap falls back to ordered read when pending result disagrees and never sends again',async()=>{
 const at=Date.parse('2026-12-09T13:00:00Z'),row={...orderRow,fillVolume:0},updated={...row,limitPrice:3781.2,updateTimestamp:new Date(at).toISOString()};
 let sent=false,reads=0,sends=0;
 const engine=createPracticeExecution({now:()=>at,read:async()=>{if(!sent)return {...context(),orders:[row]};reads++;return {...context(),orders:[row],positions:[positionRow]};},readOrderEvidence:async()=>updated,send:async()=>{sent=true;sends++;return {success:true,errorCode:0};}});
 await engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:row.id,price:3781.2}));
 assert.equal((await engine.reconcile({release:true})).locked,true);assert.equal(reads,2);assert.equal(sends,1);
});
test('shadow observer is advisory only and cannot change or abort the order',async()=>{
 let observed=0,sends=0;
 const engine=createPracticeExecution({read:async()=>context(),observePreflight:()=>{observed++;throw Error('telemetry');},send:async()=>{sends++;return {success:true,errorCode:0,orderId:42};}});
 await engine.confirmPracticeCommand(await engine.preview(place));assert.equal(observed,1);assert.equal(sends,1);
});

test('parallel verification keeps the lock until both reads settle and preserves the original evidence error',async()=>{
 const at=Date.parse('2026-12-09T13:00:00Z'),row={...orderRow,fillVolume:0};
 let phase='before',resolveState,sends=0;
 const engine=createPracticeExecution({now:()=>at,read:async()=>phase==='before'?{...context(),orders:[row]}:new Promise(r=>{resolveState=r;}),readOrderEvidence:async()=>{throw Error('Practice order evidence unavailable.');},send:async()=>{sends++;return {success:true,errorCode:0};}});
 await engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:row.id,price:3781.2}));phase='after';
 const pending=engine.reconcile({release:true});
 const checked=assert.rejects(pending,/evidence unavailable/);
 await Promise.resolve();await Promise.resolve();
 assert.equal(engine.locked(),true);
 await assert.rejects(engine.reconcile({release:true}),/locked/);
 resolveState({...context(),orders:[row]});
 await checked;
 assert.equal(engine.locked(),true);assert.equal(sends,1);
});

test('opt-in anchored direct send avoids a fresh REST read and still authorizes, marks and verifies',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences');
 let reads=0,sends=0,auths=0,marks=0;
 const c=context(),prefs={...defaultConfirmations(),pending:false};
 const engine=createPracticeExecution({read:async()=>{reads++;return c;},fastPreflight:()=>({context:c,valid:()=>true}),authorizeMutation:async()=>{auths++;return true;},beforeSend:()=>marks++,send:async()=>{sends++;return {success:true,errorCode:0,orderId:42};}});
 const result=await engine.submitDirect(place,()=>prefs);
 assert.equal(result.preflightSource,'websocket-anchored');assert.equal(reads,0);assert.equal(auths,1);assert.equal(marks,1);assert.equal(sends,1);assert.equal(engine.locked(),true);
});
test('stream change during authorization falls back to one direct REST preflight, with only one durable mark and send',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences');
 const prefs={...defaultConfirmations(),pending:false};let valid=true,reads=0,auths=0,marks=0,sends=0;
 const c=context(),engine=createPracticeExecution({read:async()=>{reads++;return c;},fastPreflight:()=>({context:c,valid:()=>valid}),authorizeMutation:async()=>{auths++;valid=false;return true;},beforeSend:()=>marks++,send:async()=>{sends++;return {success:true,errorCode:0,orderId:42};}});
 const result=await engine.submitDirect(place,()=>prefs);
 assert.equal(result.preflightSource,'rest');assert.equal(reads,1);assert.equal(auths,2);assert.equal(marks,1);assert.equal(sends,1);
});

test('guarded browser adapter skips all four preflight calls only after an exact direct anchor; reconciliation refreshes it, stream mismatch falls back',async()=>{
 const {defaultConfirmations}=require('./practiceConfirmationPreferences'),{createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),guard=createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const at=Date.parse('2026-12-09T13:00:00Z'),generation={};
 let enabled=false,order=null,terminal=null,viewOrder=null,sends=0,auths=0;
 const calls=[];
 const view=()=>enabled?{mode:'websocket',userStream:'User WebSocket connected',stale:false,baselineReady:true,unsafe:false,generation,snapshot:{accounts:[account],accountReceivedAt:at,snapshots:[{accountId,receivedAt:at,orderCoverage:'complete',orders:viewOrder?[{...viewOrder,side:'Buy'}]:[],positions:[]}]},diagnostics:{lastRelayAt:at,counts:{account:0},subscribedAccountCount:1,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0}:null;
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],body=JSON.parse(opts.body);calls.push(route);
  let payload={'Auth/loginKey':{token:'fixture-secret'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders:order?[order]:[],totalCount:order?1:0},'Position/searchOpen':{positions:[]}}[route];
  if(route==='Order/place'){assert.equal(guard.owns(),true);sends++;order={...orderRow,size:body.size,limitPrice:body.limitPrice,fillVolume:0,parentOrderId:null,linkedOrderId:null,customTag:body.customTag,updateTimestamp:new Date(at).toISOString()};viewOrder=order;payload={orderId:order.id};}
  if(route==='Order/modify'){assert.equal(guard.owns(),true);sends++;order={...order,...(body.size!==undefined?{size:body.size}:{}),...(body.limitPrice!==undefined?{limitPrice:body.limitPrice}:{})};viewOrder=order;payload={};}
  if(route==='Order/cancel'){assert.equal(guard.owns(),true);sends++;terminal={...order,status:3};order=null;viewOrder=null;payload={};}
  if(route==='Order/searchById')payload={order:order??terminal};
  if(!payload)throw Error('unexpected route '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createGuardedPracticeEntry({management:true,guard,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>{auths++;return true;},getFastView:view,fetcher,now:()=>at,makeTag:()=> 'rrp-fast-fixture'});
 const prefs={...defaultConfirmations(),pending:false,modify:false,cancel:false};
 enabled=true;let start=calls.length;
 const first=await session.submitDirect(place,()=>prefs);
 assert.equal(first.preflightSource,'rest');assert.deepEqual(calls.slice(start),['Account/search','Order/v2/query','Position/searchOpen','Order/place']);
 assert.deepEqual(await session.reconcile(),{outcome:'working',locked:false});
 start=calls.length;
 const modified=await session.submitDirect({kind:'modify',orderId:order.id,quantity:3,expectedSize:order.size,expectedPrice:order.limitPrice},()=>prefs);
 assert.equal(modified.preflightSource,'websocket-anchored');assert.deepEqual(calls.slice(start),['Order/modify']);
 assert.equal(guard.blocked(),true);assert.deepEqual(await session.reconcile(),{outcome:'modified',locked:false});
 start=calls.length;viewOrder={...order,size:4};
 const cancel=await session.submitDirect({kind:'cancel',orderId:order.id,expectedSize:order.size,expectedPrice:order.limitPrice},()=>prefs);
 assert.equal(cancel.preflightSource,'rest');assert.deepEqual(calls.slice(start),['Account/search','Order/v2/query','Position/searchOpen','Order/cancel']);
 assert.deepEqual(await session.reconcile(),{outcome:'cancelled',locked:false});
 assert.equal(sends,3);assert.equal(auths,3);
});

test('native group inspection uses only exact scoped reads, no mutation or interlock release',async()=>{
 const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
 const data=new Map(),guard=createPracticeSubmissionGuard({storage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},locks:{request:async(_n,_o,fn)=>fn({})},nonce:()=> 'fixture'});
 const parent={id:741,accountId,contractId,status:2,type:2,side:0,size:1,fillVolume:1,filledPrice:3780};
 const base={accountId,contractId,status:1,side:1,size:1,fillVolume:0,parentOrderId:741};
 const stop={...base,id:742,type:4,stopPrice:3770,linkedOrderId:743},target={...base,id:743,type:1,limitPrice:3790,linkedOrderId:742};
 const calls=[];let positions=[{id:744,accountId,contractId,type:1,size:1,averagePrice:3780}],orders=[stop,target],scope=true;
 const fetcher=async(url,options)=>{
  const route=url.split('/api/')[1];calls.push(route);
  const body=JSON.parse(options.body);
  const response={'Auth/loginKey':{token:'fixture-secret'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Order/v2/query':{orders,totalCount:orders.length},'Position/searchOpen':{positions},'Order/searchById':{order:body.orderId===parent.id?parent:body.orderId===stop.id?{...stop,status:3}:{...target,status:2,fillVolume:1,filledPrice:3790}}}[route];
  if(!response)throw Error('Unexpected endpoint '+route);
  if(route==='Order/searchById')assert.equal(body.accountId,accountId);
  return {ok:true,json:async()=>({success:true,errorCode:0,...response})};
 };
 const session=await createGuardedPracticeEntry({management:true,guard,username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>false,isReadReady:()=>scope,fetcher});
 const first=await session.inspectProtection({nativeGroups:true});
 assert.equal(first.nativeGroups.status,'complete-one-contract-groups');
 orders=[];positions=[];
 const second=await session.inspectProtection({nativeGroups:true});
 assert.equal(second.nativeGroups.transition.singlePairExitObserved,true);
 assert.equal(calls.filter(x=>x==='Auth/loginKey').length,1);
 assert.equal(calls.filter(x=>x==='Order/searchById').length,3);
 assert.ok(calls.every(x=>['Auth/loginKey','Account/search','Contract/searchById','Order/v2/query','Position/searchOpen','Order/searchById'].includes(x)));
 assert.ok(!JSON.stringify(first).includes('fixture-secret'));
 scope=false;await assert.rejects(session.inspectProtection({nativeGroups:true}),/not ready/);
});


test('native TP preflight reuses exact parent evidence and comparison reads, terminal verification uses complete bulk evidence',async()=>{
 const stamp='2026-12-15T19:00:00.000Z',at=Date.parse(stamp)+10000;
 const parents=[10,20].map(id=>({id,accountId,contractId,type:2,status:2,side:0,size:1,fillVolume:1,filledPrice:3780,creationTimestamp:stamp,updateTimestamp:stamp}));
 const children=parents.flatMap(({id})=>{
  const common={accountId,contractId,parentOrderId:id,status:1,side:1,size:1,fillVolume:0,creationTimestamp:stamp,updateTimestamp:stamp};
  return [{...common,id:id+1,type:4,stopPrice:3770,linkedOrderId:id+2},{...common,id:id+2,type:1,limitPrice:3790,linkedOrderId:id+1}];
 });
 let positions=[{id:77,accountId,contractId,type:1,size:2,averagePrice:3780}],orders=children,history=children,sends=0,changed=false;
 const calls=[],auths=[];
 const fetcher=async(url,options)=>{
  const route=url.split('/api/')[1],body=JSON.parse(options.body);
  calls.push(route==='Order/v2/query'?(body.filter.createdAfter?(body.filter.statuses?'parent-query':'history-query'):'open-query'):route);
  let payload;
  if(route==='Order/v2/query'){
   const rows=body.filter.createdAfter?(body.filter.statuses?parents:history):orders;
   payload={orders:rows,totalCount:rows.length};
  }else if(route==='Order/modify'){
   sends++;assert.deepEqual(body,{accountId,orderId:12,limitPrice:3779.5});
   payload={};
  }else if(route==='Order/searchById')payload={order:[...parents,...history].find(o=>o.id===body.orderId)};
  else payload={'Auth/loginKey':{token:'fixture-token'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:exactContract},'Position/searchOpen':{positions}}[route];
  if(!payload)throw Error('Unexpected endpoint '+route);
  return {ok:true,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>{auths.push(true);return true;},durable:true,includeSuspended:true,fetcher,now:()=>at,getTrailMarketPrice:()=>3780});
 calls.length=0;
 const a={kind:'nativeTargetExit',positionId:77,orderId:12,expectedPrice:3790,price:3779.5,marketPrice:3780,nativeBracketConfirmed:true};
 const ticket=await session.preview(a);
 assert.equal(sends,0);
 assert.equal(calls.filter(r=>r==='parent-query').length,1);
 assert.equal(calls.filter(r=>r==='Account/search').length,1);
 assert.equal(calls.filter(r=>r==='open-query').length,2);
 // Recheck exact parents against the review, then one fresh complete book.
 calls.length=0;await session.confirmPracticeCommand(ticket);
 assert.equal(sends,1);assert.equal(auths.length,1);
 assert.equal(calls.filter(r=>r==='Account/search').length,1);
 assert.equal(calls.filter(r=>r==='open-query').length,1);
 assert.equal(calls.filter(r=>r==='parent-query'||r==='Order/searchById').length,0);
 orders=children.slice(2);positions=[{...positions[0],size:1}];
 history=[{...children[0],status:3,updateTimestamp:new Date(at).toISOString()},{...children[1],status:2,fillVolume:1,limitPrice:3780,filledPrice:3780,updateTimestamp:new Date(at).toISOString()},...orders];
 // A malformed scoped historical response used to produce no actionable
 // route. It must keep the attempt owned until a fresh verification passes.
 const validHistory=history;
 history=[...history,history[0]];
 const {verificationFailure}=require('./practiceQuietVerification');
 await assert.rejects(session.reconcile({release:true}),error=>{
  assert.deepEqual(verificationFailure(error,1),{attempt:1,stage:'order-evidence',route:'Order/v2/query',reason:'scope-or-duplicate'});
  return true;
 });
 assert.equal(session.locked(),true);assert.equal(sends,1);
 history=validHistory;
 calls.length=0;
 const result=await session.reconcile({release:true});
 assert.equal(result.outcome,'native-target-filled');assert.equal(result.locked,false);
 assert.equal(calls.filter(r=>r==='history-query').length,1);assert.equal(calls.filter(r=>r==='Order/searchById').length,0);
 assert.equal(calls.filter(r=>r==='open-query').length,2);
 assert.equal(sends,1);
});


// Actual device adapter, synthetic provider and clock. Expire the initial
// direct anchor before preview; the managed independent baseline stays
// current. Never use real credentials or send to the network.
async function coldFlatNativePreviewFixture({stream=true,changeDuringRead=false}={}){
 let at=Date.parse('2026-12-09T13:00:00Z'),v,auths=0,changed=false;
 const overrides={'Order/v2/query':{orders:[],totalCount:0}};
 const {calls,fetcher}=directFixture(overrides);
 const generation={};
 const setView=()=>{v={mode:'websocket',userStream:'User WebSocket connected',stale:false,managedCurrent:true,baselineReady:true,unsafe:!stream,generation,orderBarrier:0,snapshot:{accounts:[{...account,practiceEligible:true}],accountReceivedAt:at-10,snapshots:[{accountId,receivedAt:at-10,orderCoverage:'complete',orders:[],positions:[]}]},diagnostics:{lastRelayAt:at-10,counts:{account:0,position:0},subscribedAccountCount:1,rejectedOrders:0,rejectedPositions:0,unrecognizedCount:0},orderConflicts:0,positionConflicts:0,orderRejected:0,positionRejected:0};};
 setView();
 const controller=new AbortController();
 const session=await createPracticeDeviceExecution({username:'fixture',apiKey:'fixture-key',accountId,contractId,secure:true,signal:controller.signal,isReady:()=>true,authorizeMutation:async()=>{auths++;return true;},durable:true,includeSuspended:true,fetcher:async(url,options)=>{
  if(changeDuringRead&&changed&&url.endsWith('Order/v2/query')){v={...v,orderBarrier:v.orderBarrier+1};changed=false;}
  return fetcher(url,options);
 },now:()=>at,getFastView:()=>v,getTrailMarketPrice:()=>3780,makeTag:()=> 'rrp-flat-fixture'});
 at+=16001;setView();changed=true;calls.length=0;
 const action={kind:'nativeUnitEntry',side:'buy',type:'market',quantity:1,nativeBracketConfirmed:true,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:100,targetTicks:100}};
 return {session,action,calls,overrides,controller,auths:()=>auths,invalidate:()=>{v={...v,orderBarrier:v.orderBarrier+1};}};
}
test('cold flat native preview uses four direct reads with exact stable stream proof and unchanged confirmation',async()=>{
 const f=await coldFlatNativePreviewFixture();
 try{
  const ticket=await f.session.preview(f.action);
  assert.equal(ticket.nativeUnitEntry,true);
  assert.deepEqual(f.calls.map(x=>x.route).sort(),['Account/search','Order/v2/query','Position/searchOpen'].sort());
  assert.equal(f.auths(),0);
  f.calls.length=0;
  const ack=await f.session.confirmPracticeCommand(ticket);
  assert.equal(ack.acknowledged,true);assert.equal(ack.preflightSource,'websocket-anchored');
  assert.deepEqual(f.calls.map(x=>x.route),['Order/place']);assert.equal(f.auths(),1);assert.equal(f.session.locked(),true);
 }finally{f.controller.abort();}
});
test('native unit limit entry may sit a bounded distance through the market, and no further',async()=>{
 for(const [price,sent] of [[3780.5,true],[3790,true],[3900,false]]){
  const f=await coldFlatNativePreviewFixture();
  try{
   const action={...f.action,type:'limit',price};
   const ticket=await f.session.preview(action);assert.equal(ticket.nativeUnitEntry,true);assert.equal(ticket.body.type,1);
   f.calls.length=0;
   if(sent){const ack=await f.session.confirmPracticeCommand(ticket);assert.equal(ack.acknowledged,true);assert.equal(f.calls.filter(x=>x.route==='Order/place').length,1);}
   else{await assert.rejects(f.session.confirmPracticeCommand(ticket),/Bracket entry price or market changed/);assert.equal(f.calls.filter(x=>x.route==='Order/place').length,0);}
  }finally{f.controller.abort();}
 }
});
test('cold flat native preview keeps both REST comparison reads when stream proof is unavailable or events cross the read',async()=>{
 for(const options of [{stream:false},{changeDuringRead:true}]){
  const f=await coldFlatNativePreviewFixture(options);
  try{
   const ticket=await f.session.preview(f.action);assert.equal(ticket.nativeUnitEntry,true);
   assert.deepEqual(f.calls.map(x=>x.route).sort(),['Account/search','Order/v2/query','Position/searchOpen','Order/v2/query','Position/searchOpen'].sort());
   assert.equal(f.auths(),0);
  }finally{f.controller.abort();}
 }
});
test('cold flat preview proof never authorizes a send after the account book changes',async()=>{
 const f=await coldFlatNativePreviewFixture();
 try{
  const ticket=await f.session.preview(f.action);assert.equal(f.calls.length,3);
  f.invalidate();f.calls.length=0;
  f.overrides['Order/v2/query']={orders:[{...orderRow,fillVolume:0,parentOrderId:null,linkedOrderId:null}],totalCount:1};
  await assert.rejects(f.session.confirmPracticeCommand(ticket));
  assert.equal(f.calls.filter(x=>x.route==='Order/place').length,0);
  assert.equal(f.calls.filter(x=>x.route==='Account/search').length,1);
  assert.equal(f.auths(),0);assert.equal(f.session.locked(),false);
 }finally{f.controller.abort();}
});

test('account read accepts a missing price only on a suspended, parent-linked child',async()=>{
 const parent={...orderRow,id:50,status:1};
 const child=extra=>({...orderRow,id:51,type:4,side:orderRow.side===0?1:0,status:8,parentOrderId:50,stopPrice:null,limitPrice:null,trailPrice:null,...extra});
 const read=async(orders,includeSuspended=true)=>{const {fetcher}=directFixture({'Order/v2/query':{orders,totalCount:orders.length},'Order/searchOpen':{orders}});return readPracticeSnapshot({token:'fixture-secret',accountId,contractId,fetcher,includeSuspended});};
 const ok=await read([parent,child({}),child({id:52,type:1})]);
 assert.equal(ok.orders.length,3);
 await read([parent,child({id:52,type:1,limitPrice:0}),child({})]);
 for(const bad of [[parent,child({status:1})],[parent,child({parentOrderId:null})],[parent,child({stopPrice:-1})],[{...parent,type:4,stopPrice:null}],[{...parent,type:1,limitPrice:null}]])
  await assert.rejects(read(bad),/Practice order state unavailable/);
 // The ordinary working-order read keeps requiring prices.
 await assert.rejects(read([parent,child({status:6})],false),/Practice order state unavailable/);
});

// Incident 2026-12-18: a stop modify the provider explicitly rejected
// (errorCode 3, nothing changed) left a durable unresolved record, which kept
// the shared reservation and blocked the other device.
const rejection={success:false,errorCode:3,providerResult:{kind:'provider-response',httpStatus:200,errorCode:3,success:false,messagePresent:true,messageTags:['price','stop','invalid']}};
const stopRow={id:8,accountId,contractId,type:4,side:1,status:1,size:1,stopPrice:3770,fillVolume:0};
const heldPosition={id:43,accountId,contractId,type:1,size:1,averagePrice:3780.1};
test('explicitly rejected stop modify is verified unchanged and released, never resent',async()=>{
 const now=()=>Date.parse('2026-12-18T17:40:00Z');
 let state={...context(),orders:[stopRow],positions:[heldPosition]},evidence={...stopRow,updateTimestamp:new Date(now()-60000).toISOString()},sends=0,released=0;
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,durable:true,onVerified:()=>{released++;},onAcknowledged:()=>{},send:async()=>{sends++;return rejection;}});
 await assert.rejects(engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:8,price:3771})),/not confirmed/);
 assert.equal(engine.locked(),true);
 // Anything other than the exact unchanged order keeps the lock.
 for(const [s,e] of [[{...state,orders:[{...stopRow,stopPrice:3771}]},{...evidence,stopPrice:3771}],[{...state,orders:[]},{...evidence,status:3}],[{...state,positions:[]},evidence],[{...state,orders:[stopRow,{...stopRow,id:9}]},evidence],[state,{...evidence,size:2}],[state,null]]){
  state=s;evidence=e;assert.equal((await engine.reconcile({release:true})).locked,true);
 }
 state={...context(),orders:[stopRow],positions:[heldPosition]};evidence={...stopRow,updateTimestamp:new Date(now()-60000).toISOString()};
 const result=await engine.reconcile({release:true});
 assert.equal(result.outcome,'modify-rejected-unchanged');assert.equal(result.locked,false);
 assert.equal(sends,1);assert.equal(released,1);
});
test('only an explicit provider rejection of a modify is eligible; transport errors and bare failures stay locked',async()=>{
 const now=()=>Date.parse('2026-12-18T17:40:00Z');
 const state={...context(),orders:[stopRow],positions:[heldPosition]},evidence={...stopRow,updateTimestamp:new Date(now()-60000).toISOString()};
 for(const reply of [{success:false,errorCode:0},{success:true,errorCode:3},{success:false,errorCode:3,providerResult:{kind:'http-error',httpStatus:500,errorCode:3,success:false}}]){
  const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,durable:true,onAcknowledged:()=>{},send:async()=>reply});
  await assert.rejects(engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:8,price:3771})));
  assert.equal((await engine.reconcile({release:true})).locked,true);
 }
 const lost=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,durable:true,onAcknowledged:()=>{},send:async()=>{throw Error('network');}});
 await assert.rejects(lost.confirmPracticeCommand(await lost.preview({kind:'modify',orderId:8,price:3771})),/outcome unknown/);
 assert.equal((await lost.reconcile({release:true})).locked,true);
});
test('a stop modify on the wrong side of the market is refused locally with no request and no lock',async()=>{
 const now=()=>Date.parse('2026-12-18T17:40:00Z');
 for(const [row,price,mark,ok] of [[stopRow,3780,3775,false],[stopRow,3775,3775,false],[stopRow,3771,3775,true],[{...stopRow,side:0,stopPrice:3790},3770,3775,false],[{...stopRow,side:0,stopPrice:3790},3780,3775,true],[stopRow,3780,undefined,true]]){
  let sends=0;
  const state={...context(),orders:[row],positions:[heldPosition]};
  const engine=createPracticeExecution({read:async()=>state,now,durable:true,onAcknowledged:()=>{},getTrailMarketPrice:()=>mark,send:async()=>{sends++;return {success:true,errorCode:0};}});
  const ticket=await engine.preview({kind:'modify',orderId:8,price});
  if(ok){await engine.confirmPracticeCommand(ticket);assert.equal(sends,1);}
  else{await assert.rejects(engine.confirmPracticeCommand(ticket),/wrong side of the market/);assert.equal(sends,0);assert.equal(engine.locked(),false);}
 }
});
test('a refused flat recovery says what is missing, with fixed non-provider wording',async()=>{
 const now=()=>Date.parse('2026-12-18T17:40:00Z');
 let state={...context(),orders:[stopRow],positions:[heldPosition]},evidence={...stopRow,updateTimestamp:new Date(now()-60000).toISOString()};
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,durable:true,onAcknowledged:()=>{},send:async()=>rejection});
 await assert.rejects(engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:8,price:3771})));
 const reason=async()=>{try{await engine.reviewFlatRecovery();}catch(e){return e.flatRecoveryReason;}};
 assert.equal(await reason(),'A position is still open on this contract.');
 state={...context(),orders:[stopRow]};assert.equal(await reason(),'Working orders remain on this contract.');
 state=context();evidence=null;assert.equal(await reason(),'No provider history was found for the original order.');
 evidence={...stopRow,status:1,updateTimestamp:new Date(now()).toISOString()};assert.equal(await reason(),'The original order is not terminal yet.');
 evidence={...stopRow,status:3,updateTimestamp:'not a time'};assert.equal(await reason(),'The original order history has no valid time.');
 evidence={...stopRow,side:0,status:3,updateTimestamp:new Date(now()-60000).toISOString()};assert.equal(await reason(),'The original order does not match the action.');
 // An order that ended before the change was sent is accepted (incident 2026-12-21).
 evidence={...stopRow,status:3,updateTimestamp:new Date(now()-60000).toISOString()};assert.equal(await engine.reviewFlatRecovery(),true);
});
// Incident 2026-12-18/21: the phone's stale view still showed the position
// and its stop. The stop had already filled, so the provider rejected the
// drag (errorCode 3). Neither Verify nor Recover could ever settle it, and
// the phone re-took the shared lock on every attempt.
test('a rejected modify of an order that had already ended is verified and released once the contract is flat',async()=>{
 const now=()=>Date.parse('2026-12-18T17:40:00Z');
 const staleView={...context(),orders:[{...stopRow,size:5}],positions:[{...heldPosition,size:5}]};
 let state=staleView,sends=0,released=0;
 let evidence={...stopRow,size:5,status:2,fillVolume:5,updateTimestamp:new Date(now()-120000).toISOString()};
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,durable:true,onVerified:()=>{released++;},onAcknowledged:()=>{},send:async()=>{sends++;return rejection;}});
 await assert.rejects(engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:8,price:3771})),/not confirmed/);
 assert.equal(engine.locked(),true);
 const flat=context();
 // Anything open on the contract, or evidence that is not exactly the same ended order, keeps the lock.
 for(const [s,e] of [
  [{...flat,positions:[{...heldPosition,size:5}]},evidence],
  [{...flat,orders:[{...stopRow,id:9}]},evidence],
  [flat,{...evidence,status:1}],
  [flat,{...evidence,side:0}],
  [flat,{...evidence,type:1}],
  [flat,{...evidence,id:9}],
  [flat,{...evidence,updateTimestamp:'invalid'}],
  [flat,null]
 ]){state=s;evidence=e;assert.equal((await engine.reconcile({release:true})).locked,true);}
 state=flat;evidence={...stopRow,size:5,status:2,fillVolume:5,updateTimestamp:new Date(now()-120000).toISOString()};
 const result=await engine.reconcile({release:true});
 assert.equal(result.outcome,'modify-rejected-order-ended');assert.equal(result.locked,false);
 assert.equal(sends,1,'nothing is resent');assert.equal(released,1);
});
test('a lost modify reply is never settled by the ended-order rule; only a flat recovery can retire it',async()=>{
 const now=()=>Date.parse('2026-12-18T17:40:00Z');
 let state={...context(),orders:[stopRow],positions:[heldPosition]};
 const evidence={...stopRow,status:2,fillVolume:1,updateTimestamp:new Date(now()-120000).toISOString()};
 const engine=createPracticeExecution({read:async()=>state,readOrderEvidence:async()=>evidence,now,durable:true,onAcknowledged:()=>{},send:async()=>{throw new Error('network');}});
 await assert.rejects(engine.confirmPracticeCommand(await engine.preview({kind:'modify',orderId:8,price:3771})));
 state=context();
 assert.equal((await engine.reconcile({release:true})).locked,true);
 assert.equal(await engine.reviewFlatRecovery(),true);
 assert.equal(await engine.confirmFlatRecovery(),true);
 assert.equal(engine.locked(),false);
});

test('exact contract metadata is reused per transport and token for at most 10 minutes; account and book are always fresh',async()=>{
 const {calls,fetcher}=directFixture();let at=1000;const now=()=>at;
 const read=(token='fixture-secret',f=fetcher)=>readPracticeSnapshot({token,accountId,contractId,fetcher:f,now});
 const count=route=>calls.filter(c=>c.route===route).length;
 await read();await read();
 assert.equal(count('Contract/searchById'),1);assert.equal(count('Account/search'),2);assert.equal(count('Order/searchOpen'),2);assert.equal(count('Position/searchOpen'),2);
 await read('other-token');assert.equal(count('Contract/searchById'),2);
 at+=10*60*1000+1;await read();assert.equal(count('Contract/searchById'),3);
 // A different transport never shares the cache.
 const other=directFixture();await read('fixture-secret',other.fetcher);assert.equal(other.calls.filter(c=>c.route==='Contract/searchById').length,1);
 // An invalid contract response is never cached.
 const bad=directFixture({'Contract/searchById':{contract:{...exactContract,tickSize:0}}});
 await assert.rejects(read('fixture-secret',bad.fetcher));await assert.rejects(read('fixture-secret',bad.fetcher));
 assert.equal(bad.calls.filter(c=>c.route==='Contract/searchById').length,2);
});
