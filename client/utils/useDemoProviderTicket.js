const React=require('react');
const {useState,useRef,useEffect}=React;
const {liveMarketSpec}=require('./liveMarketCatalogue');
const {snapReplayPrice,replayOrderMenu,calculateTradePnl,replayBreakevenPrice,canMoveToBreakeven,seedReplayOrderPrice}=require('./backtestingReplay');
const {validateQueuedOrderCapacity}=require('./replayOrderQueue');
const {orderDraftFacts,changeFacts}=require('./replayActionTrace');
const {MARKET_DRAFT,afterTicketSubmission}=require('./orderTicketDraft');
const {evaluateChecklist}=require('../../server/src/shared/strategy-checklist');
const {increasesExposure}=require('./personalRisk');
const {useConfirm}=require('../components/shared/AppModal');
function useDemoProviderTicket({enabled,state,focused,marketSeries,markets,selection,trace,generation}){
 const [orderType,setType]=useState('market'),[orderPrice,setOrderPrice]=useState(''),[quantity,setQuantity]=useState(1),[quantityPresets,setPresets]=useState([1,2,3,5,10]),[editingPresets,setEditingPresets]=useState(false),[presetDraft,setPresetDraft]=useState([]),[error,setError]=useState('');
 const askConfirm=useConfirm(),confirming=useRef(false);
 const ref=useRef(null),previousTicket=useRef(MARKET_DRAFT);ref.current={enabled,state,focused,marketSeries,markets,selection,trace,generation};
 const accountId='RR-DEMO-PRACTICE';
 function context(key){
  const v=ref.current,m=v.markets.find(m=>m.key===key),series=m&&v.marketSeries[m.displaySymbol],snapshot=v.state.snapshot;
  const raw=snapshot?.accountId===accountId?snapshot.positions.find(p=>p.contractId===key):null;
  const rawOrders=snapshot?.accountId===accountId?snapshot.orders.filter(o=>o.contractId===key&&!o.demoProtection):[];
  const position=raw?{id:raw.id,direction:raw.side==='Long'?'long':'short',quantity:raw.size,entryPrice:raw.averagePrice,stopPrice:raw.demoProtection?.stopLoss,targetPrice:raw.demoProtection?.takeProfit,realizedPnl:raw.realizedPnl,fills:raw.fills}:null;
  const orders=rawOrders.map(o=>({id:o.id,type:o.type===2?'market':o.type===4?'stop_market':'limit',direction:o.side==='Buy'?'long':'short',quantity:o.size,triggerPrice:o.stopPrice??o.limitPrice,intent:o.intent,positionId:o.positionId}));
  const pendingOrder=orders.find(o=>o.type==='market')??null;
  const spec=liveMarketSpec(series?.contract),price=series?.price??0,pausedReason=snapshot?.suspended?.[key]??'';
  const connected=v.enabled&&v.state.selected===accountId&&snapshot?.accountId===accountId&&v.state.stream==='connected'&&v.state.sync==='current'&&!v.state.loading;
  const fresh=series?.status==='Connected';
  return {position,orders,pendingOrder,spec,price,connected,fresh,pausedReason,ready:connected&&fresh&&!pausedReason,market:m};
 }
 function send(key,action){
  const c=context(key),v=ref.current;
  const details={contract:c.market?.instrument??null,kind:action.kind,id:action.id??null,draft:orderDraftFacts(action.draft),changes:changeFacts(action.changes),price:action.price??null};
  v.trace?.record('demo.intent',details);
  const allowed=action.kind==='cancel'?c.connected:action.kind==='resume'?c.connected&&c.fresh:c.ready;
  if(!allowed){const error='Demo account or market is unavailable. Retry after synchronization.';v.trace?.record('demo.intentRejected',{...details,error});setError(error);return false;}
  const result=v.selection.mutate(accountId,key,action);
  v.trace?.record(result.ok?'demo.intentAcknowledged':'demo.intentRejected',{...details,error:result.error??null});
  setError(result.error??'');return !!result.ok;
 }
 const key=focused?.key,c=context(key);
 useEffect(()=>{setType('market');setOrderPrice('');previousTicket.current=MARKET_DRAFT;setError('');},[key,state.selected,enabled]);
 const rawId=(id,kind)=>{const prefix='provider:'+accountId+':'+kind+':';return typeof id==='string'&&id.startsWith(prefix)?id.slice(prefix.length):null;};
 const policy=state.snapshot?.policy;
 function entryRestriction(v,draft){
  if(!increasesExposure(v.position,draft.direction))return '';
  const p=ref.current.state.snapshot?.policy;
  if(p?.risk.rows.some(r=>r.locked))return 'Personal risk lockout.';
  const strategy=p?.selection.strategy;
  if(strategy?.definition.enforcement==='lock'&&!p.armed&&!evaluateChecklist(strategy.definition,p.selection.answers).eligible)return 'Complete the strategy checklist or arm an override.';
  return '';
 }
 const place=async(key,draft)=>{
  if(confirming.current)return false;
  const v=context(key),current=ref.current,p=current.state.snapshot?.policy;
  const restriction=entryRestriction(v,draft);if(restriction){setError(restriction);return false;}
  const strategy=p?.selection.strategy;
  let confirmation;
  if(increasesExposure(v.position,draft.direction)&&strategy&&strategy.definition.enforcement!=='off'&&!evaluateChecklist(strategy.definition,p.selection.answers).eligible){
   confirming.current=true;
   try{
    const accepted=await askConfirm({title:strategy.definition.enforcement==='lock'?'Override strategy for this order?':'Strategy entry warning',message:'Your checklist requirements are not met. Continuing records the original answers and acknowledgement. Personal risk limits still apply.',confirmLabel:'Continue and submit'});
    if(!accepted)return false;
    const latest=context(key);
    if(ref.current.generation!==current.generation||ref.current.state.snapshot?.policy?.revision!==p.revision||latest.position?.id!==v.position?.id||latest.position?.quantity!==v.position?.quantity){setError('Order context changed. Review and submit again.');return false;}
    confirmation={revision:p.revision,positionId:v.position?.id??null,quantity:v.position?.quantity??0,acknowledged:true};
   }catch(e){setError(e.message||'Confirmation unavailable.');return false;}
   finally{confirming.current=false;}
  }
  return send(key,{kind:'place',draft,confirmation});
 };
 const policyAction=action=>{
  const v=ref.current;
  if(!v.enabled||v.state.stream!=='connected'||v.state.sync!=='current')throw Error('Demo account is not synchronized.');
  const result=v.selection.mutate(accountId,null,{kind:'policy',action});
  if(!result.ok)throw Error(result.error||'Policy action rejected.');
 };
 const safePolicyAction=action=>{try{policyAction(action);setError('');}catch(e){setError(e.message);}};
 const close=(key,id)=>send(key,{kind:'close',id});
 const levels=(key,id,changes)=>send(key,{kind:'levels',id,changes});
 const capacity=(v,draft)=>validateQueuedOrderCapacity({position:v.position,pendingOrders:v.orders},draft.direction,draft.type,draft.quantity);
 const chartMenuItems=(contextMenu,key)=>{
  const v=context(key);if(!v.ready)return [];
  const price=snapReplayPrice(contextMenu.price,v.spec),p=v.position,items=[];
  if(p&&Number.isFinite(price)&&price!==v.price){
   const stop=p.direction==='long'?price<v.price:price>v.price;
   items.push({label:'Set / move '+(stop?'Stop loss':'Take profit'),onSelect:()=>levels(key,p.id,{[stop?'stopPrice':'targetPrice']:price})});
   if(canMoveToBreakeven(p,v.price,v.spec))items.push({label:'Move stop to BE',onSelect:()=>levels(key,p.id,{stopPrice:replayBreakevenPrice(p,v.spec)})});
   if(!v.pendingOrder)items.push({label:'Close position at market',onSelect:()=>close(key,p.id)});
  }
  if(v.orders.length)items.push({label:'Cancel working order',onSelect:()=>{},submenu:v.orders.map(o=>({label:o.direction+' '+o.quantity+' '+o.type,onSelect:()=>send(key,{kind:'cancel',id:o.id})}))});
  if(!v.pendingOrder)items.push(...replayOrderMenu(price,v.price,quantityPresets,quantity,n=>n.toFixed(v.spec.decimals),draft=>place(key,draft),{position:p,spec:v.spec,allowDraft:draft=>!capacity(v,draft)&&!entryRestriction(v,draft)}));
  return items;
 };
 const ticket={marketLabel:focused?.label,stableMarketPending:true,compactPositions:true,orderType,orderPrice,spec:c.spec,position:c.position,pendingOrder:c.pendingOrder,quantity,quantityPresets,editingPresets,presetDraft,currentPrice:c.price,historicalLoading:!c.ready,unrealizedPnl:c.fresh?calculateTradePnl(c.position,c.price,c.spec.pointValue):0,realizedOpenPnl:c.position?.realizedPnl??0,error,
  suspension:c.pausedReason,canResume:c.connected&&c.fresh,resume:()=>send(key,{kind:'resume'}),
  changeOrderType:type=>{if(type===orderType)return;previousTicket.current={type:orderType,price:orderPrice};setType(type);setOrderPrice(seedReplayOrderPrice(type,c.price,c.spec));setError('');},setOrderPrice,setError,resetOrderPrice:()=>setOrderPrice(seedReplayOrderPrice(orderType,c.price,c.spec)),adjustQuantity:delta=>setQuantity(q=>Math.min(100,Math.max(1,q+delta))),setQuantity,setPresetDraft,setEditingPresets,savePresets:()=>{const p=presetDraft.map(Number);if(p.length!==5||p.some(q=>!Number.isInteger(q)||q<1||q>100)){setError('Presets must be whole numbers from 1 to 100.');return;}setPresets(p);setQuantity(p[0]);setEditingPresets(false);},
  openPosition:async direction=>{const generation=ref.current.generation;if(await place(key,{direction,type:orderType,quantity,price:orderPrice})&&ref.current.generation===generation&&ref.current.focused?.key===key){const restore=afterTicketSubmission({type:orderType,previous:previousTicket.current});if(restore){setType(restore.type);setOrderPrice(restore.price);previousTicket.current=MARKET_DRAFT;}}},cancelPendingOrder:id=>send(key,{kind:'cancel',id}),closeFromChart:id=>close(key,id),moveToBreakeven:()=>{if(c.position)levels(key,c.position.id,{stopPrice:replayBreakevenPrice(c.position,c.spec)});},blocked:()=>!c.ready,closeDisabled:!c.ready||!!c.pendingOrder,additionalDraftError:draft=>capacity(c,draft)||entryRestriction(c,draft)};
 const positions=[],orders=[];
 for(const m of markets){
  const v=context(m.key),p=v.position;
  if(p)positions.push({id:p.id,marketKey:m.key,label:m.label,direction:p.direction,quantity:p.quantity,unrealizedPnl:v.fresh?calculateTradePnl(p,v.price,v.spec.pointValue):null,stale:!v.fresh,closeDisabled:!v.ready||!!v.pendingOrder});
  for(const o of v.orders.filter(o=>o.type!=='market'))orders.push({...o,marketKey:m.key,label:m.label,decimals:v.spec.decimals,cancelDisabled:!v.connected});
 }
 return {ticket,positions,orders,policy,policyAction,safePolicyAction,chartMenuItems,close,cancel:(key,id)=>send(key,{kind:'cancel',id}),modifyOrder:({orderId,newPrice},key)=>send(key,{kind:'move',id:rawId(orderId,'order'),price:newPrice}),cancelOrder:({orderId},key)=>send(key,{kind:'cancel',id:rawId(orderId,'order')}),modifyPosition:({positionId,stopLoss,takeProfit},key)=>levels(key,rawId(positionId,'position'),{stopPrice:stopLoss,targetPrice:takeProfit}),closePosition:({positionId},key)=>close(key,rawId(positionId,'position'))};
}
module.exports=useDemoProviderTicket;
