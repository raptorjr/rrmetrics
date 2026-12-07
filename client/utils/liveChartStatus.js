const {regularSession}=require('./liveTradingCalendar');
// Native status reflects the current series, not whether the account API
// succeeded. A polled snapshot must never be described as a tick stream.
function liveChartStatus(series,market,at=Date.now()){
 const schedule=regularSession(market?.instrument,at),status=series?.status??'';
 const marketState=schedule?{state:schedule.marketOpen?'open':'closed',text:schedule.label??'Market open',short:schedule.marketOpen?(schedule.label?'Trading cutoff':'Open'):'Closed'}:undefined;
 const state=(state,message,delayed=false)=>({connection:{state,message,delayed},market:marketState});
 if(/revoked|unavailable|failed|disconnected/i.test(status))return state('error','Disconnected');
 if(schedule?.marketOpen===false)return state('disconnected','Market closed');
 if(/connecting/i.test(status))return state('connecting','Connecting');
 if(status==='Daily candles')return at-(series.receivedAt??0)<120000?state('connected','Updating',true):state('error','Stale data');
 if(status==='REST candles')return at-(series.receivedAt??0)<60000?state('connected','Updating',true):state('error','Stale data');
 if(/waiting|last known/i.test(status))return state('connecting','Waiting for data');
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
