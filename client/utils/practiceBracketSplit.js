// Split and merge rules for Dynamic OCO on Position Brackets. Pure arithmetic
// in whole ticks, shared by the chart preview and the order engine so both
// always agree. Design: docs/DYNAMIC-OCO-POSITION-BRACKETS.md.
//
// One side (SL or TP) of a position is a set of visible lines plus contracts
// without a line. At TopstepX the outermost line is the native order, always
// the full position size; every line inside it is a separate order from RR.
// If some contracts have no line, the native order is far away and hidden, and
// every visible line is a separate order.
const kinds=Object.freeze(['stop','target']);
// Multiplied by a price in ticks: grows away from the market.
const outward=(side,kind)=>(side==='long'?1:-1)*(kind==='target'?1:-1);
const total=want=>[...want.values()].reduce((a,b)=>a+b,0);
const add=(want,ticks,n)=>{const v=(want.get(ticks)??0)+n;if(v>0)want.set(ticks,v);else want.delete(ticks);return want;};
const farthest=(want,dir)=>[...want.keys()].sort((a,b)=>dir*(b-a))[0];
// native: {id,ticks,hidden}|null. inner: [{id,ticks,quantity}].
function sideLines({side,kind,size,native,inner}){
 const held=inner.reduce((n,o)=>n+o.quantity,0),rest=Math.max(0,size-held);
 const lines=inner.map(o=>({...o,native:false}));
 if(native&&!native.hidden&&rest>0)lines.push({id:native.id,ticks:native.ticks,quantity:rest,native:true});
 return {side,kind,size,native,inner,held,lines,none:!native||native.hidden?rest:0};
}
// The lines a side should have when the position is `size`. A smaller position
// loses contracts from the farthest line first.
function wantedLines(view,size=view.size){
 const dir=outward(view.side,view.kind),want=new Map();
 for(const o of view.inner)add(want,o.ticks,o.quantity);
 const rest=size-total(want);
 if(rest>0&&view.native&&!view.native.hidden)add(want,view.native.ticks,rest);
 return trim(want,size,dir);
}
function trim(want,size,dir){
 for(let over=total(want)-size;over>0;){const t=farthest(want,dir),n=Math.min(over,want.get(t));add(want,t,-n);over-=n;}
 return want;
}
// One gesture. id: the line it started from; the native id with no visible
// line means the contracts without one. to: ticks, or null for the X. Null
// result: the line or quantity is no longer there.
function movedLines(view,{id,quantity,to}){
 const line=view.lines.find(l=>l.id===id),none=!line&&view.native?.id===id&&view.native.hidden&&view.none>0;
 const available=line?.quantity??(none?view.none:0),n=quantity??available;
 if(!Number.isSafeInteger(n)||n<1||n>available)return null;
 const want=wantedLines(view);
 if(line)add(want,line.ticks,-n);
 if(to!==null)add(want,to,n);
 // The X on an inner line gives its contracts to the outermost line, if any.
 else if(line&&!line.native&&view.native&&!view.native.hidden)add(want,view.native.ticks,n);
 return {want,quantity:n,adding:none,ticks:line?.ticks??null};
}
// Which orders carry those lines. native: ticks, null for far away, undefined
// when TopstepX has no native order on this side.
function ordersFor(view,want,size){
 const inner=new Map(want);
 if(!view.native)return {native:undefined,inner};
 if(total(want)<size)return {native:null,inner};
 const native=farthest(inner,outward(view.side,view.kind));inner.delete(native);
 return {native,inner};
}
// Changes to RR's own orders, in groups that are safe if RR stops in between:
// first take away, then (native order moves), then move, and add last. So the
// separate orders never add up to more than the position.
function innerChanges(view,wanted){
 const left=new Map(wanted),spare=[],out={shrink:[],move:[],grow:[]};
 for(const o of view.inner){
  const n=left.get(o.ticks);
  if(n===undefined){spare.push(o);continue;}
  left.delete(o.ticks);
  if(n===o.quantity)continue;
  // A partly filled order is replaced; changing its size is untested.
  if(o.partial){out.shrink.push({id:o.id,cancel:true});out.grow.push({ticks:o.ticks,quantity:n});}
  else out[n<o.quantity?'shrink':'grow'].push({id:o.id,quantity:n,ticks:o.ticks});
 }
 for(const o of spare){
  const same=o.partial?undefined:[...left].find(([,n])=>n===o.quantity);
  if(same){left.delete(same[0]);out.move.push({id:o.id,ticks:same[0]});}
  else out.shrink.push({id:o.id,cancel:true});
 }
 for(const [ticks,quantity] of left)out.grow.push({ticks,quantity});
 return out;
}
module.exports={kinds,outward,total,sideLines,wantedLines,movedLines,ordersFor,innerChanges};
