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
// Explicit offline fixtures, never broker state or the local simulator's book.
function createDemoAccountReader(now=Date.now){
 const {createDemoCandles,snapReplayPrice,INSTRUMENT_SPECS}=require('./backtestingReplay');
 const near=(root,ticks)=>{const spec=INSTRUMENT_SPECS[root];return snapReplayPrice(createDemoCandles(root,1440).at(-1).close+ticks*spec.tickSize,spec);};
 const entry=near('MNQ',-8),stop=near('MNQ',-32),goldLimit=near('MGC',20),goldBuy=near('MGC',-20);
 const accounts=[{id:'RR-DEMO-PRACTICE',name:'Demo Practice',balance:50000,canTrade:null},{id:'RR-DEMO-OTHER',name:'Demo sample account',balance:25000,canTrade:null}];
 let changed=false,watcher=null,online=true;
 return {
  list:async()=>accounts.map(a=>({...a})),
  snapshot:async accountId=>{
   if(!accounts.some(a=>a.id===accountId))throw Error('Unknown demo account.');
   return {accountId,receivedAt:now(),positions:accountId===accounts[0].id&&!changed?[{id:'demo-position',contractId:'RR-DEMO:MNQ',side:'Long',size:2,averagePrice:entry}]:[],
    orders:accountId===accounts[0].id?[
     ...(!changed?[{id:'demo-stop',contractId:'RR-DEMO:MNQ',side:'Sell',size:2,type:4,status:1,limitPrice:null,stopPrice:stop,trailPrice:null}]:[]),
     {id:'demo-gold',contractId:'RR-DEMO:MGC',side:changed?'Buy':'Sell',size:1,type:1,status:1,limitPrice:changed?goldBuy:goldLimit,stopPrice:null,trailPrice:null}
    ]:[]};
  },
  watch(accountId,callbacks){
   const current={accountId,...callbacks};watcher=current;callbacks.status(online?'connected':'reconnecting');
   return ()=>{if(watcher===current)watcher=null;};
  },
  simulate(){
   changed=!changed;accounts[0].balance=changed?50125:50000;
   if(online&&watcher?.accountId===accounts[0].id)watcher.changed();
  },
  toggleStream(){
   online=!online;watcher?.status(online?'connected':'reconnecting');
  }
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
  dirty=true;
  if(state.snapshot&&state.sync!=='updating')set({sync:'updating'});
  if(!timer&&!inFlight)schedule();
  else if(timer&&!inFlight){cancelTimer();schedule();}
 }
 async function refresh(){
  if(!reader||inFlight)return;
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
  simulate:()=>reader?.simulate?.(),toggleStream:()=>reader?.toggleStream?.()};
}
module.exports={normalizeAccounts,normalizePositions,normalizeOrders,createAccountReader,createDemoAccountReader,createAccountSelection};
