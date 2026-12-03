import type {Db} from './connection';
import {getPublishedStrategy} from './strategy-catalogue';
type Json=Record<string,any>;
const object=(x:unknown):x is Json=>!!x&&typeof x==='object'&&!Array.isArray(x);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const answer=(x:unknown)=>x==='yes'||x==='no'||x==='unknown';
const firstEvidence=(trade:Json)=>trade.fills.find((f:Json)=>f.kind==='entry')?.strategyEvidence;
// Original live observations are part of the revision-checked checkpoint, not editable reviews.
export function validManagementObservations(db:Db,owner:string,c:Json,prior:Json|null,trades:Json[],existing:Json[],restart:boolean){
 const old=prior?.managementObservations??[],next=c.managementObservations??[];
 if(!Array.isArray(old)||!Array.isArray(next)||next.length>20000)return false;
 if(restart)return next.length===0;
 if(next.length<old.length||old.some((e:unknown,i:number)=>!same(e,next[i])))return false;
 if(next.length===old.length)return true;
 const multi=[2,3].includes(c.version);
 const positions:Json[]=multi?c.books.flatMap((b:Json)=>b.position?[b.position]:[]):c.position?[c.position]:[];
 const currentTime=multi?c.cursor.clock-1:c.time;
 const previousTime=prior&&[2,3].includes(prior.version)?prior.cursor.clock-1:prior?.time??-Infinity;
 const sources=new Map<string,Json>(multi?c.cursor.sources.map((s:Json)=>[s.key,s]):[]);
 const previousIds=new Set(existing.map(t=>t.id)),byTrade=new Map([...trades,...positions].map(t=>[t.id,t]));
 const definitions=new Map<string,ReturnType<typeof getPublishedStrategy>>();
 let lastTime=old.at(-1)?.time??-Infinity;
 for(const e of next.slice(old.length)){
  if(!object(e)||Object.keys(e).length!==4||typeof e.tradeId!=='string'||typeof e.conditionId!=='string'||!answer(e.answer)||!Number.isSafeInteger(e.time)||e.time<lastTime||e.time<previousTime||e.time>currentTime||previousIds.has(e.tradeId))return false;
  const trade=byTrade.get(e.tradeId),entry=trade&&firstEvidence(trade);
  if(!trade||!entry)return false;
  const offset=multi?(sources.get(trade.marketKey)?.intervalSeconds??0)-1:0;
  if(e.time<trade.entryTime+offset||e.time>(trade.exitTime==null?currentTime:trade.exitTime+offset))return false;
  const key=entry.strategyId+':'+entry.version;
  if(!definitions.has(key))definitions.set(key,getPublishedStrategy(db,owner,entry.strategyId,entry.version));
  if(!definitions.get(key)?.definition.conditions.some(x=>x.section==='management'&&x.id===e.conditionId))return false;
  lastTime=e.time;
 }
 return true;
}
type ReviewRow={trade_id:string;revision:number;review_json:string;updated_at:string};
function materialize(row:ReviewRow){return {tradeId:row.trade_id,revision:row.revision,...JSON.parse(row.review_json),updatedAt:row.updated_at};}
export function listReplayReviews(db:Db,owner:string,session:string){
 if(!db.prepare('SELECT 1 FROM replay_sessions WHERE id=? AND user_id=?').get(session,owner))return null;
 return (db.prepare('SELECT trade_id,revision,review_json,updated_at FROM replay_trade_reviews WHERE session_id=?').all(session) as ReviewRow[]).map(materialize);
}
export function writeReplayReview(db:Db,owner:string,session:string,tradeId:string,raw:unknown){
 if(!object(raw)||!Number.isSafeInteger(raw.revision)||raw.revision<0||typeof raw.notes!=='string'||raw.notes.length>12000||typeof raw.completed!=='boolean'||!Array.isArray(raw.answers)||raw.answers.length>100||!Array.isArray(raw.entryReviews)||raw.entryReviews.length>2000)return {error:'Invalid review.',status:400} as const;
 return db.transaction(()=>{
  const row=db.prepare('SELECT t.trade_json FROM replay_session_trades t JOIN replay_sessions s ON s.id=t.session_id WHERE s.user_id=? AND s.id=? AND t.trade_id=?').get(owner,session,tradeId) as {trade_json:string}|undefined;
  if(!row)return {error:'Saved completed trade not found.',status:404} as const;
  const trade=JSON.parse(row.trade_json),first=firstEvidence(trade);
  const strategy=first?getPublishedStrategy(db,owner,first.strategyId,first.version):null;
  const valid=(answers:unknown[],ids:Set<string>)=>{
   const seen=new Set<string>();
   return answers.every(a=>object(a)&&Object.keys(a).length===2&&typeof a.id==='string'&&ids.has(a.id)&&!seen.has(a.id)&&(a.answer==='yes'||a.answer==='no')&&!!seen.add(a.id));
  };
  if(!valid(raw.answers,new Set(strategy?.definition.conditions.filter(c=>c.section==='management'||c.section==='exit').map(c=>c.id)??[])))return {error:'Invalid management or exit answers.',status:400} as const;
  const entries=new Map<string,Json>(trade.fills.filter((f:Json)=>f.kind==='entry'&&f.strategyEvidence).map((f:Json)=>[f.strategyEvidence.orderId,f.strategyEvidence]));
  const seen=new Set<string>();
  for(const entry of raw.entryReviews){
   if(!object(entry)||Object.keys(entry).length!==2||typeof entry.orderId!=='string'||seen.has(entry.orderId)||!Array.isArray(entry.answers)||entry.answers.length>100)return {error:'Invalid entry review.',status:400} as const;
   const source=entries.get(entry.orderId),version=source&&getPublishedStrategy(db,owner,source.strategyId,source.version);
   if(!version||!valid(entry.answers,new Set(version.definition.conditions.filter(c=>c.section==='context'||c.section==='entry').map(c=>c.id))))return {error:'Invalid entry review answers.',status:400} as const;
   seen.add(entry.orderId);
  }
  const old=db.prepare('SELECT revision FROM replay_trade_reviews WHERE session_id=? AND trade_id=?').get(session,tradeId) as {revision:number}|undefined;
  if((old?.revision??0)!==raw.revision)return {error:'Review changed on another device. Reopen it before saving.',status:409} as const;
  const revision=raw.revision+1,updatedAt=new Date().toISOString();
  const review={notes:raw.notes,completed:raw.completed,answers:raw.answers,entryReviews:raw.entryReviews};
  db.prepare('INSERT INTO replay_trade_reviews(session_id,trade_id,revision,review_json,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(session_id,trade_id) DO UPDATE SET revision=excluded.revision,review_json=excluded.review_json,updated_at=excluded.updated_at').run(session,tradeId,revision,JSON.stringify(review),updatedAt);
  return {review:{tradeId,revision,...review,updatedAt}};
 })();
}
