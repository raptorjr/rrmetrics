// Bounded, user-initiated capture of market data already in memory.
// Do not infer daily trading-session labels from provider timestamps, or
// include account state, drawings, tokens, raw provider payloads or new requests.
const SAMPLE=12;
const FIELDS=['open','high','low','close','volume'];
function wallTime(ms,timeZone){
 try{return new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(ms);}
 catch{return null;}
}
function snapshot(b,ms){
 if(!Number.isSafeInteger(ms)||!Number.isFinite(new Date(ms).getTime())||!FIELDS.every(k=>Number.isFinite(b[k])))return null;
 return {time:ms,utc:new Date(ms).toISOString(),chicago:wallTime(ms,'America/Chicago'),open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume};
}
function captureDailyCandleDiagnostics(grid,sourceFor,now=Date.now){
 const charts=[];
 for(const [index,widget] of grid.getWidgets().entries()){
  if(widget.getTimeframe()!=='1d')continue;
  const symbol=widget.getSymbol(),chart=widget.getChart(),source=sourceFor(symbol)??{},bars=source.bars??[],data=chart.getData();
  const provider=bars.slice(-SAMPLE).map(b=>snapshot(b,b.time*1000)).filter(Boolean);
  const chartData=data.slice(-SAMPLE).map(b=>snapshot(b,b.time)).filter(Boolean);
  const byTime=new Map(chartData.map(b=>[b.time,b]));
  const providerTimes=new Set(provider.map(b=>b.time));
  const matches=provider.map(b=>{
   const displayed=byTime.get(b.time);
   return {utc:b.utc,result:!displayed?'timestamp missing from chart sample':FIELDS.every(k=>b[k]===displayed[k])?'exact OHLCV match':'different OHLCV',differentFields:displayed?FIELDS.filter(k=>b[k]!==displayed[k]):[]};
  });
  const zone=chart.getEffectiveTimeZone?.()??null;
  charts.push({index,symbol,contractId:source.contractId??null,timeframe:'1d',chartType:chart.getChartType?.()??null,chartTimeZone:zone,providerReceivedAt:source.status?.receivedAt??null,providerPending:!!source.status?.pending||!!source.status?.initialPending,providerError:!!source.status?.error,providerCount:bars.length,chartCount:data.length,holidayRepair:source.status?.holidayRepair??null,expectedChartCount:source.expectedBars?.length??bars.length,expectedChartData:(source.expectedBars??bars).slice(-SAMPLE).map(b=>snapshot(b,b.time*1000)).filter(Boolean),provider,chartData,matches,chartOnlyTimestamps:chartData.filter(b=>!providerTimes.has(b.time)).map(b=>b.utc)});
 }
 return {version:1,capturedAt:new Date(now()).toISOString(),source:'ProjectX native daily bars (sim entitlement); expectedChartData includes any verified holiday display split. Newest candle may be partial. Chicago is wall-clock time, not a verified trading-day label. Chart data is the chart engine input, not screen pixels.',sampleSize:SAMPLE,charts};
}
module.exports={captureDailyCandleDiagnostics};
