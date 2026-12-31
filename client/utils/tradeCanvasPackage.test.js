const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ChartWidgetGrid, ChartWidget } = require('@tradecanvas/chart/widget');

test('installed TradeCanvas grid supports the replay-disabled toolbar picker', () => {
  // Check the compiled package actually used by RR Metrics, not the source
  // repository or a potentially stale preview alias.
  assert.equal(typeof ChartWidgetGrid, 'function');
  assert.match(String(ChartWidgetGrid), /layoutPickerInToolbar/);
  const sync = ChartWidgetGrid.prototype.syncSharedToolbar;
  assert.equal(typeof sync, 'function');
  assert.match(String(sync), /layoutPickerInToolbar/);
  assert.match(String(sync), /data-role=.objects/);
  assert.match(String(sync), /insertBefore/);
});

test('installed TradeCanvas supports the host-owned replay viewport', () => {
  const { Chart } = require('@tradecanvas/chart');
  assert.equal(typeof Chart.prototype.setHostReplayViewport, 'function');
});

test('installed TradeCanvas keeps the view and each zoom across timeframe changes', () => {
  const { Chart } = require('@tradecanvas/chart');
  assert.equal(typeof Chart.prototype.setRememberTimeframeViews, 'function');
});

test('installed TradeCanvas exposes the native trading overlay and intent API', () => {
  const { Chart } = require('@tradecanvas/chart');
  for (const method of ['setOrders', 'setPositions', 'setTradingConfig', 'modifyPositionIntent', 'cancelOrderIntent', 'closePositionIntent']) {
    assert.equal(typeof Chart.prototype[method], 'function', method);
  }
});

test('installed TradeCanvas renders the replay contract multiplier on SL and TP', () => {
  const { PositionRenderer } = require('@tradecanvas/core');
  const { toReplayChartPosition, getInstrumentSpec, calculateTradePnl } = require('./backtestingReplay');
  const viewport = { visibleRange: { from: 0, to: 100 }, priceRange: { min: 0, max: 100 },
    barWidth: 10, barSpacing: 0, offset: 0, chartRect: { x: 0, y: 0, width: 1000, height: 100 }, numberLocale: 'en-US' };
  const spec = getInstrumentSpec('NQ');
  const position = { id: 'p1', direction: 'long', quantity: 1, entryPrice: 50, stopPrice: 30, targetPrice: 74 };
  const chartPosition = toReplayChartPosition(position, spec);
  const tags = new PositionRenderer().tags([chartPosition], 55, viewport, { enabled: true, pricePrecision: 2 });
  const labels = tags.flatMap(tag => tag.cells.map(cell => cell.kind === 'text' ? cell.text : ''));
  assert.equal(calculateTradePnl(position, 30, spec.pointValue), -400);
  assert.equal(calculateTradePnl(position, 74, spec.pointValue), 480);
  assert.ok(labels.includes('-$400.00'));
  assert.ok(labels.includes('+$480.00'));
});

test('installed chart package applies unit preferences to position, protective and pending tags', () => {
  const { PositionRenderer, OrderRenderer } = require('@tradecanvas/core');
  const { ChartWidget } = require('@tradecanvas/chart/widget');
  const { formatTradingAmounts, formatPendingDistance } = require('./replayTradingDisplay');
  const { getInstrumentSpec, toReplayChartPosition } = require('./backtestingReplay');
  assert.equal(typeof ChartWidget.prototype.addToolbarButton, 'function');
  const spec = getInstrumentSpec('NQ');
  const viewport = { visibleRange: { from: 0, to: 100 }, priceRange: { min: 24900, max: 25100 },
    barWidth: 10, barSpacing: 0, offset: 0, chartRect: { x: 0, y: 0, width: 1000, height: 300 } };
  const position = toReplayChartPosition({ id: 'p1', direction: 'long', entryPrice: 25000, quantity: 2, stopPrice: 24980, targetPrice: 25024 }, spec);
  const labels = tags => tags.flatMap(tag => tag.cells.map(cell => cell.kind === 'text' ? cell.text : ''));
  const renderer = new PositionRenderer();
  const units = ['currency', 'ticks'];
  const format = ctx => formatTradingAmounts(ctx, spec, units);
  const config = { enabled: true, positionLabel: format, protectiveAmountLabel: format,
    orderDetailLabel: (order, price) => formatPendingDistance(order, price, 25000, spec, units) };
  const drag = { orderId: 'p1', sourceType: 'takeProfit', startPrice: 25024, currentPrice: 25025 };
  const texts = labels(renderer.tags([position], 25006, viewport, config, drag));
  assert.ok(texts.includes('+$240.00 · +24 ticks'));
  assert.ok(texts.includes('-$800.00 · -80 ticks'));
  assert.ok(texts.includes('+$1,000.00 · +100 ticks'));
  const pending = { id: 'o1', side: 'buy', type: 'limit', price: 24990, quantity: 2 };
  assert.ok(labels(new OrderRenderer().tags([pending], viewport, config, null)).includes('$400.00 · 40 ticks away'));
});

