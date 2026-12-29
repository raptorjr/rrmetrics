// Browser-side Practice execution. Production controls use the guarded
// personal-device entry adapter; no server order endpoint.
const {post,secureOrigin}=require('./liveDiagnostics');
const {skipPracticeConfirmation}=require('./practiceConfirmationPreferences');
const {distanceTicks,trailLevelTicks,trailingFacts,isTrailingMutation,isTrailingRow,standaloneTrailReviewKey,trailDistanceReport,MAX_TRAIL_TICKS}=require('./practiceTrailingStop');
const {signedBracketFields,validBracketBody,bracketRequested,bracketChildrenMatch,bracketParentFlat,bracketEntryPriceValid,nativeTrailingExit}=require('./practiceNativeBrackets');
const {createPracticeFastPreflight,ordinaryFastAction}=require('./practiceFastPreflight');
const {createScopedNativeBaseline}=require('./practiceDirectBaseline');
const {createNativeGroupInspector,fingerprint:exactNativeFingerprint}=require('./practiceNativeGroupInspector');
const {dispatchCoordinatedClose,coordinatedRecoveryRecord,validCoordinatedRecovery,coordinatedReductionMatches}=require('./practiceCoordinatedCloseExperiment');
const nativeGroupClose=require('./practiceNativeGroupClose');
const nativeUnitEntry=require('./practiceNativeUnitEntry');
const {createVerifiedNativeParents}=require('./practiceVerifiedNativeParents');
const nativeUnitMove=require('./practiceNativeUnitMove');
const {nativeTargetReceiptWake}=require('./practiceQuietVerification');
const tradingTrace=require('./tradingDiagnostics');
const {scenarioBookKey}=require('./practiceAutomatedScenario');
const legDiscovery=require('./practiceLegDiscovery');
const {freshExecutableQuote}=require('./practiceMarketReadiness');
const {nativeCloseUnitAction,nativeCloseRequest,nativeCloseState,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
const {readNativeOrderSet,createPracticeRequestTrace}=require('./practiceNativeOrderReads');
const {captureNativeMoveWatermark,nativeMoveReceipt,nativeMoveStreamOnly}=require('./practiceNativeMoveReceipt');
const {nativeEntryStreamOnly}=require('./practiceStreamOnlyEntry');
const {coordinatedStreamOnly}=require('./practiceStreamOnlyCoordinated');
const {nativeBatchCapacity}=require('./practiceNativeBatchCapacity');
const {captureOrderWatermark,observeOrderReceipt,createContinuationCandidate,verifyCoordinatedReductionReceipt,awaitCoordinatedReductionProof}=require('./practiceStreamReceipt');
const {nativeExecutionReceipt}=require('./practiceNativeExecutionReceipt');
const {MAX_CHAIN,MAX_CHAIN_AGE_MS,finalChainOutcome,flatChainRecovery}=require('./practicePendingChain');
// Native bracket attestations keep the established two-snapshot workflow.
const directAction=action=>['place','modify','cancel','close','partialClose','breakeven'].includes(action?.kind)&&action.brackets===undefined&&action.type!=='trailing'&&action.expectedTrailDistance===undefined;
const PREVIEW_MS=15000;
const id=v=>Number.isSafeInteger(v)&&v>0;
const contract=v=>typeof v==='string'&&/^CON\.[A-Z0-9]+\.[A-Z0-9]+\.[A-Z0-9]+\.[A-Z]\d{1,4}$/.test(v);
// App-side quantity ceiling, NOT an account entitlement or provider risk calculation.
// Standard micros count 10:1 and Micro Silver 5:1 against a 15-lot account.
// Unknown delivery roots and other special-weight products (MBT, MET) do not.
const practiceQuantityCeiling=contractId=>{
 const root=/^CON\.F\.US\.([A-Z0-9]+)\.[A-Z]\d{1,4}$/.exec(contractId??'')?.[1];
 return STANDARD_MICROS.has(root)?150:root==='SIL'?75:15;
};
const STANDARD_MICROS=new Set(['MNQ','MGC','MES','M2K','MYM','M6A','M6B','M6E','MCL','MCLE','MNG','MHG']);
const size=(v,contractId)=>id(v)&&v<=practiceQuantityCeiling(contractId);
const fail=message=>{throw Error(message);};
// Topstep documents the PRACTICE label, not an authoritative account-type
// field in Account/search. The user verified PRAC-V2 is the original
// provider name prefix for their Practice account. Match that bounded
// prefix (or exact PRACTICE), never an editable local display name.
// Unknown names fail closed; this is a naming convention, not a type claim.
function practiceProviderName(name){
 return typeof name==='string'&&(name==='PRACTICE'||/^PRAC-V2(?:-[A-Z0-9]+)*$/i.test(name));
}
function practiceEligibility(accounts,accountId){
 if(!id(accountId)||!Array.isArray(accounts)||accounts.length>50)return false;
 const matches=accounts.filter(a=>a?.id===accountId);
 return matches.length===1&&practiceProviderName(matches[0].name)&&matches[0].canTrade===true&&matches[0].isVisible===true&&matches[0].simulated===true;
}
async function checkPracticeDevice({username,apiKey,accountId,contractId,secure,signal,fetcher,includeBracketEvidence=false,clock=()=>performance.now()}){
 if(!secure||!id(accountId)||!username||!apiKey||signal?.aborted)fail('Secure personal-device check unavailable.');
 // Reuse the existing diagnostic-only allowlist. No token leaves this call,
 // no auth storage, no websocket and no order endpoint.
 const elapsed=start=>Math.max(0,Math.round(clock()-start));
 const authStart=clock();
 const auth=await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher);
 const authenticationMs=elapsed(authStart);
 if(typeof auth.token!=='string'||!auth.token||signal?.aborted)fail('Provider authentication unavailable.');
 const accountStart=clock();
 const result=await post('Account/search',{onlyActiveAccounts:true},auth.token,signal,fetcher);
 const accountMs=elapsed(accountStart);
 if(signal?.aborted||!Array.isArray(result.accounts)||result.accounts.length>50)fail('Provider account list unavailable.');
 const selected=result.accounts.filter(a=>a?.id===accountId);
 const label=selected.length!==1?'unmatched':selected[0].name==='PRACTICE'?'exact-practice':practiceProviderName(selected[0].name)?'practice-v2':typeof selected[0].name==='string'&&/^PRACTICE(?:[-_ ]|$)/i.test(selected[0].name)?'practice-like':'other';
 const report={directAuthentication:true,selectedMatched:selected.length===1,label,eligible:practiceEligibility(result.accounts,accountId),canTrade:selected.length===1&&selected[0].canTrade===true,visible:selected.length===1&&selected[0].isVisible===true,simulated:selected.length===1&&typeof selected[0].simulated==='boolean'?selected[0].simulated:null,timings:{authenticationMs,accountMs}};
 // Check the selected exact delivery and current account state without
 // exposing identifiers, prices, credentials or raw provider payloads.
 if(report.eligible&&contractId){
  const stateStart=clock();
  const snapshot=await readPracticeSnapshot({token:auth.token,accountId,contractId,signal,fetcher,previouslyVerified:true,includeSuspended:includeBracketEvidence});
  report.executionRead={contractMatched:true,activeContract:snapshot.activeContract,orders:snapshot.orders.length,positions:snapshot.positions.length};
  if(includeBracketEvidence)report.bracketEvidence=summarizePracticeProtection(snapshot);
  report.timings.snapshotMs=elapsed(stateStart);
 }
 return report;
}
// Read-only, redacted observation of the selected delivery. An order that
// points at an absent parent may be an exit of a completed entry, not proof
// of OCO or a position bracket. No provider identifiers or prices escape.
function summarizePracticeProtection(state){
 const positions=state.positions.filter(p=>p.accountId===state.accountId&&p.contractId===state.contractId);
 const orders=state.orders.filter(o=>o.accountId===state.accountId&&o.contractId===state.contractId);
 const p=positions.length===1?positions[0]:null;
 const rowIndex=new Map(orders.map((o,i)=>[o.id,i+1]));
 const relation=value=>value==null?'absent':rowIndex.has(value)?'order '+rowIndex.get(value):'outside working orders';
 return {position:p?{side:p.type===1?'long':'short',quantity:p.size}:null,rows:orders.map((o,i)=>({
  row:i+1,type:o.type,status:o.status,side:o.side===0?'buy':'sell',quantity:o.size,
  fillVolume:Number.isSafeInteger(o.fillVolume)?o.fillVolume:null,
  relativeSide:p?(o.side===(p.type===1?1:0)?'opposite':'same'):'flat',
  parent:relation(o.parentOrderId),linked:relation(o.linkedOrderId),
  parentField:Object.prototype.hasOwnProperty.call(o,'parentOrderId'),linkedField:Object.prototype.hasOwnProperty.call(o,'linkedOrderId')
 }))};
}
function checkedPrice(value,tick){
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||!Number.isFinite(tick)||tick<=0)fail('Invalid order price.');
 const ticks=value/tick;
 if(!Number.isSafeInteger(Math.round(ticks))||Math.abs(ticks-Math.round(ticks))>1e-6)fail('Price is not aligned to the contract tick.');
 return value;
}
// Operator-confirmed Practice test, not proof of provider linkage.
function protectedCloseCandidate(positions,orders,quantity=positions[0]?.size){
 const p=positions.length===1?positions[0]:null;
 if(!p||!id(p.id)||!size(quantity,p.contractId)||p.size!==quantity||![1,2].includes(p.type)||!positive(p.averagePrice)||orders.length!==2||orders[0].id===orders[1].id||orders.some(o=>o.parentOrderId!=null))return false;
 if(orders.some(o=>!id(o.id)||o.accountId!==p.accountId||o.contractId!==p.contractId||o.size!==quantity||o.side!==(p.type===1?1:0)||![1,6].includes(o.status)||o.fillVolume!==0))return false;
 const stop=orders.find(o=>o.type===4),target=orders.find(o=>o.type===1);
 return !!stop&&!!target&&positive(stop.stopPrice)&&positive(target.limitPrice)&&(p.type===1?target.limitPrice>p.averagePrice:target.limitPrice<p.averagePrice);
}
function protectedCloseAttempt(ack){return nativeUnitMove.nativeMove(ack)||nativeGroupClose.nativeTarget(ack)||['Position/closeContract','Position/partialCloseContract','Order/place'].includes(ack?.command?.route)&&ack.command.protectedClose===true;}
function protectedOriginalQuantity(ack){return ack.context.positions.length===1?ack.context.positions[0].size:null;}
function protectedResultQuantity(ack){
 const original=protectedOriginalQuantity(ack),route=ack.command.route,qty=ack.command.body.size;
 if(!size(original,ack.context.contractId))return null;
 if(route==='Position/closeContract')return 0;
 if(!size(qty,ack.context.contractId))return null;
 if(route==='Order/place'&&original+qty<=practiceQuantityCeiling(ack.context.contractId))return original+qty;
 if(route==='Position/partialCloseContract'&&qty<original)return original-qty;
 return null;
}
function protectedAddAttempt(ack){return protectedCloseAttempt(ack)&&ack.command.route==='Order/place';}
function protectedCloseTerminal(ack,state,evidence,cancelledOnly){
 if(nativeUnitMove.nativeMove(ack))return !!nativeUnitMove.assessMove(ack,state,evidence,{cleanup:!cancelledOnly});
 if(nativeGroupClose.nativeTarget(ack))return !!nativeGroupClose.assessTarget(ack,state,evidence,{cleanup:!cancelledOnly});
 if(nativeGroupClose.nativeClose(ack))return !!nativeGroupClose.assess(ack,state,evidence,{cleanup:!cancelledOnly});
 if(protectedAddAttempt(ack)){if(cancelledOnly||!protectedEntryEvidence(ack,evidence?.entry,false))return false;evidence=evidence.protection;}
 const c=ack.context,original=protectedOriginalQuantity(ack),result=protectedResultQuantity(ack);
 if(!protectedCloseAttempt(ack)||result===null||!protectedCloseCandidate(c.positions,c.orders,original)||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||state.positions.length||state.orders.length||!Array.isArray(evidence)||evidence.length!==2)return false;
 return c.orders.every(old=>{
  const matches=evidence.filter(r=>r?.id===old.id),row=matches[0];
  return matches.length===1&&row.accountId===c.accountId&&row.contractId===c.contractId&&row.type===old.type&&row.side===old.side&&(row.size===old.size||!cancelledOnly&&result>0&&size(row.size,c.contractId)&&row.size>=Math.min(original,result)&&row.size<=Math.max(original,result))&&(cancelledOnly?row.status===3:[2,3,4,5].includes(row.status))&&Number.isSafeInteger(row.fillVolume)&&row.fillVolume>=0&&row.fillVolume<=row.size&&(!cancelledOnly||row.fillVolume===0)&&Number.isFinite(Date.parse(row.updateTimestamp))&&Date.parse(row.updateTimestamp)>=ack.sentAt-5000;
 });
}
function protectedReductionMatches(ack,state,evidence,closingTradeVerified=false){
 if(ack?.coordinatedClose)return coordinatedReductionMatches(ack,state,evidence,closingTradeVerified);
 if(nativeGroupClose.nativeClose(ack))return !!nativeGroupClose.assess(ack,state,evidence,{tradeVerified:closingTradeVerified});
 const c=ack.context,expected=protectedResultQuantity(ack);
 if(!protectedCloseAttempt(ack)||ack.command.route!=='Position/partialCloseContract'||!size(expected,c.contractId)||ack.acknowledged!==true||!protectedCloseCandidate(c.positions,c.orders)||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||!protectedCloseCandidate(state.positions,state.orders,expected)||!Array.isArray(evidence)||evidence.length!==2)return false;
 const old=c.positions[0],p=state.positions[0];
 if(p.id!==old.id||p.accountId!==old.accountId||p.contractId!==old.contractId||p.type!==old.type||!positive(p.averagePrice)||p.averagePrice!==old.averagePrice&&!closingTradeVerified)return false;
 return c.orders.every(original=>{
  const matches=state.orders.filter(o=>o.id===original.id),observed=evidence.filter(o=>o?.id===original.id);
  const same=o=>o&&o.accountId===c.accountId&&o.contractId===c.contractId&&o.type===original.type&&o.side===original.side&&o.size===expected&&[1,6].includes(o.status)&&o.fillVolume===0&&(o.limitPrice??null)===(original.limitPrice??null)&&(o.stopPrice??null)===(original.stopPrice??null)&&(o.parentOrderId??null)===(original.parentOrderId??null)&&(o.linkedOrderId??null)===(original.linkedOrderId??null);
  return matches.length===1&&observed.length===1&&same(matches[0])&&same(observed[0])&&Number.isFinite(Date.parse(observed[0].updateTimestamp))&&Date.parse(observed[0].updateTimestamp)>=ack.sentAt-5000;
 });
}
function protectedEntryEvidence(ack,row,filledOnly){
 const c=ack.context,b=ack.command.body;
 return !!row&&id(row.id)&&(!id(ack.orderId)||row.id===ack.orderId)&&!c.orders.some(o=>o.id===row.id)&&row.accountId===c.accountId&&row.contractId===c.contractId&&row.customTag===b.customTag&&typeof b.customTag==='string'&&/^rrp-[a-zA-Z0-9-]{1,80}$/.test(b.customTag)&&row.type===2&&row.side===b.side&&size(b.size,c.contractId)&&row.size===b.size&&Number.isSafeInteger(row.fillVolume)&&row.fillVolume>=0&&row.fillVolume<=b.size&&(filledOnly?row.status===2&&row.fillVolume===b.size&&positive(row.filledPrice):[2,3,4,5].includes(row.status)&&(row.status!==2||row.fillVolume===b.size))&&Number.isFinite(Date.parse(row.updateTimestamp))&&Date.parse(row.updateTimestamp)>=ack.sentAt-5000;
}
function protectedIncreaseMatches(ack,state,evidence){
 const c=ack.context,b=ack.command.body,result=protectedResultQuantity(ack);
 if(!protectedAddAttempt(ack)||ack.acknowledged!==true||!id(ack.orderId)||!size(result,c.contractId)||b.type!==2||!protectedCloseCandidate(c.positions,c.orders)||!protectedEntryEvidence(ack,evidence?.entry,true)||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||!protectedCloseCandidate(state.positions,state.orders,result)||!Array.isArray(evidence.protection)||evidence.protection.length!==2)return false;
 const old=c.positions[0],p=state.positions[0],expected=(old.averagePrice*old.size+evidence.entry.filledPrice*b.size)/result;
 // Provider may round weighted average to instrument precision.
 if(p.id!==old.id||p.accountId!==old.accountId||p.contractId!==old.contractId||p.type!==old.type||b.side!==(old.type===1?0:1)||Math.abs(p.averagePrice-expected)>c.tickSize/2+1e-8)return false;
 return c.orders.every(original=>{
  const current=state.orders.filter(o=>o.id===original.id),observed=evidence.protection.filter(o=>o?.id===original.id);
  const same=o=>o&&o.accountId===c.accountId&&o.contractId===c.contractId&&o.type===original.type&&o.side===original.side&&o.size===result&&[1,6].includes(o.status)&&o.fillVolume===0&&(o.limitPrice??null)===(original.limitPrice??null)&&(o.stopPrice??null)===(original.stopPrice??null)&&(o.parentOrderId??null)===(original.parentOrderId??null)&&(o.linkedOrderId??null)===(original.linkedOrderId??null);
  return current.length===1&&observed.length===1&&same(current[0])&&same(observed[0])&&Number.isFinite(Date.parse(observed[0].updateTimestamp))&&Date.parse(observed[0].updateTimestamp)>=ack.sentAt-5000;
 });
}
function preparePracticeCommand(action,context){
 const {accountId,accounts,contractId,tickSize,orders,positions,activeContract}=context;
 if(!practiceEligibility(accounts,accountId)||!contract(contractId)||!Array.isArray(orders)||!Array.isArray(positions))fail('Practice account or exact contract unavailable.');
 if(Object.hasOwn(action,'scenarioBookKey')&&(!['place','modify','modifyTrail','cancel','close','nativeUnitEntry','nativeUnitMove','nativeTargetExit','nativeLegResize','nativeLegExit'].includes(action.kind)||!scenarioBookKey(context)||scenarioBookKey(context)!==action.scenarioBookKey))fail('Automated scenario book changed. No order sent.');
 // Use only validated fresh provider state. A selected row from another
 // account or delivery cannot be used for a mutation.
 const scope=rows=>rows.filter(r=>r?.accountId===accountId&&r.contractId===contractId);
 const scopedOrders=scope(orders),scopedPositions=scope(positions);
 const target=(rows,orderId)=>{if(!id(orderId))fail('Invalid order identity.');const found=rows.filter(r=>r.id===orderId);if(found.length!==1)fail('Order no longer available.');return found[0];};
 // Leg discovery (Practice runner only): the sole exception to the rule
 // below that a linked protection order is never resized.
 if(action.kind==='nativeLegResize'||action.kind==='nativeLegExit'){
  const command=legDiscovery.prepareLegCommand(action,context);
  if(!command)fail('Leg discovery requires the exact reviewed two-contract native pair. No order sent.');
  return command;
 }
 if(action.kind==='nativeUnitEntry'){
  const fields=signedBracketFields(action.brackets,action.side==='buy'?0:action.side==='sell'?1:null);
  const limitEntry=action.type==='limit',body={accountId,contractId,type:limitEntry?1:2,side:action.side==='buy'?0:1,size:1,limitPrice:limitEntry?checkedPrice(action.price,tickSize):null,stopPrice:null,trailPrice:null,customTag:action.customTag,...fields};
  if(activeContract!==true||action.nativeBracketConfirmed!==true||action.quantity!==1||!['market','limit'].includes(action.type)||(limitEntry&&positions.length)||!['buy','sell'].includes(action.side)||!fields||!nativeUnitEntry.validUnit(context,body,{allowLegacyUnsigned:false})||(positions.length?positions[0].id!==action.positionId:action.positionId!==undefined))fail('Native unit entry requires explicit Auto OCO confirmation, a flat or same-side complete native Practice book, fixed brackets and one contract.');
  return {route:'Order/place',body,nativeUnitEntry:true};
 }
 if(action.kind==='place'&&action.type==='trailing'){
  if(activeContract!==true||orders.length||positions.length||action.positionId!==undefined||action.brackets!==undefined||!size(action.quantity,contractId)||!['buy','sell'].includes(action.side)||trailLevelTicks(action.price,action.marketPrice,action.side==='buy'?0:1,tickSize)===null)fail('Trailing entry requires a flat Practice account and a valid initial level 1–1000 ticks from market.');
  return {route:'Order/place',body:{accountId,contractId,type:5,side:action.side==='buy'?0:1,size:action.quantity,limitPrice:null,stopPrice:null,trailPrice:checkedPrice(action.price,tickSize),customTag:typeof action.customTag==='string'&&/^rrp-[a-zA-Z0-9-]{1,80}$/.test(action.customTag)?action.customTag:null}};
 }
 if(action.kind==='modifyTrail'){
  const row=target(scopedOrders,action.orderId);
  const entry=positions.length===0&&orders.length===1&&isTrailingRow(row),exit=nativeTrailingExit(context,row.id);
  if(activeContract!==true||!(entry||exit)||!size(row.size,contractId)||action.expectedSize!==row.size||action.expectedTrailDistance!==row.trailPrice||distanceTicks(row.trailPrice,tickSize)===null||trailLevelTicks(action.price,action.marketPrice,row.side,tickSize)===null)fail('Trailing modification requires an unchanged unfilled entry or a complete native linked exit pair, and a valid initial level.');
  return {route:'Order/modify',body:{accountId,orderId:row.id,trailPrice:checkedPrice(action.price,tickSize)}};
 }
 if(action.kind==='place'){
  if(activeContract!==true||!size(action.quantity,contractId)||!['buy','sell'].includes(action.side)||!['market','limit','stop'].includes(action.type))fail('Invalid Practice order.');
  // Same-direction scaling is explicit and bounded. Do not change the
  // size of a position with working protection until provider behavior is verified.
  if(scopedOrders.length)fail('Existing working order; use management actions.');
  if(scopedPositions.length){
   const p=scopedPositions[0];
   if(scopedPositions.length!==1||!id(action.positionId)||p.id!==action.positionId||p.type!==(action.side==='buy'?1:2)||!size(p.size,contractId)||p.size+action.quantity>practiceQuantityCeiling(contractId)||action.brackets!==undefined)fail('Existing position cannot be increased with this order.');
  }else if(action.positionId!==undefined)fail('Selected position no longer available.');
  const type={market:2,limit:1,stop:4}[action.type];
  const price=type===2?null:checkedPrice(action.price,tickSize);
  const bracket={};
  if(action.brackets!==undefined){
   const fields=signedBracketFields(action.brackets,action.side==='buy'?0:action.side==='sell'?1:null);
   if(!fields||orders.length||positions.length)fail('Valid native Auto OCO stop and target distances required in a flat Practice account.');
   Object.assign(bracket,fields);
  }
  return {route:'Order/place',body:{accountId,contractId,type,side:action.side==='buy'?0:1,size:action.quantity,limitPrice:type===1?price:null,stopPrice:type===4?price:null,trailPrice:null,customTag:typeof action.customTag==='string'&&/^rrp-[a-zA-Z0-9-]{1,80}$/.test(action.customTag)?action.customTag:null,...bracket}};
 }
 if(action.kind==='modify'||action.kind==='cancel'||action.kind==='breakeven'){
  const row=target(scopedOrders,action.orderId);
  if(!(action.kind==='cancel'?[1,4,5]:[1,4]).includes(row.type)||![1,6].includes(row.status)||!size(row.size,contractId))fail('Order type or state unsupported.');
  if(action.kind==='cancel'&&row.type===5&&(action.expectedTrailDistance!==row.trailPrice||action.expectedSize!==row.size))fail('Trailing order changed. Review again.');
  if(action.kind==='cancel')return {route:'Order/cancel',body:{accountId,orderId:row.id}};
  if(orders.some(o=>o.parentOrderId===row.id))fail('An entry with attached brackets cannot be modified until provider behavior is verified. Cancel the entry instead.');
  if(row.fillVolume!=null&&row.fillVolume!==0)fail('Cancel the unfilled remainder before changing a partially filled order.');
  if(action.kind==='modify'&&action.quantity!==undefined){
   // First acceptance scope: one ordinary, completely unfilled entry and
   // no other exposure or working/suspended orders in the account. Never
   // send a size change to a potential native/linked protection order.
   const oldPrice=row.type===1?row.limitPrice:row.stopPrice;
   if(activeContract!==true||positions.length!==0||orders.length!==1||row.fillVolume!==0||row.parentOrderId!=null||row.linkedOrderId!=null||!size(action.quantity,contractId)||action.quantity===row.size||action.expectedSize!==row.size||action.expectedPrice!==oldPrice)fail('Quantity changes require one unchanged, unfilled, unlinked Practice entry in a flat account.');
   const price=action.price===undefined?oldPrice:checkedPrice(action.price,tickSize);
   return {route:'Order/modify',body:{accountId,orderId:row.id,size:action.quantity,...(price===oldPrice?{}:row.type===1?{limitPrice:price}:{stopPrice:price})}};
  }
  // Price-only modification: omit quantity entirely. Position Bracket
  // quantities are provider-managed; resending the existing size can be
  // interpreted as a prohibited quantity modification. Verify size against
  // the original fresh snapshot, not the mutation payload.
  if(action.kind==='modify'&&(action.expectedPrice!==undefined&&action.expectedPrice!==(row.type===1?row.limitPrice:row.stopPrice)||action.expectedSize!==undefined&&action.expectedSize!==row.size))fail('Working order changed. Review the current order.');
  let draft=action.price;
  if(action.kind==='breakeven'){
   const p=scopedPositions.length===1?scopedPositions[0]:null;
   if(!p||p.id!==action.positionId||row.type!==4||row.side!==(p.type===1?1:0)||row.size!==p.size||scopedOrders.filter(o=>o.type===4&&o.side===row.side).length!==1||!Number.isFinite(action.marketPrice)||!Number.isFinite(p.averagePrice))fail('A unique full-size opposite-side stop is required.');
   const ticks=p.averagePrice/tickSize;
   draft=Number(((p.type===1?Math.ceil(ticks-1e-8):Math.floor(ticks+1e-8))*tickSize).toPrecision(14));
   if(p.type===1?draft>=action.marketPrice||draft<row.stopPrice:draft<=action.marketPrice||draft>row.stopPrice)fail('Breakeven is not a protective improvement at the current price.');
  }
  const price=checkedPrice(draft,tickSize);
  return {route:'Order/modify',body:{accountId,orderId:row.id,...(row.type===1?{limitPrice:price}:{stopPrice:price})}};
 }
 if(action.kind==='protectedAdd'){
  if(activeContract!==true||!id(action.positionId)||action.nativeBracketConfirmed!==true||!size(action.quantity,contractId)||!protectedCloseCandidate(positions,orders)||positions[0].size+action.quantity>practiceQuantityCeiling(contractId)||positions[0].id!==action.positionId||positions[0].accountId!==accountId||positions[0].contractId!==contractId||typeof action.customTag!=='string'||!/^rrp-[a-zA-Z0-9-]{1,80}$/.test(action.customTag))fail('Protected-increase requires a confirmed full-size native bracket, bounded quantity and no other account orders or positions.');
  return {route:'Order/place',body:{accountId,contractId,type:2,side:positions[0].type===1?0:1,size:action.quantity,limitPrice:null,stopPrice:null,trailPrice:null,customTag:action.customTag},protectedClose:true};
 }
 // Practice acceptance disproved safe native group partial close: keep
 // old records reconcilable, but never create a new such command.
 if(action.kind==='nativeGroupReduce')fail('Native OCO partial close disabled: provider leaves excess working exits.');
 if(action.kind==='nativeGroupClose')fail('Native OCO full close disabled: provider leaves excess working exits.');
 if(action.kind==='nativeUnitMove'){
  if(activeContract!==true)fail(nativeUnitMove.MOVE_REJECTIONS.book);
  const plan=nativeUnitMove.planMove(context,action);
  if(!plan.body)fail(plan.reason);
  return {route:'Order/modify',body:plan.body,protectedClose:true,nativeUnitMove:true};
 }
 if(action.kind==='nativeTargetExit'){
  if(activeContract!==true||action.nativeBracketConfirmed!==true||positions.length!==1||positions[0].id!==action.positionId)fail('Native target exit requires an exact unchanged one-contract linked TP, complete group coverage and a bounded reviewed limit.');
  let body;
  if(Object.hasOwn(action,'bookKey')){
   const plan=nativeUnitMove.planChartTargetExit(context,action);
   if(!plan.body)fail(plan.reason);
   body=plan.body;
  }else body={accountId,orderId:action.orderId,limitPrice:checkedPrice(action.price,tickSize)};
  const group=nativeGroupClose.targetGroup(context,body);
  const expected=Object.hasOwn(action,'bookKey')?action.previousPrice:action.expectedPrice;
  const fixedDrop=Object.hasOwn(action,'bookKey')&&Object.hasOwn(action,'dragPrice');
  if(!group||expected!==group.target.limitPrice||(!fixedDrop&&!nativeGroupClose.targetPriceValid(context,body,action.marketPrice)))fail('Native target exit requires an exact unchanged one-contract linked TP, complete group coverage and a valid reviewed limit.');
  return {route:'Order/modify',body,protectedClose:true,nativeTargetExit:true};
 }
 if(action.kind==='protectedReduce'){
  if(activeContract!==true||!id(action.positionId)||action.nativeBracketConfirmed!==true||!size(action.quantity,contractId)||!protectedCloseCandidate(positions,orders)||action.quantity>=positions[0].size||positions[0].id!==action.positionId||positions[0].accountId!==accountId||positions[0].contractId!==contractId)fail('Protected-reduction requires a confirmed full-size native bracket, a smaller quantity than the position and no other account orders or positions.');
  return {route:'Position/partialCloseContract',body:{accountId,contractId,size:action.quantity},protectedClose:true};
 }
 if(action.kind==='protectedClose'){
  if(activeContract!==true||!id(action.positionId)||action.nativeBracketConfirmed!==true||!protectedCloseCandidate(positions,orders)||positions[0].id!==action.positionId||positions[0].accountId!==accountId||positions[0].contractId!==contractId)fail('Protected-close requires a confirmed full-size native bracket and no other account orders or positions.');
  return {route:'Position/closeContract',body:{accountId,contractId},protectedClose:true};
 }
 if(action.kind==='close'||action.kind==='partialClose'){
  if(scopedPositions.length!==1||!size(scopedPositions[0].size,contractId)||action.positionId!==undefined&&scopedPositions[0].id!==action.positionId)fail('Position no longer available.');
  // Do not infer that closing cancels protective orders. Require an explicit
  // separate cancellation/reconciliation first in this prototype.
  if(scopedOrders.length)fail('Working orders must be reconciled before closing.');
  if(action.kind==='partialClose'){
   if(!id(action.positionId)||!size(action.quantity,contractId)||action.quantity>=scopedPositions[0].size)fail('Invalid partial close quantity.');
   return {route:'Position/partialCloseContract',body:{accountId,contractId,size:action.quantity}};
  }
  return {route:'Position/closeContract',body:{accountId,contractId}};
 }
 fail('Unsupported Practice action.');
}
const canonical=(value)=>JSON.stringify(value);
function snapshotFingerprint(context,action){
 const {accountId,contractId,orders,positions,activeContract,tickSize}=context;
 // A trailing entry's provider-owned trigger and event timestamp move even
 // without a user amendment. Keep the exact distance, ID, size, status, links,
 // scope and entire empty-position/one-order shape, not its moving stop level.
 // This exception is only for a reviewed standalone entry modify/cancel.
 if(['modifyTrail','cancel'].includes(action?.kind)&&orders.length===1){
  const o=orders[0],key=standaloneTrailReviewKey(context);
  if(key&&o.id===action.orderId&&o.size===action.expectedSize&&o.trailPrice===action.expectedTrailDistance)return 'standalone-trail:'+key;
 }
 const rows=items=>items.filter(r=>r?.accountId===accountId&&r.contractId===contractId).map(r=>[r.id,r.status,r.type,r.side,r.size,r.limitPrice??null,r.stopPrice??null,r.trailPrice??null,r.averagePrice??null,r.updateTimestamp??null,r.fillVolume??null,r.parentOrderId??null,r.linkedOrderId??null]).sort((a,b)=>a[0]-b[0]);
 return canonical([accountId,contractId,activeContract,tickSize,rows(orders),rows(positions)]);
}
// Two-phase operation: preview a fresh snapshot, then explicit confirmation
// must re-read matching account/contract state. No automatic mutation retries.
// A failed/ambiguous response blocks further mutation in this session.
// Reconciliation is intentionally explicit and requires a fresh read.
// The provider error body is untrusted and may echo account data, order IDs,
// prices or credentials. Export only fixed diagnostic vocabulary, HTTP status,
// and bounded numeric API code. Never persist or copy arbitrary message text.
const MUTATION_FAILURE_KINDS=['provider-response','http-error','invalid-response','transport-error','timeout','aborted'];
const MESSAGE_TAGS=['position-bracket','bracket','modify','not-permitted','rejected','order-not-found','account','contract','quantity','price','tick','stop','limit','risk','permission','session','market-closed','pending','invalid','unsupported','other'];
function safeMutationDiagnostic(value){
 if(!value||!MUTATION_FAILURE_KINDS.includes(value.kind))return null;
 return {kind:value.kind,httpStatus:Number.isInteger(value.httpStatus)&&value.httpStatus>=100&&value.httpStatus<=599?value.httpStatus:null,errorCode:Number.isInteger(value.errorCode)&&value.errorCode>=-9999&&value.errorCode<=9999?value.errorCode:null,success:typeof value.success==='boolean'?value.success:null,messagePresent:value.messagePresent===true,messageTags:MESSAGE_TAGS.filter(tag=>Array.isArray(value.messageTags)&&value.messageTags.includes(tag))};
}
function mutationDiagnostic(kind,httpStatus,data){
 const msg=typeof data?.errorMessage==='string'?data.errorMessage.slice(0,2048):'';
 const patterns=[['position-bracket',/position[ -]?brackets?/i],['bracket',/bracket|\boco\b/i],['modify',/modif|amend/i],['not-permitted',/not allow|not permit|cannot|can't|may not|prohibit/i],['rejected',/reject|denied/i],['order-not-found',/order.{0,30}not found|unknown order/i],['account',/account/i],['contract',/contract|instrument/i],['quantity',/quantity|\bsize\b/i],['price',/price/i],['tick',/tick/i],['stop',/stop/i],['limit',/limit/i],['risk',/risk/i],['permission',/permission|authoriz|forbidden/i],['session',/session|token|authenticat/i],['market-closed',/market.{0,20}closed/i],['pending',/pending/i],['invalid',/invalid/i],['unsupported',/unsupported|not support/i]];
 const tags=patterns.filter(([,pattern])=>pattern.test(msg)).map(([tag])=>tag);
 return safeMutationDiagnostic({kind,httpStatus,errorCode:data?.errorCode,success:data?.success,messagePresent:!!msg.trim(),messageTags:tags.length?tags:msg.trim()?['other']:[]});
}
class PracticeMutationFault extends Error{
 constructor(report){super('Practice mutation response unavailable.');this.report=report;}
}
function requiresCancellationReview(action,context){
 if(['nativeGroupReduce','nativeGroupClose','nativeTargetExit','nativeUnitEntry'].includes(action.kind))return true;
 // Native price-only moves have a dedicated exact plan and confirmation
 // engine. The gesture itself can authorize it if Modify confirmation is off.
 if(action.kind==='nativeUnitMove')return false;
 if(action.kind==='modify'||action.kind==='breakeven'){const target=context.orders.find(o=>o.id===action.orderId);return !!target&&(target.parentOrderId!=null||target.linkedOrderId!=null);}
 if(action.kind!=='cancel')return false;
 const target=context.orders.find(o=>o.id===action.orderId);
 return !target||target.type===5||context.positions.length>0||target.parentOrderId!=null||target.linkedOrderId!=null||context.orders.some(o=>o.parentOrderId===target.id||o.linkedOrderId===target.id);
}
// A modify the provider answered with an explicit, parsed rejection
// (success:false and a non-zero error code in a normal provider response).
// This is NOT trusted as proof that nothing changed; it only makes the
// attempt eligible for the read-only "order is exactly unchanged" check below.
// Lost, malformed, HTTP-error and timeout outcomes never qualify.
function explicitModifyRejection(ack){
 const r=ack?.providerResult;
 return ack?.acknowledged===false&&ack.command?.route==='Order/modify'&&r?.kind==='provider-response'&&r.success===false&&Number.isInteger(r.errorCode)&&r.errorCode!==0;
}
function ordinaryPendingVerification(ack){
 const c=ack?.context,b=ack?.command?.body,route=ack?.command?.route;
 if(ack?.acknowledged!==true||!c||!b||c.positions.length||ack.command.protectedClose||b.stopLossBracket||b.takeProfitBracket)return false;
 if(route==='Order/place')return c.orders.length===0&&[1,4].includes(b.type);
 if(!['Order/modify','Order/cancel'].includes(route)||c.orders.length!==1)return false;
 const o=c.orders[0];
 return o.id===b.orderId&&o.accountId===c.accountId&&o.contractId===c.contractId&&[1,4].includes(o.type)&&[1,6].includes(o.status)&&o.fillVolume===0&&o.parentOrderId==null&&o.linkedOrderId==null;
}
// Fixed words for the stream-first entry check (diagnostics only).
function streamCheckWord(r){
 const st=r?.status;
 if(st==='matched')return 'matched';if(st==='authority off')return 'authority-off';if(st==='no watermark')return 'no-watermark';
 if(st==='no complete events in time')return 'no-events';if(st==='stream book differs')return 'book-differs';
 if(st==='expected book invalid')return 'expected-invalid';if(typeof st==='string'&&st.startsWith('receipt '))return 'receipt-differs';
 return 'unavailable';
}
function createPracticeExecution({verifyCoordinatedStreamOnly,verifyNativeEntryStreamOnly,verifyNativeMoveStreamOnly,read,send,readOrderEvidence,readReductionEvidence,readProtectedCloseEvidence,readCoordinatedTerminalEvidence,readEarlyReductionEvidence,coordinatedBaseline,confirmCoordinatedState,nativeReviewedFast,verifyReviewedParents,nativeEntryBaseline,nativeFlatPreviewProof,onNativeVerified,readNativeEntryParent,readNativeUnitEvidence,verifyNativeUnit,confirmNativeUnitState,verifyNativeClose,confirmNativeMoveState,verifyNativeMoveParents,nativeFastPreflight,verifyNativeMoveStream,verifyNativeExecutionStream,nativePreviewBaseline,readNativeRecheck,admitNativeBatch,nativeSnapshotEvidence=false,closeTerminalReceipt,closeReadDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),authorizeMutation,beforeSend,onAcknowledged,onVerified,makeTag,observePreflight,observeReceipt,getTrailMarketPrice,getCloseMarketObservation,getCloseQuoteObservation,getTraceOperation,fastPreflight,fastPreflightStatus,continuationCandidate,isChain=()=>false,recovery=null,durable=false,signal,now=Date.now,clock=()=>performance.now()}){
 if(typeof read!=='function'||typeof send!=='function')fail('Direct device adapter required.');
 let coordinatedAccounts=null,pending=null,batchReview=null,busy=false,uncertain=!!recovery,ack=recovery,diagnostic=null,flatReview=null,suspectAttempt=null,nativeSnapshotChecked=null,streamOnlyVerified=null;
 const active=()=>!signal?.aborted;
 const ready=()=>{if(!active()||busy||uncertain)fail('Practice execution locked.');};
 function resetAttempt(){pending=null;batchReview=null;diagnostic=null;flatReview=null;}
 function prepare(action,context){
  if(['place','protectedAdd','nativeUnitEntry'].includes(action.kind)&&makeTag)action={...action,customTag:makeTag()};
  const command=preparePracticeCommand(action,context);
  if(action.kind==='place'&&makeTag&&!command.body.customTag)fail('Unique Practice order identity unavailable.');
  return {action,command};
 }
 function review(action,command,context){
  const body={...command.body};for(const key of ['stopLossBracket','takeProfitBracket'])if(body[key])body[key]=Object.freeze({...body[key]});
  const ticket=Object.freeze({route:command.route,body:Object.freeze(body),...(command.protectedClose===true?{protectedClose:true}:{}),...(command.nativeGroupClose===true?{nativeGroupClose:true}:{}),...(command.nativeTargetExit===true?{nativeTargetExit:true}:{}),...(command.nativeUnitEntry===true?{nativeUnitEntry:true}:{}),...(command.nativeUnitMove===true?{nativeUnitMove:true}:{}),...(typeof command.legDiscovery==='string'?{legDiscovery:command.legDiscovery}:{})});
  pending={ticket,action:{...action},safetyReview:requiresCancellationReview(action,context),fingerprint:snapshotFingerprint(context,action),until:now()+PREVIEW_MS,...(((command.nativeUnitMove===true||command.nativeTargetExit===true)&&confirmNativeMoveState||command.nativeUnitEntry===true&&confirmNativeUnitState)?{nativeContext:context}:{})};
  return ticket;
 }
 async function preview(action){
  ready();busy=true;resetAttempt();
  try{
   // Native entry preview may reuse a recent complete direct book solely
   // to construct its reviewed ticket. Confirmation still checks exact
   // parents and a fresh complete provider account/contract book.
   const native=action?.kind==='nativeUnitEntry',coreStarted=clock();
   const baseline=native&&confirmNativeUnitState?nativeEntryBaseline?.()??null:null;
   const context=baseline??await read();
   if(!active())fail('Practice execution cancelled.');
   const prepared=prepare(action,context);
   if((prepared.command.nativeGroupClose===true||prepared.command.nativeTargetExit===true||prepared.command.nativeUnitMove===true)&&await verifyNativeClose?.(context,{nativeMove:prepared.command.nativeUnitMove===true,nativeTarget:prepared.command.nativeTargetExit===true})!==true)fail('Native group parent evidence or account state changed. No order sent.');
   // A freshly read whole-account flat book has no filled parents to
   // look up. Reuse the existing exact native stream proof for the preview
   // comparison only. Confirmation must acquire and revalidate its own
   // candidate, or perform the unchanged independent REST fallback.
   let flatProof=false;
   if(prepared.command.nativeUnitEntry===true&&!baseline&&!recovery&&durable&&confirmNativeUnitState&&verifyReviewedParents&&context.orders.length===0&&context.positions.length===0){
    try{const proof=nativeFlatPreviewProof?.(context);flatProof=proof?.context===context&&proof.valid()===true;}catch{}
   }
   if(prepared.command.nativeUnitEntry===true&&!baseline&&!flatProof&&await verifyNativeUnit?.(context)!==true)fail('Native unit parent evidence or account state changed. No order sent.');
   const ticket=review(prepared.action,prepared.command,context);
   if(native)tradingTrace.record('preview-core',{operation:getTraceOperation?.(),stage:'native-preview-core',durationMs:Math.max(0,clock()-coreStarted),source:baseline?'reviewed-rest':flatProof?'websocket-anchored':'rest'});
   return ticket;
  }finally{busy=false;}
 }
 // This plan is reviewed once; it is not a provider payload. Each
 // individual step still uses the existing direct preflight, durable
 // marker, exact child verification and second whole-account snapshot.
 async function previewNativeMove(action){
  ready();busy=true;resetAttempt();
  try{
   // Preview is a pure plan when a recent complete matching book exists.
   // Confirmation, not constructing a ticket, verifies historical parents
   // and current state. Without the dedicated confirmation adapter retain
   // the existing generic preview validation.
   const baseline=confirmNativeMoveState?nativePreviewBaseline?.(action)??null:null;
   const context=baseline??await read();
   if(!active()||context.activeContract!==true||!practiceEligibility(context.accounts,context.accountId))fail(nativeUnitMove.MOVE_REJECTIONS.book);
   const plan=nativeUnitMove.planBatchMove(context,action);
   if(!plan.steps)fail(plan.reason);
   if(!confirmNativeMoveState&&await verifyNativeClose?.(context,{nativeMove:true})!==true)fail(nativeUnitMove.MOVE_REJECTIONS.parents);
   if(plan.steps.length===1){
    const step=plan.steps[0].action,command=preparePracticeCommand(step,context);
    return review(step,command,context);
   }
   const ticket=Object.freeze({nativeBatchMove:true,route:'Order/modify',body:Object.freeze({...plan.steps[0].body}),nativeUnitMove:true,protectedClose:true,
    moveQuantity:action.moveQuantity,exitKind:action.exitKind,previousPrice:action.previousPrice,newPrice:action.price,
    steps:Object.freeze(plan.steps.map(step=>Object.freeze({orderId:step.body.orderId,previousPrice:step.action.previousPrice,newPrice:step.action.price})))});
   // Preserve the already reviewed first-step fingerprint and expiry.
   // Confirmation still performs its own fresh whole-book and parent reads.
   const first=plan.steps[0].action;
   review(first,preparePracticeCommand(first,context),context);
   batchReview={ticket,plan,tickSize:context.tickSize,until:pending.until,firstReview:pending};
   pending=null;
   return ticket;
  }finally{busy=false;}
 }
 async function confirmNativeMoveBatch(ticket){
  ready();const entry=batchReview;batchReview=null;pending=null;
  if(!entry||entry.ticket!==ticket||now()>=entry.until)fail('Practice confirmation expired.');
  const {plan,tickSize}=entry,totalSteps=plan.steps.length;
  let budgetAdmission=null;
  if(admitNativeBatch){
   busy=true;
   try{budgetAdmission=await admitNativeBatch({steps:totalSteps,groups:plan.allocation.positionQuantity});}finally{busy=false;}
   if(!active()||now()>=entry.until)fail('Practice confirmation expired.');
   if(budgetAdmission?.allowed===false){
    diagnostic={nativeUnitMove:true,nativeBatchMove:true,outcome:null,completedSteps:0,totalSteps,exactAmendmentVerified:false,batchStoppedReason:'request-budget',budgetAdmission};
    return {outcome:null,completedSteps:0,totalSteps,locked:false,reason:'request-budget'};
   }
  }
  const until=now()+45000;
  let completedSteps=0,reason=null,baseline=null,streamPreflightSteps=0,streamVerifiedSteps=0,streamOnlySteps=0;
  // Called only inside one exclusive browser submission guard. Each
  // acknowledged step owns a normal durable record until verified.
  // Reload/disconnect stops the in-memory batch; it is never replayed.
  for(const step of plan.steps){
   try{
    const mark=getTrailMarketPrice?.();
    if(!active()||now()>=until||!nativeUnitMove.batchMarketValid(plan,mark,tickSize))fail('Native batch expired or market changed.');
    // Do not repeat the complete preview network round trip for each step.
    // First use the exact user-reviewed fingerprint; later use the previous
    // step's independently verified second snapshot as the review baseline.
    // Neither baseline grants send authority: confirmPracticeCommand still
    // reads the current book, compares the fingerprint/command, checks every
    // native parent, reads another stable book, and rechecks the live price.
    let reviewed;
    diagnostic=null;flatReview=null;
    if(completedSteps===0){
     pending={...entry.firstReview,action:{...entry.firstReview.action,marketPrice:mark}};
     reviewed=pending.ticket;
    }else{
     if(nativeUnitMove.nativeMoveBook(baseline)?.key!==step.action.bookKey)fail('Native batch baseline changed.');
     const action={...step.action,marketPrice:mark};
     reviewed=review(action,preparePracticeCommand(action,baseline),baseline);
    }
    if(canonical(reviewed.body)!==canonical(step.body)||now()>=until||!nativeUnitMove.batchMarketValid(plan,getTrailMarketPrice?.(),tickSize))fail('Native batch state or market changed.');
    const submitted=await confirmPracticeCommand(reviewed,until);
    if(submitted.preflightSource==='websocket-anchored')streamPreflightSteps++;
    const verified=await reconcile({release:true});
    if(verified.verificationSource==='stream+rest'||verified.verificationSource==='stream')streamVerifiedSteps++;
    if(verified.verificationSource==='stream')streamOnlySteps++;
    if(verified.outcome!=='native-unit-moved'||verified.locked){reason='unverified-step';break;}
    completedSteps++;
    if(nativeUnitMove.nativeMoveBook(verified.state)?.key!==step.afterKey){reason='book-changed';break;}
    baseline=verified.state;
   }catch{reason=uncertain?'unverified-step':'preflight-stopped';break;}
  }
  pending=null;
  const outcome=completedSteps===totalSteps&&!reason?'native-batch-moved':null;
  const report={...(diagnostic??{}),nativeUnitMove:true,nativeBatchMove:true,outcome,completedSteps,totalSteps,exactAmendmentVerified:!!outcome,batchStoppedReason:reason,streamPreflightSteps,streamVerifiedSteps,streamOnlySteps,...(budgetAdmission?{budgetAdmission}:{})};
  diagnostic=report;
  return {outcome,completedSteps,totalSteps,locked:uncertain,reason};
 }
 // One explicit close gesture holds the existing exclusive device reservation.
 // No direct position-close, opposite entry, orphan cleanup, retry, or replay.
 // Each completed step must independently prove the exact sibling cancellation
 // and unchanged survivors before a subsequent unit is even considered.
 async function closeNativePosition(request){
  ready();resetAttempt();
  if(!request||!id(request.positionId)||!Number.isSafeInteger(request.quantity)||request.quantity<1||request.quantity>3||typeof request.bookKey!=='string')fail('Invalid native close request.');
  const totalSteps=request.quantity,until=now()+45000;
  let completedSteps=0,reason=null,baseline;
  busy=true;
  try{baseline=await read();}finally{busy=false;}
  const first=nativeCloseRequest(nativeCloseState(baseline,getTrailMarketPrice?.())??{});
  if(!first||first.positionId!==request.positionId||first.quantity!==totalSteps||first.bookKey!==request.bookKey)fail('Native close book changed. No order sent.');
  for(let i=0;i<totalSteps;i++){
   try{
    if(!active()||now()>=until)fail('Native close expired.');
    // The managed display may still be catching up after the preceding
    // verified step. Do not bypass its readiness or send into stale scope.
    // Bound the wait within the same explicit close gesture and reservation.
    let mark=getTrailMarketPrice?.();
    if(i>0&&!Number.isFinite(mark)){
     for(let waits=0;waits<48&&active()&&now()+250<until&&!Number.isFinite(mark);waits++){
      await closeReadDelay(250);mark=getTrailMarketPrice?.();
     }
    }
    if(!active()||now()>=until)fail('Native close expired.');
    const display=nativeCloseState(baseline,mark);
    const action=display&&nativeCloseUnitAction(display);
    if(!action||action.positionId!==request.positionId||display.position.quantity!==totalSteps-i)fail('Native close book or market changed.');
    const ticket=review(action,preparePracticeCommand(action,baseline),baseline);
    await confirmPracticeCommand(ticket,until,baseline);
    let verified=await reconcile({release:true});
    // The first provider read may precede the terminal target/sibling events.
    // One bounded read-only recheck of this exact acknowledged attempt; never
    // resend an amendment or proceed unless the strict verifier releases it.
    if(verified.locked&&!verified.outcome&&nativeGroupClose.nativeTarget(ack)&&ack.acknowledged===true&&active()&&now()+150<until){
     await closeReadDelay(150);
     if(active()&&now()<until)verified=await reconcile({release:true});
    }
    // A fill can take longer than both initial reads. Wait for the exact
    // terminal pair receipt (local observation only, no network polling).
    // The receipt merely wakes a final authoritative read. Never resume
    // this batch after its bounded lifetime, or retry any mutation.
    if(verified.locked&&!verified.outcome&&typeof closeTerminalReceipt==='function'&&nativeGroupClose.nativeTarget(ack)&&ack.acknowledged===true){
     const attempt=ack,waitUntil=Math.min(until,now()+12000);
     for(let waits=0;waits<=120&&active()&&ack===attempt&&now()<waitUntil;waits++){
      let receipt=null;try{receipt=closeTerminalReceipt(attempt);}catch{}
      if(receipt){tradingTrace.record('receipt-wake');verified=await reconcile({release:true});break;}
      if(waits===120||now()+100>=waitUntil)break;
      await closeReadDelay(100);
     }
    }
    if(verified.outcome!=='native-target-filled'||verified.locked){reason='unverified-step';break;}
    completedSteps++;
    baseline=verified.state;
    if(completedSteps===totalSteps&&(baseline.positions.length||baseline.orders.length)){reason='book-changed';break;}
   }catch{reason=uncertain?'unverified-step':'preflight-stopped';break;}
  }
  pending=null;
  const outcome=completedSteps===totalSteps&&!reason?'native-position-closed':null;
  diagnostic={...(diagnostic??{}),nativeCloseBatch:true,outcome,completedSteps,totalSteps,batchStoppedReason:reason};
  return {outcome,completedSteps,totalSteps,locked:uncertain,reason};
 }
 // Explicit one-unit Practice experiment. The shared reservation spans
 // the entire dispatch, including the durable outcomes of all requests.
 async function coordinatedCloseExperiment(request){
  ready();resetAttempt();
  if(!durable||typeof beforeSend!=='function'||typeof onAcknowledged!=='function'||typeof authorizeMutation!=='function'||!request||!id(request.positionId)||typeof request.bookKey!=='string')fail('Coordinated Practice close unavailable.');
  busy=true;
  try{
   const started=clock(),deadline=now()+PREVIEW_MS;
   // E26 accepted full two-pair close. Normal gestures carry the same
   // exact reviewed native book key; finite scenarios additionally fence
   // the complete account book. No new send authority or larger scope.
   const fullQuantity=request.retireTargetId==null&&request.quantity===2?2:1;
   if(Object.hasOwn(request,'quantity')&&request.quantity!==(request.retireTargetId==null?fullQuantity:1))fail('Coordinated close quantity changed. No order sent.');
   const matches=c=>{
    if(!c||!practiceEligibility(c.accounts,c.accountId)||c.activeContract!==true||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(c.contractId)||Object.hasOwn(request,'scenarioBookKey')&&scenarioBookKey(c)!==request.scenarioBookKey)return false;
    const view=nativeCloseState(c,null);
    return !!view&&view.position.quantity===(request.retireTargetId==null?fullQuantity:2)&&view.position.providerId===request.positionId&&nativeCloseBookKey(view.position,view.orders)===request.bookKey;
   };
   // A recent direct full book is only the reviewed baseline, never the
   // authority to send. Recheck the exact filled parents and a new complete
   // provider book (including account eligibility and contract metadata).
   // Cold paths retain the original two full reads.
   let baseline=null;try{baseline=coordinatedBaseline?.()??null;}catch{}
   let context,preflightSource='rest',stream=null;
   if(!recovery&&typeof confirmCoordinatedState==='function'&&matches(baseline)){
    if(typeof verifyReviewedParents==='function'){
     try{stream=await nativeReviewedFast?.(baseline)??null;if(stream?.context!==baseline||stream?.valid()!==true)stream=null;}catch{stream=null;}
     if(stream){
      if(!await verifyReviewedParents(baseline,'coordinated'))fail('Coordinated close parent evidence changed. No order sent.');
      if(!stream.valid())stream=null;
     }
    }
    if(stream){context=baseline;preflightSource='websocket-anchored';}
    else{
     context=await confirmCoordinatedState(baseline);
     if(!matches(context)||exactNativeFingerprint(context)!==exactNativeFingerprint(baseline))fail('Coordinated close protection changed. No order sent.');
     preflightSource='reviewed-rest';
    }
   }else{
    context=await read();
    if(!matches(context))fail('Coordinated close book changed. No order sent.');
    if(await verifyNativeClose?.(context)!==true)fail('Coordinated close protection changed. No order sent.');
   }
   if(!active()||now()>=deadline)fail('Coordinated close review expired. No order sent.');
   const stateDone=clock();let authorizedAt=null,dispatchAt=null,marked=false;
   const result=await dispatchCoordinatedClose({context,reviewedKey:exactNativeFingerprint(context),retireTargetId:request.retireTargetId??null,fullQuantity,active:()=>active()&&(marked||now()<deadline),authorize:async()=>{
     const allowed=await authorizeMutation();authorizedAt=clock();
     if(allowed!==true||now()>=deadline)return false;
     // Losing the stream proof before persistence requires fresh independent
     // corroboration of the identical plan, never a different mutation.
     if(stream&&!stream.valid()){
      const latest=await confirmCoordinatedState(baseline);
      if(!matches(latest)||exactNativeFingerprint(latest)!==exactNativeFingerprint(context))fail('Coordinated close protection changed. No order sent.');
      preflightSource='reviewed-rest';authorizedAt=clock();
     }
     return active()&&now()<deadline;
    },now,
    persist:record=>{
     const next=coordinatedRecoveryRecord(record);
     if(!marked){beforeSend(next);marked=true;uncertain=true;dispatchAt=clock();}
     else onAcknowledged(next);
     ack=next;
     return true;
    },send:(route,body)=>send(route,body,signal)});
   const finished=clock(),timings={stateMs:Math.round(stateDone-started),authorizationMs:Math.round(authorizedAt-stateDone),providerMs:Math.round(finished-dispatchAt),totalMs:Math.round(finished-started)};
   // Reviewed account rows for a stream-first check (the durable record keeps none).
   coordinatedAccounts=ack?{ack,accounts:Array.isArray(context.accounts)?context.accounts.map(a=>({...a})):null}:null;
   diagnostic={action:result.record.requests[0].route,nativeGroupClose:true,coordinatedClose:true,requestResults:result.record.results,storageFailed:result.storageFailed,acknowledged:ack?.acknowledged===true,previousQuantity:context.positions[0].size,preflightSource};
   if(result.storageFailed)fail('Coordinated close recovery storage failed. Check TopstepX; do not repeat.');
   return {acknowledged:ack?.acknowledged===true,requestResults:result.record.results,timings,preflightSource};
  }finally{busy=false;}
 }
 async function confirmPracticeCommand(ticket,batchUntil=Infinity,closeBaseline=null){
  ready();const entry=pending;pending=null;
  if(!entry||entry.ticket!==ticket||now()>=Math.min(entry.until,batchUntil))fail('Practice confirmation expired.');
  busy=true;
  try{
   const started=clock(),deadline=Math.min(entry.until,batchUntil);
   // Reuse only the exact reviewed direct context and an unchanged healthy
   // stream. Re-read every filled native parent. The same candidate is
   // checked after browser authorization and immediately before durable send.
   // Failure of stream proof before send falls back to fresh direct REST.
   if(entry.ticket.nativeUnitMove===true&&entry.nativeContext&&typeof verifyNativeMoveParents==='function'){
    let fast=null;try{fast=nativeFastPreflight?.(entry.nativeContext,entry.action)??null;if(fast?.valid()!==true)fast=null;}catch{fast=null;}
    if(fast&&snapshotFingerprint(fast.context)===entry.fingerprint){
     const command=preparePracticeCommand(entry.action,fast.context);
     if(canonical(command)!==canonical(ticket))fail('Account or order state changed. Review again.');
     if(!await verifyNativeMoveParents(fast.context))fail('Native group parent evidence or account state changed. No order sent.');
     if(!active()||now()>=deadline)fail('Practice confirmation expired.');
     if(fast.valid()){
      const submitted=await sendValidated(command,fast.context,deadline,started,clock(),undefined,fast.valid);
      if(!submitted.fastFallback)return {...submitted,preflightSource:'websocket-anchored',fastAnchorSource:'native-direct'};
     }
    }
   }
   if(!recovery&&entry.ticket.nativeUnitEntry===true&&entry.nativeContext&&typeof verifyReviewedParents==='function'){
    let stream=null;
    try{stream=await nativeReviewedFast?.(entry.nativeContext)??null;if(stream?.context!==entry.nativeContext||stream?.valid()!==true)stream=null;}catch{stream=null;}
    if(stream&&snapshotFingerprint(stream.context)===entry.fingerprint){
     const command=preparePracticeCommand(entry.action,stream.context);
     if(canonical(command)!==canonical(ticket))fail('Account or order state changed. Review again.');
     if(!await verifyReviewedParents(stream.context,'entry'))fail('Native unit parent evidence or account state changed. No order sent.');
     if(!active()||now()>=deadline)fail('Practice confirmation expired.');
     if(stream.valid()){
      const submitted=await sendValidated(command,stream.context,deadline,started,clock(),undefined,stream.valid);
      if(!submitted.fastFallback)return {...submitted,preflightSource:'websocket-anchored',fastAnchorSource:stream.source??'native-direct'};
     }
    }
   }
   // Native price moves and fixed TP exits have a full reviewed book. Read
   // exact filled parents against it, then one new complete provider book.
   // The unchanged whole-book fingerprint is mandatory; no stale authorization.
   const checkedNative=(entry.ticket.nativeUnitMove===true||entry.ticket.nativeTargetExit===true&&closeBaseline===null)&&!!entry.nativeContext&&typeof confirmNativeMoveState==='function';
   const checkedUnit=entry.ticket.nativeUnitEntry===true&&!!entry.nativeContext&&typeof confirmNativeUnitState==='function';
   // The whole-close gesture already owns a complete direct baseline (or
   // the preceding unit's independently verified survivor book). Verify
   // its exact filled parents and then read a fresh complete account book,
   // instead of taking a second full baseline before those checks.
   const checkedClose=entry.ticket.nativeTargetExit===true&&closeBaseline!==null&&typeof confirmNativeMoveState==='function'&&snapshotFingerprint(closeBaseline)===entry.fingerprint;
   const context=await (checkedClose?confirmNativeMoveState(closeBaseline):checkedNative?confirmNativeMoveState(entry.nativeContext):checkedUnit?confirmNativeUnitState(entry.nativeContext):read()),stateDone=clock();
   if(!active()||now()>=Math.min(entry.until,batchUntil))fail('Practice confirmation expired.');
   if(!context)fail('Native group parent evidence or account state changed. No order sent.');
   const command=preparePracticeCommand(entry.action,context);
   try{observePreflight?.(context);}catch{}
   if(snapshotFingerprint(context,entry.action)!==entry.fingerprint||canonical(command)!==canonical(ticket)||!entry.safetyReview&&requiresCancellationReview(entry.action,context))fail('Account or order state changed. Review again.');
   if(!checkedNative&&!checkedClose&&(command.nativeGroupClose===true||command.nativeTargetExit===true||command.nativeUnitMove===true)&&await verifyNativeClose?.(context,{nativeMove:command.nativeUnitMove===true,nativeTarget:command.nativeTargetExit===true})!==true)fail('Native group parent evidence or account state changed. No order sent.');
   if(!checkedUnit&&command.nativeUnitEntry===true&&await verifyNativeUnit?.(context)!==true)fail('Native unit parent evidence or account state changed. No order sent.');
   const fixedDrop=entry.action.kind==='nativeTargetExit'&&Object.hasOwn(entry.action,'bookKey')&&Object.hasOwn(entry.action,'dragPrice');
   return await sendValidated(command,context,Math.min(entry.until,batchUntil),started,stateDone,undefined,undefined,undefined,closeBaseline!==null,fixedDrop);
  }finally{busy=false;}
 }
 // The guard owns the exclusive submission lock for the entire direct path.
 // A single freshly validated snapshot is sufficient when there is no human
 // pause. Mandatory review falls back to a ticket, never to a second send.
 async function submitDirect(action,getPreferences){
  ready();
  if(!directAction(action)||typeof getPreferences!=='function'||!skipPracticeConfirmation(action,getPreferences(),false))fail('Direct Practice action unavailable.');
  action={...action};
  busy=true;resetAttempt();
  try{
   const started=clock(),until=now()+PREVIEW_MS;
   // Only an explicitly opted-in, short-lived, complete anchored book may
   // avoid preflight. A failed candidate is never a provider mutation.
   let fast=null,preparedFast=null;
   try{fast=fastPreflight?.(action)??null;if(fast?.valid()&&ordinaryFastAction(action,fast.context))preparedFast=prepare(action,fast.context);}catch{fast=null;}
   if(fast&&preparedFast&&!requiresCancellationReview(preparedFast.action,fast.context)){
    const allowed=()=>skipPracticeConfirmation(preparedFast.action,getPreferences(),false);
    if(!allowed())fail('Practice confirmation preference changed. Review again.');
    const result=await sendValidated(preparedFast.command,fast.context,until,started,clock(),allowed,fast.valid);
    if(!result.fastFallback)return {...result,preflightSource:'websocket-anchored',fastAnchorSource:fast.source??'direct'};
   }
   const fallbackReason=fastPreflightStatus?.()??null;
   const context=await read(),stateDone=clock();
   if(!active()||now()>=until)fail('Practice confirmation expired.');
   const prepared=prepare(action,context);
   // Shadow comparison only: telemetry can never authorize or obstruct a send.
   try{observePreflight?.(context);}catch{}
   const safetyReview=requiresCancellationReview(prepared.action,context);
   const allowed=()=>skipPracticeConfirmation(prepared.action,getPreferences(),safetyReview);
   if(!allowed())return {reviewTicket:review(prepared.action,prepared.command,context)};
   const result=await sendValidated(prepared.command,context,until,started,stateDone,allowed);
   return fastPreflight?{...result,preflightSource:'rest',...(fallbackReason?{fastFallbackReason:fallbackReason}:{})}:result;
  }finally{busy=false;}
 }
 // One active mutation at a time. Only a precisely corroborated, ordinary
 // same-order successor may overtake read-only verification.
 function canContinue(action){
  if(!active()||busy||!uncertain||recovery||suspectAttempt===ack||!ordinaryPendingVerification(ack)||typeof continuationCandidate!=='function')return false;
  try{return !!continuationCandidate(ack,action);}catch{return false;}
 }
 async function submitContinuation(action,getPreferences){
  if(!canContinue(action)||!directAction(action)||!['modify','cancel'].includes(action.kind)||typeof getPreferences!=='function'||!skipPracticeConfirmation(action,getPreferences(),false))fail('Pending order continuation unavailable. No order sent.');
  const predecessor=ack,candidate=continuationCandidate(predecessor,action);
  const stillValid=()=>ack===predecessor&&suspectAttempt!==predecessor&&candidate?.valid()===true;
  if(!candidate||!stillValid())fail('Pending order changed. No order sent.');
  action={...action};busy=true;resetAttempt();
  try{
   const started=clock(),until=now()+PREVIEW_MS,prepared=prepare(action,candidate.context);
   const allowed=()=>skipPracticeConfirmation(prepared.action,getPreferences(),false);
   if(requiresCancellationReview(prepared.action,candidate.context)||!ordinaryFastAction(action,candidate.context)||!allowed())fail('Pending order continuation unavailable. No order sent.');
   const result=await sendValidated(prepared.command,candidate.context,until,started,clock(),allowed,stillValid,candidate.proof);
   if(result.fastFallback)fail('Pending order changed. No order sent.');
   return {...result,preflightSource:'websocket-chain'};
  }finally{busy=false;}
 }
 async function sendValidated(command,context,until,started,stateDone,allowDirect,validateFast,predecessorProof,wholeClose=false,fixedDrop=false){
   // Verify the current RR browser grant before creating a durable attempt.
   // A denial here is known not to have reached the provider.
   const authStarted=clock();
   if(authorizeMutation){
    if(await authorizeMutation()!==true)fail('Practice browser authorization unavailable.');
    if(!active()||now()>=until)fail('Practice confirmation expired.');
   }
   // Once sent, a network error or cancellation is not proof of rejection.
   // Never replay the request; even an acknowledged request needs fresh state.
   if(!active()||now()>=until)fail('Practice confirmation expired.');
   if(allowDirect&&!allowDirect())fail('Practice confirmation preference changed. Review again.');
   if(validateFast){let valid=false;try{valid=validateFast()===true;}catch{}if(!valid)return {fastFallback:true};}
   const authDone=clock();
   if(command.nativeUnitMove===true&&!nativeUnitMove.movePriceValid(context,command.body,getTrailMarketPrice?.()))fail('Native split market or price changed. No order sent.');
   if(command.legDiscovery==='exit'&&!legDiscovery.legExitPriceValid(context,command.body,getTrailMarketPrice?.()))fail('Leg exit market or price changed. No order sent.');
   if(wholeClose&&command.nativeTargetExit===true){
    // A Close position gesture authorizes a bounded market-relative limit,
    // not a fixed chart-drag price. Recalculate once, after authorization,
    // before the durable marker; never amend again after a send.
    const lastMark=getTrailMarketPrice?.();
    if(!Number.isFinite(lastMark)||lastMark<=0)fail('Native close market unavailable. No order sent.');
    let rawQuote=null;try{rawQuote=getCloseQuoteObservation?.();}catch{}
    const quote=freshExecutableQuote(rawQuote,context.contractId,now());
    const mark=quote?(context.positions[0]?.type===1?quote.bid:quote.ask):lastMark;
    const display=nativeCloseState(context,mark),latest=display&&nativeCloseUnitAction(display);
    if(!latest||latest.orderId!==command.body.orderId)fail('Native close book or market changed. No order sent.');
    const refreshed=preparePracticeCommand(latest,context);
    if(refreshed.route!==command.route||refreshed.body.accountId!==command.body.accountId||refreshed.body.orderId!==command.body.orderId||!nativeGroupClose.targetPriceValid(context,refreshed.body,mark))fail('Native close target changed. No order sent.');
    let observation=null,operation;try{observation=getCloseMarketObservation?.();operation=getTraceOperation?.();}catch{}
    const age=observation?.contractId===context.contractId&&observation.price===lastMark&&Number.isFinite(observation.receivedAt)&&Number.isFinite(observation.observedAt)?Math.max(now()-observation.receivedAt,now()-observation.observedAt):undefined;
    tradingTrace.record('market',{operation,action:'close',order:command.body.orderId,marketPrice:mark,lastPrice:lastMark,marketAgeMs:quote?quote.ageMs:Number.isFinite(age)&&age>=0?age:undefined,bid:quote?.bid,ask:quote?.ask,limitPrice:refreshed.body.limitPrice,previousLimitPrice:command.body.limitPrice,source:quote?'bid-ask':'last-price'});
    command=refreshed;
   }else if(command.nativeTargetExit===true){
    const mark=getTrailMarketPrice?.();
    if(fixedDrop?!nativeGroupClose.targetGroup(context,command.body):!nativeGroupClose.targetPriceValid(context,command.body,mark))fail('Native target limit or current market changed. No order sent.');
    // Observe the quote independently. Never reprice a fixed drag.
    try{
     const quote=freshExecutableQuote(getCloseQuoteObservation?.(),context.contractId,now());
     tradingTrace.record('market',{operation:getTraceOperation?.(),action:'nativeTargetExit',order:command.body.orderId,
      marketPrice:mark,bid:quote?.bid,ask:quote?.ask,marketAgeMs:quote?.ageMs,limitPrice:command.body.limitPrice,source:quote?'bid-ask':'last-price'});
    }catch{}
   }
  // A resting stop must stay on the protective side of the last price: a sell
  // stop below it, a buy stop above it. The provider rejects anything else
  // (incident 2026-12-18). Refuse locally with no request; no market price
  // available means no local verdict and the provider remains authoritative.
  if(command.route==='Order/modify'&&Number.isFinite(command.body?.stopPrice)){
   const target=context.orders?.find(o=>o.id===command.body.orderId),mark=getTrailMarketPrice?.();
   if(target?.type===4&&[0,1].includes(target.side)&&positive(mark)&&(target.side===1?command.body.stopPrice>=mark:command.body.stopPrice<=mark))fail('Stop price is on the wrong side of the market. No order sent.');
  }
   if(bracketRequested(command)&&!bracketEntryPriceValid(command.body,getTrailMarketPrice?.(),command.nativeUnitEntry===true?{tickSize:context.tickSize}:undefined))fail('Bracket entry price or market changed. No order sent.');
   const sentAt=now();
   let trailExpectedTicks;
   if(isTrailingMutation(command)){
    const facts=trailingFacts(command,context);
    trailExpectedTicks=facts?trailLevelTicks(facts.level,getTrailMarketPrice?.(),facts.side,context.tickSize):null;
    if(trailExpectedTicks===null)fail('Trailing stop market or initial level changed. No order sent.');
   }
   const attempt={command,context,sentAt,orderId:command.body.orderId??null,acknowledged:false,...(trailExpectedTicks!==undefined?{trailExpectedTicks}:{})};
   beforeSend?.(attempt,predecessorProof);
   uncertain=true;ack=durable?attempt:null;
   let response;
   const sendStarted=clock();
   try{response=await send(command.route,{...command.body},signal);}
   catch(error){
    const providerResult=safeMutationDiagnostic(error instanceof PracticeMutationFault?error.report:mutationDiagnostic('transport-error',null,null));
    if(durable){ack={...attempt,providerResult};onAcknowledged?.(ack);}
    fail('Order outcome unknown. Reconcile in TopstepX before continuing.');
   }
   const responseDone=clock();
   const acknowledged=response?.success===true&&response.errorCode===0&&(command.route!=='Order/place'||id(response.orderId));
   if(acknowledged||durable){ack={...attempt,orderId:command.route==='Order/place'&&id(response?.orderId)?response.orderId:attempt.orderId,acknowledged,...(!acknowledged?{providerResult:safeMutationDiagnostic(response?.providerResult)??mutationDiagnostic('provider-response',null,response)}:{})};if(durable)onAcknowledged?.(ack);}
   if(!acknowledged)fail('Order result not confirmed. Reconcile in TopstepX before continuing.');
   const elapsed=(a,b)=>Math.max(0,Math.round(b-a));
   return {acknowledged:true,orderId:command.route==='Order/place'?response.orderId:null,needsReconciliation:true,timings:{stateMs:elapsed(started,stateDone),authorizationMs:authorizeMutation?elapsed(authStarted,authDone):0,providerMs:elapsed(sendStarted,responseDone),totalMs:elapsed(started,clock())}};
 }
 // Ordinary verification is split into a read phase and an atomic
 // commit phase. A later submission can supersede a read, but not clear
 // or overwrite its durable predecessor record. Never reuse a stale read.
 const canReadPendingVerification=()=>active()&&!busy&&!recovery&&ordinaryPendingVerification(ack)&&typeof readOrderEvidence==='function';
 const currentVerification=result=>active()&&!busy&&result?.attempt===ack&&uncertain;
 async function readPendingVerification(){
  if(!canReadPendingVerification())fail('Practice verification unavailable.');
  const target=ack,stale=()=>ack!==target;
  const pair=await Promise.allSettled([Promise.resolve().then(()=>readOrderEvidence(target)),Promise.resolve().then(()=>read('reconcile'))]);
  if(!active())fail('Practice reconciliation unavailable.');
  if(stale())return {attempt:target,superseded:true};
  const failed=pair.find(p=>p.status==='rejected');if(failed){suspectAttempt=target;throw failed.reason;}
  let [evidence,state]=pair.map(p=>p.value);
  const expected=target.command.route==='Order/place'?'working':target.command.route==='Order/modify'?'modified':'cancelled';
  const candidate=reconciledOutcome(target,state,evidence),open=state?.orders?.find(o=>o.id===evidence?.id),unlinked=o=>!o||o.parentOrderId==null&&o.linkedOrderId==null;
  if(candidate!==expected||state.positions.length!==0||state.orders.length!==(expected==='cancelled'?0:1)||evidence?.fillVolume!==0||!unlinked(evidence)||!unlinked(open)||isChain()&&!finalChainOutcome(target,state,evidence,candidate)){
   // An authorization may be in flight but the successor has not been sent.
   // Immediately deny its last-moment validity check on a discrepancy.
   suspectAttempt=target;
   try{state=await read('reconcile');}catch(error){if(stale())return {attempt:target,superseded:true};throw error;}
  }
  if(!active())fail('Practice reconciliation unavailable.');
  if(stale())return {attempt:target,superseded:true};
  if(!practiceEligibility(state?.accounts,state?.accountId)||!contract(state.contractId)||!Array.isArray(state.orders)||!Array.isArray(state.positions))fail('Practice reconciliation unavailable.');
  const outcome=reconciledOutcome(target,state,evidence);
  if(!outcome||isChain()&&!finalChainOutcome(target,state,evidence,outcome))suspectAttempt=target;
  return {attempt:target,state,evidence,outcome};
 }
 function commitPendingVerification(result){
  if(!currentVerification(result)||result.superseded)return {superseded:true};
  const {state,evidence}=result;
  let outcome=result.outcome;
  if(isChain()&&!finalChainOutcome(ack,state,evidence,outcome))outcome=null;
  diagnostic=reconciliationDiagnostic(ack,state,outcome);
  try{diagnostic.streamReceipt=observeReceipt?.(ack)??null;}catch{}
  if(outcome){onVerified?.();uncertain=false;ack=null;}
  return {outcome,locked:uncertain};
 }
 // Explicit read-only reconciliation. An ambiguous send has no ack and
 // can never be released by this method. Even a matching result is only
 // released when the caller explicitly requests release.
 async function reconcile({release=false}={}){
  if(!active()||busy)fail('Practice execution locked.');
  busy=true;pending=null;let verificationStage='order-evidence';
  try{
   const evidenceRead=()=>nativeUnitEntry.nativeUnit(ack)?readNativeUnitEvidence?.(ack):protectedCloseAttempt(ack)?readProtectedCloseEvidence?.(ack):ack&&readOrderEvidence&&(ack.orderId!==null||ack.command.body.customTag)?readOrderEvidence(ack):null;
   let streamCheck=null;
   let evidence,state,nativeFirstBook=false,nativeExecutionFirstBook=false,nativeVerificationSource=null,nativeStreamProof=null,earlyReduction=null;
   if(nativeSnapshotEvidence&&!recovery&&ack?.coordinatedClose&&validCoordinatedRecovery(ack)&&ack.acknowledged===true&&nativeSnapshotChecked!==ack&&typeof readCoordinatedTerminalEvidence==='function'){
    // The two selected children need explicit terminal lookups. Any
    // survivor is already observed in the fresh complete active/suspended
    // book and must match the original exactly in both independent books.
    // Overlap independent reads, but retain the final corroborating read
    // after closing-order verification. No release from cached state.
    nativeSnapshotChecked=ack;
    // The independent closing-market receipt lookup has no dependency on
    // the selected-child terminal rows or first complete book. Start it
    // alongside them, but only when the exact post-send stream can identify
    // the closing order. Missing/late proof uses the usual ordered path.
    // Owner decision 2026-12-21: stream first, REST as the backup.
    let streamOnly=null;
    if(!verifyCoordinatedStreamOnly)streamCheck='unavailable';else if(!verifyNativeExecutionStream)streamCheck='no-stream';else if(isChain())streamCheck='chain';
    else if(coordinatedAccounts?.ack!==ack||!coordinatedAccounts.accounts)streamCheck='unavailable';
    else{try{streamOnly=await verifyCoordinatedStreamOnly(ack,coordinatedAccounts.accounts);}catch{streamOnly=null;}streamCheck=streamCheckWord(streamOnly);}
    // The stream proof must also pass the corroboration used later; else the
    // REST reads decide, exactly as before.
    let corroboratedStream=false;
    if(streamOnly?.status==='matched'&&streamOnly.state&&active()){try{corroboratedStream=verifyNativeExecutionStream(ack,streamOnly.state,streamOnly.evidence,streamOnly.reductionProof)?.status==='matched';}catch{}if(!corroboratedStream)streamCheck='not-corroborated';}
    if(corroboratedStream){
     state=streamOnly.state;evidence=streamOnly.evidence;earlyReduction=streamOnly.reductionProof;nativeExecutionFirstBook=true;streamOnlyVerified=ack;
    }else{
    const pair=await Promise.allSettled([Promise.resolve().then(()=>readCoordinatedTerminalEvidence(ack)),Promise.resolve().then(()=>read('reconcile')),Promise.resolve().then(()=>ack.command.route==='Position/partialCloseContract'?readEarlyReductionEvidence?.(ack)??null:null)]);
    if(pair[0].status==='rejected')throw pair[0].reason;
    verificationStage='account-snapshot';
    if(pair[1].status==='rejected')throw pair[1].reason;
    if(pair[2].status==='rejected')throw pair[2].reason;
    const [terminal,book,proof]=pair.map(r=>r.value);
    earlyReduction=proof;
    nativeExecutionFirstBook=ack.command.route==='Position/closeContract'||ack.command.route==='Position/partialCloseContract'&&proof?.status==='matched';
    state=book;
    const retired=new Set(ack.coordinatedClose.requests.slice(1).map(r=>r.body.orderId));
    evidence=Array.isArray(terminal)&&terminal.length===retired.size&&new Set(terminal.map(r=>r?.id)).size===retired.size&&terminal.every(r=>retired.has(r?.id))?[...terminal,...state.orders.filter(o=>!retired.has(o.id))]:null;
    }
   }else if(nativeSnapshotEvidence&&!recovery&&nativeUnitMove.nativeMove(ack)&&ack.acknowledged===true&&nativeSnapshotChecked!==ack){
    // Successful price-only moves keep EVERY original child working. The
    // complete Order/v2/query book already carries their exact identities,
    // prices, links, fill volumes and timestamps. No duplicate historical
    // read or second identical book on exact success. Unverified/terminal
    // cases keep the durable lock;
    // explicit subsequent reconciliation uses the existing exact reads.
    nativeSnapshotChecked=ack;nativeFirstBook=true;
    // Owner decision 2026-12-21: while stream verification is on and has not
    // stepped back, an exact post-send event plus a complete stream book that
    // equals the expected post-move book replaces this REST read. Anything
    // else (off, stale, missing, different) uses the REST book as before.
    let streamOnly=null;
    if(verifyNativeMoveStreamOnly){try{streamOnly=await verifyNativeMoveStreamOnly(ack);}catch{streamOnly=null;}}
    if(streamOnly?.status==='matched'&&streamOnly.state&&active()){state=streamOnly.state;streamOnlyVerified=ack;}
    else state=await read('reconcile');
    evidence=state.orders;
   }else if(nativeSnapshotEvidence&&!recovery&&ack?.acknowledged===true&&nativeSnapshotChecked!==ack&&nativeUnitEntry.nativeUnit(ack)&&typeof readNativeEntryParent==='function'){
    // Exact parent plus complete direct working book. Require the same
    // prior children again in the final independent book; use historical
    // evidence on the cold/early path, never infer terminal fills.
    nativeSnapshotChecked=ack;
    // Owner decision 2026-12-21: stream first. Exact post-send receipts for
    // the parent and both children plus a matching complete stream book
    // replace the parent lookup and REST book while the authority is active.
    let streamOnly=null;
    if(!verifyNativeEntryStreamOnly)streamCheck='unavailable';else if(!verifyNativeExecutionStream)streamCheck='no-stream';else if(isChain())streamCheck='chain';
    else{try{streamOnly=await verifyNativeEntryStreamOnly(ack);}catch{streamOnly=null;}streamCheck=streamCheckWord(streamOnly);}
    if(streamOnly?.status==='matched'&&streamOnly.state&&active()){
     state=streamOnly.state;evidence=streamOnly.evidence;streamOnlyVerified=ack;nativeExecutionFirstBook=true;
    }else{
    const pair=await Promise.allSettled([Promise.resolve().then(()=>readNativeEntryParent(ack)),Promise.resolve().then(()=>read('reconcile'))]);
    if(pair[0].status==='rejected')throw pair[0].reason;
    verificationStage='account-snapshot';
    if(pair[1].status==='rejected')throw pair[1].reason;
    const [entry,book]=pair.map(p=>p.value);
    state=book;
    const oldIds=new Set(ack.context.orders.map(o=>o.id));
    evidence={entry,protection:state.orders.filter(o=>oldIds.has(o.id))};
    if(!nativeUnitEntry.assessUnit(ack,state,evidence)){
     evidence=await evidenceRead();state=await read('reconcile');
    }else nativeExecutionFirstBook=true;
    }
   }else if(nativeSnapshotEvidence&&!recovery&&ack?.acknowledged===true&&nativeSnapshotChecked!==ack&&((nativeUnitEntry.nativeUnit(ack)&&typeof readNativeUnitEvidence==='function')||(nativeGroupClose.nativeTarget(ack)&&typeof readProtectedCloseEvidence==='function'))){
    // Overlap the first fresh complete account book with exact entry/exit
    // evidence, after the single acknowledged mutation. Keep the second
    // independent whole-account confirmation AFTER both reads. If the
    // overlapping observations disagree, restore the original ordered read.
    // Recovery and subsequent attempts retain the ordered path.
    nativeSnapshotChecked=ack;
    const pair=await Promise.allSettled([Promise.resolve().then(evidenceRead),Promise.resolve().then(()=>read('reconcile'))]);
    if(pair[0].status==='rejected')throw pair[0].reason;
    verificationStage='account-snapshot';
    if(pair[1].status==='rejected')throw pair[1].reason;
    [evidence,state]=pair.map(p=>p.value);
    if(!active())fail('Practice reconciliation unavailable.');
    if(!reconciledOutcome(ack,state,evidence))state=await read('reconcile');
   }else if(!recovery&&ordinaryPendingVerification(ack)&&readOrderEvidence&&(ack.orderId!==null||ack.command.body.customTag)){
    // Both requests start after acknowledgment. An ordinary pending-order
    // result must still match the exact order evidence AND the fresh account
    // book; unexpected fills, linkage, exposure or discrepancies cannot
    // release through this fast path. Keep the old ordered read for recovery.
    // allSettled also retains the read interlock until BOTH requests finish.
    const pair=await Promise.allSettled([Promise.resolve().then(evidenceRead),Promise.resolve().then(()=>read('reconcile'))]);
    const failed=pair.find(p=>p.status==='rejected');
    if(failed)throw failed.reason; // preserve the existing specific evidence/read error, after both reads settle
    [evidence,state]=pair.map(p=>p.value);
    const candidate=reconciledOutcome(ack,state,evidence);
    // If anything other than the expected ordinary pending result occurred,
    // preserve the original evidence-before-snapshot ordering. Never resend.
    const expected=ack.command.route==='Order/place'?'working':ack.command.route==='Order/modify'?'modified':'cancelled';
    const order=evidence,open=state?.orders?.find(o=>o.id===order?.id);
    const unlinked=o=>!o||o.parentOrderId==null&&o.linkedOrderId==null;
    if(candidate!==expected||state.positions.length!==0||state.orders.length!==(expected==='cancelled'?0:1)||order?.fillVolume!==0||!unlinked(order)||!unlinked(open)){
     state=await read('reconcile');
    }
   }else{
    evidence=await evidenceRead();
    verificationStage='account-snapshot';state=await read('reconcile');
   }
   verificationStage='validation';
   if(!active()||!practiceEligibility(state?.accounts,state?.accountId)||!contract(state.contractId)||!Array.isArray(state.orders)||!Array.isArray(state.positions))fail('Practice reconciliation unavailable.');
   let outcome=ack?reconciledOutcome(ack,state,evidence):null;
   // Only a normal first acknowledged entry/full-close with all exact
   // direct evidence can substitute a complete post-send receipt proof for
   // the duplicated book. No change to explicit recovery or mismatches.
   const corroborated=()=>{
    if(!nativeExecutionFirstBook||!verifyNativeExecutionStream||!active()||isChain())return false;
    let proof;try{proof=verifyNativeExecutionStream(ack,state,evidence,earlyReduction);}catch{}
    tradingTrace.record('native-execution-verification',{operation:getTraceOperation?.(),status:proof?.status==='matched'?'matched':proof?.status==='different'?'different':'unavailable',source:proof?.status==='matched'?(streamOnlyVerified===ack?'stream-only':'websocket-anchored'):'rest'});
    return proof?.status==='matched';
   };
   if(outcome==='native-unit-filled'&&corroborated())nativeVerificationSource=streamOnlyVerified===ack?'stream':'stream+rest';
   else if(outcome==='native-unit-filled'&&streamOnlyVerified===ack){
    // Stream proof not corroborated: REST is the backup, never a guess.
    streamOnlyVerified=null;streamCheck='not-corroborated';
    const [entry,confirmed]=await Promise.all([readNativeEntryParent(ack),read('reconcile')]);
    const oldIds=new Set(ack.context.orders.map(o=>o.id)),restEvidence={entry,protection:confirmed.orders.filter(o=>oldIds.has(o.id))};
    if(!active()||!practiceEligibility(confirmed.accounts,ack.context.accountId)||!nativeUnitEntry.assessUnit(ack,confirmed,restEvidence)||snapshotFingerprint(confirmed)!==snapshotFingerprint(state))outcome=null;
    state=confirmed;evidence=restEvidence;
   }
   else if(outcome==='native-unit-filled'){
    const confirmed=await read('reconcile');
    if(!active()||!practiceEligibility(confirmed.accounts,ack.context.accountId)||!nativeUnitEntry.assessUnit(ack,confirmed,evidence)||snapshotFingerprint(confirmed)!==snapshotFingerprint(state))outcome=null;
    state=confirmed;
   }
   if(outcome==='native-unit-moved'){
    // A stream-only state was already proven by the exact receipt against the
    // complete stream book (native one-sided-link matcher); keep that proof.
    if(streamOnlyVerified===ack)nativeStreamProof={status:'matched'};
    else if(nativeFirstBook&&verifyNativeMoveStream){try{nativeStreamProof=verifyNativeMoveStream(ack,state)??null;}catch{nativeStreamProof=null;}}
    // The successful mutation response plus a new complete provider book
    // with every exact child, requested price, unchanged net position and
    // zero unexpected fills is sufficient for this price-only action.
    // An event is useful corroboration, not a requirement to duplicate REST.
    // Explicit recovery retains the stronger historical/terminal checks.
    if(nativeFirstBook&&active()){
     nativeVerificationSource=streamOnlyVerified===ack&&nativeStreamProof?.status==='matched'?'stream':nativeStreamProof?.status==='matched'?'stream+rest':'rest-book';
    }else{
     const confirmed=await read('reconcile');
     if(!active()||!practiceEligibility(confirmed.accounts,ack.context.accountId)||!nativeUnitMove.assessMove(ack,confirmed,evidence)||snapshotFingerprint(confirmed)!==snapshotFingerprint(state))outcome=null;
     state=confirmed;nativeVerificationSource='exact-recovery';
    }
   }
   if(outcome==='native-target-filled'){
    verificationStage='terminal-confirmation';const confirmed=await read('reconcile');
    if(!active()||!practiceEligibility(confirmed.accounts,ack.context.accountId)||!nativeGroupClose.assessTarget(ack,confirmed,evidence)||snapshotFingerprint(confirmed)!==snapshotFingerprint(state))outcome=null;
    state=confirmed;
   }
   if(outcome==='protected-flat-confirmed'&&corroborated())nativeVerificationSource=streamOnlyVerified===ack?'stream':'stream+rest';
   else if(['protected-flat-confirmed','protected-reduced','protected-increased'].includes(outcome)){
    const confirmed=await read('reconcile');
    if(!active()||!practiceEligibility(confirmed.accounts,ack.context.accountId)||!(outcome==='protected-increased'?protectedIncreaseMatches(ack,confirmed,evidence):outcome==='protected-reduced'?protectedReductionMatches(ack,confirmed,evidence):protectedCloseTerminal(ack,confirmed,evidence,true)))outcome=null;
    state=confirmed;
   }
   // A partial close can change the remaining entry average (lot accounting).
   // Keep the exact protection checks, and require independent closing-trade
   // evidence before accepting a changed average. No additional mutation.
   if(!outcome&&protectedCloseAttempt(ack)&&ack.command.route==='Position/partialCloseContract'&&readReductionEvidence&&protectedReductionMatches(ack,state,evidence,true)){
    // A contradictory receipt is not a reason to try a different proof.
    // A missing receipt is not a contradiction; retain the existing cold
    // evidence path. In either case keep final full-book corroboration.
    const reduction=earlyReduction==='matched'||earlyReduction?.status==='matched'?true:earlyReduction==='conflict'?false:await readReductionEvidence(ack);
    if(active()&&reduction===true&&corroborated()){outcome='protected-reduced';nativeVerificationSource=streamOnlyVerified===ack?'stream':'stream+rest';}
    else if(active()&&reduction===true){
     const confirmed=await read('reconcile');
     if(active()&&practiceEligibility(confirmed.accounts,ack.context.accountId)&&protectedReductionMatches(ack,confirmed,evidence,true)&&snapshotFingerprint(confirmed)===snapshotFingerprint(state))outcome='protected-reduced';
     state=confirmed;
    }
   }
   if(!outcome&&!protectedCloseAttempt(ack)&&ack?.command.route==='Position/partialCloseContract'&&readReductionEvidence&&reductionMatches(ack,state)){
    const reduction=await readReductionEvidence(ack);
    if(active()&&reduction===true){
     // Evidence lookup is asynchronous: confirm that net exposure has not
     // changed in the meantime. Never release against the earlier snapshot.
     const confirmed=await read('reconcile');
     if(active()&&reductionMatches(ack,confirmed)&&snapshotFingerprint(confirmed)===snapshotFingerprint(state))outcome='reduced';
     state=confirmed;
    }
   }
   if(isChain()&&!finalChainOutcome(ack,state,evidence,outcome))outcome=null;
   diagnostic=ack?{...reconciliationDiagnostic(ack,state,outcome),...nativeGroupClose.targetDiagnostic(ack,state,evidence),...nativeUnitEntry.unitDiagnostic(ack,state,evidence),...nativeUnitMove.moveDiagnostic(ack,state,evidence),...(nativeUnitMove.nativeMove(ack)?{exactAmendmentVerified:outcome==='native-unit-moved',verifiedGroups:outcome==='native-unit-moved'?state.orders.length/2:null}:{}),...(nativeUnitEntry.nativeUnit(ack)?{verifiedGroups:outcome==='native-unit-filled'?state.orders.length/2:null,newNativePairVerified:outcome==='native-unit-filled'}:{}),...(nativeGroupClose.nativeTarget(ack)?{requestedQuantity:1,singlePairExitObserved:outcome==='native-target-filled',verifiedGroups:outcome==='native-target-filled'?state.orders.length/2:null}:{})}:null;
   if(diagnostic&&nativeUnitMove.nativeMove(ack)){diagnostic.nativeVerificationSource=outcome?nativeVerificationSource:null;diagnostic.nativeStreamProof=nativeStreamProof;}
   if(diagnostic&&isTrailingMutation(ack.command))diagnostic.trailingDistance=trailDistanceReport(ack,evidence);
   if(diagnostic&&observeReceipt){try{diagnostic.streamReceipt=observeReceipt(ack);}catch{}}
   const standbyRecord=release===true&&!recovery&&outcome==='native-unit-filled'?nativeUnitEntry.verifiedStandbyRecord(ack,state,evidence):null;
   // Persistently clear the owned marker before discarding the in-memory
   // evidence. If storage clearing fails, keep the attempt reconcilable.
   if(release===true&&outcome){verificationStage='release';onVerified?.();if(!recovery)try{onNativeVerified?.(ack,state,evidence,outcome,nativeVerificationSource);}catch{/* Historical cache is optional. */}uncertain=false;ack=null;}
   return {state,locked:uncertain,outcome,...(standbyRecord&&!uncertain?{standbyRecord}:{}),...(nativeVerificationSource?{verificationSource:nativeVerificationSource}:{}),...(streamCheck?{streamCheck}:{})};
  }catch(error){if(nativeGroupClose.nativeTarget(ack)&&error instanceof Error&&Object.isExtensible(error))error.verificationStage=verificationStage;throw error;}finally{busy=false;}
 }
 // Explicit recovery is not proof of the old action. Only an acknowledged
 // partial close or an exact terminal modification target may be retired
 // after external cleanup. Both reads must find the contract flat/order-free.
 async function reviewFlatRecovery(){
  if(!active()||busy||!uncertain||!ack||!(ack.command.route==='Position/partialCloseContract'&&ack.acknowledged===true||ack.command.route==='Order/modify'&&readOrderEvidence||isChain()&&ack.command.route==='Order/cancel'&&readOrderEvidence||(trailingRecovery(ack)||bracketRequested(ack.command))&&readOrderEvidence||protectedCloseAttempt(ack)&&readProtectedCloseEvidence))fail('Flat recovery unavailable.');
  busy=true;flatReview=null;pending=null;
  try{
   const evidence=nativeUnitEntry.nativeUnit(ack)?await readNativeUnitEvidence(ack):protectedCloseAttempt(ack)?await readProtectedCloseEvidence(ack):(ack.command.route==='Order/modify'||isChain()&&ack.command.route==='Order/cancel'||trailingRecovery(ack)||bracketRequested(ack.command))?await readOrderEvidence(ack):null;
   const state=await read('reconcile');
   if(!active()||!(isChain()?practiceEligibility(state.accounts,ack.context.accountId)&&flatChainRecovery(ack,state,evidence):flatAfterReduction(ack,state,evidence)))flatFail(ack,state,evidence);
   flatReview={ack,until:now()+PREVIEW_MS};return true;
  }finally{busy=false;}
 }
 async function confirmFlatRecovery(){
  if(!active()||busy||!flatReview||flatReview.ack!==ack||now()>=flatReview.until)fail('Flat recovery review expired.');
  const review=flatReview;flatReview=null;busy=true;
  try{
   const evidence=nativeUnitEntry.nativeUnit(ack)?await readNativeUnitEvidence(ack):protectedCloseAttempt(ack)?await readProtectedCloseEvidence(ack):(ack.command.route==='Order/modify'||isChain()&&ack.command.route==='Order/cancel'||trailingRecovery(ack)||bracketRequested(ack.command))?await readOrderEvidence(ack):null;
   const state=await read('reconcile');
   if(!active()||now()>=review.until||!(isChain()?practiceEligibility(state.accounts,ack.context.accountId)&&flatChainRecovery(ack,state,evidence):flatAfterReduction(ack,state,evidence)))flatFail(ack,state,evidence);
   onVerified?.();uncertain=false;ack=null;diagnostic=null;return true;
  }finally{busy=false;}
 }
 return {preview,previewNativeMove,confirmNativeMoveBatch,closeNativePosition,coordinatedCloseExperiment,submitDirect,canContinue,submitContinuation,canReadPendingVerification,readPendingVerification,currentVerification,commitPendingVerification,streamReceipt:()=>{try{return observeReceipt?.(ack)??null;}catch{return null;}},canRetryVerification:()=>ordinaryPendingVerification(ack)||ack?.acknowledged===true&&(bracketRequested(ack.command)||nativeGroupClose.nativeTarget(ack)||nativeUnitMove.nativeMove(ack)),requiresSafetyConfirmation:ticket=>{const reviewed=batchReview&&batchReview.ticket===ticket?batchReview.firstReview:pending&&pending.ticket===ticket?pending:null;return !active()||!reviewed||now()>=reviewed.until||reviewed.safetyReview!==false;},confirmPracticeCommand,reconcile,reviewFlatRecovery,confirmFlatRecovery,diagnostic:()=>diagnostic,locked:()=>busy||uncertain||!active()};
}

const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const integerSize=v=>Number.isSafeInteger(v)&&v>0;
const finiteNullable=v=>v==null||typeof v==='number'&&Number.isFinite(v);
// Never turn an incomplete or malformed account-wide response into a
// seemingly flat account by filtering invalid rows out.
// Only a suspended child of a parent order (a resting native bracket) may lack its
// price; the provider reports offsets, not levels, until the parent fills.
const unreportedSuspendedChild=(row,includeSuspended,field)=>includeSuspended===true&&row.status===8&&id(row.parentOrderId)&&(row[field]==null||row[field]===0);
function validateOpenRows(rows,accountId,kind,includeSuspended=false){
 const invalid=message=>{throw Object.assign(Error(message),{providerReadRoute:kind==='position'?'Position/searchOpen':includeSuspended?'Order/v2/query':'Order/searchOpen'});};
 if(!Array.isArray(rows)||rows.length>500)invalid('Practice account state unavailable.');
 const seen=new Set(),positionContracts=new Set();
 for(const row of rows){
  if(!row||!id(row.id)||seen.has(row.id)||row.accountId!==accountId||!contract(row.contractId)||!integerSize(row.size))invalid('Practice account state unavailable.');
  seen.add(row.id);
  if(kind==='order'){
   if(![1,2,3,4,5,6,7].includes(row.type)||![0,1].includes(row.side)||!(includeSuspended?[1,6,7,8]:[1,6]).includes(row.status)||![row.limitPrice,row.stopPrice,row.trailPrice].every(finiteNullable)
     ||row.type===1&&!positive(row.limitPrice)&&!unreportedSuspendedChild(row,includeSuspended,'limitPrice')||row.type===4&&!positive(row.stopPrice)&&!unreportedSuspendedChild(row,includeSuspended,'stopPrice')||row.type===3&&(!positive(row.limitPrice)||!positive(row.stopPrice))||row.fillVolume!=null&&(!Number.isSafeInteger(row.fillVolume)||row.fillVolume<0||row.fillVolume>row.size)||row.parentOrderId!=null&&!id(row.parentOrderId)||row.linkedOrderId!=null&&!id(row.linkedOrderId))invalid('Practice order state unavailable.');
  }else{
   if(![1,2].includes(row.type)||!positive(row.averagePrice)||positionContracts.has(row.contractId))invalid('Practice position state unavailable.');
   positionContracts.add(row.contractId);
  }
 }
 return rows.map(row=>({...row}));
}
// Contract metadata (id, tick size, active flag) is static within a session.
// Reuse a validated exact response for the same token and contract for at
// most CONTRACT_CACHE_MS, scoped to the device transport (fetcher); account,
// order and position state is never cached.
const CONTRACT_CACHE_MS=10*60*1000,contractCaches=new WeakMap(),defaultContractCache=new Map();
async function readContract({token,contractId,signal,fetcher,now}){
 const contractCache=typeof fetcher==='function'?contractCaches.get(fetcher)??contractCaches.set(fetcher,new Map()).get(fetcher):defaultContractCache;
 const key=token+'\n'+contractId,hit=contractCache.get(key),at=now();
 if(hit&&at>=hit.at&&at-hit.at<=CONTRACT_CACHE_MS)return {contract:{...hit.contract}};
 const meta=await post('Contract/searchById',{contractId},token,signal,fetcher),c=meta?.contract;
 if(c?.id===contractId&&positive(c.tickSize)&&typeof c.activeContract==='boolean'){
  if(contractCache.size>=32)contractCache.delete(contractCache.keys().next().value);
  contractCache.set(key,{at,contract:{id:c.id,tickSize:c.tickSize,activeContract:c.activeContract}});
 }else contractCache.delete(key);
 return meta;
}
async function readPracticeSnapshot({token,accountId,contractId,signal,fetcher,now=Date.now,previouslyVerified=false,includeSuspended=false}){
 if(typeof token!=='string'||!token||!id(accountId)||!contract(contractId)||signal?.aborted)fail('Practice snapshot unavailable.');
 const start=now();
 const accountRead=()=>post('Account/search',{onlyActiveAccounts:true},token,signal,fetcher);
 const validateAccount=result=>{
  if(!practiceEligibility(result?.accounts,accountId)||signal?.aborted){
   // Same message as before; the account's own flags say why, for the user.
   const match=Array.isArray(result?.accounts)?result.accounts.find(a=>a?.id===accountId):null;
   throw Object.assign(Error('Practice account unavailable.'),{accountState:match?{canTrade:match.canTrade===true,visible:match.isVisible===true,simulated:match.simulated===true}:{found:false}});
  }
  return result.accounts;
 };
 const stateReads=()=>[
  readContract({token,contractId,signal,fetcher,now}),
  includeSuspended?post('Order/v2/query',{filter:{accountId,statuses:[1,6,7,8]},pageSize:500,pageOffset:0,includeTotalCount:true},token,signal,fetcher):post('Order/searchOpen',{accountId},token,signal,fetcher),
  post('Position/searchOpen',{accountId},token,signal,fetcher)
 ];
 // For first contact, identify Practice before requesting its state. On an
 // already verified, fixed-scope device session, overlap these four read-only
 // requests. Still require a fresh successful eligibility check and every
 // exact-scope state response before accepting the snapshot. No cache, retry,
 // extra requests or background poll. This removes one sequential round trip.
 let accounts,meta,open,net;
 if(previouslyVerified===true){
  [accounts,meta,open,net]=await Promise.all([accountRead().then(validateAccount),...stateReads()]);
 }else{
  accounts=validateAccount(await accountRead());
  [meta,open,net]=await Promise.all(stateReads());
 }
 const c=meta.contract;
 if(signal?.aborted||now()-start>15000||now()<start||c?.id!==contractId||!positive(c.tickSize)||typeof c.activeContract!=='boolean')fail('Exact contract or fresh account state unavailable.');
 if(includeSuspended&&(!Array.isArray(open.orders)||!Number.isSafeInteger(open.totalCount)||open.totalCount!==open.orders.length))fail('Complete working and suspended order state unavailable.');
 return {accountId,accounts:accounts.map(a=>({...a})),contractId,tickSize:c.tickSize,activeContract:c.activeContract,orders:validateOpenRows(open.orders,accountId,'order',includeSuspended),positions:validateOpenRows(net.positions,accountId,'position')};
}
// A comparison-only read after a just-completed full direct snapshot.
// Refresh the entire account's working/suspended orders and positions, not
// just the selected delivery. Reuse account and exact contract metadata
// only within the same original 15s observation window. Never authorize a
// new send from this partial refresh or use it for recovery of terminal rows.
async function readPracticeNativeBook({token,baseline,startedAt,signal,fetcher,now=Date.now}){
 const {accountId,contractId}=baseline??{};
 const fresh=()=>Number.isFinite(startedAt)&&now()>=startedAt&&now()-startedAt<=15000;
 if(typeof token!=='string'||!token||!contract(contractId)||!practiceEligibility(baseline.accounts,accountId)||baseline.activeContract!==true||!positive(baseline.tickSize)||signal?.aborted||!fresh())fail('Native comparison book unavailable.');
 const [open,net]=await Promise.all([
  post('Order/v2/query',{filter:{accountId,statuses:[1,6,7,8]},pageSize:500,pageOffset:0,includeTotalCount:true},token,signal,fetcher),
  post('Position/searchOpen',{accountId},token,signal,fetcher)
 ]);
 if(signal?.aborted||!fresh()||!Array.isArray(open.orders)||!Number.isSafeInteger(open.totalCount)||open.totalCount!==open.orders.length)fail('Complete fresh native comparison book unavailable.');
 return {...baseline,orders:validateOpenRows(open.orders,accountId,'order',true),positions:validateOpenRows(net.positions,accountId,'position')};
}
// Match explicit provider evidence, never infer that absence of a working
// order proves cancellation or execution. Partial fills need matching
// order and net-position evidence; unexplained changes stay locked.
// Never infer a bracket from matching side, price or quantity. Only explicit
// parent/link identifiers can explain additional provider-cancelled orders.
function cancellationRelations(rows,orderId){
 const target=rows.find(r=>r.id===orderId);
 if(!target)return [];
 return rows.filter(r=>r.id!==orderId&&r.accountId===target.accountId&&r.contractId===target.contractId&&(r.parentOrderId===orderId||target.linkedOrderId===r.id||r.linkedOrderId===orderId||target.parentOrderId!=null&&r.parentOrderId===target.parentOrderId));
}
function reductionMatches(ack,state){
 const c=ack.context,old=c.positions.filter(p=>p.accountId===c.accountId&&p.contractId===c.contractId),p=state.positions.filter(p=>p.accountId===c.accountId&&p.contractId===c.contractId);
 return ack.command.route==='Position/partialCloseContract'&&ack.acknowledged===true&&state.accountId===c.accountId&&state.contractId===c.contractId&&state.tickSize===c.tickSize&&old.length===1&&p.length===1&&c.orders.every(o=>o.contractId!==c.contractId)&&state.orders.every(o=>o.contractId!==c.contractId)&&p[0].type===old[0].type&&p[0].size===old[0].size-ack.command.body.size;
}
function trailingRecovery(ack){return isTrailingMutation(ack?.command)||ack?.command?.route==='Order/cancel'&&ack.context?.orders?.some(o=>o.id===ack.orderId&&o.type===5);}
// Fixed, non-sensitive reason a flat recovery was refused, so the owner can
// see what is missing instead of a generic failure. Never includes provider text.
function flatFail(ack,state,evidence){
 const c=ack.context;let reason='';
 if(!practiceEligibility(state.accounts,c.accountId))reason='Practice account could not be verified.';
 else if(state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize)reason='Account or contract differs from the original action.';
 else if(state.positions.some(p=>p.contractId===c.contractId))reason='A position is still open on this contract.';
 else if(state.orders.some(o=>o.contractId===c.contractId))reason='Working orders remain on this contract.';
 else if(ack.command.route==='Order/modify'){
  if(!evidence)reason='No provider history was found for the original order.';
  else if(![2,3,4,5].includes(evidence.status))reason='The original order is not terminal yet.';
  else if(!Number.isFinite(Date.parse(evidence.updateTimestamp)))reason='The original order history has no valid time.';
  else reason='The original order does not match the action.';
 }
 const error=new Error('Original contract is not verified flat.'+(reason?' '+reason:''));error.flatRecoveryReason=reason;throw error;
}
function flatAfterReduction(ack,state,evidence=null){
 const c=ack.context;
 const flat=practiceEligibility(state.accounts,c.accountId)&&state.accountId===c.accountId&&state.contractId===c.contractId&&state.tickSize===c.tickSize&&state.orders.every(o=>o.contractId!==c.contractId)&&state.positions.every(p=>p.contractId!==c.contractId);
 if(!flat)return false;
 if(nativeUnitEntry.nativeUnit(ack))return !!nativeUnitEntry.assessUnit(ack,state,evidence,{cleanup:true});
 if(bracketRequested(ack.command))return bracketParentFlat(ack,state,evidence);
 if(trailingRecovery(ack)){
  const b=ack.command.body,place=ack.command.route==='Order/place',old=c.orders.find(o=>o.id===ack.orderId);
  return state.orders.length===0&&state.positions.length===0&&!!evidence&&id(evidence.id)&&(place?typeof b.customTag==='string'&&evidence.customTag===b.customTag&&(ack.orderId===null||ack.orderId===evidence.id):evidence.id===ack.orderId)&&evidence.accountId===c.accountId&&evidence.contractId===c.contractId&&evidence.type===5&&evidence.side===(place?b.side:old?.side)&&evidence.size===(place?b.size:old?.size)&&[2,3,4,5].includes(evidence.status)&&Number.isSafeInteger(evidence.fillVolume)&&evidence.fillVolume>=0&&evidence.fillVolume<=evidence.size&&Number.isFinite(Date.parse(evidence.updateTimestamp))&&Date.parse(evidence.updateTimestamp)>=ack.sentAt-5000;
 }
 if(protectedCloseAttempt(ack))return protectedCloseTerminal(ack,state,evidence,false);
 if(ack.command.route==='Position/partialCloseContract')return ack.acknowledged===true;
 // A modify cannot create a new order. Require the exact existing order to
 // be terminal, with matching identity/type/side/size and fresh evidence.
 if(ack.command.route!=='Order/modify')return false;
 const old=c.orders.find(o=>o.id===ack.orderId);
 const requested=ack.command.body.size;
 const allowedSize=!!old&&!!evidence&&(evidence.size===old.size||size(requested,c.contractId)&&evidence.size===requested);
 // The order may have ended before the change was sent; that is exactly why
 // a provider rejects it, and it proves the change had no effect. With the
 // contract flat and order-free, the ending time does not matter.
 return !!old&&!!evidence&&evidence.id===old.id&&evidence.accountId===c.accountId&&evidence.contractId===c.contractId&&evidence.type===old.type&&evidence.side===old.side&&allowedSize&&[2,3,4,5].includes(evidence.status)&&Number.isSafeInteger(evidence.fillVolume)&&evidence.fillVolume>=0&&evidence.fillVolume<=evidence.size&&Number.isFinite(Date.parse(evidence.updateTimestamp));
}
function reconciliationDiagnostic(ack,state,outcome){
 const c=ack.context,old=c.positions.filter(p=>p.contractId===c.contractId),current=state.positions.filter(p=>p.contractId===c.contractId);
 return {action:ack.command.route,acknowledged:ack.acknowledged===true,outcome:outcome??null,previousQuantity:old.length===1?old[0].size:0,currentQuantity:current.length===1?current[0].size:0,requestedQuantity:ack.command.body.size??null,...(protectedCloseAttempt(ack)?{protectedClose:true,originalProtectionOrders:c.orders.length,accountWorkingOrders:state.orders.length,accountOpenPositions:state.positions.length}:{}),...(nativeGroupClose.nativeClose(ack)?{nativeGroupClose:true,verifiedGroups:outcome?state.orders.length/2:null}:{}),...(ack.coordinatedClose?{coordinatedClose:true,requestResults:[...ack.coordinatedClose.results]}:{}),workingOrders:state.orders.filter(o=>o.contractId===c.contractId).length,positionIdentityMatches:old.length===1&&current.length===1?old[0].id===current[0].id:null,averagePriceMatches:old.length===1&&current.length===1?old[0].averagePrice===current[0].averagePrice:null,sideMatches:old.length===1&&current.length===1?old[0].type===current[0].type:null};
}
function reconciledOutcome(ack,state,evidence){
 const {command,context,sentAt}=ack;
 const orderId=ack.orderId??(command.route==='Order/place'&&command.body.customTag&&evidence?.customTag===command.body.customTag?evidence.id:null);
 if(state.accountId!==context.accountId||state.contractId!==context.contractId||state.tickSize!==context.tickSize)return null;
 const scope=rows=>rows.filter(r=>r.accountId===context.accountId&&r.contractId===context.contractId);
 const orders=scope(state.orders),positions=scope(state.positions);
 const beforeOrders=scope(context.orders),beforePositions=scope(context.positions);
 const samePositions=canonical(positions.map(r=>[r.id,r.type,r.size,r.averagePrice]))===canonical(beforePositions.map(r=>[r.id,r.type,r.size,r.averagePrice]));
 if(nativeUnitEntry.nativeUnit(ack))return nativeUnitEntry.assessUnit(ack,state,evidence)?'native-unit-filled':null;
 if(nativeUnitMove.nativeMove(ack))return nativeUnitMove.assessMove(ack,state,evidence)?'native-unit-moved':null;
 if(nativeGroupClose.nativeTarget(ack))return nativeGroupClose.assessTarget(ack,state,evidence)?'native-target-filled':null;
 if(command.route==='Position/closeContract')return protectedCloseAttempt(ack)?ack.acknowledged===true&&protectedCloseTerminal(ack,state,evidence,true)?'protected-flat-confirmed':null:orders.length===0&&positions.length===0?'flat-confirmed':null;
 if(command.route==='Position/partialCloseContract'){
  if(protectedCloseAttempt(ack))return protectedReductionMatches(ack,state,evidence)?'protected-reduced':null;
  const old=beforePositions[0],p=positions[0];
  // No order ID is returned by this endpoint. Require acknowledged mutation
  // and exact remaining position identity and quantity; absence is not proof.
  return ack.acknowledged===true&&beforePositions.length===1&&beforeOrders.length===0&&orders.length===0&&positions.length===1&&p.id===old.id&&p.type===old.type&&p.size===old.size-command.body.size&&p.averagePrice===old.averagePrice?'reduced':null;
 }
 if(protectedAddAttempt(ack))return protectedIncreaseMatches(ack,state,evidence)?'protected-increased':null;
 const before=beforeOrders.find(r=>r.id===orderId);
 const row=evidence;
 if(explicitModifyRejection(ack)){
  // The provider rejected a change to an order that is no longer working
  // (filled, cancelled, expired or rejected), and the locked contract is now
  // flat with no working orders. Nothing the change could have touched is
  // left open, whenever the order ended. Identity must still match exactly.
  if(before&&row&&row.id===orderId&&row.accountId===context.accountId&&row.contractId===context.contractId&&row.type===before.type&&row.side===before.side&&[2,3,4,5].includes(row.status)&&Number.isFinite(Date.parse(row.updateTimestamp))&&orders.length===0&&positions.length===0)return 'modify-rejected-order-ended';
  // Exact original order, still working and untouched, with an identical
  // account book. Any difference (price, size, links, fills, other orders,
  // positions) keeps the durable lock for the existing recovery paths.
  const open=orders.find(r=>r.id===orderId);
  const fields=r=>canonical([r.id,r.type,r.side,r.size,r.status,r.limitPrice??null,r.stopPrice??null,r.trailPrice??null,r.fillVolume??null,r.parentOrderId??null,r.linkedOrderId??null]);
  const book=items=>canonical(items.map(r=>fields(r)).sort());
  if(!before||!row||!open||row.id!==orderId||row.accountId!==context.accountId||row.contractId!==context.contractId||![1,6].includes(before.status)||fields(row)!==fields(before)||fields(open)!==fields(before)||book(orders)!==book(beforeOrders)||!samePositions||state.orders.length!==orders.length||state.positions.length!==positions.length)return null;
  return 'modify-rejected-unchanged';
 }
 if(legDiscovery.legCommand(ack))return legDiscovery.legOutcome(ack,state,row);
 if(!row||!id(orderId)||row.id!==orderId||row.accountId!==context.accountId||row.contractId!==context.contractId||command.body.customTag&&row.customTag!==command.body.customTag)return null;
 const update=Date.parse(row.updateTimestamp);
 if(!Number.isFinite(update)||update<sentAt-5000)return null;
 const body=command.body;
 const place=command.route==='Order/place';
 const resized=command.route==='Order/modify'&&Object.hasOwn(body,'size');
 const type=place?body.type:before?.type,side=place?body.side:before?.side,qty=place||resized?body.size:before?.size;
 if(row.type!==type||row.side!==side||row.size!==qty||!Number.isSafeInteger(row.fillVolume)||row.fillVolume<0||row.fillVolume>qty)return null;
 const nativeBracket=bracketRequested(command);
 if(nativeBracket&&(!validBracketBody(body)||context.orders.length!==0||context.positions.length!==0||state.orders.length!==orders.length||state.positions.length!==positions.length))return null;
 const children=nativeBracket?orders.filter(r=>r.parentOrderId===orderId):[];
 const bracketMatches=parentStatus=>!nativeBracket||bracketChildrenMatch({body,parent:{...row,status:parentStatus},children,tickSize:state.tickSize});
 const removed=new Set();
 if(command.route==='Order/cancel'){
  if(row.status!==3||row.fillVolume!==(before?.fillVolume??0)||orders.some(r=>r.id===orderId)||!samePositions)return null;
  for(const linked of cancellationRelations(beforeOrders,orderId)){
   if(orders.some(r=>r.id===linked.id)){
    // A suspended child of a cancelled entry must not be silently ignored.
    if(linked.parentOrderId===orderId)return null;
    continue;
   }
   const matching=Array.isArray(row.relatedEvidence)?row.relatedEvidence.filter(r=>r.id===linked.id):[];
   const terminal=matching.length===1?matching[0]:null;
   if(!terminal||terminal.accountId!==context.accountId||terminal.contractId!==context.contractId||terminal.status!==3||terminal.type!==linked.type||terminal.side!==linked.side||terminal.size!==linked.size||terminal.fillVolume!==0||linked.fillVolume!=null&&linked.fillVolume!==0||!Number.isFinite(Date.parse(terminal.updateTimestamp))||Date.parse(terminal.updateTimestamp)<sentAt-5000)return null;
   removed.add(linked.id);
  }
 }
 const otherOrders=items=>items.filter(r=>r.id!==orderId&&!removed.has(r.id)&&(!nativeBracket||r.parentOrderId!==orderId)).map(r=>[r.id,r.type,r.side,r.size,r.status,r.limitPrice??null,r.stopPrice??null,r.trailPrice??null,r.fillVolume??null,r.parentOrderId??null,r.linkedOrderId??null]).sort((a,b)=>a[0]-b[0]);
 if(canonical(otherOrders(orders))!==canonical(otherOrders(beforeOrders)))return null;
 const open=orders.find(r=>r.id===orderId);
 if(place&&row.status===5&&row.fillVolume===0&&!open&&samePositions&&children.length===0)return 'rejected';
 if(nativeBracket&&[3,4].includes(row.status)&&row.fillVolume===0&&!open&&state.orders.length===0&&state.positions.length===0)return row.status===3?'cancelled':'expired';
 if(command.route==='Order/cancel')return removed.size?'cancelled-with-linked-orders':row.fillVolume>0?'remainder-cancelled':'cancelled';
 const price=type===1?(body.limitPrice??(resized?before?.limitPrice:undefined)):type===4?(body.stopPrice??(resized?before?.stopPrice:undefined)):null;
 const observedTrail=type===5?distanceTicks(row.trailPrice,state.tickSize):null;
 if(type===5){
  const linkedExit=!place&&nativeTrailingExit(context,orderId)&&nativeTrailingExit(state,orderId);
  const unlinkedEntry=context.positions.length===0&&context.orders.length===(place?0:1)&&row.parentOrderId==null&&row.linkedOrderId==null;
  if(!isTrailingMutation(command)||observedTrail===null||nativeBracket||!place&&!ack.acknowledged||!(linkedExit||unlinkedEntry)||state.orders.length!==orders.length||state.positions.length!==positions.length)return null;
  if(!place&&(update<sentAt||row.trailPrice===before.trailPrice&&observedTrail!==ack.trailExpectedTicks))return null;
 }
 const matchesPrice=r=>type===5?distanceTicks(r.trailPrice,state.tickSize)===observedTrail&&(r.parentOrderId??null)===(before?.parentOrderId??null)&&(r.linkedOrderId??null)===(before?.linkedOrderId??null):type===2||(type===1?r.limitPrice:r.stopPrice)===price;
 if(!matchesPrice(row))return null;
 if(!place&&before&&(before.parentOrderId!=null||before.linkedOrderId!=null)){
  const linksMatch=r=>!!r&&(r.parentOrderId??null)===(before.parentOrderId??null)&&(r.linkedOrderId??null)===(before.linkedOrderId??null);
  if(!ack.acknowledged||!linksMatch(row)||!linksMatch(open))return null;
 }
 // A size amendment is verified only as an unfilled working order with
 // the requested size and unchanged identity/protection fields. A fill
 // racing the modification is ambiguous; leave the durable lock in place.
 if(resized){
  const sameLinks=r=>r&&(r.parentOrderId??null)===(before.parentOrderId??null)&&(r.linkedOrderId??null)===(before.linkedOrderId??null);
  if(ack.acknowledged!==true||!before||!size(qty,context.contractId)||beforePositions.length!==0||beforeOrders.length!==1||positions.length!==0||orders.length!==1||state.positions.length!==0||state.orders.length!==1||before.fillVolume!==0||before.parentOrderId!=null||before.linkedOrderId!=null||!sameLinks(row)||!sameLinks(open)||open?.fillVolume!==0)return null;
 }
 if([1,6].includes(row.status)&&row.fillVolume===0&&open&&[1,6].includes(open.status)&&open.type===type&&open.side===side&&open.size===qty&&(open.fillVolume==null||open.fillVolume===0)&&matchesPrice(open)&&samePositions&&bracketMatches(row.status))return place?'working':'modified';
 const previous=beforePositions.length===1?beforePositions[0]:null;
 const added=previous&&previous.type===(side===0?1:2)?previous.size:0;
 const entryPositionMatches=fill=>fill===0?samePositions:beforePositions.length<=1&&positions.length===1&&positions[0].type===(side===0?1:2)&&positions[0].size===fill+added&&(!previous||positions[0].id===previous.id&&added>0);
 // For a flat-account native bracket, the entire net position originates
 // from this parent fill. Its reported average must agree with the fill
 // anchoring the attached stop and target, not merely side and quantity.
 const nativeFillPriceMatches=()=>!nativeBracket||(Number.isFinite(row.filledPrice)&&row.filledPrice>0&&Number.isFinite(positions[0]?.averagePrice)&&positions[0].averagePrice>0&&Math.abs(positions[0].averagePrice-row.filledPrice)<state.tickSize/100);
 if(place&&row.status===2&&row.fillVolume===qty&&!open&&orders.length===children.length&&entryPositionMatches(qty)&&nativeFillPriceMatches()&&bracketMatches(2))return 'filled';
 // Only ordinary entry orders, not native bracket requests. A partial fill
 // with a working remainder must agree across both order reads and net size.
 // A terminal cancelled/expired order can have executed a smaller quantity.
 if(place&&!nativeBracket&&row.fillVolume<qty&&entryPositionMatches(row.fillVolume)){
  if(row.fillVolume>0&&[1,6].includes(row.status)&&open&&open.status===row.status&&open.type===type&&open.side===side&&open.size===qty&&open.fillVolume===row.fillVolume&&matchesPrice(open))return 'partially-filled-working';
  if(!open&&[3,4].includes(row.status)&&orders.length===0)return row.fillVolume>0?'partially-filled-terminal':row.status===3?'cancelled':'expired';
 }
 return null;
}
async function readPracticeOrderEvidence({token,ack,signal,fetcher,now=Date.now,exactLookup=false}){
 const {context,orderId,sentAt,command}=ack;
 const tag=command.route==='Order/place'?command.body.customTag:null;
 if((!id(orderId)&&!tag)||!id(context.accountId)||!contract(context.contractId)||!Number.isFinite(sentAt))return null;
 const end=now();
 const related=command.route==='Order/cancel'?cancellationRelations(context.orders,orderId):[];
 // Known orders have an exact, bounded provider lookup. Keep the legacy
 // fixture/diagnostic path intact. For an interrupted entry without an ID,
 // search only the selected delivery and time range for the unique tag.
 if(exactLookup&&id(orderId)){
  if(related.length>8)return null;
  const ids=[orderId,...related.map(r=>r.id)];
  const rows=await Promise.all(ids.map(async orderId=>{
   const result=await post('Order/searchById',{accountId:context.accountId,orderId},token,signal,fetcher);
   const row=result.order;
   if(signal?.aborted||!row||row.id!==orderId||row.accountId!==context.accountId||row.contractId!==context.contractId)fail('Practice order evidence unavailable.');
   return row;
  }));
  if(tag&&rows[0].customTag!==tag)return null;
  return related.length?{...rows[0],relatedEvidence:rows.slice(1)}:rows[0];
 }
 const original=command.route==='Order/place'?sentAt:Math.min(Date.parse(context.orders.find(r=>r.id===orderId)?.creationTimestamp),...related.map(r=>Date.parse(r.creationTimestamp)));
 // Do not query an unbounded history if an older order has no trustworthy
 // creation timestamp. A missing or delayed result is not a rejection.
 if(!Number.isFinite(original)||original>end||end-original>7*86400000)return null;
 const startTimestamp=new Date(original-60000).toISOString(),endTimestamp=new Date(end).toISOString();
 const result=exactLookup?await post('Order/v2/query',{filter:{accountId:context.accountId,contractId:context.contractId,createdAfter:startTimestamp,createdBefore:endTimestamp},pageSize:500,pageOffset:0,includeTotalCount:true},token,signal,fetcher):await post('Order/search',{accountId:context.accountId,startTimestamp,endTimestamp},token,signal,fetcher);
 if(exactLookup&&(!Array.isArray(result.orders)||result.totalCount!==result.orders.length||result.orders.some(r=>r?.contractId!==context.contractId)))fail('Complete Practice order evidence unavailable.');
 if(signal?.aborted||!Array.isArray(result.orders)||result.orders.length>500||result.orders.some(r=>!r||!id(r.id)||r.accountId!==context.accountId||!contract(r.contractId)))fail('Practice order evidence unavailable.');
 const matches=result.orders.filter(r=>r.contractId===context.contractId&&(id(orderId)?r.id===orderId:r.customTag===tag)&&(!tag||r.customTag===tag));
 if(matches.length!==1)return null;
 if(!related.length)return matches[0];
 const ids=new Set(related.map(r=>r.id));
 return {...matches[0],relatedEvidence:result.orders.filter(r=>ids.has(r.id)&&r.contractId===context.contractId)};
}
// Additional evidence only when an acknowledged partial close matches the
// expected net side and size but the provider changed identity/average price.
async function readPracticeReductionEvidence({token,ack,signal,fetcher,now=Date.now}){
 const c=ack.context,old=c.positions.find(p=>p.contractId===c.contractId);
 const end=now();
 if(!old||!Number.isFinite(ack.sentAt)||end<ack.sentAt||end-ack.sentAt>7*86400000)return false;
 const result=await post('Trade/search',{accountId:c.accountId,startTimestamp:new Date(ack.sentAt-1000).toISOString(),endTimestamp:new Date(end).toISOString()},token,signal,fetcher);
 if(!Array.isArray(result.trades)||result.trades.length>=500||result.trades.some(r=>!r||!id(r.id)||r.accountId!==c.accountId||!contract(r.contractId)))return false;
 const rows=result.trades.filter(r=>r.contractId===c.contractId);
 // A protected reduction cannot be established by a fill of either original
 // exit, or by ambiguous concurrent account activity.
 if(protectedCloseAttempt(ack)&&(rows.length!==result.trades.length||rows.some(r=>c.orders.some(o=>o.id===r.orderId))))return false;
 if(!rows.length||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>r.voided!==false||r.side!==(old.type===1?1:0)||!Number.isSafeInteger(r.size)||r.size<=0||!Number.isFinite(r.profitAndLoss)||!id(r.orderId)||!Number.isFinite(Date.parse(r.creationTimestamp))||Date.parse(r.creationTimestamp)<ack.sentAt-1000||Date.parse(r.creationTimestamp)>end)||new Set(rows.map(r=>r.orderId)).size!==1)return false;
 return rows.reduce((sum,r)=>sum+r.size,0)===ack.command.body.size;
}
async function readProtectedCloseEvidence({token,ack,signal,fetcher,now=Date.now,exactLookup=false}){
 if(!protectedCloseAttempt(ack)||!(nativeUnitMove.nativeMove(ack)?nativeUnitMove.validMove(ack.context,ack.command.body):nativeGroupClose.nativeTarget(ack)?nativeGroupClose.targetGroup(ack.context,ack.command.body):nativeGroupClose.nativeClose(ack)?nativeGroupClose.validBody(ack.context,ack.command.body,ack.command.route):protectedCloseCandidate(ack.context.positions,ack.context.orders,protectedOriginalQuantity(ack))))return null;
 const {accountId,contractId,orders}=ack.context;
 const lookup=async orderId=>{
  const result=await post('Order/searchById',{accountId,orderId},token,signal,fetcher);
  const row=result.order;
  if(signal?.aborted||!row||row.id!==orderId||row.accountId!==accountId||row.contractId!==contractId)throw Object.assign(Error('Protected close evidence unavailable.'),{providerReadRoute:'Order/searchById'});
  return row;
 };
 // Fresh complete query still returns each exact child; assessMove checks
 // every identity/link/status/fill/price against both fresh whole books.
 const ids=orders.map(o=>o.id);
 const protection=(nativeUnitMove.nativeMove(ack)||nativeGroupClose.nativeTarget(ack))&&exactLookup?await readNativeOrderSet({context:ack.context,ids,query:body=>post('Order/v2/query',body,token,signal,fetcher),lookup,now}):await Promise.all(ids.map(lookup));
 if(signal?.aborted)fail('Protected close evidence unavailable.');
 return protectedAddAttempt(ack)?{protection,entry:await readPracticeOrderEvidence({token,ack,signal,fetcher,now,exactLookup})}:protection;
}
const MUTATION_ROUTES=new Set(['Order/place','Order/modify','Order/cancel','Position/closeContract','Position/partialCloseContract']);
// Private direct transport. The route/body originate only from the
// validated two-phase command engine. No URL, server fallback or retry.
async function sendPracticeMutation(route,body,token,signal,fetcher){
 if(!MUTATION_ROUTES.has(route)||signal?.aborted)fail('Practice execution unavailable.');
 const controller=new AbortController(),cancel=()=>controller.abort();
 signal?.addEventListener('abort',cancel,{once:true});
 if(signal?.aborted)cancel();
 const timer=setTimeout(cancel,12000);
 try{
  if(controller.signal.aborted)fail('Practice execution unavailable.');
  const response=await fetcher('https://api.topstepx.com/api/'+route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
  let data;
  try{data=await response.json();}catch{throw new PracticeMutationFault(mutationDiagnostic(response.ok?'invalid-response':'http-error',response.status,null));}
  if(!response.ok)throw new PracticeMutationFault(mutationDiagnostic('http-error',response.status,data));
  if(!data||typeof data!=='object'||Array.isArray(data))throw new PracticeMutationFault(mutationDiagnostic('invalid-response',response.status,null));
  return {success:data.success,errorCode:data.errorCode,orderId:data.orderId,providerResult:mutationDiagnostic('provider-response',response.status,data)};
 }catch(error){
  if(error instanceof PracticeMutationFault)throw error;
  throw new PracticeMutationFault(mutationDiagnostic(signal?.aborted?'aborted':controller.signal.aborted?'timeout':'transport-error',null,null));
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
// The caller must bind the device session to the selected
// account/contract and invalidate it on workspace/connection changes.
// isReady must synchronously check the current UI identity and feed gate.
async function createPracticeDeviceExecution({username,apiKey,getDeviceToken,accountId,contractId,secure,signal,isReady,isReadReady=isReady,authorizeMutation,beforeSend,onAcknowledged,onVerified,makeTag,observePreflight,getFastView,getTrailMarketPrice,getCloseMarketObservation,getCloseQuoteObservation,allowChainedPending=false,isChain,recovery=null,durable=false,includeSuspended=false,fetcher=fetch,now=Date.now,onProviderTraffic,readSharedBudget,getTraceOperation,streamAuthority}){
 if(!secure||!id(accountId)||!contract(contractId)||typeof getDeviceToken!=='function'&&(!username||!apiKey)||!signal||typeof isReady!=='function'||signal.aborted)fail('Secure personal-device execution unavailable.');
 const traffic=createPracticeRequestTrace(fetcher,now,onProviderTraffic,getTraceOperation);fetcher=traffic.fetch;
 let token=typeof getDeviceToken==='function'?await getDeviceToken(): (await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher)).token;
 username='';apiKey='';getDeviceToken=null;
 if(typeof token!=='string'||!token||signal.aborted)fail('Provider authentication unavailable.');
 const clear=()=>{token=null;};
 signal.addEventListener('abort',clear,{once:true});
 const ready=purpose=>{if(signal.aborted||!token||(purpose==='reconcile'?isReadReady:isReady)({accountId,contractId})!==true)fail('Practice execution not ready.');};
 let previouslyVerified=false;
 const readView=()=>{try{return typeof getFastView==='function'?getFastView():null;}catch{return null;}};
 const fast=durable&&includeSuspended&&!recovery&&typeof getFastView==='function'?createPracticeFastPreflight({getView:readView,now}):null;
 const localBaseline=fast?createScopedNativeBaseline({accountId,contractId,now,observe:fields=>tradingTrace.record('baseline-read',fields)}):null;
 const nativeReadView=()=>localBaseline?localBaseline.view(readView()):readView();
 const nativeFast=fast?createPracticeFastPreflight({getView:nativeReadView,now,observeNative:report=>tradingTrace.record('native-preflight',{operation:getTraceOperation?.(),...report})}):null;
 let receiptWatermark=null,mutationEpoch=0,fullAnchor=null,nativeParents=null,verifiedParents=null,lastRestBookStart=null;
 const read=async(purpose)=>{
  ready(purpose);
  const start=now(),before=readView(),nativeBefore=localBaseline?.view(before)??before,epoch=mutationEpoch;fast?.clear();nativeFast?.clear();fullAnchor=null;
  const snapshot=await readPracticeSnapshot({token,accountId,contractId,signal,fetcher,now,previouslyVerified,includeSuspended});
  ready(purpose);previouslyVerified=true;
  nativeParents?.observe(snapshot);verifiedParents?.observe(snapshot);
  if(epoch===mutationEpoch){
   fullAnchor={snapshot,start,epoch};lastRestBookStart=start;const after=readView();fast?.capture(snapshot,start,before,after);
   const scoped=localBaseline?.capture(snapshot,start,before,after);
   nativeFast?.capture(snapshot,start,scoped?.before??nativeBefore,scoped?.after??localBaseline?.view(after)??after);
  }
  return snapshot;
 };
 const anchorFresh=anchor=>!!anchor&&anchor.epoch===mutationEpoch&&now()>=anchor.start&&now()-anchor.start<=15000;
 const nativePreviewBaseline=action=>anchorFresh(fullAnchor)&&nativeUnitMove.nativeMoveBook(fullAnchor.snapshot)?.key===action?.bookKey?fullAnchor.snapshot:null;
 const readNativeRecheck=async(baseline,purpose)=>{
  const anchor=fullAnchor;
  if(!anchorFresh(anchor)||anchor.snapshot!==baseline)return read(purpose);
  ready(purpose);
  const current=await readPracticeNativeBook({token,baseline,startedAt:anchor.start,signal,fetcher,now});
  ready(purpose);
  if(fullAnchor!==anchor||!anchorFresh(anchor))fail('Native comparison book changed.');
  return current;
 };
 // Connection verifies account and contract via direct read-only state; market
 // readiness is still required by preview, confirmation and mutation transport.
 try{await read('reconcile');}catch(e){clear();signal.removeEventListener('abort',clear);throw e;}
 const lookupNativeParent=async orderId=>{ready('reconcile');const result=await post('Order/searchById',{accountId,orderId},token,signal,fetcher);ready('reconcile');return result.order;};
 verifiedParents=createVerifiedNativeParents({now,load:lookupNativeParent});
 const readNativeEntryParent=async ack=>{
  ready('reconcile');
  if(!nativeUnitEntry.nativeUnit(ack)||!nativeUnitEntry.validUnit(ack.context,ack.command.body))return null;
  const row=await readPracticeOrderEvidence({token,ack,signal,fetcher,now,exactLookup:durable});
  ready('reconcile');return row;
 };
 const readNativeUnitEvidence=async ack=>{
  ready('reconcile');
  if(!nativeUnitEntry.nativeUnit(ack)||!nativeUnitEntry.validUnit(ack.context,ack.command.body))return null;
  const entry=await readPracticeOrderEvidence({token,ack,signal,fetcher,now,exactLookup:durable});
  const protection=await (durable&&ack.context.orders.length?readNativeOrderSet({context:ack.context,ids:ack.context.orders.map(o=>o.id),query:body=>post('Order/v2/query',body,token,signal,fetcher),lookup:lookupNativeParent,now}):Promise.all(ack.context.orders.map(o=>lookupNativeParent(o.id))));
  if(protection.length!==ack.context.orders.length||ack.context.orders.some(old=>!protection.some(row=>row&&row.id===old.id&&row.accountId===accountId&&row.contractId===contractId)))fail('Native unit prior child evidence unavailable.');
  ready('reconcile');return {entry,protection};
 };
 nativeParents=nativeGroupClose.createNativeParentLookup({now,load:(context,ids)=>readNativeOrderSet({context,ids,parents:true,query:body=>post('Order/v2/query',body,token,signal,fetcher),lookup:lookupNativeParent,now})});
 const nativeOptions=(context,nativeMove=false)=>({lookup:lookupNativeParent,read:()=>read(),...(nativeMove&&durable?{lookupMany:async ids=>{ready('reconcile');const rows=await nativeParents.lookup(context,ids);ready('reconcile');return rows;}}:{})});
 const engine=createPracticeExecution({read,signal,now,getTrailMarketPrice,getCloseMarketObservation,getCloseQuoteObservation,getTraceOperation,closeTerminalReceipt:ack=>nativeTargetReceiptWake({record:ack,accountId,contractId,view:readView(),now:now()}),readNativeUnitEvidence,verifyNativeUnit:context=>nativeUnitEntry.verifyUnitPreflight(context,{lookup:id=>durable&&!recovery?verifiedParents.lookup(context,id):lookupNativeParent(id),read:()=>durable&&includeSuspended&&!recovery?readNativeRecheck(context):read()}),confirmNativeUnitState:async context=>{let latest=null;const valid=await nativeUnitEntry.verifyUnitPreflight(context,{lookup:id=>durable&&!recovery?verifiedParents.lookup(context,id):lookupNativeParent(id),read:async()=>{latest=await read();return latest;}});return valid?latest:null;},verifyNativeClose:(context,{nativeMove=false,nativeTarget=false}={})=>nativeGroupClose.verifyNativeClosePreflight(context,{...nativeOptions(context,nativeMove||nativeTarget),...((nativeMove||nativeTarget)&&durable&&includeSuspended&&!recovery?{read:()=>readNativeRecheck(context)}:{})}),...(durable&&includeSuspended&&!recovery?{confirmNativeMoveState:context=>nativeGroupClose.readVerifiedNativeCloseState(context,nativeOptions(context,true)),nativeEntryBaseline:()=>anchorFresh(fullAnchor)?fullAnchor.snapshot:null,coordinatedBaseline:()=>anchorFresh(fullAnchor)?fullAnchor.snapshot:null,confirmCoordinatedState:context=>nativeGroupClose.readVerifiedNativeCloseState(context,{...nativeOptions(context),lookup:id=>verifiedParents.lookup(context,id)}),onNativeVerified:(ack,state,evidence,outcome,source)=>{verifiedParents.finish(ack,state,evidence,outcome);if(source==='stream+rest'&&['native-unit-filled','protected-reduced','protected-flat-confirmed'].includes(outcome)&&anchorFresh(fullAnchor)&&fullAnchor.snapshot===state)nativeFast?.rememberVerified(state,fullAnchor.start,nativeReadView());},readNativeEntryParent,readEarlyReductionEvidence:async ack=>{
  ready('reconcile');
  const result=await awaitCoordinatedReductionProof({getView:nativeReadView,watermark:receiptWatermark,ack,lookup:lookupNativeParent,now,assertReady:()=>ready('reconcile')});
  ready('reconcile');
  tradingTrace.record('reduction-evidence',{operation:getTraceOperation?.(),status:result?.status??result,source:'websocket-anchored',stage:'order-evidence'});
  return result;
 },readCoordinatedTerminalEvidence:async ack=>{ready('reconcile');if(!validCoordinatedRecovery(ack))return null;const rows=await readNativeOrderSet({context:ack.context,ids:ack.coordinatedClose.requests.slice(1).map(r=>r.body.orderId),terminal:true,query:body=>post('Order/v2/query',body,token,signal,fetcher),lookup:lookupNativeParent,now});ready('reconcile');return rows;},nativeSnapshotEvidence:true,nativePreviewBaseline,readNativeRecheck,admitNativeBatch:async scope=>{let shared=null;try{shared=await readSharedBudget?.()??null;}catch{}return nativeBatchCapacity({...scope,direct:traffic.report(),shared});},...(fast?{nativeFlatPreviewProof:context=>/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(context.contractId)&&nativeReadView()?.managedCurrent===true?nativeFast.nativeReviewedCandidate(context):null,nativeReviewedFast:async context=>nativeFast.nativeReviewedCandidate(context)??await nativeFast.refreshVerifiedAccount(context,async()=>{ready();const result=await post('Account/search',{onlyActiveAccounts:true},token,signal,fetcher);ready();return practiceEligibility(result.accounts,accountId)?result.accounts:null;}),verifyReviewedParents:(context,kind)=>kind==='entry'?nativeUnitEntry.verifyUnitParents(context,{lookup:id=>verifiedParents.lookup(context,id)}):nativeGroupClose.verifyNativeMoveParents(context,{lookup:id=>verifiedParents.lookup(context,id)}),nativeFastPreflight:(context,action)=>fast.nativeCandidate(context,action),verifyNativeMoveParents:context=>nativeGroupClose.verifyNativeMoveParents(context,nativeOptions(context,true)),verifyNativeMoveStream:(ack,state)=>nativeMoveReceipt(readView(),receiptWatermark,ack,state,now()),verifyNativeEntryStreamOnly:streamAuthority?async ack=>{if(streamAuthority()!==true)return {status:'authority off'};if(!receiptWatermark)return {status:'no watermark'};const epoch=mutationEpoch,result=await nativeEntryStreamOnly({getView:nativeReadView,watermark:receiptWatermark,ack,now,active:()=>streamAuthority()===true});const root=lastRestBookStart;if(result?.status==='matched'&&epoch===mutationEpoch&&Number.isFinite(root)&&now()>=root&&now()-root<=15000){const v=readView();fullAnchor={snapshot:result.state,start:root,epoch};fast?.capture(result.state,root,v,v);const scoped=localBaseline?.capture(result.state,root,v,v);nativeFast?.capture(result.state,root,scoped?.before??localBaseline?.view(v)??v,scoped?.after??localBaseline?.view(v)??v);}return result;}:undefined,verifyCoordinatedStreamOnly:streamAuthority?async (ack,accounts)=>{if(streamAuthority()!==true)return {status:'authority off'};if(!receiptWatermark)return {status:'no watermark'};const epoch=mutationEpoch,result=await coordinatedStreamOnly({getView:nativeReadView,watermark:receiptWatermark,ack,accounts,now,active:()=>streamAuthority()===true});const root=lastRestBookStart;if(result?.status==='matched'&&epoch===mutationEpoch&&Number.isFinite(root)&&now()>=root&&now()-root<=15000){const v=readView();fullAnchor={snapshot:result.state,start:root,epoch};fast?.capture(result.state,root,v,v);const scoped=localBaseline?.capture(result.state,root,v,v);nativeFast?.capture(result.state,root,scoped?.before??localBaseline?.view(v)??v,scoped?.after??localBaseline?.view(v)??v);}return result;}:undefined,verifyNativeMoveStreamOnly:streamAuthority?async ack=>{const epoch=mutationEpoch,result=await nativeMoveStreamOnly({getView:readView,watermark:receiptWatermark,ack,now,active:()=>streamAuthority()===true});const root=lastRestBookStart;if(result?.status==='matched'&&epoch===mutationEpoch&&Number.isFinite(root)&&now()>=root&&now()-root<=15000){/* Anchor the next step on the stream-verified book, but keep the time of the last complete REST book: a stream-only chain ends 15 s after it. */const v=readView();fullAnchor={snapshot:result.state,start:root,epoch};fast?.capture(result.state,root,v,v);const scoped=localBaseline?.capture(result.state,root,v,v);nativeFast?.capture(result.state,root,scoped?.before??localBaseline?.view(v)??v,scoped?.after??localBaseline?.view(v)??v);}return result;}:undefined,verifyNativeExecutionStream:(ack,state,evidence,proof)=>nativeExecutionReceipt(nativeReadView(),receiptWatermark,ack,state,evidence,now(),proof)}:{})}:{}),authorizeMutation:authorizeMutation?async()=>{if(await authorizeMutation()!==true)return false;ready();return true;}:undefined,beforeSend:(attempt,proof)=>{fast?.clear();nativeFast?.clear();fullAnchor=null;mutationEpoch++;if(!nativeUnitMove.nativeMove(attempt))nativeParents?.clear();const scopedNative=nativeUnitEntry.nativeUnit(attempt)||validCoordinatedRecovery(attempt);if(!scopedNative)localBaseline?.clear();const view=scopedNative?nativeReadView():readView(),watermark=nativeUnitMove.nativeMove(attempt)?captureNativeMoveWatermark(view,attempt,now()):captureOrderWatermark(view,attempt);beforeSend?.(attempt,proof);verifiedParents.begin(attempt);receiptWatermark=watermark;},onAcknowledged,onVerified,makeTag,observePreflight,isChain,continuationCandidate:allowChainedPending&&fast?(ack,action)=>createContinuationCandidate(readView,receiptWatermark,ack,action,now):undefined,observeReceipt:ack=>observeOrderReceipt(readView(),receiptWatermark,ack,now()),fastPreflight:fast?action=>fast.candidate(action):undefined,fastPreflightStatus:fast?()=>fast.reason():undefined,recovery,durable,readProtectedCloseEvidence:async ack=>{ready('reconcile');const evidence=await readProtectedCloseEvidence({token,ack,signal,fetcher,now,exactLookup:durable});ready('reconcile');return evidence;},readReductionEvidence:async ack=>{ready('reconcile');if(ack.coordinatedClose&&ack.command.route==='Position/partialCloseContract'){const receipt=await verifyCoordinatedReductionReceipt({getView:nativeReadView,watermark:receiptWatermark,ack,lookup:lookupNativeParent,now});ready('reconcile');tradingTrace.record('reduction-evidence',{operation:getTraceOperation?.(),status:receipt,source:'websocket-anchored'});if(receipt==='matched')return true;if(receipt==='conflict')return false;}const result=await readPracticeReductionEvidence({token,ack,signal,fetcher,now});ready('reconcile');if(ack.coordinatedClose)tradingTrace.record('reduction-evidence',{operation:getTraceOperation?.(),status:result?'matched':'unavailable',source:'rest'});return result;},readOrderEvidence:async ack=>{ready('reconcile');const evidence=await readPracticeOrderEvidence({token,ack,signal,fetcher,now,exactLookup:durable});ready('reconcile');return evidence;},send:async(route,body)=>{ready();if(body.accountId!==accountId||body.contractId!==undefined&&body.contractId!==contractId)fail('Practice identity changed.');return sendPracticeMutation(route,body,token,signal,fetcher);}});
 // Read-only evidence stays scoped to the existing authenticated device.
 // It does not touch pending commands or the durable interlock.
 const nativeInspector=createNativeGroupInspector({
  read:async()=>{ready('reconcile');const state=await readPracticeSnapshot({token,accountId,contractId,signal,fetcher,now,previouslyVerified:true,includeSuspended:true});ready('reconcile');return state;},
  lookup:async orderId=>{ready('reconcile');const result=await post('Order/searchById',{accountId,orderId},token,signal,fetcher);ready('reconcile');return result.order;},
  epoch:()=>mutationEpoch
 });
 const inspectProtection=async(options)=>{
  if(options?.nativeGroups===true)return {nativeGroups:await nativeInspector()};
  return summarizePracticeProtection(await read('reconcile'));
 };
 return {readScenarioBook:()=>read('reconcile'),preview:engine.preview,previewNativeMove:engine.previewNativeMove,confirmNativeMoveBatch:engine.confirmNativeMoveBatch,closeNativePosition:engine.closeNativePosition,coordinatedCloseExperiment:engine.coordinatedCloseExperiment,submitDirect:engine.submitDirect,canContinue:engine.canContinue,submitContinuation:engine.submitContinuation,canReadPendingVerification:engine.canReadPendingVerification,readPendingVerification:engine.readPendingVerification,currentVerification:engine.currentVerification,commitPendingVerification:engine.commitPendingVerification,streamReceipt:engine.streamReceipt,canRetryVerification:engine.canRetryVerification,requiresSafetyConfirmation:engine.requiresSafetyConfirmation,confirmPracticeCommand:engine.confirmPracticeCommand,reconcile:engine.reconcile,inspectProtection,reviewFlatRecovery:engine.reviewFlatRecovery,confirmFlatRecovery:engine.confirmFlatRecovery,diagnostic:()=>{const report=engine.diagnostic();return report?{...report,apiTraffic:traffic.report()}:null;},requestReport:traffic.report,locked:()=>!token||signal.aborted||engine.locked()};
}

// First shared-ticket integration exposes only a read-only preview capability.
// The production UI cannot obtain the mutation or reconciliation methods.
async function createPracticeDevicePreview(options){
 const session=await createPracticeDeviceExecution(options);
 return Object.freeze({preview:session.preview,locked:session.locked});
}

// Persist only the data needed to compare the exact prior command with
// subsequent provider evidence. Never persist the authentication result or
// full account lists; recovery never executes a stored command.
function practiceRecoveryRecord(attempt){
 const {command,context,sentAt,orderId,acknowledged,providerResult,trailExpectedTicks,coordinatedClose}=attempt;
 const scope=rows=>rows.filter(r=>r.accountId===context.accountId&&r.contractId===context.contractId);
 const fields=['id','accountId','contractId','type','status','side','size','limitPrice','stopPrice','trailPrice','averagePrice','creationTimestamp','updateTimestamp','fillVolume','parentOrderId','linkedOrderId'];
 const pick=row=>Object.fromEntries(fields.filter(k=>row[k]!==undefined).map(k=>[k,row[k]]));
 return {command:{route:command.route,body:{...command.body},...(command.protectedClose===true?{protectedClose:true}:{}),...(command.nativeGroupClose===true?{nativeGroupClose:true}:{}),...(command.nativeTargetExit===true?{nativeTargetExit:true}:{}),...(command.nativeUnitEntry===true?{nativeUnitEntry:true}:{}),...(command.nativeUnitMove===true?{nativeUnitMove:true}:{})},context:{accountId:context.accountId,contractId:context.contractId,tickSize:context.tickSize,orders:scope(context.orders).map(pick),positions:scope(context.positions).map(pick)},sentAt,orderId,acknowledged:acknowledged===true,...(coordinatedClose?{coordinatedClose}:{}),...(Number.isSafeInteger(trailExpectedTicks)?{trailExpectedTicks}:{}),...(safeMutationDiagnostic(providerResult)?{providerResult:safeMutationDiagnostic(providerResult)}:{})};
}
function validRecoveryRecord(record,accountId,contractId,now=Date.now()){
 const c=record?.context,b=record?.command?.body,route=record?.command?.route;
 if(!id(accountId)||!contract(contractId)||c?.accountId!==accountId||c.contractId!==contractId||b?.accountId!==accountId||!MUTATION_ROUTES.has(route)||!positive(c.tickSize)||!Number.isFinite(record.sentAt)||record.sentAt>now||now-record.sentAt>7*86400000||record.orderId!==null&&!id(record.orderId)||typeof record.acknowledged!=='boolean')return false;
 try{
  validateOpenRows(c.orders,accountId,'order',true);validateOpenRows(c.positions,accountId,'position');
  if([...c.orders,...c.positions].some(r=>r.contractId!==contractId))return false;
  if(Object.hasOwn(record,'coordinatedClose'))return !record.command.nativeUnitMove&&!record.command.nativeUnitEntry&&!record.command.nativeTargetExit&&validCoordinatedRecovery(record)&&nativeGroupClose.validBody(c,b,route);
  if(Object.hasOwn(record.command,'legDiscovery'))return legDiscovery.validLegRecord(record);
  if(record.command.nativeUnitMove===true)return nativeUnitMove.nativeMove(record)&&record.orderId===b.orderId&&!!nativeUnitMove.validMove(c,b);
  if(record.command.nativeUnitEntry===true)return nativeUnitEntry.nativeUnit(record)&&(!record.acknowledged||id(record.orderId))&&nativeUnitEntry.validUnit(c,b);
  if(record.command.nativeTargetExit===true)return nativeGroupClose.nativeTarget(record)&&record.orderId===b.orderId&&!!nativeGroupClose.targetGroup(c,b);
  if(record.command.nativeGroupClose===true)return nativeGroupClose.nativeClose(record)&&record.orderId===null&&nativeGroupClose.validBody(c,b,route);
  if(route==='Order/place'&&record.command.protectedClose===true)return b.contractId===contractId&&b.type===2&&size(b.size,contractId)&&protectedCloseCandidate(c.positions,c.orders)&&c.positions[0].size+b.size<=practiceQuantityCeiling(contractId)&&b.side===(c.positions[0].type===1?0:1)&&b.limitPrice===null&&b.stopPrice===null&&b.trailPrice===null&&!b.stopLossBracket&&!b.takeProfitBracket&&typeof b.customTag==='string'&&/^rrp-[a-zA-Z0-9-]{1,80}$/.test(b.customTag);
  if(isTrailingMutation(record.command)){
   const ticks=record.trailExpectedTicks;
   if(!Number.isSafeInteger(ticks)||ticks<1||ticks>MAX_TRAIL_TICKS||!distanceTicks(b.trailPrice,c.tickSize)||b.stopLossBracket||b.takeProfitBracket)return false;
   if(route==='Order/place')return b.contractId===contractId&&[0,1].includes(b.side)&&size(b.size,contractId)&&b.limitPrice===null&&b.stopPrice===null&&c.orders.length===0&&c.positions.length===0&&typeof b.customTag==='string'&&/^rrp-[a-zA-Z0-9-]{1,80}$/.test(b.customTag);
   return (c.positions.length===0&&c.orders.length===1&&isTrailingRow(c.orders[0])&&c.orders[0].id===b.orderId||nativeTrailingExit(c,b.orderId))&&b.orderId===record.orderId&&!Object.hasOwn(b,'size')&&!Object.hasOwn(b,'limitPrice')&&!Object.hasOwn(b,'stopPrice');
  }
  if(bracketRequested(record.command))return validBracketBody(b)&&b.contractId===contractId&&[1,2,4].includes(b.type)&&[0,1].includes(b.side)&&size(b.size,contractId)&&c.orders.length===0&&c.positions.length===0&&typeof b.customTag==='string'&&/^rrp-[a-zA-Z0-9-]{1,80}$/.test(b.customTag);
  if(route==='Order/place')return b.contractId===contractId&&[1,2,4].includes(b.type)&&[0,1].includes(b.side)&&size(b.size,contractId)&&typeof b.customTag==='string'&&/^rrp-[a-zA-Z0-9-]{1,80}$/.test(b.customTag)&&c.orders.length===0&&(c.positions.length===0||c.positions.length===1&&!b.stopLossBracket&&!b.takeProfitBracket&&c.positions[0].type===(b.side===0?1:2)&&c.positions[0].size+b.size<=practiceQuantityCeiling(contractId));
  if(route==='Position/partialCloseContract')return b.contractId===contractId&&record.orderId===null&&(record.command.protectedClose===true?size(b.size,contractId)&&protectedCloseCandidate(c.positions,c.orders)&&b.size<c.positions[0].size:c.orders.length===0&&c.positions.length===1&&size(b.size,contractId)&&b.size<c.positions[0].size);
  if(route==='Position/closeContract')return b.contractId===contractId&&record.orderId===null&&(record.command.protectedClose===true?protectedCloseCandidate(c.positions,c.orders):c.orders.length===0&&c.positions.length===1);
  if(route==='Order/modify'&&Object.hasOwn(b,'size')){
   const row=c.orders.find(o=>o.id===b.orderId);
   return id(b.orderId)&&record.orderId===b.orderId&&c.positions.length===0&&c.orders.length===1&&!!row&&[1,4].includes(row.type)&&[1,6].includes(row.status)&&row.fillVolume===0&&row.parentOrderId==null&&row.linkedOrderId==null&&size(b.size,contractId)&&b.size!==row.size;
  }
  return id(b.orderId)&&record.orderId===b.orderId&&c.orders.some(o=>o.id===b.orderId);
 }catch{return false;}
}
async function createGuardedPracticeEntry({guard,management=false,makeTag=()=>('rrp-'+globalThis.crypto.randomUUID()),...options}){
 if(!guard)fail('Practice submission interlock unavailable.');
 const durable=management===true;
 const recovered=durable&&guard.blocked()?guard.recovery():null;
 if(guard.blocked()&&(!recovered||!(recovered.records??[recovered.record]).every(record=>validRecoveryRecord(record,options.accountId,options.contractId,(options.now??Date.now)()))))fail('Practice submission interlock locked.');
 const chainEnabled=durable&&!recovered&&options.allowChainedPending===true&&typeof options.getFastView==='function';
 const isChain=()=>!!guard.recovery()?.records;
 const open=()=>createPracticeDeviceExecution({...options,allowChainedPending:chainEnabled,isChain,includeSuspended:management,durable,makeTag:durable?makeTag:undefined,recovery:recovered?.record??null,
  beforeSend:(attempt,proof)=>proof?guard.appendPending(practiceRecoveryRecord(attempt),proof):guard.mark(durable?practiceRecoveryRecord(attempt):null),
  onAcknowledged:durable?attempt=>guard.updateRecord(practiceRecoveryRecord(attempt)):undefined,onVerified:()=>isChain()?guard.clearVerifiedChain():guard.clearVerified()});
 const engine=await (recovered?guard.runRecovery(recovered.marker,open):open());
 let background=null,submitting=null;
 const canContinue=action=>{
  if(!chainEnabled||!background||submitting||!guard.owns())return false;
  const entries=guard.recoveries(),at=(options.now??Date.now)();
  return !!entries?.length&&entries.length<MAX_CHAIN&&at>=entries[0].record.sentAt&&at-entries[0].record.sentAt<=MAX_CHAIN_AGE_MS&&engine.canContinue(action);
 };
 function submitDirect(action,getPreferences){
  if(recovered||!durable||!directAction(action)||submitting||guard.blocked()&&!canContinue(action))fail('Direct Practice action unavailable.');
  if(!chainEnabled)return guard.runNew(()=>engine.submitDirect(action,getPreferences));
  const work=guard.runNext(continuing=>{
   if(!continuing)return engine.submitDirect(action,getPreferences);
   // The lock owns the latest ledger revision. Recheck the same-order
   // event immediately before authorization and again before the send.
   const entries=guard.recoveries(),at=(options.now??Date.now)();
   if(!background||!guard.owns()||!entries?.length||entries.length>=MAX_CHAIN||at-entries[0].record.sentAt>MAX_CHAIN_AGE_MS||at<entries[0].record.sentAt||!engine.canContinue(action))fail('Pending order continuation unavailable. No order sent.');
   return engine.submitContinuation(action,getPreferences);
  });
  const task=work.finally(()=>{if(submitting===task)submitting=null;});
  submitting=task;return task;
 }
 async function reconcileLatest(){
  // There is one coalescing read worker. A newer acknowledged mutation
  // makes the older in-flight result obsolete; no older read may clear it.
  for(let i=0;i<=MAX_CHAIN;i++){
   if(submitting)await submitting.catch(()=>{});
   if(!engine.canReadPendingVerification())return {outcome:null,locked:guard.blocked()};
   const result=await engine.readPendingVerification();
   if(submitting)await submitting.catch(()=>{});
   if(result.superseded||!engine.currentVerification(result))continue;
   try{
    const committed=await guard.runOwned(()=>engine.commitPendingVerification(result));
    if(committed.superseded)continue;
    return {outcome:committed.outcome,locked:guard.blocked()||committed.locked};
   }catch(error){
    if(submitting||!engine.currentVerification(result))continue;
    throw error;
   }
  }
  return {outcome:null,locked:guard.blocked()};
 }
 function reconcile(){
  if(background)return background;
  if(chainEnabled&&engine.canReadPendingVerification()){
   const task=reconcileLatest().finally(()=>{if(background===task)background=null;});
   background=task;return task;
  }
  return (recovered?guard.runOwned:guard.runVerification??guard.runOwned)(async()=>{
   const result=await engine.reconcile({release:true});
   const locked=guard.blocked()||result.locked;
   return {outcome:result.outcome,locked,...(!locked&&result.outcome==='native-unit-filled'&&result.standbyRecord?{standbyRecord:result.standbyRecord}:{})};
  });
 }
 return Object.freeze({
  recoveryOnly:!!recovered,
  inspectProtection:engine.inspectProtection,
  readScenarioBook:async()=>{if(recovered||!management||guard.blocked()||engine.locked())fail('Scenario book unavailable.');const state=await engine.readScenarioBook();if(guard.blocked()||engine.locked())fail('Scenario book changed.');return state;},
  reconcileScenario:()=>{if(recovered||!management||background||submitting||!guard.owns())fail('Scenario reconciliation unavailable.');return (guard.runVerification??guard.runOwned)(async()=>{const result=await engine.reconcile({release:true});return {outcome:result.outcome,locked:guard.blocked()||result.locked,state:result.state,...(typeof result.verificationSource==='string'?{verificationSource:result.verificationSource}:{}),...(typeof result.streamCheck==='string'?{streamCheck:result.streamCheck}:{})};});},
  diagnostic:engine.diagnostic,
  requestReport:engine.requestReport,
  streamReceipt:engine.streamReceipt,
  reviewFlatRecovery:()=>guard.runOwned(()=>engine.reviewFlatRecovery()),
  confirmFlatRecovery:()=>guard.runOwned(()=>engine.confirmFlatRecovery()),
  preview:action=>{if(recovered||!management&&action?.type==='trailing'||!(management?['place','modify','modifyTrail','cancel','close','partialClose','breakeven','protectedClose','protectedReduce','protectedAdd','nativeTargetExit','nativeUnitEntry','nativeUnitMove','nativeLegResize','nativeLegExit']:['place']).includes(action?.kind)||guard.blocked())fail('Practice action unavailable.');return engine.preview(action);},
  previewNativeMove:action=>{if(recovered||!management||action?.kind!=='nativeUnitMove'||guard.blocked())fail('Practice action unavailable.');return engine.previewNativeMove(action);},
  confirmNativeMoveBatch:ticket=>{if(recovered||!management||ticket?.nativeBatchMove!==true)fail('Practice action unavailable.');return guard.runNew(()=>engine.confirmNativeMoveBatch(ticket));},
  closeNativePosition:request=>{if(recovered||!management||guard.blocked())fail('Practice close unavailable.');return guard.runNew(()=>engine.closeNativePosition(request));},
  coordinatedCloseExperiment:request=>{if(recovered||!management||guard.blocked())fail('Coordinated Practice close unavailable.');return guard.runNew(()=>engine.coordinatedCloseExperiment(request));},
  submitDirect,canContinue,
  requiresSafetyConfirmation:ticket=>!!recovered||guard.blocked()||engine.requiresSafetyConfirmation(ticket),
  confirmPracticeCommand:ticket=>{if(recovered||!(management?MUTATION_ROUTES.has(ticket?.route):ticket?.route==='Order/place'))fail('Practice action unavailable.');return guard.runNew(()=>engine.confirmPracticeCommand(ticket));},
  reconcile,
  locked:()=>!!recovered||guard.blocked()||engine.locked(),
  canReconcile:()=>guard.owns(),
  canRetryVerification:()=>guard.owns()&&!recovered&&engine.canRetryVerification()
 });
}
module.exports={sendPracticeMutation,explicitModifyRejection,safeMutationDiagnostic,summarizePracticeProtection,practiceProviderName,practiceEligibility,checkPracticeDevice,preparePracticeCommand,createPracticeExecution,readPracticeSnapshot,createPracticeDeviceExecution,createPracticeDevicePreview,createGuardedPracticeEntry,validRecoveryRecord,secureOrigin,practiceQuantityCeiling,readPracticeNativeBook};
