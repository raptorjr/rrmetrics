import type {Db} from './connection';
type Json=Record<string,any>;
const record=(v:unknown):v is Json=>!!v&&typeof v==='object'&&!Array.isArray(v);
const MAX_SNAPSHOT=32768,MAX_QUEUE=262144,MAX_COUNT=128;
function safeValue(value:unknown,depth=0):boolean{
 if(depth>16)return false;
 if(value===null||typeof value==='boolean')return true;
 if(typeof value==='number')return Number.isFinite(value);
 if(typeof value==='string')return value.length<=16000;
 if(Array.isArray(value))return value.length<=2000&&value.every(v=>safeValue(v,depth+1));
 return record(value)&&Object.keys(value).length<=200&&Object.entries(value).every(([k,v])=>!['__proto__','constructor','prototype'].includes(k)&&safeValue(v,depth+1));
}
export function validDrawings(v:unknown):v is Json[]{
 return Array.isArray(v)&&v.length<=200&&v.every(d=>record(d)&&typeof d.id==='string'&&d.id.length<=200&&typeof d.type==='string'&&d.type.length<=100&&Array.isArray(d.anchors)&&safeValue(d));
}
export type ReviewChartSetup={indicators:Json[];timeframe:string};
export function validReviewChartSetup(v:unknown):v is ReviewChartSetup{
 return record(v)&&Object.keys(v).length===2&&typeof v.timeframe==='string'&&/^[1-9][0-9]{0,3}[smhdwMHDW]$/.test(v.timeframe)&&Array.isArray(v.indicators)&&v.indicators.length<=50&&new Set(v.indicators.map((i:Json)=>i?.instanceId)).size===v.indicators.length&&v.indicators.every(i=>record(i)&&typeof i.id==='string'&&i.id.length>0&&i.id.length<=100&&typeof i.instanceId==='string'&&i.instanceId.length>0&&i.instanceId.length<=200&&record(i.params)&&safeValue(i));
}
export function validChartObservation(v:Json){
 return validDrawings(v.drawings)&&(v.chartSetup===undefined||validReviewChartSetup(v.chartSetup));
}
// Keep the existing SQLite columns and historical array representation.
// New observations use a versioned-by-shape envelope, never rewrite rows.
export function encodeChartObservation(v:Json){
 return JSON.stringify(v.chartSetup===undefined?v.drawings:{drawings:v.drawings,chartSetup:v.chartSetup});
}
export function decodeChartObservation(json:string):{drawings:Json[];chartSetup?:ReviewChartSetup}{
 const v=JSON.parse(json);
 if(Array.isArray(v))return {drawings:v};
 return {drawings:v.drawings,...(validReviewChartSetup(v.chartSetup)?{chartSetup:v.chartSetup}:{})};
}
const fillOrderId=(trade:Json,fill:Json,index:number)=>fill.orderId??fill.strategyEvidence?.orderId??(index===0?trade.id:null);
function pendingEntries(cp:Json|null){
 const result=new Map<string,{marketKey:string;order:Json}>();
 if(!cp)return result;
 const books=[2,3].includes(cp.version)?cp.books:[{key:cp.marketKey,position:cp.position,pendingOrder:cp.pendingOrder}];
 for(const b of books)for(const order of b.pendingOrders??(b.pendingOrder?[b.pendingOrder]:[])){
  if(order.intent==='entry'||(order.intent==null&&(!b.position||b.position.direction===order.direction)))result.set(order.id,{marketKey:b.key,order});
 }
 return result;
}
function markTime(cp:Json|null,key:string){
 if(!cp)return undefined;
 return [2,3].includes(cp.version)?cp.cursor.sources.find((s:Json)=>s.key===key)?.lastTimeRevealed:cp.marketKey===key?cp.time:undefined;
}
// Only observations of newly committed fill indexes in the same revision
// transaction are eligible. Never backfill or overwrite original evidence.
export function saveReplayDrawingSnapshots(db:Db,session:string,checkpoint:Json,prior:Json|null,priorPositions:Json[],positions:Json[],trades:Json[],existing:Json[],raw:unknown,startTime:number){
 const oldOrders=pendingEntries(prior);
 // Ordinary saves without optional evidence or a removed pending order do
 // not need a second pass over the entire saved trade history.
 if(raw===undefined&&!oldOrders.size)return 0;
 const currentOrders=pendingEntries(checkpoint);
 const removed=[...oldOrders.keys()].filter(id=>!currentOrders.has(id));
 if(raw===undefined&&!removed.length)return 0;
 const oldCounts=new Map([...existing,...priorPositions].map(t=>[t.id,t.fills.length]));
 const freshEntries=new Map<string,{marketKey:string;fill:Json}>();
 if(removed.length||Array.isArray(raw)&&raw.some(x=>record(x)&&x.kind==='submission')){
  for(const t of [...trades,...positions])for(let i=oldCounts.get(t.id)??0;i<t.fills.length;i++){
   const fill=t.fills[i],id=fillOrderId(t,fill,i);
   if(fill.kind==='entry'&&typeof id==='string')freshEntries.set(id,{marketKey:t.marketKey??checkpoint.marketKey,fill});
  }
 }
 // An order cancelled without a fill cannot contribute to a trade review.
 const remove=db.prepare('DELETE FROM replay_submission_drawings WHERE session_id=? AND order_id=?');
 for(const id of removed)if(!freshEntries.has(id))remove.run(session,id);
 if(raw===undefined)return 0;
 if(!Array.isArray(raw)||raw.length>MAX_COUNT||JSON.stringify(raw).length>MAX_QUEUE)return Array.isArray(raw)?raw.length||1:1;
 const previous=oldCounts;
 const current=new Map([...trades,...positions].map(t=>[t.id,t]));
 const insert=db.prepare('INSERT OR IGNORE INTO replay_drawing_snapshots(session_id,trade_id,fill_index,market_key,fill_time,drawings_json) VALUES(?,?,?,?,?,?)');
 const insertSubmission=db.prepare('INSERT OR IGNORE INTO replay_submission_drawings(session_id,order_id,market_key,submitted_at,drawings_json) VALUES(?,?,?,?,?)');
 let ignored=0;
 for(const item of raw){
  if(record(item)&&item.kind==='submission'){
   const seq=typeof item.orderId==='string'&&/^replay-[1-9][0-9]*$/.test(item.orderId)?Number(item.orderId.slice(7)):NaN;
   if(Object.keys(item).length!==(item.chartSetup===undefined?5:6)||!Number.isSafeInteger(seq)||seq<=(prior?.orderSequence??0)||seq>checkpoint.orderSequence||typeof item.marketKey!=='string'||!Number.isSafeInteger(item.time)||!validChartObservation(item)||JSON.stringify(item).length>MAX_SNAPSHOT){ignored++;continue;}
   const pending=currentOrders.get(item.orderId),entry=freshEntries.get(item.orderId),key=pending?.marketKey??entry?.marketKey;
   // Cancelled before first save: no surviving evidence to associate.
   if(!pending&&!entry)continue;
   const submittedAt=pending?.order.strategyEvidence?.submittedAt??entry?.fill.strategyEvidence?.submittedAt;
   const latest=markTime(checkpoint,item.marketKey),earliest=markTime(prior,item.marketKey)??startTime;
   if(key!==item.marketKey||!Number.isSafeInteger(latest)||item.time<earliest||item.time>latest||(submittedAt!=null&&item.time!==submittedAt)||(entry&&item.time>=entry.fill.time)){ignored++;continue;}
   if(insertSubmission.run(session,item.orderId,item.marketKey,item.time,encodeChartObservation(item)).changes!==1)ignored++;
   continue;
  }
  if(!record(item)||Object.keys(item).length!==(item.chartSetup===undefined?5:6)||typeof item.tradeId!=='string'||!Number.isSafeInteger(item.fillIndex)||item.fillIndex<0||typeof item.marketKey!=='string'||!Number.isSafeInteger(item.time)||!validChartObservation(item)||JSON.stringify(item).length>MAX_SNAPSHOT){ignored++;continue;}
  const trade=current.get(item.tradeId),fill=trade?.fills[item.fillIndex];
  if(!trade||!fill||item.fillIndex<(previous.get(item.tradeId)??0)||fill.time!==item.time||(trade.marketKey??checkpoint.marketKey)!==item.marketKey){ignored++;continue;}
  if(insert.run(session,item.tradeId,item.fillIndex,item.marketKey,item.time,encodeChartObservation(item)).changes!==1)ignored++;
 }
 return ignored;
}
export function readReplayDrawingSnapshots(db:Db,owner:string,session:string,trade:string){
 const saved=db.prepare('SELECT t.trade_json,s.checkpoint_json FROM replay_session_trades t JOIN replay_sessions s ON s.id=t.session_id WHERE s.user_id=? AND s.id=? AND t.trade_id=?').get(owner,session,trade) as {trade_json:string;checkpoint_json:string|null}|undefined;
 if(!saved)return null;
 const snapshots:Json[]=(db.prepare('SELECT trade_id,fill_index,market_key,fill_time,drawings_json FROM replay_drawing_snapshots WHERE session_id=? AND trade_id=? ORDER BY fill_index').all(session,trade) as {trade_id:string;fill_index:number;market_key:string;fill_time:number;drawings_json:string}[]).map(r=>({tradeId:r.trade_id,fillIndex:r.fill_index,marketKey:r.market_key,time:r.fill_time,...decodeChartObservation(r.drawings_json)}));
 const execution=JSON.parse(saved.trade_json),key=execution.marketKey??JSON.parse(saved.checkpoint_json??'null')?.marketKey;
 if(!key)return snapshots;
 const lookup=db.prepare('SELECT market_key,submitted_at,drawings_json FROM replay_submission_drawings WHERE session_id=? AND order_id=?');
 for(const [i,fill] of execution.fills.entries()){
  if(fill.kind!=='entry')continue;
  const id=fillOrderId(execution,fill,i);if(!id)continue;
  const row=lookup.get(session,id) as {market_key:string;submitted_at:number;drawings_json:string}|undefined;
  if(row&&row.market_key===key&&row.submitted_at<fill.time&&(fill.strategyEvidence==null||row.submitted_at===fill.strategyEvidence.submittedAt))
   snapshots.push({kind:'submission',tradeId:trade,fillIndex:i,marketKey:key,time:row.submitted_at,...decodeChartObservation(row.drawings_json)});
 }
 return snapshots;
}
