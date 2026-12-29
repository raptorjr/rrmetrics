// One status dot for a Live chart, shown only while something is wrong.
// Healthy market data and a healthy TopstepX account stream show nothing:
// a dot that is always green tells the trader nothing.
//   warning (amber): the chart's market data is late, stale or reconnecting.
//   error (red): RR can't confirm orders and positions with the account stream.
// A problem must last HEALTH_GRACE_MS before it shows, so a normal reconnect,
// a chart opening or the phone coming back from the background doesn't flash.
const HEALTH_GRACE_MS=5000;
const DATA_TEXT={
 'Stale data':'Market data stale',
 'Disconnected':'Market data disconnected',
 'Reconnect required':'Market data needs a reconnect',
 'Reconnecting':'Market data reconnecting',
};
// `connection` is liveChartStatus's connection; "Paused" (disconnected) is the
// market's own scheduled close, not a problem.
function dataProblem(connection,marketState){
 if(!connection||marketState==='closed')return null;
 if(connection.state==='connected'||connection.state==='disconnected')return null;
 return DATA_TEXT[connection.message]??'Waiting for market data';
}
// `view` is the account stream view the workspace already builds
// (mode, userStream, stale). REST-only accounts have no stream to lose.
function tradingProblem(view){
 if(!view?.mode)return null;
 if(view.mode!=='websocket')return view.stale?'Refreshing account data':null;
 const stream=view.userStream??'';
 if(stream==='User WebSocket connected')return view.stale?'Refreshing account data':null;
 if(/disconnected|unavailable|retrying|failed|revoked/i.test(stream))return 'Account stream offline';
 return 'Account stream connecting';
}
// `prev` is this function's last result for the same chart (or null).
function liveHealth(prev,{connection,marketState,trading}={},at=Date.now()){
 const trade=tradingProblem(trading),data=dataProblem(connection,marketState);
 if(!trade&&!data)return {since:null,visible:false,level:null,text:'',detail:''};
 const since=prev?.since??at;
 const detail=[trade&&('Trading: '+trade),data&&('Data: '+data)].filter(Boolean).join(' · ');
 return {since,visible:at-since>=HEALTH_GRACE_MS,level:trade?'error':'warning',text:trade?'Trading offline':'Data delayed',detail};
}
module.exports={liveHealth,dataProblem,tradingProblem,HEALTH_GRACE_MS};
