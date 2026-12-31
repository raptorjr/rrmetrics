const {regularSessionTiming}=require('./liveTradingCalendar');
const {formatDateTimeEST}=require('./dateUtils');
// Display-only schedule descriptors. Providers can supply a different
// trading-hours adapter without adding broker-specific UI or execution rules.
function topstepTradingHours(schedule){
 if(!schedule)return null;
 return {name:'Topstep',open:schedule.tradingOpen,nextAt:schedule.tradingNextAt,flattening:schedule.label==='Topstep flattening window'};
}
function remaining(at,next){
 const minutes=Math.max(1,Math.ceil((next-at)/60000)),hours=Math.floor(minutes/60),rest=minutes%60;
 return hours?hours+'h'+(rest?' '+rest+'m':''):rest+'m';
}
function sessionIndicators(schedule,provider,at){
 if(!schedule||!Number.isFinite(at)||!Number.isFinite(schedule.exchangeNextAt)||schedule.exchangeNextAt<=at)return [];
 const item=(kind,state,label,nextAt)=>({kind,state,label,nextAt,countdown:remaining(at,nextAt)});
 const exchange=item('exchange',schedule.marketOpen?'open':'closed',schedule.marketOpen?'Market open · scheduled close':'Market closed · scheduled open',schedule.exchangeNextAt);
 const rows=[exchange];
 // Suppress duplicate information only when the states AND their next
 // boundaries match. The differing cutoff appears even while both are open.
 if(provider&&typeof provider.open==='boolean'&&Number.isFinite(provider.nextAt)&&provider.nextAt>at&&(provider.flattening||provider.open!==schedule.marketOpen||provider.nextAt!==schedule.exchangeNextAt)){
  rows.push(item('provider',provider.flattening?'warning':provider.open?'open':'closed',provider.name+(provider.flattening?' flattening window · scheduled cutoff':provider.open?' trading open · scheduled cutoff':' trading closed · scheduled resume'),provider.nextAt));
 }
 return rows;
}
function liveSessionIndicators(market,at,providerHours){
 const schedule=regularSessionTiming(market?.instrument,at);
 return sessionIndicators(schedule,typeof providerHours==='function'&&schedule?providerHours(schedule,market,at):null,at);
}
// Hidden dates (blind practice): only how long is left.
function sessionIndicatorDetails(row,hideDates=false){return row.label+' '+(hideDates?'':formatDateTimeEST(row.nextAt)+' · ')+'in '+row.countdown+' (regular schedule)';}
module.exports={topstepTradingHours,sessionIndicators,liveSessionIndicators,sessionIndicatorDetails};
