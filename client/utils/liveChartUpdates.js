// Plan host-owned updates without reloading the whole series on each tick.
// Minute snapshots keep unchanged bar identities. Compare the entire
// retained prefix: a late trade can modify an older bar, not just the tail.
function liveChartUpdate(previous,next,sameSeries,force=false){
 if(force||!sameSeries||!previous.length||!next.length||next.length<previous.length||previous[0].time!==next[0].time)return {kind:'replace'};
 const last=previous.length-1;
 for(let i=0;i<last;i++)if(previous[i]!==next[i])return {kind:'replace'};
 if(previous[last].time!==next[last].time)return {kind:'replace'};
 const start=previous[last]===next[last]?last+1:last;
 return {kind:'tail',start};
}
// Full refreshes of the SAME contract may occur for late corrections or
// the bounded history window rolling over. Keep the newly anchored X view,
// but restore the user's manual Y range instead of treating it as a new symbol.
function preserveLivePriceScale(chart,replace,preserve){
 const before=preserve?chart.captureHostReplayView():null;
 replace();
 if(before?.autoScale!==false)return;
 const after=chart.captureHostReplayView();
 if(after)chart.restoreHostReplayView({...after,autoScale:false,priceRange:before.priceRange});
}
// A timeframe change at the latest bar follows the new interval's latest
// candle. History browsing keeps the library's existing time anchor.
function replaceLiveChartSeries(chart,replace,preserve,intervalChanged){
 const follow=preserve&&intervalChanged&&chart.getData().length>0&&!chart.isLatestBarOffscreen();
 preserveLivePriceScale(chart,replace,preserve);
 if(follow&&chart.getData().length)chart.scrollToEnd();
}
module.exports={liveChartUpdate,preserveLivePriceScale,replaceLiveChartSeries};
