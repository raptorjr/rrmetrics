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
function createAccountReader({read,now=Date.now}){
 let accounts=new Map(),sequence=0;
 return {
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
 const accounts=[{id:'RR-DEMO-PRACTICE',name:'Demo Practice',balance:50000,canTrade:null},{id:'RR-DEMO-OTHER',name:'Demo sample account',balance:25000,canTrade:null}];
 return {
  list:async()=>accounts.map(a=>({...a})),
  snapshot:async accountId=>{
   if(!accounts.some(a=>a.id===accountId))throw Error('Unknown demo account.');
   return {accountId,receivedAt:now(),positions:accountId===accounts[0].id?[{id:'demo-position',contractId:'RR-DEMO:MNQ',side:'Long',size:2,averagePrice:20000}]:[],
    orders:accountId===accounts[0].id?[{id:'demo-order',contractId:'RR-DEMO:MNQ',side:'Sell',size:2,type:4,status:1,limitPrice:null,stopPrice:19990,trailPrice:null}]:[]};
  }
 };
}
// UI state transitions are generation-scoped; switching selection or
// disconnecting invalidates an outstanding response before it can appear.
function createAccountSelection(onChange){
 let generation=0,request=0,reader=null;
 let state={accounts:[],selected:'',snapshot:null,loading:false,error:'',group:''};
 const set=patch=>{state={...state,...patch};onChange(state);};
 const clear=()=>{generation++;request++;reader=null;set({accounts:[],selected:'',snapshot:null,loading:false,error:'',group:''});};
 async function refresh(){
  if(!reader)return;
  const g=generation,r=++request,source=reader,selected=state.selected;
  set({loading:true,error:'',snapshot:null});
  try{
   const accounts=await source.list();
   if(g!==generation||r!==request)return;
   const account=accounts.find(a=>String(a.id)===selected);
   set({accounts,selected:account?selected:'',snapshot:null});
   if(account){
    const snapshot=await source.snapshot(account.id);
    if(g===generation&&r===request)set({snapshot});
   }
  }catch{if(g===generation&&r===request)set({error:'Could not read account state. Refresh to retry.',snapshot:null});}
  finally{if(g===generation&&r===request)set({loading:false});}
 }
 async function select(value){
  if(!reader)return;
  const account=state.accounts.find(a=>String(a.id)===value);
  const g=generation,r=++request,source=reader;
  set({selected:account?value:'',snapshot:null,loading:!!account,error:''});
  if(!account)return;
  try{
   const snapshot=await source.snapshot(account.id);
   if(g===generation&&r===request)set({snapshot});
  }catch{if(g===generation&&r===request)set({error:'Could not read account state. Refresh to retry.'});}
  finally{if(g===generation&&r===request)set({loading:false});}
 }
 return {clear,refresh,select,attach(source,group){clear();reader=source;set({group});return refresh();}};
}
module.exports={normalizeAccounts,normalizePositions,normalizeOrders,createAccountReader,createDemoAccountReader,createAccountSelection};
