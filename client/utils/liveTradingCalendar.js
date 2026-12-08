// Regular weekly schedule only; holidays, expiration and special sessions
// require verified exceptions before this may be used for execution gating.
const supported=new Set(['MNQ','NQ','MES','ES','MGC','GC']);
const chicago=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const MINUTE=60000,DAY=86400000;
const partsAt=at=>Object.fromEntries(chicago.formatToParts(at).map(p=>[p.type,p.value]));
const wallDay=p=>Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day));
const wallMinute=p=>Number(p.hour)*60+Number(p.minute);
function scheduleAt(parts){
 const day=parts.weekday,m=wallMinute(parts);
 const weekend=day==='Sat'||day==='Fri'&&m>=960||day==='Sun'&&m<1020;
 const maintenance=day!=='Fri'&&day!=='Sat'&&day!=='Sun'&&m>=960&&m<1020;
 if(weekend||maintenance)return {marketOpen:false,tradingOpen:false,label:weekend?'Weekend closure':'Market closed · scheduled break'};
 if(m>=910&&m<960)return {marketOpen:true,tradingOpen:false,label:'Topstep trading closed · market open'};
 if(m>=908&&m<910)return {marketOpen:true,tradingOpen:true,label:'Topstep flattening window'};
 return {marketOpen:true,tradingOpen:true,label:null};
}
function regularSession(root,at=Date.now()){
 if(!supported.has(root)||!Number.isFinite(at)||!Number.isFinite(new Date(at).getTime()))return null;
 return scheduleAt(partsAt(at));
}
// All boundaries are afternoon Chicago wall times, outside ambiguous
// DST hours. Resolve each target date independently, not with today's offset.
function instantAt(wall){
 let guess=wall;
 for(let i=0;i<3;i++){
  const p=partsAt(guess),actual=wallDay(p)+wallMinute(p)*MINUTE;
  if(actual===wall)return guess;
  guess+=wall-actual;
 }
 return guess;
}
function regularSessionTiming(root,at=Date.now()){
 if(!supported.has(root)||!Number.isFinite(at)||!Number.isFinite(new Date(at).getTime()))return null;
 const p=partsAt(at),schedule=scheduleAt(p),day=p.weekday,m=wallMinute(p),today=wallDay(p);
 const time=(days,minute)=>instantAt(today+days*DAY+minute*MINUTE);
 const reopen=()=>time(day==='Fri'?2:day==='Sat'?1:0,1020);
 const nextDay=m>=1020?1:0;
 const exchangeNextAt=schedule.marketOpen?time(nextDay,960):reopen();
 const tradingNextAt=schedule.tradingOpen?time(nextDay,910):reopen();
 return {...schedule,exchangeNextAt,tradingNextAt};
}
// Match a native forming daily label to the observed regular Chicago
// session; never manufacture a candle or infer an early-close calendar.
function regularDailySession(root,at=Date.now()){
 if(!supported.has(root)||!Number.isFinite(at)||!Number.isFinite(new Date(at).getTime()))return null;
 const p=partsAt(at);
 if(!scheduleAt(p).marketOpen)return null;
 const today=wallDay(p),label=today+(wallMinute(p)>=1020?DAY:0);
 return {label:label/1000,start:instantAt(label-DAY+1020*MINUTE)/1000,end:instantAt(label+960*MINUTE)/1000};
}
function allScheduledClosed(markets,at){
 return markets.length>0&&markets.every(m=>regularSession(m.instrument,at)?.marketOpen===false);
}
module.exports={regularSession,regularSessionTiming,regularDailySession,allScheduledClosed};
