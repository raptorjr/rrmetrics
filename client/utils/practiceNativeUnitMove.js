// Native pairs are never cancelled, recreated or relinked. Each step
// of a bounded multi-unit plan must preserve exact native rank pairing.
const {candidate,targetPriceValid,MAX_EXIT_OFFSET_TICKS}=require('./practiceNativeGroupClose');
const {normalizeBracket,moveExitQuantity,desiredPairs}=require('./dynamicPositionBrackets');
const tickIndex=(p,t)=>Number.isFinite(p)&&p>0&&Number.isFinite(t)&&t>0&&Number.isSafeInteger(Math.round(p/t))&&Math.abs(p/t-Math.round(p/t))<=1e-6?Math.round(p/t):null;
const nativeMove=ack=>ack?.command?.nativeUnitMove===true&&ack.command.protectedClose===true&&ack.command.route==='Order/modify';
const same=(a,b,c)=>!!b&&a.id===b.id&&b.accountId===c.accountId&&b.contractId===c.contractId&&a.type===b.type&&a.side===b.side&&a.size===b.size&&a.parentOrderId===b.parentOrderId&&(a.linkedOrderId??null)===(b.linkedOrderId??null);
const samePrice=(a,b)=>['limitPrice','stopPrice','trailPrice'].every(k=>(a[k]??null)===(b[k]??null));
const recent=(r,ack)=>Number.isFinite(Date.parse(r?.updateTimestamp))&&Date.parse(r.updateTimestamp)>=ack.sentAt-5000;
function nativeMoveBook(c){
 const shape=candidate(c);
 if(!shape||!shape.groups.every(g=>g.target.linkedOrderId===g.stop.id||g.stop.linkedOrderId===g.target.id))return null;
 const p=shape.position,tick=c.tickSize,side=p.type===1?'long':'short';
 const units=shape.groups.map(g=>({parentId:g.parentId,target:g.target,stop:g.stop,targetTicks:tickIndex(g.target.limitPrice,tick),stopTicks:tickIndex(g.stop.stopPrice,tick)}));
 if(units.some(g=>g.targetTicks===null||g.stopTicks===null))return null;
 let allocation;try{allocation=normalizeBracket({side,positionQuantity:p.size,targets:units.map(g=>({priceTicks:g.targetTicks,quantity:1})),stops:units.map(g=>({priceTicks:g.stopTicks,quantity:1}))});}catch{return null;}
 // Mirror and direct account rows use the same execution-relevant facts.
 // Include membership/links, prices, status and position identity; ignore
 // receive timestamps. Never send this key to the provider or copy it.
 const key=JSON.stringify([c.accountId,c.contractId,tick,p.id,p.type,p.size,p.averagePrice,c.orders.map(o=>[o.id,o.type,o.side,o.size,o.status,o.fillVolume,o.parentOrderId,o.linkedOrderId??null,o.limitPrice??null,o.stopPrice??null,o.trailPrice??null]).sort((a,b)=>a[0]-b[0])]);
 return {shape,units,allocation,key};
}
const pairKey=units=>JSON.stringify(units.map(g=>[g.targetTicks,g.stopTicks]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]));
const desiredKey=allocation=>pairKey(desiredPairs(allocation).flatMap(g=>Array.from({length:g.quantity},()=>g)));
function validMove(c,b){
 const book=nativeMoveBook(c);
 if(!book||!b||b.accountId!==c.accountId||Object.keys(b).length!==3||!Number.isSafeInteger(b.orderId))return null;
 const group=book.units.find(g=>g.target.id===b.orderId||g.stop.id===b.orderId);
 if(!group)return null;
 const kind=group.target.id===b.orderId?'target':'stop',field=kind==='target'?'limitPrice':'stopPrice',row=group[kind],ticks=tickIndex(b[field],c.tickSize),key=kind+'Ticks';
 if(ticks===null||ticks===group[key])return null;
 const changed=book.units.map(g=>g.parentId===group.parentId?{...g,[key]:ticks}:g);
 let next;try{next=normalizeBracket({side:book.allocation.side,positionQuantity:book.allocation.positionQuantity,targets:changed.map(g=>({priceTicks:g.targetTicks,quantity:1})),stops:changed.map(g=>({priceTicks:g.stopTicks,quantity:1}))});}catch{return null;}
 if(pairKey(changed)!==desiredKey(next))return null;
 return {book,group,row,kind,field,next};
}
function movePriceValid(c,b,mark){
 const plan=validMove(c,b);if(!plan||!Number.isFinite(mark)||mark<=0)return false;
 const dir=plan.book.allocation.side==='long'?1:-1;
 const valid=book=>book.targets.every(l=>dir*(l.priceTicks*c.tickSize-mark)>1e-8)&&book.stops.every(l=>dir*(l.priceTicks*c.tickSize-mark)<-1e-8);
 return valid(plan.book.allocation)&&valid(plan.next);
}
const MOVE_REJECTIONS=Object.freeze({
 book:'Native OCO book changed or is incomplete. Wait for synchronized orders, then drag again. No order sent.',
 quantity:'Invalid quantity for this native OCO level. No order sent.',
 price:'Native exit price is unchanged or invalid. No order sent.',
 market:'Native exit levels must remain on the correct sides of the current market. No order sent.',
 pairing:'No bounded rank-preserving native amendment path is available for this move. No order sent.',
 parents:'Native group parent evidence or account state changed. No order sent.'
});
function planMove(c,a){
 const reject=reason=>({body:null,reason:MOVE_REJECTIONS[reason]});
 const book=nativeMoveBook(c);
 if(!book||a.bookKey!==book.key||a.positionId!==book.shape.position.id||!['target','stop'].includes(a.exitKind))return reject('book');
 if(a.moveQuantity!==1)return reject('quantity');
 if(!Number.isFinite(a.marketPrice)||a.marketPrice<=0)return reject('market');
 const from=tickIndex(a.previousPrice,c.tickSize),to=tickIndex(a.price,c.tickSize),mark=Math.round(a.marketPrice/c.tickSize),kind=a.exitKind;
 if(from===null||to===null||from===to)return reject('price');
 const source=book.allocation[kind==='target'?'targets':'stops'].find(l=>l.priceTicks===from);
 if(!source||source.quantity!==a.quantity)return reject('book');
 let next;try{next=moveExitQuantity(book.allocation,{kind,fromTicks:from,toTicks:to,expectedQuantity:a.quantity,moveQuantity:1,markTicks:mark});}catch{return reject('market');}
 let validPair=false;
 for(const g of book.units.filter(g=>g[kind+'Ticks']===from&&(a.expectedOrderId===undefined||g[kind].id===a.expectedOrderId))){
  const b={accountId:c.accountId,orderId:g[kind].id,[kind==='target'?'limitPrice':'stopPrice']:a.price};
  const plan=validMove(c,b);
  if(plan&&JSON.stringify(plan.next)===JSON.stringify(next)){
   validPair=true;if(movePriceValid(c,b,a.marketPrice))return {body:b,reason:null};
  }
 }
 return reject(validPair?'market':'pairing');
}
function selectMove(c,a){return planMove(c,a).body;}
// Classification only. A marketable target is an exit, not a move which
// promises an unchanged position. Keep stop and ordinary move paths separate.
function chartTargetExitRequested(a,direction,mark){
 return a?.exitKind==='target'&&['long','short'].includes(direction)&&Number.isFinite(a.price)&&Number.isFinite(mark)&&mark>0&&(direction==='long'?a.price<=mark:a.price>=mark);
}
const CHART_TARGET_REJECTIONS=Object.freeze({
 book:'Native OCO book changed or is incomplete. No order sent.',
 quantity:'Cross-market TP drag currently supports one contract only. No order sent.',
 pairing:'This TP level is not paired with the farthest stop. Select a compatible one-contract target for this Practice test. No order sent.',
 price:'No valid reviewed target limit at the current market and paired stop. No order sent.'
});
// The chart's aggregate is never an order ID. Resolve one real child from
// the exact fresh book; prefer the farthest SL and keep every survivor intact.
// A multi-unit exit or reallocation before an exit needs a separate verified plan.
function planChartTargetExit(c,a){
 const reject=reason=>({body:null,reason:CHART_TARGET_REJECTIONS[reason]});
 const book=nativeMoveBook(c);
 if(!book||c.activeContract!==true||a.bookKey!==book.key||a.positionId!==book.shape.position.id||a.exitKind!=='target')return reject('book');
 if(a.moveQuantity!==1)return reject('quantity');
 const gesture=Object.hasOwn(a,'dragPrice');
 const drop=gesture?a.dragPrice:a.price;
 const from=tickIndex(a.previousPrice,c.tickSize),to=tickIndex(drop,c.tickSize);
 const source=book.allocation.targets.find(l=>l.priceTicks===from);
 if(!source||source.quantity!==a.quantity)return reject('book');
 if(to===null||!chartTargetExitRequested({...a,price:drop},book.allocation.side,gesture?a.dragMarketPrice:a.marketPrice))return reject('price');
 const dir=book.allocation.side==='long'?1:-1;
 const farthest=Math.min(...book.units.map(g=>dir*g.stopTicks));
 const groups=book.units.filter(g=>g.targetTicks===from&&dir*g.stopTicks===farthest).sort((a,b)=>a.target.id-b.target.id);
 if(!groups.length)return reject('pairing');
 // A chart drop across the market is an exit gesture, not permission
 // to transmit an arbitrary distant limit. Derive an exact bounded
 // limit for the guarded submission. The prepared body stays
 // immutable and the send-time market check is unchanged.
 let limit=a.price;
 if(gesture){
  if(!Number.isFinite(a.marketPrice)||a.marketPrice<=0)return reject('price');
  const mark=dir*a.marketPrice/c.tickSize,stop=dir*groups[0].stopTicks;
  // Nominal ten ticks across last observed trade, reduced only if
  // necessary to remain strictly on the valid side of the linked stop.
  const offset=Math.min(10,MAX_EXIT_OFFSET_TICKS);
  const oriented=Math.max(Math.floor(mark-offset+1e-8),stop+1);
  if(!Number.isSafeInteger(oriented))return reject('price');
  limit=Number((dir*oriented*c.tickSize).toPrecision(14));
 }
 const body={accountId:c.accountId,orderId:groups[0].target.id,limitPrice:limit};
 if(!targetPriceValid(c,body,a.marketPrice))return reject('price');
 return {body,reason:null};
}
// Called only by the explicit user chart-release handler after the
// existing engine has prepared its exact ticket. Never call submitDirect:
// native target exits must use the existing guarded confirmation engine.
// The engine checks ticket identity, fresh native parents, book and mark.
async function executeChartTargetRelease(action,ticket,{active,execute}){
 if(action?.kind!=='nativeTargetExit'||action.exitKind!=='target'||action.moveQuantity!==1||action.nativeBracketConfirmed!==true||typeof action.bookKey!=='string'||!Number.isFinite(action.dragPrice)||action.dragPrice<=0||!Number.isFinite(action.dragMarketPrice)||action.dragMarketPrice<=0||ticket?.nativeTargetExit!==true||ticket.protectedClose!==true||ticket.route!=='Order/modify'||!Number.isFinite(ticket.body?.limitPrice)||ticket.body.limitPrice<=0||!active())throw Error(CHART_TARGET_REJECTIONS.book);
 return execute(ticket);
}
// Search only the moved side. The other side never changes, even to
// rebalance ranks. Each intermediate step must satisfy validMove and the
// exact existing single-amendment verifier. At most three native groups;
// bounded breadth-first search chooses the shortest deterministic path.
// No request, storage or execution permission is created by this planner.
const MAX_MOVE_STEPS=3;
function planBatchMove(c,a){
 const reject=reason=>({steps:null,reason:MOVE_REJECTIONS[reason]});
 const book=nativeMoveBook(c);
 if(!book||a.bookKey!==book.key||a.positionId!==book.shape.position.id||!['target','stop'].includes(a.exitKind))return reject('book');
 const kind=a.exitKind,levelKey=kind==='target'?'targets':'stops',field=kind==='target'?'limitPrice':'stopPrice';
 const from=tickIndex(a.previousPrice,c.tickSize),to=tickIndex(a.price,c.tickSize);
 if(from===null||to===null||from===to)return reject('price');
 const source=book.allocation[levelKey].find(l=>l.priceTicks===from);
 if(!source||source.quantity!==a.quantity)return reject('book');
 if(!Number.isSafeInteger(a.moveQuantity)||a.moveQuantity<1||a.moveQuantity>source.quantity)return reject('quantity');
 if(!Number.isFinite(a.marketPrice)||a.marketPrice<=0)return reject('market');
 let next;try{next=moveExitQuantity(book.allocation,{kind,fromTicks:from,toTicks:to,expectedQuantity:a.quantity,moveQuantity:a.moveQuantity,markTicks:Math.round(a.marketPrice/c.tickSize)});}catch{return reject('market');}
 const keyOf=x=>JSON.stringify(x);
 const goal=keyOf(next);
 const targets=next[levelKey].map(l=>l.priceTicks);
 // Use exact original prices when a destination already exists; avoid
 // binary artifacts in price fields used by exact provider verification.
 const priceAt=ticks=>ticks===to?a.price:book.units.find(g=>g[kind+'Ticks']===ticks)?.[kind]?.[field];
 const queue=[{context:c,book,steps:[]}],seen=new Set([book.key]);
 for(let i=0;i<queue.length&&i<256;i++){
  const node=queue[i];
  if(node.steps.length>=MAX_MOVE_STEPS)continue;
  const current=node.book;
  for(const g of current.units.slice().sort((a,b)=>a[kind].id-b[kind].id)){
   const oldPrice=g[kind][field],oldTicks=g[kind+'Ticks'];
   for(const newTicks of targets){
    if(oldTicks===newTicks)continue;
    const price=priceAt(newTicks);
    if(tickIndex(price,c.tickSize)!==newTicks)continue;
    const step={kind:'nativeUnitMove',bookKey:current.key,positionId:current.shape.position.id,exitKind:kind,previousPrice:oldPrice,price,quantity:current.allocation[levelKey].find(l=>l.priceTicks===oldTicks).quantity,moveQuantity:1,marketPrice:a.marketPrice,expectedOrderId:g[kind].id};
    const body=selectMove(node.context,step);
    if(!body||body.orderId!==g[kind].id)continue;
    const after={...node.context,orders:node.context.orders.map(o=>o.id===body.orderId?{...o,[field]:price}:o)};
    const changed=nativeMoveBook(after);
    if(!changed||seen.has(changed.key))continue;
    seen.add(changed.key);
    const steps=[...node.steps,{action:step,body,afterKey:changed.key}];
    if(keyOf(changed.allocation)===goal)return {steps,reason:null,allocation:next};
    queue.push({context:after,book:changed,steps});
   }
  }
 }
 return reject('pairing');
}
function batchMarketValid(plan,mark,tick){
 if(!plan?.allocation||!Number.isFinite(mark)||mark<=0)return false;
 const dir=plan.allocation.side==='long'?1:-1;
 return plan.allocation.targets.every(l=>dir*(l.priceTicks*tick-mark)>1e-8)&&plan.allocation.stops.every(l=>dir*(l.priceTicks*tick-mark)<-1e-8);
}
function assessMove(ack,state,evidence,{cleanup=false}={}){
 if(!nativeMove(ack))return null;
 const c=ack.context,b=ack.command.body,plan=validMove(c,b);
 if(!plan||ack.orderId!==b.orderId||!cleanup&&ack.acknowledged!==true||state.accountId!==c.accountId||state.contractId!==c.contractId||state.tickSize!==c.tickSize||!Array.isArray(evidence)||evidence.length!==c.orders.length||new Set(evidence.map(r=>r?.id)).size!==c.orders.length)return null;
 const current=nativeMoveBook(state),old=plan.book.shape.position,p=current?.shape.position;
 if(cleanup){if(state.orders.length||state.positions.length)return null;}
 else if(state.activeContract!==true||!p||p.id!==old.id||p.type!==old.type||p.size!==old.size||p.averagePrice!==old.averagePrice||state.orders.length!==c.orders.length)return null;
 for(const o of c.orders){
  const row=evidence.find(r=>r?.id===o.id),working=state.orders.find(r=>r.id===o.id),chosen=o.id===b.orderId;
  if(cleanup){if(working||!same(o,row,c)||!recent(row,ack)||![2,3,4,5].includes(row.status)||row.fillVolume!==(row.status===2?1:0))return null;continue;}
  const expected=chosen?{...o,[plan.field]:b[plan.field]}:o;
  const matches=r=>same(o,r,c)&&samePrice(expected,r)&&[1,6].includes(r.status)&&r.fillVolume===0;
  if(!matches(row)||!matches(working)||chosen&&!recent(row,ack))return null;
 }
 return {groups:cleanup?0:p.size,moved:!cleanup};
}
function moveDiagnostic(ack,state,evidence){
 if(!nativeMove(ack))return {};
 const result=assessMove(ack,state,evidence);
 return {nativeUnitMove:true,exactAmendmentVerified:!!result,verifiedGroups:result?.groups??null};
}
module.exports={nativeMove,nativeMoveBook,validMove,movePriceValid,selectMove,planMove,planBatchMove,batchMarketValid,MAX_MOVE_STEPS,MOVE_REJECTIONS,chartTargetExitRequested,planChartTargetExit,executeChartTargetRelease,CHART_TARGET_REJECTIONS,assessMove,moveDiagnostic};
