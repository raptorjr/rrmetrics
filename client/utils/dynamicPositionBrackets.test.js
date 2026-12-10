const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeBracket,splitQuantity,exitsBeyondMark,moveExitQuantity,desiredPairs,virtualExitFill}=require('./dynamicPositionBrackets');
const l=(priceTicks,quantity)=>({priceTicks,quantity});
const long={side:'long',positionQuantity:5,targets:[l(110,5)],stops:[l(90,5)]};
const short={side:'short',positionQuantity:5,targets:[l(90,5)],stops:[l(110,5)]};
const move=(b,kind,fromTicks,toTicks,expectedQuantity,moveQuantity,markTicks=100)=>moveExitQuantity(b,{kind,fromTicks,toTicks,expectedQuantity,moveQuantity,markTicks});
test('held quantity defaults to one, accepts multi-digit input and clamps to the source level',()=>{
 for(const [available,digits,expected] of [[5,'',1],[5,'0',1],[5,'2',2],[5,'5',5],[5,'9',5],[50,'12',12],[5,'9999999999999999999999999',5],[5,'02',2]])assert.equal(splitQuantity(available,digits),expected);
 for(const bad of ['-1','2.5','1e2','a',' 2'])assert.throws(()=>splitQuantity(5,bad));
 assert.throws(()=>splitQuantity(0,'1'));
});
test('split, full move, merge and no-op preserve exposure and never mutate source',()=>{
 const original=JSON.stringify(long);
 const split=move(long,'target',110,105,5,splitQuantity(5,'2'));
 assert.deepEqual(split.targets,[l(105,2),l(110,3)]);
 assert.deepEqual(split.stops,long.stops);
 const merged=move(split,'target',105,110,2,2);
 assert.deepEqual(merged,long);
 assert.deepEqual(move(long,'target',110,120,5,splitQuantity(5,'9')).targets,[l(120,5)]);
 assert.deepEqual(move(long,'stop',90,90,5,1),long);
 assert.equal(JSON.stringify(long),original);
});
test('stale source, oversize, non-tick and crossed market moves are rejected',()=>{
 for(const args of [['target',110,105,4,2],['target',110,105,5,6],['target',110,100,5,1],['target',110,99,5,1],['stop',90,100,5,1],['stop',90,101,5,1],['stop',90,95.5,5,1],['target',110,105,5,1,111]])assert.throws(()=>move(long,...args));
 assert.throws(()=>move(short,'stop',110,99,5,1));
 assert.deepEqual(move(short,'stop',110,105,5,2).stops,[l(105,2),l(110,3)]);
 assert.equal(exitsBeyondMark(long,100),true);
 assert.equal(exitsBeyondMark(long,110),false);
});
test('allocation aggregates exact equal prices and rejects under/over coverage, overlaps and malformed levels',()=>{
 assert.deepEqual(normalizeBracket({...long,targets:[l(110,2),l(110,3)]}),long);
 for(const targets of [[l(110,4)],[l(110,6)],[l(90,5)],[l(110,0)],[l(110.1,5)],[l(110,1.5)]])assert.throws(()=>normalizeBracket({...long,targets}));
 assert.deepEqual(desiredPairs({side:'short',positionQuantity:0,targets:[],stops:[]}),[]);
});
const distributed={side:'long',positionQuantity:5,targets:[l(105,1),l(110,3),l(120,1)],stops:[l(90,4),l(95,1)]};
const mirror=b=>({side:'short',positionQuantity:b.positionQuantity,targets:b.targets.map(x=>l(200-x.priceTicks,x.quantity)),stops:b.stops.map(x=>l(200-x.priceTicks,x.quantity))});
test('pair rank uses nearest target and farthest stop in both directions',()=>{
 const expected=[{targetTicks:105,stopTicks:90,quantity:1},{targetTicks:110,stopTicks:90,quantity:3},{targetTicks:120,stopTicks:95,quantity:1}];
 assert.deepEqual(desiredPairs(distributed),expected);
 assert.deepEqual(desiredPairs(mirror(distributed)),expected.map(p=>({targetTicks:200-p.targetTicks,stopTicks:200-p.stopTicks,quantity:p.quantity})));
 const uneven={...distributed,targets:[l(105,3),l(120,2)],stops:[l(90,1),l(95,4)]};
 assert.deepEqual(desiredPairs(uneven),[{targetTicks:105,stopTicks:90,quantity:1},{targetTicks:105,stopTicks:95,quantity:2},{targetTicks:120,stopTicks:95,quantity:2}]);
});
test('simulated partial target removes farthest stop; closest stop removes farthest target',()=>{
 const afterTarget=virtualExitFill(distributed,{kind:'target',priceTicks:105,fillQuantity:1});
 assert.deepEqual(afterTarget,{side:'long',positionQuantity:4,targets:[l(110,3),l(120,1)],stops:[l(90,3),l(95,1)]});
 const afterStop=virtualExitFill(distributed,{kind:'stop',priceTicks:95,fillQuantity:1});
 assert.deepEqual(afterStop,{side:'long',positionQuantity:4,targets:[l(105,1),l(110,3)],stops:[l(90,4)]});
 for(const [kind,priceTicks] of [['target',105],['stop',95]]){
  const expected=normalizeBracket(mirror(virtualExitFill(distributed,{kind,priceTicks,fillQuantity:1})));
  assert.deepEqual(virtualExitFill(mirror(distributed),{kind,priceTicks:200-priceTicks,fillQuantity:1}),expected);
 }
 const flat=virtualExitFill(long,{kind:'stop',priceTicks:90,fillQuantity:5});
 assert.deepEqual(flat,{side:'long',positionQuantity:0,targets:[],stops:[]});
 assert.throws(()=>virtualExitFill(distributed,{kind:'target',priceTicks:105,fillQuantity:2}));
});
test('partial simulated fill across multiple opposite levels preserves exact quantities',()=>{
 const b={...distributed,targets:[l(105,4),l(120,1)],stops:[l(90,1),l(92,1),l(95,3)]};
 const out=virtualExitFill(b,{kind:'target',priceTicks:105,fillQuantity:3});
 assert.deepEqual(out.targets,[l(105,1),l(120,1)]);
 assert.deepEqual(out.stops,[l(95,2)]);
 assert.equal(out.positionQuantity,2);
});
