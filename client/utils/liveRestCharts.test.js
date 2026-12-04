const {test}=require('node:test');
const assert=require('node:assert/strict');
const {providerChartMarkets,mergeRestBars}=require('./liveRestCharts');
test('provider catalogue is unrestricted by previous hardcoded roots and preserves exact contract IDs',()=>{
 const c={id:'CON.F.US.EP.Z26',name:'ESZ6',description:'S&P',tickSize:.25,tickValue:12.5,activeContract:true};
 const m=providerChartMarkets([c,{...c,id:'CON.F.US.BP6.Z26',name:'6BZ6',description:'British pound',tickSize:.0001,tickValue:6.25}]);
 assert.equal(m[0].key,c.id);assert.equal(m[1].displaySymbol,'6BZ6');assert.equal(m[1].instrument,'6B');
 assert.throws(()=>providerChartMarkets([c,c]),/Invalid provider contract/);
});
test('partial bar refresh replaces rather than adds volume, preserves earlier history and does not invent gap bars',()=>{
 const b={time:60,open:100,high:101,low:99,close:100,volume:3},p={...b,time:120};
 const prior=[b,p],update={...p,high:102,close:102,volume:7},future={...p,time:240};
 const rows=mergeRestBars(prior,[future,update]);
 assert.equal(rows.length,3);assert.equal(rows[0],b);assert.equal(rows[1].volume,7);assert.equal(rows[2].time,240);
 assert.equal(mergeRestBars(rows,[{...update}]),rows);
 assert.throws(()=>mergeRestBars(rows,[{...update,time:121}]),/Invalid provider candle/);
});

test('provider tick precision supports small FX ticks',()=>{const {liveMarketSpec}=require('./liveMarketCatalogue');assert.equal(liveMarketSpec({tickSize:0.0000005,tickValue:6.25}).decimals,7);assert.equal(liveMarketSpec({tickSize:.25,tickValue:5}).decimals,2);});
