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
