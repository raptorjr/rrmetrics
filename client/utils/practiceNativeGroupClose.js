// Bounded Practice-only experiment. No generic Dynamic execution authority.
// Keep the established submission ledger; these functions only validate
// scope, original group identities, and independently observed outcomes.
const {groupShape,parentMatches,fingerprint}=require('./practiceNativeGroupInspector');
const nativeClose=ack=>ack?.command?.protectedClose===true&&ack.command.nativeGroupClose===true&&['Position/partialCloseContract','Position/closeContract'].includes(ack.command.route);
const originalShape=c=>groupShape({...c,activeContract:true});
function candidate(c){
 const shape=originalShape(c);
 return shape.status==='candidate'&&typeof shape.position.averagePrice==='number'&&Number.isFinite(shape.position.averagePrice)&&shape.position.averagePrice>0?shape:null;
}
function validBody(c,b,route){
 const shape=candidate(c);
 return !!shape&&b.accountId===c.accountId&&b.contractId===c.contractId&&(route==='Position/closeContract'?Object.keys(b).length===2:route==='Position/partialCloseContract'&&Object.keys(b).length===3&&b.size===1&&shape.position.size>1);
}
// Filled entry evidence is historical, not a new order permission. Keep
// only one exact native position/group topology per device session. Price
// changes do not change that topology. A changed position, child identity,
// link, or expired proof requires a new provider lookup. Every current
// book still undergoes the normal complete native shape validation.
const NATIVE_PARENT_PROOF_MS=60000;
function nativeParentKey(c){
 const shape=candidate(c);
 if(!shape||c.activeContract!==true)return null;
 const p=shape.position,child=o=>[o.id,o.type,o.side,o.size,o.parentOrderId,o.linkedOrderId??null];
 return JSON.stringify([c.accountId,c.contractId,c.tickSize,p.id,p.type,p.size,p.averagePrice,shape.groups.map(g=>[g.parentId,child(g.stop),child(g.target)])]);
}
function createNativeParentLookup({load,now=Date.now}){
 let proof=null;
 const clear=()=>{proof=null;};
 const observe=c=>{if(proof&&nativeParentKey(c)!==proof.key)clear();};
 async function lookup(c,ids){
  const key=nativeParentKey(c),shape=candidate(c),at=now();
  if(!key||!Array.isArray(ids)||JSON.stringify(ids)!==JSON.stringify(shape.groups.map(g=>g.parentId))){clear();throw Error('Native parent identity changed.');}
  if(proof&&proof.key===key&&at>=proof.at&&at-proof.at<=NATIVE_PARENT_PROOF_MS)return proof.rows.map(r=>({...r}));
  clear();
  const rows=await load(c,ids);
  if(Array.isArray(rows)&&rows.length===ids.length&&shape.groups.every((g,i)=>parentMatches(rows[i],g,c,shape.position))&&now()>=at&&now()-at<=NATIVE_PARENT_PROOF_MS)proof={key,at,rows:rows.map(r=>({...r}))};
  return rows;
 }
 return {lookup,observe,clear};
}
// The reviewed (or previous independently verified) book is the first
// snapshot. Re-read every exact filled parent, then obtain a fresh complete
// book. The final snapshot must match the original including timestamps.
// No mutation is authorized by historical parent evidence alone.
async function verifyNativeMoveParents(c,{lookup,lookupMany}){
 if(c.activeContract!==true)return false;
 const shape=candidate(c);
 if(!shape)return false;
 const parents=lookupMany?await lookupMany(shape.groups.map(g=>g.parentId)):await Promise.all(shape.groups.map(g=>lookup(g.parentId)));
 return Array.isArray(parents)&&parents.length===shape.groups.length&&shape.groups.every((g,i)=>parentMatches(parents[i],g,c,shape.position));
}
async function readVerifiedNativeCloseState(c,options){
 if(!await verifyNativeMoveParents(c,options))return null;
 const latest=await options.read();
 return fingerprint(c)===fingerprint(latest)?latest:null;
}
async function verifyNativeClosePreflight(c,options){
 return !!await readVerifiedNativeCloseState(c,options);
}
const same=(o,r,c)=>!!r&&r.id===o.id&&r.accountId===c.accountId&&r.contractId===c.contractId&&r.type===o.type&&r.side===o.side&&r.size===o.size&&r.parentOrderId===o.parentOrderId&&(r.linkedOrderId??null)===(o.linkedOrderId??null);
const samePrice=(a,b)=>(a.stopPrice??null)===(b.stopPrice??null)&&(a.limitPrice??null)===(b.limitPrice??null)&&(a.trailPrice??null)===(b.trailPrice??null);
const active=(old,row,c)=>same(old,row,c)&&samePrice(old,row)&&[1,6].includes(row.status)&&row.fillVolume===0;
const recent=(row,ack)=>Number.isFinite(Date.parse(row.updateTimestamp))&&Date.parse(row.updateTimestamp)>=ack.sentAt-5000;
function assess(ack,state,evidence,{cleanup=false,tradeVerified=false}={}){
 if(!nativeClose(ack))return null;
 const c=ack.context,b=ack.command.body,route=ack.command.route,original=candidate(c);
 if(!original||!validBody(c,b,route)||!cleanup&&ack.acknowledged!==true||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||!Array.isArray(evidence)||evidence.length!==c.orders.length||new Set(evidence.map(r=>r?.id)).size!==c.orders.length)return null;
 const wanted=cleanup||route==='Position/closeContract'?0:original.position.size-b.size;
 if(wanted===0){
  if(state.positions.length||state.orders.length)return null;
 }else{
  const current=candidate(state),p=current?.position,old=original.position;
  if(!p||p.id!==old.id||p.type!==old.type||p.size!==wanted||state.activeContract!==true||!tradeVerified)return null;
 }
 const survived=[],removed=[];
 for(const g of original.groups){
  const children=[g.stop,g.target],working=children.map(o=>state.orders.find(r=>r.id===o.id)),exact=children.map(o=>evidence.find(r=>r.id===o.id));
  if(working.every(Boolean)){
   if(!children.every((o,i)=>active(o,working[i],c)&&active(o,exact[i],c)))return null;
   survived.push(g.parentId);
  }else if(working.every(o=>!o)){
   if(!children.every((o,i)=>{
    const r=exact[i];
    return same(o,r,c)&&recent(r,ack)&&(cleanup?[2,3,4,5].includes(r.status)&&[0,1].includes(r.fillVolume)&&(r.status!==2||r.fillVolume===1):r.status===3&&r.fillVolume===0&&samePrice(o,r));
   }))return null;
   removed.push(g.parentId);
  }else return null;
 }
 if(survived.length!==wanted||removed.length!==original.groups.length-wanted||state.orders.length!==2*survived.length)return null;
 return {survivingGroups:survived.length,cancelledGroups:removed.length};
}
// Marketable-limit hypothesis, scoped to an exact existing one-contract TP.
// An exact chart drop can be outside the automatic-close price bounds.
// Separate structural/terminal identity checks from automatic pricing.
const MAX_EXIT_OFFSET_TICKS=20;
const nativeTarget=ack=>ack?.command?.protectedClose===true&&ack.command.nativeTargetExit===true&&ack.command.route==='Order/modify';
const priceTicks=(p,t)=>typeof p==='number'&&Number.isFinite(p)&&p>0&&Math.abs(p/t-Math.round(p/t))<1e-6?Math.round(p/t):null;
function targetGroup(c,b){
 const shape=candidate(c);
 if(!shape||!b||b.accountId!==c.accountId||Object.keys(b).length!==3||!Number.isSafeInteger(b.orderId)||!Object.hasOwn(b,'limitPrice'))return null;
 // Parent identity alone is insufficient to authorize this experiment.
 if(!shape.groups.every(g=>g.target.linkedOrderId===g.stop.id||g.stop.linkedOrderId===g.target.id))return null;
 const g=shape.groups.find(g=>g.target.id===b.orderId),level=priceTicks(b.limitPrice,c.tickSize);
 if(!g||level===null)return null;
 const old=priceTicks(g.target.limitPrice,c.tickSize),stop=priceTicks(g.stop.stopPrice,c.tickSize);
 // The original pair must be intact. The requested TP must move toward
 // an exit, but the provider decides whether its new level is permissible.
 // This helper also validates recovery and terminal evidence; it never
 // authorizes an automatic price or an additional mutation.
 if(old===null||stop===null||!Number.isSafeInteger(level)||(shape.position.type===1?!(level<old):!(old<level)))return null;
 return g;
}
function targetPriceValid(c,b,market){
 const g=targetGroup(c,b);
 if(!g||typeof market!=='number'||!Number.isFinite(market)||market<=0)return false;
 // Preserve the original bounds and paired-stop geometry for generated
 // close prices and legacy reviewed exits, not explicit chart drops.
 if(c.positions[0].type===1?b.limitPrice<=g.stop.stopPrice:b.limitPrice>=g.stop.stopPrice)return false;
 const distance=(c.positions[0].type===1?market-b.limitPrice:b.limitPrice-market)/c.tickSize;
 return distance>=1-1e-6&&distance<=MAX_EXIT_OFFSET_TICKS+1e-6;
}
// Practice evidence: the reported terminal limit may be the requested
// price, the execution price, or a price between the two. For a changed
// reported limit, require both limit and fill to be strictly before the
// original target in the favorable direction (otherwise a natural fill
// at the old target cannot be excluded). The fill must satisfy both limits.
// All other lifecycle and whole-book checks remain mandatory.
function terminalTargetPriceMatches(row,original,requested,tick,positionType){
 if(!row||!original||row.status!==2||row.fillVolume!==1||![1,2].includes(positionType))return false;
 const fill=priceTicks(row.filledPrice,tick),limit=priceTicks(requested,tick),reported=priceTicks(row.limitPrice,tick),old=priceTicks(original.limitPrice,tick);
 if([fill,limit,reported,old].some(v=>v===null||!Number.isSafeInteger(v)))return false;
 const direction=positionType===1?1:-1;
 const improvement=(fill-limit)*direction,reportedImprovement=(reported-limit)*direction,oldDistance=(old-limit)*direction;
 if(improvement<0||oldDistance<=0)return false;
 if(row.limitPrice===requested)return true;
 return reportedImprovement>0&&reportedImprovement<=improvement&&improvement<oldDistance;
}
function assessTarget(ack,state,evidence,{cleanup=false}={}){
 if(!nativeTarget(ack))return null;
 const c=ack.context,b=ack.command.body,shape=candidate(c),chosen=targetGroup(c,b);
 if(!shape||!chosen||ack.orderId!==b.orderId||!cleanup&&ack.acknowledged!==true||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||!Array.isArray(evidence)||evidence.length!==c.orders.length||new Set(evidence.map(o=>o?.id)).size!==c.orders.length)return null;
 const wanted=cleanup?0:shape.position.size-1;
 if(wanted===0){
  if(state.positions.length||state.orders.length)return null;
 }else{
  const p=candidate(state)?.position;
  if(!p||state.activeContract!==true||p.id!==shape.position.id||p.type!==shape.position.type||p.size!==wanted||state.orders.length!==2*wanted)return null;
 }
 for(const g of shape.groups){
  const chosenGroup=g.parentId===chosen.parentId;
  for(const o of [g.stop,g.target]){
   const row=evidence.find(r=>r?.id===o.id),working=state.orders.find(r=>r.id===o.id);
   if(cleanup){
    if(working||!same(o,row,c)||!recent(row,ack)||![2,3,4,5].includes(row.status)||![0,1].includes(row.fillVolume)||row.status===2&&row.fillVolume!==1)return null;
   }else if(!chosenGroup){
    if(!active(o,row,c)||!active(o,working,c))return null;
   }else{
    if(working||!same(o,row,c)||!recent(row,ack))return null;
    if(o.type===4){
     if(row.status!==3||row.fillVolume!==0||!samePrice(o,row))return null;
    }else{
     if(!terminalTargetPriceMatches(row,o,b.limitPrice,c.tickSize,shape.position.type))return null;
    }
   }
  }
 }
 return {survivingGroups:wanted,targetFilled:!cleanup,siblingCancelled:!cleanup};
}
// Acknowledged, still-working native exit is not a terminal failure.
// Only the exact fully protected original exposure and complete original
// child set can justify extending read-only observation. Never unlock here.
function pendingTargetReason(ack,state,evidence,{observeRepriced=false}={}){
 if(!nativeTarget(ack)||ack.acknowledged!==true)return 'unacknowledged';
 const c=ack.context,b=ack.command.body,shape=candidate(c),chosen=targetGroup(c,b),current=candidate(state);
 if(!shape||!chosen||ack.orderId!==b.orderId||state.activeContract!==true||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize)return 'scope-or-original-pair';
 if(!Array.isArray(evidence)||evidence.length!==c.orders.length||new Set(evidence.map(r=>r?.id)).size!==c.orders.length)return 'incomplete-evidence';
 if(!current)return 'book-not-fully-working';
 const p=shape.position,n=current.position;
 if(n.id!==p.id||n.type!==p.type||n.size!==p.size||n.averagePrice!==p.averagePrice||state.orders.length!==c.orders.length)return 'position-changed';
 for(const o of c.orders){
  const exact=evidence.find(r=>r?.id===o.id),working=state.orders.find(r=>r.id===o.id);
  if(o.id!==chosen.target.id){
   if(!active(o,exact,c)||!active(o,working,c))return 'other-child-changed';
   continue;
  }
  // The historical row and fresh open book are separate requests. They
  // may straddle the acknowledged amendment. Each observation must still
  // match an exact known working price and the original child identity.
  // This only permits further read-only observation, never release.
  const known=row=>{
   if([o.limitPrice,b.limitPrice].some(limit=>active({...o,limitPrice:limit},row,c)))return true;
   // Observation only: a provider can clip the marketable limit toward the
   // current quote while the target remains working. Permit a small favorable
   // change strictly between requested and original limits, on the exact
   // unchanged linked child. Never use this to prove a fill or clear a lock.
   if(!observeRepriced||!row||!active({...o,limitPrice:row.limitPrice},row,c)||!recent(row,ack))return false;
   const level=priceTicks(row.limitPrice,c.tickSize),requested=priceTicks(b.limitPrice,c.tickSize),original=priceTicks(o.limitPrice,c.tickSize),dir=p.type===1?1:-1;
   return level!==null&&requested!==null&&original!==null&&dir*(level-requested)>0&&dir*(level-requested)<=MAX_EXIT_OFFSET_TICKS&&dir*(original-level)>0;
  };
  if(!known(exact)||!known(working))return 'target-not-known-working';
 }
 return 'working';
}
function pendingTarget(ack,state,evidence){return pendingTargetReason(ack,state,evidence)==='working';}
function targetDiagnostic(ack,state,evidence){
 if(!nativeTarget(ack))return {};
 const g=targetGroup(ack.context,ack.command.body);
 const tp=Array.isArray(evidence)?evidence.find(r=>r?.id===g?.target.id):null,sl=Array.isArray(evidence)?evidence.find(r=>r?.id===g?.stop.id):null;

 // Diagnostics only. Never use these observations to authorize a send.
 // Copy no raw IDs, absolute
 // prices, timestamps, provider text or credentials.
 const c=ack.context,b=ack.command.body,shape=candidate(c);
 const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
 const offset=(value,base)=>{
  if(!finite(value)||!finite(base)||!finite(c.tickSize))return null;
  const ticks=(value-base)/c.tickSize;
  return Number.isFinite(ticks)&&Math.abs(ticks)<=100000?Math.round(ticks*1000000)/1000000:null;
 };
 const limitDelta=offset(tp?.limitPrice,b.limitPrice),fillDelta=offset(tp?.filledPrice,b.limitPrice);
 const limitField=!tp?'no-row':!Object.hasOwn(tp,'limitPrice')?'absent':tp.limitPrice===null?'null':!finite(tp.limitPrice)?'invalid':'numeric';
 const limitRelation=limitField!=='numeric'?limitField:tp.limitPrice===b.limitPrice?'requested-exact':limitDelta===0?'requested-tick-equivalent':tp.limitPrice===g?.target.limitPrice?'original':tp.limitPrice===tp.filledPrice?'fill-price':shape&&g&&terminalTargetPriceMatches(tp,g.target,b.limitPrice,c.tickSize,shape.position.type)?'between-requested-and-fill':'other';
 const checks={terminalTargetPriceAccepted:!!shape&&!!g&&terminalTargetPriceMatches(tp,g.target,b.limitPrice,c.tickSize,shape.position.type),targetIdentity:!!g&&same(g.target,tp,c),targetRecent:!!tp&&recent(tp,ack),targetFillWithinRequestedLimit:fillDelta===null?null:shape?.position.type===1?tp.filledPrice>=b.limitPrice-1e-8:tp.filledPrice<=b.limitPrice+1e-8,siblingIdentity:!!g&&same(g.stop,sl,c),siblingRecent:!!sl&&recent(sl,ack),siblingPriceUnchanged:!!g&&!!sl&&samePrice(g.stop,sl),targetAbsentFromWorking:!!g&&!state.orders.some(o=>o.id===g.target.id),siblingAbsentFromWorking:!!g&&!state.orders.some(o=>o.id===g.stop.id),survivingPairsUnchanged:!!shape&&!!g&&Array.isArray(evidence)&&state.orders.length===2*(shape.groups.length-1)&&shape.groups.filter(x=>x.parentId!==g.parentId).every(x=>[x.target,x.stop].every(o=>active(o,state.orders.find(r=>r.id===o.id),c)&&active(o,evidence.find(r=>r?.id===o.id),c)))};
 const exact=assessTarget(ack,state,evidence);
 const pendingReason=pendingTargetReason(ack,state,evidence);
 const targetRepricedWorking=pendingReason==='target-not-known-working'&&pendingTargetReason(ack,state,evidence,{observeRepriced:true})==='working';
 return {nativeTargetExit:true,targetRepricedWorking,targetStillWorking:pendingReason==='working',targetPendingReason:pendingReason,targetStatus:tp?.status??null,targetFillVolume:tp?.fillVolume??null,targetLimitMatches:tp?tp.limitPrice===b.limitPrice:null,targetLimitField:limitField,targetLimitRelation:limitRelation,targetLimitOffsetTicks:limitDelta,originalLimitOffsetTicks:offset(g?.target.limitPrice,b.limitPrice),targetFillOffsetTicks:fillDelta,targetLimitTickAligned:finite(tp?.limitPrice)?priceTicks(tp.limitPrice,c.tickSize)!==null:null,siblingStatus:sl?.status??null,siblingFillVolume:sl?.fillVolume??null,checks,verifiedGroups:exact?.survivingGroups??null,singlePairExitObserved:!!exact};
}
module.exports={nativeClose,candidate,validBody,verifyNativeClosePreflight,readVerifiedNativeCloseState,verifyNativeMoveParents,createNativeParentLookup,assess,nativeTarget,targetGroup,targetPriceValid,assessTarget,pendingTarget,targetDiagnostic,MAX_EXIT_OFFSET_TICKS};
