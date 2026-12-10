const {test}=require('node:test');
const assert=require('node:assert/strict');
const {trailLevelTicks,distanceTicks,trailDistanceReport}=require('./practiceTrailingStop');
test('absolute request level, side, tick alignment and readback distance are distinct',()=>{
 assert.equal(trailLevelTicks(70.44,70.50,1,.01),6);
 assert.equal(trailLevelTicks(70.56,70.50,0,.01),6);
 assert.equal(distanceTicks(.06,.01),6);
 for(const level of [.06,70.50,70.55,70.445,60.49,NaN])assert.equal(trailLevelTicks(level,70.50,1,.01),null);
 assert.equal(trailLevelTicks(60.5,70.50,1,.01),1000);
 assert.equal(distanceTicks(.065,.01),null);
 const ack={command:{route:'Order/place',body:{type:5}},context:{tickSize:.01},trailExpectedTicks:6};
 assert.deepEqual(trailDistanceReport(ack,{trailPrice:.07}),{expectedTicks:6,actualTicks:7,differs:true,exceedsLimit:false});
 assert.equal(trailDistanceReport(ack,{trailPrice:10.01}).exceedsLimit,true);
});
