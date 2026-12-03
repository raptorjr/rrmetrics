const test=require('node:test'),assert=require('node:assert/strict');
const {replayControlPresentation}=require('./replayControlPresentation');
const base={loaded:true,chartReady:true,conflict:false,busy:false,navigating:false,playing:false};
const view=changes=>replayControlPresentation({...base,...changes});
test('routine playback and navigation retain visual readiness at intermediate market clocks',()=>{
 for(const changes of [{playing:true},{busy:true,navigating:true},{playing:true,busy:true,navigating:true}]){
  const p=view(changes);assert.equal(p.ready,true);assert.equal(p.marketReady(false),true);assert.equal(p.marketReady(true),true);
 }
 assert.equal(view({}).marketReady(false),false);
 assert.equal(view({}).marketReady(true),true);
});
test('initial loading, revision conflicts and ordinary mutation locks remain visibly unavailable',()=>{
 for(const changes of [{loaded:false,playing:true},{chartReady:false,playing:true},{conflict:true,playing:true},{busy:true,playing:true}]){
  const p=view(changes);assert.equal(p.ready,false);assert.equal(p.marketReady(true),false);assert.equal(p.marketReady(false),false);
 }
});


test('open position mark warning stays stable over short playback gaps but shows genuine stale marks',()=>{
 const {showStalePositionMark}=require('./replayControlPresentation');
 const book={intervalSeconds:10,lastBar:{time:100,close:4133.4}};
 const check=(clock,options)=>showStalePositionMark({clock},book,options);
 for(const options of [{playing:true},{navigating:true},{playing:true,navigating:true}]){
  assert.equal(check(110,options),false);
  assert.equal(check(120,options),false);
  assert.equal(check(121,options),true);
  assert.equal(check(130,options),true);
 }
 assert.equal(check(110,{}),false);
 assert.equal(check(120,{}),true);
 assert.equal(check(130,{}),true);
 assert.equal(showStalePositionMark({clock:120},{intervalSeconds:10},{playing:true}),true);
 const slow={intervalSeconds:600,lastBar:{time:100}};
 assert.equal(showStalePositionMark({clock:1000},slow,{playing:true}),false);
 assert.equal(showStalePositionMark({clock:1001},slow,{playing:true}),true);
});
