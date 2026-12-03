// Versioned execution payload for the future multi-market session transaction.
// It is deliberately separate from the v1 single-market checkpoint. The
// paged cursor supplies authoritative marks on restore, never client prices.
const {INSTRUMENT_SPECS,calculateTradePnl,validateReplayQuantity}=require('./backtestingReplay');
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
function validateMarketExecution(checkpoint,trades){
 if(!object(checkpoint)||checkpoint.version!==2||!object(checkpoint.cursor)||checkpoint.cursor.version!==1
  ||!whole(checkpoint.cursor.clock)||!whole(checkpoint.orderSequence)||!Array.isArray(checkpoint.cursor.sources)
  ||!checkpoint.cursor.sources.length||checkpoint.cursor.sources.length>6||!Array.isArray(checkpoint.books)
  ||checkpoint.books.length!==checkpoint.cursor.sources.length||!Array.isArray(trades)||trades.length>20000)fail('Invalid multi-market execution checkpoint.');
 const {cursor,orderSequence:sequence}=checkpoint,ids=new Set(),sources=new Map(),roots=new Set();
 const unique=id=>{if(!idValid(id,sequence)||ids.has(id))fail('Duplicate or invalid execution ID.');ids.add(id);};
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
  if(!object(b)||b.key!==s.key||!Object.hasOwn(b,'position')||!Object.hasOwn(b,'pendingOrder')||Object.keys(b).some(k=>!['key','position','pendingOrder'].includes(k)))fail('Invalid market book.');
  if(b.position!=null){
   unique(b.position.id);reconcile(b.position,s,true,sequence,cursor.clock);
  }
  if(b.pendingOrder!=null){
   const o=b.pendingOrder;
   if(!object(o)||o.marketKey!==s.key||o.instrument!==s.instrument||!side(o.direction)||!qty(o.quantity)
    ||!['limit','stop_market'].includes(o.type)||!price(o.triggerPrice)||!level(o.stopPrice)||!level(o.targetPrice)
    ||(o.positionId??null)!==(b.position?.id??null)||validateReplayQuantity(b.position,o.direction,o.quantity))fail('Invalid working order.');
   unique(o.id);
  }
 });
 let lastReveal=-Infinity;
 for(const t of trades){
  const s=sources.get(t?.marketKey);
  if(!s)fail('Trade source is unavailable.');
  unique(t.id);reconcile(t,s,false,sequence,cursor.clock);
  if(t.revealedAt<lastReveal)fail('Completed trade chronology changed.');
  lastReveal=t.revealedAt;
 }
 return true;
}
function createMarketExecutionCheckpoint(state,cursor){
 if(!state||state.clock!==cursor?.clock||!Array.isArray(state.books)||state.books.length!==cursor.sources.length)fail('Execution clock differs from source cursor.');
 // Never drop a working-order queue into the single-order V2 schema.
 if(state.books.some(b=>Object.hasOwn(b,'pendingOrders')))fail('Multiple working orders require a compatible checkpoint version.');
 for(const [i,b] of state.books.entries()){
  const s=cursor.sources[i];
  if(b.key!==s.key||b.instrument!==s.instrument||b.intervalSeconds!==s.intervalSeconds||b.lastBar?.time!==s.lastTimeRevealed)fail('Execution mark differs from source cursor.');
 }
 const cp={version:2,cursor,orderSequence:state.sequence,books:state.books.map(b=>({key:b.key,position:b.position,pendingOrder:b.pendingOrder}))};
 validateMarketExecution(cp,state.trades);
 return JSON.parse(JSON.stringify(cp));
}
async function restoreMarketExecution(merged,checkpoint,trades){
 validateMarketExecution(checkpoint,trades);
 const {checkpoint:cursor,marks}=await merged.restore(checkpoint.cursor);
 const copied=JSON.parse(JSON.stringify({checkpoint,trades}));
 return {cursor,state:{clock:cursor.clock,sequence:copied.checkpoint.orderSequence,trades:copied.trades,
  books:cursor.sources.map((s,i)=>({key:s.key,instrument:s.instrument,intervalSeconds:s.intervalSeconds,lastBar:marks[i].bar,position:copied.checkpoint.books[i].position,pendingOrder:copied.checkpoint.books[i].pendingOrder}))}};
}
module.exports={createMarketExecutionCheckpoint,validateMarketExecution,restoreMarketExecution};
