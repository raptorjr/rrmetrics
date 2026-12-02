// RR owns execution and replay in both workspaces. Only restore native
// controls whose data is present: the live adapter has bounded history and
// its own connection status; it is not a native TradeCanvas feed.
function workspaceChartFeatures(liveMode=false,hideDates=false){
 return {
  replay:false,'toolbar.replay':false,fullscreen:liveMode,'toolbar.fullscreen':liveMode,'dock.watchlist':false,
  depthLadder:false,symbolSearch:true,symbolTyping:false,'hotkeys.symbolSearch':true,'toolbar.compare':false,dragDropImport:false,
  'statusBar.range':liveMode,'statusBar.rangeTimeframe':false,'statusBar.goToDate':liveMode,
  'statusBar.market':false,'statusBar.connection':false,'statusBar.clock':liveMode,
  goToDate:liveMode,'hotkeys.goToDate':liveMode,'menu.chart.goToDate':liveMode,
  ...(!liveMode&&hideDates?{dataWindow:false,alerts:false,symbolInfo:false,drawingSettings:false,shareView:false,'menu.chart.exportData':false,marks:false}:{})
 };
}
module.exports={workspaceChartFeatures};
