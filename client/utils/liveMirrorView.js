const {asWorkingOrder}=require('./joinOrders');
// Read model only: all rows stay scoped to the provider/account. Provider
// history replaces each rolling window; never append/import a second trade.
function mergeMirrorSnapshot(previous,next){
 const allowed=new Set(next.accounts.filter(a=>a.monitored!==false).map(a=>a.id));
 const histories=(previous?.histories||[]).filter(h=>allowed.has(h.accountId));
 for(const incoming of [...(Array.isArray(next.histories)?next.histories:[]),next.history])if(incoming&&allowed.has(incoming.accountId)){
  const i=histories.findIndex(h=>h.accountId===incoming.accountId);
  if(i>=0)histories[i]=incoming;else histories.push(incoming);
 }
 const knownMarkets=Object.fromEntries(next.accounts.filter(a=>allowed.has(a.id)).map(a=>{
  const current=next.snapshots?.find(s=>s.accountId===a.id),history=histories.find(h=>h.accountId===a.id);
  const recent=[...(current?.positions??[]),...(current?.orders??[]),...(history?.trades??[])].map(r=>r.contractId).filter(id=>typeof id==='string'&&id&&id.length<=128);
  return [String(a.id),[...new Set([...recent,...(previous?.knownMarkets?.[String(a.id)]??[])])].slice(0,200)];
 }));
 return {...next,histories,knownMarkets};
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
 const orders=rows.flatMap(r=>r.available?r.current.orders.map(order=>({...asWorkingOrder(order),account:r.account,key:r.account.id+':'+order.id})):[]);
 const trades=rows.flatMap(r=>r.history&&!r.history.error&&Array.isArray(r.history.trades)?r.history.trades.map(trade=>({...trade,account:r.account,key:r.account.id+':'+trade.id})):[]).sort((a,b)=>Date.parse(b.creationTimestamp)-Date.parse(a.creationTimestamp)||b.id-a.id);
 const marketIds=rows.flatMap(r=>snapshot?.knownMarkets?.[String(r.account.id)]??[]);
 return {rows,positions,orders,trades,complete,marketIds};
}
module.exports={mergeMirrorSnapshot,mirrorView};

const {marketSymbol}=require('./marketSymbols');
const rootMarket=id=>typeof id==='string'?(marketSymbol(/^CON\.[^.]+\.[^.]+\.([A-Z0-9]+)\.[A-Z]\d{1,4}$/.exec(id)?.[1])??null):null;
const orderTypeName=v=>({1:'Limit',2:'Market',3:'Stop limit',4:'Stop',5:'Trailing stop',6:'Join bid',7:'Join ask'}[v]??('Type '+v));
const {formatMarketPrice:formatPrice,marketDecimals}=require('./marketPriceFormat');
function mirrorMarkets(view){
 const ids=[...new Set([...(view.marketIds??[]),...[...view.positions,...view.orders,...view.trades].map(r=>r.contractId)].filter(id=>typeof id==='string'&&id))];
 return ids.sort().map(id=>({id,label:rootMarket(id)?rootMarket(id)+' · '+id.split('.').at(-1):id,root:rootMarket(id)}));
}
// An instrument-only option is a UI preference, not a provider contract.
const {LIVE_SYMBOLS}=require('./liveMarketCatalogue');
function mirrorMarketOptions(view){
 const actual=mirrorMarkets(view);
 return [...actual,...LIVE_SYMBOLS.filter(root=>!actual.some(m=>m.root===root)).map(root=>({id:'root:'+root,label:root,root,placeholder:true}))];
}
function selectMirrorMarket(view,choice){
 const options=mirrorMarketOptions(view);
 const exact=options.find(m=>m.id===choice);
 if(exact)return exact;
 const root=typeof choice==='string'&&choice.startsWith('root:')?choice.slice(5):null;
 if(root){const candidates=options.filter(m=>m.root===root&&!m.placeholder);if(candidates.length)return candidates.find(m=>view.positions.some(p=>p.contractId===m.id)||view.orders.some(o=>o.contractId===m.id))??candidates[0];}
 return options.find(m=>view.positions.some(p=>p.contractId===m.id)||view.orders.some(o=>o.contractId===m.id))??options.find(m=>m.root==='MNQ')??options[0]??null;
}
// Presentation only: classify a full-size opposite-side stop/limit as a
// likely exit, never assert broker linkage or reduce-only semantics.
function positionExitRole(order,positions){
 const p=positions.length===1?positions[0]:null;
 if(!p||![1,6].includes(order.status)||order.fillVolume>0||order.size!==p.size||!['Buy','Sell'].includes(order.side)||order.side===(p.side==='Long'?'Buy':'Sell'))return null;
 if(order.type===4)return 'SL';
 if(order.type===1&&Number.isFinite(order.limitPrice)&&Number.isFinite(p.averagePrice)&&(p.side==='Long'?order.limitPrice>p.averagePrice:order.limitPrice<p.averagePrice))return 'TP';
 return null;
}
function mirrorMarketRows(view,market,decimals=marketDecimals(market)){
 const rows=market?view.positions.filter(p=>p.contractId===market):[];
 const orders=market?view.orders.filter(o=>o.contractId===market):[];
 return {
  positions:rows.map(p=>({id:p.key,providerId:p.id,marketKey:p.contractId,label:mirrorMarkets({positions:[p],orders:[],trades:[]})[0]?.label??p.contractId,direction:p.side==='Long'?'long':'short',quantity:p.size,entryPrice:p.averagePrice,decimals,unrealizedPnl:null,closeDisabled:true,stale:true})),
  orders:orders.map(o=>({id:o.key,providerId:o.id,providerType:o.type,providerStatus:o.status,exitRole:positionExitRole(o,rows),parentOrderId:o.parentOrderId??null,rawPrice:o.type===1?o.limitPrice:o.type===4?o.stopPrice:null,trailDistance:o.type===5?o.trailPrice??null:undefined,linkedOrderId:o.linkedOrderId??null,marketKey:o.contractId,label:mirrorMarkets({positions:[],orders:[o],trades:[]})[0]?.label??o.contractId,direction:o.side==='Buy'?'long':'short',quantity:o.size,typeLabel:(o.status===8?'Suspended ':o.status===7?'Cancelling ':'')+(o.parentOrderId&&o.type===4?'Bracket stop':o.parentOrderId&&o.type===5?'Bracket trailing stop':o.parentOrderId&&o.type===1?'Bracket target':orderTypeName(o.type)),priceLabel:[o.limitPrice!=null?'L '+formatPrice(o.limitPrice,decimals):'',o.stopPrice!=null?'S '+formatPrice(o.stopPrice,decimals):'',o.type===5&&o.trailPrice!=null?'Trail distance '+formatPrice(o.trailPrice,decimals):''].filter(Boolean).join(' · ')||'—',fillVolume:o.fillVolume,cancelDisabled:true})),
 };
}
module.exports={mergeMirrorSnapshot,mirrorView,mirrorMarkets,mirrorMarketOptions,selectMirrorMarket,mirrorMarketRows};
