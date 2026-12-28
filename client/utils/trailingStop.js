// Trail (owner decision 2026-12-28): RR moves the trader's own SL lines while
// the market moves his way. Every SL line moves the same number of ticks, so
// the gaps between split lines stay as the trader placed them. A dragged line
// keeps trailing from where it was dropped, because only the market's move is
// added. RR only ever moves a stop towards the market, never back.
//
// It runs where the trader's RR is open. When RR closes or the phone sleeps the
// lines simply stay where they were, as ordinary stops: nothing is left that
// could fill later. TopstepX's own trailing stop was not used because it is
// left working after the position closes (Practice test 15).
//
// Pure bookkeeping in whole ticks, shared by Live and Virtual Trading.
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const whole=n=>Number.isSafeInteger(n)&&n>0;
// step: the market must have moved this many ticks before RR moves the lines.
// gapMs: least time between two moves, to stay inside the provider's limits.
function createTrail({direction,tickSize,stepTicks=1,gapMs=0}){
 if(!['long','short'].includes(direction)||!positive(tickSize)||!whole(stepTicks)||!(gapMs>=0))throw Error('Invalid trail.');
 const dir=direction==='long'?1:-1,ticks=price=>Math.round(price/tickSize);
 let best=null,moved=null,lastAt=-Infinity;
 return Object.freeze({
  direction,
  // The best price since Trail was pressed, in ticks.
  start(price){if(!positive(price))return false;best=moved=ticks(price);return true;},
  // How many ticks to move the lines now, or 0.
  due(price,now=0){
   if(best===null||!positive(price))return 0;
   const t=ticks(price);if(dir*(t-best)>0)best=t;
   const n=dir*(best-moved);
   return n>=stepTicks&&now-lastAt>=gapMs?n:0;
  },
  // After the lines really moved by n ticks.
  done(n,now=0){if(whole(n)){moved+=dir*n;lastAt=now;}},
  // Price of a stop moved n ticks towards the market.
  shift(price,n){return Number(((ticks(price)+dir*n)*tickSize).toPrecision(14));}
 });
}
// A stop moved n ticks must still be behind the market.
function stillBehind(direction,stopPrice,marketPrice){return direction==='long'?stopPrice<marketPrice:stopPrice>marketPrice;}
module.exports={createTrail,stillBehind};
