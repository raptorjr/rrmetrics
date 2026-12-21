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
function nativeClosePairs({position:p,orders,spec}){
 if(!p||!['long','short'].includes(p.direction)||!Number.isSafeInteger(p.providerId)||p.providerId<=0||!Number.isSafeInteger(p.quantity)||p.quantity<1||p.quantity>3||!Array.isArray(orders)||orders.length!==2*p.quantity||!Number.isFinite(spec?.tickSize)||spec.tickSize<=0)return null;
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
 return pairs;
}
function nativeCloseUnitAction(state){
 const {position:p,price,spec}=state,pairs=nativeClosePairs(state);
 if(!pairs||!Number.isFinite(price)||price<=0)return null;
 const dir=p.direction==='long'?1:-1,tick=spec.tickSize;
 const {tp,sl}=pairs[0],mark=dir*price/tick,stop=dir*Math.round(sl.rawPrice/tick),old=dir*Math.round(tp.rawPrice/tick);
 const level=Math.max(Math.floor(mark-10+1e-8),stop+1);
 if(!Number.isSafeInteger(level)||level>=old||mark-level<1-1e-6||mark-level>20+1e-6)return null;
 return {kind:'nativeTargetExit',positionId:p.providerId,orderId:tp.providerId,expectedPrice:tp.rawPrice,price:Number((dir*level*tick).toPrecision(14)),marketPrice:price,nativeBracketConfirmed:true};
}
// Bind a whole-position gesture to the exact visible position and child
// identities/prices. The direct adapter independently compares the full book.
function nativeCloseBookKey(position,orders){
 if(!position||!Array.isArray(orders)||!Number.isFinite(position.entryPrice))return null;
 return JSON.stringify([position.providerId,position.direction,position.quantity,position.entryPrice,orders.map(o=>[o.providerId,o.parentOrderId,o.linkedOrderId??null,o.providerType,o.providerStatus,o.direction,o.quantity,o.fillVolume,o.rawPrice]).sort((a,b)=>a[0]-b[0])]);
}
// Use the same ordinary user gestures for the provider-accepted MGC
// coordinated scope. Selection is deterministic (farthest protective stop,
// then target ID), not a separate user mode. No price-derived exit order.
// The engine independently checks the complete account and exact parents.
function coordinatedNativeRequest(state,amount){
 const p=state?.position;
 if(!p||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(state.contractId??'')||![1,2].includes(amount)||amount>p.quantity||![1,2].includes(p.quantity)||!(p.entryPrice>0))return null;
 const pairs=nativeClosePairs(state);
 if(!pairs||state.orders.some(o=>state.orders.some(child=>child.providerId===o.parentOrderId)))return null;
 const bookKey=nativeCloseBookKey(p,state.orders);
 return bookKey?{positionId:p.providerId,bookKey,...(amount===p.quantity?{quantity:amount}:{retireTargetId:pairs[0].tp.providerId})}:null;
}
// Owner decision 2026-12-21: dragging a TP or SL line past the market means
// "get out now". TopstepX clamps a marketable limit to the last price, so a
// TP amendment is not a guaranteed exit. Route the dragged quantity to the
// accepted coordinated market exit instead: the whole position, or the one
// native pair that owns the dragged level (farthest opposite child first).
function crossMarketExitRequested(intent,direction,mark){
 if(!intent||!['target','stop'].includes(intent.exitKind)||!['long','short'].includes(direction)||!Number.isFinite(intent.price)||!Number.isFinite(mark)||mark<=0)return false;
 const below=intent.price<=mark,above=intent.price>=mark;
 return intent.exitKind==='target'?(direction==='long'?below:above):(direction==='long'?above:below);
}
function coordinatedCrossMarketRequest(state,intent){
 const p=state?.position;
 if(!p||!crossMarketExitRequested(intent,p.direction,state.price))return null;
 const amount=intent.moveQuantity;
 if(!Number.isSafeInteger(amount)||amount<1||amount>p.quantity)return {error:'quantity'};
 if(amount===p.quantity){const full=coordinatedNativeRequest(state,amount);return full?{request:full}:{error:'unsupported'};}
 const base=coordinatedNativeRequest(state,amount);
 if(!base?.retireTargetId)return {error:'unsupported'};
 const pairs=nativeClosePairs(state),tick=state.spec?.tickSize,key=intent.exitKind==='target'?'tp':'sl';
 const at=v=>Math.abs(v-intent.previousPrice)<=tick*1e-6;
 const dir=p.direction==='long'?1:-1;
 // Pairs come farthest stop first. For a stop drag, prefer the farthest target.
 const ordered=key==='tp'?pairs:[...pairs].sort((a,b)=>dir*(b.tp.rawPrice-a.tp.rawPrice)||a.tp.providerId-b.tp.providerId);
 const pair=ordered.find(g=>at(g[key].rawPrice));
 return pair?{request:{...base,retireTargetId:pair.tp.providerId}}:{error:'book'};
}
function coordinatedNativeDraft(state,draft){
 if(!state?.entryReady||!state.position||!['long','short'].includes(draft?.direction)||draft.direction===state.position.direction||draft.type!=='market')return null;
 return coordinatedNativeRequest(state,draft.quantity);
}
// Direction-specific ticket error: a valid opposite-side Market gesture
// is a coordinated exit, not a new one-unit protected entry.
function nativeTicketDraftError(state,draft){
 if(draft.quantity>state.maxQuantity)return 'Practice quantity limit';
 if(coordinatedNativeDraft(state,draft))return '';
 if(state.nativeEntry?.enabled===true){
  if(draft.quantity!==1)return 'Native OCO entry requires quantity 1';
  if(draft.type!=='market')return 'Native OCO entry requires Market';
 }
 return '';
}
function nativeCloseRequest(state){
 if(!nativeCloseUnitAction(state))return null;
 const bookKey=nativeCloseBookKey(state.position,state.orders);
 return bookKey?{positionId:state.position.providerId,quantity:state.position.quantity,bookKey}:null;
}
function nativeCloseState(context,price){
 const p=context?.positions?.length===1?context.positions[0]:null;
 if(!p||!Array.isArray(context.orders)||![1,2].includes(p.type)||p.accountId!==context.accountId||p.contractId!==context.contractId||context.orders.some(o=>o.accountId!==context.accountId||o.contractId!==context.contractId||![0,1].includes(o.side)))return null;
 return {position:{providerId:p.id,direction:p.type===1?'long':'short',quantity:p.size,entryPrice:p.averagePrice},orders:context.orders.map(o=>({providerId:o.id,parentOrderId:o.parentOrderId,linkedOrderId:o.linkedOrderId,providerType:o.type,providerStatus:o.status,direction:o.side===0?'long':'short',quantity:o.size,fillVolume:o.fillVolume,rawPrice:o.type===1?o.limitPrice:o.stopPrice})),price,spec:{tickSize:context.tickSize}};
}
module.exports={nativeEntryAction,validNativeEntryPreference,nativeCloseUnitAction,nativeCloseRequest,nativeCloseState,nativeCloseBookKey,coordinatedNativeRequest,coordinatedNativeDraft,nativeTicketDraftError,crossMarketExitRequested,coordinatedCrossMarketRequest};
