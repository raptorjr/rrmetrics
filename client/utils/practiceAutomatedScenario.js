// Finite, locally initiated Practice scenario orchestration. No transport,
// credentials, timers that send orders, eval, arbitrary provider routes or retries.
const {nativeMoveBook,planMove,movePriceValid}=require('./practiceNativeUnitMove');
const {nativeCloseState,nativeCloseUnitAction,nativeCloseBookKey}=require('./practiceNormalNativeEntry');
const {targetPriceValid}=require('./practiceNativeGroupClose');
const {bracketChildrenMatch,signedBracketFields}=require('./practiceNativeBrackets');
const {distanceTicks,trailLevelTicks,standaloneTrailReviewKey,MAX_TRAIL_TICKS}=require('./practiceTrailingStop');
const {SCHEMA,RESULT_SCHEMA,SAFE_PENDING_REASONS,COMPILE_REASONS,REVIEW_FAILURE_REASONS,ROUTES,OUTCOMES,coordinatedOp,pendingKind,pendingEntry,pendingMove,pendingResize,pendingCancel,bracketPendingEntry,bracketPendingOp,plain,keys,offset,parseAutomatedScenario}=require('../../shared/practiceAutomatedScenarioPlan');
const stop=(message)=>{throw Error(message);};
const MAX_MS=60000;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Bounded read-only observation, never a retry of the mutation. The first
// unresolved read can straddle provider order events; extend only while the
// exact protected book remains known (including a bounded provider reprice).
async function observeScenarioResult({adapter,nativeExit,alive,delay,trace,operation,clock,onRead}){
 let result,details={},attempts=0;
 const read=async()=>{attempts++;trace.record('verify-start',{operation,attempt:attempts});const at=clock();result=await adapter.reconcile();details=adapter.diagnostic?.()??{};trace.record('verify-end',{operation,...details,reason:details.targetPendingReason,outcome:result?.outcome,locked:result?.locked,verificationMs:clock()-at,attempt:attempts});onRead(result,details,attempts);};
 await read();
 const canRead=()=>nativeExit&&result?.locked===true&&!result.outcome&&alive()&&adapter.canRetry?.()===true&&!adapter.rateLimited?.();
 for(const ms of [150,2000]){
  if(!canRead()||ms===2000&&details.targetStillWorking!==true&&details.targetRepricedWorking!==true)break;
  trace.record('verify-wait',{operation,delayMs:ms});await delay(ms);if(!canRead())break;await read();
 }
 return result;
}
// Local-only correlation for a later authoritative reconciliation. Never
// persist the account/order identifiers or interpret a wake as proof.
function pendingScenarioExitKey(result,record){
 const row=result?.steps?.at(-1),c=record?.context,b=record?.command?.body;
 if(result?.status!=='stopped'||row?.operation!=='nativeExit'||row.status!=='stopped'||row.acknowledged!==true||row.locked!==true||record?.acknowledged!==true||record.command?.nativeTargetExit!==true||record.command?.protectedClose!==true||record.command?.route!=='Order/modify'||!Number.isFinite(record.sentAt)||!Number.isSafeInteger(record.orderId)||record.orderId!==b?.orderId||!c||!Number.isSafeInteger(c.accountId)||typeof c.contractId!=='string'||c.positions?.length!==1||c.positions[0].size!==row.previousQuantity)return null;
 return JSON.stringify([c.accountId,c.contractId,record.orderId,record.sentAt]);
}
function lateScenarioResult(result,key,record,verified,diagnostic,elapsedAfterStopMs){
 if(!key||key!==pendingScenarioExitKey(result,record)||result.lateVerification||verified?.outcome!=='native-target-filled'||verified.locked!==false||!Number.isFinite(elapsedAfterStopMs)||elapsedAfterStopMs<0)return null;
 // The guarded public reconcile adapter returns only outcome/lock; its
 // diagnostic is derived from the same authoritative whole-account read.
 const previous=record.context.positions[0].size,quantity=previous-1;
 if(diagnostic?.nativeTargetExit!==true||diagnostic.outcome!==verified.outcome||diagnostic.singlePairExitObserved!==true||diagnostic.previousQuantity!==previous||diagnostic.currentQuantity!==quantity||diagnostic.accountWorkingOrders!==2*quantity||diagnostic.accountOpenPositions!==(quantity?1:0))return null;
 return {...result,lateVerification:{outcome:'native-target-filled',elapsedAfterStopMs:Math.round(elapsedAfterStopMs),currentQuantity:quantity,workingOrders:diagnostic.accountWorkingOrders}};
}
const usesNativeScenario=plan=>plan.steps.some(s=>s.op==='nativeEntry'||bracketPendingOp(s.op));
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const id=n=>Number.isSafeInteger(n)&&n>0;
// A pending native parent is not an active position or an active bracket.
// Admit only its isolated, exactly linked, priced suspended book. The
// entry reconciler separately verifies the requested distances.
function pendingBracketBook(b){
 if(!b||b.activeContract!==true||!Array.isArray(b.positions)||b.positions.length!==0||!Array.isArray(b.orders)||b.orders.length!==3||new Set(b.orders.map(o=>o?.id)).size!==3)return null;
 const parents=b.orders.filter(o=>o?.parentOrderId==null),parent=parents[0];
 if(parents.length!==1||!parent||![1,4].includes(parent.type)||![0,1].includes(parent.side)||![1,6].includes(parent.status)||parent.linkedOrderId!=null||!positive(parent.type===1?parent.limitPrice:parent.stopPrice))return null;
 const children=b.orders.filter(o=>o!==parent),target=children.find(o=>o?.type===1),sl=children.find(o=>[4,5].includes(o?.type));
 if(!target||!sl||!positive(target.limitPrice)||!(sl.type===4?positive(sl.stopPrice):distanceTicks(sl.trailPrice,b.tickSize)!==null&&distanceTicks(sl.trailPrice,b.tickSize)<=MAX_TRAIL_TICKS))return null;
 if(b.orders.some(o=>!o||!id(o.id)||o.accountId!==b.accountId||o.contractId!==b.contractId||o.size!==1||o.fillVolume!==0)||children.some(o=>o.parentOrderId!==parent.id||o.status!==8||o.side!==1-parent.side)||target.linkedOrderId!=null&&target.linkedOrderId!==sl.id||sl.linkedOrderId!=null&&sl.linkedOrderId!==target.id)return null;
 return {parent,children};
}
function scenarioBookKey(b){
 if(!b||b.activeContract!==true||!id(b.accountId)||typeof b.contractId!=='string'||!positive(b.tickSize)||!Array.isArray(b.positions)||!Array.isArray(b.orders)||b.positions.length>1||b.orders.length>4)return null;
 if(b.positions.length&&b.orders.length){
  const native=nativeMoveBook(b);if(!native||!b.activeContract||native.shape.position.size>2)return null;
  return JSON.stringify([native.key,b.orders.map(o=>[o.id,o.updateTimestamp??null]).sort((a,b)=>a[0]-b[0]),b.positions.map(p=>[p.id,p.creationTimestamp??null,p.updateTimestamp??null])]);
 }
 if(b.orders.length>1){
  if(!pendingBracketBook(b))return null;
  return JSON.stringify([b.accountId,b.contractId,b.tickSize,b.orders.map(o=>[o.id,o.type,o.side,o.status,o.size,o.fillVolume,o.limitPrice??null,o.stopPrice??null,o.trailPrice??null,o.parentOrderId??null,o.linkedOrderId??null,o.updateTimestamp??null,o.customTag??null]).sort((a,b)=>a[0]-b[0])]);
 }
 if([...b.orders,...b.positions].some(o=>!o||o.accountId!==b.accountId||o.contractId!==b.contractId||!id(o.id)))return null;
 if(b.positions.some(p=>p.size!==1||![1,2].includes(p.type)||!positive(p.averagePrice))||b.orders.some(o=>![1,4,5].includes(o.type)||!(o.type===5?o.size===1:[1,2].includes(o.size))||![0,1].includes(o.side)||![1,6].includes(o.status)||o.fillVolume!==0||o.parentOrderId!=null||o.linkedOrderId!=null||!(o.type===5?distanceTicks(o.trailPrice,b.tickSize)!==null&&distanceTicks(o.trailPrice,b.tickSize)<=MAX_TRAIL_TICKS:positive(o.type===1?o.limitPrice:o.stopPrice))))return null;
 // A working standalone trailing entry has a moving provider-controlled stop
 // price and timestamp. Fence on the stable full-account entry instead.
 if(b.orders[0]?.type===5)return standaloneTrailReviewKey(b);
 return JSON.stringify([b.accountId,b.contractId,b.tickSize,b.positions.map(p=>[p.id,p.type,p.size,p.averagePrice,p.creationTimestamp??null,p.updateTimestamp??null]),b.orders.map(o=>[o.id,o.type,o.side,o.status,o.size,o.fillVolume,o.type===1?o.limitPrice:o.type===4?o.stopPrice:o.trailPrice,o.parentOrderId??null,o.linkedOrderId??null,o.updateTimestamp??null,o.customTag??null])]);
}
const empty=b=>!!scenarioBookKey(b)&&b.positions.length===0&&b.orders.length===0;
const sameScope=(a,b)=>a.accountId===b.accountId&&a.contractId===b.contractId&&a.tickSize===b.tickSize;
function compileStep(step,book,mark,{nativeAttested=false}={}){
 const key=scenarioBookKey(book);if(!key)stop('Unexpected account book.');
 let action,limit=null;
 if(bracketPendingOp(step.op)){
  if(!nativeAttested||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(book.contractId)||!positive(mark))stop('Native scenario requires attested MGC Practice Auto OCO mode.');
  if(step.op==='bracketCancel'){
   const view=pendingBracketBook(book);if(!view)stop('Expected one pending bracket parent and two suspended children.');
   return {action:{kind:'cancel',orderId:view.parent.id,scenarioBookKey:key},limit:null};
  }
  if(!empty(book))stop('Expected a completely flat account.');
  const stopOrder=step.op==='bracketStopEntry',direction=(step.side==='buy'?-1:1)*(stopOrder?-1:1);
  const price=Number(((Math.round(mark/book.tickSize)+direction*step.offsetTicks)*book.tickSize).toPrecision(14));
  if(!positive(price)||!(direction<0?price<mark:price>mark))stop('Pending bracket entry requires a fresh non-triggered price.');
  action={kind:'place',type:stopOrder?'stop':'limit',quantity:1,side:step.side,price,brackets:{mode:'auto-oco',stopKind:step.stopKind,stopTicks:step.stopTicks,targetTicks:step.targetTicks},scenarioBookKey:key};
  return {action,limit:{side:step.side,price,...(stopOrder?{stop:true}:{})}};
 }
 if(['nativeEntry','nativeMove','nativeExit'].includes(step.op)||coordinatedOp(step.op)){
  if(!nativeAttested||!/^CON\.F\.US\.MGC\.[A-Z]\d{1,4}$/.test(book.contractId)||!positive(mark))stop('Native scenario requires attested MGC Practice Auto OCO mode.');
  const native=nativeMoveBook(book),p=native?.shape.position;
  if(step.op==='nativeEntry'){
   if(!empty(book)&&(!p||p.size>=2||p.type!==(step.side==='buy'?1:2)))stop('Expected flat or same-side complete native book.');
   action={kind:'nativeUnitEntry',type:'market',side:step.side,quantity:1,nativeBracketConfirmed:true,brackets:{mode:'auto-oco',stopKind:'fixed',stopTicks:step.stopTicks,targetTicks:step.targetTicks},...(p?{positionId:p.id}:{})};
  }else{
   if(!p)stop('Complete linked native pairs required.');
   if(coordinatedOp(step.op)){
    const reduction=step.op==='coordinatedReduction';
    if(reduction?p.size!==2:![1,2].includes(p.size))stop('Coordinated exit quantity mismatch.');
    // Use the lower filled-parent identity as a deterministic selected pair,
    // not a price rank or a guess about the broker's lot accounting.
    const groups=native.units.slice().sort((a,b)=>a.parentId-b.parentId);
    if(reduction&&(groups[0].target.limitPrice===groups[1].target.limitPrice||groups[0].stop.stopPrice===groups[1].stop.stopPrice))stop('Expected distinguishable native pairs.');
    const view=nativeCloseState(book,null),bookKey=nativeCloseBookKey(view?.position,view?.orders);
    if(!bookKey)stop('Coordinated book unavailable.');
    action={kind:step.op,quantity:reduction?1:p.size,positionId:p.id,bookKey,...(reduction?{retireTargetId:groups[0].target.id}:{})};
   }else if(step.op==='nativeExit'){
    action=nativeCloseUnitAction(nativeCloseState(book,mark));if(!action)stop('Bounded native target exit unavailable.');
   }else{
    const dir=p.type===1?1:-1,role=step.exitKind,field=role==='target'?'limitPrice':'stopPrice';
    const price=Number(((Math.round(mark/book.tickSize)+dir*(role==='target'?1:-1)*step.offsetTicks)*book.tickSize).toPrecision(14));
    for(const g of native.units.slice().sort((a,b)=>a[role].id-b[role].id)){
     const previousPrice=g[role][field],level=native.allocation[role==='target'?'targets':'stops'].find(l=>l.priceTicks===g[role+'Ticks']);
     const candidate={kind:'nativeUnitMove',bookKey:native.key,positionId:p.id,exitKind:role,previousPrice,price,quantity:level.quantity,moveQuantity:1,marketPrice:mark,expectedOrderId:g[role].id};
     if(planMove(book,candidate).body){action=candidate;break;}
    }
    if(!action)stop('No rank-preserving native move available.');
   }
  }
  return {action:{...action,scenarioBookKey:key},limit:null};
 }
 const kind=pendingKind(step.op),stopOrder=kind==='stop',trail=kind==='trail',priceField=stopOrder?'stopPrice':trail?'trailPrice':'limitPrice',entry=pendingEntry(step.op),move=pendingMove(step.op),resize=pendingResize(step.op);
 const prior=book.orders[0],increase=step.op.endsWith('Increase'),decrease=step.op.endsWith('Decrease');
 if(step.op==='marketEntry'||entry){
  if(!empty(book))stop('Expected a completely flat account.');
  action={kind:'place',type:step.op==='marketEntry'?'market':trail?'trailing':kind,quantity:1,side:step.side};
 }else if(step.op==='marketClose'){
  if(book.positions.length!==1||book.orders.length)stop('Expected one unprotected position.');
  action={kind:'close',positionId:book.positions[0].id};
 }else{
  if(book.orders.length!==1||book.positions.length||prior.type!==(stopOrder?4:trail?5:1))stop(stopOrder?'Expected one unfilled test stop.':trail?'Expected one unfilled test trailing entry.':'Expected one unfilled test limit.');
  if(prior.size!==(decrease?2:1))stop('Expected one unchanged test pending order at the planned size.');
  action={kind:move?(trail?'modifyTrail':'modify'):resize?'modify':'cancel',orderId:prior.id,expectedSize:prior.size,...(trail?{expectedTrailDistance:prior.trailPrice}:{expectedPrice:prior[priceField]})};
  if(resize)action.quantity=increase?2:1;
 }
 if(entry||move||resize){
  const side=entry?step.side:prior.side===0?'buy':'sell';
  const direction=(side==='buy'?-1:1)*(stopOrder||trail?-1:1);
  const price=resize?prior[priceField]:Number(((Math.round(mark/book.tickSize)+direction*step.offsetTicks)*book.tickSize).toPrecision(14));
  if(!positive(mark)||!positive(price)||!(direction<0?price<mark:price>mark))stop(trail?'Fresh distinct trailing level unavailable.':stopOrder?'Fresh distinct non-triggered stop unavailable.':'Fresh distinct non-marketable limit unavailable.');
  if(trail){
   const distance=trailLevelTicks(price,mark,side==='buy'?0:1,book.tickSize);
   if(distance===null||move&&distance===distanceTicks(prior.trailPrice,book.tickSize))stop('Fresh distinct trailing level unavailable.');
   action.marketPrice=mark;action.price=price;
   limit={side,price,stop:true,trail:true,tickSize:book.tickSize,...(move?{previousDistance:distanceTicks(prior.trailPrice,book.tickSize)}:{})};
  }else{
   if(move&&(price===prior[priceField]||!(direction<0?prior[priceField]<mark:prior[priceField]>mark)))stop(stopOrder?'Fresh distinct non-triggered stop unavailable.':'Fresh distinct non-marketable limit unavailable.');
   if(!resize)action.price=price;
   limit={side,price,...(stopOrder?{stop:true}:{}),...(move?{previousPrice:prior[priceField]}:{})};
  }
 }
 return {action:{...action,scenarioBookKey:key},limit};
}
function verifiedStep(step,before,after,ack,action){
 if(!scenarioBookKey(after)||!sameScope(before,after))return false;
 if(bracketPendingOp(step.op)){
  if(step.op==='bracketCancel')return !!pendingBracketBook(before)&&empty(after);
  const view=pendingBracketBook(after),type=step.op==='bracketLimitEntry'?1:4,side=step.side==='buy'?0:1,field=type===1?'limitPrice':'stopPrice';
  return !!view&&view.parent.id===ack.orderId&&view.parent.type===type&&view.parent.side===side&&view.parent[field]===action.price&&bracketChildrenMatch({body:{type,side,size:1,[field]:action.price,...signedBracketFields(action.brackets,side)},parent:view.parent,children:view.children,tickSize:after.tickSize});
 }
 if(coordinatedOp(step.op)){
  if(step.op==='coordinatedClose')return empty(after);
  const old=nativeMoveBook(before),next=nativeMoveBook(after),retired=old?.units.find(g=>g.target.id===action.retireTargetId);
  if(!old||!next||!retired||old.shape.position.size!==2||next.shape.position.size!==1||next.shape.position.id!==old.shape.position.id||next.shape.position.type!==old.shape.position.type)return false;
  const survivor=old.units.find(g=>g.parentId!==retired.parentId),actual=next.units[0];
  const childKey=o=>JSON.stringify([o.id,o.parentOrderId,o.linkedOrderId??null,o.type,o.side,o.size,o.fillVolume,o.limitPrice??null,o.stopPrice??null,o.trailPrice??null]);
  return actual.parentId===survivor.parentId&&childKey(actual.target)===childKey(survivor.target)&&childKey(actual.stop)===childKey(survivor.stop);
 }
 if(step.op==='nativeEntry'||step.op==='nativeMove'||step.op==='nativeExit'){
  const old=nativeMoveBook(before),next=nativeMoveBook(after),qty=old?.shape.position.size??0;
  if(step.op==='nativeExit'&&qty===1)return empty(after);
  if(!next||next.shape.position.size!==qty+(step.op==='nativeEntry'?1:step.op==='nativeExit'?-1:0))return false;
  if(step.op==='nativeEntry')return next.shape.position.type===(step.side==='buy'?1:2)&&next.units.some(g=>g.parentId===ack.orderId)&&(!old||old.units.every(g=>next.units.some(n=>n.parentId===g.parentId)));
  return !!old&&next.shape.position.id===old.shape.position.id&&next.shape.position.type===old.shape.position.type;
 }
 if(step.op==='marketClose'||pendingCancel(step.op))return empty(after);
 if(step.op==='marketEntry')return after.orders.length===0&&after.positions.length===1&&after.positions[0].type===(step.side==='buy'?1:2);
 const o=after.orders[0],prior=before.orders[0],kind=pendingKind(step.op),trail=kind==='trail',field=kind==='stop'?'stopPrice':trail?'trailPrice':'limitPrice',entry=pendingEntry(step.op),resize=pendingResize(step.op);
 if(after.positions.length!==0||after.orders.length!==1||o.type!==(kind==='stop'?4:trail?5:1)||o.id!==(entry?ack.orderId:prior?.id)||o.side!==(entry?(step.side==='buy'?0:1):prior?.side)||o.size!==(resize?action.quantity:1))return false;
 if(trail)return entry||o.trailPrice!==prior.trailPrice;
 return o[field]===(resize?prior[field]:action.price);
}
function createAutomatedScenario({source,adapter,active,mark,nativeAttested=false,clock=()=>performance.now(),delay=wait,onProgress=()=>{},trace,setOperation=()=>{}}){
 const plan=parseAutomatedScenario(source);
 let started=null,used=false,stopped=false,limit=null,nativeCheck=null,phase='idle',rows=[],stage='initial',currentOperation=null,stepStarted=null,finishTrace=null,pendingTraceOperation=null;
 const tally=row=>{const requests=trace.report().events.filter(e=>e.event==='request-start'&&e.operation===currentOperation);row.requests=requests.length;row.requestsByRoute={};for(const e of requests)if(e.route)row.requestsByRoute[e.route]=(row.requestsByRoute[e.route]??0)+1;row.totalMs=Math.round(clock()-stepStarted);};
 const alive=()=>{try{return started!==null&&!stopped&&clock()-started<MAX_MS&&active()===true&&trace.isRecording();}catch{return false;}};
 const canSend=()=>{if(!alive()||phase!=='confirm')return false;try{const value=mark();if(!positive(value))return false;if(limit){const below=(limit.side==='buy')!==!!limit.stop,away=p=>below?p<value:p>value;if(!away(limit.price)||limit.previousPrice!==undefined&&!away(limit.previousPrice))return false;if(limit.trail){const ticks=trailLevelTicks(limit.price,value,limit.side==='buy'?0:1,limit.tickSize);if(ticks===null||ticks===limit.previousDistance)return false;}}return !nativeCheck||nativeCheck(value);}catch{return false;}};
 const publish=(status,message)=>{const out={schema:RESULT_SCHEMA,name:plan.name,status,message,steps:rows.map(r=>({...r})),durationMs:started===null?0:Math.round(clock()-started)};try{onProgress(out);}catch{}return out;};
 const check=()=>{if(!alive()||adapter.locked()||adapter.rateLimited?.())stop('Run stopped, scope unavailable, interlock or provider cooldown.');};
 async function run(){
  if(used)stop('A reviewed run can only start once.');used=true;
  if(trace.isRecording()||active()!==true)stop('Stop other recording and check the selected Practice scope.');
  started=clock();trace.start();let final;
  try{
   publish('running','Checking complete account book.');check();
   let book=await adapter.readBook();check();if(!empty(book))stop('Start requires a completely flat, order-free Practice account.');
   const scope=book;
   for(let i=0;i<plan.steps.length;i++){
    check();const step=plan.steps[i],at=clock(),operation=trace.nextOperation();
    currentOperation=operation;stepStarted=at;setOperation(operation);stage='compile';
    const row={step:i+1,operation:step.op,status:'running'};rows.push(row);publish('running','Executing step '+(i+1)+'.');
    const {action,limit:nextLimit}=compileStep(step,book,mark(),{nativeAttested});limit=nextLimit;nativeCheck=null;
    if(step.op==='nativeMove'){
     const b=planMove(book,action).body;nativeCheck=m=>movePriceValid(book,b,m);
    }else if(step.op==='nativeExit'){
     const b={accountId:book.accountId,orderId:action.orderId,limitPrice:action.price};nativeCheck=m=>targetPriceValid(book,b,m);
    }
    stage='preview';
    trace.record('action',{operation,action:action.kind,quantity:action.quantity,order:action.orderId,position:action.positionId,marketPrice:mark()});
    trace.record('preview-start',{operation,action:action.kind});
    const composite=coordinatedOp(step.op);
    if(composite&&typeof adapter.coordinatedClose!=='function')stop('Coordinated Practice scenario unavailable.');
    // The guarded composite command performs its own fresh exact-book and
    // filled-parent preflight, then authorizes once before durable dispatch.
    const reviewed=composite?{route:ROUTES[step.op]}:await adapter.preview(action);check();
    if(reviewed?.route!==ROUTES[step.op])stop('Reviewed operation differs from plan.');
    row.previewMs=Math.round(clock()-at);trace.record('preview-end',{operation,route:reviewed.route,durationMs:row.previewMs});
    stage='confirmation';phase='confirm';if(!canSend())stop('Run or market changed before confirmation.');
    stage='submission';trace.record('submit-start',{operation,route:reviewed.route});
    const ack=composite?await adapter.coordinatedClose(action):await adapter.submitReviewed(reviewed);phase='reconcile';limit=null;
    if(ack?.acknowledged!==true&&!composite)stop('Acknowledgement missing. Do not resend.');
    row.acknowledged=ack?.acknowledged===true;row.preflightMs=ack?.timings?.stateMs??null;row.authorizationMs=ack?.timings?.authorizationMs??null;row.providerMs=ack?.timings?.providerMs??null;
    trace.record('ack',{operation,acknowledged:row.acknowledged,...ack?.timings,actionToAckMs:clock()-at});
    // If stopped while a request was in flight, still attempt the ordinary
    // read-only reconciliation; never send another mutation or auto-clean up.
    stage='verification';const verifyAt=clock();
    const v=await observeScenarioResult({adapter,nativeExit:step.op==='nativeExit',alive,delay,trace,operation,clock,onRead:(result,details,attempts)=>{
     row.verificationAttempts=attempts;row.verificationMs=Math.round(clock()-verifyAt);row.locked=result?.locked===true;
     row.previousQuantity=book.positions[0]?.size??0;
     if(result?.state){row.currentQuantity=result.state.positions.length===1?result.state.positions[0].size:result.state.positions.length===0?0:null;row.workingOrders=result.state.orders.length;}
     if(pendingKind(step.op)){row.previousOrderQuantity=book.orders[0]?.size??0;if(result?.state)row.currentOrderQuantity=result.state.orders.length===1?result.state.orders[0].size:result.state.orders.length===0?0:null;}
     if(bracketPendingOp(step.op)&&result?.state){row.currentOrderQuantity=pendingBracketBook(result.state)?.parent.size??(empty(result.state)?0:null);row.suspendedChildOrders=result.state.orders.filter(o=>o.status===8).length;}
     if(details.trailingDistance){for(const k of ['expectedTicks','actualTicks'])if(Number.isSafeInteger(details.trailingDistance[k]))row[k==='expectedTicks'?'expectedTrailTicks':'actualTrailTicks']=details.trailingDistance[k];}
     if(SAFE_PENDING_REASONS.has(details.targetPendingReason))row.targetPendingReason=details.targetPendingReason;
     for(const k of ['targetStatus','siblingStatus','targetFillVolume','siblingFillVolume','targetLimitOffsetTicks'])if(Number.isFinite(details[k]))row[k]=details[k];
     if(typeof details.targetRepricedWorking==='boolean')row.targetRepricedWorking=details.targetRepricedWorking;
     tally(row);publish('running',result?.locked?'Waiting for authoritative verification of step '+(i+1)+'.':'Checking step '+(i+1)+' evidence.');
    }});
    if(ack?.acknowledged!==true||v?.locked!==false||v.outcome!==OUTCOMES[step.op]||!verifiedStep(step,book,v.state,ack,action))stop('Unexpected or unverified outcome. Inspect TopstepX.');
    row.status='passed';row.outcome=v.outcome;row.verificationMs=Math.round(clock()-verifyAt);tally(row);
    book=v.state;phase='between';publish('running','Step '+(i+1)+' verified.');check();
   }
   stage='final-check';setOperation(null);check();const end=await adapter.readBook();check();
   if(!empty(end)||!sameScope(scope,end))stop('Final independent empty-book check failed.');
   final=publish('passed','All steps verified; complete account flat and order-free.');
  }catch(e){
   const row=rows.at(-1);if(row?.status==='running'){row.status='stopped';row.failureStage=stage;if(stage==='compile')row.failureReason=Object.hasOwn(COMPILE_REASONS,e?.message)?COMPILE_REASONS[e.message]:'compile-unclassified';else if(['preview','submission'].includes(stage)&&Object.hasOwn(REVIEW_FAILURE_REASONS,e?.message))row.failureReason=REVIEW_FAILURE_REASONS[e.message];tally(row);if(stage==='preview')trace.record('preview-error',{operation:currentOperation,reason:row.failureReason??'preflight-stopped'});if(stage==='submission')trace.record('submit-error',{operation:currentOperation,reason:row.failureReason??'unverified-step'});if(stage==='verification')trace.record('verify-failure',{operation:currentOperation,reason:'unverified-step'});}
   // Only known fixed messages; never export provider error strings or IDs.
   final=publish('stopped',stopped?'Stopped by owner. Check TopstepX.':row?.status==='stopped'&&row.acknowledged&&stage==='verification'?(row.operation==='nativeExit'&&(row.targetRepricedWorking===true||row.targetPendingReason==='working')?'Target remains working with protection at the last check. Run stopped; check TopstepX. RR will not retry or resume.':'Provider acknowledged the operation, but terminal evidence was not verified. Check TopstepX; no mutation retry or cleanup.'):'Run stopped during '+stage+'. Check TopstepX and the diagnostic report; no automatic retry or cleanup.');
  }finally{
   phase='done';limit=null;nativeCheck=null;setOperation(null);
   const row=rows.at(-1);
   // A bounded diagnostic tail captures later provider events and the
   // existing authoritative reconciliation. No read or write is triggered
   // by the recorder, and the completed scenario can never resume.
   if(!stopped&&final?.status==='stopped'&&row?.status==='stopped'&&row.operation==='nativeExit'&&row.acknowledged===true&&row.locked===true&&(row.targetRepricedWorking===true||row.targetPendingReason==='working')&&typeof trace.deferStop==='function'){
    pendingTraceOperation=currentOperation;finishTrace=trace.deferStop(60000);
   }else trace.stop();
  }
  return final;
 }
 return Object.freeze({plan,run,canSend,stop:()=>{stopped=true;},pendingTraceOperation:()=>pendingTraceOperation,finishTrace:()=>finishTrace?.()});
}
const SAMPLE=JSON.stringify({schema:SCHEMA,name:'Market entry and close baseline',steps:[{op:'marketEntry',side:'buy'},{op:'marketClose'}]},null,2);
const COORDINATED_SAMPLE=JSON.stringify({schema:SCHEMA,name:'Coordinated market reduction and close (P2)',steps:[{op:'nativeEntry',side:'buy',stopTicks:200,targetTicks:200},{op:'nativeEntry',side:'buy',stopTicks:400,targetTicks:400},{op:'coordinatedReduction'},{op:'coordinatedClose'}]},null,2);
module.exports={usesNativeScenario,pendingScenarioExitKey,lateScenarioResult,parseAutomatedScenario,scenarioBookKey,compileStep,createAutomatedScenario,SAMPLE,COORDINATED_SAMPLE,MAX_MS};
