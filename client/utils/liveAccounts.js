// Read-only provider account model. Never infer Practice eligibility from a
// display name or from the generic canTrade capability.
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const contract=v=>typeof v==='string'&&v.length>0&&v.length<=128;
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=200;
function normalizeAccounts(rows){
 if(!Array.isArray(rows))throw Error('Invalid account list.');
 const seen=new Set(),out=[];
 for(const a of rows){
  if(!a||!id(a.id)||!text(a.name)||typeof a.isVisible!=='boolean'||typeof a.canTrade!=='boolean'||!finite(a.balance)||seen.has(a.id))throw Error('Invalid account list.');
  seen.add(a.id);
  if(a.isVisible)out.push({id:a.id,name:a.name,balance:a.balance,canTrade:a.canTrade});
 }
 return out;
}
function scopedRows(rows,accountId,normalize){
 if(!Array.isArray(rows))throw Error('Invalid account snapshot.');
 const seen=new Set();
 return rows.map(row=>{
  if(!row||row.accountId!==accountId||!id(row.id)||seen.has(row.id)||!contract(row.contractId)||!id(row.size))throw Error('Invalid account snapshot.');
  seen.add(row.id);
  return normalize(row);
 });
}
function normalizePositions(rows,accountId){
 return scopedRows(rows,accountId,p=>{
  if(![1,2].includes(p.type)||!finite(p.averagePrice))throw Error('Invalid position snapshot.');
  return {id:p.id,contractId:p.contractId,side:p.type===1?'Long':'Short',size:p.size,averagePrice:p.averagePrice};
 });
}
function normalizeOrders(rows,accountId){
 return scopedRows(rows,accountId,o=>{
  if(!Number.isSafeInteger(o.type)||![0,1].includes(o.side)||!Number.isSafeInteger(o.status))throw Error('Invalid order snapshot.');
  for(const field of ['limitPrice','stopPrice','trailPrice'])if(o[field]!=null&&!finite(o[field]))throw Error('Invalid order snapshot.');
  return {id:o.id,contractId:o.contractId,side:o.side===0?'Buy':'Sell',size:o.size,type:o.type,status:o.status,limitPrice:o.limitPrice??null,stopPrice:o.stopPrice??null,trailPrice:o.trailPrice??null};
 });
}
function createAccountReader({read,watch,now=Date.now}){
 let accounts=new Map(),sequence=0;
 return {
  ...(watch?{watch:(accountId,callbacks)=>{if(!accounts.has(accountId))throw Error('Select an available account first.');return watch(accountId,callbacks);}}:{}),
  async list(){
   const request=++sequence,body=await read('Account/search',{onlyActiveAccounts:true});
   const list=normalizeAccounts(body.accounts);
   if(request===sequence)accounts=new Map(list.map(a=>[a.id,a]));
   return list;
  },
  async snapshot(accountId){
   if(!accounts.has(accountId))throw Error('Select an available account first.');
   const [positions,orders]=await Promise.all([read('Position/searchOpen',{accountId}),read('Order/searchOpen',{accountId})]);
   return {accountId,positions:normalizePositions(positions.positions,accountId),orders:normalizeOrders(orders.orders,accountId),receivedAt:now()};
  }
 };
}
// Offline Demo owns the same account snapshots and emits invalidations.
function createDemoAccountReader(now=Date.now,symbols){
 const {createDemoProviderExecution,ACCOUNT}=require('./demoProviderExecution');
 const accounts=[{id:ACCOUNT,name:'Demo Practice',balance:50000,canTrade:null},{id:'RR-DEMO-OTHER',name:'Demo sample account',balance:25000,canTrade:null}];
 let changed=false,watcher=null,online=true;
 const notify=()=>{if(online&&watcher?.accountId===ACCOUNT)watcher.changed();};
 const engine=createDemoProviderExecution(now,notify,symbols);
 const list=()=>accounts.map(a=>({...a,balance:a.id===ACCOUNT?engine.balance():a.balance}));
 return {
  // In-process authoritative snapshot; no REST throttle or transitional lock.
  readCurrent:selected=>({accounts:list(),snapshot:accounts.some(a=>a.id===selected)?engine.view(selected):null}),
  report:engine.report,
  list:async()=>list(),
  snapshot:async accountId=>{
   if(!accounts.some(a=>a.id===accountId))throw Error('Unknown demo account.');
   return engine.view(accountId);
  },
  watch(accountId,callbacks){
   const current={accountId,...callbacks};watcher=current;callbacks.status(online?'connected':'reconnecting');
   return ()=>{if(watcher===current)watcher=null;};
  },
  simulate(){changed=!changed;engine.seed(changed);notify();},
  toggleStream(){online=!online;engine.setOnline(online);watcher?.status(online?'connected':'reconnecting');},
  trade:engine.trade,
  mutate:engine.mutate
 };
}
// Each selection owns a subscription, a bounded reconciliation scheduler and
// a generation. Events invalidate snapshots rather than merging unverified
// order/position deltas. REST remains the authoritative source.
function createAccountSelection(onChange,{now=Date.now,minInterval=3000,pollInterval=20000,retryInterval=20000}={}){
 let generation=0,request=0,reader=null,stopWatch=null,timer=null,inFlight=false,dirty=false,lastStart=-Infinity,nextAllowed=-Infinity;
 let state={accounts:[],selected:'',snapshot:null,loading:false,error:'',group:'',stream:'idle',sync:'idle',listAt:null};
 const set=patch=>{state={...state,...patch};onChange(state);};
 const cancelTimer=()=>{clearTimeout(timer);timer=null;};
 const stop=()=>{cancelTimer();stopWatch?.();stopWatch=null;inFlight=false;dirty=false;lastStart=-Infinity;nextAllowed=-Infinity;};
 const clear=()=>{generation++;request++;stop();reader=null;set({accounts:[],selected:'',snapshot:null,loading:false,error:'',group:'',stream:'idle',sync:'idle',listAt:null});};
 function schedule(delay=0){
  if(!reader?.watch||!state.selected||inFlight)return;
  cancelTimer();
  const g=generation,r=request;
  const wait=Math.max(delay,0,lastStart+minInterval-now(),nextAllowed-now());
  timer=setTimeout(()=>{timer=null;if(g===generation&&r===request)void refresh();},wait);
  timer.unref?.();
 }
 function invalidate(){
  if(reader?.readCurrent){void refresh();return;}
  dirty=true;
  if(state.snapshot&&state.sync!=='updating')set({sync:'updating'});
  if(!timer&&!inFlight)schedule();
  else if(timer&&!inFlight){cancelTimer();schedule();}
 }
 async function refresh(){
  if(!reader||inFlight)return;
  if(reader.readCurrent){
   cancelTimer();
   const {accounts,snapshot}=reader.readCurrent(state.selected);
   set({accounts,snapshot,selected:snapshot?state.selected:'',listAt:now(),loading:false,error:'',sync:snapshot?'current':'idle'});
   return;
  }
  cancelTimer();
  const g=generation,r=++request,source=reader,selected=state.selected;
  inFlight=true;dirty=false;lastStart=now();
  set({loading:true,error:'',sync:'updating'});
  let failed=false;
  try{
   const accounts=await source.list();
   if(g!==generation||r!==request)return;
   const account=accounts.find(a=>String(a.id)===selected);
   if(account){
    const snapshot=await source.snapshot(account.id);
    if(g===generation&&r===request)set({accounts,listAt:now(),snapshot,sync:dirty?'updating':'current'});
   }else{
    stopWatch?.();stopWatch=null;
    set({accounts,listAt:now(),selected:'',snapshot:null,stream:'idle',sync:'idle'});
   }
  }catch{
   failed=true;
   if(g===generation&&r===request)set({error:'Could not read account state. Retrying if connected.',snapshot:null,sync:'stale'});
  }finally{
   if(g===generation&&r===request){
    inFlight=false;
    if(failed)nextAllowed=now()+retryInterval;
    set({loading:false});
    schedule(failed?retryInterval:dirty?0:pollInterval);
   }
  }
 }
 async function select(value){
  if(!reader)return;
  const account=state.accounts.find(a=>String(a.id)===value);
  const g=++generation;request++;stop();
  set({selected:account?value:'',snapshot:null,loading:!!account,error:'',stream:account&&reader.watch?'connecting':'idle',sync:account?'updating':'idle'});
  if(!account)return;
  if(reader.watch){
   try{
    stopWatch=reader.watch(account.id,{changed:()=>{if(g===generation)invalidate();},status:stream=>{
     if(g!==generation)return;
     const previous=state.stream;set({stream});
     if(stream==='connected'&&previous!=='connected')invalidate();
     else if(stream==='reconnecting'&&state.snapshot)set({sync:'updating'});
    }});
   }catch{set({stream:'reconnecting'});}
  }
  await refresh();
 }
 return {clear,refresh,select,attach(source,group){clear();reader=source;set({group});return refresh();},
  simulate:()=>reader?.simulate?.(),toggleStream:()=>reader?.toggleStream?.(),
  trade:tick=>reader?.trade?.(tick),report:()=>reader?.report?.(),
  mutate:(accountId,contractId,action)=>{
   if(!reader?.mutate||state.selected!==accountId||state.snapshot?.accountId!==accountId||state.stream!=='connected'||state.sync!=='current'||inFlight)return {error:'Account changed or is synchronizing. Retry.'};
   const result=reader.mutate(accountId,contractId,action);
   if(result.ok&&!reader.readCurrent)void refresh();
   return result;
  }};
}
module.exports={normalizeAccounts,normalizePositions,normalizeOrders,createAccountReader,createDemoAccountReader,createAccountSelection};
