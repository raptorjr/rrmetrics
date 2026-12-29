// Independent-order tests and Close all against an offline fake gateway.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPracticeDirectIo,createPracticeCloseAll}=require('./practiceCloseAll');
const {createIndependentOrderTests}=require('./practiceIndependentOrders');
const accountId=77,contractId='CON.F.US.MGC.G27',tick=.1,mark=3642.4;
const round=v=>Number(v.toPrecision(14));
// net: automatic position bracket. linked: provider also manages separate orders.
function gateway({net=true,linked=false,netOnReverse=true,practice=true,risk=null,moveStop='yes',target=false,moveTarget=true,cancelTarget='yes',shrink=true,targetReturns=false,hits=null,farLimit=Infinity,farTargetLimit=Infinity,trail='refuse',trailGoesWithPosition=false,marks=null,resetOnAdd=false,failFirstClose=false,stuckOrder=false,limitReads=0,orders=[],positions=[]}={}){
 let next=100,closeFailures=failFirstClose?1:0,reads=limitReads,at=0;const calls=[];
 const mine=new Set();
 const native=o=>!mine.has(o.id);
 const sync=(opened=false)=>{
  const p=positions[0];
  if(!p){orders=orders.filter(o=>!native(o)&&!linked&&!(trailGoesWithPosition&&o.type===5));return;}
  if(opened&&net&&(netOnReverse||p.type===1))orders.push({id:next++,accountId,contractId,type:4,side:p.type===1?1:0,size:p.size,status:1,stopPrice:round(p.averagePrice-(p.type===1?1:-1)*(risk?risk/p.size:250)*tick),limitPrice:null});
  if((opened||(targetReturns&&!orders.some(o=>native(o)&&o.type===1)))&&target)orders.push({id:next++,accountId,contractId,type:1,side:p.type===1?1:0,size:p.size,status:1,limitPrice:round(p.averagePrice+(p.type===1?1:-1)*(risk/p.size)*tick),stopPrice:null});
  if(shrink)orders=orders.map(o=>native(o)||linked?{...o,size:p.size}:o);
 };
 const trade=(side,size,price)=>{
  const p=positions[0],signed=(p?(p.type===1?1:-1)*p.size:0)+(side===0?1:-1)*size;
  positions=signed?[{id:5,accountId,contractId,type:signed>0?1:2,size:Math.abs(signed),averagePrice:p?.averagePrice??price}]:[];sync(!p&&!!signed);
 };
 const fetcher=async(url,opts)=>{
  const route=url.split('/api/')[1],b=JSON.parse(opts.body);calls.push({route,b});
  // Stops one tick apart: 'clean' fills them one after another, 'both' at once.
  if(route==='Order/v2/query'&&hits&&positions[0]){
   const near=orders.filter(o=>o.type===4&&Math.abs(o.stopPrice-mark)<10*tick),inner=near.find(o=>!native(o)),outer=near.find(native);
   if(outer){const fire=o=>{orders=orders.filter(x=>x!==o);trade(o.side,o.size,mark);};
    if(hits==='both'&&inner){orders=orders.filter(o=>o!==inner&&o!==outer);trade(inner.side,inner.size+outer.size,mark);}
    else if(hits==='clean')fire(inner??outer);}
  }
  let payload={},ok=true;
  if(route==='Account/search')payload={accounts:[{id:accountId,name:practice?'PRAC-V2-1':'50KTC-1',simulated:true,canTrade:true,isVisible:true}]};
  else if(route==='Order/v2/query'){if(reads-->0)return {ok:false,status:429,json:async()=>({})};payload={orders,totalCount:orders.length};}
  else if(route==='Position/searchOpen')payload={positions};
  else if(route==='Order/place'){const id=next++;payload={orderId:id};if(b.type===2)trade(b.side,b.size,mark);else{mine.add(id);orders.push({id,accountId,contractId,type:b.type,side:b.side,size:b.size,status:1,limitPrice:b.limitPrice,stopPrice:b.type===5?b.trailPrice:b.stopPrice,...(b.type===5?{trailPrice:round(Math.abs(mark-b.trailPrice))}:{})});}if(resetOnAdd&&b.type===2){const p=positions[0];orders=orders.map(o=>native(o)&&p?{...o,stopPrice:round(p.averagePrice-(p.type===1?1:-1)*risk/p.size*tick)}:o);}}
  else if(route==='Order/modify'&&b.trailPrice!=null){const o=orders.find(x=>x.id===b.orderId);if(trail==='native'&&o&&native(o)){o.type=5;o.trailPrice=round(Math.abs(mark-b.trailPrice));}else if(trail!=='ignore')ok=false;}
  else if(route==='Order/modify'){const o=orders.find(x=>x.id===b.orderId);if(b.stopPrice!=null){assert.ok(o.side===1?b.stopPrice<mark:b.stopPrice>mark);if(moveStop==='no'||Math.abs(b.stopPrice-mark)/tick>farLimit+.5)ok=false;else if(moveStop==='yes')o.stopPrice=b.stopPrice;return {ok:true,status:200,json:async()=>({success:ok,errorCode:ok?0:2})};}if(native(o)){assert.ok(o.side===1?b.limitPrice>mark:b.limitPrice<mark);if(moveTarget&&Math.abs(b.limitPrice-mark)/tick<=farTargetLimit+.5)o.limitPrice=b.limitPrice;else ok=false;return {ok:true,status:200,json:async()=>({success:ok,errorCode:ok?0:2})};}orders=orders.filter(x=>x!==o);assert.ok(o.side===1?b.limitPrice<mark:b.limitPrice>mark);trade(o.side,o.size,mark);}
  else if(route==='Order/cancel'){const o=orders.find(x=>x.id===b.orderId);if(positions.length&&o&&native(o)&&cancelTarget!=='yes'){if(cancelTarget==='no')ok=false;else orders=orders.filter(x=>!native(x));}else if(!stuckOrder)orders=orders.filter(o=>o.id!==b.orderId);}
  else if(route==='Position/partialCloseContract')trade(positions[0].type===1?1:0,b.size,mark);
  else if(route==='Position/closeContract'){if(closeFailures-->0)ok=false;else{positions=positions.filter(p=>p.contractId!==b.contractId);sync();}}
  else throw Error('unexpected '+route);
  return {ok:true,status:200,json:async()=>({success:ok,errorCode:ok?0:2,...payload})};
 };
 const delay=async ms=>{at+=ms;},clock=()=>at;
 const io=createPracticeDirectIo({accountId,getToken:async()=>'t',authorize:async()=>true,fetcher});
 return {io,delay,clock,calls,closeAll:createPracticeCloseAll({io,delay,clock}),state:()=>({orders,positions}),sent:()=>calls.filter(c=>/^(Order\/(place|modify|cancel)|Position\/(close|partial))/.test(c.route)).map(c=>c.route)};
}
const run=(g,extra={})=>createIndependentOrderTests({io:g.io,closeAll:g.closeAll,contractId,tickSize:tick,mark:()=>mark,delay:g.delay,clock:g.clock,...extra});

