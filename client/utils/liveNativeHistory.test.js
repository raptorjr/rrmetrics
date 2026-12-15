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

test('confirmed daily candle follows exact-contract traded minutes without mutating native or historical prices and volume',async()=>{
 let at=Date.parse('2026-12-08T20:00:30Z'),snapshotAt=at-1000;
 const day=Date.parse('2026-12-08T00:00:00Z')/1000,minute=Math.floor(at/60000)*60;
 const old={...bar(day-86400,90,20),sourceContractId:'old',adjustmentTicks:12};
 let native={time:day,open:100,high:103,low:98,close:101,volume:1000,sourceContractId:'current',adjustmentTicks:0};
 const cache=createLiveNativeHistory(async(s,tf,before,mode)=>({bars:mode==='initial'?[old,native]:[native],receivedAt:snapshotAt}),()=>{},()=>at);
 const live=(candles,extra={})=>({market:{instrument:'MGC',key:'current',contract:{id:'current',activeContract:true}},baseTimeframe:'1m',candles,receivedAt:at,status:'Connected',...extra});
 await cache.page('MGC','1d');
 const minutes=[bar(minute-60,97,20),bar(minute,105,50)],series=live(minutes);
 const projected=cache.compose('MGC','1d',minutes,series);
 assert.equal(projected[0],old);
 assert.deepEqual(projected[1],{...native,high:105,low:97,close:105});
 assert.equal(cache.dailyNative('MGC')[1],native);
 assert.equal(cache.compose('MGC','1d',minutes,series),projected);
 at+=1000;
 const updated=[minutes[0],{...minutes[1],low:104,close:104}];
 const next=cache.compose('MGC','1d',updated,live(updated));
 assert.equal(next[1].close,104);assert.equal(next[1].high,105);assert.equal(next[1].volume,1000);assert.equal(next[0],old);
 // Disconnected series retains the last observed price, without accepting stale updates.
 assert.equal(cache.compose('MGC','1d',updated,live(updated,{status:'Disconnected'})),next);
 at+=60000;snapshotAt=at;native={...native,close:106,high:106,volume:1200};
 await cache.page('MGC','1d');
 assert.deepEqual(cache.compose('MGC','1d',updated,live(updated,{receivedAt:at-1000}))[1],native);
 const newer=[bar(Math.floor(at/60000)*60,107,1)];
 assert.equal(cache.compose('MGC','1d',newer,live(newer,{status:'REST candles'})).at(-1).close,107);
});
test('daily minute projection refuses an old delivery, stale series, missing native session and session reopen',async()=>{
 let at=Date.parse('2026-12-08T21:00:00Z');
 const day=Date.parse('2026-12-08T00:00:00Z')/1000;
 const native={...bar(day,100,50),sourceContractId:'current',adjustmentTicks:0};
 const cache=createLiveNativeHistory(async()=>({bars:[native],receivedAt:at}),()=>{},()=>at);
 await cache.page('MGC','1d');
 const live=(extra={})=>({market:{instrument:'MGC',key:'current',contract:{id:'current',activeContract:true}},baseTimeframe:'1m',receivedAt:at,status:'Connected',...extra});
 const minute=()=>[bar(Math.floor(at/60000)*60,105)];
 assert.equal(cache.compose('MGC','1d',minute(),live({contract:{id:'other',activeContract:true}}))[0],native);
 assert.equal(cache.compose('MGC','1d',minute(),live({receivedAt:at-60001}))[0],native);
 assert.equal(cache.compose('MGC','1d',[bar(day-60,105)],live())[0],native);
 at=Date.parse('2026-12-08T23:01:00Z');
 assert.equal(cache.compose('MGC','1d',minute(),live())[0],native);
 assert.equal(cache.compose('MGC','1d',minute(),live({market:{instrument:'other',key:'current',contract:{id:'current',activeContract:true}}}))[0],native);
});

test('return to native daily values clears an obsolete display projection',async()=>{
 const at=Date.parse('2026-12-08T20:00:30Z'),day=Date.parse('2026-12-08T00:00:00Z')/1000,minute=Math.floor(at/60000)*60;
 const native={time:day,open:100,high:110,low:90,close:101,volume:500};
 const cache=createLiveNativeHistory(async()=>({bars:[native],receivedAt:at}),()=>{},()=>at);
 const live={market:{instrument:'MGC',key:'current',contract:{id:'current',activeContract:true}},baseTimeframe:'1m',receivedAt:at,status:'Connected'};
 await cache.page('MGC','1d');
 assert.equal(cache.compose('MGC','1d',[bar(minute,105)],live)[0].close,105);
 assert.equal(cache.compose('MGC','1d',[bar(minute,101)],live)[0],native);
 assert.equal(cache.compose('MGC','1d',[bar(minute,105)],{...live,status:'Disconnected'})[0],native);
});


test('a failed older page retries on ordinary visible chart updates after server cooldown',async()=>{
 let at=7200000,calls=[];
 const minutes=[bar(3600,100),bar(3900,101)];
 const cache=createLiveNativeHistory(async(s,tf,before)=>{calls.push(before);if(calls.length===1)return {bars:[bar(3300,99)]};if(calls.length===2){const e=Error('offline');e.retryAfterMs=60000;throw e;}return {bars:[bar(3000,98)]};},()=>{},()=>at);
 await cache.page('MGC','5m',minutes);await cache.page('MGC','5m',minutes,true);
 assert.equal(cache.status('MGC','5m').error,'offline');
 at+=30000;await cache.page('MGC','5m',minutes);assert.equal(calls.length,2);
 at+=30000;await cache.page('MGC','5m',minutes);assert.deepEqual(calls,[3600,3300,3300]);
 assert.equal(cache.status('MGC','5m').error,null);assert.deepEqual(cache.compose('MGC','5m',minutes).map(b=>b.time),[3000,3300,3600,3900]);
 await cache.page('MGC','5m',minutes);assert.equal(calls.length,3);
});
