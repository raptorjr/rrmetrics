// A projected analytics row is not a replay trade. Resolve it back to its
// owner-scoped saved session and original ID, never by price or date.
function calendarReviewIdentity(trade){
 if(!['practice','backtesting'].includes(trade?.domain)||typeof trade.replaySessionId!=='string'||!trade.replaySessionId)return null;
 const prefix='replay::'+trade.replaySessionId+'::';
 const id=typeof trade.replayTradeId==='string'?trade.replayTradeId:typeof trade._id==='string'&&trade._id.startsWith(prefix)?trade._id.slice(prefix.length):null;
 if(!id||trade._id!==prefix+id)return null;
 return {sessionId:trade.replaySessionId,tradeId:id};
}
function calendarReviewGroups(trades){
 const groups=new Map();
 for(const trade of trades){
  const ref=calendarReviewIdentity(trade);if(!ref)continue;
  if(!groups.has(ref.sessionId))groups.set(ref.sessionId,new Set());
  groups.get(ref.sessionId).add(ref.tradeId);
 }
 return [...groups].map(([sessionId,ids])=>({sessionId,tradeIds:[...ids]}));
}
function calendarReviewSelection(projected,dayTrades,session){
 const ref=calendarReviewIdentity(projected);
 if(!ref||session?.id!==ref.sessionId)return null;
 const group=calendarReviewGroups(dayTrades).find(g=>g.sessionId===session.id);
 const byId=new Map((session.trades??[]).map(t=>[t.id,t]));
 const trade=byId.get(ref.tradeId);
 if(!trade||!group?.tradeIds.includes(trade.id))return null;
 return {trade,queue:group.tradeIds.map(id=>byId.get(id)).filter(Boolean)};
}
module.exports={calendarReviewIdentity,calendarReviewGroups,calendarReviewSelection};
