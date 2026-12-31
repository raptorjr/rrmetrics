// Guard a normal autosave against replacing already committed execution evidence.
// This is a prerequisite for the server transaction, not authorization to save:
// ownership, revision, source availability, session bounds, risk, strategy,
// final settlement and restart still belong to that transaction.
const {validateMarketExecution,upgradeMarketExecutionCheckpoint}=require('./multiMarketCheckpoint');
const {workingOrders}=require('./replayOrderQueue');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=message=>{throw Error(message);};
const sequenceOf=id=>Number(id.slice(7));
const immutableSourceFields=['key','instrument','intervalSeconds','fingerprint','barCount','firstTime','lastTime'];
const immutableOrderFields=['marketKey','instrument','direction','type','quantity','positionId','strategyEvidence'];
const {PROP_EXITS}=require('./propCombineRules');
const systemExit=f=>f.kind==='exit'&&typeof f.reason==='string'&&([...PROP_EXITS,'Manual close','End of period','Account capital exhausted','Take profit','Stop loss','Stop loss (both levels touched; conservative stop-first assumption)'].includes(f.reason));
function validateNewQueuedFill(f,execution,prior,oldOrders){
 if(f.orderId==null){if(!systemExit(f)||f.strategyEvidence!=null||execution.fills.at(-1)!==f||execution.exitTime!==f.time||execution.reason!==f.reason)fail('New submitted fill requires its exact order ID.');return;}
 const previous=oldOrders.get(f.orderId);
 if(previous){
  const source=prior.cursor.sources.find(s=>s.key===previous.marketKey);
  if(previous.marketKey!==execution.marketKey||previous.instrument!==execution.instrument||previous.direction!==f.direction||previous.quantity!==f.quantity||previous.intent!==(f.kind==='entry'?'entry':'reduce')||
   (previous.positionId!=null&&previous.positionId!==execution.id)||!same(previous.strategyEvidence,f.strategyEvidence)||f.time<=source.lastTimeRevealed)fail('Saved pending fill identity changed.');
 }else if(prior&&sequenceOf(f.orderId)<=prior.orderSequence)fail('Previously allocated fill order ID cannot be reused.');
}

function validateMarketExecutionTransition(prior,priorTrades,next,nextTrades){
 validateMarketExecution(next,nextTrades);
 if(prior===null){
  if(!Array.isArray(priorTrades)||priorTrades.length)fail('Existing execution history requires its saved checkpoint.');
  if(next.version===3)for(const execution of [...nextTrades,...next.books.flatMap(b=>b.position?[b.position]:[])])for(const f of execution.fills)validateNewQueuedFill(f,execution,null,new Map());
  return true;
 }
 // No implicit migration from a single-market or unknown checkpoint.
 validateMarketExecution(prior,priorTrades);
 if(prior.version===3&&next.version!==3)fail('Working-order checkpoint cannot downgrade.');
 const queued=next.version===3;
 if(queued&&prior.version===2)prior=upgradeMarketExecutionCheckpoint(prior,priorTrades);
 if(prior.capitalFailureClock!=null&&(next.capitalFailureClock!==prior.capitalFailureClock||next.orderSequence!==prior.orderSequence))fail('Account failure cannot be reversed.');
 if(prior.capitalFailureClock==null&&next.capitalFailureClock!=null&&next.capitalFailureClock<prior.cursor.clock)fail('Account failure predates the saved boundary.');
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
  for(const order of workingOrders(book))oldOrders.set(order.id,order);
 }
 const continued=new Set();
 const checkFills=(execution,start)=>{
  const source=sources.get(execution.marketKey);
  for(const fill of execution.fills.slice(start)){
   if(fill.time<source.lastTimeRevealed||fill.time+source.intervalSeconds<prior.cursor.clock)fail('New execution fill predates the saved replay boundary.');
   if(prior.capitalFailureClock!=null&&fill.kind==='entry')fail('Account failure prohibits new exposure.');
   if(queued)validateNewQueuedFill(fill,execution,prior,oldOrders);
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
  for(const order of workingOrders(book)){
   const previous=oldOrders.get(order.id);
   if(previous){
    // A waiting entry dropped across the market changes type, not identity.
    const fields=queued?[...immutableOrderFields.filter(f=>f!=='type'||order.intent!=='entry'),'intent','stopPrice','targetPrice']:immutableOrderFields;
    if(fields.some(key=>!same(previous[key],order[key])))fail('Saved working order identity changed.');
   }else if(sequenceOf(order.id)<=prior.orderSequence)fail('Previously allocated order ID cannot be reused.');
  }
 }
 if([...oldPositions.keys()].some(id=>!continued.has(id)))fail('Saved open position cannot disappear without a completed trade.');
 return true;
}
// Separate, explicitly requested navigation transaction. Ordinary autosaves
// remain forward-only. No representation downgrade or market substitution.
const hasEvidence=(checkpoint,trades)=>trades.length>0||checkpoint.books.some(b=>b.position||workingOrders(b).length)||
 (checkpoint.riskEvents??[]).length>0||(checkpoint.managementObservations??[]).length>0;
function validateMarketNavigation(prior,priorTrades,next,nextTrades,action){
 if(!prior||!['seek','restart'].includes(action))fail('Navigation requires an existing checkpoint.');
 validateMarketExecution(prior,priorTrades);validateMarketExecution(next,nextTrades);
 if(prior.capitalFailureClock!=null||next.capitalFailureClock!=null)fail('A failed account cannot seek or restart.');
 if(prior.version===3&&next.version!==3)fail('Working-order checkpoint cannot downgrade.');
 if(prior.orderSequence!==next.orderSequence||prior.cursor.sources.length!==next.cursor.sources.length||
  next.cursor.sources.some((s,i)=>immutableSourceFields.some(key=>s[key]!==prior.cursor.sources[i][key])))fail('Saved market identity or order sequence changed.');
 const first=Math.max(...next.cursor.sources.map(s=>s.firstTime+s.intervalSeconds));
 const end=Math.min(...next.cursor.sources.map(s=>s.lastTime+s.intervalSeconds));
 if(prior.cursor.clock>=end||next.cursor.clock<first||hasEvidence(next,nextTrades))fail('Navigation requires an uncompleted, empty destination.');
 const selection=c=>c.strategyChecklist?{strategyId:c.strategyChecklist.strategyId,version:c.strategyChecklist.version,policy:c.strategyChecklist.policy??'fixed'}:null;
 if(!same(selection(prior),selection(next)))fail('Navigation cannot change the selected strategy.');
 if(action==='seek'){
  if(hasEvidence(prior,priorTrades)||!same(prior.strategyChecklist??null,next.strategyChecklist??null))fail('Cannot seek after execution or risk evidence.');
 }else if(next.cursor.clock!==first||(next.strategyChecklist?.answers??[]).length)fail('Restart must return to the first common frame and clear draft answers.');
 return true;
}
module.exports={validateMarketExecutionTransition,validateMarketNavigation};
