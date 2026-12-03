const {virtualKey,compareTradeExits}=require('./tradeChronology');
const {calculateAnalytics,calculateProfitFactor,calculateExpectancy}=require('./analytics');
const {replayTradingDay,executionTradingDay,realizedByDay}=require('./replayDailyStats');
const DAY=86400000;
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const yearOf=sequence=>Math.floor((sequence-1)/12)+1;
const monthOf=sequence=>MONTHS[(sequence-1)%12];
const periodLabel=sequence=>'Year '+yearOf(sequence)+' · '+monthOf(sequence);
const dayNumber=(start,key)=>Math.round((Date.parse(key)-Date.parse(start))/DAY)+1;
const sourceDay=time=>replayTradingDay(Date.parse(time)/1000);
const cents=n=>Math.round(n*100);
const compareVirtualTrades=compareTradeExits;
// Never invent a Gregorian date for virtual trades. Source timestamps are
// retained solely for duration and exchange-day calculations within a month.
function preparePracticePeriod(period){
 const start=sourceDay(period.startTime),end=sourceDay(period.endTime);
 const byDay=new Map();
 const interval=t=>[2,3].includes(period.executionVersion)?period.executionIntervals?.[t.marketKey]:undefined;
 const get=key=>{if(!key)return null;if(!byDay.has(key))byDay.set(key,{closedTrades:0,closedPnl:0,realizedCents:0,unknown:false});return byDay.get(key);};
 const trades=(period.trades||[]).map((t,index)=>({
  _id:'replay::'+period.id+'::'+t.id,domain:'practice',replaySessionId:period.id,replayTradeId:t.id,replayAccountId:period.accountId,
  virtualSequence:period.sequence,virtualOrder:index,...(Number.isFinite(t.revealedAt)?{revealedAt:t.revealedAt}:{}),ticker:t.instrument??period.instrument,direction:t.direction,
  quantity:t.direction==='short'?-t.quantity:t.quantity,enterPrice:t.entryPrice,exitPrice:t.exitPrice,
  enterTime:new Date(t.entryTime*1000).toISOString(),exitTime:new Date(t.exitTime*1000).toISOString(),
  entryDay:executionTradingDay(t.entryTime,interval(t)),exitDay:executionTradingDay(t.exitTime,interval(t)),
  manualPL:t.pnl,grossPL:t.pnl,netPL:t.pnl,fees:0,currencyCode:'USD',rMultiple:t.rMultiple??null
 })).sort(compareVirtualTrades);
 for(const t of trades){const d=get(t.exitDay);if(d){d.closedTrades++;d.closedPnl+=t.manualPL;}}
 function addRealized(t,open=false){
  const allocation=realizedByDay(t,t.instrument??period.instrument,open,interval(t));
  for(const [key,value] of Object.entries(allocation.amounts)){const d=get(key);if(d)d.realizedCents+=value;}
  for(const key of allocation.unknown){const d=get(key);if(d)d.unknown=true;}
 }
 for(const t of period.trades||[])addRealized(t);
 for(const position of period.positions??(period.position?[period.position]:[]))addRealized(position,true);
 const replayDay=period.lastReplayTime?([2,3].includes(period.executionVersion)?replayTradingDay(Date.parse(period.lastReplayTime)/1000-1):sourceDay(period.lastReplayTime)):null;
 // Include actual exit days even if a final candle closed across the day boundary.
 const evidenceDays=[...byDay.keys(),...(replayDay?[replayDay]:[])].sort();
 const last=period.status==='completed'?[end,...evidenceDays].filter(Boolean).sort().at(-1):evidenceDays.at(-1),firstDay=[start,...byDay.keys(),...trades.map(t=>t.entryDay)].filter(Boolean).sort()[0];
 const lastDay=[end,last].filter(Boolean).sort().at(-1);
 const length=firstDay&&lastDay?Math.max(0,dayNumber(firstDay,lastDay)):0;
 const days=Array.from({length:Math.min(length,40)},(_,i)=>{
  const key=new Date(Date.parse(firstDay)+i*DAY).toISOString().slice(0,10),d=byDay.get(key);
  return {day:i+1,weekday:new Date(key+'T12:00:00Z').getUTCDay(),elapsed:!!last&&key<=last,closedTrades:d?.closedTrades||0,closedPnl:d?.closedPnl||0,realizedPnl:d?.unknown?null:(d?.realizedCents||0)/100};
 });
 for(const t of trades){
  t.virtualEntryDayKey=virtualKey(period.sequence,dayNumber(firstDay,t.entryDay));
  t.virtualExitDayKey=virtualKey(period.sequence,dayNumber(firstDay,t.exitDay));
 }
 return {...period,year:yearOf(period.sequence),month:monthOf(period.sequence),label:periodLabel(period.sequence),trades,days};
}
function practicePeriodsForAccount(periods,accountId){
 return (periods||[]).filter(p=>p.accountId===accountId).sort((a,b)=>a.sequence-b.sequence).map(preparePracticePeriod);
}
function filterPracticePeriods(periods,filter){
 if(filter==='all')return periods;
 if(filter.startsWith('year:'))return periods.filter(p=>p.year===Number(filter.slice(5)));
 if(filter.startsWith('month:'))return periods.filter(p=>p.sequence===Number(filter.slice(6)));
 return [];
}
function filterVirtualTrades(trades,periods,filter){
 const sequences=new Set(filterPracticePeriods(periods,filter).map(p=>p.sequence));
 return trades.filter(t=>sequences.has(t.virtualSequence));
}
function previousVirtualTrades(trades,periods,filter){
 let previous=null;
 if(typeof filter==='string'&&filter.startsWith('month:')){
   const sequence=Number(filter.slice(6))-1;
   if(periods.some(p=>p.sequence===sequence))previous='month:'+sequence;
 }else if(typeof filter==='string'&&filter.startsWith('year:')){
   const year=Number(filter.slice(5))-1;
   if(periods.some(p=>p.year===year))previous='year:'+year;
 }
 return previous===null?null:filterVirtualTrades(trades,periods,previous);
}
function summarizePracticePeriods(periods){
 const sorted=[...periods].sort((a,b)=>a.sequence-b.sequence);
 const trades=sorted.flatMap(p=>p.trades).sort(compareVirtualTrades);
 const stats=calculateAnalytics(trades);
 const activeDays=new Set(trades.map(t=>t.virtualSequence+'|'+t.entryDay));
 stats.avgTradesPerDay=activeDays.size?trades.length/activeDays.size:0;
 const realizedPnl=sorted.reduce((sum,p)=>sum+cents(p.realizedPnl),0)/100;
 const startingBalance=sorted[0]?.startingBalance??null,balance=sorted.at(-1)?.balance??null;
 let running=0,peak=0,maxDrawdown=0;
 const curve=[0];
 for(const t of trades){running+=cents(t.manualPL);peak=Math.max(peak,running);maxDrawdown=Math.max(maxDrawdown,peak-running);curve.push(running/100);}
 return {trades,stats,realizedPnl,startingBalance,balance,maxDrawdown:maxDrawdown/100,curve,
  profitFactor:calculateProfitFactor(trades),expectancy:calculateExpectancy(stats)};
}
module.exports={yearOf,monthOf,periodLabel,compareVirtualTrades,preparePracticePeriod,practicePeriodsForAccount,filterPracticePeriods,summarizePracticePeriods,filterVirtualTrades,previousVirtualTrades};
