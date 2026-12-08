import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mergeArchivedNativePage} from './ProjectXArchiveChartHistory';
const id='CON.F.US.MGC.G27',before=Date.parse('2026-12-08T12:00Z'),minute=60000;
const bar=(offset:number,close=100)=>({time:(before+offset*minute)/1000,open:100,high:101,low:99,close,volume:12});
test('merge uses genuine same-delivery bars, provider precedence and searched range on nonempty pages',async()=>{
 const r=await mergeArchivedNativePage([bar(-2,100.5)],id,'1m',before,before-10*minute,0,false,async(...args)=>{
  assert.deepEqual(args,[id,'1m',before/1000,1000]);
  return [bar(-20),bar(-4),bar(-2,99.5),bar(-1)];
 });
 assert.deepEqual(r.bars,[bar(-4),bar(-2,100.5),bar(-1)]);assert.equal(r.archiveRows,2);assert.equal(r.archiveReadStatus,'used');
});
test('empty provider page can recover older archived bars, but never crosses a verified delivery boundary',async()=>{
 const rows=[bar(-40),bar(-30),bar(-20)];
 const r=await mergeArchivedNativePage([],id,'1m',before,before-10*minute,before-30*minute,false,async()=>rows);
 assert.deepEqual(r.bars,rows.slice(1));assert.equal(r.archiveRows,2);
});
test('provider truncation, unsupported resolution, malformed archive, and read failure leave provider data intact',async()=>{
 const provider=[bar(-2)],read=async()=>{throw Error('should not read');};
 for(const [tf,limited] of [['1m',true],['4h',false]] as const)assert.deepEqual(await mergeArchivedNativePage(provider,id,tf,before,0,0,limited,read),{bars:provider,archiveReadStatus:'not-attempted',archiveRows:0});
 for(const local of [async()=>[bar(0)],async()=>[bar(-2),bar(-2)],async()=>[{...bar(-3),adjustmentTicks:10}],read]){
  const r=await mergeArchivedNativePage(provider,id,'1m',before,0,0,false,local);assert.deepEqual(r.bars,provider);assert.equal(r.archiveReadStatus,'unavailable');
 }
});
test('exclusive page limit remains bounded after merging',async()=>{
 const rows=Array.from({length:1000},(_,i)=>bar(i-1001));
 const r=await mergeArchivedNativePage([bar(-1)],id,'1m',before,0,0,false,async()=>rows);
 assert.equal(r.bars.length,1000);assert.equal(r.bars[0].time,bar(-1000).time);assert.equal(r.archiveRows,999);
});