test('all four tests are answered, for buys and sells, and end verified flat',async()=>{
 for(const side of ['buy','sell']){
  const g=gateway(),r=await run(g,{side,tests:['tp-closes','reduce-close','native-net','reverse']}).run();
  assert.equal(r.status,'passed',JSON.stringify(r));
  const [a,b,c,d]=r.tests;
  assert.deepEqual(a.answer,{separateSl:2,nativeStop:'none'});
  assert.deepEqual(b.answer.afterReduce,{nativeStop:1,separateSl:2,separateTp:2});
  assert.match(c.conclusion,/always matched/);
  assert.deepEqual(d.answer,{leftover:'opened reverse',reverseSize:1,nativeStop:1});
  assert.deepEqual(g.state(),{orders:[],positions:[]});
  assert.ok(!/"(id|orderId|accountId)":\d/.test(JSON.stringify(r).replace(/"id":"/g,'')));
 }
});
test('a provider that manages separate orders is reported as such',async()=>{
 const r=await run(gateway({linked:true})).run();
 assert.match(r.tests[0].conclusion,/cancelled the separate SL/);
 assert.match(r.tests[1].conclusion,/shrank with the position.*Both were cancelled/);
 assert.deepEqual(r.tests[3].answer,{leftover:'none'});
});
test('a reverse position without a native stop is a clear negative answer',async()=>{
 const r=await run(gateway({netOnReverse:false}),{tests:['reverse']}).run();
 assert.equal(r.tests[0].answer.nativeStop,'none');assert.match(r.tests[0].conclusion,/did not get/);
});
test('missing automatic bracket stops tests 3 and 4 before separate orders and still closes',async()=>{
 const g=gateway({net:false}),r=await run(g,{tests:['native-net','reverse']}).run();
 assert.equal(r.status,'finished');assert.ok(r.tests.every(t=>/automatic bracket/.test(t.reason)));
 assert.deepEqual(g.sent(),['Order/place','Position/closeContract','Order/place','Position/closeContract']);
});
test('an account that is not flat is never touched by the tests',async()=>{
 const g=gateway({positions:[{id:5,accountId,contractId,type:1,size:1,averagePrice:mark}]});
 const r=await run(g).run();assert.equal(r.status,'stopped');assert.deepEqual(g.sent(),[]);
});
test('stopping during a test sends nothing new except the final close',async()=>{
 const g=gateway();const t=run(g,{onProgress:p=>{if(p.message.includes('separate SL and TP placed'))t.stop();}});
 const r=await t.run();assert.equal(r.status,'stopped');assert.equal(r.tests.length,1);
 assert.equal(g.sent().filter(x=>x==='Order/place').length,3);assert.ok(!g.sent().includes('Order/modify'));
 assert.deepEqual(g.state(),{orders:[],positions:[]});
});
test('Close all handles every market, closes positions before orders and never places an order',async()=>{
 const other='CON.F.US.MNQ.H27',g=gateway({positions:[{id:5,accountId,contractId,type:1,size:3,averagePrice:mark},{id:6,accountId,contractId:other,type:2,size:1,averagePrice:21000}],orders:[{id:1,accountId,contractId:other,type:99,side:0,size:1,status:1}]});
 const r=await g.closeAll.run();assert.equal(r.status,'flat');assert.deepEqual(g.sent(),['Position/closeContract','Position/closeContract','Order/cancel']);
});
test('Close all retries from a fresh read after a refused close and waits out a rate limit',async()=>{
 const g=gateway({failFirstClose:true,limitReads:2,positions:[{id:5,accountId,contractId,type:1,size:1,averagePrice:mark}]});
 const r=await g.closeAll.run();assert.equal(r.status,'flat');assert.equal(r.rounds,2);
});
test('Close all reports a stuck order instead of claiming flat',async()=>{
 const r=await gateway({stuckOrder:true,orders:[{id:1,accountId,contractId,type:1,side:0,size:1,status:1}]}).closeAll.run();
 assert.equal(r.status,'not-flat');assert.equal(r.rounds,3);
});
test('Close all refuses a non-Practice account and a locked device without sending',async()=>{
 const p={positions:[{id:5,accountId,contractId,type:1,size:1,averagePrice:mark}]};
 const g=gateway({...p,practice:false});assert.equal((await g.closeAll.run()).status,'refused');assert.deepEqual(g.sent(),[]);
 const h=gateway(p),locked=createPracticeCloseAll({io:{...h.io,authorize:async()=>false},delay:h.delay});
 assert.equal((await locked.run()).status,'refused');assert.deepEqual(h.sent(),[]);
});
test('a second Close all press joins the running one',async()=>{
 const g=gateway({positions:[{id:5,accountId,contractId,type:1,size:1,averagePrice:mark}]});
 const [a,b]=await Promise.all([g.closeAll.run(),g.closeAll.run()]);
 assert.equal(a,b);assert.deepEqual(g.sent(),['Position/closeContract']);
});
test('scaling reports a fixed stop distance, a successful move and matching sizes',async()=>{
 for(const side of ['buy','sell']){
  const g=gateway({risk:500}),r=await run(g,{side,tests:['scaling']}).run(),a=r.tests[0].answer,s=side==='buy'?-1:1;
  assert.equal(r.status,'passed',JSON.stringify(r));
  assert.deepEqual(a.sizes.map(x=>[x.size,x.nativeStop,x.ticks]),[[1,1,500*s],[2,2,500*s],[5,5,500*s],[10,10,500*s]]);
  assert.equal(a.move.accepted,true);assert.equal(a.move.ticks,150*s);assert.deepEqual([a.afterReduce.size,a.afterAdd.size],[5,6]);
  assert.match(r.tests[0].conclusion,/could move it and it stayed.*always matched/);
  assert.deepEqual(g.state(),{orders:[],positions:[]});
 }
});
test('scaling reports a stop that TopstepX recalculates on every add',async()=>{
 const r=await run(gateway({risk:500,resetOnAdd:true}),{tests:['scaling']}).run();
 assert.deepEqual(r.tests[0].answer.sizes.map(x=>x.ticks),[-500,-250,-100,-50]);
 assert.match(r.tests[0].conclusion,/moved it again/);
});
test('a refused or ignored stop move is an answer, not a stopped test',async()=>{
 for(const [moveStop,text] of [['no',/refused to let RR move it/],['ignored',/did not go there/]]){
  const g=gateway({risk:500,moveStop}),r=await run(g,{tests:['scaling']}).run();
  assert.equal(r.status,'passed',JSON.stringify(r));assert.match(r.tests[0].conclusion,text);
  assert.equal(g.sent().filter(x=>x==='Order/modify').length,1);assert.deepEqual(g.state(),{orders:[],positions:[]});
 }
});
test('the outer-bracket test answers all four questions for buys and sells',async()=>{
 for(const side of ['buy','sell']){
  const g=gateway({risk:500,target:true}),r=await run(g,{side,tests:['outer']}).run(),a=r.tests[0].answer,s=side==='buy'?1:-1;
  assert.equal(r.status,'passed',JSON.stringify(r));
  assert.deepEqual(a.opened,{size:10,stop:{size:10,ticks:-50*s},target:{size:10,ticks:50*s}});
  assert.deepEqual([a.moved.stop.ticks,a.moved.target.ticks],[-150*s,200*s]);
  assert.deepEqual([a.afterInnerTp.size,a.afterInnerTp.stop.size,a.afterInnerTp.target.size],[6,6,6]);
  assert.deepEqual([a.removed.target,a.removed.stop.size,a.afterAdd.target,a.afterAdd.stop.size,a.afterClose.ordersLeft],['none',6,'none',7,0]);
  assert.match(r.tests[0].conclusion,/could move the native TP.*shrank to match.*remove the native TP and keep the stop\.$/);
  assert.deepEqual(g.state(),{orders:[],positions:[]});
 }
});
test('outer-bracket negatives are clear answers and still end flat',async()=>{
 for(const [options,text] of [[{moveTarget:false},/refused to move the native TP/],[{cancelTarget:'no'},/could not be removed/],[{cancelTarget:'both'},/also removed the stop/],[{shrink:false},/did not match after the separate TP/],[{targetReturns:true},/brought the TP back/]]){
  const g=gateway({risk:500,target:true,...options}),r=await run(g,{tests:['outer']}).run();
  assert.equal(r.status,'passed',JSON.stringify(r));assert.match(r.tests[0].conclusion,text);assert.deepEqual(g.state(),{orders:[],positions:[]});
 }
 const g=gateway({risk:500}),r=await run(g,{tests:['outer']}).run();
 assert.match(r.tests[0].reason,/set Profit/);assert.deepEqual(g.sent(),['Order/place','Position/closeContract','Order/cancel']);
});
test('overlapping stops: a reverse position is a clear yes and ends the test',async()=>{
 for(const side of ['buy','sell']){
  const g=gateway({risk:500,target:true,hits:'both'}),r=await run(g,{side,tests:['overlap']}).run(),t=r.tests[0];
  assert.equal(r.status,'passed',JSON.stringify(r));assert.equal(t.answer.rounds.length,1);assert.equal(t.answer.rounds[0].endSize,-3);
  assert.match(t.conclusion,/^Yes: .* reverse position of 3/);assert.deepEqual(g.state(),{orders:[],positions:[]});
 }
});
test('overlapping stops: clean rounds are not reported as proof, and an untouched market asks for a rerun',async()=>{
 const g=gateway({risk:500,target:true,hits:'clean'}),r=await run(g,{tests:['overlap']}).run(),t=r.tests[0];
 assert.equal(r.status,'passed',JSON.stringify(r));assert.deepEqual(t.answer.rounds.map(x=>[x.result,x.partialSeen]),Array(3).fill(['closed cleanly',true]));
 assert.match(t.conclusion,/3 of 3 .*does not prove/);assert.deepEqual(g.state(),{orders:[],positions:[]});
 const h=gateway({risk:500,target:true}),u=await run(h,{tests:['overlap']}).run();
 assert.equal(u.status,'finished');assert.match(u.tests[0].reason,/Run this test again/);assert.deepEqual(h.state(),{orders:[],positions:[]});
});
test('stopping while waiting for the stops closes everything',async()=>{
 const g=gateway({risk:500,target:true}),t=run(g,{tests:['overlap'],delay:async ms=>{await g.delay(ms);if(g.clock()>30000)t.stop();}});
 const r=await t.run();assert.notEqual(r.status,'passed');assert.match(r.tests[0].reason,/Stopped/);assert.equal(r.tests[0].answer.rounds.length,1);assert.deepEqual(g.state(),{orders:[],positions:[]});
});
test('overlapping stops follow a rising market, inner SL first, without crowding out RR account updates',async()=>{
 const g=gateway({risk:500,target:true}),start=round(mark-3);let m=start;
 const r=await run(g,{tests:['overlap'],mark:()=>m,delay:async ms=>{await g.delay(ms);if(g.clock()>10000&&g.clock()<40000)m=round(m+.1);}}).run();
 const row=r.tests[0].answer.rounds[0];assert.ok(row.follows>=2,JSON.stringify(row));
 const moves=g.calls.filter(c=>c.route==='Order/modify').map(c=>c.b),tail=moves.slice(1,3);
 assert.ok(tail[0].orderId!==tail[1].orderId&&tail[0].stopPrice>tail[1].stopPrice);
 const reads=g.calls.filter(c=>c.route==='Order/v2/query').length,minutes=r.durationMs/60000;
 assert.ok(reads*2/minutes<80,'requests per minute '+reads*2/minutes);
});
test('far distance: every step accepted, both stay when adding and come back',async()=>{
 for(const side of ['buy','sell']){
  const g=gateway({risk:500,target:true}),r=await run(g,{side,tests:['far']}).run(),a=r.tests[0].answer;
  assert.equal(r.status,'passed',JSON.stringify(r));assert.deepEqual(a.largest,{stop:20000,target:20000});
  assert.equal(a.attempts.length,5);assert.deepEqual([a.afterAdd.stop.size,a.afterAdd.target.size,a.afterClose.ordersLeft],[2,2,0]);
  assert.match(r.tests[0].conclusion,/SL accepted 20000 ticks.*Both stayed.*moved back\.$/);assert.deepEqual(g.state(),{orders:[],positions:[]});
 }
});
test('far distance: each side stops at its own limit and the refusal is an answer',async()=>{
 const g=gateway({risk:500,target:true,farLimit:2500,farTargetLimit:5000}),r=await run(g,{tests:['far']}).run(),t=r.tests[0];
 assert.equal(r.status,'passed',JSON.stringify(r));assert.deepEqual(t.answer.largest,{stop:2500,target:5000});
 assert.equal(t.answer.attempts.length,4);assert.equal(t.answer.attempts[2].stop.accepted,false);assert.equal(t.answer.attempts[2].stop.errorCode,2);
 assert.equal(t.refusal,undefined);assert.deepEqual(g.state(),{orders:[],positions:[]});
 const none=await run(gateway({risk:500,target:true,moveStop:'no',moveTarget:false}),{tests:['far']}).run();
 assert.match(none.tests[0].conclusion,/SL could not be moved to 1000.*TP could not be moved.*could not both be moved back/);
});

// Test 15. markAt moves the market (and trailing stops with it) as time passes.
function trailRun(opts,side='buy'){
 const g=gateway(opts);let now=mark,peak=mark,t0=null;const dir=side==='buy'?1:-1;
 // The market starts moving once a trailing stop exists.
 const move=()=>{if(t0===null){if(!g.state().orders.some(o=>o.type===5))return mark;t0=g.clock();}const t=g.clock()-t0;now=round(mark+dir*(opts.rise??0)*Math.min(t/20000,1)*tick);if(dir*(now-peak)>0){const step=now-peak;peak=now;if(opts.follows!==false)for(const o of g.state().orders)if(o.type===5)o.stopPrice=round(o.stopPrice+step);}return now;};
 return {g,r:createIndependentOrderTests({io:g.io,closeAll:g.closeAll,contractId,tickSize:tick,mark:move,delay:g.delay,clock:g.clock,side,tests:['trail']}).run()};
}
test('trailing: a native stop that becomes a trailing stop is the answer, for buys and sells',async()=>{
 for(const side of ['buy','sell']){
  const {g,r:p}=trailRun({trail:'native',rise:8},side),r=await p;
  assert.equal(r.status,'passed',JSON.stringify(r));
  const t=r.tests[0];
  assert.equal(t.answer.nativeToTrailing.nowIs,'trailing');assert.equal(t.answer.nativeToTrailing.trailTicks,100);
  assert.equal(t.answer.follow.trails,'yes');assert.equal(t.answer.separate,undefined);
  assert.match(t.conclusion,/turned the native stop into a trailing stop.*followed.*gone after the close/);
  assert.ok(!g.sent().includes('Order/place')||g.calls.filter(c=>c.route==='Order/place').every(c=>c.b.type===2));
  assert.deepEqual(g.state(),{orders:[],positions:[]});
 }
});
test('trailing: a refused change leads to a separate trailing stop that is left after the close',async()=>{
 const {g,r:p}=trailRun({rise:8}),r=await p,t=r.tests[0];
 assert.equal(r.status,'passed',JSON.stringify(r));
 assert.equal(t.answer.nativeToTrailing.accepted,false);assert.equal(t.answer.nativeToTrailing.nowIs,'stop');
 assert.deepEqual(t.answer.separate,{nowIs:'trailing',trailTicks:100,size:1,nativeStop:1});
 const placed=g.calls.find(c=>c.route==='Order/place'&&c.b.type===5).b;
 assert.equal(placed.side,1);assert.ok(placed.trailPrice<mark);
 assert.equal(t.answer.afterClose.trailingStopLeft,true);assert.match(t.conclusion,/kept working after the position closed/);
 assert.deepEqual(g.state(),{orders:[],positions:[]});
});
test('trailing: an ignored change, a provider that cancels it with the position, and a stop that does not follow',async()=>{
 let r=await trailRun({trail:'ignore',trailGoesWithPosition:true,rise:8}).r;
 assert.match(r.tests[0].conclusion,/accepted the request without changing the type.*cancelled it with the position/);
 r=await trailRun({rise:8,follows:false}).r;
 assert.equal(r.tests[0].answer.follow.trails,'no');assert.match(r.tests[0].conclusion,/did not follow/);
});
test('trailing: a quiet market is an unclear answer to run again, and still ends flat',async()=>{
 const {g,r:p}=trailRun({rise:0}),r=await p;
 assert.equal(r.status,'failed');assert.equal(r.tests[0].answer.follow.trails,'unclear');assert.match(r.tests[0].conclusion,/run it again/);
 assert.deepEqual(g.state(),{orders:[],positions:[]});
});
test('trailing: without the automatic bracket nothing but the entry is sent',async()=>{
 const g=gateway({net:false}),r=await run(g,{tests:['trail']}).run();
 assert.match(r.tests[0].reason,/automatic bracket/);assert.deepEqual(g.sent(),['Order/place','Position/closeContract']);
});
