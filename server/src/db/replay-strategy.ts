import type { Db } from './connection';
import { getPublishedStrategy } from './strategy-catalogue';
import { evaluateChecklist, validAnswers } from '../shared/strategy-checklist';

type Json=Record<string,any>;
const object=(x:unknown):x is Json=>!!x&&typeof x==='object'&&!Array.isArray(x);
const same=(a:unknown,b:unknown)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const ref=(s:Json|null|undefined)=>s?{strategyId:s.strategyId,version:s.version}:null;
const sameRef=(a:Json|null|undefined,b:Json|null|undefined)=>same(ref(a),ref(b));
const {workingOrders}=require('../../../client/utils/replayOrderQueue') as {workingOrders:(book:Json)=>Json[]};
const validOrderId=(x:unknown,sequence:number)=>typeof x==='string'&&/^replay-[1-9]\d*$/.test(x)&&Number.isSafeInteger(Number(x.slice(7)))&&Number(x.slice(7))<=sequence;

// The browser simulates execution; these checks protect persisted evidence and
// ownership, not a broker-side security boundary. Do not infer missing checks.
export function validStrategyCheckpoint(db:Db,owner:string,c:Json,prior:Json|null,trades:Json[],existing:Json[],startTime:number,restart:boolean){
 const multi=[2,3].includes(c.version),queued=c.version===3;
 const books=(cp:Json|null):Json[]=>!cp?[]:[2,3].includes(cp.version)?cp.books:[{position:cp.position,pendingOrder:cp.pendingOrder}];
 const currentBooks=books(c),oldBooks=books(prior);
 const positions=currentBooks.flatMap(b=>b.position?[b.position]:[]);
 const previousPositions=oldBooks.flatMap(b=>b.position?[b.position]:[]);
 const oldPending=new Map<string,Json>(oldBooks.flatMap(b=>workingOrders(b).map(o=>[o.id,o] as [string,Json])));
 const pendingIds=new Set(currentBooks.flatMap(b=>workingOrders(b).map(o=>o.id)));
 const currentTime=multi?c.cursor.clock-1:c.time;
 const cache=new Map<string,ReturnType<typeof getPublishedStrategy>>();
 const resolve=(raw:unknown)=>{
  if(!object(raw)||typeof raw.strategyId!=='string'||!Number.isSafeInteger(raw.version)||raw.version<1)return null;
  const key=raw.strategyId+':'+raw.version;
  if(!cache.has(key))cache.set(key,getPublishedStrategy(db,owner,raw.strategyId,raw.version));
  return cache.get(key)??null;
 };
 const chosen=c.strategyChecklist??null;
 const selected=chosen===null?null:resolve(chosen);
 if(chosen!==null&&(!selected||!object(chosen)||Object.keys(chosen).some(k=>!['strategyId','version','answers','policy'].includes(k))||(chosen.policy!==undefined&&!['fixed','preferred','latest'].includes(chosen.policy))||!validAnswers(selected.definition,chosen.answers)))return false;
 if(restart)return chosen===null||chosen.answers.length===0;
 if(prior&&prior.index===prior.barCount-1&&!prior.position&&!prior.pendingOrder&&!same(prior.strategyChecklist,chosen))return false;
 // Do not change strategy while the same position or working order continues.
 const samePosition=previousPositions.some(p=>positions.some(n=>n.id===p.id));
 const samePending=[...oldPending.keys()].some(id=>pendingIds.has(id));
 const selectionChanged=!sameRef(prior?.strategyChecklist,chosen)||(prior?.strategyChecklist?.policy??'fixed')!==(chosen?.policy??'fixed');
 if((samePosition||samePending)&&selectionChanged)return false;
 // V2 selection changes are explicit flat-boundary saves, independent of
 // new executions. Answers may still change while any position is open.
 if(multi&&prior&&selectionChanged&&(oldBooks.some(b=>b.position||workingOrders(b).length)||currentBooks.some(b=>b.position||workingOrders(b).length)||c.orderSequence!==prior.orderSequence||trades.length!==existing.length))return false;
 if(multi&&prior&&prior.cursor.clock===Math.min(...prior.cursor.sources.map((s:Json)=>s.lastTime+s.intervalSeconds))&&!oldBooks.some(b=>b.position||workingOrders(b).length)&&!same(prior.strategyChecklist,chosen))return false;
 const seen=new Map<string,Json>();
 const attribution=new Map<string,{marketKey:string;tradeId:string}>();
 const existingIds=new Set(existing.map(t=>t.id));
 const previousById=new Map(previousPositions.map(p=>[p.id,p]));
 const evidence=(raw:unknown,latest:number)=>{
  if(!object(raw)||Object.keys(raw).length!==6||!validOrderId(raw.orderId,c.orderSequence)||!Number.isSafeInteger(raw.submittedAt)||raw.submittedAt<startTime||raw.submittedAt>latest||typeof raw.acknowledged!=='boolean')return false;
  const strategy=resolve(raw);
  if(!strategy||!validAnswers(strategy.definition,raw.answers))return false;
  const evaluation=evaluateChecklist(strategy.definition,raw.answers);
  // Warning / explicit enforced override must be consciously acknowledged.
  if(raw.acknowledged!==(!evaluation.eligible&&strategy.definition.enforcement!=='off'))return false;
  if(seen.has(raw.orderId))return false;
  seen.set(raw.orderId,raw);return true;
 };
 const byTrade=new Map<string,Json>();
 for(const t of [...trades,...positions]){
  byTrade.set(t.id,t);
  if(t.strategyEvidence!=null)return false;
  const entryFills=t.fills.filter((f:Json)=>f.kind==='entry');
  for(const [i,f] of entryFills.entries()){
   if(multi&&!existingIds.has(t.id)&&i>=(previousById.get(t.id)?.fills.filter((f:Json)=>f.kind==='entry').length??0)&&!sameRef(f.strategyEvidence,chosen))return false;
   if(f.strategyEvidence==null)continue;
   if(!evidence(f.strategyEvidence,Math.min(f.time,currentTime))||(i===0&&f.strategyEvidence.orderId!==t.id))return false;
   attribution.set(f.strategyEvidence.orderId,{marketKey:t.marketKey,tradeId:t.id});
  }
  if(t.fills.some((f:Json)=>f.kind!=='entry'&&f.strategyEvidence!=null))return false;
 }
 // Already saved closed trades are immutable in the parent transaction.
 // Preserve the full recorded fill prefix of an open position once saved,
 // including absent observations; never backfill/rewrite an earlier answer.
 for(const previous of previousPositions){
  const next=byTrade.get(previous.id);
  if(!next||next.fills.length<previous.fills.length||previous.fills.some((f:Json,i:number)=>!same(f,next.fills[i])))return false;
  const previousSelection=prior?.strategyChecklist??null;
  if(next.fills.slice(previous.fills.length).some((f:Json)=>f.kind==='entry'&&!sameRef(f.strategyEvidence,previousSelection)))return false;
 }
 for(const book of currentBooks)for(const pending of workingOrders(book)){
  const adds=queued?pending.intent==='entry':!book.position||pending.direction===book.position.direction;
  const time=multi?c.cursor.sources.find((s:Json)=>s.key===book.key)?.lastTimeRevealed:currentTime;
  if(pending.strategyEvidence!=null){
   if(!adds||!evidence(pending.strategyEvidence,time)||pending.strategyEvidence.orderId!==pending.id||!sameRef(pending.strategyEvidence,chosen))return false;
  }else if(adds&&selected)return false;
  const previous=oldPending.get(pending.id);
  if(previous&&!same(previous.strategyEvidence,pending.strategyEvidence))return false;
 }
 for(const pending of oldPending.values()){
  if(!pending.strategyEvidence||pendingIds.has(pending.id))continue;
  const old=pending.strategyEvidence;
  // Cancelled orders need not produce a fill. A filled pending order must
  // retain its exact evidence and cannot migrate to another book/position.
  const recorded=seen.get(old.orderId);
  if(recorded&&!same(recorded,old))return false;
  if(byTrade.has(old.orderId)&&!recorded)return false;
  if(multi&&recorded){
   const target=attribution.get(old.orderId);
   if(!target||target.marketKey!==pending.marketKey||((!queued||pending.positionId!=null)&&target.tradeId!==(pending.positionId??pending.id)))return false;
  }
 }
 return true;
}
