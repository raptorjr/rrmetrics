import type {Db} from './connection';
import {emptyShadowCounts,type ShadowCounts,type ShadowResolved} from '../services/StreamShadowCheck';

const MAX_FINDINGS=2000;
const day=(ms:number)=>new Date(ms).toISOString().slice(0,10);
export function mergeShadowCounts(a:ShadowCounts,b:ShadowCounts):ShadowCounts{
 const out=emptyShadowCounts();
 for(const k of ['checks','orders','positions','trades','events','skippedInFlight','late','missed'] as const)out[k]=(a[k]??0)+(b[k]??0);
 for(const k of Object.keys(out.missedAge) as (keyof ShadowCounts['missedAge'])[])out.missedAge[k]=(a.missedAge?.[k]??0)+(b.missedAge?.[k]??0);
 for(const src of [a.byKind,b.byKind])for(const [kind,v] of Object.entries(src??{})){const t=out.byKind[kind as keyof ShadowCounts['byKind']]??={late:0,missed:0};t.late+=v?.late??0;t.missed+=v?.missed??0;}
 return out;
}
const parse=(json:string):ShadowCounts=>{try{return mergeShadowCounts(emptyShadowCounts(),JSON.parse(json));}catch{return emptyShadowCounts();}};
export function recordStreamShadow(db:Db,userId:string,connectionId:string,delta:ShadowCounts,resolved:ShadowResolved[],now=Date.now()){
 db.transaction(()=>{
  const d=day(now),row=db.prepare('SELECT counts_json FROM live_stream_shadow_daily WHERE user_id=? AND connection_id=? AND day=?').get(userId,connectionId,d) as {counts_json:string}|undefined;
  db.prepare('INSERT INTO live_stream_shadow_daily(user_id,connection_id,day,counts_json) VALUES(?,?,?,?) ON CONFLICT(user_id,connection_id,day) DO UPDATE SET counts_json=excluded.counts_json').run(userId,connectionId,d,JSON.stringify(mergeShadowCounts(row?parse(row.counts_json):emptyShadowCounts(),delta)));
  const insert=db.prepare('INSERT INTO live_stream_shadow_findings(user_id,connection_id,detected_at,kind,outcome,account_id,entity,provider_at,age_ms,delay_ms) VALUES(?,?,?,?,?,?,?,?,?,?)');
  for(const f of resolved)insert.run(userId,connectionId,f.detectedAt,f.kind,f.outcome,f.accountId,f.entity,f.providerAt,f.ageMs,f.delayMs);
  if(resolved.length)db.prepare('DELETE FROM live_stream_shadow_findings WHERE user_id=? AND connection_id=? AND id NOT IN (SELECT id FROM live_stream_shadow_findings WHERE user_id=? AND connection_id=? ORDER BY detected_at DESC,id DESC LIMIT ?)').run(userId,connectionId,userId,connectionId,MAX_FINDINGS);
 })();
}
export function readStreamShadow(db:Db,userId:string,days=90,now=Date.now()){
 const since=day(now-days*86400000);
 const daily=(db.prepare('SELECT connection_id,day,counts_json FROM live_stream_shadow_daily WHERE user_id=? AND day>=? ORDER BY day DESC').all(userId,since) as {connection_id:string;day:string;counts_json:string}[]).map(r=>({connectionId:r.connection_id,day:r.day,counts:parse(r.counts_json)}));
 const total=daily.reduce((t,r)=>mergeShadowCounts(t,r.counts),emptyShadowCounts());
 const findings=(db.prepare('SELECT connection_id,detected_at,kind,outcome,account_id,entity,provider_at,age_ms,delay_ms FROM live_stream_shadow_findings WHERE user_id=? ORDER BY detected_at DESC,id DESC LIMIT 50').all(userId) as Record<string,unknown>[]).map(r=>({connectionId:r.connection_id,detectedAt:r.detected_at,kind:r.kind,outcome:r.outcome,accountId:r.account_id,entity:r.entity,providerAt:r.provider_at,ageMs:r.age_ms,delayMs:r.delay_ms}));
 return {since,total,daily,findings};
}
