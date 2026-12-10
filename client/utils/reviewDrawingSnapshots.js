// Original fill-time observations, separate from editable review drawings.
// A missing snapshot is not an empty chart. Never use the final saved layout.
const {reviewChartObservation}=require('./reviewChartObservation');
const MAX_SNAPSHOT=32768,MAX_QUEUE=260000,MAX_COUNT=128;
const snapshotKey=value=>value.kind==='submission'?JSON.stringify(['submission',value.orderId]):JSON.stringify([value.tradeId,value.fillIndex]);
function createDrawingSnapshotQueue(){
 const pending=new Map();let size=0,omitted=0;
 const add=(identity,capture)=>{
  if(typeof capture!=='function'||!identity.marketKey)return;
  const key=snapshotKey(identity);if(pending.has(key))return;
  try{
   const observed=reviewChartObservation(capture(identity.marketKey));if(!observed)return;
   let json=JSON.stringify({...identity,...observed});
   // A complex indicator configuration must not discard valid drawings.
   if(json.length>MAX_SNAPSHOT&&observed.chartSetup)json=JSON.stringify({...identity,drawings:observed.drawings});
   if(json.length>MAX_SNAPSHOT||size+json.length>MAX_QUEUE||pending.size>=MAX_COUNT){omitted++;return;}
   pending.set(key,{value:JSON.parse(json),size:json.length});size+=json.length;
  }catch{omitted++;}
 };
 const queue={
  collectSubmission(orderId,marketKey,time,capture){
   if(typeof orderId==='string'&&Number.isSafeInteger(time))add({kind:'submission',orderId,marketKey,time},capture);
  },
  collect(before,after,capture,fallbackMarket){
   if(typeof capture!=='function')return;
   const counts=new Map(before.map(t=>[t.id,t.fills.length]));
   for(const trade of after){
    const marketKey=trade.marketKey??fallbackMarket;
    if(!marketKey||typeof trade.id!=='string')continue;
    for(let i=counts.get(trade.id)??0;i<trade.fills.length;i++){
     const fill=trade.fills[i];add({tradeId:trade.id,fillIndex:i,marketKey,time:fill.time},capture);
    }
   }
  },
  collectTransition(before,after,capture){
   const prior=before.books.flatMap(b=>b.position?[b.position]:[]),next=after.books.flatMap(b=>b.position?[b.position]:[]);
   if(before.trades.length===after.trades.length&&prior.length===next.length&&prior.every(p=>next.some(n=>n.id===p.id&&n.fills.length===p.fills.length)))return;
   queue.collect(prior,[...after.trades.slice(before.trades.length),...next],capture);
  },
  batch:()=>[...pending.values()].map(x=>x.value),
  get omitted(){return omitted;},
  acknowledge(batch){for(const value of batch){const key=snapshotKey(value),entry=pending.get(key);if(entry?.value===value){size-=entry.size;pending.delete(key);}}},
  clear(){pending.clear();size=0;omitted=0;}
 };
 return queue;
}
function selectReviewDrawingSnapshot(snapshots,trade,decision,selectedTime){
 if(!Array.isArray(snapshots))return null;
 const belongs=s=>s.tradeId===trade.id&&(!trade.marketKey||s.marketKey===trade.marketKey)&&s.time<=selectedTime;
 if(decision.stage==='entry'&&!decision.isExecution&&decision.hasSubmission){
  const original=snapshots.find(s=>belongs(s)&&s.kind==='submission'&&s.fillIndex===decision.fillIndex&&s.time===decision.time);
  if(original)return original;
 }
 const matching=snapshots.filter(s=>s.kind!=='submission'&&belongs(s)&&trade.fills[s.fillIndex]?.time===s.time);
 if(Number.isInteger(decision.fillIndex))return matching.find(s=>s.fillIndex===decision.fillIndex)??null;
 if(decision.stage==='full')return matching.find(s=>s.fillIndex===trade.fills.length-1)??null;
 // At an equal timestamp do not reveal reductions or additions that might
 // have occurred after the selected management instant.
 if(decision.stage==='management')return matching.filter(s=>s.time<selectedTime||trade.fills[s.fillIndex]?.kind==='entry'&&s.fillIndex===0).sort((a,b)=>b.fillIndex-a.fillIndex)[0]??null;
 return null;
}
module.exports={createDrawingSnapshotQueue,selectReviewDrawingSnapshot,MAX_SNAPSHOT,MAX_QUEUE};
