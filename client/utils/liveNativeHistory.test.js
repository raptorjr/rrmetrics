const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createLiveNativeHistory}=require('./liveNativeHistory');
const bar=(time,price,volume=1)=>({time,open:price,high:price,low:price,close:price,volume});
test('native hourly history replaces overlapping initial partial bucket and preserves live tail',async()=>{
 const minutes=[bar(3660,101,10),bar(3720,102,20),bar(7200,103,4),bar(7260,104,5)];
 let calls=0,changes=0;
 const cache=createLiveNativeHistory(async(symbol,tf,before)=>{calls++;assert.equal(symbol,'MGC');assert.equal(tf,'1h');assert.equal(before,7200);return {bars:[bar(0,90,100),bar(3600,100,300)]};},()=>changes++);
 assert.equal(cache.compose('MGC','1h',minutes)[0].volume,30);
 await Promise.all([cache.page('MGC','1h',minutes),cache.page('MGC','1h',minutes)]);
 assert.equal(calls,1);assert.equal(changes,2);
 const result=cache.compose('MGC','1h',minutes);
 assert.deepEqual(result,[bar(0,90,100),bar(3600,100,300),{time:7200,open:103,high:104,low:103,close:104,volume:9}]);
 assert.equal(cache.compose('MGC','1h',minutes),result);
 const updated=cache.compose('MGC','1h',[...minutes,bar(7320,105,1)]);
 assert.equal(updated[0],result[0]);assert.equal(updated.at(-1).volume,10);
});
test('older minute pages are exclusive, deduplicated and stop at an empty provider window',async()=>{
 const minutes=[bar(600,100),bar(660,101)];
 const calls=[],cache=createLiveNativeHistory(async(s,tf,before)=>{calls.push(before);return {bars:before===600?[bar(480,98),bar(540,99)]:[]};},()=>{});
 await cache.page('MNQ','1m',minutes);assert.deepEqual(calls,[]);
 await cache.page('MNQ','1m',minutes,true);
 assert.deepEqual(cache.compose('MNQ','1m',minutes).map(b=>b.time),[480,540,600,660]);
 await cache.page('MNQ','1m',minutes,true);await cache.page('MNQ','1m',minutes,true);
 assert.deepEqual(calls,[600,480]);
 assert.equal(cache.status('MNQ','1m').exhausted,true);
});
test('unsupported custom alignment and intraday failures do not replace the tail',async()=>{
 const minutes=[bar(3600,100)],cache=createLiveNativeHistory(async()=>{throw Error('offline');},()=>{},()=>Date.parse('2026-12-07T16:00:00Z'));
 assert.equal(cache.compose('MNQ','1w',minutes),null);
 await cache.page('MNQ','1h',minutes);assert.equal(cache.status('MNQ','1h').error,'offline');
 assert.equal(cache.compose('MNQ','1h',minutes)[0].close,100);
});

test('minute window rollover retains completed candles without retaining an old provisional tail',()=>{
 const cache=createLiveNativeHistory(async()=>({bars:[]}),()=>{});
 cache.compose('MNQ','1m',[bar(60,1),bar(120,2),bar(180,3)]);
 const next=cache.compose('MNQ','1m',[bar(120,2),bar(180,4),bar(240,5)]);
 assert.deepEqual(next.map(b=>[b.time,b.close]),[[60,1],[120,2],[180,4],[240,5]]);
 const later=cache.compose('MNQ','1m',[bar(600,6),bar(660,7)]);
 assert.deepEqual(later.map(b=>[b.time,b.close]),[[60,1],[120,2],[180,4],[600,6],[660,7]]);
});

test('initial higher-timeframe load is observable immediately and shared across duplicate charts',async()=>{
 const minutes=[bar(3660,101),bar(7200,102)];
 let finish,calls=0,changes=0;
 const cache=createLiveNativeHistory(()=>{calls++;return new Promise(resolve=>{finish=resolve;});},()=>changes++);
 assert.equal(cache.status('MGC','1h').initialPending,true);
 const a=cache.page('MGC','1h',minutes),b=cache.page('MGC','1h',minutes);
 assert.equal(a,b);assert.equal(cache.status('MGC','1h').pending,true);assert.equal(changes,1);
 await Promise.resolve();assert.equal(calls,1);finish({bars:[bar(3600,100)]});await a;
 assert.equal(cache.status('MGC','1h').initialPending,false);assert.equal(cache.status('MGC','1h').pending,false);
 assert.equal(changes,2);
});

