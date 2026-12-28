const {test}=require('node:test');const assert=require('node:assert/strict');
const {tickDecimals,marketDecimals,formatMarketPrice,tradePriceDecimals,applyChartMarketPrecision}=require('./marketPriceFormat');
const {getInstrumentSpec}=require('./backtestingReplay');
test('provider tick precision and known futures roots format prices, not money or underlying values',()=>{
 assert.equal(tickDecimals(.1),1);assert.equal(tickDecimals(.25),2);assert.equal(tickDecimals(.005),3);assert.equal(tickDecimals(1e-7),7);assert.equal(tickDecimals(1),0);
 assert.equal(tickDecimals(0),null);assert.equal(tickDecimals(NaN),null);
 for(const id of ['MGC','MGCZ26','CON.F.US.MGC.G27','GC::GCZ26','MGC [MASK]','DEMO MGC','RR-DEMO:MGC','MGC · G27','MGC1!'])assert.equal(marketDecimals(id),1,id);
 for(const id of ['MNQ','MESZ26','CON.F.US.NQ.H27','ES::'])assert.equal(marketDecimals(id),2,id);
 assert.equal(marketDecimals('UNKNOWN',{tickSize:.005}),3);assert.equal(marketDecimals('MGC',{tickSize:.01}),2);
 assert.equal(marketDecimals('MGCSTOCK'),null);assert.equal(marketDecimals('UNKNOWN'),null);
 assert.equal(formatMarketPrice(3584.4,1,'en-US'),'3,584.4');assert.equal(formatMarketPrice(6825.5,2,'en-US'),'6,825.50');assert.equal(formatMarketPrice(54.125,3,'en-US'),'54.125');
 const trade={marketKey:'CON.F.US.MGC.G27',entryPrice:3584.366666666};
 assert.equal(formatMarketPrice(trade.entryPrice,tradePriceDecimals(trade),'en-US'),'3,584.4');assert.equal(trade.entryPrice,3584.366666666);
 assert.equal(tradePriceDecimals({}, {checkpoint:{marketKey:'GC::GCZ26'}}),1);
 assert.equal(tradePriceDecimals({ticker:'EURUSD'}),null);assert.equal(formatMarketPrice(1.123456,null,'en-US'),'1.123456');
 assert.equal(getInstrumentSpec('GC').decimals,1);assert.equal(getInstrumentSpec('MGC').decimals,1);
});
test('chart native market precision updates once per change and preserves market metadata',()=>{
 let config={type:'futures',timeZone:'America/Chicago',pricePrecision:2},calls=0;
 const chart={getMarket:()=>config,setMarket:v=>{calls++;config=v;}};
 applyChartMarketPrecision(chart,1);applyChartMarketPrecision(chart,1);assert.equal(calls,1);assert.equal(config.timeZone,'America/Chicago');
 applyChartMarketPrecision(chart,2);assert.equal(calls,2);assert.equal(config.pricePrecision,2);
});
test('the price step is the provider’s, then the known market’s, else unknown',()=>{
 const {marketTick}=require('./marketPriceFormat');
 assert.equal(marketTick('MNQH7',{tickSize:.5}),.5);assert.equal(marketTick('MNQH7'),.25);assert.equal(marketTick('CON.F.US.MGC.G27',{tickSize:0}),.1);assert.equal(marketTick('UNKNOWN'),null);
});
