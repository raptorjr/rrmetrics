import type {Db} from '../db/connection';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {OPTIONS,DEFAULT_FILTERS,validateFilters,matchesEvent,type Filters} from '../../../shared/economicCalendar.js';
const require=createRequire(import.meta.url);
const csv=require('papaparse') as {parse:(text:string,options:object)=>{data:string[][];errors:unknown[]}};
export const FEED_URL='https://nfs.faireconomy.media/ff_calendar_thisweek.json';
export const HOUR=3600000,MAX_ARCHIVE=32*1024*1024;
type Event={id:string;scheduledMs:number;title:string;currency:string;impact:string;category:string;forecast:string|null;previous:string|null;actual:string|null;source:'weekly'|'archive';archiveId:string|null};
const text=(v:unknown,max=300)=>typeof v==='string'&&v.trim().length<=max?v.trim():null;
const impactOf=(v:unknown)=>({high:'high',red:'high',h:'high',medium:'medium',orange:'medium',m:'medium',low:'low',yellow:'low',l:'low','non-economic':'non-economic','non economic':'non-economic',holiday:'non-economic',gray:'non-economic',grey:'non-economic',n:'non-economic'} as Record<string,string>)[String(v).trim().toLowerCase()];
export function classify(title:string){
 if(/speech|speaks|testif|press conference|remarks/i.test(title))return 'Speeches';
 if(/central bank|interest rate|fomc|monetary policy|rate decision|official bank rate|cash rate/i.test(title))return 'Central Bank';
 if(/\b(cpi|ppi|pce|inflation|price index|price indices)\b/i.test(title))return 'Inflation';
 if(/employment|jobless|payroll|unemployment|claimant|job openings|jolts|average hourly earnings/i.test(title))return 'Employment';
 if(/housing|home sales|house price|building permits|mortgage|construction starts/i.test(title))return 'Housing';
 if(/bond|treasury auction|\bauction\b/i.test(title))return 'Bonds';
 if(/consumer confidence|consumer sentiment|consumer survey/i.test(title))return 'Consumer Surveys';
 if(/\bpmi\b|\bism\b|business confidence|business survey|manufacturing index/i.test(title))return 'Business Surveys';
 if(/\bgdp\b|retail sales|industrial production|trade balance|factory orders|durable goods|personal spending|personal income/i.test(title))return 'Growth';
 return 'Misc';
}
function event(row:{title:unknown;currency:unknown;impact:unknown;timestamp:unknown;forecast?:unknown;previous?:unknown;actual?:unknown;archiveId?:unknown},source:Event['source']):Event{
 const title=text(row.title),rawCurrency=text(row.currency,10)?.toUpperCase(),currency=rawCurrency==='ALL'?'GLOBAL':rawCurrency,impact=impactOf(row.impact);
 const stamp=typeof row.timestamp==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(row.timestamp)?Date.parse(row.timestamp):NaN;
 if(!title||!currency||!OPTIONS.currencies.includes(currency)||!OPTIONS.impacts.includes(impact)||!Number.isFinite(stamp)||stamp<Date.UTC(2006,11,31)||stamp>Date.UTC(2100,0,1))throw Error('Invalid event fields or timestamp');
 const id=createHash('sha256').update(JSON.stringify([currency,title.toLowerCase().replace(/\s+/g,' '),stamp])).digest('hex');
 return {id,scheduledMs:stamp,title,currency,impact,category:classify(title),forecast:text(row.forecast,100)||null,previous:text(row.previous,100)||null,actual:text(row.actual,100)||null,source,archiveId:text(row.archiveId,64)||null};
}
export function parseWeekly(value:unknown):Event[]{
 if(!Array.isArray(value)||value.length===0||value.length>3000)throw Error('Invalid or empty weekly feed');
 return value.map(row=>{if(!row||typeof row!=='object')throw Error('Invalid weekly event');return event({title:row.title,currency:row.country,impact:row.impact,timestamp:row.date,forecast:row.forecast,previous:row.previous},'weekly');});
}
// The archive author publishes identical CSV columns in two different time
// zones. A naive timestamp cannot identify the zone from its value alone.
export function isUtcArchiveFilename(name:unknown):boolean{
 return typeof name==='string'&&name.length<=255&&!/[\\/\r\n]/.test(name)&&/\bUTC(?: \(\d+\))?\.csv$/i.test(name)&&!/\bNYC\b/i.test(name);
}
export function parseArchive(input:string):Event[]{
 const parsed=csv.parse(input.replace(/^\uFEFF/,''),{skipEmptyLines:'greedy',delimiter:','});
 if(parsed.errors.length||!parsed.data.length||parsed.data.length>250001)throw Error('Invalid CSV or too many rows');
 const first=parsed.data[0];
 // Hanover's chronological UTC export is headerless, with 13 quoted fields:
 // date, time, currency, impact, description, actual, forecast, previous,
 // revised previous, event ID, group ID, and two result-direction flags.
 const headerless=first.length===13&&/^\d{4}\.\d{2}\.\d{2}$/.test(first[0])&&/^\d{2}:\d{2}$/.test(first[1]);
 const headers=headerless?['date','time','currency','impact','description','actual','forecast','previous','revised previous','ff event id','group id','actual flag','revision flag']:first.map(s=>s.trim().toLowerCase().replace(/#\s*$/,'').trim());
 if(['date','time','currency','impact','description'].some(k=>!headers.includes(k))||!headerless&&parsed.data.length<2)throw Error('Use the Hanover chronological UTC CSV (13 fields, or a supported header row)');
 const get=(row:string[],name:string)=>row[headers.indexOf(name)];
 return parsed.data.slice(headerless?0:1).map((row,i)=>{
  try{
   if(headerless&&(row.length!==13||!/^\d+$/.test(row[9])||!/^\d+$/.test(row[10])))throw Error('Invalid Hanover 13-field record');
   const date=get(row,'date')?.trim().replace(/[./]/g,'-'),time=get(row,'time')?.trim();
   if(!date||!time||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}(?::\d{2})?$/.test(time))throw Error('Expected YYYY-MM-DD and HH:mm UTC');
   const timestamp=date+'T'+(time.length===5?time+':00':time)+'Z';
   if(!Number.isFinite(Date.parse(timestamp))||new Date(timestamp).toISOString().slice(0,19)!==timestamp.slice(0,19))throw Error('Invalid UTC date');
   return event({title:get(row,'description'),currency:get(row,'currency'),impact:get(row,'impact'),timestamp,forecast:get(row,'forecast'),previous:get(row,'previous'),actual:get(row,'actual'),archiveId:get(row,'ff event id')},'archive');
  }catch(err){throw Error('CSV row '+(i+(headerless?1:2))+': '+(err instanceof Error?err.message:'Invalid event'));}
 });
}
export function readCalendarSettings(db:Db,owner:string){
 const row=db.prepare('SELECT filters_json,feed_enabled FROM economic_calendar_preferences WHERE user_id=?').get(owner) as {filters_json:string;feed_enabled:number}|undefined;
 const filters=row?validateFilters(JSON.parse(row.filters_json)):DEFAULT_FILTERS;
 if(!filters)throw Error('Invalid calendar preferences');
 return {filters,feedEnabled:row?.feed_enabled===1};
}
export function saveCalendarSettings(db:Db,owner:string,input:unknown){
 if(!input||typeof input!=='object')return null;
 const body=input as {filters?:unknown;feedEnabled?:unknown};
 const filters=validateFilters(body.filters);
 if(!filters||typeof body.feedEnabled!=='boolean')return null;
 db.prepare('INSERT INTO economic_calendar_preferences VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET filters_json=excluded.filters_json,feed_enabled=excluded.feed_enabled').run(owner,JSON.stringify(filters),body.feedEnabled?1:0);
 return readCalendarSettings(db,owner);
}
export function storeEvents(db:Db,owner:string,events:Event[],now=Date.now()){
 return db.transaction(()=>{
  const upsert=db.prepare(`INSERT INTO economic_calendar_events(user_id,id,scheduled_ms,title,currency,impact,category,forecast,previous,actual,source,archive_id,first_seen_ms,last_seen_ms,inactive,weekly_seen)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?) ON CONFLICT(user_id,id) DO UPDATE SET
  title=excluded.title,impact=CASE WHEN economic_calendar_events.source='archive' AND excluded.source='weekly' THEN economic_calendar_events.impact ELSE excluded.impact END,
  category=excluded.category,forecast=COALESCE(excluded.forecast,economic_calendar_events.forecast),previous=COALESCE(excluded.previous,economic_calendar_events.previous),
  actual=COALESCE(excluded.actual,economic_calendar_events.actual),source=CASE WHEN economic_calendar_events.source='archive' THEN 'archive' ELSE excluded.source END,
  archive_id=COALESCE(excluded.archive_id,economic_calendar_events.archive_id),last_seen_ms=excluded.last_seen_ms,inactive=0,
  weekly_seen=MAX(economic_calendar_events.weekly_seen,excluded.weekly_seen,CASE WHEN economic_calendar_events.source='weekly' THEN 1 ELSE 0 END)`);
  for(const v of events)upsert.run(owner,v.id,v.scheduledMs,v.title,v.currency,v.impact,v.category,v.forecast,v.previous,v.actual,v.source,v.archiveId,now,now,v.source==='weekly'?1:0);
  return events.length;
 })();
}
export function importArchiveEvents(db:Db,owner:string,events:Event[],now=Date.now()){
 return db.transaction(()=>{
  if(!events.length||events.some(event=>event.source!=='archive'))throw Error('Invalid archive import');
  const imported=storeEvents(db,owner,events,now);
  db.prepare('INSERT INTO economic_calendar_archive_state(user_id,last_import_ms) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET last_import_ms=excluded.last_import_ms').run(owner,now);
  return imported;
 })();
}
export function calendarStatus(db:Db,owner:string){
 const range=db.prepare('SELECT count(*) AS count,min(scheduled_ms) AS earliest,max(scheduled_ms) AS latest FROM economic_calendar_events WHERE user_id=? AND inactive=0').get(owner) as {count:number;earliest:number|null;latest:number|null};
 const state=db.prepare('SELECT last_success_ms AS lastSuccess,next_attempt_ms AS nextAttempt,error FROM economic_calendar_source_state WHERE user_id=?').get(owner) as {lastSuccess:number|null;nextAttempt:number;error:string|null}|undefined;
 // Primary source remains archive when merged; weekly_seen independently
 // records feed membership so both source panels remain truthful.
 const sources=db.prepare(`SELECT 'archive' AS source,count(*) AS count,min(scheduled_ms) AS earliest,max(scheduled_ms) AS latest FROM economic_calendar_events WHERE user_id=? AND inactive=0 AND source='archive'
 UNION ALL SELECT 'weekly' AS source,count(*) AS count,min(scheduled_ms) AS earliest,max(scheduled_ms) AS latest FROM economic_calendar_events WHERE user_id=? AND inactive=0 AND (source='weekly' OR weekly_seen=1)`).all(owner,owner) as {source:string;count:number;earliest:number|null;latest:number|null}[];
 const archive=db.prepare('SELECT last_import_ms AS lastImport FROM economic_calendar_archive_state WHERE user_id=?').get(owner) as {lastImport:number}|undefined;
 return {...range,sources,lastImport:archive?.lastImport??null,lastSuccess:state?.lastSuccess??null,nextAttempt:state?.nextAttempt??null,error:state?.error??null};
}
export function calendarEvents(db:Db,owner:string,start:number,end:number,filters:Filters=readCalendarSettings(db,owner).filters){
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=end||end-start>35*86400000)throw Error('Invalid calendar range');
 const rows=db.prepare('SELECT id,scheduled_ms AS scheduledMs,title,currency,impact,category,forecast,previous,actual,source,first_seen_ms AS firstSeenMs FROM economic_calendar_events WHERE user_id=? AND inactive=0 AND scheduled_ms>=? AND scheduled_ms<? ORDER BY scheduled_ms,id LIMIT 10001').all(owner,start,end) as (Event&{firstSeenMs:number})[];
 if(rows.length>10000)throw Error('Too many calendar events');
 return rows.filter(row=>matchesEvent(row,filters));
}
// Group all stored events by the same New York civil date as journal cells,
// before filtering. Return counts only; this is coverage, not a guarantee of completeness.
export function calendarCoverage(db:Db,owner:string,start:number,end:number){
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=end||end-start>35*86400000)throw Error('Invalid calendar range');
 const rows=db.prepare('SELECT scheduled_ms AS ms FROM economic_calendar_events WHERE user_id=? AND inactive=0 AND scheduled_ms>=? AND scheduled_ms<? ORDER BY scheduled_ms LIMIT 10001').all(owner,start,end) as {ms:number}[];
 if(rows.length>10000)throw Error('Too many calendar events');
 const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
 const counts:Record<string,number>={};
 for(const {ms} of rows){const parts=Object.fromEntries(formatter.formatToParts(ms).map(p=>[p.type,p.value]));const key=parts.year+'-'+parts.month+'-'+parts.day;counts[key]=(counts[key]??0)+1;}
 return counts;
}
export async function boundedText(response:Response,limit:number){
 const reader=response.body?.getReader();if(!reader)throw Error('Missing response body');
 const chunks:Uint8Array[]=[];let bytes=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit)throw Error('Calendar file exceeds size limit');chunks.push(value);}return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
