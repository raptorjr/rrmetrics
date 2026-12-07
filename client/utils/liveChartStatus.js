const {regularSessionTiming}=require('./liveTradingCalendar');
// Round upward so the status never reads "0m" before a boundary.
// Minute resolution avoids changing native status-bar width every second.
function countdown(at,next){
 const minutes=Math.max(1,Math.ceil((next-at)/60000)),hours=Math.floor(minutes/60),rest=minutes%60;
 return hours?hours+'h'+(rest?' '+rest+'m':''):rest+'m';
}
function marketStatusText(schedule,at){
 if(!schedule)return undefined;
 const exchange=countdown(at,schedule.exchangeNextAt),trading=countdown(at,schedule.tradingNextAt);
 if(!schedule.marketOpen)return {state:'closed',text:(schedule.label==='Weekend closure'?'Weekend closure':'Market closed')+' · scheduled open in '+exchange,short:'Closed'};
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
 if(/revoked|unavailable|failed|disconnected/i.test(status))return state('error','Disconnected');
 if(/^(Market closed|Weekend closure)/i.test(status))return schedule?.marketOpen===false?state('disconnected','Paused'):state('connecting','Waiting for data');
 if(/connecting/i.test(status))return state('connecting','Connecting');
 if(status==='Daily candles')return at-(series.receivedAt??0)<120000?state('connected','Updating',true):state('error','Stale data');
 if(status==='REST candles')return at-(series.receivedAt??0)<60000?state('connected','Updating',true):state('error','Stale data');
 if(/last known/i.test(status))return state('error','Stale data');
 if(/waiting/i.test(status))return state('connecting','Waiting for data');
 if(status==='Connected'||/initial volume provisional|first candle partial|initial candle unverified/i.test(status)){
  return at-(series.receivedAt??0)<15000?state('connected','Live'):state('connecting','Waiting for data');
 }
 return state('connecting','Loading');
}
function liveCandleNotice(status){
 if(/initial candle unverified/i.test(status??''))return 'Initial candle not verified';
 if(/initial volume provisional/i.test(status??''))return 'Initial candle volume provisional';
 if(/first candle partial/i.test(status??''))return 'Initial candle incomplete';
 return null;
}
// Only known clock-bound intraday bars use the native host countdown.
const {STEPS}=require('./liveNativeHistory');
function liveCountdownTimeframe(status,tf){
 return Object.hasOwn(STEPS,tf)&&status?.market?.state!=='closed'&&status?.connection?.message==='Live'?tf:null;
}
module.exports={liveChartStatus,liveCandleNotice,liveCountdownTimeframe};
