const {test}=require('node:test');
const assert=require('node:assert/strict');
const {examples,copyExample,disclaimer}=require('./strategyExamples');
test('educational examples produce independent non-enforcing drafts with explicit disclaimers',()=>{
 assert.equal(examples.length,3);
 for(const e of examples){
  const copy=copyExample(e.id);
  assert.equal(copy.enforcement,'off');assert.equal(copy.minimumOptionalPercent,0);
  assert.ok(copy.notes.includes(disclaimer));
  assert.deepEqual(copy,e.definition);
  copy.conditions[0].label='changed';
  assert.notEqual(copy.conditions[0].label,e.definition.conditions[0].label);
  assert.equal(new Set(copy.conditions.map(c=>c.id)).size,copy.conditions.length);
 }
 assert.equal(copyExample('unknown'),null);
});