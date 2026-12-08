import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {initializeProjectXArchive,selectArchiveDelivery,archiveProgress,readArchivedCandles,archiveCollectionStatus} from '../db/projectx-candle-archive';
import {compareDailyCandidateToReference} from '../db/projectx-market-registry';
import {followSelectedArchiveRoots} from './ProjectXArchiveDiscovery';
import {historicalDeliveryHypotheses,buildInitialDailyCandidate,collectInitialArchiveHistory,type ExactLookup} from './ProjectXInitialHistory';
import type {ChartContract} from './ProjectXChartMirror';
import type {ArchivePermit} from './ProjectXArchiveCollector';
const anchor='CON.F.US.MGC.G27',old='CON.F.US.MGC.Z26',thin='CON.F.US.MGC.F27',at=Date.parse('2026-12-08T12:00Z');
const t=(d:string)=>Date.parse(d+'T00:00:00Z')/1000;
const b=(d:string,close:number,volume:number)=>({time:t(d),close,volume});
const oldBars=[b('2026-11-24',100,300),b('2026-11-25',101,100)],newBars=[b('2026-11-24',128.9,100),b('2026-11-25',130,400)];
test('bounded hypotheses use exact full root, calendar month codes and year boundaries, not a product-specific delivery cycle',()=>{
 const ids=historicalDeliveryHypotheses(anchor);
 assert.equal(ids.length,13);assert.equal(ids[0],anchor);assert.equal(ids[1],thin);assert.equal(ids[2],old);assert.equal(ids.at(-1),'CON.F.US.MGC.G26');
 assert.deepEqual(historicalDeliveryHypotheses('CON.F.US.MGC'),[]);
 assert.equal(historicalDeliveryHypotheses('CON.F.US.MNQ.H2027')[3],'CON.F.US.MNQ.Z2026');
});
test('volume dominance skips a thin listed delivery and reconstructs additive daily segments',()=>{
 const ids=historicalDeliveryHypotheses(anchor);
 const r=buildInitialDailyCandidate(anchor,.1,ids,[{id:old,bars:oldBars},{id:anchor,bars:newBars},{id:thin,bars:[b('2026-11-24',120,10),b('2026-11-25',121,10)]}]);
 assert.deepEqual(r.segments,[{contractId:old,firstTradingDate:'2026-11-24',adjustmentTicks:289},{contractId:anchor,firstTradingDate:'2026-11-25',adjustmentTicks:0}]);
 assert.equal(r.transitions[0].gapTicks,289);assert.equal(r.chartApproved,false);
 const missing=buildInitialDailyCandidate(anchor,.1,ids,[{id:old,bars:[oldBars[0]]},{id:anchor,bars:newBars}]);
 assert.equal(missing.reason,'missing-adjacent-overlap');assert.equal(missing.segments.length,1);
});
test('initial discovery persists one bounded request per step, archives same-root daily data only and never enrolls speculative deliveries',async()=>{
 const db=new Database(':memory:');initializeProjectXArchive(db);
 try{
  const c=(id:string):ChartContract=>({id,name:id,description:id,tickSize:.1,tickValue:1,activeContract:id===anchor,symbolId:'F.US.MGC'});
  let calls=0;
  const acquire=async():Promise<ArchivePermit>=>({token:'fixture',authorized:async()=>true,release:()=>{},backoff:()=>{},rejectToken:()=>{}});
  const lookup=async(_token:string,id:string):Promise<ExactLookup>=>{calls++;return [anchor,old].includes(id)?{status:'available',contract:c(id)}:{status:'not-found'};};
  const read=async(_token:string,id:string,start:number,end:number)=>{calls++;return {contractId:id,timeframe:'1d',requestedFrom:start,requestedUntil:end,receivedAt:at,sourceLimitReached:false,bars:(id===anchor?newBars:oldBars).map(x=>({...x,open:x.close,high:x.close+1,low:x.close-1}))};};
  assert.equal(await collectInitialArchiveHistory(db,acquire,lookup,read,()=>at),false);
  selectArchiveDelivery(db,'owner','connection',c(anchor),at);
  followSelectedArchiveRoots(db,'owner','connection',[c(anchor)],at);
  for(let i=0;i<15;i++){const before=calls;assert.equal(await collectInitialArchiveHistory(db,acquire,lookup,read,()=>at),true);assert.equal(calls,before+1);}
  initializeProjectXArchive(db);
  assert.equal(await collectInitialArchiveHistory(db,acquire,lookup,read,()=>at),false);
  assert.equal(archiveProgress(db,'owner','connection',old),null);
  assert.equal(readArchivedCandles(db,'owner','connection',old,'1d',at/1000).length,2);
  const report=JSON.parse((db.prepare('SELECT report FROM archive_initial_history').get() as {report:string}).report);
  assert.equal(report.segments.length,2);assert.equal(report.segments[0].adjustmentTicks,289);assert.equal(report.chartApproved,false);
  assert.equal(archiveCollectionStatus(db,'owner','connection').initialHistory?.[0].report.segments.length,2);
  assert.deepEqual(archiveCollectionStatus(db,'other','connection').initialHistory,[]);
  assert.equal(archiveCollectionStatus(db,'owner','connection',anchor).initialHistory,undefined);
 }finally{db.close();}
});

test('reference comparison clips an extended candidate at the independently verified start without approving unverified history',()=>{
 const root='CON.F.US.MGC.',segments=[
  {contractId:root+'M26',firstTradingDate:'2026-03-01',adjustmentTicks:1200},
  {contractId:root+'Q26',firstTradingDate:'2026-05-27',adjustmentTicks:883},
  {contractId:root+'Z26',firstTradingDate:'2026-07-29',adjustmentTicks:289},
  {contractId:root+'G27',firstTradingDate:'2026-11-25',adjustmentTicks:0}
 ];
 const report={anchor,tickSize:.1,segments,searchEndExclusive:'2026-12-08T00:00:00.000Z',lastObservedDate:'2026-12-07'};
 const result=compareDailyCandidateToReference(report);
 assert.equal(result?.status,'matched-reference-map');assert.equal(result?.chartApproved,false);assert.equal(result?.intradayBoundariesVerified,false);
 assert.equal(compareDailyCandidateToReference({...report,segments:segments.slice(2)})?.status,'insufficient-or-incompatible');
 assert.equal(compareDailyCandidateToReference({...report,segments:segments.map(s=>s.contractId===old?{...s,adjustmentTicks:290}:s)})?.status,'different-reference-map');
 assert.equal(compareDailyCandidateToReference({...report,segments:segments.map(s=>s.contractId===old?{...s,firstTradingDate:'2026-07-30'}:s)})?.status,'different-reference-map');
 assert.equal(compareDailyCandidateToReference({...report,lastObservedDate:'2026-11-15'})?.status,'insufficient-or-incompatible');
 assert.equal(compareDailyCandidateToReference({...report,anchor:'CON.F.US.MES.Z26'}),null);
});
