// The persisted execution order is authoritative, including fills on the same bar.
function replayHistoryRows(trades) {
  return [...trades].reverse().sort((a,b)=>(b.revealedAt??b.exitTime)-(a.revealedAt??a.exitTime));
}
function replayFillSide(fill) {
  return fill.direction==='long'?'Buy':'Sell';
}
const {replayTradingDay}=require('./replayDailyStats');
// Each page starts with its own date marker, even if a day spans pages.
// Classify the final exit by the same trading-date rule as Live statistics.
function historyDateMarkers(rows){
 let previous=null;
 return rows.map(trade=>{
  const day=replayTradingDay(trade.exitTime);
  const marker=day&&day!==previous?day:null;
  previous=day;
  return marker;
 });
}
const markerFormat=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'2-digit',month:'short',year:'2-digit',timeZone:'UTC'});
function historyDateLabel(day){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return '';
 const date=new Date(day+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day)return '';
 const p=Object.fromEntries(markerFormat.formatToParts(date).map(part=>[part.type,part.value]));
 return p.weekday+' '+p.day+' '+p.month+" '"+p.year;
}
module.exports={replayHistoryRows,replayFillSide,historyDateMarkers,historyDateLabel};
