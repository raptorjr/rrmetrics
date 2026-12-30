// Simulated prop firm Combine rules (docs/VIRTUAL-PROP-ACCOUNTS.md).
// Pure and shared by the browser engine and the server's save checks.
// Everything except a failure is derived from saved trades and the current
// marks: a Combine is flat at the daily close, so end-of-day balance is the
// realized balance, and the trailing Maximum Loss Limit, best day and
// trading days follow from closed trades alone.
const {replayTradingDay}=require('./replayDailyStats');
const {INSTRUMENT_SPECS,calculateTradePnl}=require('./backtestingReplay');

const MLL_EXIT='Maximum Loss Limit reached';
const DLL_EXIT='Daily Loss Limit reached';
const CLOSE_EXIT='Prop daily close';
const PROP_EXITS=[MLL_EXIT,DLL_EXIT,CLOSE_EXIT];
const REOPEN_MINUTES=17*60; // 17:00 Central, the futures day boundary (18:00 New York)
const cents=n=>Math.round(n*100);
const dollars=c=>c/100;
const minutes=hhmm=>{const [h,m]=hhmm.split(':').map(Number);return h*60+m;};
const chicago=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
function chicagoMinutes(time){
 const p=Object.fromEntries(chicago.formatToParts(new Date(time*1000)).map(x=>[x.type,x.value]));
 return Number(p.hour)*60+Number(p.minute);
}
// A completed candle is attributed to its last instant, like personal risk.
const tradeDay=t=>replayTradingDay(Number.isSafeInteger(t.revealedAt)?t.revealedAt-1:t.exitTime);
// New entries are refused from the last entry time until the market
// reopens at 17:00 Central; open positions are closed from the close time.
function entriesAllowed(rules,time){
 const m=chicagoMinutes(time);
 return !(m>=minutes(rules.lastEntryTime)&&m<REOPEN_MINUTES);
}
function mustFlatten(rules,time){
 const m=chicagoMinutes(time);
 return m>=minutes(rules.closeTime)&&m<REOPEN_MINUTES;
}
// Micro contracts count against the mini limit at the rule set's ratio.
function miniRoot(instrument){
 return instrument.startsWith('M')&&Object.hasOwn(INSTRUMENT_SPECS,instrument.slice(1))?instrument.slice(1):null;
}
function contractUnits(rules,instrument,quantity){
 return miniRoot(instrument)?quantity:quantity*rules.microsPerMini;
}
// Open plus working entry contracts, in micro units, across all markets.
function contractUse(rules,books){
 let units=0;
 for(const b of books){
  if(b.position)units+=contractUnits(rules,b.instrument,b.position.quantity);
  for(const o of b.pendingOrders??(b.pendingOrder?[b.pendingOrder]:[]))
   if((o.intent??(!b.position||b.position.direction===o.direction?'entry':'reduce'))==='entry')units+=contractUnits(rules,b.instrument,o.quantity);
 }
 return units;
}
function worstMark(book){
 const p=book.position,bar=book.lastBar;
 return p.direction==='long'?bar.low:bar.high;
}
function openPnl(books,worst){
 let total=0;
 for(const b of books){
  if(!b.position)continue;
  const spec=INSTRUMENT_SPECS[b.instrument];
  total+=calculateTradePnl(b.position,worst?worstMark(b):b.lastBar.close,spec.pointValue)+(b.position.realizedPnl??0);
 }
 return total;
}
// history: closed trades of earlier months of the same Combine, oldest first.
// trades: closed trades of the current month. books: current market books
// (may be empty on the server). time: the current reveal clock.
function combineStatus(prop,history,trades,books,time){
 const {rules,size,options}=prop;
 const startC=cents(size.startingBalance),mllC=cents(size.maxLossLimit);
 const closed=[...history,...trades];
 const today=replayTradingDay(time-1);
 const dayTotals=new Map();
 for(const t of closed){const d=tradeDay(t);dayTotals.set(d,(dayTotals.get(d)??0)+cents(t.pnl));}
 const days=[...dayTotals.keys()].sort();
 const dayEnded=d=>d<today||(d===today&&mustFlatten(rules,time-1));
 // Trailing end-of-day MLL: rises with each finished day's balance, never
 // falls, and locks at the starting balance. A static MLL never moves.
 let levelC=startC-mllC,runningC=startC,bestC=0,passedDay=null;
 for(const d of days){
  runningC+=dayTotals.get(d);
  if(!dayEnded(d))continue;
  if(rules.mllType==='trailing_eod')levelC=Math.min(startC,Math.max(levelC,runningC-mllC));
  bestC=Math.max(bestC,dayTotals.get(d));
  if(passedDay==null){
   const targetC=effectiveTargetCents(rules,size,bestC);
   const traded=days.filter(x=>x<=d).length;
   if(runningC-startC>=targetC&&traded>=rules.minTradingDays)passedDay=d;
  }
 }
 const realizedC=startC+closed.reduce((s,t)=>s+cents(t.pnl),0);
 const openC=cents(openPnl(books,false)),worstC=cents(openPnl(books,true));
 const todayRealizedC=(dayTotals.get(today)??0);
 const todayC=todayRealizedC+openC,todayWorstC=todayRealizedC+worstC;
 const currentBestC=Math.max(bestC,todayC);
 const targetC=effectiveTargetCents(rules,size,currentBestC);
 const dllC=options?.dailyLossLimit&&size.dailyLossLimit!=null?cents(size.dailyLossLimit):null;
 const tradingDays=days.length;
 return {
  startingBalance:size.startingBalance,balance:dollars(realizedC),equity:dollars(realizedC+openC),worstEquity:dollars(realizedC+worstC),
  mllLevel:dollars(levelC),mllDistance:dollars(realizedC+openC-levelC),
  breached:realizedC+worstC<=levelC,
  today,todayPnl:dollars(todayC),bestDay:dollars(currentBestC),
  profitTarget:size.profitTarget,effectiveTarget:dollars(targetC),targetLeft:dollars(Math.max(0,targetC-(realizedC+openC-startC))),
  tradingDays,minTradingDays:rules.minTradingDays,
  dailyLossLimit:dllC==null?null:dollars(dllC),
  dailyLossReached:dllC!=null&&todayWorstC<=-dllC,
  passed:passedDay!=null,passedDay,
  maxContracts:size.maxMinis,microsPerMini:rules.microsPerMini,
  contractsUsed:dollars(cents(contractUse(rules,books)/rules.microsPerMini)),
  entriesAllowed:entriesAllowed(rules,time-1),
 };
}
// Express Funded Account. Internally it trades on the size's starting
// balance like the Combine, so the MLL math is the same; the trader sees the
// XFA balance (realized minus that base minus payouts), which starts at $0.
// The MLL trails to the base ($0) and moves there for good after a payout.
// The Scaling Plan limit comes from the balance at the end of the last
// finished day. prop.payouts: [{clock,amount}] gross amounts paid out.
function xfaStatus(prop,history,trades,books,time){
 const {rules,size,options}=prop,x=rules.xfa;
 const startC=cents(size.startingBalance),mllC=cents(size.maxLossLimit);
 const closed=[...history,...trades];
 const today=replayTradingDay(time-1);
 const dayEnded=d=>d<today||(d===today&&mustFlatten(rules,time-1));
 const payouts=(prop.payouts??[]).filter(p=>p.clock<=time).sort((a,b)=>a.clock-b.clock);
 const payoutDay=p=>replayTradingDay(p.clock-1);
 const dayTotals=new Map(),dayPayouts=new Map();
 for(const t of closed){const d=tradeDay(t);dayTotals.set(d,(dayTotals.get(d)??0)+cents(t.pnl));}
 for(const p of payouts){const d=payoutDay(p);dayPayouts.set(d,(dayPayouts.get(d)??0)+cents(p.amount));}
 const days=[...new Set([...dayTotals.keys(),...dayPayouts.keys()])].sort();
 let levelC=startC-mllC,runningC=startC,endedC=startC;
 for(const d of days){
  runningC+=(dayTotals.get(d)??0)-(dayPayouts.get(d)??0);
  if(!dayEnded(d))continue;
  endedC=runningC;
  if(rules.mllType==='trailing_eod')levelC=Math.min(startC,Math.max(levelC,runningC-mllC));
 }
 if(payouts.length)levelC=startC;
 const paidC=payouts.reduce((n,p)=>n+cents(p.amount),0);
 const realizedC=startC+closed.reduce((n,t)=>n+cents(t.pnl),0)-paidC;
 const openC=cents(openPnl(books,false)),worstC=cents(openPnl(books,true));
 const todayRealizedC=dayTotals.get(today)??0,todayC=todayRealizedC+openC,todayWorstC=todayRealizedC+worstC;
 const dllC=options?.dailyLossLimit&&size.dailyLossLimit!=null?cents(size.dailyLossLimit):null;
 // Scaling Plan tier from the last finished day's balance.
 const tiers=[...size.xfa.scaling].sort((a,b)=>a.from-b.from);
 const tier=tiers.filter(t=>cents(t.from)<=Math.max(0,endedC-startC)).at(-1)??tiers[0];
 // Payout window: finished trading days after the last payout's day.
 const last=payouts.at(-1),after=d=>!last||d>payoutDay(last);
 const windowDays=[...dayTotals.keys()].filter(d=>after(d)&&dayEnded(d));
 const netSinceC=windowDays.reduce((n,d)=>n+dayTotals.get(d),0);
 const path=prop.payoutPath==='consistency'?'consistency':'standard';
 let progress,ready;
 if(path==='standard'){
  const winning=windowDays.filter(d=>dayTotals.get(d)>=cents(x.standard.minDayProfit)).length;
  progress={winningDays:winning,needed:x.standard.winningDays,minDayProfit:x.standard.minDayProfit};
  ready=winning>=x.standard.winningDays;
 }else{
  const best=Math.max(0,...windowDays.map(d=>dayTotals.get(d)));
  const percent=netSinceC>0?best*100/netSinceC:null;
  progress={tradingDays:windowDays.length,needed:x.consistency.tradingDays,bestDayPercent:percent==null?null:Math.round(percent*10)/10,maxPercent:x.consistency.bestDayPercent};
  ready=windowDays.length>=x.consistency.tradingDays&&percent!=null&&percent<=x.consistency.bestDayPercent;
 }
 const balanceC=realizedC-startC;
 const capC=cents(size.xfa.payoutCaps[path+(dllC!=null?'WithDll':'')]);
 const maxC=Math.max(0,Math.min(capC,Math.floor(balanceC*x.payoutPercent/100)));
 const flat=!books.some(b=>b.position);
 // Inactivity: days played since the last trade, across the account's
 // months in playing order (months are drawn out of calendar order).
 const inactiveDays=x.inactivityDays==null?null:daysSinceLastTrade(prop,history,trades,time);
 const inactive=inactiveDays!=null&&inactiveDays>x.inactivityDays&&!books.some(b=>b.position);
 const payoutReason=!ready?null:payouts.length&&netSinceC<=0?'No profit since the last payout.':maxC<cents(x.payoutMinimum)?'The most you can take is below the $'+x.payoutMinimum+' minimum.':!flat?'Close open positions to request a payout.':null;
 return {
  stage:'xfa',closed:inactive||prop.status==='closed',closedForInactivity:inactive&&prop.status!=='closed',inactiveDays,inactivityLimit:x.inactivityDays??null,startingBalance:0,balance:dollars(balanceC),equity:dollars(balanceC+openC),worstEquity:dollars(balanceC+worstC),
  mllLevel:dollars(levelC-startC),mllDistance:dollars(realizedC+openC-levelC),breached:realizedC+worstC<=levelC,
  today,todayPnl:dollars(todayC),
  dailyLossLimit:dllC==null?null:dollars(dllC),dailyLossReached:dllC!=null&&todayWorstC<=-dllC,
  passed:false,maxContracts:tier.minis,microsPerMini:rules.microsPerMini,
  contractsUsed:dollars(cents(contractUse(rules,books)/rules.microsPerMini)),
  entriesAllowed:entriesAllowed(rules,time-1),
  payout:{path,progress,ready,eligible:ready&&!payoutReason,reason:payoutReason,max:dollars(maxC),minimum:x.payoutMinimum,split:x.profitSplit,paid:dollars(paidC),count:payouts.length},
 };
}
// Calendar days of replay since the last closed trade (Topstep closes an XFA
// after more than 30 days without trading). Spans are
// the account's played months: prop.periods (earlier months, whole) and the
// current month from prop.currentStart to the replay clock.
const DAY=86400000;
const daysBetween=(fromKey,toKey)=>Math.round((Date.parse(toKey+'T12:00:00Z')-Date.parse(fromKey+'T12:00:00Z'))/DAY)+1;
const nextDay=key=>new Date(Date.parse(key+'T12:00:00Z')+DAY).toISOString().slice(0,10);
function daysSinceLastTrade(prop,history,trades,time){
 const spans=[...(prop.periods??[]).map(p=>({start:Date.parse(p.startTime)/1000,end:Date.parse(p.endTime)/1000})),{start:Date.parse(prop.currentStart??new Date((time-1)*1000).toISOString())/1000,end:time}];
 const last=[...history,...trades].at(-1);
 let index=0,fromKey=replayTradingDay(spans[0].start);
 if(last){
  const at=Number.isSafeInteger(last.revealedAt)?last.revealedAt:last.exitTime;
  index=trades.length?spans.length-1:Math.max(0,spans.map((s,i)=>at>=s.start&&at<=s.end?i:-1).reduce((a,b)=>Math.max(a,b),-1));
  fromKey=nextDay(tradeDay(last));
 }
 let total=0;
 for(let i=index;i<spans.length;i++){
  const startKey=i===index?fromKey:replayTradingDay(spans[i].start),endKey=replayTradingDay(spans[i].end-1);
  if(startKey<=endKey)total+=daysBetween(startKey,endKey);
 }
 return total;
}
// Status for whichever stage the prop account is in.
function propRulesStatus(prop,history,trades,books,time){
 return prop.stage==='xfa'?xfaStatus(prop,history,trades,books,time):combineStatus(prop,history,trades,books,time);
}
// Consistency: no single day may exceed the given share of the Profit
// Target; a bigger best day raises the target to best day / share.
function effectiveTargetCents(rules,size,bestDayCents){
 const base=cents(size.profitTarget);
 if(rules.consistencyPercent==null||bestDayCents<=0)return base;
 return Math.max(base,Math.ceil(bestDayCents*100/rules.consistencyPercent));
}
// The first closed trade after which the realized balance was at or below
// the MLL level in force, or -1. Used by the server: a Combine or XFA whose
// saved trades show such a breach must carry its failure. XFA payouts lower
// the balance when paid and move the MLL to the starting balance for good.
function firstRealizedBreach(prop,closed){
 const {rules,size}=prop,startC=cents(size.startingBalance),mllC=cents(size.maxLossLimit);
 const payouts=[...(prop.payouts??[])].sort((a,b)=>a.clock-b.clock);
 let levelC=startC-mllC,balanceC=startC,day=null,paid=0;
 for(const [i,t] of closed.entries()){
  const at=Number.isSafeInteger(t.revealedAt)?t.revealedAt:t.exitTime;
  while(paid<payouts.length&&payouts[paid].clock<=at){balanceC-=cents(payouts[paid].amount);levelC=startC;paid++;}
  const d=tradeDay(t);
  if(day!=null&&d!==day&&rules.mllType==='trailing_eod')levelC=Math.min(startC,Math.max(levelC,balanceC-mllC));
  day=d;balanceC+=cents(t.pnl);
  if(balanceC<=levelC)return i;
 }
 return -1;
}
// Why a new or larger position is refused now, or null when allowed.
function entryBlock(prop,status,books,instrument,quantity){
 if(status.passed)return 'This Combine is passed. Start the XFA from the journey.';
 if(status.closed)return status.closedForInactivity?'This XFA is closed for inactivity.':'This XFA is closed.';
 if(status.dailyLossReached)return 'Daily Loss Limit reached. Trading resumes next trading day.';
 if(!status.entriesAllowed)return 'No new positions after '+prop.rules.lastEntryTime+' Central until the market reopens.';
 const units=contractUse(prop.rules,books)+contractUnits(prop.rules,instrument,quantity);
 const max=status.maxContracts??prop.size.maxMinis;
 if(units>max*prop.rules.microsPerMini)return 'Max '+max+' contracts ('+max*prop.rules.microsPerMini+' micros) for this account'+(prop.stage==='xfa'?' today, from the Scaling Plan.':'.');
 return null;
}
module.exports={daysSinceLastTrade,propRulesStatus,xfaStatus,firstRealizedBreach,MLL_EXIT,DLL_EXIT,CLOSE_EXIT,PROP_EXITS,chicagoMinutes,entriesAllowed,mustFlatten,contractUnits,contractUse,combineStatus,effectiveTargetCents,entryBlock,tradeDay};
