const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildMgcContinuousPrototype}=require('./liveMgcContinuousPrototype');
const bar=(time,open,high=open,low=open,close=open,volume=10)=>({time,open,high,low,close,volume});
const day=(date,...prices)=>bar(date+'T00:00:00.000Z',...prices);
const record=(suffix,step,bars)=>({contractId:'CON.F.US.MGC.'+suffix,step,status:'returned',limitReached:false,bars});
test('derives additive offsets from overlap closes, switches on exact boundaries, preserves raw prices and volume',()=>{
 const q=day('2026-06-15',4287.4,4391.7,4283.1,4331.3,285735);
 const records=[
  record('Q26','continuous-daily',[q,day('2026-07-28',4028.6),day('2026-07-29',4065.9)]),
  record('Z26','continuous-daily',[day('2026-07-28',4088),day('2026-07-29',4126.5),day('2026-11-24',3554.9),day('2026-11-25',3588.4)]),
  record('G27','continuous-daily',[day('2026-11-24',3583.8),day('2026-11-25',3617.7)]),
  record('Q26','continuous-roll-hourly',[bar('2026-07-28T21:00:00.000Z',4000),bar('2026-07-28T22:00:00.000Z',4001)]),
  record('Z26','continuous-roll-hourly',[bar('2026-07-28T21:00:00.000Z',4060),bar('2026-07-28T22:00:00.000Z',4061)])
 ];
 const result=buildMgcContinuousPrototype(records);
 assert.deepEqual(result.segments.map(s=>s.adjustment),[88.3,28.9,0]);
 assert.equal(result.calibration.exact,true);
 assert.equal(result.dailySeries[0].close,4419.6);assert.equal(result.dailySeries[0].raw.close,4331.3);assert.equal(result.dailySeries[0].volume,285735);
 assert.equal(q.close,4331.3);
 assert.equal(result.dailySeries.find(b=>b.time.startsWith('2026-07-29')).contractId,'CON.F.US.MGC.Z26');
 assert.equal(result.dailySeries.find(b=>b.time.startsWith('2026-11-25')).contractId,'CON.F.US.MGC.G27');
 assert.deepEqual(result.hourlySeries.map(b=>b.contractId),['CON.F.US.MGC.Q26','CON.F.US.MGC.Z26']);
});
test('missing anchors never produce an invented adjustment or older bars',()=>{
 const result=buildMgcContinuousPrototype([record('Q26','continuous-daily',[day('2026-06-15',100)]),record('G27','continuous-daily',[day('2026-11-25',200)])]);
 assert.equal(result.status,'partial');assert.equal(result.calibration,null);
 assert.deepEqual(result.segments.map(s=>s.adjustment),[null,null,0]);
 assert.equal(result.dailySeries.length,1);
});
