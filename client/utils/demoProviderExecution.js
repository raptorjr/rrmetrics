// Offline provider fixture: shared Virtual working-order capacity and fill
// accounting, with transaction-time watermarks rather than replay candles.
// No broker endpoints, credentials, persistent accounts or synthetic gap fills.
const {INSTRUMENT_SPECS,createDemoCandles,snapReplayPrice,applyReplayFill,validateReplayOrderDraft,validateReplayEntry,updateReplayLevels,evaluateEntryOrder}=require('./backtestingReplay');
const {orderIntent,reconcileWorkingOrders,validateQueuedOrderCapacity,applyQueuedFill}=require('./replayOrderQueue');
const {freshTrade,FRESH_MS}=require('./paperExecution');
const {createReplayActionTrace,orderDraftFacts,changeFacts}=require('./replayActionTrace');
const {createDemoTradingPolicy}=require('./demoTradingPolicy');
const ACCOUNT='RR-DEMO-PRACTICE';
const rootOf=id=>typeof id==='string'&&id.startsWith('RR-DEMO:')?id.slice(8):'';
const own=(o,k)=>Object.hasOwn(o,k);
function createDemoProviderExecution(now=Date.now,onChanged=()=>{},symbols=['MNQ','MGC','ES']){
 const books=new Map(),ticks=new Map(),trace=createReplayActionTrace({clock:now});
 let sequence=0,online=true,seedBalance=50000;
 const specFor=id=>{const root=rootOf(id);if(!own(INSTRUMENT_SPECS,root))throw Error('Unknown Demo contract.');return INSTRUMENT_SPECS[root];};
 const get=id=>books.get(id)??{contractId:id,spec:specFor(id),position:null,pendingOrders:[],trades:[],pausedReason:'',protectiveAfter:0,protectiveReceivedAfter:0};
 const near=(id,n)=>{const spec=specFor(id);return snapReplayPrice(createDemoCandles(rootOf(id),1440).at(-1).close+n*spec.tickSize,spec);};
 const set=(id,book)=>books.set(id,book);
 const policy=createDemoTradingPolicy({now,books:()=>[...books.values()],startingBalance:()=>seedBalance,cancelEntries:()=>{let changed=false;for(const [id,b] of books){const kept=b.pendingOrders.filter(o=>o.intent!=='entry');if(kept.length!==b.pendingOrders.length){set(id,{...b,pendingOrders:kept});changed=true;trace.record('demo.riskCancelledEntries',{contract:rootOf(id),count:b.pendingOrders.length-kept.length});}}return changed;}});
 const after=(t,source,received)=>t.ms>=source&&t.receivedAt>received;
 const stamp=(order,t,at)=>({...order,afterMs:t?.ms??at,afterReceivedAt:at});
 function seed(changed=false){
  books.clear();seedBalance=changed?50125:50000;
  const mnq='RR-DEMO:MNQ',mgc='RR-DEMO:MGC',entry=near(mnq,-8),at=now();
  if(!changed&&symbols.includes('MNQ')){
   const b=get(mnq),p=applyReplayFill(null,{id:'demo-p-'+(++sequence),direction:'long',quantity:2,stopPrice:near(mnq,-32),targetPrice:null},entry,Math.floor(at/1000),b.spec,'Demo sample').position;
   set(mnq,{...b,position:p,protectiveAfter:ticks.get(mnq)?.ms??at,protectiveReceivedAfter:at});
  }
  if(symbols.includes('MGC')){const b=get(mgc);
  set(mgc,{...b,pendingOrders:[stamp({id:'demo-o-'+(++sequence),direction:changed?'long':'short',type:'limit',quantity:1,triggerPrice:near(mgc,changed?-20:20),positionId:null,intent:'entry',stopPrice:null,targetPrice:null},ticks.get(mgc),at)]});}
  policy.reset();
  trace.record('demo.seed',{changed});
 }
 seed();
 function view(accountId){
  const positions=[],orders=[],trades=[],suspended={};
  if(accountId===ACCOUNT)for(const [contractId,b] of books){
   const p=b.position;
   if(b.pausedReason)suspended[contractId]=b.pausedReason;
   if(p){
    positions.push({id:p.id,contractId,side:p.direction==='long'?'Long':'Short',size:p.quantity,averagePrice:p.entryPrice,realizedPnl:p.realizedPnl??0,fills:p.fills.map(f=>({...f})),demoProtection:{stopLoss:p.stopPrice??null,takeProfit:p.targetPrice??null},pausedReason:b.pausedReason});
    for(const [field,type,suffix] of [['stopPrice',4,'stop'],['targetPrice',1,'target']])if(p[field]!=null)orders.push({id:p.id+':'+suffix,contractId,side:p.direction==='long'?'Sell':'Buy',size:p.quantity,type,status:1,limitPrice:type===1?p[field]:null,stopPrice:type===4?p[field]:null,trailPrice:null,demoProtection:true});
   }
   for(const o of b.pendingOrders)orders.push({id:o.id,contractId,side:o.direction==='long'?'Buy':'Sell',size:o.quantity,type:o.type==='market'?2:o.type==='limit'?1:4,status:1,limitPrice:o.type==='limit'?o.triggerPrice:null,stopPrice:o.type==='stop_market'?o.triggerPrice:null,trailPrice:null,intent:o.intent,positionId:o.positionId});
   trades.push(...b.trades);
  }
  return {accountId,positions,orders,trades:trades.slice().sort((a,b)=>a.exitTime-b.exitTime),suspended,...(accountId===ACCOUNT?{policy:policy.view()}:{}),receivedAt:now()};
 }
 const balance=()=>seedBalance+[...books.values()].reduce((sum,b)=>sum+b.trades.reduce((v,t)=>v+t.pnl,0)+(b.position?.realizedPnl??0),0);
 function fill(b,order,t,reason){
  const {afterMs,afterReceivedAt,...fillOrder}=order;
  const result=applyQueuedFill(b.position,fillOrder,t.price,t.ms/1000,b.spec,reason);
  const remaining=b.pendingOrders.filter(o=>o.id!==order.id);
  if(result.error){trace.record('demo.fillRejected',{contract:b.contractId,orderId:order.id,error:result.error});return {...b,pendingOrders:remaining};}
  const reconciled=result.trade?{kept:[],cancelled:remaining}:reconcileWorkingOrders(result.position,remaining);
  const trade=result.trade?{...result.trade,marketKey:b.contractId,instrument:rootOf(b.contractId)}:null;
  trace.record('demo.fill',{contract:b.contractId,orderId:order.id,quantity:order.quantity,price:t.price,reason,remaining:result.position?.quantity??0,closedPnl:trade?.pnl??null,cancelled:reconciled.cancelled.map(o=>o.id)});
  return {...b,position:result.position,pendingOrders:reconciled.kept,trades:trade?[...b.trades,trade]:b.trades,protectiveAfter:t.ms,protectiveReceivedAfter:t.receivedAt};
 }
 function trade(t){
  if(!t||!own(INSTRUMENT_SPECS,rootOf(t.contractId)))return;
  const id=t.contractId,previous=ticks.get(id),at=now();
  if(!freshTrade(t,at)||previous&&t.ms<previous.ms)return;
  ticks.set(id,t);
  const riskChanged=policy.sync();
  const original=books.get(id);if(!original){if(riskChanged)onChanged();return;}
  let b=original;
  if(previous&&(at-previous.receivedAt>=FRESH_MS||at<previous.receivedAt)&&(b.position||b.pendingOrders.length)&&!b.pausedReason){
   b={...b,pausedReason:'No fresh market transactions during the interruption.'};
   trace.record('demo.suspended',{contract:id});
  }
  if(!b.pausedReason){
   const p=b.position;
   if(p&&after(t,b.protectiveAfter,b.protectiveReceivedAfter)){
    const long=p.direction==='long',stop=p.stopPrice!=null&&(long?t.price<=p.stopPrice:t.price>=p.stopPrice),target=p.targetPrice!=null&&(long?t.price>=p.targetPrice:t.price<=p.targetPrice);
    if(stop||target){b=fill(b,{direction:long?'short':'long',quantity:p.quantity},t,stop?'Stop loss':'Take profit');set(id,b);policy.sync(true);b=books.get(id);}
   }
   for(const intent of ['reduce','entry'])for(const orderId of b.pendingOrders.filter(o=>o.intent===intent).map(o=>o.id)){
    const o=b.pendingOrders.find(o=>o.id===orderId);
    if(!o||!after(t,o.afterMs,o.afterReceivedAt))continue;
    const hit=o.type==='market'?{reason:!b.position?'Market entry':o.intent==='reduce'?'Scale out':'Scale in'}:evaluateEntryOrder(o,{open:t.price,high:t.price,low:t.price,close:t.price});
    if(hit){b=fill(b,o,t,hit.reason);set(id,b);policy.sync(true);b=books.get(id);}
   }
  }
  if(b!==original)set(id,b);
  if(b!==original||riskChanged)onChanged();
 }
 function mutate(accountId,contractId,action){
  const fail=error=>{trace.record('demo.rejected',{contract:rootOf(contractId),kind:action?.kind,error});return {error};};
  if(accountId!==ACCOUNT||!online)return fail('Demo Practice account is not connected.');
  if(action.kind==='resetFlat'){books.clear();seedBalance=50000;policy.reset();trace.record('demo.resetFlat',{});onChanged();return {ok:true};}
  if(action.kind==='policy'){const result=policy.action(action.action);if(result.ok){trace.record('demo.policy',{kind:action.action.kind});onChanged();}return result;}
  if(!symbols.includes(rootOf(contractId)))return fail('Market is not subscribed.');
  if(policy.sync())onChanged();
  let b;try{b=get(contractId);}catch(e){return fail(e.message);}
  const tick=ticks.get(contractId),at=now(),p=b.position,o=b.pendingOrders.find(o=>o.id===action.id);
  if(action.kind==='cancel'){
   if(!o)return fail('Order changed.');
   b={...b,pendingOrders:b.pendingOrders.filter(v=>v.id!==o.id)};
  }else if(!freshTrade(tick,at))return fail('Fresh Demo market transactions required.');
  else if(action.kind==='resume'){
   b={...b,pausedReason:'',protectiveAfter:tick.ms,protectiveReceivedAfter:at,pendingOrders:b.pendingOrders.map(o=>stamp(o,tick,at))};
  }else if(b.pausedReason)return fail('Resume the suspended Demo market first.');
  else switch(action.kind){
   case 'place':
   case 'close':{
    if(action.kind==='close'&&(!p||p.id!==action.id))return fail('Position changed.');
    const draft=action.kind==='close'?{type:'market',direction:p.direction==='long'?'short':'long',quantity:p.quantity}:action.draft;
    if(!['long','short'].includes(draft?.direction)||!['market','limit','stop_market'].includes(draft?.type))return fail('Unsupported order.');
    if(b.pendingOrders.some(o=>o.type==='market'))return fail('Market execution is already awaiting the next transaction.');
    const {triggerPrice,error}=validateReplayOrderDraft(p,draft.direction,draft.quantity,draft.type,draft.price,tick.price,b.spec);
    if(error)return fail(error);
    const capacity=validateQueuedOrderCapacity(b,draft.direction,draft.type,draft.quantity);if(capacity)return fail(capacity);
    const orderId='demo-o-'+(sequence+1),prepared=policy.prepare(p,draft,orderId,action.confirmation);if(prepared.error)return fail(prepared.error);
    sequence++;
    const order=stamp({id:orderId,direction:draft.direction,type:draft.type,quantity:draft.quantity,triggerPrice,positionId:p?.id??null,intent:orderIntent(p,draft.direction),stopPrice:null,targetPrice:null,...(prepared.evidence?{strategyEvidence:prepared.evidence}:{})},tick,at);
    policy.accepted(prepared);
    b={...b,pendingOrders:order.type==='market'?[order,...b.pendingOrders]:[...b.pendingOrders,order]};
    break;
   }
   case 'move':{
    if(!o||o.type==='market')return fail('Order changed or is not movable.');
    const price=snapReplayPrice(action.price,b.spec),error=validateReplayEntry(o.direction,o.type,price,tick.price);
    if(error)return fail(error);
    b={...b,pendingOrders:b.pendingOrders.map(v=>v.id===o.id?stamp({...v,triggerPrice:price},tick,at):v)};
    break;
   }
   case 'levels':{
    if(!p||p.id!==action.id)return fail('Position changed.');
    const r=updateReplayLevels(p,action.changes,tick.price,b.spec);if(r.error)return fail(r.error);
    b={...b,position:r.position,protectiveAfter:tick.ms,protectiveReceivedAfter:at};
    break;
   }
   default:return fail('Unsupported Demo action.');
  }
  set(contractId,b);
  trace.record('demo.acknowledged',{contract:rootOf(contractId),kind:action.kind,id:action.id??null,draft:orderDraftFacts(action.draft),changes:changeFacts(action.changes),price:action.price??null,positionQty:b.position?.quantity??0,working:b.pendingOrders.map(o=>({id:o.id,type:o.type,quantity:o.quantity,price:o.triggerPrice}))});
  onChanged();return {ok:true};
 }
 return {view,balance,trade,mutate,seed,setOnline(value){online=value;},report:()=>trace.report({mode:'offline-demo-provider'})};
}
module.exports={createDemoProviderExecution,ACCOUNT};
