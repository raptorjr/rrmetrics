// TradeCanvas restores each widget before the grid finishes moving the shared
// toolbar and sizing its cells. The retained first chart may still have its
// original single-chart dimensions at that point. Wait for layout and the
// deferred ResizeObserver callbacks, then explicitly size the visible charts
// and apply the saved view by cell index (never by symbol).
async function restoreReplayGridViews(grid,layout,isCurrent,nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve))){
  await nextFrame();
  await nextFrame();
  if(!isCurrent())return false;
  const widgets=grid.getWidgets();
  for(const widget of widgets)widget.getChart().resize();
  await nextFrame();
  if(!isCurrent())return false;
  const current=grid.getWidgets();
  if(current.length!==widgets.length||current.some((widget,i)=>widget!==widgets[i]))return false;
  current.forEach((widget,index)=>{
    const cell=layout.cells[index],view=cell?.chart?.hostReplayView;
    // Old sessions and charts without revealed data may have no saved view.
    if(view&&widget.getSymbol()===cell.symbol&&widget.getTimeframe()===cell.timeframe){
      widget.getChart().restoreHostReplayView(view);
    }
  });
  return true;
}
// For an explicit time jump, preserve each chart's zoom and horizontal
// distance from its replay frontier. Absolute offsets refer to bar ordinals
// in the OLD series and must be translated by the change in displayed bars.
// Keep the original manual Y range; automatic Y fit remains automatic.
async function syncReplayJumpViews(widgets,sync,isCurrent,isReady){
 const snapshots=widgets.map(widget=>{
  const chart=widget.getChart(),view=chart.captureHostReplayView();
  return {widget,chart,view,count:chart.getData().length,symbol:widget.getSymbol(),timeframe:widget.getTimeframe()};
 });
 await sync();
 if(!isCurrent())return false;
 for(const {widget,chart,view,count,symbol,timeframe} of snapshots){
  if(!view||!count||widget.getChart()!==chart||widget.getSymbol()!==symbol||widget.getTimeframe()!==timeframe||!isReady(widget))continue;
  const next=chart.getData().length;
  if(!next)continue;
  chart.restoreHostReplayView({...view,offset:view.offset+(next-count)*(view.barWidth+view.barSpacing)});
 }
 return true;
}
module.exports={restoreReplayGridViews,syncReplayJumpViews};
