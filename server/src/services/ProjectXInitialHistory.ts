// Bounded initial research for a selected root. Exact lookup hypotheses
// are not enrollment, and an available delivery is not a dominant one.
import type {Db} from '../db/connection';
import {projectXMarketKey} from '../db/projectx-market-registry';
import {archiveCollectionEnabled,recordArchiveBatch,type ArchiveTarget,type NativeArchiveBatch} from '../db/projectx-candle-archive';
import type {ChartContract} from './ProjectXChartMirror';
import type {ArchivePermit} from './ProjectXArchiveCollector';
import {ARCHIVE_POLL_INTERVAL_MS} from './ProjectXArchivePolicy';
import {MirrorError} from './ProjectXAccountMirror';
const DAY=86400000,MONTHS='FGHJKMNQUVXZ',LOOKBACK=12;
type Sample={time:number;close:number;volume:number};
type Series={id:string;bars:Sample[]};
type Segment={contractId:string;firstTradingDate:string;adjustmentTicks:number};
type Job={ownerId:string;connectionId:string;marketKey:string;contractId:string;tickSize:number;observedAt:number;start:number;end:number;index:number;stage:'metadata'|'daily'|'complete';anchorMeta:string|null;candidateMeta:string|null;results:string};
type Result={id:string;status:string;bars?:Sample[]};
export type ExactLookup={status:'available';contract:ChartContract}|{status:'not-found'|'empty'|'provider-rejected'};
export function historicalDeliveryHypotheses(anchor:string){
 const root=projectXMarketKey(anchor),suffix=anchor.split('.').at(-1)??'',m=MONTHS.indexOf(suffix[0]),digits=suffix.slice(1);
 if(!root||m<0||!/^\d{2}(?:\d{2})?$/.test(digits))return [];
 const year=digits.length===2?2000+Number(digits):Number(digits);
 if(year<2001||year>2099)return [];
 return Array.from({length:LOOKBACK+1},(_,i)=>{
  const date=new Date(Date.UTC(year,m-i,1)),y=String(date.getUTCFullYear());
  return root+'.'+MONTHS[date.getUTCMonth()]+(digits.length===2?y.slice(-2):y);
 });
}
const dayKey=(t:number)=>new Date(t*1000).toISOString().slice(0,10);
function adjacent(a:number,b:number){const f=new Date(a*1000).getUTCDay(),t=new Date(b*1000).getUTCDay();return f>=1&&f<=5&&t>=1&&t<=5&&(b-a===86400||f===5&&t===1&&b-a===3*86400);}
function tick(v:number,size:number){const n=Math.round(v/size);return Number.isSafeInteger(n)&&Math.abs(v/size-n)<1e-6?n:null;}
// Build only a chronological suffix anchored to the current delivery.
// All positive volumes compete; no assumption about quarterly/bimonthly
// cycles. Stop at ambiguous dominance, missing crossover evidence, or
// reverse transition. UTC daily labels only; intraday boundaries unknown.
export function buildInitialDailyCandidate(anchor:string,tickSize:number,hypotheses:readonly string[],series:Series[]){
 if(!Number.isFinite(tickSize)||tickSize<=0||hypotheses[0]!==anchor||new Set(hypotheses).size!==hypotheses.length||!projectXMarketKey(anchor)||hypotheses.some(id=>projectXMarketKey(id)!==projectXMarketKey(anchor))||series.length>hypotheses.length)throw Error('Invalid historical candidate inputs.');
 const byId=new Map<string,Map<number,Sample>>(),times=new Set<number>();
 for(const s of series){
  if(!hypotheses.includes(s.id)||byId.has(s.id)||!Array.isArray(s.bars)||s.bars.length>400)throw Error('Invalid daily candidate series.');
  const index=new Map<number,Sample>();
  for(const b of s.bars){
   if(!Number.isSafeInteger(b.time)||b.time<0||b.time%86400||index.has(b.time)||!Number.isFinite(b.close)||!Number.isFinite(b.volume)||b.volume<0)throw Error('Unsupported daily session labels.');
   index.set(b.time,b);times.add(b.time);
  }
  byId.set(s.id,index);
 }
 const rows=[...times].sort((a,b)=>b-a);
 const leader=(t:number)=>{
  const ranked=[...byId].map(([id,bars])=>({id,volume:bars.get(t)?.volume??0})).filter(x=>x.volume>0).sort((a,b)=>b.volume-a.volume);
  return ranked.length&&ranked[0].volume!==ranked[1]?.volume?ranked[0].id:null;
 };
 let current=anchor,offset=0,reason='search-boundary',last:number|null=null;
 const segments:Segment[]=[];
 const transitions:{from:string;to:string;crossoverDate:string;previousDate:string;gapTicks:number}[]=[];
 for(const time of rows){
  const winner=leader(time);
  if(!winner){reason='ambiguous-or-empty-session';break;}
  if(last===null){
   if(winner!==anchor){reason='anchor-not-dominant';break;}
   segments.unshift({contractId:anchor,firstTradingDate:dayKey(time),adjustmentTicks:0});last=time;continue;
  }
  if(winner===current){segments[0].firstTradingDate=dayKey(time);last=time;continue;}
  if(hypotheses.indexOf(winner)<=hypotheses.indexOf(current)){reason='reverse-or-repeated-transition';break;}
  const old=byId.get(winner)?.get(time),oldNext=byId.get(winner)?.get(last),next=byId.get(current)?.get(time),nextNext=byId.get(current)?.get(last);
  if(!adjacent(time,last)||!old||!oldNext||!next||!nextNext||[old,oldNext,next,nextNext].some(b=>b.volume<=0)||old.volume<next.volume||nextNext.volume<=oldNext.volume){reason='missing-adjacent-overlap';break;}
  const x=tick(old.close,tickSize),y=tick(next.close,tickSize),gap=x===null||y===null?null:y-x;
  if(gap===null||!Number.isSafeInteger(gap)||!Number.isSafeInteger(offset+gap)){reason='invalid-price-anchor';break;}
  transitions.unshift({from:winner,to:current,crossoverDate:dayKey(last),previousDate:dayKey(time),gapTicks:gap});
  offset+=gap;current=winner;segments.unshift({contractId:current,firstTradingDate:dayKey(time),adjustmentTicks:offset});last=time;
 }
 return {anchor,tickSize,segments,transitions,reason,lastObservedDate:rows.length?dayKey(rows[0]):null,chartApproved:false,intradayBoundariesVerified:false};
}
function prepare(db:Db,at:number){
 const end=Math.floor(at/DAY)*DAY,start=end-365*DAY;
 if(start<=0)return;
 db.prepare(`INSERT OR IGNORE INTO archive_initial_history(owner_id,connection_id,market_key,contract_id,tick_size,observed_at,start_ms,end_ms,ordinal,stage,next_ms,results)
 SELECT f.owner_id,f.connection_id,f.market_key,f.contract_id,s.tick_size,f.observed_ms,?,?,0,'metadata',0,'[]'
 FROM archive_root_follow f JOIN selected_deliveries s ON s.owner_id=f.owner_id AND s.connection_id=f.connection_id AND s.contract_id=f.contract_id
 LEFT JOIN archive_collection_settings p ON p.owner_id=f.owner_id AND p.connection_id=f.connection_id
 WHERE coalesce(p.enabled,1)=1`).run(start,end);
}
function due(db:Db,at:number){
 return db.prepare(`SELECT j.owner_id AS ownerId,j.connection_id AS connectionId,j.market_key AS marketKey,j.contract_id AS contractId,j.tick_size AS tickSize,
 j.observed_at AS observedAt,j.start_ms AS start,j.end_ms AS end,j.ordinal AS 'index',j.stage,j.anchor_meta AS anchorMeta,j.candidate_meta AS candidateMeta,j.results
 FROM archive_initial_history j LEFT JOIN archive_collection_settings p USING(owner_id,connection_id)
 JOIN archive_root_follow f ON f.owner_id=j.owner_id AND f.connection_id=j.connection_id AND f.market_key=j.market_key AND f.contract_id=j.contract_id
 WHERE coalesce(p.enabled,1)=1 AND j.stage<>'complete' AND j.next_ms<=? ORDER BY j.next_ms,j.owner_id,j.connection_id,j.market_key LIMIT 20`).all(at) as Job[];
}
function update(db:Db,j:Job,stage:Job['stage'],index:number,next:number,anchor:string|null,candidate:string|null,results:Result[],report:object|null=null){
 db.prepare('UPDATE archive_initial_history SET stage=?,ordinal=?,next_ms=?,anchor_meta=?,candidate_meta=?,results=?,report=? WHERE owner_id=? AND connection_id=? AND market_key=? AND contract_id=?')
 .run(stage,index,next,anchor,candidate,JSON.stringify(results),report?JSON.stringify(report):null,j.ownerId,j.connectionId,j.marketKey,j.contractId);
}
function finish(db:Db,j:Job,results:Result[],reason?:string){
 const hypotheses=historicalDeliveryHypotheses(j.contractId);
 let report:object;
 try{report=reason?{reason,segments:[],chartApproved:false}:buildInitialDailyCandidate(j.contractId,j.tickSize,hypotheses,results.filter(r=>r.status==='daily'&&r.bars).map(r=>({id:r.id,bars:r.bars!})));}
 catch{report={reason:'invalid-or-unsupported-daily-evidence',segments:[],chartApproved:false};}
 update(db,j,'complete',j.index,0,null,null,results.map(({id,status})=>({id,status})),{...report,searchStart:new Date(j.start).toISOString(),searchEndExclusive:new Date(j.end).toISOString(),checked:results.map(({id,status,bars})=>({id,status,count:bars?.length??0}))});
}
export async function collectInitialArchiveHistory(db:Db,acquire:(target:ArchiveTarget)=>Promise<ArchivePermit|null>,lookup:(token:string,id:string,signal:AbortSignal)=>Promise<ExactLookup>,read:(token:string,id:string,start:number,end:number,signal:AbortSignal)=>Promise<NativeArchiveBatch>,now=Date.now){
 prepare(db,now());
 for(const j of due(db,now())){
  const hypotheses=historicalDeliveryHypotheses(j.contractId),id=hypotheses[j.index],results=JSON.parse(j.results) as Result[];
  if(!id){finish(db,j,results,hypotheses.length?undefined:'unsupported-delivery-id');continue;}
  let permit:ArchivePermit|null=null;
  try{
   permit=await acquire({ownerId:j.ownerId,connectionId:j.connectionId,contractId:j.contractId});
   if(!permit||!await permit.authorized()||!archiveCollectionEnabled(db,j.ownerId,j.connectionId)){
    update(db,j,j.stage,j.index,now()+(permit?60000:ARCHIVE_POLL_INTERVAL_MS),j.anchorMeta,j.candidateMeta,results);continue;
   }
   const signal=AbortSignal.timeout(15000);
   if(j.stage==='metadata'){
    const answer=await lookup(permit.token,id,signal);
    if(!await permit.authorized()||signal.aborted||!archiveCollectionEnabled(db,j.ownerId,j.connectionId))return true;
    const c=answer.status==='available'?answer.contract:null;
    const anchor=j.anchorMeta?JSON.parse(j.anchorMeta) as ChartContract:null;
    const compatible=!!c&&c.id===id&&projectXMarketKey(c.id)===j.marketKey&&c.tickSize===j.tickSize&&!!c.symbolId&&Number.isFinite(c.tickValue)&&c.tickValue>0&&(j.index===0||!!anchor&&c.symbolId===anchor.symbolId&&c.tickValue===anchor.tickValue);
    if(!compatible){
     results.push({id,status:c?'incompatible':answer.status});
     if(j.index===0)finish(db,j,results,'anchor-metadata-unavailable');
     else update(db,j,'metadata',j.index+1,now(),j.anchorMeta,null,results);
    }else update(db,j,'daily',j.index,now(),j.index===0?JSON.stringify(c):j.anchorMeta,JSON.stringify(c),results);
   }else{
    const batch=await read(permit.token,id,j.start,j.end,signal);
    if(!await permit.authorized()||signal.aborted||!archiveCollectionEnabled(db,j.ownerId,j.connectionId))return true;
    if(batch.contractId!==id||batch.timeframe!=='1d'||batch.requestedFrom!==j.start||batch.requestedUntil!==j.end||batch.sourceLimitReached||batch.bars.length>400||batch.bars.some(b=>b.time*1000<j.start||b.time*1000>=j.end))throw Error('Invalid initial daily history.');
    db.transaction(()=>{
     // Same-root data only, via the selected anchor. Do not enroll these
     // exploratory deliveries for minute collection.
     recordArchiveBatch(db,j.ownerId,j.connectionId,j.contractId,batch);
     results.push({id,status:batch.bars.length?'daily':'empty-history',bars:batch.bars.map(({time,close,volume})=>({time,close,volume}))});
     update(db,j,'metadata',j.index+1,now(),j.anchorMeta,null,results);
    })();
   }
   return true;
  }catch(error){
   let delay=3600000;
   if(error instanceof MirrorError&&error.status===429){delay=Math.max(60000,error.retryAfterMs??60000);permit?.backoff(delay);}
   if(error instanceof MirrorError&&error.status===401)permit?.rejectToken();
   update(db,j,j.stage,j.index,now()+delay,j.anchorMeta,j.candidateMeta,JSON.parse(j.results));
   return !!permit;
  }finally{permit?.release();}
 }
 return false;
}
