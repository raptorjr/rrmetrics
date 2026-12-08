const test=require('node:test');
const assert=require('node:assert/strict');
const {createRepresentativeDailyReader}=require('./liveRepresentativeHistory');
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
