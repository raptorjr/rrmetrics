// The real V3 Virtual Trading workspace with a scripted Micro Gold session:
// flat, then up, then down. Every request is answered in the page; nothing is
// saved anywhere. See trail-preview.cjs --virtual.
require('../client/styles/globals.css');
const React=require('react'),{createRoot}=require('react-dom/client');
const PersistentMultiMarketWorkspace=require('../client/components/pages/PersistentMultiMarketWorkspace');
const {ConfirmationProvider}=require('../client/components/shared/AppModal');
const {ChartWidgetGrid}=require('@tradecanvas/chart/widget');
const widgetsOf=ChartWidgetGrid.prototype.getWidgets;
ChartWidgetGrid.prototype.getWidgets=function(...a){window.chart=()=>widgetsOf.call(this)[0]?.getChart();return widgetsOf.apply(this,a);};
const t0=Date.parse('2026-12-01T14:00:00Z'),iso=ms=>new Date(ms).toISOString(),N=240,PAGE=60,tick=.1;
const r=v=>Number((Math.round(v/tick)*tick).toFixed(1));
// Bars 0-39 swing around 3600, 40-69 rise 0.1 per bar to 3603, then fall
// 0.2 per bar.
const closeAt=i=>i<40?3600+3*Math.sin(i/3):i<70?3600+(i-39)*.1:3603-(i-69)*.2;
const bars=Array.from({length:N},(_,i)=>{const c=r(closeAt(i)),o=r(i?closeAt(i-1):c);return {timestamp:t0+i*60000,open:o,high:r(Math.max(o,c)+.1),low:r(Math.min(o,c)-.1),close:c,volume:5};});
const source='c'.repeat(64);
const session={id:'trail-preview',name:'Trail preview',mode:'backtest',sequence:1,startTime:iso(t0),endTime:iso(t0+(N-1)*60000),startingBalance:50000,revision:0,checkpoint:null,riskProfile:null,trades:[]};
// ?masked: hidden dates, as in blind practice.
if(location.search.includes('masked'))session.mask={version:1,hideDates:true,shiftPrices:false};
const datasets=[{instrument:'MGC',source_symbol:'',timeframe:'1m',data_kind:'ohlcv',start_time:session.startTime,end_time:session.endTime}];
const T=window.T={misses:[],saves:0,prefs:{presets:[1,2,3,5,10]}};
const json=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{'Content-Type':'application/json'}});
window.fetch=async(url,init={})=>{
 const u=new URL(url,location.href),q=u.searchParams,body=init.body?JSON.parse(init.body):null;
 if(u.pathname==='/api/market-data/query'){
  if(q.has('replayIndex'))return json({replaySource:source,totalBars:N,pages:Array.from({length:N/PAGE},(_,p)=>({firstIndex:p*PAGE,count:PAGE,startTime:iso(t0+p*PAGE*60000),endTime:iso(t0+(p*PAGE+PAGE-1)*60000)}))});
  const a=Date.parse(q.get('start')),b=Date.parse(q.get('end'));
  return json({replaySource:source,bars:bars.filter(x=>x.timestamp>=a&&x.timestamp<=b)});
 }
 if(u.pathname.endsWith('/checkpoint')){T.saves++;return json({revision:++session.revision});}
 if(u.pathname==='/api/backtesting/order-ticket-preferences'&&body?.virtualExits)T.prefs.virtualExits={...T.prefs.virtualExits,[body.instrument]:body.virtualExits};
 if(u.pathname==='/api/backtesting/order-ticket-preferences')return json({settings:T.prefs,...T.prefs});
 if(u.pathname==='/api/backtesting/indicator-preferences')return json({preferences:{}});
 if(u.pathname==='/api/backtesting/chart-settings')return json({settings:null});
 if(u.pathname.endsWith('concentration-settings'))return json({profileKey:'preview',settings:{...require('../client/utils/concentrationTimer').DEFAULT_SETTINGS,enabled:false}});
 if(u.pathname.endsWith('go-to-settings'))return json({settings:null});
 if(u.pathname.endsWith('/reviews'))return json({reviews:[]});
 T.misses.push(u.pathname);return json({},404);
};
createRoot(document.getElementById('root')).render(<ConfirmationProvider><PersistentMultiMarketWorkspace session={session} datasets={datasets} onExit={()=>{}} visible/></ConfirmationProvider>);
