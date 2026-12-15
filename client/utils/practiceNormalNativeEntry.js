// Normal Practice ticket adapter. One explicit gesture, one native unit.
// The guarded execution engine still independently verifies the entire book.
// Never fall back to an unprotected order when a protected draft is invalid.
const {bracketFields}=require('./practiceNativeBrackets');
function validNativeEntryPreference(v){
 return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===3&&typeof v.enabled==='boolean'&&!!bracketFields({mode:'auto-oco',stopKind:'fixed',stopTicks:v.stopTicks,targetTicks:v.targetTicks});
}
function nativeEntryAction(state,draft){
 const cfg=state?.nativeEntry,p=state?.position,orders=state?.orders;
 if(!state?.entryReady||state.nativeEntryConfirmed!==true||!validNativeEntryPreference(cfg)||!cfg.enabled||!Array.isArray(orders)||draft?.type!=='market'||draft.quantity!==1||state.maxQuantity<1||!['long','short'].includes(draft.direction)||!(state.price>0))return null;
 if(!p){if(orders.length)return null;}
 else{
  if(p.direction!==draft.direction||!Number.isSafeInteger(p.providerId)||p.providerId<=0||!Number.isSafeInteger(p.quantity)||p.quantity<1||p.quantity>=3||p.quantity+1>state.maxQuantity||orders.length!==2*p.quantity)return null;
  const groups=new Map(),ids=new Set();
  for(const o of orders){
   if(!Number.isSafeInteger(o.providerId)||o.providerId<=0||ids.has(o.providerId)||!Number.isSafeInteger(o.parentOrderId)||o.parentOrderId<=0||![1,4].includes(o.providerType)||![1,6].includes(o.providerStatus)||o.quantity!==1||o.fillVolume!==0||o.direction===p.direction||!Number.isFinite(o.rawPrice)||o.rawPrice<=0)return null;
   ids.add(o.providerId);const group=groups.get(o.parentOrderId)??[];group.push(o);groups.set(o.parentOrderId,group);
  }
  if(groups.size!==p.quantity)return null;
  for(const group of groups.values()){
   if(group.length!==2)return null;const tp=group.find(o=>o.providerType===1),sl=group.find(o=>o.providerType===4);
   if(!tp||!sl||tp.linkedOrderId!=null&&tp.linkedOrderId!==sl.providerId||sl.linkedOrderId!=null&&sl.linkedOrderId!==tp.providerId||tp.linkedOrderId!==sl.providerId&&sl.linkedOrderId!==tp.providerId)return null;
  }
 }
 return {kind:'nativeUnitEntry',type:'market',quantity:1,side:draft.direction==='long'?'buy':'sell',...(p?{positionId:p.providerId}:{}),brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:cfg.stopTicks,targetTicks:cfg.targetTicks},nativeBracketConfirmed:true};
}
function nativeCloseUnitAction({position:p,orders,price,spec}){
 if(!p||!['long','short'].includes(p.direction)||!Number.isSafeInteger(p.providerId)||p.providerId<=0||!Number.isSafeInteger(p.quantity)||p.quantity<1||p.quantity>3||!Array.isArray(orders)||orders.length!==2*p.quantity||!Number.isFinite(price)||price<=0||!Number.isFinite(spec?.tickSize)||spec.tickSize<=0)return null;
 const dir=p.direction==='long'?1:-1,tick=spec.tickSize,groups=new Map(),ids=new Set();
 for(const o of orders){
  if(!Number.isSafeInteger(o.providerId)||o.providerId<=0||ids.has(o.providerId)||!Number.isSafeInteger(o.parentOrderId)||o.parentOrderId<=0||![1,4].includes(o.providerType)||![1,6].includes(o.providerStatus)||o.quantity!==1||o.fillVolume!==0||o.direction!==(p.direction==='long'?'short':'long')||!Number.isFinite(o.rawPrice)||o.rawPrice<=0)return null;
  ids.add(o.providerId);const group=groups.get(o.parentOrderId)??[];group.push(o);groups.set(o.parentOrderId,group);
 }
 if(groups.size!==p.quantity)return null;
 const pairs=[];
 for(const group of groups.values()){
  const tp=group.find(o=>o.providerType===1),sl=group.find(o=>o.providerType===4);
  if(group.length!==2||!tp||!sl||tp.linkedOrderId!=null&&tp.linkedOrderId!==sl.providerId||sl.linkedOrderId!=null&&sl.linkedOrderId!==tp.providerId||tp.linkedOrderId!==sl.providerId&&sl.linkedOrderId!==tp.providerId)return null;
  if(![tp.rawPrice,sl.rawPrice].every(v=>Math.abs(v/tick-Math.round(v/tick))<=1e-6)||dir*(tp.rawPrice-sl.rawPrice)<=0)return null;
  pairs.push({tp,sl});
 }
 pairs.sort((a,b)=>dir*(a.sl.rawPrice-b.sl.rawPrice)||a.tp.providerId-b.tp.providerId);
 const {tp,sl}=pairs[0],mark=dir*price/tick,stop=dir*Math.round(sl.rawPrice/tick),old=dir*Math.round(tp.rawPrice/tick);
 const level=Math.max(Math.floor(mark-10+1e-8),stop+1);
 if(!Number.isSafeInteger(level)||level>=old||mark-level<1-1e-6||mark-level>20+1e-6)return null;
 return {kind:'nativeTargetExit',positionId:p.providerId,orderId:tp.providerId,expectedPrice:tp.rawPrice,price:Number((dir*level*tick).toPrecision(14)),marketPrice:price,nativeBracketConfirmed:true};
}
module.exports={nativeEntryAction,validNativeEntryPreference,nativeCloseUnitAction};
