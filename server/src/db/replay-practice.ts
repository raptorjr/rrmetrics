import type { Db } from './connection';
import { randomInt } from 'node:crypto';
import { baseCoverage, coversRange, isRegularClosure, type HistoricalDataset } from '../../../shared/historicalCoverage';

export type PracticeMonth = { startTime: string; endTime: string };
export const PRACTICE_POOL_SIZE = 12;
const MINUTE = 60_000;
// Must match the execution engine's explicitly supported contract specs.
export const PRACTICE_INSTRUMENTS = ['ES','GC','MES','MGC','MNQ','NQ'] as const;
export type PracticeMarketChoice = { instruments:string[]; months:PracticeMonth[] };
type Coverage = ReturnType<typeof replayCoverage>;

export function replayCoverage(db: Db, owner: string) {
  const datasets = db.prepare(`SELECT d.instrument,d.source_symbol,d.timeframe,d.start_time,d.end_time,d.data_kind
    FROM market_data_file_datasets d JOIN market_data_files f ON f.id=d.file_id AND f.user_id=d.user_id
    WHERE d.user_id=? AND f.import_status='ready' AND d.data_kind='ohlcv'`).all(owner) as HistoricalDataset[];
  return baseCoverage(datasets);
}
export function replayRangeCovered(db: Db, owner: string, range: PracticeMonth, test=false) {
  return coverageIncludes(replayCoverage(db,owner),range,test?['MNQ']:[]);
}
export function coverageIncludes(coverage:Coverage,range:PracticeMonth,instruments:string[]){
  const eligible=new Set(coverage.filter(m=>m.ranges.some(r=>coversRange(r,Date.parse(range.startTime),Date.parse(range.endTime)))).map(m=>m.instrument));
  return instruments.length?instruments.every(i=>eligible.has(i)):eligible.size>0;
}

// Metadata-only eligibility. Regular closures at month edges may be clipped;
// unknown holidays and internal gaps are not inferred from catalogue metadata.
export function availablePracticeMonths(db: Db, owner: string, test=false): PracticeMonth[] {
  return commonMonths(monthCandidates(replayCoverage(db,owner),test),[]);
}
// Keep alternatives for each root and exact contract coverage. Combining the
// longest range independently for each market can miss a valid intersection.
function monthCandidates(coverage:Coverage,test=false){
  const months=new Map<string,Map<string,{start:number;end:number}[]>>();
  const day=86400000;
  for(const market of coverage) {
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
          const key=new Date(monthStart).toISOString();
          const byInstrument=months.get(key)??new Map<string,{start:number;end:number}[]>();
          const candidates=byInstrument.get(market.instrument)??[];
          candidates.push({start:clippedStart,end:clippedEnd});
          byInstrument.set(market.instrument,candidates);months.set(key,byInstrument);
        }
        monthStart=next;
      }
    }
  }
  return months;
}

function commonMonths(candidates:ReturnType<typeof monthCandidates>,instruments:string[]):PracticeMonth[]{
  const result:PracticeMonth[]=[];
  for(const byInstrument of candidates.values()){
    const required=instruments.length?instruments:[...byInstrument.keys()];
    const groups=required.map(i=>byInstrument.get(i)??[]);
    if(instruments.length&&groups.some(g=>!g.length))continue;
    let best:{start:number;end:number}|null=null;
    const consider=(start:number,end:number)=>{if(end>start&&(!best||end-start>best.end-best.start||(end-start===best.end-best.start&&start<best.start)))best={start,end};};
    if(!instruments.length){for(const g of groups)for(const r of g)consider(r.start,r.end);}
    else{
      // Any intersection begins at a candidate's start. At each possible
      // start, choose the furthest end covering it per required instrument.
      const starts=new Set(groups.flatMap(g=>g.map(r=>r.start)));
      for(const start of starts){let end=Infinity;for(const g of groups){let longest=-Infinity;for(const r of g)if(r.start<=start)longest=Math.max(longest,r.end);end=Math.min(end,longest);}consider(start,end);}
    }
    const selected=best as {start:number;end:number}|null;
    if(selected)result.push({startTime:new Date(selected.start).toISOString(),endTime:new Date(selected.end).toISOString()});
  }
  return result.sort((a,b)=>b.startTime.localeCompare(a.startTime));
}

export function practiceMarketChoices(db:Db,owner:string){
  const coverage=replayCoverage(db,owner);
  const imported=PRACTICE_INSTRUMENTS.filter(i=>coverage.some(m=>m.instrument===i));
  const candidates=monthCandidates(coverage);
  const choices:PracticeMarketChoice[]=[];
  // Six supported instruments => at most 63 subsets. Keep only maximal viable
  // combinations; a smaller subset is unnecessary when a superset works.
  for(let bits=1;bits<(1<<imported.length);bits++){
    const instruments=imported.filter((_,i)=>bits&(1<<i));
    const months=commonMonths(candidates,instruments);
    if(months.length>=PRACTICE_POOL_SIZE)choices.push({instruments,months});
  }
  const maximal=choices.filter(c=>!choices.some(other=>other.instruments.length>c.instruments.length&&c.instruments.every(i=>other.instruments.includes(i))))
    .sort((a,b)=>b.instruments.length-a.instruments.length||b.months.length-a.months.length||a.instruments.join(',').localeCompare(b.instruments.join(',')));
  return {imported,choices:maximal,automatic:maximal.length===1&&maximal[0].instruments.length===imported.length?maximal[0]:null,
    availableMonths:Math.max(0,...imported.map(i=>commonMonths(candidates,[i]).length)),testMonths:commonMonths(monthCandidates(coverage,true),['MNQ']).length};
}

export function pickPracticeMonth(pool: PracticeMonth[], history: string[], choose = randomInt): PracticeMonth | null {
  if(![3,PRACTICE_POOL_SIZE].includes(pool.length)||new Set(pool.map(m=>m.startTime)).size!==pool.length)return null;
  const used=new Set(history.slice(history.length-history.length%pool.length));
  const remaining=pool.filter(m=>!used.has(m.startTime));
  if(!remaining.length)return null;
  return remaining[choose(remaining.length)] ?? null;
}