test('replay Trading settings uses a native toolbar button exempt from responsive folding', () => {
  const { addReplayTradingSettingsButton } = require('./replayTradingToolbar');
  const classes = new Set(['tcw-btn', 'tcw-host-btn', 'tcw-toolbar-overflow']);
  const attrs = new Map([['data-tcw-folded', '']]);
  const toolbar = { children: [], appendChild(child) { this.children.push(child); } };
  const element = { classList: { remove: value => classes.delete(value) }, closest: selector => selector === '.tcw-toolbar' ? toolbar : null,
    removeAttribute: key => attrs.delete(key), setAttribute: (key, value) => attrs.set(key, value) };
  const doc = { createElementNS: (ns, name) => ({ name, attributes: {}, children: [], setAttribute(key, value) { this.attributes[key] = value; }, append(...children) { this.children.push(...children); } }) };
  let spec, opened = 0;
  const handle = { element };
  const widget = { addToolbarButton: value => { spec = value; return handle; } };
  assert.equal(addReplayTradingSettingsButton(widget, () => opened++, doc), handle);
  assert.equal(spec.id, 'rr-trading-settings');
  assert.equal(spec.side, 'right');
  assert.equal(spec.text, undefined, 'the gear needs no word');
  assert.deepEqual(toolbar.children, [element], 'the gear moves to the far right of the toolbar');
  assert.equal(spec.icon.name, 'svg');
  assert.deepEqual(spec.icon.children.map(child => child.name), ['path', 'circle']);
  assert.equal(spec.label, 'Settings');
  assert.equal(classes.has('tcw-toolbar-overflow'), false);
  assert.equal(attrs.has('data-tcw-folded'), false);
  assert.equal(attrs.get('aria-label'), 'Settings');
  assert.ok(classes.has('tcw-host-btn'));
  spec.onClick();
  assert.equal(opened, 1);
  assert.equal(addReplayTradingSettingsButton({ addToolbarButton: () => null }, () => {}, doc), null);
});

test('installed chart uses replay P/L colour on position tag and axis badge without recolouring protective levels', () => {
  const { PositionRenderer } = require('@tradecanvas/core');
  const { toReplayChartPosition, replayPositionColors, getInstrumentSpec } = require('./backtestingReplay');
  const spec = getInstrumentSpec('NQ');
  const viewport = { visibleRange: { from: 0, to: 100 }, priceRange: { min: 0, max: 100 },
    barWidth: 10, barSpacing: 0, offset: 0, chartRect: { x: 0, y: 0, width: 1000, height: 300 } };
  const renderer = new PositionRenderer();
  const position = { id: 'p1', direction: 'long', quantity: 1, entryPrice: 50, stopPrice: 30, targetPrice: 74 };
  for (const [market, expected] of [[55, '#1fa874'], [45, '#e8505b'], [50, '#4c8dff']]) {
    const config = { enabled: true, pricePrecision: 2, positionColors: replayPositionColors(position, market, spec) };
    const chartPosition = toReplayChartPosition(position, spec);
    const tags = renderer.tags([chartPosition], market, viewport, config);
    assert.deepEqual(tags.map(tag => tag.color), [expected, '#e8505b', '#1fa874']);
    const badges = renderer.axisBadges([chartPosition], viewport, config);
    assert.deepEqual(badges.map(badge => badge.color), ['#e8505b', '#1fa874', expected]);
  }
});

test('installed TradeCanvas provides the grid capture and restore APIs required for saved sessions', () => {
  const { ChartWidgetGrid } = require('@tradecanvas/chart/widget');
  assert.equal(typeof ChartWidgetGrid.prototype.captureLayout, 'function');
  assert.equal(typeof ChartWidgetGrid.prototype.restoreLayout, 'function');
});

test('installed chart captures and restores independent host replay viewport and embedded overlay support', () => {
  const { Chart } = require('@tradecanvas/chart');
  assert.equal(typeof Chart.prototype.captureHostReplayView,'function');
  assert.equal(typeof Chart.prototype.restoreHostReplayView,'function');
  const {ChartWidget}=require('@tradecanvas/chart/widget');
  assert.match(String(ChartWidget), /overlayContainer/);
});


