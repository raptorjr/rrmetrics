// Read model only: all rows stay scoped to the provider/account. Provider
// history replaces each rolling window; never append/import a second trade.
function mergeMirrorSnapshot(previous,next){
 const allowed=new Set(next.accounts.filter(a=>a.monitored!==false).map(a=>a.id));
 const histories=(previous?.histories||[]).filter(h=>allowed.has(h.accountId));
 const incoming=next.history;
 if(incoming&&allowed.has(incoming.accountId)){
  const i=histories.findIndex(h=>h.accountId===incoming.accountId);
  if(i>=0)histories[i]=incoming;else histories.push(incoming);
 }
 return {...next,histories};
}
function mirrorView(snapshot,selected=''){
 const accounts=(snapshot?.accounts||[]).filter(a=>a.monitored!==false&&(!selected||String(a.id)===selected));
 const rows=accounts.map(account=>{
  const current=snapshot?.snapshots?.find(s=>s.accountId===account.id);
  const history=snapshot?.histories?.find(h=>h.accountId===account.id);
  const available=!!current&&!current.error&&Array.isArray(current.positions)&&Array.isArray(current.orders);
  return {account,current,history,available};
 });
 const complete=rows.every(r=>r.available);
 const positions=rows.flatMap(r=>r.available?r.current.positions.map(position=>({...position,account:r.account,key:r.account.id+':'+position.id})):[]);
 const orders=rows.flatMap(r=>r.available?r.current.orders.map(order=>({...order,account:r.account,key:r.account.id+':'+order.id})):[]);
 const trades=rows.flatMap(r=>r.history&&!r.history.error&&Array.isArray(r.history.trades)?r.history.trades.map(trade=>({...trade,account:r.account,key:r.account.id+':'+trade.id})):[]).sort((a,b)=>Date.parse(b.creationTimestamp)-Date.parse(a.creationTimestamp)||b.id-a.id);
 return {rows,positions,orders,trades,complete};
}
module.exports={mergeMirrorSnapshot,mirrorView};

const rootMarket=id=>typeof id==='string'?(/^CON\.[^.]+\.[^.]+\.([A-Z0-9]+)\.[A-Z]\d{1,4}$/.exec(id)?.[1]??null):null;
const orderTypeName=v=>({1:'Limit',2:'Market',3:'Stop limit',4:'Stop',5:'Trailing stop',6:'Join bid',7:'Join ask'}[v]??('Type '+v));
const formatPrice=v=>Number.isFinite(v)?v.toLocaleString(undefined,{maximumFractionDigits:8}):null;
function mirrorMarkets(view){
 const ids=[...new Set([...view.positions,...view.orders,...view.trades].map(r=>r.contractId).filter(id=>typeof id==='string'&&id))];
 return ids.sort().map(id=>({id,label:rootMarket(id)?rootMarket(id)+' · '+id.split('.').at(-1):id,root:rootMarket(id)}));
}
function mirrorMarketRows(view,market){
 const rows=market?view.positions.filter(p=>p.contractId===market):[];
 const orders=market?view.orders.filter(o=>o.contractId===market):[];
 return {
  positions:rows.map(p=>({id:p.key,marketKey:p.contractId,label:mirrorMarkets({positions:[p],orders:[],trades:[]})[0]?.label??p.contractId,direction:p.side==='Long'?'long':'short',quantity:p.size,entryPrice:p.averagePrice,unrealizedPnl:null,closeDisabled:true,stale:true})),
  orders:orders.map(o=>({id:o.key,marketKey:o.contractId,label:mirrorMarkets({positions:[],orders:[o],trades:[]})[0]?.label??o.contractId,direction:o.side==='Buy'?'long':'short',quantity:o.size,typeLabel:orderTypeName(o.type),priceLabel:[o.limitPrice!=null?'L '+formatPrice(o.limitPrice):'',o.stopPrice!=null?'S '+formatPrice(o.stopPrice):'',o.trailPrice!=null?'Trail '+formatPrice(o.trailPrice):''].filter(Boolean).join(' · ')||'—',fillVolume:o.fillVolume,cancelDisabled:true})),
 };
}
module.exports={mergeMirrorSnapshot,mirrorView,mirrorMarkets,mirrorMarketRows};
