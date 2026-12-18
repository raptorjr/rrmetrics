const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bracketFields,signedBracketFields,validBracketBody,bracketChildrenMatch,bracketEntryPriceValid,nativeTrailingExit}=require('./practiceNativeBrackets');
const accountId=7,contractId='CON.F.US.MGC.G27',tickSize=.1;
const body={accountId,contractId,type:1,side:0,size:2,limitPrice:3780,stopLossBracket:{ticks:10,type:4},takeProfitBracket:{ticks:20,type:1}};
const parent={id:42,accountId,contractId,type:1,side:0,size:2,status:1,fillVolume:0};
const stop={id:43,accountId,contractId,type:4,side:1,size:2,status:8,parentOrderId:42,linkedOrderId:44,fillVolume:0,stopPrice:3779};
const target={...stop,id:44,type:1,linkedOrderId:43,limitPrice:3782,stopPrice:null};
const match=(patch={})=>bracketChildrenMatch({body,parent,children:[stop,target],tickSize,...patch});
test('native fixed bracket distances have no local upper cap; trailing stops retain their bound',()=>{
 assert.deepEqual(bracketFields({mode:'auto-oco',stopTicks:6,targetTicks:1000,stopKind:'trailing'}),{stopLossBracket:{ticks:6,type:5},takeProfitBracket:{ticks:1000,type:1}});
 for(const value of [0,5,6.5,Number.MAX_SAFE_INTEGER+1,'10',NaN,Infinity])assert.equal(bracketFields({mode:'auto-oco',stopTicks:value,targetTicks:20}),null);
 assert.equal(bracketFields({mode:'position',stopTicks:10,targetTicks:20}),null);
 assert.equal(bracketFields({mode:'auto-oco',stopTicks:10,targetTicks:20,stopKind:'other'}),null);
 assert.equal(bracketEntryPriceValid(body,3781),true);assert.equal(bracketEntryPriceValid(body,3780),false);
 assert.equal(bracketEntryPriceValid({...body,type:4,stopPrice:3782},3781),true);
 assert.equal(bracketEntryPriceValid({...body,type:2},null),false);
 // Through-the-market limits are accepted only when the caller opts in (native unit entry), bounded to 400 ticks.
 const lim={...body,type:1,side:0,limitPrice:3705};
 assert.equal(bracketEntryPriceValid(lim,3700),false);
 assert.equal(bracketEntryPriceValid(lim,3700,{tickSize:0.1}),true);
 assert.equal(bracketEntryPriceValid({...lim,limitPrice:3700.1+40},3700,{tickSize:0.1}),false);
 assert.equal(bracketEntryPriceValid({...lim,side:1,limitPrice:3695},3700,{tickSize:0.1}),true);
 assert.equal(bracketEntryPriceValid({...lim,side:1,limitPrice:3695},3700),false);
 assert.equal(bracketEntryPriceValid(lim,3700,{tickSize:0}),false);
});
test('exact pending and activated bracket children must agree on identities, status, size, links, price and zero fills',()=>{
 assert.equal(match(),true);
 for(const patch of [{parentOrderId:99},{linkedOrderId:99},{status:1},{size:1},{fillVolume:1},{fillVolume:undefined},{stopPrice:3778},{accountId:99},{contractId:'wrong'},{side:0},{id:44}])assert.equal(match({children:[{...stop,...patch},target]}),false);
 assert.equal(match({children:[stop]}),false);
 const filled={...parent,status:2,filledPrice:3780.2,fillVolume:2};
 assert.equal(match({parent:filled,children:[{...stop,status:1,stopPrice:3779.2},{...target,status:1,limitPrice:3782.2}]}),true);
 const trailBody={...body,stopLossBracket:{ticks:10,type:5}};
 assert.equal(match({body:trailBody,children:[{...stop,type:5,trailPrice:-1},target]}),true);
 assert.equal(match({body:trailBody,children:[{...stop,type:5,trailPrice:1},target]}),false);
 assert.equal(match({body:trailBody,children:[{...stop,type:5,trailPrice:-2},target]}),false);
 assert.equal(match({body:trailBody,children:[{...stop,type:5,trailPrice:3779},target]}),false);
 // VARIANT (absent): a filled parent's working trailing child reports no distance,
 // only its live level, near fill - 10 ticks (3779.2) within the owner tolerance.
 const live=(patch)=>match({body:trailBody,parent:filled,children:[{...stop,type:5,status:6,trailPrice:null,stopPrice:3779.2,...patch},{...target,status:1,limitPrice:3782.2}]});
 assert.equal(live(),true);assert.equal(live({stopPrice:3778.9}),true);assert.equal(live({trailPrice:0,stopPrice:3777.2}),true);
 for(const patch of [{trailPrice:1},{trailPrice:-1},{stopPrice:null},{stopPrice:3780.3},{stopPrice:3780.2},{stopPrice:3779.25},{stopPrice:3776.1},{stopPrice:3782.3}])assert.equal(live(patch),false,JSON.stringify(patch));
});
test('active trail edit is allowed only with explicit complete native pair and matching net exposure',()=>{
 const p={id:55,accountId,contractId,type:1,size:2,averagePrice:3780};
 const trail={...stop,type:5,status:1,trailPrice:1},tp={...target,status:1};
 const c={accountId,contractId,positions:[p],orders:[trail,tp]};
 assert.equal(nativeTrailingExit(c,43),true);
 for(const patch of [{parentOrderId:null},{parentOrderId:99},{size:1},{fillVolume:1},{linkedOrderId:999},{status:8},{side:0}])assert.equal(nativeTrailingExit({...c,orders:[{...trail,...patch},tp]},43),false);
 assert.equal(nativeTrailingExit({...c,positions:[{...p,size:1}]},43),false);
 assert.equal(nativeTrailingExit({...c,orders:[trail,tp,{...tp,id:45}]},43),false);
});

