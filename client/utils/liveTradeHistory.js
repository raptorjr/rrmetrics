// Present the server's canonical reconstruction without changing journal data.
const {marketSymbol}=require('./marketSymbols');
const {marketDecimals}=require('./marketPriceFormat');
function friendlyContract(id,markets=[]){
 const name=markets.find(m=>m.key===id)?.displaySymbol;
 if(name)return name;
 const m=/^CON\.[^.]+\.[^.]+\.([A-Z0-9]+)\.([FGHJKMNQUVXZ]\d{1,4})$/i.exec(id??'');
 return m?marketSymbol(m[1].toUpperCase())+m[2]:id??'—';
}
function liveHistoryRows(history,markets=[]){
 const legs=history?.trades??[],byId=new Map(legs.map(t=>[t.id,t]));
 const grouped=history?.grouped,used=new Set();
 const summaries=new Map((history?.reviewSummaries??[]).map(s=>[s.positionKey,s]));
 const trades=(grouped?.positions??[]).flatMap(p=>{
  const fills=p.tradeIds.map(id=>byId.get(id));
  if(fills.some(t=>!t||t.accountId!==p.accountId||t.contractId!==p.contractId))return [];
  for(const t of fills)used.add(t.id);
  return [{id:p.positionKey,reviewSummary:summaries.get(p.positionKey)??null,marketKey:p.contractId,instrument:friendlyContract(p.contractId,markets),decimals:marketDecimals(p.contractId,markets.find(m=>m.key===p.contractId)?.contract),direction:p.direction===1?'long':'short',entryTime:Date.parse(p.enterTime)/1000,exitTime:Date.parse(p.exitTime)/1000,entryPrice:p.enterPrice,exitPrice:p.exitPrice,quantity:Math.abs(p.quantity),pnl:p.netPL,grossPL:p.grossPL,fees:p.fees,commissions:p.commissions,fills:fills.map(t=>({time:Date.parse(t.creationTimestamp)/1000,kind:t.profitAndLoss===null?'entry':'exit',direction:t.side===0?'long':'short',quantity:t.size,price:t.price,raw:t}))}];
 });
 return {trades,ungrouped:legs.filter(t=>!used.has(t.id)),incomplete:!!grouped?.incomplete};
}
module.exports={friendlyContract,liveHistoryRows};
