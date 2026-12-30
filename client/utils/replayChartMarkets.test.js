const {test}=require('node:test');
const assert=require('node:assert/strict');
const {replayMarketSymbol,catalogueSymbols,revealedCount,toChartBars,canTradeReplayChart,guardMenuItems,layoutSymbols,cleanReplayLayout,loadContextSeries,verifyContextSource}=require('./replayChartMarkets');
const markets=[{instrument:'MGC',sourceSymbol:'MGCZ6',key:'MGC::MGCZ6',label:'MGCZ6',baseTimeframe:'10s'},{instrument:'MNQ',sourceSymbol:'MNQZ6',key:'MNQ::MNQZ6',label:'MNQZ6',baseTimeframe:'1m'},{instrument:'MGC',sourceSymbol:'MGCG7',key:'MGC::MGCG7',label:'MGCG7',baseTimeframe:'1m'}];
const [gold,nasdaq,otherGold]=markets.map(replayMarketSymbol);
test('all markets reveal only fully elapsed source bars at the common timestamp',()=>{
  const data=[0,10,20,30,60,120].map(time=>({time,open:1,high:2,low:1,close:2,volume:1}));
  assert.equal(revealedCount(data,'10s',25),2);
  assert.equal(revealedCount(data,'1m',25),0);
  assert.equal(revealedCount(data,'1m',60),1);
  assert.deepEqual(toChartBars(data,0,2).map(b=>b.time),[0,10000]);
  assert.notEqual(gold,otherGold);
});
test('saved layouts keep symbol-specific drawings and exclude host execution overlays',()=>{
  const cell=(symbol,id)=>({symbol,timeframe:'1m',chart:{drawings:[{id}],orders:[{id:'order'}],positions:[{}]}});
  const raw={rrMultiSymbol:true,active:0,sync:{drawings:true},cells:[cell(gold,'gold'),cell(nasdaq,'nasdaq'),cell(gold,'stale'),cell(otherGold,'contract')]};
  const saved=cleanReplayLayout(raw,gold,markets,{},2,{[nasdaq]:{fingerprint:'a'}});
  assert.equal(saved.sync.symbol,false);
  assert.deepEqual(saved.cells.map(c=>c.chart.drawings.map(d=>d.id)),[['gold'],['nasdaq'],['gold'],['contract']]);
  assert.deepEqual(saved.cells[0].chart.orders,[]);
  assert.deepEqual(layoutSymbols(saved,gold),[gold,nasdaq,otherGold]);
  const legacy=cleanReplayLayout({...raw,rrMultiSymbol:false},gold,markets);
  assert.ok(legacy.cells.every(c=>c.symbol===gold));
  assert.throws(()=>cleanReplayLayout(raw,gold,markets.slice(0,2)),/unavailable/);
});
test('context and parked charts cannot issue execution intents or reuse stale menu actions',()=>{
  let symbol=gold,count=0;
  const widget={getSymbol:()=>symbol},other={getSymbol:()=>nasdaq},live=[widget,other];
  const allowed=()=>canTradeReplayChart(widget,gold,live);
  const actions=guardMenuItems([{label:'Buy',onSelect:()=>count++,submenu:[{label:'1 contract',onSelect:()=>count++}]}],allowed);
  actions[0].onSelect();symbol=nasdaq;actions[0].submenu[0].onSelect();assert.equal(count,1);
  symbol=gold;live.splice(0,1);actions[0].onSelect();assert.equal(count,1);
  assert.equal(canTradeReplayChart(other,gold,live),false);
});
test('context requests use exact contract and validate saved provenance',async()=>{
  let url;
  const series=await loadContextSeries(markets[1],'2026-11-01','2026-11-02',async input=>{
    url=input;return {ok:true,json:async()=>({fingerprint:'a'.repeat(64),bars:[{timestamp:'2026-11-01T01:00:00Z',open:1,high:2,low:1,close:2},{timestamp:'2026-11-01T01:01:00Z',open:1,high:2,low:1,close:2}]})};
  });
  assert.equal(new URLSearchParams(url.split('?')[1]).get('sourceSymbol'),'MNQZ6');
  assert.equal(series.candles.length,2);
  assert.doesNotThrow(()=>verifyContextSource(series,{marketKey:markets[1].key,baseTimeframe:'1m',fingerprint:'a'.repeat(64)}));
  assert.throws(()=>verifyContextSource(series,{marketKey:markets[1].key,baseTimeframe:'1m',fingerprint:'b'.repeat(64)}),/changed/);
});


test('drawings from a parked symbol survive separately from an active symbol',()=>{
  const raw={rrMultiSymbol:true,active:0,sync:{drawings:true},cells:[{symbol:gold,chart:{drawings:[]}},{symbol:nasdaq,chart:{drawings:[{id:'older'}]}}]};
  const saved=cleanReplayLayout(raw,gold,markets,{[nasdaq]:[{id:'latest'}]},1);
  assert.deepEqual(saved.cells[0].chart.drawings,[]);
  assert.deepEqual(saved.cells[1].chart.drawings,[{id:'latest'}]);
});

