// Position-level bracket allocation only. No provider calls or inferred
// native order ownership. Prices are integer ticks, never rounded floats.
const quantity=n=>Number.isSafeInteger(n)&&n>0;
const ticks=n=>Number.isSafeInteger(n);
const sideValid=s=>s==='long'||s==='short';
const kindValid=k=>k==='target'||k==='stop';
const fail=message=>{throw new Error(message);};
const asc=(a,b)=>a.priceTicks<b.priceTicks?-1:a.priceTicks>b.priceTicks?1:0;
function normalizeLevels(levels,expected){
 if(!Array.isArray(levels))fail('Invalid bracket levels.');
 const byPrice=new Map();let total=0;
 for(const l of levels){
  if(!l||!ticks(l.priceTicks)||!quantity(l.quantity))fail('Invalid bracket level.');
  total+=l.quantity;
  if(!Number.isSafeInteger(total)||total>expected)fail('Bracket quantity exceeds position.');
  byPrice.set(l.priceTicks,(byPrice.get(l.priceTicks)??0)+l.quantity);
 }
 if(total!==expected)fail('Bracket quantity must match position.');
 return [...byPrice].map(([priceTicks,quantity])=>({priceTicks,quantity})).sort(asc);
}
function normalizeBracket(book){
 if(!book||!sideValid(book.side)||!Number.isSafeInteger(book.positionQuantity)||book.positionQuantity<0)fail('Invalid bracket position.');
 const {side,positionQuantity}=book;
 const targets=normalizeLevels(book.targets,positionQuantity),stops=normalizeLevels(book.stops,positionQuantity);
 if(positionQuantity&&(side==='long'?stops.at(-1).priceTicks>=targets[0].priceTicks:targets.at(-1).priceTicks>=stops[0].priceTicks))fail('Stop and target levels overlap.');
 return {side,positionQuantity,targets,stops};
}
// Keyboard digits during a held quantity gesture. Empty/zero defaults to
// one, oversized quantities clamp to the source level, not the position.
// Do not interpret exponent notation, signs or unrelated chart shortcuts.
function splitQuantity(available,digits=''){
 if(!quantity(available)||typeof digits!=='string'||!/^\d*$/.test(digits))fail('Invalid split quantity.');
 return Math.min(available,Math.max(1,Number(digits)));
}
function exitsBeyondMark(book,markTicks){
 if(!ticks(markTicks))return false;
 const sign=book.side==='long'?1:-1;
 return book.targets.every(l=>sign*(l.priceTicks-markTicks)>0)&&book.stops.every(l=>sign*(l.priceTicks-markTicks)<0);
}
function levelsKey(kind){if(!kindValid(kind))fail('Invalid exit kind.');return kind==='target'?'targets':'stops';}
// Pure preview/drop calculation. The host must revalidate live scope and
// ownership before applying any native change. No order is sent here.
function moveExitQuantity(book,{kind,fromTicks,toTicks,expectedQuantity,moveQuantity,markTicks}){
 const b=normalizeBracket(book),key=levelsKey(kind);
 const level=b[key].find(l=>l.priceTicks===fromTicks);
 if(!level||level.quantity!==expectedQuantity||!quantity(moveQuantity)||moveQuantity>level.quantity||!ticks(toTicks))fail('Exit changed or invalid move.');
 if(!exitsBeyondMark(b,markTicks))fail('Bracket levels crossed the market.');
 if(fromTicks===toTicks)return b;
 const remaining=b[key].filter(l=>l.priceTicks!==fromTicks);
 if(level.quantity>moveQuantity)remaining.push({priceTicks:fromTicks,quantity:level.quantity-moveQuantity});
 remaining.push({priceTicks:toTicks,quantity:moveQuantity});
 const moved=normalizeBracket({...b,[key]:remaining});
 if(!exitsBeyondMark(moved,markTicks))fail('Exit must remain on its valid side of the market.');
 return moved;
}
// Rank-nearest targets against rank-farthest stops, and vice versa. This
// gives farthest-opposite-first cancellation when price reaches levels in
// nearest-first order. Output is a desired allocation, NOT native OCO IDs.
function desiredPairs(book){
 const b=normalizeBracket(book);
 const ordered=levels=>b.side==='long'?levels:levels.slice().reverse();
 const targets=ordered(b.targets),stops=ordered(b.stops),pairs=[];
 let i=0,j=0,t=targets[0]?.quantity??0,s=stops[0]?.quantity??0;
 while(i<targets.length&&j<stops.length){
  const n=Math.min(t,s);
  pairs.push({targetTicks:targets[i].priceTicks,stopTicks:stops[j].priceTicks,quantity:n});
  t-=n;s-=n;
  if(!t)t=targets[++i]?.quantity??0;
  if(!s)s=stops[++j]?.quantity??0;
 }
 return pairs;
}
// Virtual-only allocation after a confirmed simulated exit fill. No live
// fill attribution, broker cancellation, or recovery can use this result
// as proof that an actual native order was cancelled.
function virtualExitFill(book,{kind,priceTicks,fillQuantity}){
 const b=normalizeBracket(book),key=levelsKey(kind),opposite=key==='targets'?'stops':'targets';
 const level=b[key].find(l=>l.priceTicks===priceTicks);
 if(!level||!quantity(fillQuantity)||fillQuantity>level.quantity)fail('Invalid exit fill.');
 const own=b[key].map(l=>l.priceTicks===priceTicks?{...l,quantity:l.quantity-fillQuantity}:l).filter(l=>l.quantity);
 // Farthest targets: high for longs, low for shorts. Farthest stops:
 // low for longs, high for shorts. This is based on price rank, not entry.
 const descending=(opposite==='targets')===(b.side==='long');
 const ranked=descending?b[opposite].slice().reverse():b[opposite];
 let left=fillQuantity;
 const other=ranked.map(l=>{const n=Math.min(left,l.quantity);left-=n;return {...l,quantity:l.quantity-n};}).filter(l=>l.quantity);
 return normalizeBracket({...b,positionQuantity:b.positionQuantity-fillQuantity,[key]:own,[opposite]:other});
}
module.exports={normalizeBracket,splitQuantity,exitsBeyondMark,moveExitQuantity,desiredPairs,virtualExitFill};
