// Only chart configuration, no bars, orders, alerts, viewport or account state.
function captureReviewChartObservation(widget){
 const chart=widget.getChart(),drawings=chart.getDrawings();
 try{
  const indicators=chart.getIndicatorSetup(),timeframe=widget.getTimeframe();
  if(Array.isArray(indicators)&&typeof timeframe==='string')return {drawings,chartSetup:{indicators,timeframe}};
 }catch{}
 return drawings;
}
function reviewChartObservation(raw){
 if(Array.isArray(raw))return {drawings:raw};
 if(!raw||!Array.isArray(raw.drawings))return null;
 return {drawings:raw.drawings,...(raw.chartSetup&&Array.isArray(raw.chartSetup.indicators)&&typeof raw.chartSetup.timeframe==='string'?{chartSetup:raw.chartSetup}:{})};
}
// Older observations deliberately have no indicator evidence. Use normal
// review tools, rather than claim the current profile reproduces the trade.
function restoreReviewChartObservation(chart,snapshot){
 const drawings=JSON.parse(JSON.stringify(snapshot?.drawings??[])),setup=snapshot?.chartSetup;
 if(setup){
  // Native loadState remaps indicators' saved instance ids and the drawings
  // on their panes together. Never load saved orders/positions/alerts/theme.
  chart.loadState(JSON.stringify({version:2,chartType:chart.getChartType(),indicators:setup.indicators,drawings}));
 }else chart.setDrawings(drawings.filter(d=>d.paneId==null));
}
module.exports={captureReviewChartObservation,reviewChartObservation,restoreReviewChartObservation};
