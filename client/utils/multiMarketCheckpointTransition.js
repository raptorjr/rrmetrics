// Guard a normal autosave against replacing already committed execution evidence.
// This is a prerequisite for the server transaction, not authorization to save:
// ownership, revision, source availability, session bounds, risk, strategy,
// final settlement and restart still belong to that transaction.
const {validateMarketExecution}=require('./multiMarketCheckpoint');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=message=>{throw Error(message);};
const sequenceOf=id=>Number(id.slice(7));
const immutableSourceFields=['key','instrument','intervalSeconds','fingerprint','barCount','firstTime','lastTime'];
const immutableOrderFields=['marketKey','instrument','direction','type','quantity','positionId','strategyEvidence'];

function validateMarketExecutionTransition(prior,priorTrades,next,nextTrades){
 validateMarketExecution(next,nextTrades);
 if(prior===null){
  if(!Array.isArray(priorTrades)||priorTrades.length)fail('Existing execution history requires its saved checkpoint.');
  return true;
 }
 // No implicit migration from a single-market or unknown checkpoint.
 validateMarketExecution(prior,priorTrades);
 if(next.orderSequence<prior.orderSequence||next.cursor.clock<prior.cursor.clock)fail('Execution progress cannot rewind during autosave.');
 if(next.cursor.sources.length!==prior.cursor.sources.length)fail('Saved market sources changed.');
 for(const [i,s] of next.cursor.sources.entries()){
  const old=prior.cursor.sources[i];
  if(immutableSourceFields.some(key=>s[key]!==old[key]))fail('Saved market source identity changed.');
  if(s.nextIndex<old.nextIndex||s.lastTimeRevealed<old.lastTimeRevealed||
   ((s.nextIndex===old.nextIndex)!==(s.lastTimeRevealed===old.lastTimeRevealed)))fail('Saved market cursor cannot rewind or change its boundary.');
 }
 if(nextTrades.length<priorTrades.length||priorTrades.some((trade,i)=>!same(trade,nextTrades[i])))fail('Saved completed trade history cannot change.');
 const newTrades=nextTrades.slice(priorTrades.length);
 const oldPositions=new Map(),oldOrders=new Map(),sources=new Map(prior.cursor.sources.map(s=>[s.key,s]));
 for(const book of prior.books){
  if(book.position)oldPositions.set(book.position.id,book.position);
  if(book.pendingOrder)oldOrders.set(book.pendingOrder.id,book.pendingOrder);
 }
 const continued=new Set();
 const checkFills=(execution,start)=>{
  const source=sources.get(execution.marketKey);
  for(const fill of execution.fills.slice(start)){
   if(fill.time<source.lastTimeRevealed||fill.time+source.intervalSeconds<prior.cursor.clock)fail('New execution fill predates the saved replay boundary.');
  }
 };
 const checkExecution=execution=>{
  const old=oldPositions.get(execution.id);
  if(old){
   if(old.marketKey!==execution.marketKey||old.instrument!==execution.instrument||old.direction!==execution.direction||
    old.entryTime!==execution.entryTime||execution.fills.length<old.fills.length||
    old.fills.some((fill,i)=>!same(fill,execution.fills[i])))fail('Saved open position fill history cannot change.');
   checkFills(execution,old.fills.length);
   continued.add(old.id);
   return;
  }
  // An existing flat-book pending entry can become a position or a complete
  // round trip before the next save, retaining its original execution ID.
  const order=oldOrders.get(execution.id);
  if(order){
   const first=execution.fills[0],source=sources.get(order.marketKey);
   if(order.positionId!=null||order.marketKey!==execution.marketKey||order.instrument!==execution.instrument||
    order.direction!==execution.direction||order.quantity!==first.quantity||
    !same(order.strategyEvidence,first.strategyEvidence)||first.time<=source.lastTimeRevealed)fail('Saved pending entry identity changed.');
  }else if(sequenceOf(execution.id)<=prior.orderSequence)fail('Previously allocated execution ID cannot be reused.');
  checkFills(execution,0);
 };
 for(const trade of newTrades)checkExecution(trade);
 for(const book of next.books){
  if(book.position)checkExecution(book.position);
  const order=book.pendingOrder;
  if(!order)continue;
  const previous=oldOrders.get(order.id);
  if(previous){
   if(immutableOrderFields.some(key=>!same(previous[key],order[key])))fail('Saved working order identity changed.');
  }else if(sequenceOf(order.id)<=prior.orderSequence)fail('Previously allocated order ID cannot be reused.');
 }
 if([...oldPositions.keys()].some(id=>!continued.has(id)))fail('Saved open position cannot disappear without a completed trade.');
 return true;
}
module.exports={validateMarketExecutionTransition};
