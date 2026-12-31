const {marketFeedState,CHECK_GRACE}=require('./practiceMarketReadiness');
const {STOPPED}=require('./marketFault');
const {regularSessionTiming,regularDailySession}=require('./liveTradingCalendar');
// Round upward so the status never reads "0m" before a boundary.
// Minute resolution avoids changing native status-bar width every second.
function countdown(at,next){
 const minutes=Math.max(1,Math.ceil((next-at)/60000)),hours=Math.floor(minutes/60),rest=minutes%60;
 return hours?hours+'h'+(rest?' '+rest+'m':''):rest+'m';
}
function marketStatusText(schedule,at){
 if(!schedule)return undefined;
 const exchange=countdown(at,schedule.exchangeNextAt),trading=countdown(at,schedule.tradingNextAt);
 if(!schedule.marketOpen)return {state:'closed',text:(schedule.label==='Market closed · scheduled break'?'Market closed':schedule.label)+' · scheduled open in '+exchange,short:'Closed'};
 if(!schedule.tradingOpen)return {state:'open',text:'Topstep trading closed · market open · trading resumes in '+trading,short:'Trading closed'};
 if(schedule.label==='Topstep flattening window')return {state:'open',text:'Topstep flattening · cutoff in '+trading+' · market open',short:'Flattening'};
 return {state:'open',text:'Market open · closes in '+exchange+' · Topstep cutoff in '+trading,short:'Open'};
}
// Native status reflects the current series, not whether the account API
// succeeded. A polled snapshot must never be described as a tick stream.
function liveChartStatus(series,market,at=Date.now()){
 const schedule=regularSessionTiming(market?.instrument,at),status=series?.status??'';
 const marketState=marketStatusText(schedule,at);
 const state=(state,message,delayed=false)=>({connection:{state,message,delayed},market:marketState});
 if(status===STOPPED)return state('error','No prices');
 if(/reconnect manually/i.test(status))return state('error','Reconnect required');
 if(/retrying in|waiting for retry/i.test(status))return state('connecting','Reconnecting');
 if(/revoked|unavailable|failed|disconnected|market data replaced|connection limit reached/i.test(status))return state('error','Disconnected');
 if(/^(Market closed|Weekend closure)/i.test(status))return schedule?.marketOpen===false?state('disconnected','Paused'):state('connecting','Waiting for data');
 if(/connecting/i.test(status))return state('connecting','Connecting');
 if(status==='Daily candles')return at-(series.receivedAt??0)<120000?state('connected','Updating',true):state('error','Stale data');
 if(status==='REST candles')return at-(series.receivedAt??0)<60000?state('connected','Updating',true):state('error','Stale data');
 if(/last known/i.test(status))return state('error','Stale data');
 if(/waiting/i.test(status))return state('connecting','Waiting for data');
 if(status==='Connected'||/initial volume provisional|first candle partial|initial candle unverified/i.test(status)){
  // A slow market is still live (owner, 2026-12-30).
  return at-(series.receivedAt??0)<(series.feed?CHECK_GRACE:15000)||marketFeedState(series,at)==='quiet'?state('connected','Live'):state('connecting','Waiting for data');
 }
 return state('connecting','Loading');
}
function liveCandleNotice(status){
 if(/market data replaced|connection limit reached|reconnect manually|retrying in/i.test(status??''))return status;
 if(/initial candle unverified/i.test(status??''))return 'Initial candle not verified';
 if(/initial volume provisional/i.test(status??''))return 'Initial candle volume provisional';
 if(/first candle partial/i.test(status??''))return 'Initial candle incomplete';
 return null;
}
// TradeCanvas calculates its countdown from the displayed bar timestamp
// plus the supplied duration. For daily trading-date labels this is NOT
// 24h; derive the duration to the regular exchange close instead. This
// affects only the timer, never the chart timeframe or data.
const {STEPS}=require('./liveNativeHistory');
function liveCountdownTimeframe(status,tf,{market,daily,lastTime,at=Date.now()}={}){
 if(tf!=='1d')return Object.hasOwn(STEPS,tf)&&status?.market?.state!=='closed'&&status?.connection?.message==='Live'?tf:null;
 if(status?.market?.state!=='open'||status?.connection?.state!=='connected'||market?.contract?.activeContract!==true||daily?.tailUnavailable||!Number.isSafeInteger(lastTime)||daily?.tailTime!==lastTime||!Number.isFinite(daily.receivedAt)||at-daily.receivedAt>=120000)return null;
 const session=regularDailySession(market.instrument,at);
 if(!session||daily.receivedAt<session.start*1000||daily.receivedAt>at+60000||(lastTime!==session.label&&lastTime!==session.start))return null;
 const hours=(session.end-lastTime)/3600;
 return Number.isSafeInteger(hours)&&hours>0&&hours<=24?hours+'h':null;
}
module.exports={liveChartStatus,liveCandleNotice,liveCountdownTimeframe};
