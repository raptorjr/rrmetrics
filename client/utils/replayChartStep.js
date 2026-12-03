const {timeframeBucketStart,timeframeToMs}=require('@tradecanvas/chart');
// Match SharedChartHistory's exact timeframe, exchange zone and raw-bar
// special case. All merged execution cursor timestamps are seconds.
function replayChartBucket(view,baseTimeframe){
 const interval=timeframeToMs(baseTimeframe),target=timeframeToMs(view?.timeframe);
 if(!(interval>0)||!(target>=interval))throw Error('Selected chart timeframe is not available.');
 return time=>view.timeframe===baseTimeframe?time:timeframeBucketStart(time*1000,view.timeframe,{weekStartsOn:1,timeZone:view.zone??undefined,dates:interval>=86400000})/1000;
}
module.exports={replayChartBucket};
