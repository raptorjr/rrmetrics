// TradeCanvas restores each widget before the grid finishes moving the shared
// toolbar and sizing its cells. The retained first chart may still have its
// original single-chart dimensions at that point. Wait for layout and the
// deferred ResizeObserver callbacks, then explicitly size the visible charts
// and apply the saved view by cell index (never by symbol).
async function restoreReplayGridViews(grid,layout,isCurrent,nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve)),applyView=(widget,cell)=>widget.getChart().restoreHostReplayView(cell.chart.hostReplayView)){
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
      applyView(widget,cell);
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
// Absolute offsets depend on the loaded series length. Live history may
// have a different prefix on reconnect. Anchor to the latest visible bar,
// or the centre bar's timestamp when browsing away from the market.
function captureLiveViewAnchor(chart,view){
 if(!view||!chart.isTimeAligned())return null;
 const bars=chart.getData(),unit=view.barWidth+view.barSpacing;
 if(!bars.length||!Number.isFinite(unit)||unit<=0)return null;
 const last=bars.length-1,x=last*unit+view.barWidth/2-view.offset;
 if(x>=0&&x<=view.plotWidth)return {mode:'latest',index:last};
 const index=Math.max(0,Math.min(last,Math.round((view.offset+view.plotWidth/2-view.barWidth/2)/unit)));
 return Number.isSafeInteger(bars[index]?.time)?{mode:'time',index,time:bars[index].time}:null;
}
function resolveLiveView(chart,cell){
 const view=cell.chart?.hostReplayView,anchor=cell.chart?.rrLiveViewAnchor;
 if(!view)return null;
 const bars=chart.getData();
 if(!bars.length)return null;
 if(!anchor||!chart.isTimeAligned())return view;
 let index=bars.length-1;
 if(anchor.mode==='time'){
  // More history may still be arriving. Don't replace the saved historical
  // view with a temporary viewport while waiting for the anchor.
  if(anchor.time<bars[0].time||anchor.time>bars[index].time)return null;
  let lo=0,hi=index;
  while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(bars[mid].time<=anchor.time)lo=mid;else hi=mid-1;}
  index=lo;
 }
 return {...view,offset:view.offset+(index-anchor.index)*(view.barWidth+view.barSpacing)};
}
function captureLiveGridViews(layout,widgets,pending){
 return {...layout,cells:layout.cells.map((cell,index)=>{
  const widget=widgets[index];
  if(!widget||!cell.chart||widget.getSymbol()!==cell.symbol||widget.getTimeframe()!==cell.timeframe)return cell;
  const saved=pending.get(widget);
  const chart=widget.getChart(),view=saved?.symbol===cell.symbol&&saved?.timeframe===cell.timeframe?saved.chart.hostReplayView:chart.captureHostReplayView();
  const anchor=saved?.symbol===cell.symbol&&saved?.timeframe===cell.timeframe?saved.chart.rrLiveViewAnchor:captureLiveViewAnchor(chart,view);
  const {hostReplayView:oldView,rrLiveViewAnchor:oldAnchor,...rest}=cell.chart;
  return {...cell,chart:{...rest,...(view?{hostReplayView:view}:{}),...(view&&anchor?{rrLiveViewAnchor:anchor}:{})}};
 })};
}
module.exports={restoreReplayGridViews,syncReplayJumpViews,captureLiveViewAnchor,resolveLiveView,captureLiveGridViews};
