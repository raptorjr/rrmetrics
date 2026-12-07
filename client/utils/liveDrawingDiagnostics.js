// Inspect actual chart coordinates, not the normalized layout capture that
// intentionally merges same-symbol drawings. No provider/account information.
function captureDrawingDiagnostics(grid){
 return {drawingSync:grid.getSync().drawings,activeChart:grid.getActiveIndex(),charts:grid.getWidgets().map((widget,index)=>{
  const chart=widget.getChart();
  return {index,symbol:widget.getSymbol(),timeframe:widget.getTimeframe(),magnet:chart.getDrawingMagnetMode(),drawings:chart.getDrawings().map(d=>({id:d.id,type:d.type,anchors:d.anchors.map(a=>({time:a.time,price:a.price})),paneId:d.paneId,visible:d.visible}))};
 })};
}
module.exports={captureDrawingDiagnostics};
