const {replayTradingDay,executionTradingDay,executionInterval,buildMarketReplayStatistics}=require('./replayDailyStats');
const RULES=[
 ['dailyLoss','Daily loss'],['dailyProfit','Daily profit target'],['trades','Closed trades'],['wins','Winning trades'],['losses','Losing trades'],['streak','Consecutive losses']
];
const profileKey=p=>p.id+':'+p.version;
const increasesExposure=(position,direction)=>!position||position.direction===direction;
function marketRiskMetrics(session,closed,books,day,legacyInstrument=null){
 const stats=buildMarketReplayStatistics([],closed,books,false,legacyInstrument).day(day);
 let streak=0;
 for(const trade of closed){if(executionTradingDay(trade.exitTime,executionInterval(trade,books))===day)streak=trade.pnl<0?streak+1:0;}
 const cash=session.startingBalance+closed.reduce((n,t)=>n+t.pnl,0) +books.reduce((sum,b)=>sum+(b.position?.realizedPnl??0),0);
 const realized=stats.realizedPnl;
 const baseline=realized==null?null:Math.max(0,cash-realized);
 return {baseline,dailyLoss:realized==null?null:Math.max(0,-realized),dailyProfit:realized==null?null:Math.max(0,realized),trades:stats.total,wins:stats.wins,losses:stats.losses,streak};
}
function riskMetrics(session,closed,position,instrument,day){
 return marketRiskMetrics(session,closed,position?[{position,instrument}]:[],day,instrument);
}
function riskRows(profile,metrics,events,day){
 if(!profile||!day)return [];
 const key=profileKey(profile);
 return RULES.flatMap(([id,label])=>{
  const rule=profile.rules[id];if(rule.mode==='off')return [];
  const limit=rule.unit==='percent'?(metrics.baseline==null?null:Math.max(.01,Math.round(metrics.baseline*rule.value)/100)):rule.value;
  const value=metrics[id],related=events.filter(e=>e.day===day&&e.profileKey===key&&e.rule===id);
  const triggered=related.some(e=>e.kind==='trigger'),overridden=related.some(e=>e.kind==='override');
  const reached=value!=null&&limit!=null&&(rule.unit==='count'?value>=limit:Math.round(value*100)>=Math.round(limit*100));
  return [{id,label,mode:rule.mode,unit:rule.unit,value,limit,reached,triggered,overridden,locked:rule.mode==='lock'&&!overridden&&(triggered||reached)}];
 });
}
function evaluateMarketRisk(profile,session,closed,books,time,events,legacyInstrument=null){
 const day=replayTradingDay(time);
 if(!day||!profile||!RULES.some(([id])=>profile.rules[id].mode!=='off'))return {rows:[],events,day};
 const metrics=marketRiskMetrics(session,closed,books,day,legacyInstrument);
 // Account triggers are not attributable to the selected chart. Keep a
 // position ID only when there is exactly one open position.
 const open=books.filter(b=>b.position);
 const position=open.length===1?open[0].position:null;
 let rows=riskRows(profile,metrics,events,day);
 const additions=rows.filter(r=>r.reached&&!r.triggered).map(r=>({kind:'trigger',profileKey:profileKey(profile),day,rule:r.id,time,tradeCount:closed.length,positionId:position?.id??null,value:r.value,limit:r.limit}));
 const next=additions.length?events.concat(additions):events;
 if(additions.length)rows=riskRows(profile,metrics,next,day);
 return {rows,events:next,day,tradeCount:closed.length,positionId:position?.id??null};
}
function evaluateRisk(profile,session,closed,position,instrument,time,events){
 return evaluateMarketRisk(profile,session,closed,position?[{position,instrument}]:[],time,events,instrument);
}
function overrideRisk(profile,result,time,reason=''){
 const additions=result.rows.filter(r=>r.locked&&r.triggered).map(r=>({kind:'override',profileKey:profileKey(profile),day:result.day,rule:r.id,time,tradeCount:result.tradeCount,positionId:result.positionId,reason:reason.trim().slice(0,500)}));
 return result.events.concat(additions);
}
// Only newly recorded triggers notify, not repeated evaluation or restoration.
function riskNotice(profile,previousEvents,result,existing=null){
 const items=result.events.slice(previousEvents.length).filter(e=>e.kind==='trigger').map(e=>{
  const rule=profile.rules[e.rule];return {...e,mode:rule.mode,unit:rule.unit};
 });
 if(!items.length)return existing;
 return {pause:!!existing?.pause||profile.pauseOnRisk!==false,items:[...(existing?.items??[]),...items]};
}
module.exports={riskNotice,RULES,profileKey,increasesExposure,riskMetrics,marketRiskMetrics,riskRows,evaluateRisk,evaluateMarketRisk,overrideRisk};
