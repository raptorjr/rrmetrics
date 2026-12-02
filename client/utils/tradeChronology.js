// Presentation/analytics chronology. Virtual keys are opaque sortable labels,
// never timestamps: do not pass them to Date or use them for trade durations.
const {toEST}=require('./dateUtils');
const pad=(n,width=2)=>String(n).padStart(width,'0');
const calendarKey=(year,month,day)=>pad(year,4)+'-'+pad(month+1)+'-'+pad(day);
const virtualKey=(sequence,day)=>calendarKey(Math.floor((sequence-1)/12)+1,(sequence-1)%12,day);
const tradeDayKey=(trade,field='exit')=>{
  const key=field==='entry'?trade.virtualEntryDayKey:trade.virtualExitDayKey;
  if(key)return key;
  const d=toEST(field==='entry'?trade.enterTime:trade.exitTime);
  return calendarKey(d.year,d.month-1,d.day);
};
function compareTradeExits(a,b){
  if(Number.isInteger(a.virtualSequence)&&Number.isInteger(b.virtualSequence)){
    return a.virtualSequence-b.virtualSequence||(Number.isFinite(a.revealedAt)&&Number.isFinite(b.revealedAt)?a.revealedAt-b.revealedAt:Date.parse(a.exitTime)-Date.parse(b.exitTime))||(a.virtualOrder??0)-(b.virtualOrder??0);
  }
  return Date.parse(a.exitTime)-Date.parse(b.exitTime);
}
function formatVirtualKey(key,short=false){
  const [year,month,day]=String(key).split('-').map(Number);
  const label=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][month-1];
  return short?'Y'+year+' '+label+' '+day:'Year '+year+' · '+label+' · Day '+pad(day);
}
function calendarMonthDays(year,month,periods=null){
  if(periods!==null){
    const period=periods.find(p=>p.sequence===(year-1)*12+month+1);
    return (period?.days||[]).map(d=>({...d,dateKey:calendarKey(year,month,d.day),month}));
  }
  return Array.from({length:new Date(year,month+1,0).getDate()},(_,i)=>({day:i+1,dateKey:calendarKey(year,month,i+1),weekday:new Date(year,month,i+1).getDay(),month}));
}
function monthWeeks(days){
  const weeks=[];let week=new Array(7).fill(null);
  days.forEach((day,index)=>{
    week[day.weekday]=day;
    if(day.weekday===6||index===days.length-1){weeks.push(week);week=new Array(7).fill(null);}
  });
  return weeks;
}
module.exports={calendarKey,virtualKey,tradeDayKey,compareTradeExits,formatVirtualKey,calendarMonthDays,monthWeeks};
