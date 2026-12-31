// RR owns execution and replay in both workspaces. Only restore native
// controls whose data is present. Virtual offers what Live does, except what
// follows the wall clock or a calendar date. With hidden dates only the parts
// that would show one are off; a drawing's settings hide just the date field
// (HIDDEN_DATE_CSS). The live adapter has bounded history and
// its own connection status; it is not a native TradeCanvas feed. Live shows
// RR's own status dot only when something is wrong (liveHealth.js), never the
// native always-green one. Full screen
// belongs to the workspace: the native button would expand one cell without
// the shared toolbar and the ticket.
function workspaceChartFeatures(liveMode=false,hideDates=false,hostStatus=false){
 return {
  indicatorValueLabels:true,
  replay:false,'toolbar.replay':false,fullscreen:false,'toolbar.fullscreen':false,'dock.watchlist':false,
  depthLadder:false,symbolSearch:true,symbolTyping:false,'hotkeys.symbolSearch':true,'toolbar.compare':false,dragDropImport:false,
  'statusBar.range':true,'statusBar.rangeTimeframe':false,'statusBar.goToDate':liveMode,
  'statusBar.market':liveMode&&hostStatus,'statusBar.connection':false,'statusBar.clock':liveMode,
  goToDate:liveMode,'hotkeys.goToDate':liveMode,'menu.chart.goToDate':liveMode,
  ...(!liveMode&&hideDates?{shareView:false,'menu.chart.exportData':false,marks:false}:{})
 };
}
// The Coordinates tab of a drawing: price and time stay, the date goes.
const HIDDEN_DATE_CSS='.tcw-draw-point [aria-label$=": Date"] { display: none !important; }';
// The native widget's ticket/execution is disabled in every RR workspace.
// The headless chart's separate trading capability must start enabled:
// TradeCanvas initializes both TradingManager.config.enabled and pointer
// handlers only in its constructor. Runtime setFeatures(true) is not enough.
// The phone gives the chart what short prices leave empty in the price column.
// It still widens for longer prices, tags and the crosshair's price.
const PHONE_PRICE_AXIS_MIN=48;
function hostTradingOptions(overlayContainer,timeFormatter,intervals,mobile=false){
 // Auto sits in the chart's own corner on the phone, in full screen too.
 return {overlayContainer,trading:false,...(mobile?{autoScaleCorner:true}:{}),chartOptions:{timeFormatter,...(mobile?{minPriceAxisWidth:PHONE_PRICE_AXIS_MIN}:{}),features:{trading:true,tradingContextMenu:false,volume:false,pinnedTooltip:!mobile,touchDrawingHold:mobile,defaultTimeframeFavorites:intervals.defaults,timeframes:intervals.menu}}};
}
function workspaceAllowsExecution(liveMode,paperMode){return !liveMode||!!paperMode;}
// The phone's chart row already names the market and timeframe, so the candle's
// prices get that room. The candle's change is optional there:
// with long prices, as in MNQ, it needs a second row.
function chartLegend(mobile=false,candleChange=false){
 return {showVolume:false,showSymbol:!mobile,showChange:!mobile||candleChange};
}
module.exports={HIDDEN_DATE_CSS,workspaceChartFeatures,hostTradingOptions,workspaceAllowsExecution,chartLegend};