test('installed chart supports the native volume visibility and host style override API', () => {
  const {Chart}=require('@tradecanvas/chart');
  const {ChartWidget}=require('@tradecanvas/chart/widget');
  for(const method of ['getStyleValue','getOverrides','applyOverrides','setVolumeVisible','isVolumeVisible'])assert.equal(typeof Chart.prototype[method],'function',method);
  assert.equal(typeof ChartWidget.prototype.getSettings,'function');
  assert.equal(typeof ChartWidget.prototype.setSettings,'function');
});


test('replay host disables native chart fullscreen in initial and future grid cells', () => {
  const fs=require('node:fs');
  const source=fs.readFileSync(require('node:path').join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
  const {workspaceChartFeatures}=require('./workspaceChartFeatures');
  assert.equal(source.split("features: replayWidgetFeatures,").length-1,2);
  assert.match(source,/workspaceChartFeatures\(liveMode,hideDates,hostStatus\)/);
  assert.equal(workspaceChartFeatures(false).fullscreen,false);
  assert.equal(workspaceChartFeatures(false)['toolbar.fullscreen'],false);
  assert.equal(workspaceChartFeatures(true).fullscreen,false);
  assert.equal(workspaceChartFeatures(true)['toolbar.fullscreen'],false);
  assert.ok(source.includes('[data-replay-workspace] .tcw-toolbar [data-role="fullscreen"]'));
});

test('replay host has the range presets of Live but no native live status or calendar actions in all grid cells',()=>{
  const fs=require('node:fs');
  const source=fs.readFileSync(require('node:path').join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
  const {workspaceChartFeatures}=require('./workspaceChartFeatures');
  const features=workspaceChartFeatures(false),live=workspaceChartFeatures(true),providerLive=workspaceChartFeatures(true,false,true);
  assert.equal(providerLive['statusBar.market'],true);
  assert.equal(providerLive['statusBar.connection'],false);
  assert.equal(features['statusBar.range'],true);
  for(const key of ['statusBar.rangeTimeframe','statusBar.goToDate','statusBar.market','statusBar.connection','statusBar.clock','hotkeys.goToDate','menu.chart.goToDate','goToDate']){
    assert.equal(features[key],false,key);
  }
  for(const key of ['statusBar.range','statusBar.goToDate','statusBar.clock','hotkeys.goToDate','menu.chart.goToDate','goToDate'])assert.equal(live[key],true,key);
  for(const key of ['statusBar.rangeTimeframe','statusBar.market','statusBar.connection','replay'])assert.equal(live[key],false,key);
  assert.equal(source.split("features: replayWidgetFeatures,").length-1,2);
  // Both persistent replay hosts expose Go to. The isolated multi-market
  // preview supplies no handler, and Live continues to omit the control.
  assert.ok(source.includes('const goToAvailable=!liveMode&&(!marketSeries||!!onGoTo)'));
  // In the status bar, as Live's: the toolbar's free space docks the drawing toolbar.
  assert.ok(source.includes('<button type="button" data-rr-go-to'));assert.ok(!source.includes('rr-replay-go-to'));
  assert.ok(source.includes('{goToAvailable&&<ReplayGoTo'));
});

test('hidden dates keep every drawing tool and hide only what shows a date',()=>{
  const {workspaceChartFeatures,HIDDEN_DATE_CSS}=require('./workspaceChartFeatures');
  const open=workspaceChartFeatures(false),masked=workspaceChartFeatures(false,true);
  assert.deepEqual(Object.keys(masked).filter(k=>masked[k]!==open[k]).sort(),['marks','menu.chart.exportData','shareView']);
  assert.match(HIDDEN_DATE_CSS,/tcw-draw-point \[aria-label\$=": Date"\]/);
});

test('shared status bar hides the native market indicator only without provider host status, and the native connection dot always',()=>{
  const fs=require('node:fs');
  const source=fs.readFileSync(require('node:path').join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
  const replayRule=source.match(/\$\{!liveMode\?\x60([\s\S]*?)\x60:''\}/)?.[1];
  assert.ok(replayRule);
  assert.ok(replayRule.includes('[data-replay-workspace] .tcw-toolbar [data-role="fullscreen"]'));
  assert.ok(!/tcw-range-bar\s*[,{]/.test(replayRule),'the range presets are shown');
  assert.ok(replayRule.includes('.tcw-range-bar [data-role="goto"]'),'Go to replaces the calendar');
  assert.ok(replayRule.includes('[data-replay-workspace] .tcw-statusbar [data-tcw-part~="statusBar.clock"]'));
  const conditional=source.match(/\$\{!\(liveMode&&hostStatus\)\?\x60([\s\S]*?)\x60:''\}/);
  assert.ok(conditional,'shared bar override must not apply to provider Live');
  const commonRule=conditional[1];
  const selector=part=>':is([data-replay-workspace], [data-live-workspace]) .tcw-statusbar [data-tcw-part~="statusBar.'+part+'"]';
  assert.ok(commonRule.includes(selector('market')));
  assert.ok(!source.replace(conditional[0],'').includes(selector('market')),'no unconditional override for market');
  // The native connection dot is hidden everywhere: Live shows RR's own dot only when something is wrong.
  assert.ok(!commonRule.includes(selector('connection')));
  assert.ok(source.replace(conditional[0],'').includes(selector('connection')),'native connection dot hidden unconditionally');
  assert.ok(!replayRule.includes('statusBar.scale'));
  assert.ok(!commonRule.includes('statusBar.scale'));
});

test('installed chart package supports independent static replay markets',()=>{
  assert.equal(typeof ChartWidget.prototype.setHostTimeframes,'function');
  assert.match(String(ChartWidgetGrid),/onChartSymbolChange/);
  assert.match(String(ChartWidgetGrid),/onChartMenuItems/);
  assert.match(String(ChartWidgetGrid),/onChartUnpark/);
});


test('RR Metrics does not install retired market-chart libraries',()=>{
  const manifest=require('../../package.json'),lock=require('../../package-lock.json');
  for(const name of ['lightweight-charts','klinecharts','fancy-canvas']){
    assert.equal(Object.hasOwn(manifest.dependencies||{},name),false,name);
    assert.equal(Object.hasOwn(manifest.devDependencies||{},name),false,name);
    assert.equal(Object.keys(lock.packages).some(path=>path==='node_modules/'+name||path.endsWith('/node_modules/'+name)),false,name);
  }
  assert.ok(manifest.dependencies['@tradecanvas/chart']);
});

test('host trading handlers initialize in read-only Live and stay available for Paper mode',()=>{
 const {hostTradingOptions,workspaceAllowsExecution}=require('./workspaceChartFeatures');
 const opts=hostTradingOptions(undefined,()=>'',{defaults:['1m'],menu:['1m','5m']});
 assert.equal(opts.trading,false,'native widget broker must remain disabled');
 assert.equal(opts.chartOptions.features.trading,true,'headless manager and interaction handlers must initialize');
 assert.equal(opts.chartOptions.features.tradingContextMenu,false);
 assert.equal(workspaceAllowsExecution(true,false),false,'read-only Live must reject order intents and clear overlays');
 assert.equal(workspaceAllowsExecution(true,true),true);
 assert.equal(workspaceAllowsExecution(false,false),true,'Virtual Trading retains its existing capabilities');
 // Use the installed package's actual position renderer and trading manager.
 const {TradingManager}=require('@tradecanvas/core');
 const manager=new TradingManager({enabled:opts.chartOptions.features.trading});
 const {toReplayChartPosition}=require('./backtestingReplay');
 const position={id:'paper-1',direction:'long',quantity:1,entryPrice:100,stopPrice:98,targetPrice:104};
 manager.setPositions([toReplayChartPosition(position,{pointValue:2})]);
 assert.equal(manager.getPositions()[0].stopLoss,98);
 assert.equal(manager.getPositions()[0].takeProfit,104);
 manager.setPositions([]);
 assert.deepEqual(manager.getPositions(),[]);
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
 assert.match(source,/const tradingOptions = hostTradingOptions\(/);
 assert.equal(source.split('...tradingOptions,').length-1,2,'initial and future grid cells use the same initialization');
 assert.match(source,/workspaceAllowsExecution\(liveMode,liveRef\.current\.paperMode\)&&\(liveRef\.current\.marketBooks\?/);
 assert.match(source,/canTradeReplayChart\(widget,liveRef\.current\.executionSymbol/);
 // Read-only widgets still clear both overlays and return. Optional
 // diagnostics may inspect the cleared state before the early return.
 assert.match(source,/if\(!isExecution\(widget\)\)\{\s*chart\.setOrders\(\[\]\);chart\.setPositions\(\[\]\);\s*(?:if\(actionTrace[^\n]*\}\s*)?return;\s*\}/);
 assert.doesNotMatch(source,/chart\.setFeatures\(\{trading:isExecution\(widget\)\}\)/);
});

test('pinned TradeCanvas supports host-driven native countdown',()=>{
 const {Chart}=require('@tradecanvas/chart');
 assert.equal(typeof Chart.prototype.setHostBarCountdown,'function');
});


test('pinned TradeCanvas exposes measured legend clearance to overlay indicators',()=>{
 const {IndicatorEngine}=require('@tradecanvas/core');
 assert.equal(typeof IndicatorEngine.prototype.setLegendBottomReader,'function');
 assert.equal(typeof IndicatorEngine.prototype.setFoldedLegendReader,'function');
});


test('pinned TradeCanvas supports user-owned market favourites',()=>{
  assert.equal(typeof ChartWidget.prototype.setSymbolFavoriteHost,'function');
});

test('shared Live and Virtual widget dialogs read the current app date and clock preferences',()=>{
 const fs=require('node:fs');
 const source=fs.readFileSync(require('node:path').join(__dirname,'../components/pages/ReplayTradeCanvasGrid.jsx'),'utf8');
 assert.equal(typeof ChartWidget.prototype.setWallTimeInputPreferences,'function');
 assert.ok(source.includes("const { getDateFormat, getTimeFormat } = require('../../utils/dateUtils');"));
 assert.ok(source.includes('widget.setWallTimeInputPreferences(()=>({dateFormat:getDateFormat(),timeFormat:getTimeFormat()}))'));
});

test('installed TradeCanvas package supports the per-order quantity click intent without replacing the draggable tag',()=>{
 const {OrderRenderer}=require('@tradecanvas/core');
 const viewport={visibleRange:{from:0,to:100},priceRange:{min:0,max:100},barWidth:10,barSpacing:0,offset:0,chartRect:{x:0,y:0,width:1000,height:300}};
 const order={id:'o1',side:'buy',type:'limit',price:50,quantity:2,quantityEditable:true};
 const renderer=new OrderRenderer(),tag=renderer.tags([order],viewport,{enabled:true},null)[0];
 assert.deepEqual(tag.cells[0].action,{type:'editOrderQuantity',orderId:'o1',quantity:2,price:50});
 assert.deepEqual(tag.grab,{kind:'order',orderId:'o1'});
 assert.equal(renderer.tags([{...order,quantityEditable:false}],viewport,{enabled:true},null)[0].cells[0].action,undefined);
});

test('drawing hold is enabled for mobile workspaces only, independently of native trading',()=>{
 const {hostTradingOptions}=require('./workspaceChartFeatures');
 const {InteractionManager}=require('@tradecanvas/core');
 const intervals={defaults:['1m'],menu:['1m']};
 for(const mobile of [false,true]){
  const f=hostTradingOptions(undefined,()=>'',intervals,mobile).chartOptions.features;
  assert.equal(f.touchDrawingHold,mobile);
  assert.equal(f.trading,true);
 }
 assert.equal(typeof InteractionManager.prototype.setTouchDrawingHold,'function');
});

test('the phone candle line leaves out market, timeframe and, unless chosen, the change; desktop shows all',()=>{
 const {chartLegend}=require('./workspaceChartFeatures');
 assert.deepEqual(chartLegend(true),{showVolume:false,showSymbol:false,showChange:false});
 assert.deepEqual(chartLegend(true,true),{showVolume:false,showSymbol:false,showChange:true});
 for(const change of [true,false])assert.deepEqual(chartLegend(false,change),{showVolume:false,showSymbol:true,showChange:true});
});

test('phone charts let the price column fit its numbers; desktop keeps the default',()=>{
 const {hostTradingOptions}=require('./workspaceChartFeatures'),intervals={defaults:['1m'],menu:['1m','5m']};
 assert.equal(hostTradingOptions(undefined,()=>'',intervals,true).chartOptions.minPriceAxisWidth,48);
 assert.equal('minPriceAxisWidth' in hostTradingOptions(undefined,()=>'',intervals).chartOptions,false);
 const {Chart}=require('@tradecanvas/chart');
 assert.match(String(Chart),/minPriceAxisWidth/,'the installed chart must support the option');
 // The phone's Auto switch, the settings opened from RR's own menu and the finger's price step.
 assert.equal(hostTradingOptions(undefined,()=>'',intervals,true).autoScaleCorner,true);
 assert.equal('autoScaleCorner' in hostTradingOptions(undefined,()=>'',intervals),false);
 assert.equal(typeof Chart.prototype.setCrosshairPriceStep,'function');
 assert.equal(typeof require('@tradecanvas/chart/widget').ChartWidget.prototype.openSettings,'function');
});
