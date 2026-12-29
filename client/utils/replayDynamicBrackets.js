// Persistent V3 Virtual Trading only. The scalar stop/target prices remain
// the farthest exit levels for existing risk/history readers. The full book
// is authoritative for execution; these are not broker orders.
const {normalizeBracket,moveExitQuantity,exitsBeyondMark,virtualExitFill}=require('./dynamicPositionBrackets');
const prefix='rr-dynamic:';
const positive=v=>Number.isFinite(v)&&v>0;
const fail=message=>{throw Error(message);};
function priceTicks(price,spec){
 if(!positive(price)||!positive(spec?.tickSize))fail('Invalid bracket price.');
 const value=Math.round(price/spec.tickSize);
 if(!Number.isSafeInteger(value)||value<=0)fail('Invalid bracket tick.');
 return value;
}
function fromTicks(ticks,spec){return Number((ticks*spec.tickSize).toFixed(spec.decimals));}
const exactTicks=(price,spec)=>{const t=priceTicks(price,spec);if(Math.abs(price-fromTicks(t,spec))>spec.tickSize/100000)fail('Bracket price is off tick.');return t;};
function validatePositionBracket(position,spec){
 const raw=position.dynamicBracket;
 if(!raw||!Array.isArray(raw.stops)||!Array.isArray(raw.targets)||raw.stops.length>100||raw.targets.length>100)fail('Invalid dynamic bracket.');
 const b=normalizeBracket(raw);
 if(b.positionQuantity!==position.quantity||b.side!==position.direction||[...b.targets,...b.stops].some(l=>l.priceTicks<=0||!positive(fromTicks(l.priceTicks,spec))))fail('Dynamic bracket differs from its position.');
 const scalar=scalarLevels(b,spec);
 if(position.stopPrice!==scalar.stopPrice||position.targetPrice!==scalar.targetPrice)fail('Dynamic bracket scalar levels differ.');
 // Only normalized unique, sorted levels may be persisted.
 for(const key of ['targets','stops'])if(raw[key].length!==b[key].length||raw[key].some((l,i)=>l.priceTicks!==b[key][i].priceTicks||l.quantity!==b[key][i].quantity))fail('Dynamic bracket levels are not canonical.');
 return b;
}
function scalarLevels(b,spec){
 const long=b.side==='long';
 return {stopPrice:fromTicks((long?b.stops[0]:b.stops.at(-1)).priceTicks,spec),targetPrice:fromTicks((long?b.targets.at(-1):b.targets[0]).priceTicks,spec)};
}
function bracketForPosition(position,spec){
 if(!position)return null;
 if(position.dynamicBracket!==undefined)return validatePositionBracket(position,spec);
 if(!positive(position.stopPrice)||!positive(position.targetPrice))return null;
 try{return normalizeBracket({side:position.direction,positionQuantity:position.quantity,stops:[{priceTicks:exactTicks(position.stopPrice,spec),quantity:position.quantity}],targets:[{priceTicks:exactTicks(position.targetPrice,spec),quantity:position.quantity}]});}catch{return null;}
}
function withBracket(position,b,spec){
 const book=normalizeBracket(b);
 if(book.positionQuantity!==position.quantity||book.side!==position.direction)fail('Bracket coverage differs from position.');
 const next={...position,...scalarLevels(book,spec),dynamicBracket:book};
 validatePositionBracket(next,spec);
 return next;
}
function chartBracketOrders(position,spec){
 const b=bracketForPosition(position,spec);
 if(!b)return [];
 return ['target','stop'].flatMap(kind=>b[kind==='target'?'targets':'stops'].map(l=>({
  id:prefix+position.id+':'+kind+':'+l.priceTicks+':'+l.quantity,
  side:b.side==='long'?'sell':'buy',type:kind==='target'?'limit':'stop',label:kind==='target'?'TP':'SL',
  price:fromTicks(l.priceTicks,spec),quantity:l.quantity,draggable:true,quantitySplitDraggable:true,
  meta:{rrDynamicBracket:true,kind,priceTicks:l.priceTicks}
 })));
}
const isBracketOrder=id=>typeof id==='string'&&id.startsWith(prefix);
function moveBracketOrder(position,spec,mark,intent){
 try{
  const original=chartBracketOrders(position,spec).find(o=>o.id===intent.orderId);
  if(!original||intent.quantity!==undefined&&intent.quantity!==original.quantity||intent.previousPrice!==undefined&&Math.abs(intent.previousPrice-original.price)>spec.tickSize/100000)fail('Bracket exit changed. Drag it again.');
  const b=bracketForPosition(position,spec);
  const toTicks=priceTicks(intent.newPrice,spec),markTicks=priceTicks(mark,spec);
  if(toTicks===original.meta.priceTicks)return {position};
  const next=moveExitQuantity(b,{kind:original.meta.kind,fromTicks:original.meta.priceTicks,toTicks,expectedQuantity:original.quantity,moveQuantity:intent.moveQuantity??original.quantity,markTicks});
  return {position:withBracket(position,next,spec)};
 }catch(e){return {error:e.message};}
}
const farthest=(b,key)=>((key==='targets')===(b.side==='long'))?b[key].slice().reverse():b[key].slice();
function resizeBracket(position,next,spec,exit){
 if(!position.dynamicBracket||!next)return next;
 const b=validatePositionBracket(position,spec),delta=next.quantity-position.quantity;
 if(exit){
  if(delta>=0)fail('Invalid protective fill.');
  return withBracket(next,virtualExitFill(b,{...exit,fillQuantity:-delta}),spec);
 }
 const resize=key=>{
  const levels=farthest(b,key).map(l=>({...l}));
  if(delta>0)levels[0].quantity+=delta;
  else{
   let left=-delta;
   for(const l of levels){const n=Math.min(left,l.quantity);l.quantity-=n;left-=n;}
  }
  return levels.filter(l=>l.quantity);
 };
 return withBracket(next,{...b,positionQuantity:next.quantity,targets:resize('targets'),stops:resize('stops')},spec);
}
function replaceBracketLevels(position,changes,mark,spec){
 try{
  const b=validatePositionBracket(position,spec);
  // Removing an entire side is explicit and safe only if the opposite
  // side remains a single level; never silently discard split protection.
  if(changes.stopPrice===null||changes.targetPrice===null){
   if(changes.stopPrice===null&&changes.targetPrice===null){const {dynamicBracket,...plain}=position;return {position:{...plain,stopPrice:null,targetPrice:null}};}
   const opposite=changes.stopPrice===null?'targets':'stops';
   if(b[opposite].length!==1)fail('Merge the remaining split exits before removing the other side.');
   const {dynamicBracket,...plain}=position;
   return {position:{...plain,stopPrice:changes.stopPrice===null?null:position.stopPrice,targetPrice:changes.targetPrice===null?null:position.targetPrice}};
  }
  const next={...b};
  for(const [field,key] of [['stopPrice','stops'],['targetPrice','targets']]){
   if(changes[field]===undefined)continue;
   const price=priceTicks(changes[field],spec);
   if(key==='stops'&&changes.preserveTighterStops){
    next.stops=b.stops.map(l=>({...l,priceTicks:b.side==='long'?Math.max(l.priceTicks,price):Math.min(l.priceTicks,price)}));
   }else next[key]=[{priceTicks:price,quantity:b.positionQuantity}];
  }
  const normalized=normalizeBracket(next);
  if(!exitsBeyondMark(normalized,priceTicks(mark,spec)))fail('Bracket exits must remain on their valid side of the market.');
  return {position:withBracket(position,normalized,spec)};
 }catch(e){return {error:e.message};}
}
// Trail (owner decision 2026-12-28): every SL level moves `ticks` towards the
// market, so split levels keep their gaps and quantities. TP is untouched. A
// move that would reach the mark is skipped, not an error: the caller tries
// again on the next move. A plain position moves its single stop.
function trailReplayStops(position,ticks,mark,spec){
 try{
  if(!Number.isSafeInteger(ticks)||ticks<1)fail('Invalid trail step.');
  const dir=position.direction==='long'?1:-1,markTicks=priceTicks(mark,spec);
  if(position.dynamicBracket===undefined){
   if(!positive(position.stopPrice))return {error:'There is no SL to trail.',code:'no-stop'};
   const stop=priceTicks(position.stopPrice,spec)+dir*ticks;
   if(dir*(markTicks-stop)<=0)return {skip:true};
   return {position:{...position,stopPrice:fromTicks(stop,spec)}};
  }
  const b=validatePositionBracket(position,spec);
  if(!b.stops.length)return {error:'There is no SL to trail.',code:'no-stop'};
  const next=normalizeBracket({...b,stops:b.stops.map(l=>({...l,priceTicks:l.priceTicks+dir*ticks}))});
  if(!exitsBeyondMark(next,markTicks))return {skip:true};
  return {position:withBracket(position,next,spec)};
 }catch(e){return {error:e.message};}
}
// One OHLCV bar has no intrabar ordering. Stop-side hits are processed
// first, nearest first; targets are evaluated on the remaining position.
function nextBracketExit(position,candle,spec){
 if(!position?.dynamicBracket)return null;
 const b=validatePositionBracket(position,spec),long=b.side==='long';
 const stops=(long?b.stops.slice().reverse():b.stops).filter(l=>long?candle.low<=fromTicks(l.priceTicks,spec):candle.high>=fromTicks(l.priceTicks,spec));
 const targets=(long?b.targets:b.targets.slice().reverse()).filter(l=>long?candle.high>=fromTicks(l.priceTicks,spec):candle.low<=fromTicks(l.priceTicks,spec));
 const kind=stops.length?'stop':targets.length?'target':null;
 if(!kind)return null;
 const level=(kind==='stop'?stops:targets)[0];
 return {kind,priceTicks:level.priceTicks,quantity:level.quantity,price:fromTicks(level.priceTicks,spec),reason:kind==='stop'?(targets.length?'Stop loss (both levels touched; conservative stop-first assumption)':'Stop loss'):'Take profit'};
}
module.exports={validatePositionBracket,bracketForPosition,chartBracketOrders,isBracketOrder,moveBracketOrder,resizeBracket,replaceBracketLevels,trailReplayStops,nextBracketExit};
