// Texts and warnings of the Alerts popup.
const {usd}=require('./positionMonitorView');
const shortDate=(ms,format)=>Number.isFinite(ms)?'Last '+format(ms):'';
// Only what the user must know or act on. Starting up is not a problem.
function alertWarnings(data,account){
 const result=[],armed=(data?.alerts??[]).filter(a=>a.status==='armed');
 const following=(account?.sources??[]).filter(s=>s.enabled);
 if(data&&!data.devices&&(armed.length||following.length))result.push({key:'devices',text:'No device receives messages yet.',action:'settings',label:'Choose a device'});
 if(data&&armed.length&&data.devices){
  if(!data.liveEnabled||!data.schedulerStarted)result.push({key:'live',text:'Price alerts are not watched: Live is turned off on the server.'});
  else for(const s of data.sources??[]){
   if(!armed.some(a=>a.source_id===s.id))continue;
   if(!s.enabled)result.push({key:'source:'+s.id,text:'Price alerts are not watched: the connection is not enabled for Live.'});
   else if(!s.monitoringEnabled)result.push({key:'start:'+s.id,text:'The server is not watching your price alerts.',action:'start',sourceId:s.id,label:'Start again'});
   else if(['retry','unavailable'].includes(s.monitorState))result.push({key:'feed:'+s.id,text:'The server has no market data right now. It keeps trying by itself.'});
  }
 }
 for(const s of following)if(s.lastSeenAgoMs>200000)result.push({key:'account:'+s.id,text:'The server cannot see your accounts right now.'});
 return result;
}
const LEVEL_NAMES={'day-loss':'day at','day-profit':'day at','balance-below':'balance down to','balance-above':'balance up to'};
const levelName=(name,l)=>name+' '+LEVEL_NAMES[l.kind]+' '+usd(l.kind==='day-loss'?-l.amount:l.amount);
// Close alerts need a candle with fixed boundaries, as the server checks:
// minutes that divide an hour, whole hours that divide a day, or 1d.
function closeTimeframe(tf){
 if(tf==='1d')return true;
 const m=typeof tf==='string'&&/^([1-9][0-9]{0,3})(m|h)$/.exec(tf);
 if(!m)return false;
 const minutes=Number(m[1])*(m[2]==='h'?60:1);
 return 60%minutes===0||minutes%60===0&&24%(minutes/60)===0;
}
// Touch and close notifications can switch between these; older
// directional rules have no kind and keep their own label.
const ALERT_KINDS=[['touch','Touch'],['close-above','Close above'],['close-below','Close below']];
const alertKind=a=>a.condition==='touch'?'touch':a.on_close?(a.direction==='below'?'close-below':'close-above'):null;
const CLOSE_TIMEFRAMES='Close alerts need a timeframe from 1 minute to 1 day.';
module.exports={alertWarnings,levelName,shortDate,closeTimeframe,alertKind,ALERT_KINDS,CLOSE_TIMEFRAMES};
