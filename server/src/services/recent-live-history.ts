// Seven-day local chart cache. Native REST evidence and observed stream
// evidence are deliberately separate. Never restore a live epoch or order price.
import type {Db} from '../db/connection';
import {getProjectXArchive} from '../db/projectx-candle-archive';
import type {ObservedMinuteSnapshot} from './observed-minute-cache';
export type RecentBar=ObservedMinuteSnapshot['bars'][number];
export type RecentScope={owner:string;sourceId:string;contractId:string;identity:string};
export type RecentPrefix={through:number;bars:RecentBar[];archiveStatus:string};
const MINUTE=60000;
export const RECENT_HISTORY_MS=7*86400000,RECENT_MAX_BARS=10080;
const floor=(t:number)=>Math.floor(t/MINUTE)*MINUTE;
const aligned=(t:number)=>Number.isSafeInteger(t)&&t>=0&&t%MINUTE===0;
const validBar=(b:RecentBar)=>!!b&&Number.isSafeInteger(b.time)&&b.time>=0&&b.time%60===0&&[b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)&&b.volume>=0&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close,b.high);
const key=(s:RecentScope)=>[s.owner,s.sourceId,s.contractId,s.identity];
const status=(v:string)=>['saved','unavailable','unsupported'].includes(v)?v:'unsupported';
export class RecentLiveHistory{
 constructor(private db:Db){
  db.exec(`CREATE TABLE IF NOT EXISTS live_recent_prefix(
   owner_id TEXT NOT NULL, source_id TEXT NOT NULL, contract_id TEXT NOT NULL, identity TEXT NOT NULL,
   through_ms INTEGER NOT NULL, bars_json TEXT NOT NULL, archive_status TEXT NOT NULL,
   PRIMARY KEY(owner_id,source_id,contract_id,identity)) WITHOUT ROWID;
   CREATE TABLE IF NOT EXISTS live_recent_observed(
   owner_id TEXT NOT NULL, source_id TEXT NOT NULL, contract_id TEXT NOT NULL, identity TEXT NOT NULL,
   time INTEGER NOT NULL, epoch TEXT NOT NULL, open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL,
   PRIMARY KEY(owner_id,source_id,contract_id,identity,time,epoch)) WITHOUT ROWID;
   CREATE INDEX IF NOT EXISTS live_recent_observed_time ON live_recent_observed(time);
   CREATE INDEX IF NOT EXISTS live_recent_prefix_through ON live_recent_prefix(through_ms);`);
 }
 readPrefix(scope:RecentScope,now:number):RecentPrefix|null{
  const row=this.db.prepare('SELECT through_ms AS through,bars_json AS json,archive_status AS archiveStatus FROM live_recent_prefix WHERE owner_id=? AND source_id=? AND contract_id=? AND identity=?').get(...key(scope)) as {through:number;json:string;archiveStatus:string}|undefined;
  if(!row||!aligned(row.through)||row.through>floor(now)||row.through<=now-RECENT_HISTORY_MS)return null;
  const bars=JSON.parse(row.json) as RecentBar[];
  if(!Array.isArray(bars)||bars.length>RECENT_MAX_BARS||bars.some((b,i)=>!validBar(b)||b.time*1000>=row.through||i>0&&bars[i-1].time>=b.time))return null;
  const recent=bars.filter(b=>b.time*1000>=floor(now-RECENT_HISTORY_MS));
  return recent.length?{through:row.through,bars:recent,archiveStatus:status(row.archiveStatus)}:null;
 }
 savePrefix(scope:RecentScope,p:RecentPrefix,now:number){
  if(!aligned(p.through)||p.through>floor(now)||!p.bars.length||p.bars.some((b,i)=>!validBar(b)||b.time*1000>=p.through||i>0&&p.bars[i-1].time>=b.time))return;
  const bars=p.bars.filter(b=>b.time*1000>=floor(now-RECENT_HISTORY_MS)).slice(-RECENT_MAX_BARS);
  if(!bars.length)return;
  this.db.prepare(`INSERT INTO live_recent_prefix VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_id,source_id,contract_id,identity) DO UPDATE SET through_ms=excluded.through_ms,bars_json=excluded.bars_json,archive_status=excluded.archive_status WHERE excluded.through_ms>=through_ms`).run(...key(scope),p.through,JSON.stringify(bars),status(p.archiveStatus));
 }
 checkpoint(scope:RecentScope,s:ObservedMinuteSnapshot,now:number){
  // The forming minute and subscription boundary are not complete evidence.
  // Retain observed bars under their own epoch, never in native_candles.
  if(s.invalid||s.capturedAtMs>now||!aligned(s.candidateFromMs))return;
  const bars=s.bars.filter(b=>validBar(b)&&b.time*1000>=Math.max(s.candidateFromMs,floor(now-RECENT_HISTORY_MS))&&b.time*1000+MINUTE<=s.capturedAtMs);
  const write=this.db.prepare(`INSERT INTO live_recent_observed VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,source_id,contract_id,identity,time,epoch) DO UPDATE SET open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume WHERE open<>excluded.open OR high<>excluded.high OR low<>excluded.low OR close<>excluded.close OR volume<>excluded.volume`);
  this.db.transaction(()=>{for(const b of bars)write.run(...key(scope),b.time,s.epoch,b.open,b.high,b.low,b.close,b.volume);})();
 }
 observed(scope:RecentScope,now:number){
  return this.db.prepare('SELECT time,epoch,open,high,low,close,volume FROM live_recent_observed WHERE owner_id=? AND source_id=? AND contract_id=? AND identity=? AND time>=? AND time<? ORDER BY time,epoch').all(...key(scope),floor(now-RECENT_HISTORY_MS)/1000,floor(now)/1000) as (RecentBar&{epoch:string})[];
 }
 prune(now:number){
  this.db.transaction(()=>{
   this.db.prepare('DELETE FROM live_recent_observed WHERE time<?').run(floor(now-RECENT_HISTORY_MS)/1000);
   this.db.prepare('DELETE FROM live_recent_prefix WHERE through_ms<=?').run(now-RECENT_HISTORY_MS);
  })();
 }
}
let instance:RecentLiveHistory|undefined;
export function recentLiveHistory(){return instance??=new RecentLiveHistory(getProjectXArchive());}
