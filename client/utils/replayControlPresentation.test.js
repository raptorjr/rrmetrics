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
