import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WarmChartBaselines} from './warm-chart-baselines';
import {ObservedMinuteCache} from './observed-minute-cache';
const scope={owner:'owner',sourceId:'source',contractId:'MGC',version:'v'};
const bar=(time:number,price:number,volume=1)=>({time,open:price,high:price,low:price,close:price,volume});
test('new reader receives previous native prefix plus overnight server candles without a new provider request',()=>{
 const cache=new WarmChartBaselines(),source=new ObservedMinuteCache('epoch',61000);
 cache.remember(scope,{contractId:'MGC',requestedEndAt:125000,receivedAt:125000,bars:[bar(0,90),bar(60,99),bar(120,999)]},'saved',true);
 source.add([{epoch:'epoch',sequence:1,ms:125000,price:100,volume:2}],125000);
 source.add([{epoch:'epoch',sequence:2,ms:8*3600000+125000,price:101,volume:3}],8*3600000+125000);
 const s=source.snapshot(8*3600000+125000),ready=cache.read(scope,s)!;
 assert.deepEqual(ready.bars,[bar(0,90),bar(60,99),bar(120,100,2),bar(8*3600+120,101,3)]);
 assert.equal(ready.observedEpoch,'epoch');
 assert.equal(ready.observedFromMs,120000);
 assert.equal(cache.read({...scope,owner:'other'},s),null);
 assert.equal(cache.read({...scope,version:'new'},s),null);
 assert.equal(cache.read(scope,{...s,candidateFromMs:180000}),null);
 assert.equal(cache.read(scope,{...s,invalid:true}),null);
});
test('completed boundary correction bridges cold subscription; disjoint incremental response cannot advance prefix',()=>{
 const c=new WarmChartBaselines(),s=new ObservedMinuteCache('epoch',125000);
 const read=()=>c.read(scope,s.snapshot(240000));
 c.remember(scope,{contractId:'MGC',requestedEndAt:125000,receivedAt:125000,bars:[bar(60,99)]},'saved',true);
 assert.equal(read(),null);
 c.remember(scope,{contractId:'MGC',requestedEndAt:180000,receivedAt:185000,bars:[bar(120,100)]},'saved',false,120000);
 assert.deepEqual(read()?.bars,[bar(60,99),bar(120,100)]);
 c.remember(scope,{contractId:'MGC',requestedEndAt:100*60000,receivedAt:100*60000,bars:[bar(99*60,500)]},'saved',false);
 assert.deepEqual(read()?.bars,[bar(60,99),bar(120,100)]);
});


test('gap repair fetches only missing exact native window; quiet intervals advance without fabricated candles',()=>{
 const start=Date.parse('2026-12-09T16:00:00Z'),end=start+8*3600000,now=end+10000,c=new WarmChartBaselines();
 const first=bar(start/1000-60,99,20);c.remember(scope,{contractId:'MGC',requestedEndAt:start+1000,receivedAt:start+1000,bars:[first]},'saved',true);
 const p=c.planRepair(scope,null,now)!;assert.deepEqual(p,{start,end});
 const batch={contractId:'MGC',timeframe:'1m',requestedFrom:start,requestedUntil:end,receivedAt:now,sourceLimitReached:false,bars:[bar(start/1000,100,4),bar(end/1000-60,101,7)]};
 assert.equal(c.commitRepair(scope,p,{...batch,sourceLimitReached:true},now),false);
 assert.equal(c.commitRepair(scope,p,{...batch,contractId:'MNQ'},now),false);
 assert.equal(c.commitRepair(scope,p,{...batch,bars:[bar(end/1000,102)]},now),false);
 assert.equal(c.commitRepair(scope,p,batch,now),true);
 assert.deepEqual(c.readCompleted(scope,now)?.bars,[first,...batch.bars]);
 assert.equal(c.planRepair(scope,null,now),null);
 assert.equal(c.commitRepair(scope,p,batch,now),false);
 const later=end+3600000,quiet=c.planRepair(scope,null,later+10000)!;
 assert.equal(c.commitRepair(scope,quiet,{...batch,requestedFrom:end,requestedUntil:later,receivedAt:later+10000,bars:[]},later+10000),true);
 assert.deepEqual(c.readCompleted(scope,later+10000)?.bars,[first,...batch.bars]);
});
test('healthy warm source avoids repairs until scheduled sealing; real epoch gap is repaired automatically',()=>{
 const start=Date.parse('2026-12-09T16:00:00Z'),c=new WarmChartBaselines();
 c.remember(scope,{contractId:'MGC',requestedEndAt:start,receivedAt:start,bars:[bar(start/1000-60,100)]},'saved',true);
 const source=new ObservedMinuteCache('healthy',start-60000);
 const now=start+8*3600000+10000;assert.equal(c.planRepair(scope,source.snapshot(now),now,true),null);
 const lost=new ObservedMinuteCache('new',now-60000);assert.deepEqual(c.planRepair(scope,lost.snapshot(now),now,true),{start,end:Math.floor(now/60000)*60000});
 const later=start+12*3600000+10000;assert.ok(c.planRepair(scope,source.snapshot(later),later,true));
});
