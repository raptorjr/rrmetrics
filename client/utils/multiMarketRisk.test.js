const {test}=require('node:test');
const assert=require('node:assert/strict');
const {RULES,overrideRisk}=require('./personalRisk');
const {createMultiMarketReplay,advanceMarketFrame,submitMarketReplayOrder,marketBook,changeMarketProtection}=require('./multiMarketReplay');
const {syncMarketRisk,advanceRiskManagedMarketFrame,submitRiskManagedMarketOrder,closeRiskManagedMarketPosition}=require('./multiMarketRisk');
const t=Date.parse('2026-11-02T22:55:00Z')/1000;
const a='MNQ::',b='MGC::';
const markets=[{key:a,instrument:'MNQ',intervalSeconds:60},{key:b,instrument:'MGC',intervalSeconds:60}];
const event=(marketKey,time,price,low=price,high=price)=>({marketKey,bar:{time,open:price,close:price,low,high}});
const profile=(mode='lock',rule='dailyLoss',value=30)=>({id:'test',version:1,rules:Object.fromEntries(RULES.map(([id])=>[id,{mode:id===rule?mode:'off',value,unit:rule==='dailyLoss'?'usd':'count'}]))});
const context=(p=profile(),events=[])=>({profile:p,events,session:{startingBalance:10000}});
const initial=(list=markets)=>advanceMarketFrame(createMultiMarketReplay(list),t+60,[event(a,t,100),event(b,t,200)]).state;
const order=(s,key,direction,quantity=1,type='market',price)=>submitMarketReplayOrder(s,key,{direction,type,quantity,price}).state;
test('same-frame protective loss on another market prevents an entry regardless of configured market order',()=>{
 for(const list of [markets,markets.slice().reverse()]){
  let s=initial(list);
  s=order(s,a,'long',1,'limit',99);
  s=order(s,b,'long');
  s=changeMarketProtection(s,b,marketBook(s,b).position.id,{stopPrice:197}).state;
  const r=advanceRiskManagedMarketFrame(s,t+120,[event(a,t+60,98),event(b,t+60,196)],context());
  assert.equal(r.error,undefined);
  assert.equal(marketBook(r.state,a).position,null);assert.equal(marketBook(r.state,a).pendingOrder,null);
  assert.equal(marketBook(r.state,b).position,null);assert.equal(r.state.trades[0].pnl,-30);
  assert.equal(r.risk.rows[0].locked,true);assert.equal(r.risk.events.length,1);
  assert.equal(s.trades.length,0);assert.ok(marketBook(s,a).pendingOrder);
 }
});
test('partial losses across markets lock manual additions, allow reductions and cancel hidden working exposure',()=>{
 let s=initial();
 s=order(s,a,'long',2);s=order(s,b,'long',2);
 s=advanceMarketFrame(s,t+120,[event(a,t+60,95),event(b,t+60,197)]).state;
 let r=submitRiskManagedMarketOrder(s,a,{type:'market',direction:'short',quantity:1},context());
 assert.equal(r.risk.rows[0].locked,false);
 s=order(r.state,a,'long',1,'limit',94);
 r=submitRiskManagedMarketOrder(s,b,{type:'market',direction:'short',quantity:1},context(profile(),r.risk.events));
 assert.equal(r.risk.rows[0].value,40);assert.equal(r.risk.rows[0].locked,true);
 assert.equal(marketBook(r.state,a).pendingOrder,null);
 assert.equal(marketBook(r.state,a).position.quantity,1);assert.equal(marketBook(r.state,b).position.quantity,1);
 const c=context(profile(),r.risk.events);
 const blocked=submitRiskManagedMarketOrder(r.state,a,{type:'market',direction:'long',quantity:1},c);
 assert.match(blocked.error,/lockout/);assert.equal(blocked.state.sequence,r.state.sequence);
 const reduced=submitRiskManagedMarketOrder(r.state,a,{type:'market',direction:'short',quantity:1},c);
 assert.equal(reduced.error,undefined);assert.equal(marketBook(reduced.state,a).position,null);
 const overrides=overrideRisk(c.profile,r.risk,r.state.clock-1,'Reviewed');
 const pending=submitRiskManagedMarketOrder(r.state,a,{type:'market',direction:'long',quantity:1},{...c,events:overrides,overridePending:true});
 assert.match(pending.error,/lockout/);
 const allowed=submitRiskManagedMarketOrder(r.state,a,{type:'market',direction:'long',quantity:1},{...c,events:overrides});
 assert.equal(allowed.error,undefined);assert.equal(marketBook(allowed.state,a).position.quantity,2);
});
test('warnings do not block entries; next-day lock reset follows the historical New York trading day',()=>{
 let s=initial();s=order(s,a,'long',1,'limit',99);s=order(s,b,'long');
 s=changeMarketProtection(s,b,marketBook(s,b).position.id,{stopPrice:197}).state;
 const r=advanceRiskManagedMarketFrame(s,t+120,[event(a,t+60,98),event(b,t+60,196)],context(profile('warn')));
 assert.equal(r.risk.rows[0].locked,false);assert.equal(r.risk.events.length,1);assert.ok(marketBook(r.state,a).position);
 const locked=syncMarketRisk(r.state,context());
 assert.equal(locked.risk.rows[0].locked,true);
 const next=Date.parse('2026-11-02T23:00:00Z')/1000;
 const tomorrow=advanceRiskManagedMarketFrame(locked.state,next+60,[event(a,next,99),event(b,next,200)],context(profile(),locked.risk.events));
 assert.equal(tomorrow.risk.rows[0].locked,false);assert.equal(tomorrow.risk.events.length,1);
});
test('a latched lock cancels exposure in a market with no candle while leaving reductions working',()=>{
 let s=initial();s=order(s,b,'long',2);
 s=order(s,a,'long',1,'limit',99);
 s=order(s,b,'short',1,'limit',201);
 const c=context();
 c.events=[{kind:'trigger',profileKey:'test:1',day:'2026-11-02',rule:'dailyLoss',time:t,tradeCount:0,positionId:null,value:30,limit:30}];
 const r=advanceRiskManagedMarketFrame(s,t+120,[event(b,t+60,200)],c);
 assert.equal(marketBook(r.state,a).pendingOrder,null);assert.ok(marketBook(r.state,b).pendingOrder);
 assert.equal(r.risk.events.length,1);
});
test('direct close by market and position ID immediately triggers lockout and cancels other working exposure',()=>{
 let s=initial();s=order(s,b,'long');
 s=order(s,a,'long',1,'limit',99);
 s=advanceMarketFrame(s,t+120,[event(a,t+60,100),event(b,t+60,196)]).state;
 const id=marketBook(s,b).position.id;
 const wrong=closeRiskManagedMarketPosition(s,a,id,context());
 assert.ok(wrong.error);
 const r=closeRiskManagedMarketPosition(s,b,id,context());
 assert.equal(r.error,undefined);assert.equal(r.trade.pnl,-40);
 assert.equal(r.risk.rows[0].locked,true);
 assert.equal(marketBook(r.state,a).pendingOrder,null);
 assert.equal(marketBook(r.state,b).position,null);
});