test('new practice month rebinds chart configuration without prior source fingerprints or drawings',()=>{
 const {preferredPracticeMarket,carryPracticeLayout}=require('./replayChartMarkets');
 const execution={...markets[1],displaySymbol:'MNQ [NEW]'};
 const context={...markets[2],displaySymbol:'MGC [NEW]'};
 const setup={marketKey:'MNQ::MNQH6',layout:{kind:'grid',layout:'1x2',active:1,sync:{drawings:true},cells:[
  {marketKey:'MNQ::MNQH6',timeframe:'5m',indicatorLegendCollapsed:true,chart:{version:3,chartType:'candlestick',indicators:[{id:'ema',params:{period:20}}]}},
  {marketKey:'MGC::MGCZ6',timeframe:'10s',indicatorLegendCollapsed:false,chart:{version:3,chartType:'candlestick',drawings:[{id:'old'}],orders:[{}],alerts:[{}]}}
 ]}};
 assert.equal(preferredPracticeMarket([execution,context],setup.marketKey),execution);
 const layout=carryPracticeLayout(setup,[execution,context],execution);
 assert.equal(layout.layout,'1x2');assert.equal(layout.active,1);
 assert.deepEqual(layout.cells.map(c=>c.indicatorLegendCollapsed),[true,false]);
 assert.equal(layout.cells[0].symbol,execution.displaySymbol);assert.equal(layout.cells[0].timeframe,'5m');
 assert.equal(layout.cells[1].symbol,context.displaySymbol);assert.notEqual(layout.cells[1].timeframe,'10s');
 assert.deepEqual(layout.cells[0].chart.indicators,setup.layout.cells[0].chart.indicators);
 assert.deepEqual(layout.cells[1].chart.drawings,[]);assert.deepEqual(layout.cells[1].chart.orders,[]);assert.deepEqual(layout.cells[1].chart.alerts,[]);
 assert.deepEqual(layout.rrContextSources,{});assert.deepEqual(layout.rrDrawings,{});
 assert.equal(carryPracticeLayout(setup,[execution],execution).cells[1].symbol,execution.displaySymbol);
});

test('market-only sync survives capture and new practice months without linking timeframes or replay',()=>{
 const {carryPracticeLayout}=require('./replayChartMarkets');
 const m={key:'MNQ::',instrument:'MNQ',sourceSymbol:'',baseTimeframe:'1m',availableTimeframes:['1m','5m','15m']};
 const raw={v:1,kind:'grid',layout:'1x2',rrMultiSymbol:true,active:0,sync:{symbol:true,interval:true,replay:true,drawings:true},cells:[{symbol:'MNQ',timeframe:'1m',chart:{drawings:[]}},{symbol:'MNQ',timeframe:'15m',chart:{drawings:[]}}]};
 const saved=cleanReplayLayout(raw,'MNQ',[m]);
 assert.equal(saved.sync.symbol,true);assert.equal(saved.sync.interval,false);assert.equal(saved.sync.replay,false);
 assert.deepEqual(saved.cells.map(c=>c.timeframe),['1m','15m']);
 const carried=carryPracticeLayout({marketKey:m.key,layout:{...saved,cells:saved.cells.map(c=>({...c,marketKey:m.key}))}},[m],m);
 assert.equal(carried.sync.symbol,true);assert.equal(carried.sync.interval,false);assert.deepEqual(carried.cells.map(c=>c.timeframe),['1m','15m']);
 assert.equal(cleanReplayLayout({...raw,sync:{symbol:false}},'MNQ',[m]).sync.symbol,false);
});


test('menu trace observes rejected and accepted selections without changing the existing guard',()=>{
 let allowed=true,count=0;const observed=[];
 const items=guardMenuItems([{label:'Buy',submenu:[{label:'Limit Buy 1',onSelect:()=>count++}]}],()=>allowed,(item,accepted)=>observed.push([item.label,accepted]));
 items[0].submenu[0].onSelect();allowed=false;items[0].submenu[0].onSelect();
 assert.equal(count,1);assert.deepEqual(observed,[['Limit Buy 1',true],['Limit Buy 1',false]]);
 const broken=guardMenuItems([{label:'Buy',onSelect:()=>count++}],()=>true,()=>{throw Error('diagnostics failed');});
 broken[0].onSelect();assert.equal(count,2);
});

test('symbol selector catalogue is alphabetical without mutating market order',()=>{
 const original=markets.map(m=>m.key);
 const input=[{displaySymbol:'MNQZ6',label:'Nasdaq'},{displaySymbol:'ESZ6',label:'S&P'},{displaySymbol:'MGCG7',label:'Gold'}];
 assert.deepEqual(catalogueSymbols(input).map(row=>row.symbol),['ESZ6','MGCG7','MNQZ6']);
 assert.deepEqual(input.map(row=>row.displaySymbol),['MNQZ6','ESZ6','MGCG7']);
 assert.deepEqual(catalogueSymbols(markets).map(row=>row.symbol),[otherGold,gold,nasdaq]);
 assert.deepEqual(markets.map(m=>m.key),original);
});

test('a prop journey continuing in the same month carries drawings by market, not by chart symbol',()=>{
 const {carryPracticeLayout,replayMarketSymbol}=require('./replayChartMarkets');
 const market={key:'MNQ::MNQH5',instrument:'MNQ',baseTimeframe:'1m',availableTimeframes:['1m','5m'],displaySymbol:'MNQ [NEW]',label:'MNQ [NEW]'};
 const drawing={id:'d1',type:'horizontal_line',anchors:[{time:1,price:20000}]};
 const setup={marketKey:null,layout:{kind:'grid',layout:'1x1',active:0,sync:{drawings:true},cells:[{marketKey:'MNQ::MNQH5',timeframe:'5m',chart:{version:1,indicators:[]}}]}};
 const plain=carryPracticeLayout(setup,[market],market);
 assert.deepEqual(plain.cells[0].chart.drawings,[]);assert.deepEqual(plain.rrDrawings,{});
 const carried=carryPracticeLayout({...setup,drawingsByMarket:{'MNQ::MNQH5':[drawing]}},[market],market);
 assert.deepEqual(carried.cells[0].chart.drawings,[drawing]);
 assert.deepEqual(carried.rrDrawings,{[replayMarketSymbol(market)]:[drawing]});
});
