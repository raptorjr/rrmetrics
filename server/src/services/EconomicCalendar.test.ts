import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {DEFAULT_FILTERS,OPTIONS} from '../../../shared/economicCalendar.js';
import {parseArchive,isUtcArchiveFilename,parseWeekly,storeEvents,importArchiveEvents,calendarEvents,calendarCoverage,calendarStatus,saveCalendarSettings,collectWeekly,HOUR,FEED_URL,readCalendarSettings} from './EconomicCalendar';
const now=Date.parse('2026-12-15T12:00:00Z');
const sample={title:'Core CPI m/m',country:'USD',date:'2026-12-15T08:30:00-05:00',impact:'High',forecast:'0.2%',previous:'0.3%'};
const csv='Date,Time,Currency,Impact,Description,Actual,Forecast,Previous,FF event ID#,Group ID#\n2026-12-15,13:30,USD,High,Core CPI m/m,0.1%,0.2%,0.3%,12,5\n';
function fixture(){
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 const schema=readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8');
 db.exec('CREATE TABLE profiles(id TEXT PRIMARY KEY); INSERT INTO profiles VALUES (\'one\'),(\'two\');');
 db.exec(schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS economic_calendar_preferences')));
 return db;
}
test('offset timestamps, UTC archive headers, impact and category normalization',()=>{
 const a=parseWeekly([sample])[0],b=parseArchive(csv)[0];
 assert.equal(a.scheduledMs,Date.parse('2026-12-15T13:30Z'));assert.equal(a.id,b.id);assert.equal(b.actual,'0.1%');assert.equal(b.category,'Inflation');
 assert.equal(parseWeekly([{...sample,country:'ALL',impact:'Holiday'}])[0].currency,'GLOBAL');
 assert.throws(()=>parseWeekly([{...sample,date:'2026-12-15T08:30:00'}]));
 assert.throws(()=>parseWeekly([{...sample,impact:'constructor'}]));
 assert.throws(()=>parseArchive(csv.replace('13:30','25:30')));
});
test('local archive and feed merge without losing actual values, owner and filters isolated',()=>{
 const db=fixture();try{
  assert.equal(readCalendarSettings(db,'one').feedEnabled,false);
  assert.ok(saveCalendarSettings(db,'one',{filters:DEFAULT_FILTERS,feedEnabled:true}));
  storeEvents(db,'one',parseArchive(csv),now);
  storeEvents(db,'one',parseWeekly([sample]),now+HOUR);
  assert.equal(calendarStatus(db,'one').count,1);
  assert.equal(calendarEvents(db,'one',now,now+86400000)[0].actual,'0.1%');
  assert.equal(calendarStatus(db,'two').count,0);
  saveCalendarSettings(db,'one',{filters:{...DEFAULT_FILTERS,currencies:[]},feedEnabled:true});
  assert.deepEqual(calendarEvents(db,'one',now,now+86400000),[]);
  assert.equal(calendarStatus(db,'one').count,1);
  assert.ok(saveCalendarSettings(db,'one',{filters:OPTIONS,feedEnabled:false}));
  assert.equal(calendarEvents(db,'one',now,now+86400000).length,1);
 }finally{db.close();}
});
test('collector uses one hourly download, preserves past events and handles retry and restart',async()=>{
 const db=fixture();try{
  let requests=0;
  const fetcher:typeof fetch=async(url)=>{assert.equal(url,FEED_URL);requests++;return new Response(JSON.stringify([sample]));};
  assert.equal(await collectWeekly(db,'one',fetcher,now),false);
  saveCalendarSettings(db,'one',{filters:DEFAULT_FILTERS,feedEnabled:true});
  assert.equal(await collectWeekly(db,'one',fetcher,now),true);
  assert.equal(await collectWeekly(db,'one',fetcher,now+1000),false);
  assert.equal(requests,1);
  const fail:typeof fetch=async()=>new Response('',{status:429,headers:{'Retry-After':'7200'}});
  assert.equal(await collectWeekly(db,'one',fail,now+HOUR),false);
  assert.equal(calendarStatus(db,'one').nextAttempt,now+3*HOUR);
  assert.equal(calendarStatus(db,'one').count,1);
  assert.equal(await collectWeekly(db,'one',fetcher,now+2*HOUR),false);
  assert.equal(await collectWeekly(db,'one',fetcher,now+3*HOUR),true);
  assert.equal(calendarStatus(db,'one').count,1);
  assert.equal(calendarStatus(db,'one').error,null);
 }finally{db.close();}
});

test('recognizes Hanover UTC file and browser duplicate download suffix without guessing ambiguous timezone',()=>{
 assert.equal(isUtcArchiveFilename('news_2007-01 to 2026-12 CSV; sorted date, time; UTC.csv'),true);
 assert.equal(isUtcArchiveFilename('news_2007-01 to 2026-12 CSV; sorted date, time; UTC (1).csv'),true);
 for(const name of ['news.csv','news; NYC.csv','news; NYC; UTC.csv','../UTC.csv','UTC.xml','UTC.csv.exe',null])assert.equal(isUtcArchiveFilename(name),false);
});

test('November archive appears in ordinary calendar queries after December feed, and coverage is independent of filters',()=>{
 const db=fixture();try{
  const historical=parseArchive(csv.replace('2026-12-15,13:30','2026-11-12,13:30'));
  storeEvents(db,'one',historical,now);storeEvents(db,'one',parseWeekly([sample]),now);
  const start=Date.UTC(2026,10,1)-86400000,end=Date.UTC(2026,11,1)+86400000;
  const rows=calendarEvents(db,'one',start,end);assert.equal(rows.length,1);assert.equal(rows[0].source,'archive');
  assert.deepEqual(calendarCoverage(db,'one',start,end),{'2026-11-12':1});
  saveCalendarSettings(db,'one',{filters:{...DEFAULT_FILTERS,currencies:[]},feedEnabled:true});assert.equal(calendarEvents(db,'one',start,end).length,0);
  assert.deepEqual(calendarCoverage(db,'one',start,end),{'2026-11-12':1});assert.deepEqual(calendarCoverage(db,'two',start,end),{});
  assert.equal(calendarStatus(db,'one').sources.find(s=>s.source==='archive')?.count,1);
  assert.equal(calendarStatus(db,'one').sources.find(s=>s.source==='weekly')?.count,1);
 }finally{db.close();}
});

test('real Hanover headerless 13-column UTC structure includes the first record and preceding UTC year boundary',()=>{
 const raw=['"2006.12.31","20:00","NZD","N","Fixture holiday","","","","","42117","395","0","0"','"2026.11.12","13:30","USD","H","Fixture CPI","0.1%","0.2%","0.3%","0.4%","151000","5","2","1"','"2026.12.11","19:00","All","M","Fixture meeting","","","","","157603","839","0","0"'].join('\r\n');
 const rows=parseArchive(raw);assert.equal(rows.length,3);assert.equal(rows[0].scheduledMs,Date.parse('2006-12-31T20:00Z'));assert.equal(rows[1].actual,'0.1%');assert.equal(rows[1].forecast,'0.2%');assert.equal(rows[1].previous,'0.3%');assert.equal(rows[1].archiveId,'151000');assert.equal(rows[2].currency,'GLOBAL');
 const db=fixture();try{storeEvents(db,'one',rows,now);storeEvents(db,'one',rows,now);assert.equal(calendarStatus(db,'one').count,3);assert.equal(calendarEvents(db,'one',Date.UTC(2026,10,1),Date.UTC(2026,11,1)).length,1);}finally{db.close();}
 assert.throws(()=>parseArchive(raw.replace('"151000"','"invalid"')),/CSV row 2/);
});

test('source counts and successful import time stay independent, overlapping events count once in combined total',()=>{
 const db=fixture();try{
  const weekly=parseWeekly([sample]),archive=parseArchive(csv);
  storeEvents(db,'one',weekly,now);
  let status=calendarStatus(db,'one');assert.equal(status.count,1);assert.equal(status.lastImport,null);assert.equal(status.sources.find(s=>s.source==='archive')?.count,0);assert.equal(status.sources.find(s=>s.source==='weekly')?.count,1);
  importArchiveEvents(db,'one',archive,now+1000);
  status=calendarStatus(db,'one');assert.equal(status.count,1);assert.equal(status.lastImport,now+1000);assert.equal(status.sources.find(s=>s.source==='archive')?.count,1);assert.equal(status.sources.find(s=>s.source==='weekly')?.count,1);
  storeEvents(db,'one',weekly,now+2000);assert.equal(calendarStatus(db,'one').lastImport,now+1000);
  assert.throws(()=>importArchiveEvents(db,'one',weekly,now+3000));assert.equal(calendarStatus(db,'one').lastImport,now+1000);
  importArchiveEvents(db,'two',archive,now);assert.equal(calendarStatus(db,'two').sources.find(s=>s.source==='weekly')?.count,0);
  storeEvents(db,'two',weekly,now+1000);assert.equal(calendarStatus(db,'two').count,1);assert.equal(calendarStatus(db,'two').sources.find(s=>s.source==='weekly')?.count,1);
 }finally{db.close();}
});
