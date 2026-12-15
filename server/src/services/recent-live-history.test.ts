import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {RecentLiveHistory,RECENT_HISTORY_MS} from './recent-live-history';
import {WarmChartBaselines} from './warm-chart-baselines';
import {ObservedMinuteCache} from './observed-minute-cache';
const scope={owner:'owner',sourceId:'source',contractId:'MGC',identity:'identity'};
const bar=(time:number,price:number,volume=1)=>({time,open:price,high:price,low:price,close:price,volume});
test('seven-day evidence survives SQLite reopen, preserves distinct provenance and never restores credentials',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-recent-')),file=path.join(dir,'history.sqlite');
 let db=new Database(file);
 try{
  const start=Date.parse('2026-12-09T16:00:00Z'),now=start+180000,s=new ObservedMinuteCache('epoch',start-60000);
  let store=new RecentLiveHistory(db),warm=new WarmChartBaselines(()=>store);
  const old={...scope,version:'secret-old-token'},first=bar(start/1000-60,99,20);
  warm.remember(old,{contractId:'MGC',requestedEndAt:start,receivedAt:start,bars:[first]},'saved',true);
  s.add([{epoch:'epoch',sequence:1,ms:start+1000,price:100,volume:5},{epoch:'epoch',sequence:2,ms:now-1000,price:101,volume:3}],now);
  store.checkpoint(scope,s.snapshot(now),now);
  assert.deepEqual(store.observed(scope,now).map(b=>[b.time,b.volume,b.epoch]),[[start/1000,5,'epoch'],[(now-60000)/1000,3,'epoch']]);
  assert.equal(store.observed({...scope,owner:'other'},now).length,0);
  db.close();db=new Database(file);store=new RecentLiveHistory(db);warm=new WarmChartBaselines(()=>store);
  const current={...scope,version:'new-token'};
  assert.deepEqual(warm.planRepair(current,null,now+10000),{start,end:now});
  assert.equal(warm.planRepair({...current,identity:'other'},null,now+10000),null);
  assert.equal(warm.read(current,null),null,'persisted stream must not masquerade as current relay');
  const p=warm.planRepair(current,null,now+10000)!;
  const confirmed=bar(start/1000,100,8);
  assert.equal(warm.commitRepair(current,p,{contractId:'MGC',timeframe:'1m',requestedFrom:start,requestedUntil:now,receivedAt:now+10000,sourceLimitReached:false,bars:[confirmed]},now+10000),true);
  assert.deepEqual(warm.readCompleted(current,now+10000)?.bars,[first,confirmed]);
  assert.equal(store.observed(scope,now)[0].volume,5,'observations remain separate from authoritative history');
  assert.ok(!db.prepare('SELECT bars_json FROM live_recent_prefix').pluck().get()?.toString().includes('secret-old-token'));
  const expired=now+RECENT_HISTORY_MS+60000;store.prune(expired);
  assert.equal(store.observed(scope,expired).length,0);assert.equal(store.readPrefix(scope,expired),null);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('checkpoint omits boundary and forming minutes, overwrites late corrections without volume addition',()=>{
 const db=new Database(':memory:');try{
  const store=new RecentLiveHistory(db),start=Date.parse('2026-12-09T16:00:00Z'),s=new ObservedMinuteCache('epoch',start+1000);
  s.add([{epoch:'epoch',sequence:1,ms:start+2000,price:100,volume:9},{epoch:'epoch',sequence:2,ms:start+61000,price:101,volume:5},{epoch:'epoch',sequence:3,ms:start+121000,price:102,volume:2}],start+122000);
  const now=start+122000;store.checkpoint(scope,s.snapshot(now),now);assert.deepEqual(store.observed(scope,now).map(b=>b.volume),[5]);
  s.add([{epoch:'epoch',sequence:4,ms:start+62000,price:101,volume:3}],now+1000);
  store.checkpoint(scope,s.snapshot(now+1000),now+1000);assert.deepEqual(store.observed(scope,now+1000).map(b=>b.volume),[8]);
  store.checkpoint(scope,{...s.snapshot(now+1000),invalid:true},now+1000);assert.deepEqual(store.observed(scope,now+1000).map(b=>b.volume),[8]);
 }finally{db.close();}
});
