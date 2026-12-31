// Versioned execution payload for the future multi-market session transaction.
// It is deliberately separate from the v1 single-market checkpoint. The
// paged cursor supplies authoritative marks on restore, never client prices.
const {INSTRUMENT_SPECS,calculateTradePnl,validateReplayQuantity}=require('./backtestingReplay');
const {MAX_WORKING_ORDERS,orderIntent,workingOrders,reconcileWorkingOrders}=require('./replayOrderQueue');
const {validatePositionBracket}=require('./replayDynamicBrackets');
const {MLL_EXIT}=require('./propCombineRules');
// Forced exits at an account failure: cash exhausted, or a prop Combine's MLL.
const LIQUIDATION=['Account capital exhausted',MLL_EXIT];
const {validExits}=require('./replayOrderExits');
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const price=x=>Number.isFinite(x)&&x>0;
const level=x=>x==null||price(x);
const qty=x=>whole(x)&&x>0&&x<=100;
const side=x=>x==='long'||x==='short';
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-6;
const cents=x=>Math.round(x*100);
const fail=message=>{throw Error(message);};
const idValid=(id,seq)=>typeof id==='string'&&/^replay-[1-9]\d*$/.test(id)&&whole(Number(id.slice(7)))&&Number(id.slice(7))<=seq;
function reconcile(t,source,open,sequence,clock){
 if(!object(t)||!idValid(t.id,sequence)||!side(t.direction)||t.marketKey!==source.key||t.instrument!==source.instrument
  ||!Array.isArray(t.fills)||!t.fills.length||t.fills.length>20000||!level(t.stopPrice)||!level(t.targetPrice))fail('Invalid market execution record.');
 const spec=INSTRUMENT_SPECS[source.instrument];
 let quantity=0,average=0,realized=0,entries=0,entryValue=0,exitValue=0,previous=-Infinity;
 for(const f of t.fills){
  if(!object(f)||!qty(f.quantity)||!price(f.price)||!whole(f.time)||f.time<previous||f.time<source.firstTime||f.time>source.lastTimeRevealed
   ||f.time+source.intervalSeconds>clock||!side(f.direction))fail('Invalid or unrevealed execution fill.');
  previous=f.time;
  if(f.kind==='entry'&&f.direction===t.direction){
   if(quantity+f.quantity>100||(!quantity&&entries))fail('Invalid reopened position history.');
   average=(average*quantity+f.price*f.quantity)/(quantity+f.quantity);
   quantity+=f.quantity;entries+=f.quantity;entryValue+=f.price*f.quantity;
  }else if(f.kind==='exit'&&f.direction!==t.direction&&f.quantity<=quantity){
   realized+=calculateTradePnl({direction:t.direction,entryPrice:average,quantity:f.quantity},f.price,spec.pointValue);
   quantity-=f.quantity;exitValue+=f.price*f.quantity;
  }else fail('Invalid fill sequence.');
 }
 if(!entries||t.entryTime!==t.fills[0].time)fail('Invalid entry evidence.');
 if(open){
  if(!qty(quantity)||t.quantity!==quantity||!near(t.entryPrice,average)||!near(t.realizedPnl,realized))fail('Open position does not reconcile with its fills.');
 }else{
  if(quantity!==0||t.quantity!==entries||!near(t.entryPrice,entryValue/entries)||!near(t.exitPrice,exitValue/entries)
   ||!Number.isFinite(t.pnl)||cents(t.pnl)!==cents(realized)||t.exitTime!==previous||!whole(t.revealedAt)||t.revealedAt!==t.exitTime+source.intervalSeconds
   ||t.revealedAt>clock||(t.rMultiple!=null&&!Number.isFinite(t.rMultiple)))fail('Completed trade does not reconcile with its fills.');
 }
}
// An entry placed while flat that now waits against the open position.
const against=(b,o)=>o.intent==='entry'&&o.positionId===null&&!!b.position&&b.position.direction!==o.direction;
function validateMarketExecution(checkpoint,trades){
 if(!object(checkpoint)||![2,3].includes(checkpoint.version)||!object(checkpoint.cursor)||checkpoint.cursor.version!==1
  ||!whole(checkpoint.cursor.clock)||!whole(checkpoint.orderSequence)||!Array.isArray(checkpoint.cursor.sources)
  ||!checkpoint.cursor.sources.length||checkpoint.cursor.sources.length>6||!Array.isArray(checkpoint.books)
  ||checkpoint.books.length!==checkpoint.cursor.sources.length||!Array.isArray(trades)||trades.length>20000)fail('Invalid multi-market execution checkpoint.');
 const failure=checkpoint.capitalFailureClock;
 if(failure!=null&&(!whole(failure)||failure<=0||failure>checkpoint.cursor.clock))fail('Invalid account failure clock.');
 const queued=checkpoint.version===3;
 const {cursor,orderSequence:sequence}=checkpoint,ids=new Set(),sources=new Map(),roots=new Set();
 const unique=id=>{if(!idValid(id,sequence)||ids.has(id))fail('Duplicate or invalid execution ID.');ids.add(id);};
 // A V3 fill may retain an unannotated legacy prefix. The transition
 // validator requires identity on new submitted fills. Known IDs, including
 // any legacy strategy order IDs, cannot be reused anywhere in the account.
 const execution=(t,s,open)=>{
  unique(t.id);reconcile(t,s,open,sequence,cursor.clock);
  if(failure!=null&&t.fills.some(f=>f.kind==='entry'&&f.time+s.intervalSeconds>failure))fail('New exposure after account failure.');
  if(failure!=null&&t.fills.some(f=>f.time+s.intervalSeconds>failure&&(f.kind!=='exit'||!LIQUIDATION.includes(f.reason))))fail('Only forced liquidation is permitted after account failure.');
  if(LIQUIDATION.includes(t.reason)&&(failure==null||t.revealedAt<failure||t.fills.at(-1)?.reason!==t.reason))fail('Invalid capital liquidation evidence.');
  if(queued)for(const [i,f] of t.fills.entries()){
   const id=f.orderId??f.strategyEvidence?.orderId;
   if(f.orderId!=null&&f.strategyEvidence!=null&&f.orderId!==f.strategyEvidence.orderId)fail('Execution order evidence differs from its fill.');
   if(id==null)continue;
   if(!idValid(id,sequence)||(i===0&&id!==t.id))fail('Invalid fill order identity.');
   if(i!==0)unique(id);
  }
 };
 for(const s of cursor.sources){
  if(!object(s)||typeof s.key!=='string'||!s.key||s.key.length>200||sources.has(s.key)||roots.has(s.instrument)||!Object.hasOwn(INSTRUMENT_SPECS,s.instrument)
   ||!whole(s.intervalSeconds)||!s.intervalSeconds||typeof s.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(s.fingerprint)
   ||!whole(s.barCount)||s.barCount<2||!whole(s.nextIndex)||s.nextIndex<1||s.nextIndex>s.barCount||!whole(s.firstTime)||!whole(s.lastTime)||s.firstTime>=s.lastTime
   ||!whole(s.lastTimeRevealed)||s.lastTimeRevealed<s.firstTime||s.lastTimeRevealed>s.lastTime||s.lastTimeRevealed+s.intervalSeconds>cursor.clock
   ||(s.nextIndex===1&&s.lastTimeRevealed!==s.firstTime)||(s.nextIndex===s.barCount&&s.lastTimeRevealed!==s.lastTime))fail('Invalid checkpoint source.');
  sources.set(s.key,s);roots.add(s.instrument);
 }
 if(Math.max(...cursor.sources.map(s=>s.lastTimeRevealed+s.intervalSeconds))!==cursor.clock
 ||cursor.clock>Math.min(...cursor.sources.map(s=>s.lastTime+s.intervalSeconds)))fail('Invalid checkpoint reveal clock.');
 checkpoint.books.forEach((b,i)=>{
  const s=cursor.sources[i];
  const field=queued?'pendingOrders':'pendingOrder';
  if(!object(b)||b.key!==s.key||!Object.hasOwn(b,'position')||!Object.hasOwn(b,field)||Object.keys(b).some(k=>!['key','position',field].includes(k)))fail('Invalid market book.');
  if(b.position!=null){
   execution(b.position,s,true);
   if(Object.hasOwn(b.position,'dynamicBracket')){
    if(!queued)fail('Dynamic brackets require a V3 checkpoint.');
    validatePositionBracket(b.position,INSTRUMENT_SPECS[s.instrument]);
   }
  }
  if(failure!=null&&(workingOrders(b).length||(b.position&&s.lastTimeRevealed+s.intervalSeconds>=failure)))fail('Account failure requires cancellation and liquidation at the first available mark.');
  if(queued&&(!Array.isArray(b.pendingOrders)||b.pendingOrders.length>MAX_WORKING_ORDERS))fail('Invalid working order queue.');
  if(!queued&&b.pendingOrder!=null&&!object(b.pendingOrder))fail('Invalid working order.');
  let previousOrder=0;
  for(const o of workingOrders(b)){
   if(!object(o)||o.marketKey!==s.key||o.instrument!==s.instrument||!side(o.direction)||!qty(o.quantity)
    ||!['limit','stop_market'].includes(o.type)||!price(o.triggerPrice)||!level(o.stopPrice)||!level(o.targetPrice)
    ||!(against(b,o)&&queued)&&validateReplayQuantity(b.position,o.direction,o.quantity))fail('Invalid working order.');
   unique(o.id);
   if(queued){
    const orderNumber=Number(o.id.slice(7));
    if(orderNumber<=previousOrder||!['entry','reduce'].includes(o.intent)||!Object.hasOwn(o,'positionId')||
     (o.positionId!==null&&o.positionId!==b.position?.id)||!against(b,o)&&o.intent!==orderIntent(b.position,o.direction))fail('Invalid working order queue identity or intent.');
    previousOrder=orderNumber;
    if(Object.hasOwn(o,'exits')&&(o.intent!=='entry'||!validExits(o.exits)))fail('Invalid planned SL or TP.');
   }else if((o.positionId??null)!==(b.position?.id??null))fail('Invalid working order.');
  }
  if(queued&&reconcileWorkingOrders(b.position,b.pendingOrders,{opposite:true}).cancelled.length)fail('Working orders exceed available position capacity.');
 });
 let lastReveal=-Infinity;
 for(const t of trades){
  const s=sources.get(t?.marketKey);
  if(!s)fail('Trade source is unavailable.');
  execution(t,s,false);
  if(t.revealedAt<lastReveal)fail('Completed trade chronology changed.');
  lastReveal=t.revealedAt;
 }
 return true;
}
function createMarketExecutionCheckpoint(state,cursor){
 if(!state||state.clock!==cursor?.clock||!Array.isArray(state.books)||state.books.length!==cursor.sources.length)fail('Execution clock differs from source cursor.');
 const queued=state.books.some(b=>Object.hasOwn(b,'pendingOrders'));
 if(queued&&!state.books.every(b=>Array.isArray(b.pendingOrders)&&!Object.hasOwn(b,'pendingOrder')))fail('Mixed working-order book formats.');
 for(const [i,b] of state.books.entries()){
  const s=cursor.sources[i];
  if(b.key!==s.key||b.instrument!==s.instrument||b.intervalSeconds!==s.intervalSeconds||b.lastBar?.time!==s.lastTimeRevealed)fail('Execution mark differs from source cursor.');
 }
 const cp={version:queued?3:2,cursor,orderSequence:state.sequence,...(state.capitalFailureClock!=null?{capitalFailureClock:state.capitalFailureClock}:{}),books:state.books.map(b=>({key:b.key,position:b.position,...(queued?{pendingOrders:b.pendingOrders}:{pendingOrder:b.pendingOrder})}))};
 validateMarketExecution(cp,state.trades);
 return JSON.parse(JSON.stringify(cp));
}
async function restoreMarketExecution(merged,checkpoint,trades){
 validateMarketExecution(checkpoint,trades);
 const {checkpoint:cursor,marks}=await merged.restore(checkpoint.cursor);
 const copied=JSON.parse(JSON.stringify({checkpoint,trades}));
 return {cursor,state:{clock:cursor.clock,sequence:copied.checkpoint.orderSequence,...(checkpoint.capitalFailureClock!=null?{capitalFailureClock:checkpoint.capitalFailureClock}:{}),trades:copied.trades,
  books:cursor.sources.map((s,i)=>({key:s.key,instrument:s.instrument,intervalSeconds:s.intervalSeconds,lastBar:marks[i].bar,position:copied.checkpoint.books[i].position,...(checkpoint.version===3?{pendingOrders:copied.checkpoint.books[i].pendingOrders}:{pendingOrder:copied.checkpoint.books[i].pendingOrder})}))}};
}
// Upgrade only the representation, not the execution history or order IDs.
 // Legacy fills remain byte-for-byte unchanged. Never convert V1 or downgrade.
function upgradeMarketExecutionCheckpoint(checkpoint,trades){
 validateMarketExecution(checkpoint,trades);
 if(checkpoint.version===3)return JSON.parse(JSON.stringify(checkpoint));
 const upgraded={...checkpoint,version:3,books:checkpoint.books.map(b=>({key:b.key,position:b.position,pendingOrders:b.pendingOrder?[{...b.pendingOrder,positionId:b.pendingOrder.positionId??null,intent:orderIntent(b.position,b.pendingOrder.direction)}]:[]}))};
 validateMarketExecution(upgraded,trades);
 return JSON.parse(JSON.stringify(upgraded));
}
module.exports={createMarketExecutionCheckpoint,validateMarketExecution,restoreMarketExecution,upgradeMarketExecutionCheckpoint};
