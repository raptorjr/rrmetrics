const {test}=require('node:test');
const assert=require('node:assert/strict');
const {liveChartUpdate,preserveLivePriceScale}=require('./liveChartUpdates');
const bar=(time,close)=>({time,close});
test('forming live candle uses incremental update; rollover appends and updates old tail',()=>{
 const a=bar(60,1),b=bar(120,2),b2=bar(120,3),c=bar(180,4);
 assert.deepEqual(liveChartUpdate([a,b],[a,b2],true),{kind:'tail',start:1});
 assert.deepEqual(liveChartUpdate([a,b],[a,b,c],true),{kind:'tail',start:2});
 assert.deepEqual(liveChartUpdate([a,b],[a,b2,c],true),{kind:'tail',start:1});
 assert.deepEqual(liveChartUpdate([a,b],[a,b],true),{kind:'tail',start:2});
});
test('older correction and retained window rollover use replacement, never drop corrected candles',()=>{
 const a=bar(60,1),b=bar(120,2),c=bar(180,3),a2=bar(60,4);
 for(const args of [[[a,b,c],[a2,b,c],true],[[a,b],[b,c],true],[[a,b],[a,b],false],[[a,b],[a,b],true,true]]){
  assert.deepEqual(liveChartUpdate(...args),{kind:'replace'});
 }
});
test('same-series replacements keep manual price range and newly anchored horizontal viewport',()=>{
 let view={autoScale:false,priceRange:{min:10,max:20},offset:5},restored=0;
 const chart={captureHostReplayView:()=>view,restoreHostReplayView:v=>{view=v;restored++;}};
 const replace=()=>{view={autoScale:true,priceRange:{min:1,max:100},offset:8};};
 preserveLivePriceScale(chart,replace,true);
 assert.deepEqual(view,{autoScale:false,priceRange:{min:10,max:20},offset:8});
 assert.equal(restored,1);
 preserveLivePriceScale(chart,replace,false);
 assert.equal(view.autoScale,true);assert.equal(restored,1);
 preserveLivePriceScale(chart,replace,true);
 assert.equal(restored,1);
});
test('installed widget supports same-time incremental update and host price view restore',()=>{
 const {ChartWidget}=require('@tradecanvas/chart/widget');
 const {Chart}=require('@tradecanvas/chart');
 assert.equal(typeof ChartWidget.prototype.appendDataBar,'function');
 assert.equal(typeof Chart.prototype.captureHostReplayView,'function');
 assert.equal(typeof Chart.prototype.restoreHostReplayView,'function');
});
