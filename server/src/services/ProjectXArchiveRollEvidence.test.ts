import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initializeProjectXArchive,selectArchiveDelivery,readArchivedCandles,setArchiveCollectionEnabled} from '../db/projectx-candle-archive';
import {followSelectedArchiveRoots} from './ProjectXArchiveDiscovery';
import {analyzeArchiveDailyOverlap,collectArchiveRollEvidence,dueArchiveRollEvidence} from './ProjectXArchiveRollEvidence';
import type {ChartContract} from './ProjectXChartMirror';
import type {ArchivePermit} from './ProjectXArchiveCollector';
const day=86400000,at=Date.parse('2026-11-25T12:00Z'),old='CON.F.US.MGC.Z26',next='CON.F.US.MGC.G27';
const t=(s:string)=>Date.parse(s+'T00:00:00Z')/1000;
const sample=(s:string,close:number,volume:number)=>({time:t(s),close,volume});
const a=[sample('2026-11-24',100,300),sample('2026-11-25',101,100)],b=[sample('2026-11-24',128.9,100),sample('2026-11-25',130,400)];
test('candidate date and previous-close tick gap follow observed volume crossover, not catalogue observation time',()=>{
 const r=analyzeArchiveDailyOverlap(a,b,.1);
 assert.equal(r.decision,'unique-candidate');assert.equal(r.candidates[0].crossoverTime,t('2026-11-25'));assert.equal(r.candidates[0].previousCloseGapTicks,289);assert.equal(r.chartApproved,false);
 assert.equal(analyzeArchiveDailyOverlap(a,[b[1]],.1).decision,'no-observed-crossover');
 assert.equal(analyzeArchiveDailyOverlap(a,[{...b[0],close:128.91},b[1]],.1).decision,'invalid-anchor');
 assert.equal(analyzeArchiveDailyOverlap([...a,sample('2026-11-26',102,500),sample('2026-11-27',103,100)],[...b,sample('2026-11-26',131,100),sample('2026-11-27',132,600)],.1).decision,'ambiguous');
 assert.throws(()=>analyzeArchiveDailyOverlap(a,[{...b[0],time:b[0].time+3600},b[1]],.1),/session labels/);
});
test('bounded daily evidence is collected in two separate polls only for an observed enrolled transition, survives restart and does not activate charts',async()=>{
 const db=new Database(':memory:');initializeProjectXArchive(db);
 try{
  const contract=(id:string):ChartContract=>({id,name:id,description:id,tickSize:.1,tickValue:1,activeContract:true,symbolId:null});
  selectArchiveDelivery(db,'owner','connection',contract(old),at-day);
  followSelectedArchiveRoots(db,'owner','connection',[contract(old)],at-day);
  followSelectedArchiveRoots(db,'owner','connection',[contract(next)],at);
  let now=at,calls:string[]=[],releases=0,authorized=true;
  const acquire=async():Promise<ArchivePermit>=>({token:'fixture',authorized:async()=>authorized,release:()=>{releases++;},backoff:()=>{},rejectToken:()=>{}});
  const read=async(_token:string,id:string,start:number,end:number)=>{calls.push(id);return {contractId:id,timeframe:'1d',requestedFrom:start,requestedUntil:end,receivedAt:now,sourceLimitReached:false,bars:(id===old?a:b).map(x=>({...x,open:x.close,high:x.close+1,low:x.close-1}))};};
  assert.equal(await collectArchiveRollEvidence(db,acquire,read,()=>now),false);
  now+=4*day;
  assert.equal(await collectArchiveRollEvidence(db,acquire,read,()=>now),true);assert.deepEqual(calls,[old]);
  initializeProjectXArchive(db);
  assert.equal(dueArchiveRollEvidence(db,now)[0].stage,'new');
  setArchiveCollectionEnabled(db,'owner','connection',false);
  assert.equal(await collectArchiveRollEvidence(db,acquire,read,()=>now),false);
  setArchiveCollectionEnabled(db,'owner','connection',true);
  assert.equal(await collectArchiveRollEvidence(db,acquire,read,()=>now),true);assert.deepEqual(calls,[old,next]);assert.equal(releases,2);
  assert.equal(await collectArchiveRollEvidence(db,acquire,read,()=>now),false);
  const report=JSON.parse((db.prepare('SELECT report FROM archive_roll_evidence').get() as {report:string}).report);
  assert.equal(report.decision,'unique-candidate');assert.equal(report.candidates[0].previousCloseGapTicks,289);assert.equal(report.chartApproved,false);
  assert.equal(readArchivedCandles(db,'owner','connection',old,'1d',now/1000).length,2);
  assert.equal(readArchivedCandles(db,'owner','connection',next,'1d',now/1000).length,2);
 }finally{db.close();}
});
