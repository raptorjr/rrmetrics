// The SL and TP lines of a Virtual position, on the same split and merge rules
// as Live (practiceBracketSplit.js), so both always behave alike.
//
// A side with no line, or one line for every contract, is only the position's
// stopPrice or targetPrice. Anything else is dynamicBracket: levels in whole
// ticks per side, which may cover fewer contracts than the position. The
// scalar prices then hold the farthest level, or null for a side without one,
// for risk and history readers. Nothing here is a broker order.
const {kinds,outward,total,sideLines,wantedLines,movedLines}=require('./practiceBracketSplit');
const prefix='rr-dynamic:',linePrefix='rr-line:';
const KEY={stop:'stops',target:'targets'},SCALAR={stop:'stopPrice',target:'targetPrice'},LABEL={stop:'SL',target:'TP'};
const positive=v=>Number.isFinite(v)&&v>0;
const fail=message=>{throw Error(message);};
function priceTicks(price,spec){
 if(!positive(price)||!positive(spec?.tickSize))fail('Invalid bracket price.');
 const value=Math.round(price/spec.tickSize);
 if(!Number.isSafeInteger(value)||value<=0)fail('Invalid bracket tick.');
 return value;
}
function fromTicks(ticks,spec){return Number((ticks*spec.tickSize).toFixed(spec.decimals));}
const sorted=want=>[...want].map(([priceTicks,quantity])=>({priceTicks,quantity})).sort((a,b)=>a.priceTicks-b.priceTicks);
const farthest=(side,kind,levels)=>!levels.length?null:outward(side,kind)>0?levels.at(-1):levels[0];
function checkSides(side,stops,targets){
 if(!stops.length||!targets.length)return;
 if(side==='long'?stops.at(-1).priceTicks>=targets[0].priceTicks:targets.at(-1).priceTicks>=stops[0].priceTicks)fail('Stop and target levels overlap.');
}
function validatePositionBracket(position,spec){
 const raw=position.dynamicBracket;
 if(!raw||typeof raw!=='object'||raw.side!==position.direction||raw.positionQuantity!==position.quantity)fail('Dynamic bracket differs from its position.');
 for(const kind of kinds){
  const levels=raw[KEY[kind]];
  if(!Array.isArray(levels)||levels.length>100)fail('Invalid dynamic bracket.');
  let held=0;
  levels.forEach((l,i)=>{
   if(!l||!Number.isSafeInteger(l.priceTicks)||l.priceTicks<=0||!positive(fromTicks(l.priceTicks,spec))||!Number.isSafeInteger(l.quantity)||l.quantity<1)fail('Invalid bracket level.');
   // Only unique, sorted levels may be persisted.
   if(i&&levels[i-1].priceTicks>=l.priceTicks)fail('Dynamic bracket levels are not canonical.');
   held+=l.quantity;
  });
  if(held>position.quantity)fail('Bracket quantity exceeds position.');
  const far=farthest(position.direction,kind,levels);
  if((position[SCALAR[kind]]??null)!==(far?fromTicks(far.priceTicks,spec):null))fail('Dynamic bracket scalar levels differ.');
 }
 if(!raw.stops.length&&!raw.targets.length)fail('Invalid dynamic bracket.');
 checkSides(raw.side,raw.stops,raw.targets);
 return raw;
}
function levelsOf(position,kind,spec){
 if(position.dynamicBracket!==undefined)return validatePositionBracket(position,spec)[KEY[kind]];
 return positive(position[SCALAR[kind]])?[{priceTicks:priceTicks(position[SCALAR[kind]],spec),quantity:position.quantity}]:[];
}
// One side as Live sees it. When every contract has a line, the farthest one
// is the "native" line that follows the position's size; otherwise the native
// one is hidden and stands for the contracts without a line.
function sideView(position,kind,spec){
 const levels=levelsOf(position,kind,spec),id=t=>linePrefix+position.id+':'+kind+':'+t;
 const full=levels.reduce((n,l)=>n+l.quantity,0)===position.quantity,far=full?farthest(position.direction,kind,levels):null;
 return sideLines({side:position.direction,kind,size:position.quantity,
  native:far?{id:id(far.priceTicks),ticks:far.priceTicks,hidden:false}:{id:id('none'),ticks:null,hidden:true},
  inner:levels.filter(l=>l!==far).map(l=>({id:id(l.priceTicks),ticks:l.priceTicks,quantity:l.quantity}))});
}
const positionSides=(position,spec)=>Object.fromEntries(kinds.map(kind=>[kind,sideView(position,kind,spec)]));
// wants: {stop,target}, each a Map of ticks to contracts.
function withLines(position,wants,spec){
 const {dynamicBracket,...plain}=position,levels=Object.fromEntries(kinds.map(kind=>[kind,sorted(wants[kind])]));
 checkSides(position.direction,levels.stop,levels.target);
 const next={...plain};
 for(const kind of kinds){const far=farthest(position.direction,kind,levels[kind]);next[SCALAR[kind]]=far?fromTicks(far.priceTicks,spec):null;}
 if(kinds.some(kind=>levels[kind].length&&!(levels[kind].length===1&&levels[kind][0].quantity===position.quantity)))
  next.dynamicBracket={side:position.direction,positionQuantity:position.quantity,targets:levels.target,stops:levels.stop};
 // The first SL that covers everything sets the initial risk (R). Moving to
 // breakeven or into profit later never redefines it.
 const dir=position.direction==='long'?1:-1,entry=position.entryPrice;
 if(total(wants.stop)===position.quantity&&positive(entry)&&levels.stop.every(l=>dir*(entry-fromTicks(l.priceTicks,spec))>0)){
  next.initialRiskPoints=position.initialRiskPoints??Math.abs(entry-next.stopPrice);
  if(position.fills&&position.riskBudgetPoints==null&&!position.riskIncomplete)next.riskBudgetPoints=levels.stop.reduce((n,l)=>n+Math.abs(entry-fromTicks(l.priceTicks,spec))*l.quantity,0);
 }
 if(next.dynamicBracket)validatePositionBracket(next,spec);
 return next;
}
const current=(position,spec)=>{const sides=positionSides(position,spec);return Object.fromEntries(kinds.map(kind=>[kind,wantedLines(sides[kind])]));};
const crossed=(side,kind,ticks,mark)=>outward(side,kind)*(ticks-mark)<=0;
// One gesture on the SL or TP side: Live's setLine, decided at the current
// completed price. orderId: a line, or left out for the contracts without one
// (or the outermost line). price null: the X. all: every contract, for
// breakeven. Answers {position}, {exit,wants} when contracts leave at market
// because their line was dropped past the price, or {error}.
function setLine(position,spec,mark,{kind,orderId,price,quantity,shown,all=false}){
 try{
  if(!KEY[kind]||price!==null&&!positive(price))fail('Invalid '+(LABEL[kind]??'order')+' level.');
  const view=sideView(position,kind,spec),from=orderId??view.native.id,to=price===null?null:priceTicks(price,spec);
  const move=all?{want:new Map([[to,position.quantity]]),adding:true}:movedLines(view,{id:from,quantity,to});
  if(!move||shown!==undefined&&(view.lines.find(l=>l.id===from)?.quantity??view.none)!==shown)fail('That line changed just before this action.');
  if(to!==null&&crossed(position.direction,kind,to,priceTicks(mark,spec))){
   // A line that is only being added has nothing to trigger yet.
   if(all)fail('The price already passed that '+LABEL[kind]+' level.');
   if(move.adding)fail('You are '+position.direction+', so '+LABEL[kind]+' goes '+((position.direction==='long')===(kind==='target')?'above':'below')+' the current price.');
   const kept=new Map(move.want),n=kept.get(to)-move.quantity;
   if(n>0)kept.set(to,n);else kept.delete(to);
   return {exit:move.quantity,wants:{[kind]:kept}};
  }
  return {position:withLines(position,{...current(position,spec),[kind]:move.want},spec)};
 }catch(e){return {error:e.message};}
}
// Contracts were added or taken off. exit: the level whose fill did it.
function resizeBracket(position,next,spec,exit){
 if(!position.dynamicBracket||!next)return next;
 const sides=positionSides(position,spec),delta=next.quantity-position.quantity;
 if(exit&&delta>=0)fail('Invalid protective fill.');
 const wants=Object.fromEntries(kinds.map(kind=>{
  const view=sides[kind];
  if(exit?.kind===kind){
   const want=wantedLines(view),left=(want.get(exit.priceTicks)??0)+delta;
   if(left<0)fail('Invalid exit fill.');
   if(left)want.set(exit.priceTicks,left);else want.delete(exit.priceTicks);
   return [kind,want];
  }
  // New contracts belong to the outermost line, or have none if some already
  // had none. A smaller position loses its farthest contracts first.
  return [kind,wantedLines(view,next.quantity)];
 }));
 return withLines({...next,dynamicBracket:undefined},wants,spec);
}
// Sets or removes a whole side at once (the simple controls of older hosts).
function replaceBracketLevels(position,changes,mark,spec){
 try{
  const wants=current(position,spec),long=position.direction==='long',markTicks=priceTicks(mark,spec);
  for(const kind of kinds){
   const price=changes[SCALAR[kind]];
   if(price===undefined)continue;
   if(price===null){wants[kind]=new Map();continue;}
   const to=priceTicks(price,spec),keep=kind==='stop'&&changes.preserveTighterStops,want=new Map();
   for(const [ticks,n] of keep?wants[kind]:[[to,position.quantity]]){const at=keep?(long?Math.max(ticks,to):Math.min(ticks,to)):to;want.set(at,(want.get(at)??0)+n);}
   if([...want.keys()].some(t=>crossed(position.direction,kind,t,markTicks)))fail('Bracket exits must remain on their valid side of the market.');
   wants[kind]=want;
  }
  return {position:withLines(position,wants,spec)};
 }catch(e){return {error:e.message};}
}
// Trail (owner decision 2026-12-28): every SL line moves `ticks` towards the
// market, so split lines keep their gaps and contracts. TP is untouched. A
// move that would reach the mark is skipped, not an error: the caller tries
// again on the next move.
function trailReplayStops(position,ticks,mark,spec){
 try{
  if(!Number.isSafeInteger(ticks)||ticks<1)fail('Invalid trail step.');
  const wants=current(position,spec),dir=position.direction==='long'?1:-1,markTicks=priceTicks(mark,spec);
  if(!wants.stop.size)return {error:'There is no SL to trail.',code:'no-stop'};
  const stop=new Map([...wants.stop].map(([t,n])=>[t+dir*ticks,n]));
  if([...stop.keys()].some(t=>crossed(position.direction,'stop',t,markTicks)))return {skip:true};
  return {position:withLines(position,{...wants,stop},spec)};
 }catch(e){return {error:e.message};}
}
// One OHLCV bar has no intrabar ordering. Stop-side hits are processed
// first, nearest first; targets are evaluated on the remaining position.
function nextBracketExit(position,candle,spec){
 if(!position)return null;
 const b={stops:levelsOf(position,'stop',spec),targets:levelsOf(position,'target',spec)},long=position.direction==='long';
 const stops=(long?b.stops.slice().reverse():b.stops).filter(l=>long?candle.low<=fromTicks(l.priceTicks,spec):candle.high>=fromTicks(l.priceTicks,spec));
 const targets=(long?b.targets:b.targets.slice().reverse()).filter(l=>long?candle.high>=fromTicks(l.priceTicks,spec):candle.low<=fromTicks(l.priceTicks,spec));
 const kind=stops.length?'stop':targets.length?'target':null;
 if(!kind)return null;
 const level=(kind==='stop'?stops:targets)[0];
 return {kind,priceTicks:level.priceTicks,quantity:level.quantity,price:fromTicks(level.priceTicks,spec),reason:kind==='stop'?(targets.length?'Stop loss (both levels touched; conservative stop-first assumption)':'Stop loss'):'Take profit'};
}
// Lines for the hosts that draw their own (the frozen demo and the preview).
// Until both sides have a line, those show the position's plain SL and TP.
function chartBracketOrders(position,spec){
 if(!position)return [];
 let sides;try{sides={target:levelsOf(position,'target',spec),stop:levelsOf(position,'stop',spec)};}catch{return [];}
 if(!position.dynamicBracket&&(!sides.target.length||!sides.stop.length))return [];
 return ['target','stop'].flatMap(kind=>sides[kind].map(l=>({
  id:prefix+position.id+':'+kind+':'+l.priceTicks+':'+l.quantity,
  side:position.direction==='long'?'sell':'buy',type:kind==='target'?'limit':'stop',label:LABEL[kind],
  price:fromTicks(l.priceTicks,spec),quantity:l.quantity,draggable:true,quantitySplitDraggable:true,
  meta:{rrDynamicBracket:true,kind,priceTicks:l.priceTicks}
 })));
}
const isBracketOrder=id=>typeof id==='string'&&id.startsWith(prefix);
function moveBracketOrder(position,spec,mark,intent){
 const original=chartBracketOrders(position,spec).find(o=>o.id===intent.orderId);
 if(!original||intent.quantity!==undefined&&intent.quantity!==original.quantity||intent.previousPrice!==undefined&&Math.abs(intent.previousPrice-original.price)>spec.tickSize/100000)return {error:'Bracket exit changed. Drag it again.'};
 const {kind,priceTicks:ticks}=original.meta;
 const r=setLine(position,spec,mark,{kind,orderId:linePrefix+position.id+':'+kind+':'+ticks,price:intent.newPrice,quantity:intent.moveQuantity??original.quantity});
 return r.exit?{error:'Exit must remain on its valid side of the market.'}:r;
}
module.exports={validatePositionBracket,positionSides,withLines,setLine,chartBracketOrders,isBracketOrder,moveBracketOrder,resizeBracket,replaceBracketLevels,trailReplayStops,nextBracketExit};
