const test=require('node:test'),assert=require('node:assert/strict');
const {virtualDay,practiceTimeLabel,practiceChartTimeFormatter,replayChartTimeFormatter,priceMaskOffset,practiceBarTransform,practiceMarkets}=require('./replayPracticeMask');
const {getInstrumentSpec,applyReplayFill,advanceReplayOrders}=require('./backtestingReplay');
const {replayMarketSymbol}=require('./replayChartMarkets');
const session={id:'practice-month-one',startTime:'2026-10-31T23:00:00Z',mask:{version:1,hideDates:true,shiftPrices:true}};
test('virtual dates preserve real civil day and DST clock, but do not print real dates',()=>{
 const first=Date.parse('2026-11-01T05:30:00Z'),second=Date.parse('2026-11-01T06:30:00Z');
 const zone='America/New_York',formatter=practiceChartTimeFormatter(session);
 assert.equal(virtualDay(first,session.startTime,zone),'Day 02 · Sun');
 assert.equal(virtualDay(second,session.startTime,zone),'Day 02 · Sun');
 assert.equal(formatter(first,{kind:'crosshair',timeZone:zone}),formatter(second,{kind:'crosshair',timeZone:zone}));
 for(const kind of ['year','month','day','time','crosshair'])assert.doesNotMatch(formatter(second,{kind,timeZone:zone}),/2026|Nov|October/);
 assert.doesNotThrow(()=>formatter(second,{kind:'crosshair',timeZone:0}));
 assert.doesNotThrow(()=>formatter(second,{kind:'crosshair',timeZone:330}));
 assert.doesNotThrow(()=>formatter(second,{kind:'crosshair',timeZone:null}));
 assert.match(practiceTimeLabel(second/1000,session),/^Day /);
 assert.equal(practiceChartTimeFormatter({...session,mask:null}),null);
});
test('price mask is stable by session and family, preserves source candles, tick increments and trade dollar P/L',()=>{
 for(const instrument of ['MNQ','MES','MGC']){
  const spec=getInstrumentSpec(instrument),p=spec.basePrice,t=spec.tickSize;
  const offset=priceMaskOffset(session,instrument),shift=practiceBarTransform(session,instrument);
  assert.ok(offset>0);assert.ok(Math.abs(offset/t-Math.round(offset/t))<1e-7);
  const bar={time:12345,open:p,high:p+4*t,low:p-4*t,close:p+2*t,volume:12};
  const masked=shift(bar);
  assert.equal(masked.time,bar.time);assert.equal(masked.volume,bar.volume);
  assert.ok(Math.abs((masked.high-masked.low)-(bar.high-bar.low))<1e-8);
  assert.equal(bar.open,p);assert.equal(priceMaskOffset({...session},instrument),offset);
  const order={id:'replay-1',direction:'long',quantity:2,stopPrice:p-3*t,targetPrice:p+3*t};
  const a=applyReplayFill(null,order,p,bar.time,spec,'Market entry').position;
  const b=applyReplayFill(null,{...order,stopPrice:shift({...bar,open:order.stopPrice}).open,targetPrice:shift({...bar,open:order.targetPrice}).open},masked.open,bar.time,spec,'Market entry').position;
  const x=advanceReplayOrders(a,null,bar,spec),y=advanceReplayOrders(b,null,masked,spec);
  assert.ok(x.trade);assert.equal(x.trade.reason,y.trade.reason);assert.equal(x.trade.pnl,y.trade.pnl);
  assert.ok(Math.abs((y.trade.exitPrice-x.trade.exitPrice)-offset)<1e-8);
 }
 assert.equal(priceMaskOffset(session,'MNQ'),priceMaskOffset(session,'NQ'));
 assert.notEqual(priceMaskOffset(session,'MNQ'),priceMaskOffset({...session,id:'practice-month-two'},'MNQ'));
 assert.equal(practiceBarTransform({...session,mask:null},'MNQ'),null);
});
test('masked catalogue aliases hide contract month codes without changing source identity',()=>{
 const market={key:'MNQ::MNQZ6',instrument:'MNQ',sourceSymbol:'MNQZ6',label:'MNQ · MNQZ6'};
 const alias=practiceMarkets([market],session)[0];
 assert.equal(alias.key,market.key);assert.equal(alias.sourceSymbol,market.sourceSymbol);
 assert.doesNotMatch(alias.label,/MNQZ6/);assert.equal(replayMarketSymbol(alias),alias.label);
 const extra={...market,key:'MNQ::MNQH7',sourceSymbol:'MNQH7'};
 assert.equal(practiceMarkets([extra,market],session)[1].label,alias.label);
 assert.equal(practiceMarkets([market],{...session,mask:null})[0],market);
});

test('replay timeline displays minutes while crosshair preserves seconds in both modes',()=>{
 const at=Date.parse('2026-11-01T06:30:24Z');
 for(const source of [session,{...session,mask:null}]){
  const f=replayChartTimeFormatter(source),ctx={timeZone:'America/New_York'};
  assert.match(f(at,{...ctx,kind:'time'}),/01:30/);
  assert.doesNotMatch(f(at,{...ctx,kind:'time'}),/:24/);
  assert.match(f(at,{...ctx,kind:'crosshair'}),/:30:24/);
  assert.match(f(at,{kind:'time',timeZone:330}),/12:00/);
 }
});

test('crosshair uses weekday dates and displayed timeframe precision, including per-chart changes',()=>{
 const at=Date.parse('2026-07-22T12:34:56Z'),ctx={kind:'crosshair',timeZone:'Europe/Oslo'};
 let tf='1d';
 const f=replayChartTimeFormatter(null,()=>tf);
 assert.equal(f(at,ctx),"Wed 22 Jul '26");
 tf='4h';assert.match(f(at,ctx),/^Wed 22 Jul '26 · /);assert.doesNotMatch(f(at,ctx),/:56/);
 tf='1m';assert.doesNotMatch(f(at,ctx),/:56/);
 tf='30s';assert.match(f(at,ctx),/:34:56/);
 const blind=replayChartTimeFormatter(session,()=>tf);
 const b=Date.parse('2026-11-01T06:30:24Z');
 tf='1d';assert.match(blind(b,{...ctx,timeZone:'America/New_York'}),/^Day 02 · Sun$/);
 tf='5m';assert.doesNotMatch(blind(b,ctx),/:24|2026|Nov/);
 tf='30s';assert.match(blind(b,ctx),/:30:24/);
 assert.equal(f(at,{...ctx,kind:'day'}),'22');
 assert.equal(replayChartTimeFormatter(null,'1d')(Date.parse('2026-07-21T23:30:00Z'),ctx),"Wed 22 Jul '26");
});
