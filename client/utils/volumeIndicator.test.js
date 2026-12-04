const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {VOLUME_ID,PANE_ID,volumeIndicator,volumePaneIndicator,volumeChartPlugins,options,forVolumePoints,migrateVolumeLayout,markManagedVolumeLayout}=require('./volumeIndicator');
const data=[1,3,5,7,9].map((volume,i)=>({time:i*60000,open:10,high:12,low:8,close:i%2?9:11,volume}));
const theme={candleUp:'#008800',candleDown:'#880000',lineColor:'#8888ff'};
const style=volumeIndicator.descriptor.defaultStyle(theme);
test('default Volume uses native optimized band without duplicate historical arrays',()=>{
 const config={params:{}},out=volumeIndicator.calculate(data,config);
 assert.deepEqual(volumeChartPlugins.map(x=>x.plugin.descriptor.id),[VOLUME_ID,PANE_ID]);
 assert.equal(volumeIndicator.descriptor.independentScale,true);
 assert.equal(volumeIndicator.descriptor.legendValueFormat,'volume');
 assert.deepEqual(volumeIndicator.descriptor.legendPoint(data,2,{showAverage:true,period:3}),{value:5,up:1,average:3});
 assert.deepEqual(volumeIndicator.descriptor.legendPoint(data,1,{showAverage:true,period:3}),{value:3,up:0});
 assert.deepEqual(volumeIndicator.descriptor.legendPoint(data,4,{}),{value:9,up:1});
 assert.equal(volumeIndicator.descriptor.legendPoint([],0,{}),null);
 assert.equal(out.values.size,0);assert.equal(out.series,undefined);
 assert.equal(volumeIndicator.update(data,config,out,4),out);
 assert.deepEqual(volumeIndicator.volumeBand(config,style),{heightRatio:.115,up:theme.candleUp,down:theme.candleDown,opacity:1,drawBars:true});
 assert.equal(volumeIndicator.descriptor.legendLabel({opacity:30,height:20}),'Volume');
 assert.equal(volumeIndicator.descriptor.legendLabel({showAverage:true,period:20}),'Volume · MA 20');
 assert.equal(volumeIndicator.volumeBand(config,{...style,plots:{value:{visible:false}}}),null);
 assert.deepEqual(volumeIndicator.volumeBand({params:{height:20,opacity:40,showAverage:true}},{...style,plots:{value:{visible:false}}}),{heightRatio:.2,up:theme.candleUp,down:theme.candleDown,opacity:.4,drawBars:false});
});
test('moving average is causal and can be calculated from only the visible tail',()=>{
 const all=[],tail=[];
 forVolumePoints(data,0,4,3,(i,v,ma)=>all.push([i,v,ma]));
 forVolumePoints(data,2,4,3,(i,v,ma)=>tail.push([i,v,ma]));
 assert.deepEqual(all.map(p=>p[2]),[undefined,undefined,3,5,7]);
 assert.deepEqual(tail,all.slice(2));
 const config={params:{showAverage:true,period:3}};
 const out=volumePaneIndicator.calculate(data,config);
 assert.deepEqual(out.series.map(p=>p.average),[undefined,undefined,3,5,7]);
 assert.deepEqual(out.series.map(p=>p.up),[1,0,1,0,1]);
 const corrected=data.map((b,i)=>i===4?{...b,volume:15}:b);
 const updated=volumePaneIndicator.update(corrected,config,out,4);
 assert.equal(updated,out);assert.equal(updated.series[4].average,9);
 assert.deepEqual(updated.series,volumePaneIndicator.calculate(corrected,config).series);
 assert.equal(volumePaneIndicator.descriptor.placement,'panel');
 assert.equal(volumePaneIndicator.descriptor.scale.min,0);
});
test('legacy volume migrates once, preserves other indicators, hidden volume and intentional removal',()=>{
 const ema={id:'ema',instanceId:'ema-1',params:{period:20}};
 const legacy={cells:[
  {settings:{volumeVisible:true},chart:{version:3,indicators:[ema]}},
  {settings:{volumeVisible:false},chart:{version:3,indicators:[ema]}},
  {chart:{version:3,indicators:[]}},
  {settings:{volumeVisible:false},chart:{version:1}},
  {settings:{volumeVisible:false},chart:null},
 ]};
 const migrated=migrateVolumeLayout(legacy);
 assert.deepEqual(migrated.cells.map(c=>c.chart.indicators.map(i=>i.id)),[[VOLUME_ID,'ema'],['ema'],[VOLUME_ID],[],[]]);
 assert.equal(migrated.cells[3].chart.version,2);
 assert.ok(migrated.cells.every(c=>c.settings.volumeVisible===false));
 assert.deepEqual(legacy.cells[0].chart.indicators,[ema]);
 assert.deepEqual(migrateVolumeLayout(migrated),migrated);
 const removed=markManagedVolumeLayout({cells:[{chart:{version:3,indicators:[ema]}}]});
 assert.deepEqual(migrateVolumeLayout(removed).cells[0].chart.indicators,[ema]);
 const savedPane={id:PANE_ID,instanceId:'pane-1',params:{period:10},visible:false,style:{colors:['#aaa','#bbb']}};
 const existing={cells:[{settings:{volumeVisible:true},chart:{version:3,indicators:[savedPane]}}]};
 assert.deepEqual(migrateVolumeLayout(existing).cells[0].chart.indicators,[savedPane]);
});
test('shared workspace registers Volume on fresh charts and migrates before restoring, with legacy setting off',()=>{
 const {hostTradingOptions}=require('./workspaceChartFeatures');
 assert.equal(hostTradingOptions(null,null,{defaults:[],menu:[]}).chartOptions.features.volume,false);
 const grid=fs.readFileSync(path.join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
 assert.ok(grid.includes('[...sessionPlugins,...volumeChartPlugins]'));
 assert.ok(grid.includes('chart.addIndicator(VOLUME_ID)'));
 assert.ok(grid.includes('migrateVolumeLayout(cleanReplayLayout(restoreLayout'));
 assert.ok(grid.includes('markManagedVolumeLayout({...grid.captureLayout()'));
 assert.doesNotMatch(grid,/matchVolumeColors/);
});
