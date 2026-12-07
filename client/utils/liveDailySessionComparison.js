// Read-only diagnostic. Compare hypotheses, never change chart history or
// infer missing trades. Use actual Chicago DST, not a fixed UTC offset.
const DAY=86400,HOUR=3600;
const FIELDS=['open','high','low','close','volume'];
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
const iso=t=>new Date(t*1000).toISOString();
const dateAt=t=>iso(t).slice(0,10);
function chicagoHour(day,hour){
 const date=dateAt(day);
 // Chicago is behind UTC, so evening hours can fall on the next UTC date.
 for(let t=day;t<day+2*DAY;t+=HOUR){
  const p=Object.fromEntries(formatter.formatToParts(t*1000).map(x=>[x.type,x.value]));
  if(p.year+'-'+p.month+'-'+p.day===date&&Number(p.hour)===hour)return t;
 }
 throw Error('Chicago boundary unavailable.');
}
function dailySessionWindow(date,now=Date.now()){
 const time=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+'T00:00:00Z')/1000:NaN;
 if(!Number.isSafeInteger(time)||time<=0||dateAt(time)!==date||time+4*DAY>Math.floor(now/1000))throw Error('Choose a completed date at least four UTC days ago.');
 return {time,start:time-3*DAY,before:time+4*DAY};
}
function valid(b){
 return !!b&&Number.isSafeInteger(b.time)&&FIELDS.every(k=>Number.isFinite(b[k]))&&b.volume>=0&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close,b.high);
}
function pick(b){return Object.fromEntries(['time',...FIELDS].map(k=>[k,b[k]]));}
function aggregate(rows){
 if(!rows.length)return null;
 return {open:rows[0].open,high:Math.max(...rows.map(b=>b.high)),low:Math.min(...rows.map(b=>b.low)),close:rows.at(-1).close,volume:rows.reduce((sum,b)=>sum+b.volume,0)};
}
function compareDailySessions({date,contractId,symbol,native,chart,chartTimeZone,hourly,receivedAt},now=Date.now()){
 const w=dailySessionWindow(date,now);
 if(!Array.isArray(hourly)||hourly.length>1000||!Array.isArray(native)||!Array.isArray(chart))throw Error('Invalid history evidence.');
 const rows=hourly.filter(b=>b?.time>=w.start&&b.time<w.before).sort((a,b)=>a.time-b.time);
 if(rows.some((b,i)=>!valid(b)||b.time%HOUR||i>0&&b.time===rows[i-1].time))throw Error('Invalid hourly evidence.');
 const nativeRows=native.filter(b=>b?.time>=w.start&&b.time<w.before&&valid(b)).map(pick);
 const chartRows=chart.map(b=>({...b,time:b.time/1000})).filter(b=>b.time>=w.start&&b.time<w.before&&valid(b)).map(pick);
 const days=[];
 for(let day=w.time-2*DAY;day<=w.time+2*DAY;day+=DAY){
  const candidates=[
   ['Chicago 17:00 previous day to 16:00 trading day',chicagoHour(day-DAY,17),chicagoHour(day,16)],
   ['Chicago 17:00 previous day to 17:00 trading day',chicagoHour(day-DAY,17),chicagoHour(day,17)],
   ['UTC calendar day',day,day+DAY],
  ].map(([label,start,end])=>{
   const selected=rows.filter(b=>b.time>=start&&b.time<end),candle=aggregate(selected);
   return {label,startUtc:iso(start),endUtcExclusive:iso(end),hours:selected.length,firstUtc:selected.length?iso(selected[0].time):null,lastUtc:selected.length?iso(selected.at(-1).time):null,candle,nativeOhlcMatches:candle?nativeRows.filter(b=>FIELDS.slice(0,4).every(k=>b[k]===candle[k])).map(b=>iso(b.time)):[]};
  });
  days.push({date:dateAt(day),candidates});
 }
 return {version:1,date,symbol,contractId,chartTimeZone,receivedAt:Number.isFinite(receivedAt)?receivedAt:null,nativeDaily:nativeRows,chartDaily:chartRows,days,hourly:rows.map(pick),note:'Candidate windows are diagnostic hypotheses only, not a holiday calendar. Empty/partial hourly results are not proof of a closed session. Native and chart timestamps are raw UTC seconds; chart zone is reported separately. No chart data changed.'};
}
module.exports={dailySessionWindow,compareDailySessions};
