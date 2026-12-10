// Browser-local rolling interaction diagnostics, not telemetry. All callers
// supply explicit, small simulated-trading facts, never whole events/models.
const LIMIT=300,MAX_CHARS=100000,MAX_ENTRY=4096;
function createReplayActionTrace({clock=()=>performance.now(),limit=LIMIT,maxChars=MAX_CHARS}={}){
 const started=clock(),entries=[];let sequence=0,chars=0,dropped=0;
 function record(event,details={}){
  // Diagnostics must never alter trading behavior, even on a bad payload.
  try{
   const entry={seq:++sequence,ms:Math.round(clock()-started),event,details};
   let line=JSON.stringify(entry);
   if(line.length>MAX_ENTRY)line=JSON.stringify({...entry,details:{truncated:true}});
   if(line.length>maxChars){dropped++;return;}
   entries.push(line);chars+=line.length;
   while(entries.length>limit||chars>maxChars){chars-=entries.shift().length;dropped++;}
  }catch{dropped++;}
 }
 function report(snapshot={}){
  return {version:1,kind:'RR replay chart actions',retained:entries.length,dropped,elapsedMs:Math.round(clock()-started),snapshot,events:entries.map(s=>JSON.parse(s))};
 }
 return {record,report};
}
// Only whitelisted primitive fields are collected, preserving absent vs null
// vs explicitly undefined fields in native SL/TP and order payloads.
function pick(value,fields){
 const out={};
 for(const key of fields)if(value&&Object.hasOwn(value,key)){
  const v=value[key];
  out[key]=v===undefined?'[undefined]':v===null||typeof v==='boolean'||typeof v==='number'?v:typeof v==='string'?v.slice(0,200):'[non-primitive]';
 }
 return out;
}
const orderFacts=o=>o?pick(o,['id','type','direction','quantity','triggerPrice','positionId','intent','stopPrice','targetPrice']):null;
const positionFacts=p=>p?{...pick(p,['id','direction','quantity','entryPrice','stopPrice','targetPrice','realizedPnl']),fillCount:p.fills?.length??0,lastFill:pick(p.fills?.at(-1),['kind','direction','quantity','price','time','orderId'])}:null;
const {workingOrders}=require('./replayOrderQueue');
function bookFacts(book){
 if(!book)return null;
 const orders=workingOrders(book);
 return {key:book.key,instrument:book.instrument,intervalSeconds:book.intervalSeconds,lastBarTime:book.lastBar?.time,currentPrice:book.lastBar?.close,position:positionFacts(book.position),orderCount:orders.length,orders:orders.slice(0,16).map(orderFacts),omittedOrders:Math.max(0,orders.length-16)};
}
function orderDraftFacts(draft){return pick(draft,['type','direction','quantity','price','stopPrice','targetPrice']);}
function chartPayloadFacts(payload){return pick(payload,['orderId','positionId','newPrice','previousPrice','price','entry','entryPrice','stopLoss','takeProfit','quantity','moveQuantity','side','type']);}
function nativeChartFacts(chart){
 try{
  const orders=chart.getOrders(),positions=chart.getPositions();
  return {visible:chart.isTradingVisible(),locked:chart.isTradingLocked(),orderDraft:chart.isOrderDraftActive(),bracket:chart.isBracketActive(),orderCount:orders.length,orders:orders.slice(0,16).map(o=>pick(o,['id','side','type','price','quantity','draggable'])),positions:positions.slice(0,4).map(p=>pick(p,['id','side','quantity','entryPrice','stopLoss','takeProfit']))};
 }catch{return {unavailable:true};}
}
function changeFacts(changes){return pick(changes,['stopPrice','targetPrice']);}
function briefError(error){
 // Avoid accidental URL/query strings, credentials, stack traces or raw API
 // response dumps. Only short first-line application error text.
 return String(error?.message??error??'').split(/[\r\n]/)[0].replace(/https?:\/\/\S+/gi,'[url]').replace(/(?:bearer\s+|token[=:]\s*|api[_-]?key[=:]\s*)\S+/gi,'[redacted]').slice(0,240);
}
// Only actual changes in execution, not every bar/price tick. The references
// are immutable in the replay engine. No full fill or trade history copies.
function traceExecutionChanges(trace,before,after){
 if(!before||!after)return;
 for(const next of after.books){
  const old=before.books.find(b=>b.key===next.key);
  if(!old||old.position!==next.position||old.pendingOrders!==next.pendingOrders||old.pendingOrder!==next.pendingOrder){
   trace.record('execution.changed',{clock:after.clock,before:bookFacts(old),after:bookFacts(next)});
  }
 }
 for(let i=before.trades.length;i<after.trades.length;i++){
  const t=after.trades[i];
  trace.record('execution.closed',{clock:after.clock,trade:pick(t,['id','marketKey','instrument','quantity','entryPrice','exitPrice','exitTime','revealedAt','pnl','reason'])});
 }
}
module.exports={createReplayActionTrace,bookFacts,orderDraftFacts,chartPayloadFacts,nativeChartFacts,changeFacts,briefError,traceExecutionChanges};
