// Host menu only. All actions still enter the existing guarded Practice ticket.
const {replayOrderMenu,snapReplayPrice,validateReplayOrderDraft}=require('./backtestingReplay');
const {protectedMarketAction}=require('./practiceProtectedControls');
const {nativeEntryAction,coordinatedNativeDraft,coordinatedNativeRequest}=require('./practiceNormalNativeEntry');
const {bracketDraftKind}=require('./practiceBracketTrading');
const {formatMarketPrice}=require('./marketPriceFormat');

const manageableOrder=o=>!!o&&[1,4,5].includes(o.providerType)&&[1,6].includes(o.providerStatus);
const editableOrder=o=>manageableOrder(o)&&[1,4].includes(o.providerType)&&!(o.fillVolume>0)&&Number.isFinite(o.rawPrice)&&o.rawPrice>0;
function resizeableOrder(state,o){
 return editableOrder(o)&&state.resizeEligible===true&&!state.position&&state.orders.length===1&&state.orders[0].providerId===o.providerId&&o.fillVolume===0&&o.parentOrderId==null;
}
// A native click is only an editor request for the exact displayed order.
function quantityClickOrder(state,payload){
 if(!state?.ready||!payload||typeof payload.orderId!=='string')return null;
 const order=state.orders.find(o=>o.id===payload.orderId||'provider:'+state.accountId+':order:'+o.providerId===payload.orderId);
 return resizeableOrder(state,order)&&payload.quantity===order.quantity&&payload.price===order.rawPrice?order:null;
}
// A preset or custom quantity is an explicit action against the displayed book.
// The command engine will independently read and validate the whole account.
function quantityAmendment(state,payload,quantity){
 const order=quantityClickOrder(state,payload);
 if(!order||!Number.isSafeInteger(quantity)||quantity<1||quantity>state.maxQuantity||quantity===order.quantity)return null;
 return {kind:'modify',orderId:order.providerId,quantity,expectedSize:order.quantity,expectedPrice:order.rawPrice};
}
// The mirror's exitRole is a presentation classification, not proof of broker
// linkage. Only move an existing identified exit; never create one here.
function protectiveMoveAllowed(state,order,price){
 const p=state?.position;
 if(!p||!editableOrder(order)||!['SL','TP'].includes(order.exitRole)||order.direction===p.direction||order.quantity!==p.quantity||!Number.isFinite(state.price)||!Number.isFinite(price)||price<=0||price===order.rawPrice)return false;
 if(order.exitRole==='SL'&&order.providerType===4)return p.direction==='long'?price<state.price:price>state.price;
 if(order.exitRole==='TP'&&order.providerType===1)return p.direction==='long'?price>state.price:price<state.price;
 return false;
}
function practiceChartDraftAllowed(state,draft){
 if(!state?.entryReady||!['long','short'].includes(draft.direction)||!['market','limit','stop_market'].includes(draft.type))return false;
 const {position,orders,price,spec,maxQuantity}=state;
 if(state.bracketMode===true&&(position||draft.type==='market'))return !!bracketDraftKind(state,draft);
 if(coordinatedNativeDraft(state,draft))return true;
 if(state.nativeEntry?.enabled===true)return !!nativeEntryAction(state,draft);
 if(validateReplayOrderDraft(position,draft.direction,draft.quantity,draft.type,draft.price,price,spec,maxQuantity).error)return false;
 if(orders.length)return !!protectedMarketAction(position,orders,draft.direction,draft.quantity,draft.type);
 return !position||draft.direction===position.direction||draft.type==='market';
}
function menuBookKey({accountId,contractId,position,orders,resizeEligible,nativeEntry,nativeEntryConfirmed}){
 return JSON.stringify([accountId,contractId,position?[position.providerId,position.direction,position.quantity,position.entryPrice]:null,
  orders.map(o=>[o.providerId,o.providerType,o.providerStatus,o.direction,o.quantity,o.rawPrice,o.fillVolume,o.parentOrderId,o.exitRole,o.trailDistance,o.linkedOrderId]).sort((a,b)=>a[0]-b[0]),resizeEligible,nativeEntry??null,nativeEntryConfirmed===true]);
}
function practiceChartMenu(context,read,{nativeAggregate=false}={}){
 const opened=read();
 if(!opened?.ready||context?.price==null)return [];
 const {position,orders,price,spec,quantity,presets,maxQuantity}=opened;
 const clicked=snapReplayPrice(context.price,spec);
 if(!Number.isFinite(clicked)||clicked<=0||!Number.isFinite(price)||price<=0)return [];
 const signature=menuBookKey(opened);
 // Closures deliberately consult the latest committed ticket state. Neither a
 // quote refresh nor a new snapshot with identical order facts invalidates it.
 // A different account/delivery, working book or permission does.
 const invoke=(action,valid=()=>true)=>()=>{
  const latest=read();
  if(!latest?.ready)return;
  if(menuBookKey(latest)!==signature||!valid(latest)){latest.reject('Order context changed. Reopen the chart menu.');return;}
  action(latest);
 };
 const items=[];
 const closeAllowed=s=>s.canClose&&(!nativeAggregate||!!coordinatedNativeRequest(s,s.position?.quantity));
 if(position&&closeAllowed(opened))items.push({label:'Close position',onSelect:invoke(s=>s.close(position.id),closeAllowed)});
 if(!nativeAggregate&&opened.canBreakeven)items.push({label:'Move to breakeven',onSelect:invoke(s=>s.breakeven(),s=>s.canBreakeven)});
 const name=o=>o.providerType===5?(o.direction==='long'?'Buy ':'Sell ')+o.quantity+' trailing stop · distance '+formatMarketPrice(o.trailDistance,spec.decimals):(o.exitRole==='SL'?'stop-loss':o.exitRole==='TP'?'take-profit':(o.direction==='long'?'Buy ':'Sell ')+o.quantity+' '+(o.providerType===1?'limit':'stop'))+' @ '+formatMarketPrice(o.rawPrice,spec.decimals);
 for(const o of (nativeAggregate?[]:orders.filter(o=>manageableOrder(o)&&!opened.isHidden?.(o)))){
  if(o.providerType===5&&opened.canEditTrail?.(o))items.push({label:'Edit '+name(o),onSelect:invoke(s=>s.modify(o.id),s=>s.canEditTrail?.(s.orders.find(row=>row.providerId===o.providerId)))});
  if(editableOrder(o)&&!orders.some(child=>child.parentOrderId===o.providerId))items.push({label:'Edit '+name(o),onSelect:invoke(s=>s.modify(o.id),s=>editableOrder(s.orders.find(row=>row.providerId===o.providerId)))});
  if(protectiveMoveAllowed(opened,o,clicked))items.push({label:'Move '+(o.exitRole==='SL'?'stop-loss':'take-profit')+' to '+formatMarketPrice(clicked,spec.decimals),onSelect:invoke(s=>s.modify(o.id,clicked,o.rawPrice),s=>protectiveMoveAllowed(s,s.orders.find(row=>row.providerId===o.providerId),clicked))});
  if(resizeableOrder(opened,o)){
   const quantities=[...new Set([...presets,quantity])].filter(q=>Number.isSafeInteger(q)&&q>=1&&q<=maxQuantity&&q!==o.quantity);
   items.push({label:'Change contracts · '+o.quantity,onSelect:()=>{},submenu:[
    ...quantities.map(q=>({label:String(q)+' contracts',onSelect:invoke(s=>s.resize(o.id,q),s=>resizeableOrder(s,s.orders.find(row=>row.providerId===o.providerId))&&q<=s.maxQuantity)})),
    {label:'Custom quantity…',onSelect:invoke(s=>s.modify(o.id),s=>resizeableOrder(s,s.orders.find(row=>row.providerId===o.providerId)))}
   ]});
  }
  items.push({label:'Cancel '+name(o),onSelect:invoke(s=>s.cancel(o.id),s=>manageableOrder(s.orders.find(row=>row.providerId===o.providerId)))});
 }
 if(opened.entryReady&&!position&&!orders.length&&opened.openBracket)items.push({label:'Bracket order…',onSelect:invoke(s=>s.openBracket(clicked),s=>s.entryReady&&!s.position&&!s.orders.length)});
 if(opened.entryReady&&!position&&!orders.length&&opened.openTrail){
  const side=clicked>price?'buy':clicked<price?'sell':null;
  if(side)items.push({label:(side==='buy'?'Buy':'Sell')+' trailing stop…',onSelect:invoke(s=>s.openTrail(side,clicked),s=>!s.position&&!s.orders.length&&(side==='buy'?clicked>s.price:clicked<s.price))});
 }
 const allow=(s,draft)=>practiceChartDraftAllowed(s,draft)&&(!nativeAggregate||!!coordinatedNativeDraft(s,draft)||!!nativeEntryAction(s,draft));
 if(opened.entryReady)items.push(...replayOrderMenu(clicked,price,presets,quantity,v=>formatMarketPrice(v,spec.decimals),draft=>invoke(s=>s.submit(draft),s=>allow(s,draft))(),{spec,position,maxQuantity,allowDraft:draft=>allow(opened,draft)}));
 return items;
}
module.exports={practiceChartMenu,practiceChartDraftAllowed,resizeableOrder,editableOrder,quantityClickOrder,quantityAmendment,protectiveMoveAllowed};
