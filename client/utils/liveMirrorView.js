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