const busy=new Set<string>();
export async function collectWeekly(db:Db,owner:string,fetcher:typeof fetch=fetch,now=Date.now()){
 if(busy.has(owner)||!readCalendarSettings(db,owner).feedEnabled||(calendarStatus(db,owner).nextAttempt??0)>now)return false;
 busy.add(owner);
 const update=db.prepare('INSERT INTO economic_calendar_source_state(user_id,next_attempt_ms,error) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET next_attempt_ms=excluded.next_attempt_ms,error=excluded.error');
 let next=now+HOUR;
 try{
  update.run(owner,next,null);
  const response=await fetcher(FEED_URL,{signal:AbortSignal.timeout(20000),redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok){
   const retry=response.headers.get('Retry-After'),ms=retry&&/^\d+$/.test(retry)?Number(retry)*1000:retry?Date.parse(retry)-now:0;
   if(Number.isFinite(ms))next=Math.max(next,now+ms);
   throw Error('Weekly feed returned HTTP '+response.status);
  }
  const rows=parseWeekly(JSON.parse(await boundedText(response,1024*1024)));
  if(rows.some(row=>Math.abs(row.scheduledMs-now)>10*86400000))throw Error('Weekly feed is outside expected date range');
  if(!readCalendarSettings(db,owner).feedEnabled)return false;
  db.transaction(()=>{
   const earliest=Math.min(...rows.map(r=>r.scheduledMs)),latest=Math.max(...rows.map(r=>r.scheduledMs));
   const ids=new Set(rows.map(r=>r.id));
   const upcoming=db.prepare("SELECT id FROM economic_calendar_events WHERE user_id=? AND source='weekly' AND scheduled_ms>? AND scheduled_ms>=? AND scheduled_ms<=?").all(owner,now,earliest,latest) as {id:string}[];
   const hide=db.prepare('UPDATE economic_calendar_events SET inactive=1 WHERE user_id=? AND id=?');
   for(const row of upcoming)if(!ids.has(row.id))hide.run(owner,row.id);
   storeEvents(db,owner,rows,now);
   db.prepare('UPDATE economic_calendar_source_state SET last_success_ms=?,error=NULL WHERE user_id=?').run(now,owner);
  })();
  return true;
 }catch(err){update.run(owner,next,err instanceof Error&&/^Weekly feed/.test(err.message)?err.message:'Weekly calendar refresh failed. Retaining last saved data.');return false;}
 finally{busy.delete(owner);}
}
export async function pollEconomicCalendar(db:Db){
 const owners=db.prepare('SELECT user_id FROM economic_calendar_preferences WHERE feed_enabled=1').all() as {user_id:string}[];
 for(const {user_id} of owners)await collectWeekly(db,user_id);
}