test('daily candles use provider-native snapshots, refresh and page independently of minute data',async()=>{
 let at=Date.parse('2026-12-07T17:00:00Z');
 const time=Date.parse('2026-12-06T23:00:00Z')/1000,old=time-86400,calls=[];
 const c=createLiveNativeHistory(async(s,tf,before,mode)=>{calls.push({tf,before,mode});return {bars:mode==='initial'?[bar(time,100,50)]:mode==='refresh'?[bar(time,102,60)]:before===time?[bar(old,90,200)]:[],receivedAt:at};},()=>{},()=>at);
 assert.deepEqual(c.compose('MGC','1d',[bar(time+60,999)]),[]);
 await Promise.all([c.page('MGC','1d',[]),c.page('MGC','1d',[])]);
 assert.equal(calls.length,1);assert.equal(calls[0].mode,'initial');
 assert.deepEqual(c.compose('MGC','1d',[]),[bar(time,100,50)]);
 await c.page('MGC','1d',[],true);assert.equal(calls[1].before,time);
 await c.page('MGC','1d',[],true);assert.equal(c.status('MGC','1d').exhausted,true);
 at+=60000;await c.page('MGC','1d',[]);
 assert.equal(calls.at(-1).mode,'refresh');assert.equal(c.status('MGC','1d').receivedAt,at);
 assert.deepEqual(c.compose('MGC','1d',[bar(time+120,999)]),[bar(old,90,200),bar(time,102,60)]);
 await c.page('MGC','1d',[]);assert.equal(calls.length,4);
});

const {THANKSGIVING_2026,verifiedHolidayScenario}=require('./liveHolidaySessions');
const actual=require('./liveHolidaySessions.fixture');
test('verified holiday correction is cached display-only; raw data and refresh remain authoritative',async()=>{
 let at=Date.parse('2026-12-07T18:00:00Z'),rows=[actual.preceding,actual.native],calls=[];
 const c=createLiveNativeHistory(async(s,tf,before,mode)=>{calls.push({tf,before,mode});return {bars:tf==='1h'?actual.hourly:rows,receivedAt:at};},()=>{},()=>at,s=>verifiedHolidayScenario(s));
 const symbol=THANKSGIVING_2026.contractId;
 await c.page(symbol,'1d',[]);assert.deepEqual(c.compose(symbol,'1d'),rows);
 await Promise.all([c.page(symbol,'1d',[]),c.page(symbol,'1d',[])]);
 assert.deepEqual(calls.map(x=>x.tf),['1d','1h']);
 assert.deepEqual(c.dailyNative(symbol),rows);
 const corrected=c.compose(symbol,'1d');
 assert.deepEqual(corrected,[actual.preceding,...actual.split]);
 assert.equal(c.compose(symbol,'1d'),corrected);
 assert.equal(c.status(symbol,'1d').holidayRepair,'applied');
 at+=60000;await c.page(symbol,'1d',[]);
 assert.deepEqual(c.compose(symbol,'1d'),corrected);assert.equal(calls.length,3);
 rows=[actual.preceding,...actual.split];at+=60000;await c.page(symbol,'1d',[]);
 assert.deepEqual(c.compose(symbol,'1d'),rows);
 assert.equal(c.status(symbol,'1d').holidayRepair,null);
 assert.deepEqual(c.dailyNative(symbol),rows);
});
test('unreconciled or unavailable holiday history preserves native candles without repeated requests',async()=>{
 const symbol=THANKSGIVING_2026.contractId,rows=[actual.preceding,actual.native],calls=[];
 const c=createLiveNativeHistory(async(s,tf)=>{calls.push(tf);return {bars:tf==='1h'?actual.hourly.slice(1):rows};},()=>{},()=>Date.parse('2026-12-07T18:00:00Z'),verifiedHolidayScenario);
 await c.page(symbol,'1d',[]);await c.page(symbol,'1d',[]);await c.page(symbol,'1d',[]);
 assert.deepEqual(calls,['1d','1h']);assert.deepEqual(c.compose(symbol,'1d'),rows);assert.equal(c.status(symbol,'1d').holidayRepair,'unverified');
 await c.page('other','1d',[]);await c.page('other','1d',[]);
 assert.deepEqual(calls,['1d','1h','1d']);
});
