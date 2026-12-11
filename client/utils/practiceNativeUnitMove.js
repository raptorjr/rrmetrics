// Single native child amendment only. Native pairs are never cancelled,
// recreated or relinked. Multi-amendment plans remain disabled.
const {candidate}=require('./practiceNativeGroupClose');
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
 quantity:'Only one existing native contract may be moved at a time. No order sent.',
 price:'Native exit price is unchanged or invalid. No order sent.',
 market:'Native exit levels must remain on the correct sides of the current market. No order sent.',
 pairing:'This move requires coordinated changes to multiple native OCO pairs. Merge at the exact existing level or move within the current rank. No order sent.',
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
 for(const g of book.units.filter(g=>g[kind+'Ticks']===from)){
  const b={accountId:c.accountId,orderId:g[kind].id,[kind==='target'?'limitPrice':'stopPrice']:a.price};
  const plan=validMove(c,b);
  if(plan&&JSON.stringify(plan.next)===JSON.stringify(next)){
   validPair=true;if(movePriceValid(c,b,a.marketPrice))return {body:b,reason:null};
  }
 }
 return reject(validPair?'market':'pairing');
}
function selectMove(c,a){return planMove(c,a).body;}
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
module.exports={nativeMove,nativeMoveBook,validMove,movePriceValid,selectMove,planMove,MOVE_REJECTIONS,assessMove,moveDiagnostic};
