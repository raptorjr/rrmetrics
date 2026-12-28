const test=require('node:test');
const assert=require('node:assert/strict');
const {createRepresentativeDailyReader,createRepresentativeHistoryReader}=require('./liveRepresentativeHistory');
const {createLiveNativeHistory}=require('./liveNativeHistory');
const day=86400, start=Date.UTC(2026,0,1)/1000, cutoff=start+190*day;
const bar=(time,close)=>({time,open:close,high:close,low:close,close,volume:1});
const archive={
 endExclusive:new Date(cutoff*1000).toISOString().slice(0,10),
 missingWeekdays:['2026-03-02'],
 bars:Array.from({length:190},(_,i)=>({...bar(start+i*day,3000+i),sourceContractId:i<130?'old':'current',adjustmentTicks:i<130?10:0})).filter((_,i)=>i!==60)
};
test('representative pages cross deliveries, retain gaps and refresh only the exact live tail',async()=>{
 let now=(cutoff+day)*1000, reads=0, close=3800;
 const read=createRepresentativeDailyReader(async()=>{reads++;return archive;},async(symbol,tf,before,mode,options)=>{
  assert.equal(symbol,'MGC');assert.equal(tf,'1d');assert.deepEqual(options,{exact:true});
  return {bars:[bar(cutoff-day,1),bar(cutoff,close)],receivedAt:now};
 });
 const history=createLiveNativeHistory(read,()=>{},()=>now);
 const initial=await history.page('MGC','1d');
 assert.equal(initial,true);
 assert.equal(history.compose('MGC','1d').length,81);
 assert.equal(history.compose('MGC','1d').at(-2).close,3189);
 await history.page('MGC','1d',null,true);
 const bars=history.compose('MGC','1d');
 assert.equal(bars.length,161);
 assert.equal(bars.find(row=>row.time===start+129*day).sourceContractId,'old');
 assert.equal(bars.find(row=>row.time===start+130*day).sourceContractId,'current');
 assert.equal(bars.some(row=>row.time===start+60*day),false);
 close++;now+=60000;
 await history.page('MGC','1d');
 assert.equal(history.compose('MGC','1d').at(-1).close,3801);
 await history.page('MGC','1d',null,true);
 await history.page('MGC','1d',null,true);
 assert.equal(history.status('MGC','1d').missingDays,1);
 assert.equal(history.status('MGC','1d').exhausted,true);
 assert.equal(reads,1);
});
test('missing or deselected archive never populates a representative page or requests an exact tail',async()=>{
 let active=true, settle, exactCalls=0;
 const read=createRepresentativeDailyReader(()=>new Promise(resolve=>{settle=resolve;}),()=>{exactCalls++;},()=>active);
 const pending=read('MGC','1d',cutoff,'initial');
 await Promise.resolve();
 active=false;settle(archive);
 await assert.rejects(pending,/selection changed/);
 assert.equal(exactCalls,0);
 const missing=createRepresentativeDailyReader(()=>null,()=>{exactCalls++;});
 await assert.rejects(missing('MGC','1d',cutoff,'initial'),/Invalid representative daily archive/);
 assert.equal(exactCalls,0);
});
test('archive-only history does not report a fresh native candle',async()=>{
 const read=createRepresentativeDailyReader(()=>archive,()=>Promise.reject(Error('Unavailable')));
 const history=createLiveNativeHistory(read,()=>{},()=>cutoff*1000);
 await history.page('MGC','1d');
 assert.equal(history.compose('MGC','1d').length,80);
 assert.equal(history.status('MGC','1d').tailUnavailable,true);
 assert.equal(history.status('MGC','1d').receivedAt,null);
});

test('representative current native daily tail consumes live trade candles while archive stays unchanged',async()=>{
 const now=Date.parse('2026-12-08T20:00:30Z'),time=Date.parse('2026-12-08T00:00:00Z')/1000,minute=Math.floor(now/60000)*60;
 const native={...bar(time,3800),volume:123},minutes=[bar(minute,3801)];
 const read=createRepresentativeDailyReader(()=>archive,()=>({bars:[native],receivedAt:now}));
 const history=createLiveNativeHistory(read,()=>{},()=>now);
 await history.page('MGC','1d');
 const baseline=history.dailyNative('MGC');
 const live={market:{instrument:'MGC',key:'current',contract:{id:'current',activeContract:true}},baseTimeframe:'1m',receivedAt:now,status:'Connected'};
 const result=history.compose('MGC','1d',minutes,live);
 assert.equal(result.at(-1).close,3801);assert.equal(result.at(-1).open,3800);assert.equal(result.at(-1).volume,123);
 assert.equal(result[0],baseline[0]);assert.equal(history.dailyNative('MGC').at(-1),native);
 const unavailable=createLiveNativeHistory(createRepresentativeDailyReader(()=>archive,()=>Promise.reject(Error('offline'))),()=>{},()=>now);
 await unavailable.page('MGC','1d');
 assert.equal(unavailable.compose('MGC','1d',minutes,live),unavailable.dailyNative('MGC'));
});

test('generic reader pins each intraday resolution and keeps exact fallback separate',async()=>{
 const calls=[],v='a'.repeat(64);
 const reader=createRepresentativeHistoryReader(()=>null,async(symbol,tf,before,mode,options)=>{
  calls.push({symbol,tf,options});
  return tf==='1d'?{bars:[]}:{bars:[],representativeVersion:tf==='1h'?v:'exact',representativeStatus:tf==='1h'?'representative':'exact-only',nextBefore:null};
 });
 await reader('MGC','1h',cutoff);await reader('MGC','1h',cutoff-day);
 await reader('MGC','5m',cutoff);await reader('MGC','5m',cutoff-day);
 assert.deepEqual(calls.map(c=>c.options),[{representative:true},{representative:true,representativeVersion:v},{representative:true},{representative:true,representativeVersion:'exact'}]);
 assert.equal((await reader('MGC','1d',cutoff,'initial')).representativeStatus,'exact-only');
 assert.equal((await reader('MGC','1d',cutoff,'older')).representativeStatus,'exact-only');
 assert.deepEqual(calls.slice(-2).map(c=>c.options),[{exact:true},{exact:true}]);
});
test('empty representative intraday searches retain the continuation cursor without claiming exhaustion',async()=>{
 const before=cutoff,minutes=[bar(before,3800)],calls=[];
 const history=createLiveNativeHistory(async(_symbol,_tf,cursor)=>{
  calls.push(cursor);
  return calls.length===1?{bars:[],nextBefore:cursor-3600,representativeStatus:'representative'}:{bars:[bar(cursor-3600,3700)],nextBefore:null,representativeStatus:'representative'};
 },()=>{},()=>before*1000);
 await history.page('MGC','1h',minutes);
 assert.equal(history.status('MGC','1h').exhausted,false);
 await history.page('MGC','1h',minutes,true);
 assert.deepEqual(calls,[before,before-3600]);
 assert.equal(history.compose('MGC','1h',minutes).at(0).close,3700);
});
test('exchange holidays missing from the archive are expected and not counted',async()=>{
 const read=createRepresentativeDailyReader(async()=>({...archive,missingWeekdays:['2026-01-19','2026-02-16','2026-03-02']}),async()=>({bars:[],receivedAt:cutoff*1000}));
 assert.equal((await read('MGC','1d',cutoff,'older')).missingDays,1);
});
