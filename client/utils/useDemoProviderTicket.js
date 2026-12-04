const React=require('react');
const {useState,useRef,useEffect}=React;
const {liveMarketSpec}=require('./liveMarketCatalogue');
const {snapReplayPrice,replayOrderMenu,calculateTradePnl,replayBreakevenPrice}=require('./backtestingReplay');
function useDemoProviderTicket({enabled,state,focused,marketSeries,markets,selection}){
 const [orderType,setType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1),[quantityPresets,setPresets]=useState([1,2,3,5,10]),[editingPresets,setEditingPresets]=useState(false),[presetDraft,setPresetDraft]=useState([]),[error,setError]=useState('');
 const ref=useRef(null);ref.current={enabled,state,focused,marketSeries,markets,selection};
 const accountId='RR-DEMO-PRACTICE';
 function context(key){
  const v=ref.current,m=v.markets.find(m=>m.key===key),series=m&&v.marketSeries[m.displaySymbol],snapshot=v.state.snapshot;
  const raw=snapshot?.accountId===accountId?snapshot.positions.find(p=>p.contractId===key):null;
  const order=snapshot?.accountId===accountId?snapshot.orders.find(o=>o.contractId===key&&!o.demoProtection):null;
  const position=raw?{id:raw.id,direction:raw.side==='Long'?'long':'short',quantity:raw.size,entryPrice:raw.averagePrice,stopPrice:raw.demoProtection?.stopLoss,targetPrice:raw.demoProtection?.takeProfit}:null;
  const pendingOrder=order?{id:order.id,type:order.type===2?'market':order.type===4?'stop_market':'limit',direction:order.side==='Buy'?'long':'short',quantity:order.size,triggerPrice:order.stopPrice??order.limitPrice}:null;
  const spec=liveMarketSpec(series?.contract),price=series?.price??0;
  const ready=v.enabled&&v.state.selected===accountId&&snapshot?.accountId===accountId&&v.state.stream==='connected'&&v.state.sync==='current'&&!v.state.loading&&series?.status==='Connected'&&!raw?.pausedReason;
  return {position,pendingOrder,spec,price,ready};
 }
 function send(key,action){
  if(!context(key).ready){setError('Demo account or market is synchronizing. Retry.');return;}
  const result=ref.current.selection.mutate(accountId,key,action);
  setError(result.error??'');
 }
 const key=focused?.key,c=context(key);
 useEffect(()=>{setType('market');setOrderPrice('');setError('');},[key,state.selected,enabled]);
 const rawId=(id,kind)=>{const prefix='provider:'+accountId+':'+kind+':';return typeof id==='string'&&id.startsWith(prefix)?id.slice(prefix.length):null;};
 const place=(key,draft)=>send(key,{kind:'place',draft});
 const close=(key,id)=>send(key,{kind:'close',id});
 const levels=(key,id,changes)=>send(key,{kind:'levels',id,changes});
 const chartMenuItems=(contextMenu,key)=>{
  const v=context(key);if(!v.ready)return [];
  const price=snapReplayPrice(contextMenu.price,v.spec),p=v.position,o=v.pendingOrder,items=[];
  if(p&&Number.isFinite(price)&&price!==v.price){
   const stop=p.direction==='long'?price<v.price:price>v.price;
   items.push({label:'Set / move '+(stop?'Stop loss':'Take profit'),onSelect:()=>levels(key,p.id,{[stop?'stopPrice':'targetPrice']:price})});
   if(!o)items.push({label:'Close position at market',onSelect:()=>close(key,p.id)});
  }
  if(o)items.push({label:'Cancel pending order',onSelect:()=>send(key,{kind:'cancel',id:o.id})});
  else items.push(...replayOrderMenu(price,v.price,quantityPresets,quantity,n=>n.toFixed(v.spec.decimals),draft=>place(key,draft),{position:p,spec:v.spec}));
  return items;
 };
 const ticket={marketLabel:focused?.label,stableMarketPending:true,orderType,orderPrice,spec:c.spec,position:c.position,pendingOrder:c.pendingOrder,quantity,quantityPresets,editingPresets,presetDraft,currentPrice:c.price,historicalLoading:!c.ready,unrealizedPnl:calculateTradePnl(c.position,c.price,c.spec.pointValue),realizedOpenPnl:0,error,changeOrderType:type=>{setType(type);setOrderPrice(c.price||'');setError('');},setOrderPrice,setError,resetOrderPrice:()=>setOrderPrice(c.price||''),adjustQuantity:delta=>setQuantity(q=>Math.min(100,Math.max(1,q+delta))),setQuantity,setPresetDraft,setEditingPresets,savePresets:()=>{const p=presetDraft.map(Number);if(p.length!==5||p.some(q=>!Number.isInteger(q)||q<1||q>100)){setError('Presets must be whole numbers from 1 to 100.');return;}setPresets(p);setQuantity(p[0]);setEditingPresets(false);},openPosition:direction=>place(key,{direction,type:orderType,quantity,price:orderPrice}),cancelPendingOrder:id=>send(key,{kind:'cancel',id}),closeFromChart:id=>close(key,id),moveToBreakeven:()=>{if(c.position)levels(key,c.position.id,{stopPrice:replayBreakevenPrice(c.position,c.spec)});},blocked:()=>!c.ready,closeDisabled:!c.ready||!!c.pendingOrder};
 return {ticket,chartMenuItems,modifyOrder:({orderId,newPrice},key)=>send(key,{kind:'move',id:rawId(orderId,'order'),price:newPrice}),cancelOrder:({orderId},key)=>send(key,{kind:'cancel',id:rawId(orderId,'order')}),modifyPosition:({positionId,stopLoss,takeProfit},key)=>levels(key,rawId(positionId,'position'),{stopPrice:stopLoss,targetPrice:takeProfit}),closePosition:({positionId},key)=>close(key,rawId(positionId,'position'))};
}
module.exports=useDemoProviderTicket;
