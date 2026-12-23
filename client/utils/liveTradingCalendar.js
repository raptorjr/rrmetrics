// Regular weekly schedule plus the published holidays below. Expiration and
// other special sessions still require verified exceptions.
const supported=new Set(['MNQ','NQ','MES','ES','MGC','GC']);
const chicago=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const MINUTE=60000,DAY=86400000;
const partsAt=at=>Object.fromEntries(chicago.formatToParts(at).map(p=>[p.type,p.value]));
const wallDay=p=>Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day));
const wallMinute=p=>Number(p.hour)*60+Number(p.minute);
// Chicago wall times, checked 2026-12-23. Cutoffs for simulated accounts
// (Practice, Combine, Express Funded; Live accounts can close earlier):
// https://help.topstep.com/en/articles/13350348-topstep-holiday-trading-hours
// Exchange close on December 24 (display only): 12:15 equity index and 12:45
// gold, from secondary sources; CME's own page did not show these times.
// ADD THE NEXT YEAR when Topstep publishes it. Days missing here follow the
// regular schedule, so RR would call them open.
const wall=(y,mo,d,h,mi)=>Date.UTC(y,mo-1,d,h,mi);
const METALS=new Set(['MGC','GC']);
const HOLIDAYS=Object.freeze([
 Object.freeze({name:'Christmas',cutoff:wall(2026,12,24,12,0),close:Object.freeze({equity:wall(2026,12,24,12,15),metal:wall(2026,12,24,12,45)}),reopen:wall(2026,12,27,17,0)}),
 Object.freeze({name:"New Year's Day",cutoff:wall(2026,12,31,15,10),close:Object.freeze({equity:wall(2026,12,31,16,0),metal:wall(2026,12,31,16,0)}),reopen:wall(2027,1,3,17,0)})
]);
const FLATTEN=2*MINUTE;
const wallAt=p=>wallDay(p)+wallMinute(p)*MINUTE;
const closeFor=(h,root)=>METALS.has(root)?h.close.metal:h.close.equity;
function holidayAt(now){return HOLIDAYS.find(h=>now>=h.cutoff-FLATTEN&&now<h.reopen)??null;}
function sessionAt(root,parts){
 const now=wallAt(parts),h=holidayAt(now);
 if(!h)return scheduleAt(parts);
 if(now>=closeFor(h,root))return {marketOpen:false,tradingOpen:false,label:'Market closed · '+h.name};
 if(now>=h.cutoff)return {marketOpen:true,tradingOpen:false,label:'Topstep trading closed · '+h.name};
 return {marketOpen:true,tradingOpen:true,label:'Topstep flattening window'};
}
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
 return sessionAt(root,partsAt(at));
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
// An open session ends at the holiday close if that comes first. A closed one
// resumes at the holiday reopen, never at a regular reopen inside the holiday.
function holidayTiming(root,now,schedule,next){
 const h=holidayAt(now)??HOLIDAYS.find(x=>now<x.cutoff&&x.cutoff-now<7*DAY);
 if(!h)return next;
 const reopen=instantAt(h.reopen),within=now>=h.cutoff-FLATTEN;
 const pick=(open,at,end)=>open?Math.min(at,instantAt(end)):within?reopen:at;
 return {exchangeNextAt:pick(schedule.marketOpen,next.exchangeNextAt,closeFor(h,root)),tradingNextAt:pick(schedule.tradingOpen,next.tradingNextAt,h.cutoff)};
}
function regularSessionTiming(root,at=Date.now()){
 if(!supported.has(root)||!Number.isFinite(at)||!Number.isFinite(new Date(at).getTime()))return null;
 const p=partsAt(at),schedule=sessionAt(root,p),day=p.weekday,m=wallMinute(p),today=wallDay(p);
 const time=(days,minute)=>instantAt(today+days*DAY+minute*MINUTE);
 const reopen=()=>time(day==='Fri'?2:day==='Sat'?1:0,1020);
 const nextDay=m>=1020?1:0;
 const exchangeNextAt=schedule.marketOpen?time(nextDay,960):reopen();
 const tradingNextAt=schedule.tradingOpen?time(nextDay,910):reopen();
 return {...schedule,...holidayTiming(root,wallAt(p),schedule,{exchangeNextAt,tradingNextAt})};
}
// Match a native forming daily label to the observed regular Chicago
// session; never manufacture a candle or infer an early-close calendar. The
// holidays above are deliberately not applied: they gate trading and status,
// and must not move daily candle boundaries.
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
