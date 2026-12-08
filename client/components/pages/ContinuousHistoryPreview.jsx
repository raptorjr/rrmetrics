const React=require('react');
const {useEffect,useState,useRef}=React;
const {Chart}=require('@tradecanvas/chart');
const {getAppliedTheme}=require('../../../shared/appThemes');
const {chartPalette,resolveChartTheme,readChartTheme}=require('../../utils/replayChartTheme');
const {liveRequest}=require('../../utils/liveAccess');
const {AppModal}=require('../shared/AppModal');
const btn='rounded-md border border-border px-3 py-2 text-sm';
function PreviewChart({data}){
 const host=useRef(null),[error,setError]=useState('');
 useEffect(()=>{
  let chart;
  try{
   const digits=Math.min(9,(String(data.tickSize).split('.')[1]||'').length);
   chart=new Chart(host.current,{theme:chartPalette(getAppliedTheme(),resolveChartTheme(readChartTheme(),document.documentElement.dataset.theme)),timeZone:'UTC',priceFormat:price=>price.toFixed(digits),features:{trading:false,tradingContextMenu:false,drawings:false,alerts:false,replay:false,saveLoad:false,barCountdown:false,compareSymbols:false,dataExport:false,depth:false,priceAxisAddButton:false,indicators:false}});
   chart.setSymbolName(data.marketKey.split('.').at(-1)+' · Representative history');
   chart.setDataTimeframe('1d');
   chart.setData(data.bars.map(({time,open,high,low,close,volume})=>({time:time*1000,open,high,low,close,volume})));
   chart.fitContent();
  }catch{setError('Could not render the preview chart.');}
  return()=>chart?.destroy();
 },[data]);
 return (
  <div className="flex-1 min-h-0 relative rounded-md border border-border overflow-hidden">
   {/* TradeCanvas sets its host to position: relative. Keep sizing on the wrapper. */}
   <div className="absolute inset-0">
    <div ref={host} className="w-full h-full"/>
   </div>
   {error&&<p role="alert" className="absolute inset-0 bg-bg-surface p-4 text-sm text-negative">{error}</p>}
  </div>
 );
}
function ContinuousHistoryPreview({connectionId,market,onClose}){
 const [result,setResult]=useState(null),[error,setError]=useState(''),[revision,reload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setResult(null);setError('');
  liveRequest('market-continuous-preview',null,{connectionId,contractId:market.contractId},controller.signal).then(data=>{
   if(controller.signal.aborted)return;
   if(data?.anchor!==market.contractId||data.policy!=='dominant-delivery-prior-native-close-daily-preview-v1'||data.chartApproved!==false||data.intradayBoundariesVerified!==false||!Array.isArray(data.bars)||!data.bars.length||data.bars.length>365||!Array.isArray(data.segments)||!Array.isArray(data.missingWeekdays)||!data.counts)throw Error('Invalid local preview response.');
   setResult(data);
  }).catch(()=>{if(!controller.signal.aborted)setError('Local preview unavailable. Discovery may be incomplete or rollover evidence may have changed. No chart prices were changed.');});
  return()=>controller.abort();
 },[connectionId,market.contractId,revision]);
 return <AppModal title={market.marketKey.split('.').at(-1)+' · Continuous history preview'} workspace onCancel={onClose}>
  <div className="shrink-0 mb-3 space-y-1 text-sm text-text-secondary"><p className="text-warning font-medium">Read-only daily history · representative, not TopstepX-equivalent</p><p>Uses dominant-delivery discovery and prior-session native closing-price adjustments. No live orders, positions, intraday stitching or automatic activation.</p>{result&&<><p>{result.from} – {result.bars.length?new Date(result.bars.at(-1).time*1000).toISOString().slice(0,10):'Unknown'} · {result.bars.length} daily candles · {result.segments.length} deliveries</p><p>{result.counts.hourly} reconstructed from complete hourly sessions · {result.counts.native} native daily fallback · {result.counts.holiday} verified holiday split</p>{result.reason!=='search-boundary'&&<p className="text-warning">Earlier history unavailable or unresolved ({result.reason.replaceAll('-',' ')}).</p>}{result.missingWeekdays.length>0&&<p>{result.missingWeekdays.length} weekday labels without a candle (may include holidays). Coverage is not guaranteed complete.</p>}</>}</div>
  {result?<><PreviewChart data={result}/><details className="shrink-0 mt-3 text-xs text-text-secondary max-h-36 overflow-y-auto"><summary className="cursor-pointer">Delivery adjustments and source dates</summary><table className="w-full text-left mt-2"><thead><tr><th>Delivery</th><th>First trading date</th><th>Adjustment (ticks)</th></tr></thead><tbody>{result.segments.map(s=><tr key={s.contractId} className="border-t border-border"><td>{s.contractId.split('.').at(-1)}</td><td>{s.firstTradingDate}</td><td>{s.adjustmentTicks}</td></tr>)}</tbody></table>{result.missingWeekdays.length>0&&<p className="mt-2">Missing weekday labels: {result.missingWeekdays.join(', ')}</p>}</details></>:<div className="flex-1 flex items-center justify-center text-sm text-text-secondary">{error?<p role="alert">{error}</p>:<p role="status">Reading locally archived history…</p>}</div>}
  <div className="shrink-0 flex justify-end gap-2 mt-3">{error&&<button type="button" className={btn} onClick={()=>reload(n=>n+1)}>Retry</button>}<button type="button" className={btn} onClick={onClose}>Close</button></div>
 </AppModal>;
}
module.exports=ContinuousHistoryPreview;
