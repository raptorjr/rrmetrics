const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createTrail,stillBehind}=require('./trailingStop');
test('a long trail moves only after the market gains the step, by the whole gain',()=>{
 const t=createTrail({direction:'long',tickSize:.1,stepTicks:2});assert.ok(t.start(100));
 assert.equal(t.due(100.1),0);assert.equal(t.due(99.5),0);assert.equal(t.due(100.3),3);
 t.done(3);assert.equal(t.due(100.2),0);assert.equal(t.due(100.4),0);assert.equal(t.due(100.5),2);
 assert.equal(t.shift(99,3),99.3);
});
test('a short trail follows the market down and never back up',()=>{
 const t=createTrail({direction:'short',tickSize:.25});t.start(50);
 assert.equal(t.due(50.5),0);assert.equal(t.due(49.5),2);t.done(2);assert.equal(t.due(51),0);
 assert.equal(t.shift(52,2),51.5);
});
test('a gap in time holds the move back; nothing moves before start or after a failed move',()=>{
 const t=createTrail({direction:'long',tickSize:1,gapMs:4000});assert.equal(t.due(105,0),0);
 t.start(100);assert.equal(t.due(103,0),3);t.done(3,0);assert.equal(t.due(106,1000),0);assert.equal(t.due(106,4000),3);
 assert.equal(t.due(107,4000),4);
});
test('invalid set-ups are refused and the side of a stop is checked',()=>{
 assert.throws(()=>createTrail({direction:'up',tickSize:1}));assert.throws(()=>createTrail({direction:'long',tickSize:0}));
 assert.ok(stillBehind('long',99,100));assert.ok(!stillBehind('long',100,100));assert.ok(stillBehind('short',101,100));
});
