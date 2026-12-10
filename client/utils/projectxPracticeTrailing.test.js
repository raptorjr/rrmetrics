const {test}=require('node:test');
const assert=require('node:assert/strict');
const {preparePracticeCommand,createGuardedPracticeEntry,validRecoveryRecord}=require('./projectxPracticeExecution');
const {createPracticeSubmissionGuard}=require('./practiceSubmissionGuard');
const {defaultConfirmations}=require('./practiceConfirmationPreferences');
const accountId=7,contractId='CON.F.US.MGC.G27',id=42;
const account={id:accountId,name:'PRACTICE',simulated:true,canTrade:true,isVisible:true};
const ctx={accountId,contractId,tickSize:.1,activeContract:true,accounts:[account],positions:[],orders:[]};
const entry={kind:'place',type:'trailing',side:'sell',quantity:2,price:3779,marketPrice:3780};
const initial={id,accountId,contractId,type:5,status:1,side:1,size:2,limitPrice:null,stopPrice:null,trailPrice:1.1,fillVolume:0,parentOrderId:null,linkedOrderId:null};
const amend={kind:'modifyTrail',orderId:id,expectedSize:2,expectedTrailDistance:1.1,price:3778,marketPrice:3780};
test('native trailing request never sends a readback distance, generic edit or synthetic position protection',()=>{
 assert.deepEqual(preparePracticeCommand(entry,ctx).body,{accountId,contractId,type:5,side:1,size:2,limitPrice:null,stopPrice:null,trailPrice:3779,customTag:null});
 const c={...ctx,orders:[initial]};
 assert.deepEqual(preparePracticeCommand(amend,c).body,{accountId,orderId:id,trailPrice:3778});
 assert.throws(()=>preparePracticeCommand({...amend,price:1.1},c));
 assert.throws(()=>preparePracticeCommand({...amend,expectedTrailDistance:1},c));
 assert.throws(()=>preparePracticeCommand({kind:'modify',orderId:id,price:3778},c));
 assert.throws(()=>preparePracticeCommand(entry,{...ctx,positions:[{id:1}]}));
 assert.throws(()=>preparePracticeCommand(amend,{...c,orders:[{...initial,parentOrderId:99}]}));
 assert.throws(()=>preparePracticeCommand({...entry,price:3781},ctx));
 assert.deepEqual(preparePracticeCommand({kind:'cancel',orderId:id,expectedSize:2,expectedTrailDistance:1.1},c).body,{accountId,orderId:id});
});
function fixture(){
 let at=Date.parse('2026-12-09T13:00:00Z'),mark=3780,order=null,terminal=null,nonce=0,auths=0,lock=false,wrongDistance=false,lose=false;
 const calls=[],data=new Map();
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const locks={request:async(_n,_o,fn)=>{if(lock)return fn(null);lock=true;try{return await fn({});}finally{lock=false;}}};
 const guard=()=>createPracticeSubmissionGuard({storage,locks,nonce:()=>String(++nonce)});
 const g=guard();
 const terminalize=()=>{at+=100;terminal={...order,status:3,updateTimestamp:new Date(at).toISOString()};order=null;};
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],b=JSON.parse(opts.body);calls.push({route,b});
  let payload={'Auth/loginKey':{token:'fixture'},'Account/search':{accounts:[account]},'Contract/searchById':{contract:{id:contractId,tickSize:.1,activeContract:true}},'Order/v2/query':{orders:order?[order]:[],totalCount:order?1:0},'Position/searchOpen':{positions:[]}}[route];
  if(route==='Order/place'){assert.equal(lock,true);assert.equal(g.blocked(),true);assert.equal(b.type,5);at+=100;order={...initial,customTag:b.customTag,updateTimestamp:new Date(at).toISOString()};payload={orderId:id};}
  if(route==='Order/modify'){assert.equal(lock,true);assert.equal(b.trailPrice,3778);at+=100;order={...order,trailPrice:2,updateTimestamp:new Date(at).toISOString()};payload={};}
  if(route==='Order/cancel'){assert.equal(lock,true);if(lose)throw Error('lost');terminalize();payload={};}
  if(route==='Order/searchById')payload={order:{...(order??terminal),...(wrongDistance?{trailPrice:9.9}:{})}};
  if(!payload)throw Error('unexpected '+route);
  return {ok:true,status:200,json:async()=>({success:true,errorCode:0,...payload})};
 };
 const open=(guard=g)=>createGuardedPracticeEntry({guard,management:true,allowChainedPending:true,username:'fixture',apiKey:'fixture',accountId,contractId,secure:true,signal:new AbortController().signal,isReady:()=>true,authorizeMutation:async()=>{auths++;return true;},getTrailMarketPrice:()=>mark,fetcher,now:()=>at,makeTag:()=> 'rrp-trail-fixture'});
 return {g,guard,open,calls,mark:v=>mark=v,bad:()=>wrongDistance=true,good:()=>wrongDistance=false,lose:()=>lose=true,terminalize,auths:()=>auths,now:()=>at,mutations:()=>calls.filter(x=>['Order/place','Order/modify','Order/cancel'].includes(x.route))};
}
test('native entry, mismatch report, guarded amend and cancellation use exact direct evidence and durable records',async()=>{
 const f=fixture(),s=await f.open(),prefs={...defaultConfirmations(),pending:false,modify:false,cancel:false};
 await assert.rejects(async()=>s.submitDirect(entry,()=>prefs));
 let ticket=await s.preview(entry);
 assert.equal(f.mutations().length,0);
 await s.confirmPracticeCommand(ticket);
 assert.equal(f.g.recovery().record.trailExpectedTicks,10);
 assert.equal(validRecoveryRecord(f.g.recovery().record,accountId,contractId,f.now()),true);
 f.bad();assert.equal((await s.reconcile()).locked,true);f.good();
 assert.deepEqual(await s.reconcile(),{outcome:'working',locked:false});
 assert.deepEqual(s.diagnostic().trailingDistance,{expectedTicks:10,actualTicks:11,differs:true,exceedsLimit:false});
 ticket=await s.preview(amend);await s.confirmPracticeCommand(ticket);
 assert.deepEqual(await s.reconcile(),{outcome:'modified',locked:false});
 assert.equal(s.diagnostic().trailingDistance.actualTicks,20);
 const cancel={kind:'cancel',orderId:id,expectedSize:2,expectedTrailDistance:2};
 await assert.rejects(async()=>s.submitDirect(cancel,()=>prefs));
 ticket=await s.preview(cancel);assert.equal(s.requiresSafetyConfirmation(ticket),true);await s.confirmPracticeCommand(ticket);
 assert.deepEqual(await s.reconcile(),{outcome:'cancelled',locked:false});
 assert.deepEqual(f.mutations().map(x=>x.route),['Order/place','Order/modify','Order/cancel']);assert.equal(f.auths(),3);
});
test('market crosses or price is absent immediately before sending; no durable mark or order',async()=>{
 for(const value of [3778,null,4000]){
  const f=fixture(),s=await f.open(),ticket=await s.preview(entry);
  f.mark(value);await assert.rejects(s.confirmPracticeCommand(ticket),/No order sent/);
  assert.equal(f.g.blocked(),false);assert.equal(f.mutations().length,0);
 }
});
test('ambiguous native cancellation remains recoverable without resending',async()=>{
 const f=fixture(),s=await f.open();
 await s.confirmPracticeCommand(await s.preview(entry));await s.reconcile();
 f.lose();await assert.rejects(s.confirmPracticeCommand(await s.preview({kind:'cancel',orderId:id,expectedSize:2,expectedTrailDistance:1.1})));
 const other=f.guard(),recovered=await f.open(other);assert.equal(recovered.recoveryOnly,true);
 await assert.rejects(recovered.reviewFlatRecovery(),/not verified flat/);
 f.terminalize();assert.equal(await recovered.reviewFlatRecovery(),true);assert.equal(await recovered.confirmFlatRecovery(),true);assert.equal(other.blocked(),false);
 assert.equal(f.mutations().length,2);
});
