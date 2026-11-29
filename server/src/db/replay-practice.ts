import type { Db } from './connection';
import { randomInt } from 'node:crypto';

export type PracticeMonth = { startTime: string; endTime: string };
export const PRACTICE_POOL_SIZE = 12;
const MINUTE = 60_000;
type Dataset = { instrument: string; source_symbol: string | null; timeframe: string; start_time: string; end_time: string };
function seconds(value: string) {
  const m = /^(\d+)(s|m|h|d)$/.exec(value);
  return m ? Number(m[1]) * ({s:1,m:60,h:3600,d:86400}[m[2] as 's'|'m'|'h'|'d']) : 0;
}

// Match the replay workspace: each selected range must fit one base-resolution
// dataset. A coverage envelope is not a guarantee of uninterrupted trading data.
export function availablePracticeMonths(db: Db, owner: string, test=false): PracticeMonth[] {
  const datasets = db.prepare(`SELECT d.instrument,d.source_symbol,d.timeframe,d.start_time,d.end_time
    FROM market_data_file_datasets d JOIN market_data_files f ON f.id=d.file_id AND f.user_id=d.user_id
    WHERE d.user_id=? AND f.import_status='ready' AND d.data_kind!='trades'`).all(owner) as Dataset[];
  const base = new Map<string,number>();
  const key = (d: Dataset) => JSON.stringify([d.instrument,d.source_symbol || '']);
  for (const d of datasets) {
    const s=seconds(d.timeframe);
    if(s>0)base.set(key(d),Math.min(base.get(key(d))??Infinity,s));
  }
  const months=new Map<string,PracticeMonth>();
  for(const d of datasets) {
    if(test && d.instrument!=='MNQ')continue;
    if(!base.has(key(d))||seconds(d.timeframe)!==base.get(key(d)))continue;
    const start=Date.parse(d.start_time),end=Date.parse(d.end_time);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)continue;
    const date=new Date(start);
    let monthStart=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1);
    // Only select whole UTC calendar months within one base dataset envelope.
    if(monthStart<start && (!test || start-monthStart>3*86400000))monthStart=Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1);
    while(monthStart<end){
      const m=new Date(monthStart);
      const next=Date.UTC(m.getUTCFullYear(),m.getUTCMonth()+1,1);
      const monthEnd=next-MINUTE;
      if(monthEnd>end && (!test || monthEnd-end>3*86400000))break;
      const startTime=new Date(Math.max(monthStart,Math.ceil(start/MINUTE)*MINUTE)).toISOString();
      const endTime=new Date(Math.min(monthEnd,Math.floor(end/MINUTE)*MINUTE)).toISOString();
      if(endTime>startTime)months.set(new Date(monthStart).toISOString(),{startTime,endTime});
      monthStart=next;
    }
  }
  return [...months.values()].sort((a,b)=>b.startTime.localeCompare(a.startTime));
}

export function pickPracticeMonth(pool: PracticeMonth[], history: string[], choose = randomInt): PracticeMonth | null {
  if(![3,PRACTICE_POOL_SIZE].includes(pool.length)||new Set(pool.map(m=>m.startTime)).size!==pool.length)return null;
  const used=new Set(history.slice(history.length-history.length%pool.length));
  const remaining=pool.filter(m=>!used.has(m.startTime));
  if(!remaining.length)return null;
  return remaining[choose(remaining.length)] ?? null;
}
