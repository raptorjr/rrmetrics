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
module.exports={nativeEntryAction,validNativeEntryPreference};