test('straddling candle protective loss belongs to new reveal day and blocks same-frame exposure in both book formats',()=>{
 const boundary=Date.parse('2026-11-02T23:00:00Z')/1000;
 const mixed=[{key:a,instrument:'MNQ',intervalSeconds:60},{key:b,instrument:'MGC',intervalSeconds:120}];
 for(const multipleOrders of [false,true]){
  let s=advanceMarketFrame(createMultiMarketReplay(mixed,{multipleOrders}),boundary-60,[event(a,boundary-120,100),event(b,boundary-180,200)]).state;
  s=order(s,a,'long',1,'limit',99);
  s=order(s,b,'long');
  s=changeMarketProtection(s,b,marketBook(s,b).position.id,{stopPrice:197}).state;
  const r=advanceRiskManagedMarketFrame(s,boundary,[event(a,boundary-60,100)],context());
  assert.equal(r.error,undefined);assert.equal(r.risk.day,'2026-11-02');assert.equal(r.risk.events.length,0);
  const next=advanceRiskManagedMarketFrame(r.state,boundary+60,[event(a,boundary,98),event(b,boundary-60,196)],context(profile(),r.risk.events));
  assert.equal(next.error,undefined);
  assert.equal(next.risk.day,'2026-11-03');assert.equal(next.risk.rows[0].locked,true);
  assert.equal(next.risk.events[0].time,boundary+59);assert.equal(next.risk.events[0].value,30);
  assert.equal(next.state.trades[0].exitTime,boundary-60);
  assert.equal(next.state.trades[0].revealedAt,boundary+60);
  assert.equal(marketBook(next.state,a).position,null);
  assert.equal(require('./replayOrderQueue').workingOrders(marketBook(next.state,a)).length,0);
  assert.equal(syncMarketRisk(next.state,context(profile(),next.risk.events)).risk.events.length,1);
 }
});
test('manual reductions on a straddling completed candle trigger the same new-day limit; closing remains available',()=>{
 const boundary=Date.parse('2026-11-02T23:00:00Z')/1000;
 const market={key:b,instrument:'MGC',intervalSeconds:120};
 let s=advanceMarketFrame(createMultiMarketReplay([market],{multipleOrders:true}),boundary-60,[event(b,boundary-180,200)]).state;
 s=order(s,b,'long',2);
 const r=advanceRiskManagedMarketFrame(s,boundary+60,[event(b,boundary-60,196)],context());
 assert.equal(r.error,undefined);assert.equal(r.risk.rows[0].locked,false);
 const partial=submitRiskManagedMarketOrder(r.state,b,{type:'market',direction:'short',quantity:1},context());
 assert.equal(partial.error,undefined);assert.equal(partial.risk.rows[0].locked,true);
 assert.equal(partial.risk.rows[0].value,40);assert.equal(partial.risk.events[0].day,'2026-11-03');
 const c=context(profile(),partial.risk.events);
 assert.match(submitRiskManagedMarketOrder(partial.state,b,{type:'market',direction:'long',quantity:1},c).error,/lockout/);
 const close=closeRiskManagedMarketPosition(partial.state,b,marketBook(partial.state,b).position.id,c);
 assert.equal(close.error,undefined);assert.equal(close.trade.pnl,-80);assert.equal(close.risk.events.length,1);
 assert.equal(close.risk.rows[0].value,80);
});
test('last candle ending exactly at rollover uses old day; next reveal resets old lock',()=>{
 const boundary=Date.parse('2026-07-06T22:00:00Z')/1000;
 const market={key:b,instrument:'MGC',intervalSeconds:120};
 let s=advanceMarketFrame(createMultiMarketReplay([market],{multipleOrders:true}),boundary-120,[event(b,boundary-240,200)]).state;
 s=order(s,b,'long');s=changeMarketProtection(s,b,marketBook(s,b).position.id,{stopPrice:197}).state;
 const old=advanceRiskManagedMarketFrame(s,boundary,[event(b,boundary-120,196)],context());
 assert.equal(old.risk.day,'2026-07-06');assert.equal(old.risk.rows[0].locked,true);
 const next=advanceRiskManagedMarketFrame(old.state,boundary+120,[event(b,boundary,200)],context(profile(),old.risk.events));
 assert.equal(next.error,undefined);assert.equal(next.risk.day,'2026-07-07');
 assert.equal(next.risk.rows[0].value,0);assert.equal(next.risk.rows[0].locked,false);
 assert.equal(next.risk.events.length,1);
 assert.equal(submitRiskManagedMarketOrder(next.state,b,{type:'market',direction:'long',quantity:1},context(profile(),next.risk.events)).error,undefined);
});
