const {test}=require('node:test');
const assert=require('node:assert/strict');
const {analyzeRollCandidates,candidateOffsets}=require('./liveRollCandidates');
const bar=(d,close,volume)=>({time:d+'T00:00:00.000Z',close,volume});
function run(root,tick,a,b){
 const contractIds=['H26','M26'].map(x=>'CON.F.US.'+root+'.'+x);
 const results=[a,b].flatMap((bars,i)=>[{contractId:contractIds[i],step:'contract',status:'available',tickSize:tick,symbolId:'F.US.'+root},{contractId:contractIds[i],step:'daily',status:'returned',bars}]);
 return {contractIds,analysis:analyzeRollCandidates({contractIds,tickSize:tick,symbolId:'F.US.'+root,results,dailyStep:'daily'})};
}
test('generic decimal and quarter-point ticks produce exact signed gaps',()=>{
 for(const [root,tick,gap] of [['MGC',.1,2.3],['MNQ',.25,-2.25]]){
  const {analysis,contractIds}=run(root,tick,[bar('2026-03-12',100,9),bar('2026-03-13',100,1)],[bar('2026-03-12',100+gap,1),bar('2026-03-13',100,9)]);
  assert.equal(analysis.pairs[0].decision,'unique-candidate');
  assert.deepEqual(candidateOffsets(analysis,contractIds,contractIds[1]).map(x=>x.adjustmentTicks),[Math.round(gap/tick),0]);
 }
});
test('multiple crossings do not produce candidate offsets',()=>{
 const d=['2026-03-09','2026-03-10','2026-03-11','2026-03-12'];
 const {analysis,contractIds}=run('MNQ',.25,d.map((x,i)=>bar(x,100,[9,1,9,1][i])),d.map((x,i)=>bar(x,101,[1,9,1,9][i])));
 assert.equal(analysis.pairs[0].candidateCount,2);assert.equal(analysis.pairs[0].decision,'ambiguous');assert.equal(candidateOffsets(analysis,contractIds,contractIds[1]),null);
});
test('missing weekdays and off-tick anchors cannot produce a unique candidate',()=>{
 const missing=run('MNQ',.25,[bar('2026-03-10',100,9),bar('2026-03-12',100,1)],[bar('2026-03-10',101,1),bar('2026-03-12',101,9)]);
 assert.equal(missing.analysis.pairs[0].decision,'no-observed-crossover');
 const off=run('MNQ',.25,[bar('2026-03-12',100.1,9),bar('2026-03-13',100,1)],[bar('2026-03-12',101,1),bar('2026-03-13',101,9)]);
 assert.equal(off.analysis.pairs[0].decision,'invalid-anchor');assert.equal(candidateOffsets(off.analysis,off.contractIds,off.contractIds[1]),null);
});
test('Friday to Monday works; duplicated normalized dates are rejected',()=>{
 const a=[bar('2026-03-13',100,9),bar('2026-03-16',100,1)],b=[bar('2026-03-13',101,1),bar('2026-03-16',101,9)];
 assert.equal(run('MNQ',.25,a,b).analysis.pairs[0].decision,'unique-candidate');
 assert.equal(run('MNQ',.25,[...a,{...a[0],time:'2026-03-13'}],b).analysis.pairs[0].decision,'insufficient');
});
