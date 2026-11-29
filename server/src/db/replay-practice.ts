import type { Db } from './connection';
import { randomInt } from 'node:crypto';

export type PracticeMonth = { startTime: string; endTime: string };
export const PRACTICE_POOL_SIZE = 12;
const MINUTE = 60_000;
import { baseCoverage, coversRange, isRegularClosure, type HistoricalDataset } from '../../../shared/historicalCoverage';

export function replayCoverage(db: Db, owner: string) {
  const datasets = db.prepare(`SELECT d.instrument,d.source_symbol,d.timeframe,d.start_time,d.end_time,d.data_kind
    FROM market_data_file_datasets d JOIN market_data_files f ON f.id=d.file_id AND f.user_id=d.user_id
    WHERE d.user_id=? AND f.import_status='ready' AND d.data_kind='ohlcv'`).all(owner) as HistoricalDataset[];
  return baseCoverage(datasets);
}
export function replayRangeCovered(db: Db, owner: string, range: PracticeMonth, test=false) {
  return replayCoverage(db,owner).some(m=>(!test || m.instrument==='MNQ') && m.ranges.some(r=>coversRange(r,Date.parse(range.startTime),Date.parse(range.endTime))));
}

// Metadata-only eligibility. Regular closures at month edges may be clipped;
// unknown holidays and internal gaps are not inferred from catalogue metadata.
export function availablePracticeMonths(db: Db, owner: string, test=false): PracticeMonth[] {
  const months=new Map<string,PracticeMonth>();
  const day=86400000;
  for(const market of replayCoverage(db,owner)) {
    if(test && market.instrument!=='MNQ')continue;
    for(const {start,end} of market.ranges) {
      const date=new Date(start);
      let monthStart=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1);
      while(monthStart<end){
        const m=new Date(monthStart);
        const next=Date.UTC(m.getUTCFullYear(),m.getUTCMonth()+1,1);
        const monthEnd=next-MINUTE;
        const clippedStart=Math.max(monthStart,Math.ceil(start/MINUTE)*MINUTE);
        const clippedEnd=Math.min(monthEnd,Math.floor(end/MINUTE)*MINUTE);
        const startOk=clippedStart===monthStart || isRegularClosure(market.instrument,monthStart,start-market.seconds*1000) || (test && clippedStart-monthStart<=3*day);
        const endOk=clippedEnd===monthEnd || isRegularClosure(market.instrument,end+market.seconds*1000,monthEnd) || (test && monthEnd-clippedEnd<=7*day);
        if(startOk && endOk && clippedEnd>clippedStart && (!test || clippedEnd-clippedStart >= (monthEnd-monthStart)*.75)){
          const candidate={startTime:new Date(clippedStart).toISOString(),endTime:new Date(clippedEnd).toISOString()};
          const key=new Date(monthStart).toISOString(), previous=months.get(key);
          const length=(r:PracticeMonth)=>Date.parse(r.endTime)-Date.parse(r.startTime);
          if(!previous || length(candidate)>length(previous) || (length(candidate)===length(previous) && candidate.startTime<previous.startTime))months.set(key,candidate);
        }
        monthStart=next;
      }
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
