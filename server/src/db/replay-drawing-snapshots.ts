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
function validDrawings(v:unknown):v is Json[]{
 return Array.isArray(v)&&v.length<=200&&v.every(d=>record(d)&&typeof d.id==='string'&&d.id.length<=200&&typeof d.type==='string'&&d.type.length<=100&&Array.isArray(d.anchors)&&safeValue(d));
}
// Only observations of newly committed fill indexes in the same revision
// transaction are eligible. Never backfill or overwrite original evidence.
export function saveReplayDrawingSnapshots(db:Db,session:string,checkpoint:Json,priorPositions:Json[],positions:Json[],trades:Json[],existing:Json[],raw:unknown){
 if(raw===undefined)return 0;
 if(!Array.isArray(raw)||raw.length>MAX_COUNT||JSON.stringify(raw).length>MAX_QUEUE)return Array.isArray(raw)?raw.length||1:1;
 const previous=new Map([...existing,...priorPositions].map(t=>[t.id,t.fills.length]));
 const current=new Map([...trades,...positions].map(t=>[t.id,t]));
 const insert=db.prepare('INSERT OR IGNORE INTO replay_drawing_snapshots(session_id,trade_id,fill_index,market_key,fill_time,drawings_json) VALUES(?,?,?,?,?,?)');
 let ignored=0;
 for(const item of raw){
  if(!record(item)||Object.keys(item).length!==5||typeof item.tradeId!=='string'||!Number.isSafeInteger(item.fillIndex)||item.fillIndex<0||typeof item.marketKey!=='string'||!Number.isSafeInteger(item.time)||!validDrawings(item.drawings)||JSON.stringify(item).length>MAX_SNAPSHOT){ignored++;continue;}
  const trade=current.get(item.tradeId),fill=trade?.fills[item.fillIndex];
  if(!trade||!fill||item.fillIndex<(previous.get(item.tradeId)??0)||fill.time!==item.time||(trade.marketKey??checkpoint.marketKey)!==item.marketKey){ignored++;continue;}
  if(insert.run(session,item.tradeId,item.fillIndex,item.marketKey,item.time,JSON.stringify(item.drawings)).changes!==1)ignored++;
 }
 return ignored;
}
export function readReplayDrawingSnapshots(db:Db,owner:string,session:string,trade:string){
 if(!db.prepare('SELECT 1 FROM replay_session_trades t JOIN replay_sessions s ON s.id=t.session_id WHERE s.user_id=? AND s.id=? AND t.trade_id=?').get(owner,session,trade))return null;
 return (db.prepare('SELECT trade_id,fill_index,market_key,fill_time,drawings_json FROM replay_drawing_snapshots WHERE session_id=? AND trade_id=? ORDER BY fill_index').all(session,trade) as {trade_id:string;fill_index:number;market_key:string;fill_time:number;drawings_json:string}[]).map(r=>({tradeId:r.trade_id,fillIndex:r.fill_index,marketKey:r.market_key,time:r.fill_time,drawings:JSON.parse(r.drawings_json)}));
}
