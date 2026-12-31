const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DEFAULT_DISPLAY,readLegacyDisplay,validateDisplayPreferences,mirrorDisplay}=require('../../shared/displayPreferences');
const {setActiveDisplayPreferences,getTimeFormat,getDateFormat,getDisplayTimeZone,formatDateEST,formatTimeEST}=require('./dateUtils');
const {replayChartTimeFormatter}=require('./replayPracticeMask');
test('empty browser does not initialize server defaults, explicit browser preferences migrate',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 assert.equal(readLegacyDisplay(storage),null);
 map.set('rrmetrics_time_format','24h');
 assert.deepEqual(readLegacyDisplay(storage),{...DEFAULT_DISPLAY,timeFormat:'24h'});
 const profile={dateFormat:'ymd-dash',timeFormat:'24h',timeZone:'Europe/Stockholm'};
 mirrorDisplay(profile,storage);
 assert.deepEqual(readLegacyDisplay(storage),profile);
 assert.equal(validateDisplayPreferences({...profile,timeZone:'bad-zone'}),null);
});
test('profile date/time formatting applies without browser storage; chart honors explicit zone',()=>{
 setActiveDisplayPreferences({dateFormat:'ymd-dash',timeFormat:'24h',timeZone:'Europe/Stockholm'});
 try{
  const time=Date.parse('2026-12-02T18:30:24Z');
  assert.equal(getDateFormat(),'ymd-dash');assert.equal(getTimeFormat(),'24h');assert.equal(getDisplayTimeZone(),'Europe/Stockholm');
  assert.equal(formatDateEST(time),'2026-12-02');assert.equal(formatTimeEST(time),'19:30');
  const f=replayChartTimeFormatter(null,'5m');
  // The chart's compact weekday date is deliberately independent of table date format.
  assert.equal(f(time,{kind:'crosshair'}),"Wed 02 Dec '26 · 19:30");
  assert.equal(f(time,{kind:'time',timeZone:'America/New_York'}),'13:30');
 }finally{setActiveDisplayPreferences(null);}
});
test('native live chart features do not restore replay, unsupported data or execution',()=>{
 const {workspaceChartFeatures}=require('./workspaceChartFeatures');
 const live=workspaceChartFeatures(true),masked=workspaceChartFeatures(false,true);
 assert.equal(masked['statusBar.range'],true);
 for(const key of ['statusBar.clock','goToDate']){assert.equal(live[key],true);assert.equal(masked[key],false);}
 for(const key of ['fullscreen','toolbar.fullscreen','replay','toolbar.replay','statusBar.rangeTimeframe','statusBar.connection','depthLadder'])assert.equal(live[key],false);
 assert.equal(masked.shareView,false);assert.equal(masked['menu.chart.exportData'],false);assert.equal(masked.dataWindow,undefined);assert.equal(live.dataWindow,undefined);
});