test('wire offsets use entry direction, but legacy unsigned records remain read-compatible',()=>{
 const draft={mode:'auto-oco',stopTicks:10,targetTicks:20};
 assert.deepEqual(signedBracketFields(draft,0),{stopLossBracket:{ticks:-10,type:4},takeProfitBracket:{ticks:20,type:1}});
 assert.deepEqual(signedBracketFields(draft,1),{stopLossBracket:{ticks:10,type:4},takeProfitBracket:{ticks:-20,type:1}});
 assert.equal(signedBracketFields(draft,null),null);
 assert.equal(validBracketBody(body),true);assert.equal(validBracketBody(body,{allowLegacyUnsigned:false}),false);
 const signed={...body,...signedBracketFields(draft,0)};
 assert.equal(validBracketBody(signed,{allowLegacyUnsigned:false}),true);assert.equal(match({body:signed}),true);
 const short={...body,side:1,...signedBracketFields(draft,1)};
 assert.equal(match({body:short,parent:{...parent,side:1},children:[{...stop,side:0,stopPrice:3781},{...target,side:0,limitPrice:3778}]}),true);
 assert.equal(validBracketBody({...signed,stopLossBracket:{type:4,ticks:-1001}}),true);
 assert.equal(validBracketBody({...signed,stopLossBracket:{type:5,ticks:-1001}}),false);
 assert.equal(validBracketBody({...signed,takeProfitBracket:{type:1,ticks:-20}}),false);
 assert.equal(validBracketBody({...short,stopLossBracket:{type:4,ticks:-10}}),false);
 const trail={...body,...signedBracketFields({...draft,stopKind:'trailing'},0)};
 assert.equal(match({body:trail,children:[{...stop,type:5,trailPrice:-1},target]}),true);
 const shortTrail={...body,side:1,...signedBracketFields({...draft,stopKind:'trailing'},1)};
 assert.equal(match({body:shortTrail,parent:{...parent,side:1},children:[{...stop,type:5,side:0,trailPrice:1},{...target,side:0,limitPrice:3778}]}),true);
 assert.equal(match({body:shortTrail,parent:{...parent,side:1},children:[{...stop,type:5,side:0,trailPrice:-1},{...target,side:0,limitPrice:3778}]}),false);
});

 test('large fixed distances survive signed payload and exact native child verification on both sides',()=>{
 for(const side of [0,1]){
  const direction=side===0?1:-1,stopTicks=1835,targetTicks=7340;
  const draft={mode:'auto-oco',stopTicks,targetTicks,stopKind:'fixed'};
  const fields=signedBracketFields(draft,side),wire={...body,side,...fields};
  assert.deepEqual(fields,{stopLossBracket:{ticks:-direction*stopTicks,type:4},takeProfitBracket:{ticks:direction*targetTicks,type:1}});
  assert.equal(validBracketBody(wire,{allowLegacyUnsigned:false}),true);
  const children=[{...stop,side:1-side,stopPrice:3780-direction*stopTicks*tickSize},{...target,side:1-side,limitPrice:3780+direction*targetTicks*tickSize}];
  assert.equal(match({body:wire,parent:{...parent,side},children}),true);
  assert.equal(match({body:wire,parent:{...parent,side},children:[children[0],{...children[1],limitPrice:children[1].limitPrice+tickSize}]}),false);
  assert.equal(bracketFields({...draft,stopKind:'trailing'}),null);
  assert.equal(bracketFields({...draft,stopKind:'trailing',stopTicks:1000}).takeProfitBracket.ticks,targetTicks);
 }
});
