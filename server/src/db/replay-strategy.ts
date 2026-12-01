import type { Db } from './connection';
import { getPublishedStrategy } from './strategy-catalogue';
import { evaluateChecklist, validAnswers } from '../shared/strategy-checklist';

type Json=Record<string,any>;
const object=(x:unknown):x is Json=>!!x&&typeof x==='object'&&!Array.isArray(x);
const same=(a:unknown,b:unknown)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const ref=(s:Json|null|undefined)=>s?{strategyId:s.strategyId,version:s.version}:null;
const sameRef=(a:Json|null|undefined,b:Json|null|undefined)=>same(ref(a),ref(b));
const validOrderId=(x:unknown,sequence:number)=>typeof x==='string'&&/^replay-[1-9]\d*$/.test(x)&&Number.isSafeInteger(Number(x.slice(7)))&&Number(x.slice(7))<=sequence;

// The browser simulates execution; these checks protect persisted evidence and
// ownership, not a broker-side security boundary. Do not infer missing checks.
export function validStrategyCheckpoint(db:Db,owner:string,c:Json,prior:Json|null,trades:Json[],existing:Json[],startTime:number,restart:boolean){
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
 const samePosition=!!prior?.position&&(prior.position.id===c.position?.id);
 const samePending=!!prior?.pendingOrder&&(prior.pendingOrder.id===c.pendingOrder?.id);
 if((samePosition||samePending)&&(!sameRef(prior?.strategyChecklist,chosen)||(prior?.strategyChecklist?.policy??'fixed')!==(chosen?.policy??'fixed')))return false;
 const seen=new Map<string,Json>();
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
 for(const t of [...trades,...(c.position?[c.position]:[])]){
  byTrade.set(t.id,t);
  if(t.strategyEvidence!=null)return false;
  const entryFills=t.fills.filter((f:Json)=>f.kind==='entry');
  for(const [i,f] of entryFills.entries()){
   if(f.strategyEvidence==null)continue;
   if(!evidence(f.strategyEvidence,Math.min(f.time,c.time))||(i===0&&f.strategyEvidence.orderId!==t.id))return false;
  }
  if(t.fills.some((f:Json)=>f.kind!=='entry'&&f.strategyEvidence!=null))return false;
 }
 // Already saved closed trades are immutable in the parent transaction.
 // Preserve the full recorded fill prefix of an open position once saved,
 // including absent observations; never backfill/rewrite an earlier answer.
 if(prior?.position){
  const next=byTrade.get(prior.position.id);
  if(!next||next.fills.length<prior.position.fills.length||prior.position.fills.some((f:Json,i:number)=>!same(f,next.fills[i])))return false;
  const previousSelection=prior.strategyChecklist??null;
  if(next.fills.slice(prior.position.fills.length).some((f:Json)=>f.kind==='entry'&&!sameRef(f.strategyEvidence,previousSelection)))return false;
 }
 const pending=c.pendingOrder;
 if(pending){
  const adds=!c.position||pending.direction===c.position.direction;
  if(pending.strategyEvidence!=null){
   if(!adds||!evidence(pending.strategyEvidence,c.time)||pending.strategyEvidence.orderId!==pending.id||!sameRef(pending.strategyEvidence,chosen))return false;
  }else if(adds&&selected)return false;
 }
 if(samePending&&!same(prior!.pendingOrder.strategyEvidence,pending.strategyEvidence))return false;
 if(prior?.pendingOrder?.strategyEvidence&&!samePending){
  const old=prior.pendingOrder.strategyEvidence;
  // A cancelled pending order need not produce a fill. If it did become
  // the initial entry, or its ID appears on a scale-in, preserve the snapshot.
  const recorded=seen.get(old.orderId);
  if(recorded&&!same(recorded,old))return false;
  if(byTrade.has(old.orderId)&&!recorded)return false;
 }
 return true;
}
